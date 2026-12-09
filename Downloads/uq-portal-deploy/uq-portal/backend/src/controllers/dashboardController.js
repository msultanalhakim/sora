const pool = require('../config/db');
const { fmtDay, fmtDue, isoDay, FINDING_STATUS } = require('../utils/format');
const { parseJson } = require('../utils/http');
const { LEAF_SQL } = require('../utils/isago');

const SEVERITIES = { MAJOR: 'Major', MINOR: 'Minor', OBSERVATION: 'Obs' };

/**
 * Tandai sesi yang "pernah terlambat" secara permanen (kolom audit_sessions.was_late).
 * Terlambat = NCR (Major/Minor) yang lewat tenggat dan belum dikirim, atau dikirim setelah tenggat.
 * Tanda tidak pernah dicabut walau NCR kemudian diselesaikan. Aman dijalankan berulang (hanya menyentuh baris yang belum bertanda).
 */
async function syncLateFlags() {
  try {
    await pool.query(
      `UPDATE audit_sessions s SET s.was_late = TRUE
        WHERE s.was_late = FALSE AND s.status <> 'DRAFT'
          AND EXISTS (SELECT 1 FROM audit_item_results r
                       WHERE r.audit_session_id = s.id AND r.result_status = 'NC' AND r.severity IN ('MAJOR', 'MINOR') AND r.due_date IS NOT NULL
                         AND ((r.followup_status <> 'COMPLETED' AND r.due_date < CURDATE())
                           OR (r.followup_status = 'COMPLETED' AND r.followup_updated_at IS NOT NULL AND DATE(r.followup_updated_at) > r.due_date)))`
    );
  } catch (err) {
    console.error('Gagal menyinkronkan penanda keterlambatan', err.message);
  }
}

/** Label tenggat terdekat per severity untuk satu sesi. */
function dueLabel(group, draft) {
  if (!group || group.total === 0) return null;
  if (group.open === 0) return 'Selesai';
  if (draft || !group.next) return `${group.sev === 'MAJOR' ? 60 : 90} hari setelah kirim`;
  return fmtDue(group.next);
}

/** Tanggal tenggat terdekat (YYYY-MM-DD); null bila tidak ada tenggat berjalan. */
function dueIso(group, draft) {
  if (!group || group.total === 0 || group.open === 0 || draft || !group.next) return null;
  return isoDay(group.next);
}

/**
 * Bangun daftar "stasiun".
 * - default            : satu baris per cabang = sesi TERBARU (dipakai Dashboard, Direktori, dsb.)
 * - perSession = true  : satu baris per SESI (opsional difilter tahun) untuk halaman Sesi Audit,
 *                        sehingga sesi lama yang masih berjalan tidak tersembunyi oleh draft baru.
 */
