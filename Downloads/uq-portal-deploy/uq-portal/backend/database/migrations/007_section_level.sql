-- 007: tingkat item ceklis secara eksplisit.
--   Section utama (poin 1)      = tabel checklist_categories
--   Section judul (poin 1.1)    = checklist_items.item_level = 2 (parent_id NULL)
--   Rincian (poin 1.1.1)        = checklist_items.item_level = 3 (parent_id = id section judul)
-- Jalankan sekali pada database lama. schema.sql sudah memuat perubahan ini.
ALTER TABLE checklist_items ADD COLUMN item_level TINYINT NOT NULL DEFAULT 2 AFTER parent_id;
UPDATE checklist_items SET item_level = IF(parent_id IS NULL, 2, 3);
