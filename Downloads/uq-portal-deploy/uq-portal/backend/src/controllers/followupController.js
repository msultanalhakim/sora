const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const pool = require('../config/db');
const limiter = require('../utils/rateLimit');
const { recalculateSessionMetrics } = require('../services/sessionService');
const { fmtDay, daysUntil } = require('../utils/format');
const { httpError, withTransaction, parseJson } = require('../utils/http');
const { logActivity } = require('../utils/activity');

const { UPLOAD_ROOT, uploadPath } = require('../config/paths');

const DEFAULT_EXPIRY_MONTHS = 3; // NC biasanya tuntas 2-3 bulan
const MAX_EXPIRY_MONTHS = 24;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const toId = (v, label) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw httpError(400, `${label} tidak valid`);
  return n;
};

// ---------------------------------------------------------------------------------------------
// Pengelolaan tautan (khusus pengguna yang login)
// ---------------------------------------------------------------------------------------------

const linkInfo = (l) =>
  l
    ? {
        active: true,
        token: l.token || undefined, // hanya dikirim ke pengguna yang login; link lama (tanpa token) harus dibuat ulang
        label: l.label,
        createdAt: l.created_at,
        expiresAt: l.expires_at,
        lastUsedAt: l.last_used_at,
      }
    : { active: false };

const activeLinkSql = `SELECT token, label, created_at, expires_at, last_used_at FROM followup_links
  WHERE audit_session_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())
  ORDER BY id DESC LIMIT 1`;

exports.getLink = async (req, res, next) => {
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const [[link]] = await pool.query(activeLinkSql, [sessionId]);
    res.json({ success: true, data: linkInfo(link) });
  } catch (err) {
    next(err);
  }
};

/** Buat tautan baru (tautan lama otomatis dicabut). Token disimpan agar auditor bisa menampilkannya lagi. */
exports.createLink = async (req, res, next) => {
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    const label = String(req.body.label || '').trim().slice(0, 120) || null;
    const months = req.body.expires_in_months === undefined ? DEFAULT_EXPIRY_MONTHS : Number(req.body.expires_in_months);
    if (!Number.isInteger(months) || months < 1 || months > MAX_EXPIRY_MONTHS) {
      throw httpError(400, `Masa berlaku tautan 1-${MAX_EXPIRY_MONTHS} bulan`);
    }
    const token = crypto.randomBytes(32).toString('base64url'); // 256 bit, tidak dapat ditebak

    await withTransaction(async (conn) => {
      const [[session]] = await conn.query('SELECT status FROM audit_sessions WHERE id = ? FOR UPDATE', [sessionId]);
      if (!session) throw httpError(404, 'Sesi tidak ditemukan');
      if (!['OPEN', 'IN_PROCESS'].includes(session.status)) {
        throw httpError(409, 'Tautan tindak lanjut hanya dapat dibuat setelah audit dikirim dan selama belum Closed');
      }
      await conn.query('UPDATE followup_links SET revoked_at = NOW() WHERE audit_session_id = ? AND revoked_at IS NULL', [sessionId]);
      await conn.query(
        `INSERT INTO followup_links (audit_session_id, token_hash, token, label, expires_at, created_by_id)
         VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MONTH), ?)`,
        [sessionId, hashToken(token), token, label, months, req.user.id]
      );
    });
    const [[link]] = await pool.query(activeLinkSql, [sessionId]);
    void logActivity({ user: req.user, action: 'LINK_CREATE', sessionId, summary: `Membuat link tindak lanjut pihak bandara${label ? ` (${label})` : ''}` });
    res.status(201).json({ success: true, data: { token, ...linkInfo(link) } });
  } catch (err) {
    next(err);
  }
};

