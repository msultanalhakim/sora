-- 011: email pengisi tindak lanjut (untuk pelacakan) dan token link yang bisa ditampilkan ulang kepada auditor.
-- Jalankan sekali pada database lama. schema.sql sudah memuat perubahan ini.

ALTER TABLE audit_item_results ADD COLUMN followup_by_email VARCHAR(160) NULL AFTER followup_by_name;
ALTER TABLE followup_versions  ADD COLUMN submitted_by_email VARCHAR(160) NULL AFTER submitted_by_name;

-- Token asli disimpan agar auditor dapat menampilkan link lagi. Link lama (sebelum 011) tidak punya token: buat ulang.
ALTER TABLE followup_links ADD COLUMN token VARCHAR(64) NULL AFTER token_hash;
