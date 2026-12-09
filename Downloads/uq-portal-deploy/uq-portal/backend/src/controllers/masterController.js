const pool = require('../config/db');
const { hashPassword } = require('../utils/password');
const { httpError, withTransaction } = require('../utils/http');
const { scopeOf } = require('../utils/isago');

const TABLES = {
  branches: 'branches',
  employees: 'employees',
  categories: 'checklist_categories',
  items: 'checklist_items',
};
const REGIONS = [
  'Pulau Jawa',
  'Pulau Sumatera',
  'Pulau Kalimantan',
  'Pulau Sulawesi',
  'Bali & Nusa Tenggara',
  'Kepulauan Maluku',
  'Pulau Papua',
];
const OP_STATUSES = ['Aktif', 'Pemeliharaan', 'Nonaktif'];
const ROLES = ['AUDITOR', 'VERIFIER_ADMIN'];
const BRANCH_CODE_RE = /^[A-Z0-9][A-Z0-9/-]{1,9}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const intervalOf = (v) => {
  if (v === null || v === '') return null; // otomatis mengikuti level cabang
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 3) throw httpError(400, 'Interval audit harus 1, 2, atau 3 tahun');
  return n;
};

const classOf = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 6) throw httpError(400, 'Kelas cabang harus bernilai 1 sampai 6');
  return n;
};

exports.getChecklist = async (req, res, next) => {
  try {
    const [categories] = await pool.query(
      'SELECT id, category_name, audit_scope FROM checklist_categories WHERE is_active = TRUE ORDER BY sort_order, id'
    );
    const [items] = await pool.query(
      `SELECT id, category_id, parent_id, question_text, reference_standard, default_severity, audit_scope
         FROM checklist_items WHERE is_active = TRUE ORDER BY sort_order, id`
    );
    // Section utama (kategori) > section judul (1.1) > rincian (1.1.1).
    // Yang dijawab (C/NC/NA) adalah rincian (child-list). Section judul yang punya rincian aktif menjadi judul kelompok
    // (groupId/groupTitle pada tiap rincian, tidak dijawab). Section judul TANPA rincian aktif adalah pertanyaan utuh
    // dan dijawab langsung sebagai item mandiri (tanpa groupId), agar tidak ada pertanyaan ceklis yang hilang.
    const titles = new Map(items.filter((i) => !i.parent_id).map((i) => [i.id, i]));
    const catById = new Map(categories.map((c) => [c.id, c]));
    // isago = true bila rincian, section judul, atau section utamanya bercakupan ISAGO (hanya berlaku untuk sesi ISAGO)
    const isIsago = (i, group) => catById.get(i.category_id)?.audit_scope === 'ISAGO' || (group && group.audit_scope === 'ISAGO') || i.audit_scope === 'ISAGO';
    const toLeaf = (i, group) => ({
      id: String(i.id),
      title: i.question_text,
      ref: i.reference_standard || undefined,
      defaultSeverity: i.default_severity,
      isago: isIsago(i, group),
      groupId: group ? String(group.id) : undefined,
      groupTitle: group ? group.question_text : undefined,
      groupRef: group ? group.reference_standard || undefined : undefined,
    });
    const hasKids = new Set(items.filter((i) => i.parent_id && titles.has(i.parent_id)).map((i) => i.parent_id));
    // Urutan tampil mengikuti sort_order section judul (rincian ikut di bawah induknya), mandiri atau berkelompok
    const order = new Map([...titles.keys()].map((id, idx) => [id, idx]));
    const byCategory = new Map();
    const push = (catId, groupId, seq, leaf) => {
      const list = byCategory.get(catId) || byCategory.set(catId, []).get(catId);
      list.push({ groupOrder: order.get(groupId), seq, leaf });
    };
    items.forEach((i, seq) => {
      if (i.parent_id) {
        if (titles.has(i.parent_id)) push(i.category_id, i.parent_id, seq, toLeaf(i, titles.get(i.parent_id)));
      } else if (!hasKids.has(i.id)) push(i.category_id, i.id, seq, toLeaf(i, null));
    });
    byCategory.forEach((list, key) => {
      list.sort((x, y) => x.groupOrder - y.groupOrder || x.seq - y.seq);
      byCategory.set(key, list.map((x) => x.leaf));
    });

    res.json({
      success: true,
      // Kategori tanpa item aktif tidak ditampilkan pada form audit
      data: categories
        .filter((c) => (byCategory.get(c.id) || []).length > 0)
        .map((c) => ({ id: c.id, title: c.category_name, isago: c.audit_scope === 'ISAGO', items: byCategory.get(c.id) })),
    });
  } catch (err) {
    next(err);
  }
};

