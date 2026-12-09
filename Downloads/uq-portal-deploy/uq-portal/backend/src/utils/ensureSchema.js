const pool = require('../config/db');

/**
 * Penyesuaian skema ringan yang aman dijalankan berulang (idempotent), supaya database lama
 * tidak perlu migrasi manual saat kode baru dipasang. Tidak mengubah/menghapus data yang ada.
 */
async function addColumnIfMissing(table, column, ddl) {
  const [[row]] = await pool.query(
    'SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [table, column]
  );
  if (Number(row.n) === 0) {
    await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    console.log(`Migrasi otomatis: kolom ${table}.${column} ditambahkan`);
  }
}

async function ensureSchema() {
  // 012: Referensi Ketidaksesuaian pada temuan NC
  await addColumnIfMissing('audit_item_results', 'nc_reference', 'VARCHAR(500) NULL AFTER auditor_notes');
  // 013: penanda cabang/sesi yang pernah terlambat menindaklanjuti NCR
  await addColumnIfMissing('audit_sessions', 'was_late', 'BOOLEAN NOT NULL DEFAULT FALSE AFTER nc_resolved_count');
  // 014: ceklis ISAGO (hanya sebagian cabang)
  await addColumnIfMissing('branches', 'is_isago', 'BOOLEAN NOT NULL DEFAULT FALSE AFTER branch_class');
  await addColumnIfMissing('checklist_categories', 'audit_scope', "ENUM('UMUM', 'ISAGO') NOT NULL DEFAULT 'UMUM' AFTER category_name");
  await addColumnIfMissing('checklist_items', 'audit_scope', "ENUM('UMUM', 'ISAGO') NOT NULL DEFAULT 'UMUM' AFTER item_level");
  await addColumnIfMissing('audit_sessions', 'is_isago', 'BOOLEAN NOT NULL DEFAULT FALSE AFTER method');
}

module.exports = { ensureSchema };
