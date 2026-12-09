-- 014: ceklis ISAGO. Hanya sebagian cabang yang menjalani audit ISAGO, sehingga item ISAGO hanya berlaku untuk sesi ber-penanda ISAGO.
--   branches.is_isago            = cabang bersertifikasi/diaudit ISAGO (nilai bawaan sesi baru). Default FALSE.
--   checklist_categories.audit_scope / checklist_items.audit_scope = 'UMUM' (semua sesi) atau 'ISAGO' (hanya sesi ISAGO).
--       Penanda pada section utama atau section judul berlaku untuk seluruh isinya.
--   audit_sessions.is_isago      = salinan penanda saat sesi dibuat, supaya sesi lama tidak berubah bila status cabang berubah.
-- Jalankan sekali pada database lama. schema.sql sudah memuat perubahan ini; kolom juga dibuat otomatis saat server start.
-- Semua data lama otomatis menjadi non-ISAGO (UMUM). Tandai cabang ISAGO lewat Master Data > Cabang.

ALTER TABLE branches ADD COLUMN is_isago BOOLEAN NOT NULL DEFAULT FALSE AFTER branch_class;
ALTER TABLE checklist_categories ADD COLUMN audit_scope ENUM('UMUM', 'ISAGO') NOT NULL DEFAULT 'UMUM' AFTER category_name;
ALTER TABLE checklist_items ADD COLUMN audit_scope ENUM('UMUM', 'ISAGO') NOT NULL DEFAULT 'UMUM' AFTER item_level;
ALTER TABLE audit_sessions ADD COLUMN is_isago BOOLEAN NOT NULL DEFAULT FALSE AFTER method;
