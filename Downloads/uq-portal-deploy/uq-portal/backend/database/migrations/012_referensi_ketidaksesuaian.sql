-- 012: Referensi Ketidaksesuaian (klausul / regulasi / manual standar yang dilanggar) pada temuan NC.
-- Kolom opsional (NULL), sehingga data lama tetap utuh. schema.sql sudah memuat perubahan ini.
-- Server API juga menambahkan kolom ini otomatis saat start bila belum ada (lihat src/utils/ensureSchema.js),
-- jadi menjalankan file ini secara manual bersifat opsional.

ALTER TABLE audit_item_results ADD COLUMN nc_reference VARCHAR(500) NULL AFTER auditor_notes;
