const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const pool = require('../config/db');
const { recalculateSessionMetrics } = require('../services/sessionService');
const { issueSession, toPublicUser } = require('../middlewares/authMiddleware');
const { signMedia } = require('../utils/mediaToken');
const { verifyPassword, hashPassword } = require('../utils/password');
const limiter = require('../utils/rateLimit');
const { fmtDay, daysUntil, FINDING_STATUS } = require('../utils/format');
const { httpError, withTransaction, parseJson } = require('../utils/http');
const { logActivity } = require('../utils/activity');
const { APPLICABLE_SQL, LEAF_SQL } = require('../utils/isago');

const { UPLOAD_ROOT, uploadPath } = require('../config/paths');

const RESULTS = ['C', 'NC', 'NA'];
const SEVERITIES = ['MAJOR', 'MINOR', 'OBSERVATION'];
const METHODS = ['On-Site', 'Online'];
// NC biasanya baru tuntas 2-3 bulan setelah audit, jadi tenggatnya dibuat selaras (hari sejak audit dikirim)
const DUE_DAYS = { MAJOR: 60, MINOR: 90, OBSERVATION: 90 };
// Setelah revisi diminta, pihak bandara diberi waktu tambahan agar temuan tidak langsung berstatus terlambat
const REVISION_DAYS = 14;

const toId = (v, label) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw httpError(400, `${label} tidak valid`);
  return n;
};
/** Validasi daftar ID auditor: harus ada dan aktif. Urutan dipertahankan (yang pertama menjadi LEAD). */
async function resolveAuditors(conn, ids) {
  const [found] = await conn.query('SELECT id FROM employees WHERE id IN (?) AND is_active = TRUE', [ids]);
  const ok = new Set(found.map((e) => e.id));
  if (ids.some((id) => !ok.has(id))) throw httpError(400, 'Ada auditor yang tidak ditemukan atau sudah nonaktif');
  return ids;
}

/** Daftar ID dari body: bilangan bulat positif, unik, maksimal 20. */
const parseIds = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 20);

/** Tanggal kalender valid (menolak 2026-02-31 yang diam-diam diubah menjadi 3 Maret). */
const isDate = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

/** Hapus berkas upload (hanya di dalam folder uploads). */
const removeUpload = (url) => {
  const file = uploadPath(url);
  if (file) fs.rmSync(file, { force: true });
};

/**
 * Muat sesi (opsional dikunci). Seluruh pengguna yang login (auditor maupun verifikator) boleh mengisi dan
 * mengelola sesi; satu-satunya pembeda hak akses adalah Master Data (khusus verifikator, lihat routes).
 */
async function loadSession(conn, sessionId, user, { lock = false } = {}) {
  const [[session]] = await conn.query(
    `SELECT id, status, created_by_id, is_isago FROM audit_sessions WHERE id = ? ${lock ? 'FOR UPDATE' : ''}`,
    [sessionId]
  );
  if (!session) throw httpError(404, 'Sesi tidak ditemukan');
  return session;
}

/** Item ceklis harus berlaku untuk sesi: item ISAGO hanya boleh diisi pada sesi ISAGO. */
async function assertItemApplies(conn, session, itemId) {
  const [[row]] = await conn.query(
    `SELECT 1 AS ok FROM checklist_items i JOIN checklist_categories c ON c.id = i.category_id WHERE i.id = ? AND ${APPLICABLE_SQL}`,
    [itemId, session.is_isago ? 1 : 0]
  );
  if (!row) throw httpError(409, 'Item ceklis ini khusus audit ISAGO dan tidak berlaku untuk sesi ini');
}

// 0. Autentikasi ------------------------------------------------------------
const DUMMY_HASH = `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`;
exports.login = async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!email || !password) throw httpError(400, 'Email dan kata sandi wajib diisi');

    const key = `${req.ip}|${email}`;
    // Pembatas kedua per IP (lebih longgar) agar penebakan banyak email dari satu sumber (credential stuffing) tetap terhenti
    const ipKey = `login-ip|${req.ip}`;
    if (limiter.isBlocked(key) || limiter.isBlocked(ipKey, 40)) throw httpError(429, 'Terlalu banyak percobaan masuk, coba lagi dalam 15 menit');

    const [[user]] = await pool.query(
      `SELECT id, email, full_name, position, role, password_hash, token_version
         FROM employees WHERE email = ? AND is_active = TRUE LIMIT 1`,
      [email]
    );

    // Akun tak dikenal tetap menjalankan verifikasi (hash tiruan) agar waktu respons tidak membocorkan keberadaan email
    const passwordOk = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !passwordOk) {
      limiter.recordFail(key);
      limiter.recordFail(ipKey);
      throw httpError(401, 'Email atau kata sandi tidak sesuai');
    }
    limiter.reset(key);
    void logActivity({ actorName: user.full_name, user: { id: user.id, name: user.full_name }, action: 'LOGIN', summary: 'Masuk ke portal' });

    res.json({ success: true, data: { ...issueSession(user), user: toPublicUser(user) } });
  } catch (err) {
    next(err);
  }
};