async function queryStations({ perSession = false, year = null, userId = 0, sessionId = null } = {}) {
  {
    await syncLateFlags();
    const joinSql = perSession
      ? `JOIN audit_sessions s ON s.branch_id = b.id${year ? ' AND s.audit_year = ?' : ''}${sessionId ? ' AND s.id = ?' : ''}`
      : `LEFT JOIN audit_sessions s
           ON s.id = (SELECT id FROM audit_sessions WHERE branch_id = b.id ORDER BY audit_date DESC, id DESC LIMIT 1)`;
    const orderSql = perSession ? 'ORDER BY s.audit_date DESC, s.id DESC' : 'ORDER BY b.branch_code';
    const [rows] = await pool.query(
      `SELECT b.id AS branch_id, b.branch_code, b.branch_name, b.region, b.branch_class, b.is_isago AS branch_is_isago, b.audit_interval_years, b.operational_status,
              s.id AS session_id, s.is_isago AS session_is_isago, s.audit_year, s.audit_date, s.audit_end_date, s.method, s.status, s.total_c, s.total_nc, s.total_na,
              s.major_count, s.minor_count, s.observation_count, s.nc_resolved_count, s.compliance_score,
              s.revision_requested, s.revision_notes, s.was_late, s.verified_at, s.verification_notes, s.created_by_id,
              EXISTS(SELECT 1 FROM audit_session_auditors sa WHERE sa.audit_session_id = s.id AND sa.employee_id = ?) AS is_member,
              v.full_name AS verifier_name, v.position AS verifier_position
         FROM branches b
         ${joinSql}
         LEFT JOIN employees v ON v.id = s.verified_by_id
        WHERE b.is_active = TRUE
        ${orderSql}`,
      [userId, ...(perSession && year ? [Number(year)] : []), ...(perSession && sessionId ? [Number(sessionId)] : [])]
    );

    // Agregat hanya untuk sesi yang ditampilkan
    const sessionIds = rows.map((r) => r.session_id).filter(Boolean);
    const none = [[], [], [], []];
    const [dues, teams, filled, pending] = sessionIds.length
      ? (
          await Promise.all([
            pool.query(
              `SELECT audit_session_id AS sid, severity AS sev, COUNT(*) AS total,
                      SUM(followup_status <> 'COMPLETED') AS open,
                      MIN(CASE WHEN followup_status <> 'COMPLETED' THEN due_date END) AS next
                 FROM audit_item_results
                WHERE result_status = 'NC' AND audit_session_id IN (?) GROUP BY audit_session_id, severity`,
              [sessionIds]
            ),
            pool.query(
              `SELECT sa.audit_session_id AS sid, e.id AS eid, e.full_name FROM audit_session_auditors sa
                 JOIN employees e ON e.id = sa.employee_id
                WHERE sa.audit_session_id IN (?)
                ORDER BY sa.role_in_session = 'LEAD' DESC, e.full_name`,
              [sessionIds]
            ),
            pool.query(
              `SELECT audit_session_id AS sid, COUNT(*) AS n FROM audit_item_results
                WHERE result_status IS NOT NULL AND audit_session_id IN (?) GROUP BY audit_session_id`,
              [sessionIds]
            ),
            pool.query(
              `SELECT audit_session_id AS sid, COUNT(*) AS n FROM audit_item_results
                WHERE result_status = 'NC' AND followup_status = 'COMPLETED' AND review_status IS NULL AND audit_session_id IN (?)
                GROUP BY audit_session_id`,
              [sessionIds]
            ),
          ])
        ).map(([r]) => r)
      : none;

    // Jumlah rincian ceklis: semua (sesi ISAGO) dan hanya yang berlaku umum (sesi biasa)
    const [[totals]] = await pool.query(
      `SELECT COUNT(*) AS totalAll,
              COALESCE(SUM(c.audit_scope = 'UMUM' AND i.audit_scope = 'UMUM'
                AND NOT EXISTS (SELECT 1 FROM checklist_items pi WHERE pi.id = i.parent_id AND pi.audit_scope = 'ISAGO')), 0) AS totalUmum
         FROM checklist_items i
         JOIN checklist_categories c ON c.id = i.category_id WHERE i.is_active = TRUE AND c.is_active = TRUE
            AND ${LEAF_SQL}`
    );
    // SUM() dari MySQL datang sebagai string; ubah ke angka agar "0" tidak dianggap benar
    const totalAll = Number(totals.totalAll)
    const totalUmum = Number(totals.totalUmum)
    const [years] = await pool.query('SELECT DISTINCT audit_year AS y FROM audit_sessions ORDER BY y DESC');

    const dueMap = {};
    dues.forEach((d) => ((dueMap[d.sid] ||= {})[d.sev] = { ...d, total: Number(d.total), open: Number(d.open) }));
    const teamMap = {};
    const teamIdMap = {};
    teams.forEach((t) => {
      (teamMap[t.sid] ||= []).push(t.full_name);
      (teamIdMap[t.sid] ||= []).push(t.eid);
    });
    const pendingMap = Object.fromEntries(pending.map((f) => [f.sid, Number(f.n)]));
    const filledMap = Object.fromEntries(filled.map((f) => [f.sid, Number(f.n)]));

    const stations = rows.map((r) => {
      const base = {
        code: r.branch_code,
        name: r.branch_name,
        region: r.region,
        branchClass: r.branch_class,
        // Penanda ISAGO cabang (bawaan sesi baru); sesi yang ada memakai penanda miliknya sendiri (lihat bawah)
        branchIsago: Boolean(r.branch_is_isago),
        isIsago: Boolean(r.session_id ? r.session_is_isago : r.branch_is_isago),
        auditIntervalYears: r.audit_interval_years ?? (r.branch_class <= 3 ? 1 : r.branch_class <= 5 ? 2 : 3),
        auditIntervalCustom: r.audit_interval_years !== null,
        operationalStatus: r.operational_status,
      };
      if (!r.session_id) {
        return {
          ...base, sessionId: null, year: String(new Date().getFullYear()), method: '-', score: null,
          status: 'NOT_AUDITED', ncTotal: 0, ncDone: 0, majorCount: 0, minorCount: 0, observationCount: 0,
          nearestMajorDue: null, nearestMinorDue: null, nearestObsDue: null, auditDate: null, auditDateIso: null, auditors: [], auditorIds: [], pendingReview: 0, canEdit: false, wasLate: false,
          c: 0, nc: 0, na: 0,
        };
      }
      const d = dueMap[r.session_id] || {};
      const draft = r.status === 'DRAFT';
      return {
        ...base,
        sessionId: r.session_id,
        // Semua auditor/verifikator boleh mengisi & mengelola sesi; yang dibatasi hanya Master Data
        canEdit: true,
        year: String(r.audit_year),
        method: r.method,
        wasLate: Boolean(r.was_late),
        score: draft && !filledMap[r.session_id] ? null : Number(r.compliance_score),
        status: r.status,
        ncTotal: r.total_nc,
        ncDone: r.nc_resolved_count,
        majorCount: r.major_count,
        minorCount: r.minor_count,
        observationCount: r.observation_count,
        nearestMajorDue: dueLabel(d.MAJOR, draft),
        nearestMinorDue: dueLabel(d.MINOR, draft),
        nearestObsDue: dueLabel(d.OBSERVATION, draft),
        majorOpen: Number(d.MAJOR?.open || 0),
        minorOpen: Number(d.MINOR?.open || 0),
        obsOpen: Number(d.OBSERVATION?.open || 0),
        nearestMajorDueDate: dueIso(d.MAJOR, draft),
        nearestMinorDueDate: dueIso(d.MINOR, draft),
        nearestObsDueDate: dueIso(d.OBSERVATION, draft),
        auditDate: fmtDay(r.audit_date),
        auditDateIso: isoDay(r.audit_date),
        auditEndDateIso: r.audit_end_date ? isoDay(r.audit_end_date) : null,
        auditors: teamMap[r.session_id] || [],
        auditorIds: teamIdMap[r.session_id] || [],
        pendingReview: pendingMap[r.session_id] || 0,
        c: r.total_c,
        nc: r.total_nc,
        na: r.total_na,
        draftProgress: draft && (r.session_is_isago ? totalAll : totalUmum) ? Math.min(100, Math.round(((filledMap[r.session_id] || 0) / Number(r.session_is_isago ? totalAll : totalUmum)) * 100)) : undefined,
        verification: r.verified_at
          ? {
              // Sesi historis (impor Rekap NCR) tidak punya akun verifikator: jangan tampilkan "null (null)"
              by: r.verifier_name ? `${r.verifier_name}${r.verifier_position ? ` (${r.verifier_position})` : ''}` : 'Rekap NCR (data historis)',
              at: fmtDay(r.verified_at),
              note: r.verification_notes || '',
            }
          : undefined,
        revisionNote: r.revision_requested ? r.revision_notes || '' : undefined,
      };
    });

    const yearList = [...new Set([new Date().getFullYear(), ...years.map((y) => Number(y.y))])].sort((a, b) => b - a);
    return { stations, years: yearList.map(String) };
  }
}

