const pool = require('../config/db');

/** Aksi yang dicatat. Label tampilannya ada di frontend (activity-view). */
const ACTIONS = [
  'LOGIN', 'SESSION_CREATE', 'SESSION_UPDATE', 'SESSION_SUBMIT', 'SESSION_STATUS', 'SESSION_CLOSE', 'SESSION_DELETE',
  'ITEM_EDIT', 'FOLLOWUP_SUBMIT', 'FOLLOWUP_ACCEPT', 'FOLLOWUP_REJECT', 'LINK_CREATE', 'LINK_REVOKE', 'MASTER',
];

/**
 * Catat aktivitas. Tidak pernah melempar galat: kegagalan log tidak boleh menggagalkan pekerjaan utama.
 * `user` = req.user (staf); untuk pihak bandara beri { actorName, actorType: 'LINK' }.
 */
async function logActivity({ db = pool, user = null, actorName = null, actorType = 'STAFF', action, sessionId = null, branchCode = null, year = null, itemId = null, summary }) {
  try {
    let code = branchCode;
    let yr = year;
    if (sessionId && (!code || !yr)) {
      const [[s]] = await pool.query(
        'SELECT b.branch_code, s.audit_year FROM audit_sessions s JOIN branches b ON b.id = s.branch_id WHERE s.id = ?',
        [sessionId]
      );
      if (s) {
        code = code || s.branch_code;
        yr = yr || s.audit_year;
      }
    }
    await db.query(
      `INSERT INTO activity_logs (actor_id, actor_name, actor_type, action, session_id, branch_code, audit_year, item_id, summary)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [user?.id ?? null, String(user?.name ?? actorName ?? 'Sistem').slice(0, 160), user ? 'STAFF' : actorType, action, sessionId, code, yr, itemId, String(summary).slice(0, 400)]
    );
  } catch (err) {
    console.error('Gagal mencatat log aktivitas:', err.message);
  }
}

module.exports = { logActivity, ACTIONS };