exports.getAuditors = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      "SELECT id, full_name, position FROM employees WHERE is_active = TRUE AND role IN ('AUDITOR', 'VERIFIER_ADMIN') ORDER BY full_name"
    );
    // Auditor dirujuk lewat ID (unik); nama hanya untuk tampilan sehingga boleh sama
    res.json({ success: true, data: rows.map((r) => ({ id: r.id, name: r.full_name, position: r.position })) });
  } catch (err) {
    next(err);
  }
};

exports.getAllMasterData = async (req, res, next) => {
  try {
    // in_use = 1 bila data sudah dipakai/berelasi, sehingga hanya boleh di-deactivate (tidak dapat dihapus)
    const [[branches], [employees], [categories], [items]] = await Promise.all([
      pool.query(
        `SELECT b.id, b.branch_code, b.branch_name, b.region, b.branch_class, b.is_isago, b.audit_interval_years, b.operational_status, b.is_active,
                EXISTS(SELECT 1 FROM audit_sessions s WHERE s.branch_id = b.id) AS in_use
           FROM branches b ORDER BY b.branch_code`
      ),
      pool.query(
        `SELECT e.id, e.email, e.full_name, e.position, e.role, e.is_active,
                (EXISTS(SELECT 1 FROM audit_session_auditors a WHERE a.employee_id = e.id)
                 OR EXISTS(SELECT 1 FROM audit_sessions s WHERE s.created_by_id = e.id OR s.verified_by_id = e.id)
                 OR EXISTS(SELECT 1 FROM audit_item_results r WHERE r.last_updated_by_id = e.id OR r.followup_updated_by_id = e.id)) AS in_use
           FROM employees e ORDER BY e.full_name`
      ),
      pool.query(
        `SELECT c.id, c.category_name, c.audit_scope, c.is_active,
                (EXISTS(SELECT 1 FROM checklist_items i WHERE i.category_id = c.id)
                 OR EXISTS(SELECT 1 FROM audit_session_categories x WHERE x.category_id = c.id)) AS in_use
           FROM checklist_categories c ORDER BY c.sort_order, c.id`
      ),
      pool.query(
        `SELECT i.id, i.category_id, i.parent_id, i.item_level, i.audit_scope, i.question_text, i.reference_standard, i.default_severity, i.is_active,
                EXISTS(SELECT 1 FROM audit_item_results r WHERE r.checklist_item_id = i.id) AS in_use
           FROM checklist_items i ORDER BY i.sort_order, i.id`
      ),
    ]);
    res.json({ success: true, data: { branches, employees, categories, items, regions: REGIONS } });
  } catch (err) {
    next(err);
  }
};

