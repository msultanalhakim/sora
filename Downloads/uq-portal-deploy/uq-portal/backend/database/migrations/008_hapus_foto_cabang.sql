-- 008: foto cabang dihapus dari Direktori Cabang.
-- Jalankan sekali pada database lama. schema.sql sudah memuat perubahan ini.
-- (Berkas gambar lama di folder uploads/branches/ tidak lagi dipakai dan boleh dihapus manual.)
ALTER TABLE branches DROP COLUMN image_url;
