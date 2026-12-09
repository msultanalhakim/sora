require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const pool = require('../src/config/db');
const { hashPassword } = require('../src/utils/password');
const { EMPLOYEES, BRANCHES, CATEGORIES, ITEMS } = require('./seed-data');

const DEFAULT_PASS = process.argv[2] || process.env.DEFAULT_PASSWORD;
if (!DEFAULT_PASS || DEFAULT_PASS.length < 8 || /^(gapura2026|ganti-kata-sandi-awal)$/i.test(DEFAULT_PASS)) {
  console.error('DEFAULT_PASSWORD wajib diisi (>= 8 karakter) dan tidak boleh memakai nilai contoh/bawaan lama.');
  process.exit(1);
}

/**
 * Seeder idempotent: aman dijalankan berulang.
 * - Kata sandi hanya diisi saat akun baru dibuat (tidak menimpa kata sandi yang sudah diganti).
 * - Kelas dan status operasional cabang yang sudah diubah admin tidak ditimpa.
 * - Wilayah lama berupa nama kota dinormalkan ke 4 wilayah aplikasi.
 */
async function runSeed() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const passwordHash = await hashPassword(DEFAULT_PASS);

    for (const [id, email, fullName, position, role, isActive, ownHash] of EMPLOYEES) {
      await conn.query(
        `INSERT INTO employees (id, email, full_name, position, role, password_hash, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE email = VALUES(email), full_name = VALUES(full_name), position = VALUES(position), role = VALUES(role), is_active = VALUES(is_active)`,
        [id, email, fullName, position, role, ownHash || passwordHash, isActive]
      );
    }

    for (const b of BRANCHES) {
      await conn.query(
        `INSERT INTO branches (id, branch_code, branch_name, region, branch_class, operational_status, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE branch_code = VALUES(branch_code), branch_name = VALUES(branch_name),
           region = IF(region LIKE 'Pulau %' OR region LIKE 'Bali %' OR region LIKE 'Kepulauan %', region, VALUES(region))`,
        b
      );
    }

    for (const c of CATEGORIES) {
      await conn.query('INSERT INTO checklist_categories (id, category_name, sort_order, is_active) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE category_name = VALUES(category_name), sort_order = VALUES(sort_order)', c);
    }
    for (const i of ITEMS) {
      await conn.query(
        'INSERT INTO checklist_items (id, category_id, question_text, reference_standard, default_severity, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE category_id = VALUES(category_id), question_text = VALUES(question_text), reference_standard = VALUES(reference_standard), sort_order = VALUES(sort_order)',
        i
      );
    }

    await conn.commit();
    console.log(`Seeder selesai: ${EMPLOYEES.length} akun, ${BRANCHES.length} cabang, ${CATEGORIES.length} kategori, ${ITEMS.length} item.`);
  } catch (err) {
    await conn.rollback();
    console.error('Gagal menjalankan seeder:', err);
    process.exitCode = 1;
  } finally {
    conn.release();
    await pool.end();
  }
}

runSeed();