exports.toggleActive = async (req, res, next) => {
  try {
    const table = TABLES[req.params.table];
    if (!table) throw httpError(400, 'Tabel tidak valid');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'ID tidak valid');

    if (table === 'employees') {
      if (id === req.user.id) throw httpError(400, 'Akun yang sedang dipakai tidak dapat dinonaktifkan');
      // jangan sampai tidak ada verifikator aktif yang tersisa
      const [[target]] = await pool.query('SELECT role, is_active FROM employees WHERE id = ?', [id]);
      if (target?.role === 'VERIFIER_ADMIN' && target.is_active) {
        const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM employees WHERE role = 'VERIFIER_ADMIN' AND is_active = TRUE");
        if (n <= 1) throw httpError(400, 'Minimal harus ada satu verifikator aktif');
      }
    }

    const [upd] = await pool.query(`UPDATE ${table} SET is_active = NOT is_active WHERE id = ?`, [id]);
    if (!upd.affectedRows) throw httpError(404, 'Data tidak ditemukan');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

exports.createCategory = async (req, res, next) => {
  try {
    const name = str(req.body.name);
    if (!name) throw httpError(400, 'Nama kategori wajib diisi');
    if (name.length > 150) throw httpError(400, 'Nama kategori maksimal 150 karakter');
    await pool.query(
      'INSERT INTO checklist_categories (category_name, audit_scope, sort_order) SELECT ?, ?, COALESCE(MAX(sort_order), 0) + 1 FROM checklist_categories',
      [name, scopeOf(req.body.isago)]
    );
    res.status(201).json({ success: true });
  } catch (err) {
    next(err);
  }
};

/**
 * Induk (sub-list) untuk child-list: harus satu kategori, bukan child itu sendiri (maksimal 3 tingkat),
 * dan belum memiliki hasil audit (karena akan berubah menjadi judul kelompok yang tidak dijawab).
 */
async function assertValidParent(parentId, categoryId, selfId) {
  if (!Number.isInteger(parentId) || parentId <= 0) throw httpError(400, 'Induk tidak valid');
  if (selfId !== null && parentId === selfId) throw httpError(400, 'Item tidak dapat menjadi induk dirinya sendiri');
  const [[p]] = await pool.query('SELECT id, category_id, parent_id FROM checklist_items WHERE id = ?', [parentId]);
  if (!p) throw httpError(404, 'Sub-list induk tidak ditemukan');
  if (p.category_id !== categoryId) throw httpError(400, 'Induk harus berada pada kategori yang sama');
  if (p.parent_id) throw httpError(400, 'Child-list tidak dapat memiliki turunan lagi (maksimal list, sub-list, child-list)');
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM audit_item_results WHERE checklist_item_id = ?', [parentId]);
  const [[{ k }]] = await pool.query('SELECT COUNT(*) AS k FROM checklist_items WHERE parent_id = ?', [parentId]);
  if (n > 0 && k === 0) throw httpError(409, 'Sub-list ini sudah memiliki hasil audit sehingga tidak dapat dijadikan induk');
}

exports.createItem = async (req, res, next) => {
  try {
    const categoryId = Number(req.body.category_id);
    const text = str(req.body.question_text);
    const ref = str(req.body.reference_standard) || null;
    const parentId = req.body.parent_id ? Number(req.body.parent_id) : null;
    if (!Number.isInteger(categoryId) || categoryId <= 0 || !text) throw httpError(400, 'Data wajib belum lengkap');
    if (ref && ref.length > 100) throw httpError(400, 'Standar referensi maksimal 100 karakter');

    const [[cat]] = await pool.query('SELECT id FROM checklist_categories WHERE id = ?', [categoryId]);
    if (!cat) throw httpError(404, 'Kategori tidak ditemukan');
    // Tingkat: 2 = section judul (1.1), 3 = rincian (1.1.1, wajib punya section judul sebagai induk)
    const level = req.body.level === undefined ? (parentId !== null ? 3 : 2) : Number(req.body.level);
    if (![2, 3].includes(level)) throw httpError(400, 'Tingkat harus section judul (2) atau rincian (3)');
    if (level === 3 && parentId === null) throw httpError(400, 'Rincian wajib memilih section judul sebagai induk');
    if (level === 2 && parentId !== null) throw httpError(400, 'Section judul tidak boleh memiliki induk');
    if (parentId !== null) await assertValidParent(parentId, categoryId, null);

    await pool.query(
      `INSERT INTO checklist_items (category_id, parent_id, item_level, audit_scope, question_text, reference_standard, sort_order)
       SELECT ?, ?, ?, ?, ?, ?, COALESCE(MAX(sort_order), 0) + 1 FROM checklist_items WHERE category_id = ?`,
      [categoryId, parentId, level, scopeOf(req.body.isago), text, ref, categoryId]
    );
    res.status(201).json({ success: true });
  } catch (err) {
    next(err);
  }
};

exports.createBranch = async (req, res, next) => {
  try {
    const code = str(req.body.branch_code).toUpperCase();
    const name = str(req.body.branch_name);
    const region = str(req.body.region);
    if (!code || !name || !region) throw httpError(400, 'Data wajib belum lengkap');
    if (!BRANCH_CODE_RE.test(code)) throw httpError(400, 'Kode cabang 2-10 karakter (huruf, angka, / atau -)');
    if (name.length > 150) throw httpError(400, 'Nama cabang terlalu panjang');
    if (!REGIONS.includes(region)) throw httpError(400, 'Wilayah harus berupa salah satu pulau yang tersedia');

    await pool.query(
      'INSERT INTO branches (branch_code, branch_name, region, branch_class, is_isago) VALUES (?, ?, ?, ?, ?)',
      [code, name, region, req.body.branch_class === undefined ? 1 : classOf(req.body.branch_class), scopeOf(req.body.is_isago) === 'ISAGO']
    );
    res.status(201).json({ success: true });
  } catch (err) {
    next(err);
  }
};

exports.updateBranch = async (req, res, next) => {
  try {
    const region = str(req.body.region) || null;
    const name = str(req.body.branch_name) || null;
    const opStatus = req.body.operational_status || null;
    const cls = req.body.branch_class ? classOf(req.body.branch_class) : null;
    const hasInterval = Object.prototype.hasOwnProperty.call(req.body, 'audit_interval_years');
    const interval = hasInterval ? intervalOf(req.body.audit_interval_years) : null;
    const hasIsago = req.body.is_isago !== undefined;
    if (opStatus && !OP_STATUSES.includes(opStatus)) throw httpError(400, 'Status operasional tidak valid');
    if (region && !REGIONS.includes(region)) throw httpError(400, 'Wilayah harus berupa salah satu pulau yang tersedia');
    if (name && name.length > 150) throw httpError(400, 'Nama cabang terlalu panjang');

    const [upd] = await pool.query(
      `UPDATE branches SET branch_name = COALESCE(?, branch_name), region = COALESCE(?, region),
         branch_class = COALESCE(?, branch_class), operational_status = COALESCE(?, operational_status),
         audit_interval_years = IF(?, ?, audit_interval_years), is_isago = IF(?, ?, is_isago) WHERE branch_code = ?`,
      [name, region, cls, opStatus, hasInterval ? 1 : 0, interval, hasIsago ? 1 : 0, scopeOf(req.body.is_isago) === 'ISAGO', req.params.code]
    );
    if (!upd.affectedRows) throw httpError(404, 'Cabang tidak ditemukan');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

exports.createEmployee = async (req, res, next) => {
  try {
    const email = str(req.body.email).toLowerCase();
    const fullName = str(req.body.full_name);
    const position = str(req.body.position) || 'Quality Auditor';
    const role = req.body.role === 'VERIFIER_ADMIN' ? 'VERIFIER_ADMIN' : 'AUDITOR';
    const rawPassword = str(req.body.password) || process.env.DEFAULT_PASSWORD || '';

    if (!email || !fullName) throw httpError(400, 'Data wajib belum lengkap');
    if (!EMAIL_RE.test(email) || email.length > 150) throw httpError(400, 'Format email tidak valid');
    if (fullName.length > 120 || position.length > 100) throw httpError(400, 'Nama atau jabatan terlalu panjang');
    if (!rawPassword) throw httpError(400, 'Kata sandi awal wajib diisi (minimal 8 karakter)');
    if (rawPassword.length < 8) throw httpError(400, 'Kata sandi minimal 8 karakter');
    if (!ROLES.includes(role)) throw httpError(400, 'Peran tidak valid');

    await pool.query(
      'INSERT INTO employees (email, full_name, position, role, password_hash) VALUES (?, ?, ?, ?, ?)',
      [email, fullName, position, role, await hashPassword(rawPassword)]
    );
    res.status(201).json({ success: true });
  } catch (err) {
    next(err);
  }
};


/** Alfabet sandi acak: tanpa karakter yang mudah tertukar (0/O, 1/l/I). */
const PW_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const generatePassword = (len = 14) => {
  const crypto = require('crypto');
  let out = '';
  while (out.length < len) out += PW_ALPHABET[crypto.randomInt(PW_ALPHABET.length)];
  return out;
};

/**
 * Reset sandi akun oleh verifikator: server membuat sandi acak, menyimpan hash-nya, mencabut semua token
 * aktif akun itu (token_version + 1), lalu mengembalikan sandi SEKALI saja. Sandi tidak disimpan polos
 * dan tidak masuk Log Aktivitas.
 */
exports.resetEmployeePassword = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw httpError(400, 'Akun tidak valid');
    if (id === req.user.id) throw httpError(400, 'Untuk akun sendiri, gunakan menu Ganti Sandi');
    const [[target]] = await pool.query('SELECT id, is_active FROM employees WHERE id = ?', [id]);
    if (!target) throw httpError(404, 'Akun tidak ditemukan');
    const password = generatePassword();
    await pool.query('UPDATE employees SET password_hash = ?, token_version = token_version + 1 WHERE id = ?', [
      await hashPassword(password),
      id,
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: { password } });
  } catch (err) {
    next(err);
  }
};

exports.updateCategory = async (req, res, next) => {
  try {
    const hasName = req.body.name !== undefined;
    const name = hasName ? str(req.body.name) : null;
    if (hasName && (!name || name.length > 150)) throw httpError(400, 'Nama kategori wajib diisi (maks. 150 karakter)');
    const hasScope = req.body.isago !== undefined;
    if (!hasName && !hasScope) throw httpError(400, 'Tidak ada perubahan');
    const [upd] = await pool.query(
      'UPDATE checklist_categories SET category_name = COALESCE(?, category_name), audit_scope = IF(?, ?, audit_scope) WHERE id = ?',
      [name, hasScope ? 1 : 0, scopeOf(req.body.isago), req.params.id]
    );
    if (!upd.affectedRows) throw httpError(404, 'Kategori tidak ditemukan');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

exports.updateItem = async (req, res, next) => {
  try {
    const text = req.body.question_text === undefined ? null : str(req.body.question_text);
    const ref = req.body.reference_standard === undefined ? undefined : str(req.body.reference_standard) || null;
    const sev = req.body.default_severity || null;
    const cat = req.body.category_id ? Number(req.body.category_id) : null;
    const hasParent = req.body.parent_id !== undefined;
    const parentId = req.body.parent_id ? Number(req.body.parent_id) : null;
    const hasScope = req.body.isago !== undefined;
    if (text === '') throw httpError(400, 'Pertanyaan tidak boleh kosong');
    if (ref && ref.length > 100) throw httpError(400, 'Standar referensi maksimal 100 karakter');
    if (sev && !['MAJOR', 'MINOR', 'OBSERVATION'].includes(sev)) throw httpError(400, 'Tingkat default tidak valid');
    if (cat !== null && (!Number.isInteger(cat) || cat <= 0)) throw httpError(400, 'Kategori tidak valid');

    const id = Number(req.params.id);
    const [[cur]] = await pool.query('SELECT category_id, parent_id FROM checklist_items WHERE id = ?', [id]);
    if (!cur) throw httpError(404, 'Item tidak ditemukan');
    const [[{ kids }]] = await pool.query('SELECT COUNT(*) AS kids FROM checklist_items WHERE parent_id = ?', [id]);
    const targetCat = cat ?? cur.category_id;
    if (hasParent && parentId !== null) {
      if (kids > 0) throw httpError(400, 'Sub-list yang memiliki child-list tidak dapat dijadikan child dari item lain');
      await assertValidParent(parentId, targetCat, id);
    }
    // Pindah kategori: child ikut pindah bersama induknya; child sendiri harus dilepas dari induk dulu
    if (cat !== null && cat !== cur.category_id && cur.parent_id && !(hasParent && parentId === null)) {
      throw httpError(400, 'Child-list dipindah kategori dengan mengubah induknya (atau lepas dari induk terlebih dahulu)');
    }

    await pool.query(
      `UPDATE checklist_items SET question_text = COALESCE(?, question_text),
         reference_standard = IF(?, ?, reference_standard), default_severity = COALESCE(?, default_severity),
         category_id = COALESCE(?, category_id), parent_id = IF(?, ?, parent_id),
         item_level = IF(?, ?, item_level), audit_scope = IF(?, ?, audit_scope) WHERE id = ?`,
      [text, ref !== undefined, ref ?? null, sev, cat, hasParent, parentId, hasParent, parentId !== null ? 3 : 2, hasScope ? 1 : 0, scopeOf(req.body.isago), id]
    );
    if (cat !== null && cat !== cur.category_id) await pool.query('UPDATE checklist_items SET category_id = ? WHERE parent_id = ?', [cat, id]);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

exports.updateEmployee = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [[target]] = await pool.query('SELECT role, is_active FROM employees WHERE id = ?', [id]);
    if (!target) throw httpError(404, 'Akun tidak ditemukan');

    const email = req.body.email === undefined ? null : str(req.body.email).toLowerCase();
    const fullName = req.body.full_name === undefined ? null : str(req.body.full_name);
    const position = req.body.position === undefined ? null : str(req.body.position);
    const role = req.body.role || null;
    const password = req.body.password ? String(req.body.password) : null;

    if (email !== null && (!EMAIL_RE.test(email) || email.length > 150)) throw httpError(400, 'Format email tidak valid');
    if (fullName === '' || (fullName && fullName.length > 120)) throw httpError(400, 'Nama tidak valid');
    if (position === '' || (position && position.length > 100)) throw httpError(400, 'Jabatan tidak valid');
    if (role && !ROLES.includes(role)) throw httpError(400, 'Peran tidak valid');
    if (password && password.length < 8) throw httpError(400, 'Kata sandi minimal 8 karakter');

    if (role && role !== target.role && target.role === 'VERIFIER_ADMIN' && target.is_active) {
      if (id === req.user.id) throw httpError(400, 'Peran akun yang sedang dipakai tidak dapat diubah');
      const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM employees WHERE role = 'VERIFIER_ADMIN' AND is_active = TRUE");
      if (n <= 1) throw httpError(400, 'Minimal harus ada satu verifikator aktif');
    }

    await pool.query(
      `UPDATE employees SET email = COALESCE(?, email), full_name = COALESCE(?, full_name),
         position = COALESCE(?, position), role = COALESCE(?, role), password_hash = COALESCE(?, password_hash),
         token_version = token_version + ?
       WHERE id = ?`,
      // Reset sandi oleh admin mencabut seluruh token aktif milik akun tersebut
      [email, fullName, position, role, password ? await hashPassword(password) : null, password ? 1 : 0, id]
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

/**
 * Hapus permanen satu data master. Hanya boleh bila data belum berelasi / dipakai di tabel lain;
 * bila sudah dipakai, pengguna diarahkan memakai "Deactivate" agar histori audit tetap utuh.
 */
const USAGE_CHECKS = {
  branches: [['SELECT COUNT(*) AS n FROM audit_sessions WHERE branch_id = ?', 'sesi audit']],
  categories: [
    ['SELECT COUNT(*) AS n FROM checklist_items WHERE category_id = ?', 'sub-list ceklis'],
    ['SELECT COUNT(*) AS n FROM audit_session_categories WHERE category_id = ?', 'sesi audit'],
  ],
  items: [
    ['SELECT COUNT(*) AS n FROM audit_item_results WHERE checklist_item_id = ?', 'hasil audit'],
    ['SELECT COUNT(*) AS n FROM checklist_items WHERE parent_id = ?', 'child-list'],
  ],
  employees: [
    ['SELECT COUNT(*) AS n FROM audit_session_auditors WHERE employee_id = ?', 'tim auditor sesi'],
    ['SELECT COUNT(*) AS n FROM audit_sessions WHERE created_by_id = ? OR verified_by_id = ?', 'sesi audit'],
    ['SELECT COUNT(*) AS n FROM audit_item_results WHERE last_updated_by_id = ? OR followup_updated_by_id = ?', 'hasil audit'],
  ],
};

exports.deleteMaster = async (req, res, next) => {
  try {
    const table = TABLES[req.params.table];
    if (!table) throw httpError(400, 'Tabel tidak valid');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'ID tidak valid');
    if (table === 'employees' && id === req.user.id) throw httpError(400, 'Akun yang sedang dipakai tidak dapat dihapus');

    const [[row]] = await pool.query(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    if (!row) throw httpError(404, 'Data tidak ditemukan');

    for (const [sql, label] of USAGE_CHECKS[req.params.table]) {
      const params = sql.split('?').length - 1 === 2 ? [id, id] : [id];
      const [[{ n }]] = await pool.query(sql, params);
      if (n > 0) throw httpError(409, `Data tidak dapat dihapus karena masih digunakan pada ${n} ${label}. Gunakan Deactivate sebagai gantinya.`);
    }

    await pool.query(`DELETE FROM ${table} WHERE id = ?`, [id]);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /master/checklist/import  { rows: [{ section, title, detail, reference }] }
 * Impor struktur ceklis massal (Section > Judul > Rincian). Idempotent: section/judul/rincian yang sudah ada
 * (nama sama, tanpa membedakan huruf besar/kecil) dipakai ulang, tidak diduplikasi. Semua baris divalidasi lebih dulu
 * dan seluruh impor berjalan dalam satu transaksi: bila ada kesalahan, tidak ada data yang berubah.
 */
exports.importChecklist = async (req, res, next) => {
  try {
    const raw = Array.isArray(req.body.rows) ? req.body.rows : null;
    if (!raw || raw.length === 0) throw httpError(400, 'Tidak ada baris data untuk diimpor');
    if (raw.length > 3000) throw httpError(400, 'Maksimal 3000 baris per impor');

    const errors = [];
    const rows = raw.map((r, i) => {
      const line = i + 2; // baris 1 pada Excel adalah header
      const section = str(r?.section);
      const title = str(r?.title);
      const detail = str(r?.detail);
      const reference = str(r?.reference);
      if (!section) errors.push(`Baris ${line}: Section wajib diisi`);
      else if (section.length > 150) errors.push(`Baris ${line}: Section maksimal 150 karakter`);
      if (!title) errors.push(`Baris ${line}: Judul wajib diisi`);
      if (reference.length > 100) errors.push(`Baris ${line}: Referensi maksimal 100 karakter`);
      return { section, title, detail, reference };
    });
    if (errors.length) throw httpError(400, errors.slice(0, 8).join('; ') + (errors.length > 8 ? ` (+${errors.length - 8} kesalahan lain)` : ''));

    const result = await withTransaction(async (conn) => {
      const stat = { sections: 0, titles: 0, details: 0, skipped: 0, updated: 0 };
      const key = (s) => s.toLowerCase().replace(/\s+/g, ' ').replace(/[\s:;.,]+$/, '');
      const [cats] = await conn.query('SELECT id, category_name FROM checklist_categories');
      const catMap = new Map(cats.map((c) => [key(c.category_name), c.id]));
      const [items] = await conn.query('SELECT id, category_id, parent_id, question_text FROM checklist_items');
      const titleMap = new Map(); // `${cat}|${title}` -> id
      const detailMap = new Map(); // `${titleId}|${detail}` -> id
      const curText = new Map(); // id -> teks tersimpan (untuk deteksi perbaikan teks)
      const kids = new Map();
      for (const it of items) {
        curText.set(it.id, it.question_text);
        if (it.parent_id === null) titleMap.set(`${it.category_id}|${key(it.question_text)}`, it.id);
        else {
          detailMap.set(`${it.parent_id}|${key(it.question_text)}`, it.id);
          kids.set(it.parent_id, (kids.get(it.parent_id) || 0) + 1);
        }
      }
      const [used] = await conn.query('SELECT DISTINCT checklist_item_id AS id FROM audit_item_results');
      const usedSet = new Set(used.map((u) => u.id));

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        let catId = catMap.get(key(r.section));
        if (!catId) {
          const [ins] = await conn.query('INSERT INTO checklist_categories (category_name, sort_order) SELECT ?, COALESCE(MAX(sort_order), 0) + 1 FROM checklist_categories', [r.section]);
          catId = ins.insertId;
          catMap.set(key(r.section), catId);
          stat.sections++;
        }
        const tk = `${catId}|${key(r.title)}`;
        let titleId = titleMap.get(tk);
        if (!titleId) {
          const [ins] = await conn.query(
            `INSERT INTO checklist_items (category_id, parent_id, item_level, question_text, reference_standard, sort_order)
             SELECT ?, NULL, 2, ?, ?, COALESCE(MAX(sort_order), 0) + 1 FROM checklist_items WHERE category_id = ?`,
            [catId, r.title, r.detail ? null : r.reference || null, catId]
          );
          titleId = ins.insertId;
          titleMap.set(tk, titleId);
          curText.set(titleId, r.title);
          stat.titles++;
        } else if (curText.get(titleId) !== r.title) {
          await conn.query('UPDATE checklist_items SET question_text = ? WHERE id = ?', [r.title, titleId]);
          curText.set(titleId, r.title);
          stat.updated++;
        }
        if (!r.detail) {
          if (r.reference) await conn.query('UPDATE checklist_items SET reference_standard = ? WHERE id = ? AND (reference_standard IS NULL OR reference_standard <> ?)', [r.reference, titleId, r.reference]);
          continue;
        }
        const existingId = detailMap.get(`${titleId}|${key(r.detail)}`);
        if (existingId) {
          if (curText.get(existingId) !== r.detail) {
            await conn.query('UPDATE checklist_items SET question_text = ? WHERE id = ?', [r.detail, existingId]);
            curText.set(existingId, r.detail);
            stat.updated++;
          } else stat.skipped++;
          continue;
        }
        if (usedSet.has(titleId) && !(kids.get(titleId) > 0)) {
          throw httpError(409, `Baris ${i + 2}: judul "${r.title}" sudah memiliki hasil audit sehingga tidak dapat diberi rincian`);
        }
        const [ins] = await conn.query(
          `INSERT INTO checklist_items (category_id, parent_id, item_level, question_text, reference_standard, sort_order)
           SELECT ?, ?, 3, ?, ?, COALESCE(MAX(sort_order), 0) + 1 FROM checklist_items WHERE category_id = ?`,
          [catId, titleId, r.detail, r.reference || null, catId]
        );
        detailMap.set(`${titleId}|${key(r.detail)}`, ins.insertId);
        kids.set(titleId, (kids.get(titleId) || 0) + 1);
        stat.details++;
      }
      return stat;
    });
    // Bungkus dalam `data` (seperti semua endpoint lain); frontend membaca body.data. Field datar dipertahankan demi kompatibilitas.
    res.status(201).json({ success: true, data: result, ...result });
  } catch (err) {
    next(err);
  }
};