exports.changePassword = async (req, res, next) => {
  try {
    const current = String(req.body.current_password || '');
    const next_ = String(req.body.new_password || '');
    if (!current || !next_) throw httpError(400, 'Kata sandi lama dan baru wajib diisi');
    if (next_.length < 8) throw httpError(400, 'Kata sandi baru minimal 8 karakter');
    if (next_ === current) throw httpError(400, 'Kata sandi baru harus berbeda dari yang lama');

    const [[user]] = await pool.query('SELECT password_hash FROM employees WHERE id = ?', [req.user.id]);
    if (!user || !(await verifyPassword(current, user.password_hash))) throw httpError(400, 'Kata sandi lama tidak sesuai');

    // token_version naik -> semua token lama (termasuk di perangkat lain) tidak berlaku; sesi ini diberi token baru
    await pool.query('UPDATE employees SET password_hash = ?, token_version = token_version + 1 WHERE id = ?', [
      await hashPassword(next_),
      req.user.id,
    ]);
    const [[fresh]] = await pool.query(
      'SELECT id, email, full_name, position, role, token_version FROM employees WHERE id = ?',
      [req.user.id]
    );
    res.json({ success: true, data: issueSession(fresh) });
  } catch (err) {
    next(err);
  }
};

exports.getMe = (req, res) =>
  res.json({
    success: true,
    data: {
      user: req.user,
      mediaToken: signMedia({ uid: req.user.id, tv: req.auth.tv, jti: req.auth.jti, exp: req.auth.exp }),
    },
  });

/** Cabut token yang sedang dipakai (logout di perangkat ini saja). */
exports.logout = async (req, res, next) => {
  try {
    if (req.auth?.jti && req.auth.jti !== 'legacy') {
      await pool.query('INSERT IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, FROM_UNIXTIME(?))', [req.auth.jti, req.auth.exp]);
      await pool.query('DELETE FROM revoked_tokens WHERE expires_at < NOW()');
    }
    res.json({ success: true, data: { loggedOutAt: new Date().toISOString() } });
  } catch (err) {
    next(err);
  }
};

