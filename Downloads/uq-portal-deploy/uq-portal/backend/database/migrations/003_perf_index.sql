-- Migrasi: indeks untuk subquery "sesi terbaru per cabang" (GET /stations) dan riwayat cabang.
-- Tanpa indeks ini, setiap cabang memindai seluruh audit_sessions. Jalankan SEKALI.
USE gapura_uq_portal;
ALTER TABLE audit_sessions ADD INDEX idx_session_branch_date (branch_id, audit_date, id);
