-- 006: rentang tanggal audit (tanggal selesai) dan child-list ceklis (list > sub-list > child-list)
-- Jalankan sekali pada database lama. schema.sql sudah memuat perubahan ini.
ALTER TABLE audit_sessions ADD COLUMN audit_end_date DATE NULL AFTER audit_date;
ALTER TABLE checklist_items ADD COLUMN parent_id INT NULL AFTER category_id;
ALTER TABLE checklist_items ADD CONSTRAINT fk_checklist_items_parent FOREIGN KEY (parent_id) REFERENCES checklist_items(id) ON DELETE RESTRICT;
