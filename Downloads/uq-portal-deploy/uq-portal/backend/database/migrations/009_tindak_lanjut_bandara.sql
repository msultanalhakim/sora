-- 009: tindak lanjut NC oleh pihak bandara lewat tautan unik, dan tenggat baru (NC diselesaikan 2-3 bulan).
-- Jalankan sekali pada database lama. schema.sql sudah memuat perubahan ini.

-- Tautan unik per sesi audit. Hanya hash SHA-256 token yang disimpan; token asli hanya tampil sekali saat dibuat.
CREATE TABLE IF NOT EXISTS followup_links (
    id INT AUTO_INCREMENT PRIMARY KEY,
    audit_session_id INT NOT NULL,
    token_hash CHAR(64) NOT NULL UNIQUE,
    label VARCHAR(120) NULL,
    expires_at DATETIME NULL,
    revoked_at DATETIME NULL,
    last_used_at DATETIME NULL,
    created_by_id INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_followup_session (audit_session_id),
    FOREIGN KEY (audit_session_id) REFERENCES audit_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by_id) REFERENCES employees(id)
);

-- Siapa yang mengisi tindak lanjut (pihak bandara tidak punya akun, jadi nama diisi sendiri)
ALTER TABLE audit_item_results ADD COLUMN followup_by_name VARCHAR(120) NULL AFTER followup_photos;

-- Tenggat baru: Major 60 hari, Minor/Observasi 90 hari. Tenggat NC yang masih berjalan digeser sesuai selisihnya.
UPDATE audit_item_results r JOIN audit_sessions s ON s.id = r.audit_session_id
   SET r.due_date = IF(r.due_date IS NULL, NULL, DATE_ADD(r.due_date, INTERVAL (IF(r.severity = 'MAJOR', 60, 90) - r.due_days) DAY)),
       r.due_days = IF(r.severity = 'MAJOR', 60, 90)
 WHERE r.result_status = 'NC' AND r.due_days IN (15, 30) AND s.status <> 'CLOSED';
