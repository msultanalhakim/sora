/**
 * Cakupan ceklis ISAGO.
 * Item berlaku untuk sesi bila: sesi ISAGO (semua item berlaku), atau item, section judul induknya, dan
 * section utamanya semuanya 'UMUM'. Query pemakai harus memiliki alias `i` (checklist_items) dan `c` (checklist_categories).
 * Parameter: satu nilai 0/1 (sesi ISAGO) untuk placeholder `?`.
 */
const APPLICABLE_SQL = `(? = 1 OR (c.audit_scope = 'UMUM' AND i.audit_scope = 'UMUM'
          AND NOT EXISTS (SELECT 1 FROM checklist_items pi WHERE pi.id = i.parent_id AND pi.audit_scope = 'ISAGO')))`;

/**
 * Item yang benar-benar ditanyakan (leaf): rincian (child-list) milik section judul aktif, ATAU section judul tanpa
 * rincian aktif (pertanyaan mandiri). Section judul yang punya rincian hanya judul kelompok, tidak dijawab.
 * Query pemakai harus memiliki alias `i` (checklist_items).
 */
const LEAF_SQL = `((i.parent_id IS NOT NULL AND EXISTS (SELECT 1 FROM checklist_items pr WHERE pr.id = i.parent_id AND pr.is_active = TRUE))
          OR (i.parent_id IS NULL AND NOT EXISTS (SELECT 1 FROM checklist_items k WHERE k.parent_id = i.id AND k.is_active = TRUE)))`;

const scopeOf = (v) => (v === true || v === 'ISAGO' || v === 1 || v === '1' || v === 'true' ? 'ISAGO' : 'UMUM');

module.exports = { APPLICABLE_SQL, LEAF_SQL, scopeOf };
