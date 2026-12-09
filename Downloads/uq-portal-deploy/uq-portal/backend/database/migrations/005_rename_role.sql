-- Migrasi: peran AUDITOR_UQ diganti menjadi AUDITOR. Jalankan SEKALI, sebelum menjalankan backend versi ini.
USE gapura_uq_portal;

ALTER TABLE employees MODIFY role ENUM('AUDITOR_UQ', 'AUDITOR', 'VERIFIER_ADMIN') NOT NULL DEFAULT 'AUDITOR_UQ';
UPDATE employees SET role = 'AUDITOR' WHERE role = 'AUDITOR_UQ';
ALTER TABLE employees MODIFY role ENUM('AUDITOR', 'VERIFIER_ADMIN') NOT NULL DEFAULT 'AUDITOR';