// 1. Buat sesi baru ---------------------------------------------------------
exports.createSession = async (req, res, next) => {
  try {
    const { branch_code, audit_date, method = 'On-Site' } = req.body;
    const end_date = req.body.end_date || null;
    const teamIds = parseIds(req.body.auditor_ids);
    if (!branch_code) throw httpError(400, 'Kode cabang wajib diisi');
    if (!isDate(audit_date)) throw httpError(400, 'Tanggal audit wajib diisi (format YYYY-MM-DD)');
    if (end_date !== null && (!isDate(end_date) || end_date < audit_date)) throw httpError(400, 'Tanggal selesai harus valid dan tidak lebih awal dari tanggal mulai');
    if (!METHODS.includes(method)) throw httpError(400, 'Metode audit tidak valid');

    const year = Number(audit_date.slice(0, 4));

    const sessionId = await withTransaction(async (conn) => {
      const [[branch]] = await conn.query(
        'SELECT id, is_isago FROM branches WHERE branch_code = ? AND is_active = TRUE AND operational_status <> \'Nonaktif\' FOR UPDATE',
        [branch_code]
      );
      if (!branch) throw httpError(400, 'Cabang tidak ditemukan atau tidak aktif');

      const [[dup]] = await conn.query(
        'SELECT COUNT(*) AS n FROM audit_sessions WHERE branch_id = ? AND audit_year = ?',
        [branch.id, year]
      );
      if (dup.n > 0) throw httpError(409, `Cabang ini sudah memiliki sesi audit pada tahun ${year}`);

      const team = teamIds.length ? await resolveAuditors(conn, teamIds) : [req.user.id];

      const [ins] = await conn.query(
        `INSERT INTO audit_sessions (branch_id, audit_year, audit_date, audit_end_date, method, is_isago, status, created_by_id)
         VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
        // Penanda ISAGO sesi mengikuti cabang (bawaan: bukan ISAGO) kecuali diatur eksplisit saat membuat sesi
        [branch.id, year, audit_date, end_date, method, req.body.is_isago === undefined ? Boolean(branch.is_isago) : req.body.is_isago === true, req.user.id]
      );
      await conn.query(
        'INSERT INTO audit_session_auditors (audit_session_id, employee_id, role_in_session) VALUES ?',
        [team.map((id, i) => [ins.insertId, id, i === 0 ? 'LEAD' : 'MEMBER'])]
      );
      return ins.insertId;
    });
    void logActivity({ user: req.user, action: 'SESSION_CREATE', sessionId, summary: `Membuat sesi audit ${branch_code} tahun ${year}` });
    res.status(201).json({ success: true, data: { sessionId } });
  } catch (err) {
    next(err);
  }
};

/** Tahap tindak lanjut satu NC: OPEN (belum diisi), SUBMITTED (menunggu auditor), ACCEPTED (diterima), REJECTED (perlu revisi). */
function followupStage(r, sessionStatus) {
  if (r.review_status === 'ACCEPTED' || sessionStatus === 'CLOSED') return 'ACCEPTED';
  if (r.followup_status === 'COMPLETED') return 'SUBMITTED';
  return r.review_status === 'REJECTED' ? 'REJECTED' : 'OPEN';
}

// 2. Hasil per item satu sesi ----------------------------------------------
exports.getSessionResults = async (req, res, next) => {
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const session = await loadSession(pool, sessionId, req.user);
    const [rows] = await pool.query('SELECT * FROM audit_item_results WHERE audit_session_id = ?', [sessionId]);
    const [versions] = await pool.query(
      `SELECT v.*, rv.full_name AS reviewer_name FROM followup_versions v LEFT JOIN employees rv ON rv.id = v.reviewed_by_id
        WHERE v.audit_session_id = ? ORDER BY v.checklist_item_id, v.version`,
      [sessionId]
    );
    const history = new Map();
    for (const v of versions) {
      if (!history.has(v.checklist_item_id)) history.set(v.checklist_item_id, []);
      history.get(v.checklist_item_id).push({
        version: v.version,
        notes: v.notes,
        photoUrl: v.photo_url,
        by: v.submitted_by_name,
        byEmail: v.submitted_by_email || null,
        source: v.source,
        at: v.created_at,
        reviewStatus: v.review_status,
        reviewNotes: v.review_notes,
        reviewedBy: v.reviewer_name || null,
        reviewedAt: v.reviewed_at,
      });
    }

    const data = rows.map((r) => {
      const finding = parseJson(r.finding_photos)[0];
      const followup = parseJson(r.followup_photos)[0];
      const stage = r.result_status === 'NC' ? followupStage(r, session.status) : null;
      const findingStatus = stage === null ? null : stage === 'ACCEPTED' ? FINDING_STATUS.CLOSED : stage === 'SUBMITTED' ? FINDING_STATUS.IN_PROCESS : FINDING_STATUS.OPEN;
      return {
        itemId: String(r.checklist_item_id),
        status: r.result_status,
        severity: r.severity,
        notes: r.auditor_notes || '',
        reference: r.nc_reference || '',
        photoUrl: finding?.url || null,
        updatedAt: r.updated_at,
        pic: r.pic || null,
        dueDaysLimit: r.due_days,
        dueDate: r.due_date ? fmtDay(r.due_date) : null,
        dueDateFull: r.due_date ? fmtDay(r.due_date) : null,
        daysRemaining: r.due_date ? daysUntil(r.due_date) : null,
        findingStatus,
        stage,
        followupNote: r.followup_notes || null,
        followupPhotoUrl: followup?.url || null,
        followupBy: r.followup_by_name || null,
        followupByEmail: r.followup_by_email || null,
        followupAt: r.followup_updated_at || null,
        reviewNotes: r.review_status === 'REJECTED' ? r.review_notes || null : null,
        history: history.get(r.checklist_item_id) || [],
      };
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// 3. Simpan otomatis (tenggat MAJOR 60 hari, MINOR/OBSERVATION 90 hari, dihitung saat dikirim; lihat DUE_DAYS)
exports.autosaveItem = async (req, res, next) => {
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const itemId = toId(req.params.itemId, 'ID item');
    const { result_status = null, severity = null, auditor_notes = null } = req.body;
    // Referensi ketidaksesuaian (klausul/regulasi/manual yang dilanggar): hanya relevan untuk NC, opsional
    let ncRef = req.body.nc_reference === undefined || req.body.nc_reference === null ? null : String(req.body.nc_reference).trim().slice(0, 500) || null;
    if (result_status !== null && !RESULTS.includes(result_status)) throw httpError(400, 'Status hasil tidak valid');
    if (severity !== null && !SEVERITIES.includes(severity)) throw httpError(400, 'Tingkat temuan tidak valid');
    let notes = auditor_notes === null ? null : String(auditor_notes).slice(0, 10000);
    const staleFiles = [];

    await withTransaction(async (conn) => {
      const session = await loadSession(conn, sessionId, req.user, { lock: true, edit: true });
      if (session.status !== 'DRAFT') throw httpError(409, 'Sesi sudah dikirim dan tidak dapat diubah');

      const [[item]] = await conn.query('SELECT default_severity FROM checklist_items WHERE id = ?', [itemId]);
      if (!item) throw httpError(404, 'Item ceklis tidak ditemukan');
      await assertItemApplies(conn, session, itemId);

      const [[prev]] = await conn.query(
        'SELECT result_status, finding_photos FROM audit_item_results WHERE audit_session_id = ? AND checklist_item_id = ? FOR UPDATE',
        [sessionId, itemId]
      );

      // Pilihan berubah (mis. NC -> C, C -> NA): foto & catatan lama tidak relevan lagi, kosongkan.
      // NA tidak menyimpan catatan/foto sama sekali.
      const changed = Boolean(prev && prev.result_status && prev.result_status !== result_status);
      const clearEvidence = changed || result_status === 'NA' || result_status === null || req.body.clear_evidence === true;
      let keepPhotos = null; // null = jangan ubah kolom foto
      if (clearEvidence) {
        notes = null;
        ncRef = null;
        parseJson(prev?.finding_photos).forEach((p) => staleFiles.push(p.url));
        keepPhotos = '[]';
      }

      const isNC = result_status === 'NC';
      const sev = isNC ? severity || item.default_severity : null;

      await conn.query(
        `INSERT INTO audit_item_results
           (audit_session_id, checklist_item_id, result_status, severity, due_days, auditor_notes, nc_reference, followup_status, finding_photos, last_updated_by_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, JSON_ARRAY()), ?)
         ON DUPLICATE KEY UPDATE
           result_status = VALUES(result_status), severity = VALUES(severity), due_days = VALUES(due_days),
           auditor_notes = VALUES(auditor_notes), nc_reference = VALUES(nc_reference), followup_status = VALUES(followup_status),
           finding_photos = IF(? IS NULL, finding_photos, JSON_ARRAY()),
           last_updated_by_id = VALUES(last_updated_by_id)`,
        [sessionId, itemId, result_status, sev, sev ? DUE_DAYS[sev] : null, notes, isNC ? ncRef : null, isNC ? 'OPEN' : 'NONE', keepPhotos, req.user.id, keepPhotos]
      );
      await recalculateSessionMetrics(conn, sessionId);
    });
    staleFiles.forEach(removeUpload); // hapus berkas fisik hanya setelah commit berhasil
    res.json({ success: true, data: { savedAt: new Date().toISOString() } });
  } catch (err) {
    next(err);
  }
};

// 4. Unggah foto temuan (dikonversi ke .webp). Tindak lanjut diisi pihak bandara lewat tautan, bukan di sini. ----
exports.uploadItemPhoto = async (req, res, next) => {
  let writtenFile = null;
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const itemId = toId(req.params.itemId, 'ID item');
    const slot = req.body.slotIndex === undefined ? 0 : Number(req.body.slotIndex);
    if (!Number.isInteger(slot) || slot < 0 || slot > 9) throw httpError(400, 'Slot foto tidak valid');
    if (!req.file) throw httpError(400, 'File foto tidak ditemukan');

    // Pemeriksaan murah sebelum memproses gambar
    const pre = await loadSession(pool, sessionId, req.user);
    if (pre.status === 'CLOSED') throw httpError(409, 'Sesi sudah ditutup, foto temuan tidak dapat diubah');

    let buffer;
    try {
      buffer = await sharp(req.file.buffer, { limitInputPixels: 50_000_000 }).rotate().resize({ width: 1280, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    } catch {
      throw httpError(400, 'File bukan gambar yang valid');
    }

    const url = `/uploads/findings/s${sessionId}_i${itemId}_slot${slot}_${Date.now()}.webp`;
    const photo = { slot, url, sizeKb: Math.round(buffer.length / 1024), uploadedBy: req.user.id, uploadedAt: new Date().toISOString() };
    const oldFiles = [];

    await withTransaction(async (conn) => {
      const session = await loadSession(conn, sessionId, req.user, { lock: true });
      if (session.status === 'CLOSED') throw httpError(409, 'Sesi sudah ditutup, foto temuan tidak dapat diubah');
      await assertItemApplies(conn, session, itemId);
      const [[row]] = await conn.query(
        'SELECT result_status, finding_photos AS photos FROM audit_item_results WHERE audit_session_id = ? AND checklist_item_id = ? FOR UPDATE',
        [sessionId, itemId]
      );
      if (row?.result_status === 'NA') throw httpError(409, 'Item berstatus NA tidak memerlukan foto');

      const photos = parseJson(row?.photos).filter((p) => {
        if (Number(p.slot) !== slot) return true;
        oldFiles.push(p.url);
        return false;
      });
      photos.push(photo);

      fs.mkdirSync(path.join(UPLOAD_ROOT, 'findings'), { recursive: true });
      writtenFile = uploadPath(url);
      await fs.promises.writeFile(writtenFile, buffer);

      await conn.query(
        `INSERT INTO audit_item_results (audit_session_id, checklist_item_id, finding_photos, last_updated_by_id)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE finding_photos = VALUES(finding_photos), last_updated_by_id = VALUES(last_updated_by_id)`,
        [sessionId, itemId, JSON.stringify(photos), req.user.id]
      );
      await recalculateSessionMetrics(conn, sessionId);
    });

    oldFiles.forEach(removeUpload); // hapus berkas lama hanya setelah commit berhasil
    res.json({ success: true, data: { url } });
  } catch (err) {
    if (writtenFile) fs.rmSync(writtenFile, { force: true });
    next(err);
  }
};

// 5. Kirim sesi: DRAFT -> OPEN (atau CLOSED bila nihil temuan) --------------
exports.submitSession = async (req, res, next) => {
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const status = await withTransaction(async (conn) => {
      const session = await loadSession(conn, sessionId, req.user, { lock: true, edit: true });
      if (session.status !== 'DRAFT') throw httpError(409, 'Sesi sudah dikirim');

      const [[{ pending }]] = await conn.query(
        `SELECT COUNT(*) AS pending
           FROM checklist_items i
           JOIN checklist_categories c ON c.id = i.category_id
           LEFT JOIN audit_item_results r ON r.checklist_item_id = i.id AND r.audit_session_id = ?
          WHERE i.is_active = TRUE AND c.is_active = TRUE AND r.result_status IS NULL
            AND ${LEAF_SQL}
            AND ${APPLICABLE_SQL}`,
        [sessionId, session.is_isago ? 1 : 0]
      );
      if (pending > 0) throw httpError(400, `Masih ada ${pending} item ceklis yang belum diisi`);

      const [[{ incomplete }]] = await conn.query(
        `SELECT COUNT(*) AS incomplete FROM audit_item_results
          WHERE audit_session_id = ? AND result_status = 'NC'
            AND (auditor_notes IS NULL OR TRIM(auditor_notes) = '')`,
        [sessionId]
      );
      if (incomplete > 0) throw httpError(400, `${incomplete} temuan Non-Conformity belum memiliki rincian ketidaksesuaian`);

      await conn.query(
        "UPDATE audit_item_results SET due_date = DATE_ADD(CURDATE(), INTERVAL due_days DAY) WHERE audit_session_id = ? AND result_status = 'NC'",
        [sessionId]
      );
      await recalculateSessionMetrics(conn, sessionId);
      const [[{ nc }]] = await conn.query('SELECT total_nc AS nc FROM audit_sessions WHERE id = ?', [sessionId]);
      const newStatus = nc > 0 ? 'OPEN' : 'CLOSED';
      await conn.query('UPDATE audit_sessions SET status = ? WHERE id = ?', [newStatus, sessionId]);
      return newStatus;
    });
    void logActivity({ user: req.user, action: 'SESSION_SUBMIT', sessionId, summary: status === 'OPEN' ? 'Mengirim audit (ada temuan NC, status On Progress)' : 'Mengirim audit tanpa temuan (langsung Closed)' });
    res.json({ success: true, data: { status } });
  } catch (err) {
    next(err);
  }
};

// 6. Tinjau tindak lanjut satu NC: terima atau minta revisi (auditor lain tetap bisa mengisi NC lainnya) ----
exports.reviewFinding = async (req, res, next) => {
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const itemId = toId(req.params.itemId, 'ID item');
    const action = req.body.action;
    const notes = String(req.body.notes || '').trim().slice(0, 2000);
    if (!['ACCEPT', 'REJECT'].includes(action)) throw httpError(400, 'Aksi tidak valid');
    if (action === 'REJECT' && !notes) throw httpError(400, 'Alasan revisi wajib diisi agar pihak bandara tahu apa yang perlu diperbaiki');

    await withTransaction(async (conn) => {
      const session = await loadSession(conn, sessionId, req.user, { lock: true });
      if (!['OPEN', 'IN_PROCESS'].includes(session.status)) throw httpError(409, 'Sesi tidak berada pada tahap tindak lanjut');
      const [[row]] = await conn.query(
        `SELECT followup_status, review_status FROM audit_item_results
          WHERE audit_session_id = ? AND checklist_item_id = ? AND result_status = 'NC' FOR UPDATE`,
        [sessionId, itemId]
      );
      if (!row) throw httpError(404, 'Temuan tidak ditemukan');
      if (row.followup_status !== 'COMPLETED') throw httpError(409, 'Pihak bandara belum mengirim tindak lanjut untuk temuan ini');
      if (row.review_status) throw httpError(409, 'Tindak lanjut ini sudah ditinjau');

      const accept = action === 'ACCEPT';
      await conn.query(
        `UPDATE audit_item_results SET review_status = ?, review_notes = ?, reviewed_by_id = ?, reviewed_at = NOW()
             ${accept ? '' : `, followup_status = 'OPEN', due_date = GREATEST(COALESCE(due_date, CURDATE()), DATE_ADD(CURDATE(), INTERVAL ${REVISION_DAYS} DAY))`}
          WHERE audit_session_id = ? AND checklist_item_id = ?`,
        [accept ? 'ACCEPTED' : 'REJECTED', notes || null, req.user.id, sessionId, itemId]
      );
      await conn.query(
        `UPDATE followup_versions SET review_status = ?, review_notes = ?, reviewed_by_id = ?, reviewed_at = NOW()
          WHERE audit_session_id = ? AND checklist_item_id = ?
          ORDER BY version DESC LIMIT 1`,
        [accept ? 'ACCEPTED' : 'REJECTED', notes || null, req.user.id, sessionId, itemId]
      );
      await recalculateSessionMetrics(conn, sessionId);
    });
    void logActivity({
      user: req.user, sessionId, itemId,
      action: action === 'ACCEPT' ? 'FOLLOWUP_ACCEPT' : 'FOLLOWUP_REJECT',
      summary: action === 'ACCEPT' ? 'Menerima tindak lanjut temuan' : `Meminta revisi tindak lanjut: ${notes}`,
    });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

// 7. Tutup audit (Closed): hanya bila seluruh NC sudah diterima ----------------
exports.verifySession = async (req, res, next) => {
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const notes = String(req.body.notes || '').trim() || null;
    if (req.body.action !== 'APPROVE_CLOSE') throw httpError(400, 'Aksi tidak valid');

    await withTransaction(async (conn) => {
      const session = await loadSession(conn, sessionId, req.user, { lock: true });
      if (!['OPEN', 'IN_PROCESS'].includes(session.status)) throw httpError(409, 'Sesi tidak berada pada tahap verifikasi');

      const [[{ pending }]] = await conn.query(
        `SELECT COUNT(*) AS pending FROM audit_item_results
          WHERE audit_session_id = ? AND result_status = 'NC' AND (review_status IS NULL OR review_status <> 'ACCEPTED')`,
        [sessionId]
      );
      if (pending > 0) throw httpError(409, `Masih ada ${pending} temuan yang belum diterima (belum diisi, menunggu verifikasi, atau perlu revisi)`);

      await conn.query(
        `UPDATE audit_sessions SET status = 'CLOSED', verified_by_id = ?, verified_at = NOW(),
           verification_notes = ?, revision_requested = FALSE, revision_notes = NULL
         WHERE id = ?`,
        [req.user.id, notes || 'Seluruh tindak lanjut telah diterima.', sessionId]
      );
    });
    void logActivity({ user: req.user, action: 'SESSION_CLOSE', sessionId, summary: 'Menutup audit (Closed): seluruh NC diterima' });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

// 8. Kelola sesi (khusus verifikator): ubah tim/tanggal/metode ---------------
exports.updateSession = async (req, res, next) => {
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const { audit_date, method } = req.body;
    const isagoGiven = req.body.is_isago !== undefined;
    const end_date = req.body.end_date; // undefined = tidak diubah, null/'' = hapus
    const teamIds = Array.isArray(req.body.auditor_ids) ? parseIds(req.body.auditor_ids) : null;
    if (audit_date !== undefined && !isDate(audit_date)) throw httpError(400, 'Format tanggal harus YYYY-MM-DD');
    if (end_date !== undefined && end_date !== null && end_date !== '' && !isDate(end_date)) throw httpError(400, 'Format tanggal selesai harus YYYY-MM-DD');
    if (method !== undefined && !METHODS.includes(method)) throw httpError(400, 'Metode audit tidak valid');
    if (teamIds && !teamIds.length) throw httpError(400, 'Minimal satu auditor harus ditugaskan');

    await withTransaction(async (conn) => {
      const session = await loadSession(conn, sessionId, req.user, { lock: true });
      if (session.status === 'CLOSED') throw httpError(409, 'Sesi yang sudah Closed tidak dapat diubah');

      if (isagoGiven) {
        const next = req.body.is_isago === true;
        if (next !== Boolean(session.is_isago)) {
          if (session.status !== 'DRAFT') throw httpError(409, 'Penanda ISAGO hanya dapat diubah saat sesi masih Draft');
          if (!next) {
            // Mematikan ISAGO akan menghilangkan item ISAGO dari ceklis; tolak bila sudah ada jawabannya agar skor tidak berubah diam-diam
            const [[{ n }]] = await conn.query(
              `SELECT COUNT(*) AS n FROM audit_item_results r
                 JOIN checklist_items i ON i.id = r.checklist_item_id JOIN checklist_categories c ON c.id = i.category_id
                WHERE r.audit_session_id = ? AND (r.result_status IS NOT NULL OR JSON_LENGTH(COALESCE(r.finding_photos, JSON_ARRAY())) > 0)
                  AND NOT ${APPLICABLE_SQL}`,
              [sessionId, 0]
            );
            if (n > 0) throw httpError(409, `Sudah ada ${n} jawaban pada item khusus ISAGO. Kosongkan jawaban tersebut terlebih dahulu sebelum mematikan penanda ISAGO.`);
          }
          await conn.query('UPDATE audit_sessions SET is_isago = ? WHERE id = ?', [next, sessionId]);
        }
      }

      if (audit_date !== undefined || end_date !== undefined) {
        const [[cur]] = await conn.query('SELECT audit_date, audit_end_date FROM audit_sessions WHERE id = ?', [sessionId]);
        const iso = (d) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null);
        const start = audit_date ?? iso(cur.audit_date);
        const end = end_date === undefined ? iso(cur.audit_end_date) : end_date || null;
        if (end && end < start) throw httpError(400, 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai');
        await conn.query('UPDATE audit_sessions SET audit_end_date = ? WHERE id = ?', [end, sessionId]);
      }
      if (audit_date !== undefined || method !== undefined) {
        await conn.query(
          'UPDATE audit_sessions SET audit_date = COALESCE(?, audit_date), audit_year = COALESCE(?, audit_year), method = COALESCE(?, method) WHERE id = ?',
          [audit_date ?? null, audit_date ? Number(audit_date.slice(0, 4)) : null, method ?? null, sessionId]
        );
      }
      if (teamIds) {
        await resolveAuditors(conn, teamIds);
        await conn.query('DELETE FROM audit_session_auditors WHERE audit_session_id = ?', [sessionId]);
        await conn.query(
          'INSERT INTO audit_session_auditors (audit_session_id, employee_id, role_in_session) VALUES ?',
          [teamIds.map((id, i) => [sessionId, id, i === 0 ? 'LEAD' : 'MEMBER'])]
        );
      }
    });
    void logActivity({ user: req.user, action: 'SESSION_UPDATE', sessionId, summary: 'Mengubah jadwal, metode, atau tim auditor sesi' });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

// 8b. Koreksi hasil satu item oleh verifikator: C/NC/NA, tingkat temuan, dan catatan audit ----
exports.adminEditItem = async (req, res, next) => {
  const staleFiles = [];
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const itemId = toId(req.params.itemId, 'ID item');
    const { result_status, severity = null } = req.body;
    if (!RESULTS.includes(result_status)) throw httpError(400, 'Status hasil tidak valid');
    if (severity !== null && !SEVERITIES.includes(severity)) throw httpError(400, 'Tingkat temuan tidak valid');
    const notes = req.body.auditor_notes === undefined || req.body.auditor_notes === null ? null : String(req.body.auditor_notes).trim().slice(0, 10000) || null;
    // undefined = biarkan nilai lama; string kosong = hapus
    const refGiven = req.body.nc_reference !== undefined;
    const ncRefEdit = refGiven && req.body.nc_reference !== null ? String(req.body.nc_reference).trim().slice(0, 500) || null : null;

    await withTransaction(async (conn) => {
      const session = await loadSession(conn, sessionId, req.user, { lock: true });
      if (session.status === 'CLOSED') throw httpError(409, 'Sesi sudah Closed. Ubah status sesi ke In Process / Open terlebih dahulu untuk mengedit.');

      const [[item]] = await conn.query('SELECT default_severity FROM checklist_items WHERE id = ?', [itemId]);
      if (!item) throw httpError(404, 'Item ceklis tidak ditemukan');
      await assertItemApplies(conn, session, itemId);
      const [[prev]] = await conn.query(
        `SELECT result_status, severity, due_date, finding_photos, followup_photos
           FROM audit_item_results WHERE audit_session_id = ? AND checklist_item_id = ? FOR UPDATE`,
        [sessionId, itemId]
      );

      const isNC = result_status === 'NC';
      const sev = isNC ? severity || prev?.severity || item.default_severity : null;
      const wasNC = prev?.result_status === 'NC';
      const submitted = session.status !== 'DRAFT';

      // Tenggat dihitung ulang hanya saat menjadi NC baru / tingkat temuan berubah (dan sesi sudah dikirim)
      const recomputeDue = isNC && submitted && (!wasNC || prev.severity !== sev || !prev.due_date);
      // Bukan NC lagi: bukti perbaikan tidak relevan. NA tidak menyimpan foto sama sekali.
      const clearFollowup = !isNC && Boolean(prev);
      if (clearFollowup) {
        parseJson(prev.followup_photos).forEach((p) => staleFiles.push(p.url));
        const [vers] = await conn.query('SELECT photo_url FROM followup_versions WHERE audit_session_id = ? AND checklist_item_id = ?', [sessionId, itemId]);
        vers.forEach((v) => v.photo_url && staleFiles.push(v.photo_url));
        await conn.query('DELETE FROM followup_versions WHERE audit_session_id = ? AND checklist_item_id = ?', [sessionId, itemId]);
      }
      const clearFinding = result_status === 'NA' && Boolean(prev);
      if (clearFinding) parseJson(prev.finding_photos).forEach((p) => staleFiles.push(p.url));

      if (!prev) {
        await conn.query(
          `INSERT INTO audit_item_results
             (audit_session_id, checklist_item_id, result_status, severity, due_days, due_date, auditor_notes, nc_reference, followup_status, finding_photos, last_updated_by_id)
           VALUES (?, ?, ?, ?, ?, ${recomputeDue ? 'DATE_ADD(CURDATE(), INTERVAL ? DAY)' : 'NULL'}, ?, ?, ?, JSON_ARRAY(), ?)`,
          [
            sessionId, itemId, result_status, sev, sev ? DUE_DAYS[sev] : null,
            ...(recomputeDue ? [DUE_DAYS[sev]] : []),
            notes, isNC ? ncRefEdit : null, isNC ? 'OPEN' : 'NONE', req.user.id,
          ]
        );
      } else {
        const sets = ['result_status = ?', 'severity = ?', 'due_days = ?', 'auditor_notes = ?', 'last_updated_by_id = ?'];
        const vals = [result_status, sev, sev ? DUE_DAYS[sev] : null, notes, req.user.id];
        if (!isNC) sets.push('due_date = NULL', 'nc_reference = NULL');
        else {
          if (refGiven) {
            sets.push('nc_reference = ?');
            vals.push(ncRefEdit);
          }
          if (recomputeDue) {
            sets.push('due_date = DATE_ADD(CURDATE(), INTERVAL ? DAY)');
            vals.push(DUE_DAYS[sev]);
          }
        }
        if (!wasNC && isNC) sets.push("followup_status = 'OPEN'");
        if (clearFollowup) sets.push("followup_status = 'NONE'", 'followup_notes = NULL', "followup_photos = JSON_ARRAY()", 'followup_by_name = NULL', 'followup_by_email = NULL', 'review_status = NULL', 'review_notes = NULL', 'reviewed_by_id = NULL', 'reviewed_at = NULL');
        if (clearFinding) sets.push("finding_photos = JSON_ARRAY()");
        await conn.query(
          `UPDATE audit_item_results SET ${sets.join(', ')} WHERE audit_session_id = ? AND checklist_item_id = ?`,
          [...vals, sessionId, itemId]
        );
      }
      await recalculateSessionMetrics(conn, sessionId);
    });
    staleFiles.forEach(removeUpload);
    void logActivity({ user: req.user, action: 'ITEM_EDIT', sessionId, itemId, summary: `Mengoreksi hasil item menjadi ${result_status}${result_status === 'NC' ? ` (${severity || 'tingkat default'})` : ''}` });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

// 8c. Ubah status sesi oleh verifikator (Draft / Open / In Process / Closed) ----------------
exports.adminSetStatus = async (req, res, next) => {
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const status = req.body.status;
    const notes = String(req.body.notes || '').trim() || null;
    if (!['DRAFT', 'OPEN', 'IN_PROCESS', 'CLOSED'].includes(status)) throw httpError(400, 'Status tidak valid');

    await withTransaction(async (conn) => {
      const session = await loadSession(conn, sessionId, req.user, { lock: true });
      if (session.status === status) throw httpError(409, 'Sesi sudah berstatus tersebut');
      if (status === 'CLOSED') {
        await conn.query(
          `UPDATE audit_sessions SET status = 'CLOSED', verified_by_id = ?, verified_at = NOW(),
             verification_notes = ?, revision_requested = FALSE, revision_notes = NULL WHERE id = ?`,
          [req.user.id, notes || 'Status diubah oleh verifikator.', sessionId]
        );
      } else {
        // Dibuka kembali: verifikasi sebelumnya tidak berlaku lagi
        await conn.query(
          `UPDATE audit_sessions SET status = ?, verified_by_id = NULL, verified_at = NULL, verification_notes = NULL,
             revision_requested = ?, revision_notes = ? WHERE id = ?`,
          [status, notes ? 1 : 0, notes, sessionId]
        );
      }
      await recalculateSessionMetrics(conn, sessionId);
    });
    void logActivity({ user: req.user, action: 'SESSION_STATUS', sessionId, summary: `Mengubah status sesi menjadi ${status}${notes ? `: ${notes}` : ''}` });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

// 9. Hapus sesi beserta seluruh foto buktinya (khusus verifikator) -----------
exports.deleteSession = async (req, res, next) => {
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const files = [];
    let snapshot = '';
    await withTransaction(async (conn) => {
      await loadSession(conn, sessionId, req.user, { lock: true });
      const [[info]] = await conn.query('SELECT b.branch_code, s.audit_year FROM audit_sessions s JOIN branches b ON b.id = s.branch_id WHERE s.id = ?', [sessionId]);
      snapshot = `${info.branch_code} tahun ${info.audit_year}`;
      const [rows] = await conn.query('SELECT finding_photos, followup_photos FROM audit_item_results WHERE audit_session_id = ?', [sessionId]);
      rows.forEach((r) => [...parseJson(r.finding_photos), ...parseJson(r.followup_photos)].forEach((p) => files.push(p.url)));
      const [vers] = await conn.query('SELECT photo_url FROM followup_versions WHERE audit_session_id = ?', [sessionId]);
      vers.forEach((v) => v.photo_url && files.push(v.photo_url));
      await conn.query('DELETE FROM audit_sessions WHERE id = ?', [sessionId]); // hasil, riwayat & tim ikut terhapus (ON DELETE CASCADE)
    });
    void logActivity({ user: req.user, action: 'SESSION_DELETE', branchCode: snapshot.split(' ')[0], year: Number(snapshot.split(' ').pop()), summary: `Menghapus sesi audit ${snapshot} beserta seluruh isian dan fotonya` });
    files.forEach(removeUpload);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};
