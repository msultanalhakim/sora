-- Migrasi: pencabutan token (logout / ganti sandi) dan token media untuk foto.
-- Jalankan SEKALI pada database yang sudah ada, SEBELUM menjalankan backend versi ini.
USE gapura_uq_portal;

ALTER TABLE employees ADD COLUMN token_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER password_hash;

CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti CHAR(32) PRIMARY KEY,
    expires_at DATETIME NOT NULL,
    INDEX idx_revoked_expires (expires_at)
);
