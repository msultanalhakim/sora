const pool = require('../config/db');
const { ACTIONS } = require('../utils/activity');

/** Kalimat ringkas untuk perubahan Master Data, dari metode + alamat permintaan. */
exports.describeMaster = (req) => {
  const path = req.originalUrl.split('?')[0].replace(/^.*\/master\/?/, '');
  const [kind, , sub] = path.split('/');
  if (kind === 'checklist') return 'Import struktur ceklis dari Excel';
  const noun = { branches: 'cabang', employees: 'akun karyawan', categories: 'kategori ceklis', items: 'item ceklis' }[kind] || 'data master';
  if (sub === 'reset-password') return 'Mereset sandi akun karyawan (sandi acak)';
  if (req.method === 'POST') return `Menambah ${noun}`;
  if (req.method === 'DELETE') return `Menghapus ${noun}`;
  if (sub === 'toggle-active') return `Mengaktifkan/menonaktifkan ${noun}`;
  return `Mengubah ${noun}`;
};

/** GET /activity-logs?limit=&offset=&action=&q=&from=&to= (khusus verifikator) */
exports.list = async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const where = [];
    const params = [];
    if (ACTIONS.includes(req.query.action)) {
      where.push('action = ?');
      params.push(req.query.action);
    }
    const q = String(req.query.q || '').trim().slice(0, 100);
    if (q) {
      where.push('(actor_name LIKE ? OR summary LIKE ? OR branch_code LIKE ?)');
      const like = `%${q.replace(/[%_]/g, '\\$&')}%`;
      params.push(like, like, like);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || ''))) {
      where.push('created_at >= ?');
      params.push(`${req.query.from} 00:00:00`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || ''))) {
      where.push('created_at < DATE_ADD(?, INTERVAL 1 DAY)');
      params.push(req.query.to);
    }
    const sql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM activity_logs ${sql}`, params);
    const [rows] = await pool.query(
      `SELECT id, actor_name, actor_type, action, session_id, branch_code, audit_year, summary, created_at
         FROM activity_logs ${sql} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    res.json({
      success: true,
      data: {
        total: Number(total),
        items: rows.map((r) => ({
          id: Number(r.id),
          actor: r.actor_name,
          actorType: r.actor_type,
          action: r.action,
          sessionId: r.session_id,
          branch: r.branch_code,
          year: r.audit_year ? String(r.audit_year) : null,
          summary: r.summary,
          at: r.created_at,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
};