exports.getStations = async (req, res, next) => {
  try {
    res.json({ success: true, data: await queryStations({ userId: req.user.id }) });
  } catch (err) {
    next(err);
  }
};

/** GET /sessions?year=2026 -> seluruh sesi pada tahun tersebut; tanpa year = semua tahun. */
exports.getSessions = async (req, res, next) => {
  try {
    const year = /^\d{4}$/.test(String(req.query.year || '')) ? String(req.query.year) : null;
    res.json({ success: true, data: await queryStations({ perSession: true, year, userId: req.user.id }) });
  } catch (err) {
    next(err);
  }
};

/** GET /sessions/:sessionId -> satu sesi (bentuk sama dengan satu baris /sessions). */
exports.getSession = async (req, res, next) => {
  try {
    const id = Number(req.params.sessionId);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: 'ID sesi tidak valid' });
    const { stations } = await queryStations({ perSession: true, sessionId: id, userId: req.user.id });
    if (!stations.length) return res.status(404).json({ success: false, message: 'Sesi tidak ditemukan' });
    res.json({ success: true, data: stations[0] });
  } catch (err) {
    next(err);
  }
};

/** GET /summary -> angka ringkas untuk lencana menu: tindak lanjut menunggu verifikasi & NC terlambat (seluruh sesi aktif). */
exports.getSummary = async (req, res, next) => {
  try {
    const [[r]] = await pool.query(
      `SELECT COALESCE(SUM(r.followup_status = 'COMPLETED' AND r.review_status IS NULL), 0) AS awaiting,
              COALESCE(SUM(r.followup_status <> 'COMPLETED' AND r.due_date < CURDATE()), 0) AS overdue
         FROM audit_item_results r JOIN audit_sessions s ON s.id = r.audit_session_id
        WHERE r.result_status = 'NC' AND s.status IN ('OPEN', 'IN_PROCESS')`
    );
    res.json({ success: true, data: { awaiting: Number(r.awaiting), overdue: Number(r.overdue) } });
  } catch (err) {
    next(err);
  }
};

