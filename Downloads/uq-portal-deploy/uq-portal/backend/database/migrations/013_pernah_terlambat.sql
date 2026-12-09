-- 013: penanda sesi/cabang yang pernah terlambat menindaklanjuti NCR (Major/Minor).
-- Jalankan sekali pada database lama. schema.sql sudah memuat perubahan ini; kolom juga dibuat otomatis saat server start.
-- Nilai diisi otomatis oleh server (NCR lewat tenggat belum dikirim, atau dikirim setelah tenggat) dan tidak pernah dicabut.

ALTER TABLE audit_sessions ADD COLUMN was_late BOOLEAN NOT NULL DEFAULT FALSE AFTER nc_resolved_count;
