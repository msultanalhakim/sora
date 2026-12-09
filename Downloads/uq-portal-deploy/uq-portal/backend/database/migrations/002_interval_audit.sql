-- Migrasi: interval wajib audit per cabang. Jalankan SEKALI.
-- NULL = otomatis mengikuti kelas cabang:
--   Kelas Utama, 1, 2, 3 = tiap 1 tahun | Kelas 4 dan 5 = tiap 2 tahun | Kelas 6 dan Representative = tiap 3 tahun
USE gapura_uq_portal;
ALTER TABLE branches ADD COLUMN audit_interval_years TINYINT NULL AFTER branch_class;