/**
 * Sesi "efektif" untuk dasbor: sesi TERBARU (bukan draft) tiap cabang pada tahun tsb, opsional difilter cabang / status.
 * Dasar yang sama dengan grafik per cabang, sehingga KPI, kategori temuan, dan grafik selalu konsisten.
 */
async function effectiveSessionIds(yearOrYears, codes, status) {
  const yrs = (Array.isArray(yearOrYears) ? yearOrYears : [yearOrYears]).map(Number).filter((y) => Number.isInteger(y));
  if (!yrs.length) return [];
  const params = [yrs];
  let extra = '';
  if (codes.length) {
    extra += ' AND b.branch_code IN (?)';
    params.push(codes);
  }
  if (status === 'ON_PROGRESS') {
    extra += " AND s.status IN ('OPEN', 'IN_PROCESS')"; // NC belum selesai = masih On Progress
  } else if (status) {
    extra += ' AND s.status = ?';
    params.push(status);
  }
  const [rows] = await pool.query(
    `SELECT s.id FROM audit_sessions s JOIN branches b ON b.id = s.branch_id
      WHERE s.audit_year IN (?) AND s.status <> 'DRAFT' AND b.is_active = TRUE ${extra}
        AND s.id = (SELECT s2.id FROM audit_sessions s2
                     WHERE s2.branch_id = s.branch_id AND s2.audit_year = s.audit_year AND s2.status <> 'DRAFT'
                     ORDER BY s2.audit_date DESC, s2.id DESC LIMIT 1)`,
    params
  );
  return rows.map((r) => r.id);
}

const ZERO_KPI = { c: 0, nc: 0, na: 0, major: 0, minor: 0, obs: 0, open: 0, process: 0, closed: 0 };

async function sumSessions(ids) {
  if (!ids.length) return ZERO_KPI;
  const [[k]] = await pool.query(
    `SELECT COALESCE(SUM(total_c),0) c, COALESCE(SUM(total_nc),0) nc, COALESCE(SUM(total_na),0) na,
            COALESCE(SUM(major_count),0) major, COALESCE(SUM(minor_count),0) minor, COALESCE(SUM(observation_count),0) obs,
            COALESCE(SUM(status='OPEN'),0) open, COALESCE(SUM(status='IN_PROCESS'),0) process,
            COALESCE(SUM(status='CLOSED'),0) closed
       FROM audit_sessions WHERE id IN (?)`,
    [ids]
  );
  return k;
}