exports.revokeLink = async (req, res, next) => {
  try {
    const sessionId = toId(req.params.sessionId, 'ID sesi');
    await pool.query('UPDATE followup_links SET revoked_at = NOW() WHERE audit_session_id = ? AND revoked_at IS NULL', [sessionId]);
    void logActivity({ user: req.user, action: 'LINK_REVOKE', sessionId, summary: 'Mencabut link tindak lanjut pihak bandara' });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

// ---------------------------------------------------------------------------------------------
// Akses publik lewat tautan (tanpa login). Hanya bisa membaca temuan sesi itu dan mengisi tindak lanjut.
// ---------------------------------------------------------------------------------------------

const INVALID = 'Tautan tidak valid, sudah dicabut, atau sudah kedaluwarsa';

async function resolveLink(req) {
  const guard = `pubfu|${req.ip}`;
  const token = String(req.params.token || '');
  const [[row]] = token.length >= 32 && token.length <= 128
    ? await pool.query(
        `SELECT l.id AS link_id, l.label, l.expires_at, s.id AS session_id, s.status, s.audit_year, s.audit_date,
                b.branch_code, b.branch_name, b.region
           FROM followup_links l
           JOIN audit_sessions s ON s.id = l.audit_session_id
           JOIN branches b ON b.id = s.branch_id
          WHERE l.token_hash = ? AND l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > NOW())`,
        [hashToken(token)]
      )
    : [[]];
  if (!row) {
    // Hanya percobaan dengan token salah yang dihitung/diblokir; pengguna dengan link valid tidak terkena meski satu IP kantor
    if (limiter.isBlocked(guard)) throw httpError(429, 'Terlalu banyak percobaan, coba lagi dalam 15 menit');
    limiter.recordFail(guard);
    throw httpError(404, INVALID);
  }
  pool.query('UPDATE followup_links SET last_used_at = NOW() WHERE id = ?', [row.link_id]).catch(() => undefined);
  return row;
}

const publicPhoto = (token, itemId, type, photos) =>
  photos[0] ? `/api/v1/public/followup/${encodeURIComponent(token)}/photo/${itemId}/${type}` : null;

/** Daftar temuan NC satu sesi + status tindak lanjutnya. */
exports.publicGet = async (req, res, next) => {
  try {
    const link = await resolveLink(req);
    if (link.status === 'DRAFT') throw httpError(409, 'Audit belum dikirim oleh auditor');
    const [rows] = await pool.query(
      `SELECT r.checklist_item_id, r.severity, r.auditor_notes, r.nc_reference, r.due_date, r.followup_status, r.followup_notes,
              r.finding_photos, r.followup_photos, r.followup_by_name, r.followup_by_email, r.followup_updated_at, r.review_status, r.review_notes,
              i.question_text, i.reference_standard, p.question_text AS group_title
         FROM audit_item_results r
         JOIN checklist_items i ON i.id = r.checklist_item_id
         LEFT JOIN checklist_items p ON p.id = i.parent_id
        WHERE r.audit_session_id = ? AND r.result_status = 'NC'
        ORDER BY i.category_id, i.sort_order, i.id`,
      [link.session_id]
    );
    const token = req.params.token;
    const findings = rows.map((r) => {
      const findingPhotos = parseJson(r.finding_photos);
      const followupPhotos = parseJson(r.followup_photos);
      return {
        itemId: String(r.checklist_item_id),
        title: r.question_text,
        groupTitle: r.group_title || null,
        reference: r.reference_standard || null,
        severity: r.severity,
        auditorNote: r.auditor_notes || '',
        ncReference: r.nc_reference || null,
        dueDate: r.due_date ? fmtDay(r.due_date) : null,
        daysRemaining: r.due_date ? daysUntil(r.due_date) : null,
        // OPEN = boleh diisi, SUBMITTED = terkunci menunggu auditor, ACCEPTED = terkunci & diterima, REJECTED = boleh diisi ulang
        stage: r.review_status === 'ACCEPTED' || link.status === 'CLOSED' ? 'ACCEPTED' : r.followup_status === 'COMPLETED' ? 'SUBMITTED' : r.review_status === 'REJECTED' ? 'REJECTED' : 'OPEN',
        reviewNotes: r.review_status === 'REJECTED' ? r.review_notes || null : null,
        followupNote: r.followup_notes || '',
        followupBy: r.followup_by_name || null,
        followupByEmail: r.followup_by_email || null,
        followupAt: r.followup_updated_at,
        findingPhotoUrl: publicPhoto(token, r.checklist_item_id, 'finding', findingPhotos),
        followupPhotoUrl: publicPhoto(token, r.checklist_item_id, 'followup', followupPhotos),
      };
    });
    res.json({
      success: true,
      data: {
        branchCode: link.branch_code,
        branchName: link.branch_name,
        region: link.region,
        year: String(link.audit_year),
        auditDate: fmtDay(link.audit_date),
        label: link.label,
        expiresAt: link.expires_at,
        // Link hanya baca setelah Closed; sebelum itu hanya temuan yang belum terkunci yang bisa diisi
        editable: ['OPEN', 'IN_PROCESS'].includes(link.status),
        closed: link.status === 'CLOSED',
        findings,
      },
    });
  } catch (err) {
    next(err);
  }
};

/** Foto temuan / bukti perbaikan, hanya untuk sesi milik tautan ini. */
exports.publicPhoto = async (req, res, next) => {
  try {
    const link = await resolveLink(req);
    const itemId = toId(req.params.itemId, 'ID item');
    const column = req.params.type === 'followup' ? 'followup_photos' : req.params.type === 'finding' ? 'finding_photos' : null;
    if (!column) throw httpError(400, 'Jenis foto tidak valid');
    const [[row]] = await pool.query(
      `SELECT ${column} AS photos FROM audit_item_results WHERE audit_session_id = ? AND checklist_item_id = ? AND result_status = 'NC'`,
      [link.session_id, itemId]
    );
    const url = parseJson(row?.photos)[0]?.url;
    const file = uploadPath(url);
    if (!url || !file || !fs.existsSync(file)) throw httpError(404, 'Foto tidak ditemukan');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.type('image/webp');
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    next(err);
  }
};

/**
 * Simpan tindak lanjut satu temuan. Setelah terkirim, temuan terkunci sampai auditor menerima atau meminta revisi.
 * Setiap kiriman menjadi versi baru di riwayat; tidak ada yang ditimpa.
 */
exports.publicSubmit = async (req, res, next) => {
  let writtenFile = null;
  try {
    const link = await resolveLink(req);
    const itemId = toId(req.params.itemId, 'ID item');
    const notes = String(req.body.followup_notes || '').trim().slice(0, 10000);
    const by = String(req.body.submitter_name || '').trim().slice(0, 120);
    const email = String(req.body.submitter_email || '').trim().toLowerCase().slice(0, 160);
    if (!by) throw httpError(400, 'Nama pengisi wajib diisi');
    if (!EMAIL_RE.test(email)) throw httpError(400, 'Email pengisi wajib diisi dengan format yang benar');
    if (!notes) throw httpError(400, 'Tindakan korektif wajib diisi');
    if (!['OPEN', 'IN_PROCESS'].includes(link.status)) throw httpError(409, 'Audit ini sudah ditutup, tindak lanjut tidak dapat diubah');
    if (!req.file) throw httpError(400, 'Foto bukti perbaikan wajib diunggah');

    let buffer;
    try {
      buffer = await sharp(req.file.buffer, { limitInputPixels: 50_000_000 }).rotate().resize({ width: 1280, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    } catch {
      throw httpError(400, 'File bukan gambar yang valid');
    }

    await withTransaction(async (conn) => {
      const [[session]] = await conn.query('SELECT status FROM audit_sessions WHERE id = ? FOR UPDATE', [link.session_id]);
      if (!session || !['OPEN', 'IN_PROCESS'].includes(session.status)) throw httpError(409, 'Audit ini sudah ditutup, tindak lanjut tidak dapat diubah');
      const [[row]] = await conn.query(
        `SELECT followup_status FROM audit_item_results
          WHERE audit_session_id = ? AND checklist_item_id = ? AND result_status = 'NC' FOR UPDATE`,
        [link.session_id, itemId]
      );
      if (!row) throw httpError(404, 'Temuan tidak ditemukan');
      // Terkunci: sudah dikirim (menunggu auditor) atau sudah diterima
      if (row.followup_status === 'COMPLETED') throw httpError(409, 'Tindak lanjut ini sudah dikirim dan terkunci. Tunggu auditor meninjau; bila perlu revisi, form akan terbuka kembali.');

      const [[{ v }]] = await conn.query(
        'SELECT COALESCE(MAX(version), 0) + 1 AS v FROM followup_versions WHERE audit_session_id = ? AND checklist_item_id = ?',
        [link.session_id, itemId]
      );
      const url = `/uploads/followups/s${link.session_id}_i${itemId}_v${v}_${Date.now()}.webp`;
      fs.mkdirSync(path.join(UPLOAD_ROOT, 'followups'), { recursive: true });
      writtenFile = uploadPath(url);
      await fs.promises.writeFile(writtenFile, buffer);
      const photos = [{ slot: 0, url, sizeKb: Math.round(buffer.length / 1024), uploadedBy: null, uploadedByName: by, uploadedAt: new Date().toISOString() }];

      await conn.query(
        `INSERT INTO followup_versions (audit_session_id, checklist_item_id, version, notes, photo_url, submitted_by_name, submitted_by_email, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'LINK')`,
        [link.session_id, itemId, v, notes, url, by, email]
      );
      await conn.query(
        `UPDATE audit_item_results SET followup_photos = ?, followup_notes = ?, followup_status = 'COMPLETED',
           followup_updated_by_id = NULL, followup_by_name = ?, followup_by_email = ?, followup_updated_at = NOW(),
           review_status = NULL, review_notes = NULL, reviewed_by_id = NULL, reviewed_at = NULL
         WHERE audit_session_id = ? AND checklist_item_id = ?`,
        [JSON.stringify(photos), notes, by, email, link.session_id, itemId]
      );
      await conn.query("UPDATE audit_sessions SET status = 'IN_PROCESS' WHERE id = ? AND status = 'OPEN'", [link.session_id]);
      await recalculateSessionMetrics(conn, link.session_id);
    });
    void logActivity({ actorName: `${by} <${email}> (pihak bandara)`.slice(0, 160), actorType: 'LINK', action: 'FOLLOWUP_SUBMIT', sessionId: link.session_id, itemId, summary: 'Mengirim tindak lanjut temuan lewat link' });
    res.json({ success: true });
  } catch (err) {
    if (writtenFile) fs.rmSync(writtenFile, { force: true });
    next(err);
  }
};