exports.getDashboard = async (req, res, next) => {
  try {
    // Mendukung beberapa tahun sekaligus (?years=2025,2026); ?year= tunggal tetap diterima agar kompatibel.
    const yearList = String(req.query.years || '').split(',').map((y) => Number(y.trim())).filter((y) => Number.isInteger(y) && y > 1990 && y < 2200).slice(0, 20);
    const years = yearList.length ? [...new Set(yearList)] : [Number(req.query.year) || new Date().getFullYear()];
    const year = Math.max(...years); // tahun terbaru: dasar perhitungan wajib-audit & pembanding
    // Filter cabang & status kini berlaku untuk seluruh panel dasbor, bukan hanya grafik
    const codes = String(req.query.stations || '').split(',').map((c) => c.trim()).filter(Boolean).slice(0, 200);
    const status = ['ON_PROGRESS', 'OPEN', 'IN_PROCESS', 'CLOSED'].includes(req.query.status) ? req.query.status : null;

    // Kategori temuan yang diklik pada donut: mempersempit Status Tindak Lanjut dan daftar cabang NCR belum close
    const category = String(req.query.category || '').trim().slice(0, 200) || null;

    await syncLateFlags();
    const ids = await effectiveSessionIds(years, codes, status);
    const k = await sumSessions(ids);
    const prevIds = await effectiveSessionIds(years.map((y) => y - 1), codes, null);
    const prev = await sumSessions(prevIds);

    // Realisasi: hanya cabang yang WAJIB diaudit pada tahun terpilih.
    // Kelas Utama/1/2/3 = tiap 1 tahun; Kelas 4 & 5 = tiap 2 tahun; Kelas 6 & Representative = tiap 3 tahun
    // (atau sesuai audit_interval_years bila diatur manual).
    // Wajib bila belum pernah diaudit, atau selisih tahun sejak audit terakhir >= interval.
    // Cabang yang sudah diaudit pada tahun tsb selalu dihitung (terealisasi).
    const [dueRows] = await pool.query(
      `SELECT COALESCE(b.audit_interval_years, IF(b.branch_class <= 3, 1, IF(b.branch_class <= 5, 2, 3))) AS iv,
              (SELECT MAX(s.audit_year) FROM audit_sessions s
                WHERE s.branch_id = b.id AND s.status <> 'DRAFT' AND s.audit_year < ?) AS last_year,
              EXISTS(SELECT 1 FROM audit_sessions s
                WHERE s.branch_id = b.id AND s.status <> 'DRAFT' AND s.audit_year = ?) AS done
         FROM branches b
        WHERE b.is_active = TRUE AND b.operational_status <> 'Nonaktif'${codes.length ? ' AND b.branch_code IN (?)' : ''}`,
      codes.length ? [year, year, codes] : [year, year]
    );
    let branches = 0;
    let audited = 0;
    let exempt = 0;
    for (const r of dueRows) {
      const required = Boolean(r.done) || r.last_year === null || year - Number(r.last_year) >= Number(r.iv);
      if (!required) exempt += 1;
      else {
        branches += 1;
        if (r.done) audited += 1;
      }
    }
    const pct = (c, nc) => (Number(c) + Number(nc) > 0 ? (Number(c) / (Number(c) + Number(nc))) * 100 : null);

    const [categories] = ids.length
      ? await pool.query(
          `SELECT c.category_name AS name, COUNT(*) AS count,
                  SUM(r.severity='MAJOR') AS major, SUM(r.severity='MINOR') AS minor, SUM(r.severity='OBSERVATION') AS obs
             FROM audit_item_results r
             JOIN checklist_items i ON i.id = r.checklist_item_id
             JOIN checklist_categories c ON c.id = i.category_id
            WHERE r.result_status = 'NC' AND r.audit_session_id IN (?)
            GROUP BY c.id, c.category_name ORDER BY count DESC LIMIT 5`,
          [ids]
        )
      : [[]];

    // Pembanding tahun lalu per kategori (kategori yang sama, filter cabang yang sama)
    let prevMap = null;
    if (prevIds.length && categories.length) {
      const [pc] = await pool.query(
        `SELECT c.category_name AS name, COUNT(*) AS count
           FROM audit_item_results r
           JOIN checklist_items i ON i.id = r.checklist_item_id
           JOIN checklist_categories c ON c.id = i.category_id
          WHERE r.result_status = 'NC' AND r.audit_session_id IN (?) GROUP BY c.id, c.category_name`,
        [prevIds]
      );
      prevMap = Object.fromEntries(pc.map((r) => [r.name, Number(r.count)]));
    }

    // Temuan kritis = NC belum tuntas yang sudah lewat tenggat (overdue) ATAU tenggatnya terdekat
    // (Major < 15 hari, Minor/Observasi < 30 hari, selaras dengan Pengingat Tenggat Audit).
    const [[extra]] = ids.length
      ? await pool.query(
          `SELECT COALESCE(SUM(followup_status <> 'COMPLETED' AND due_date < CURDATE()), 0) AS overdue,
                  COALESCE(SUM(followup_status <> 'COMPLETED' AND due_date >= CURDATE()
                               AND due_date < DATE_ADD(CURDATE(), INTERVAL IF(severity = 'MAJOR', 15, 30) DAY)), 0) AS due_soon,
                  COALESCE(SUM(followup_status = 'COMPLETED' AND review_status IS NULL), 0) AS awaiting
             FROM audit_item_results WHERE result_status = 'NC' AND audit_session_id IN (?)`,
          [ids]
        )
      : [[{ overdue: 0, due_soon: 0, awaiting: 0 }]];

    // Status tindak lanjut NCR (Major + Minor saja; Observasi tidak dihitung), opsional dipersempit per kategori
    const catJoin = category ? 'JOIN checklist_items i ON i.id = r.checklist_item_id JOIN checklist_categories c ON c.id = i.category_id' : '';
    const catWhere = category ? ' AND c.category_name = ?' : '';
    const catParams = category ? [category] : [];
    const [[fu]] = ids.length
      ? await pool.query(
          `SELECT COALESCE(SUM(r.review_status = 'ACCEPTED' OR s.status = 'CLOSED'), 0) AS done,
                  COALESCE(SUM(NOT (r.review_status = 'ACCEPTED' OR s.status = 'CLOSED') AND r.followup_status = 'COMPLETED'), 0) AS review,
                  COALESCE(SUM(NOT (r.review_status = 'ACCEPTED' OR s.status = 'CLOSED') AND r.followup_status <> 'COMPLETED' AND r.due_date < CURDATE()), 0) AS overdue,
                  COALESCE(SUM(NOT (r.review_status = 'ACCEPTED' OR s.status = 'CLOSED') AND r.followup_status <> 'COMPLETED' AND (r.due_date IS NULL OR r.due_date >= CURDATE())), 0) AS process
             FROM audit_item_results r JOIN audit_sessions s ON s.id = r.audit_session_id ${catJoin}
            WHERE r.result_status = 'NC' AND r.severity IN ('MAJOR', 'MINOR') AND r.audit_session_id IN (?)${catWhere}`,
          [ids, ...catParams]
        )
      : [[{ done: 0, review: 0, overdue: 0, process: 0 }]];

    // Cabang yang masih punya NCR (Major/Minor) belum close: urut terlambat terbanyak, lalu NCR terbanyak. Ikut kategori terpilih.
    const [openRows] = ids.length
      ? await pool.query(
          `SELECT b.branch_code AS code, b.branch_name AS name, MIN(s.compliance_score) AS score,
                  COUNT(*) AS total, SUM(r.severity = 'MAJOR') AS major, SUM(r.severity = 'MINOR') AS minor,
                  SUM(r.followup_status <> 'COMPLETED' AND r.due_date < CURDATE()) AS overdue,
                  DATE_FORMAT(MIN(CASE WHEN r.followup_status <> 'COMPLETED' THEN r.due_date END), '%Y-%m-%d') AS next_due
             FROM audit_item_results r
             JOIN audit_sessions s ON s.id = r.audit_session_id
             JOIN branches b ON b.id = s.branch_id ${catJoin}
            WHERE r.result_status = 'NC' AND r.severity IN ('MAJOR', 'MINOR') AND r.audit_session_id IN (?)
              AND s.status <> 'CLOSED' AND (r.review_status IS NULL OR r.review_status <> 'ACCEPTED')${catWhere}
            GROUP BY b.id
            ORDER BY overdue DESC, total DESC, b.branch_code
            LIMIT 60`,
          [ids, ...catParams]
        )
      : [[]];

    // Realisasi jadwal: dibagi total sesi audit yang TERJADWAL pada tahun terpilih (bukan angka tetap).
    // Terjadwal = seluruh sesi (Draft/Open/In Process/Closed) pada tahun tsb; selesai = sesi yang sudah dikirim (bukan Draft).
    const [[sched]] = await pool.query(
      `SELECT COUNT(*) AS total, COALESCE(SUM(s.status <> 'DRAFT'), 0) AS done
         FROM audit_sessions s JOIN branches b ON b.id = s.branch_id
        WHERE s.audit_year IN (?) AND b.is_active = TRUE${codes.length ? ' AND b.branch_code IN (?)' : ''}`,
      codes.length ? [years, codes] : [years]
    );

    const now = pct(k.c, k.nc);
    const before = pct(prev.c, prev.nc);
    res.json({
      success: true,
      data: {
        kpi: {
          score: now === null ? null : Math.round(now * 10) / 10,
          delta: now !== null && before !== null ? Math.round((now - before) * 10) / 10 : null,
          c: Number(k.c), nc: Number(k.nc), na: Number(k.na),
          major: Number(k.major), minor: Number(k.minor), obs: Number(k.obs),
          open: Number(k.open), process: Number(k.process), closed: Number(k.closed),
          audited, branches, exempt, overdue: Number(extra.overdue), dueSoon: Number(extra.due_soon), awaiting: Number(extra.awaiting),
          critical: Number(extra.overdue) + Number(extra.due_soon),
          scheduled: Number(sched.total), completed: Number(sched.done),
          // Total Temuan hanya Major + Minor; pembanding = tahun sebelumnya (null bila tahun itu belum ada audit)
          prevNcr: prevIds.length ? Number(prev.major) + Number(prev.minor) : null,
        },
        followup: { done: Number(fu.done), review: Number(fu.review), overdue: Number(fu.overdue), process: Number(fu.process) },
        openBranches: openRows.map((r) => ({
          code: r.code, name: r.name, score: r.score === null ? null : Number(r.score),
          total: Number(r.total), major: Number(r.major), minor: Number(r.minor), overdue: Number(r.overdue), nextDue: r.next_due || null,
        })),
        categories: categories.map((c) => ({
          ...c, count: Number(c.count), major: Number(c.major), minor: Number(c.minor), obs: Number(c.obs),
          prev: prevMap ? prevMap[c.name] ?? 0 : null,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /dashboard/compare?years=2024,2025,2026&stations=A,B
 * Perbandingan antar tahun: satu entri per tahun berisi skor tahunan, jumlah temuan, dan skor tiap kuartal.
 * Mengikuti filter cabang saja (status adalah kondisi saat ini, bukan sifat tahun).
 */
exports.getComparison = async (req, res, next) => {
  try {
    const years = [...new Set(String(req.query.years || '').split(',').map((y) => Number(y.trim())).filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100))]
      .sort((a, b) => a - b)
      .slice(-8);
    const codes = String(req.query.stations || '').split(',').map((c) => c.trim()).filter(Boolean).slice(0, 200);
    const pct = (c, nc) => (Number(c) + Number(nc) > 0 ? Math.round((Number(c) / (Number(c) + Number(nc))) * 1000) / 10 : null);

    const data = await Promise.all(
      years.map(async (y) => {
        const ids = await effectiveSessionIds(y, codes, null);
        if (!ids.length) return { year: String(y), audits: 0, score: null, nc: 0, major: 0, minor: 0, obs: 0, quarters: [null, null, null, null] };
        const k = await sumSessions(ids);
        const [qs] = await pool.query(
          'SELECT QUARTER(audit_date) AS q, SUM(total_c) AS c, SUM(total_nc) AS nc FROM audit_sessions WHERE id IN (?) GROUP BY q',
          [ids]
        );
        return {
          year: String(y),
          audits: ids.length,
          score: pct(k.c, k.nc),
          nc: Number(k.nc),
          major: Number(k.major),
          minor: Number(k.minor),
          obs: Number(k.obs),
          quarters: [1, 2, 3, 4].map((q) => {
            const r = qs.find((x) => Number(x.q) === q);
            return r ? pct(r.c, r.nc) : null;
          }),
        };
      })
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /photos?station=&year=&result=C|NC&limit=&offset=
 * Dipaginasi di server (galeri bisa berisi ribuan foto). Respons: { items, total, c, nc }
 * dengan c/nc = jumlah per kategori untuk filter cabang + tahun yang aktif.
 */
exports.getPhotos = async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 48, 1), 120);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const where = ["r.result_status IN ('C', 'NC')", "JSON_LENGTH(COALESCE(r.finding_photos, JSON_ARRAY())) > 0"];
    const params = [];
    if (req.query.station && req.query.station !== 'Semua') {
      where.push('b.branch_code = ?');
      params.push(String(req.query.station));
    }
    if (/^\d{4}$/.test(String(req.query.year || ''))) {
      where.push('s.audit_year = ?');
      params.push(Number(req.query.year));
    }
    const base = `FROM audit_item_results r
         JOIN audit_sessions s ON s.id = r.audit_session_id
         JOIN branches b ON b.id = s.branch_id
        WHERE ${where.join(' AND ')}`;

    const [counts] = await pool.query(`SELECT r.result_status AS st, COUNT(*) AS n ${base} GROUP BY r.result_status`, params);
    const c = Number(counts.find((x) => x.st === 'C')?.n || 0);
    const nc = Number(counts.find((x) => x.st === 'NC')?.n || 0);
    const result = ['C', 'NC'].includes(req.query.result) ? req.query.result : null;
    const total = result === 'C' ? c : result === 'NC' ? nc : c + nc;

    const [rows] = await pool.query(
      `SELECT r.id, r.checklist_item_id, r.result_status, r.severity, r.followup_status, r.review_status, r.auditor_notes, r.finding_photos,
              s.id AS session_id, s.audit_year, s.audit_date, s.status AS session_status, b.branch_code,
              (SELECT e.full_name FROM audit_session_auditors sa JOIN employees e ON e.id = sa.employee_id
                WHERE sa.audit_session_id = s.id ORDER BY sa.role_in_session = 'LEAD' DESC LIMIT 1) AS auditor
         ${base}${result ? ' AND r.result_status = ?' : ''}
        ORDER BY s.audit_date DESC, r.id DESC
        LIMIT ? OFFSET ?`,
      [...params, ...(result ? [result] : []), limit, offset]
    );
    const items = rows.map((r) => {
      const list = parseJson(r.finding_photos);
      return {
        id: `p${r.id}`,
        sessionId: r.session_id,
        station: r.branch_code,
        year: String(r.audit_year),
        itemId: String(r.checklist_item_id),
        result: r.result_status,
        severity: r.severity || undefined,
        findingStatus:
          r.result_status === 'C'
            ? null
            : r.review_status === 'ACCEPTED' || r.session_status === 'CLOSED'
              ? FINDING_STATUS.CLOSED
              : r.followup_status === 'COMPLETED' ? FINDING_STATUS.IN_PROCESS : FINDING_STATUS.OPEN,
        note: r.auditor_notes || '',
        auditor: r.auditor || '-',
        date: fmtDay(r.audit_date),
        src: list[0]?.url || '',
      };
    });
    res.json({ success: true, data: { items, total, c, nc } });
  } catch (err) {
    next(err);
  }
};

exports.getBranchHistory = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT s.id, s.audit_year, s.audit_date, s.method, s.status, s.total_c, s.total_nc, s.total_na, s.compliance_score,
              (SELECT GROUP_CONCAT(e.full_name ORDER BY sa.role_in_session = 'LEAD' DESC SEPARATOR '|')
                 FROM audit_session_auditors sa JOIN employees e ON e.id = sa.employee_id WHERE sa.audit_session_id = s.id) AS auditors
         FROM audit_sessions s JOIN branches b ON b.id = s.branch_id
        WHERE b.branch_code = ? AND s.status <> 'DRAFT' ORDER BY s.audit_date DESC`,
      [req.params.code]
    );
    res.json({
      success: true,
      data: rows.map((r) => ({
        year: String(r.audit_year),
        auditDate: fmtDay(r.audit_date),
        method: r.method,
        auditors: r.auditors ? r.auditors.split('|') : [],
        c: r.total_c, nc: r.total_nc, na: r.total_na,
        score: Number(r.compliance_score),
        status: r.status,
      })),
    });
  } catch (err) {
    next(err);
  }
};
