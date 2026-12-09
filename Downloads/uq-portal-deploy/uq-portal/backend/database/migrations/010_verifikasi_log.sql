-- 010: verifikasi tindak lanjut per NC, penguncian + riwayat versi, dan log aktivitas.
-- Jalankan sekali pada database lama. schema.sql sudah memuat perubahan ini.

-- Status verifikasi per temuan (NULL = belum ditinjau auditor)
ALTER TABLE audit_item_results
  ADD COLUMN review_status ENUM('ACCEPTED', 'REJECTED') NULL AFTER followup_by_name,
  ADD COLUMN review_notes TEXT NULL AFTER review_status,
  ADD COLUMN reviewed_by_id INT NULL AFTER review_notes,
  ADD COLUMN reviewed_at TIMESTAMP NULL AFTER reviewed_by_id,
  ADD CONSTRAINT fk_result_reviewer FOREIGN KEY (reviewed_by_id) REFERENCES employees(id);

-- Riwayat setiap kiriman tindak lanjut (tidak ada yang ditimpa)
CREATE TABLE IF NOT EXISTS followup_versions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    audit_session_id INT NOT NULL,
    checklist_item_id INT NOT NULL,
    version INT NOT NULL,
    notes TEXT NOT NULL,
    photo_url VARCHAR(255) NULL,
    submitted_by_name VARCHAR(120) NOT NULL,
    source ENUM('LINK', 'STAFF') NOT NULL DEFAULT 'LINK',
    review_status ENUM('ACCEPTED', 'REJECTED') NULL,
    review_notes TEXT NULL,
    reviewed_by_id INT NULL,
    reviewed_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_followup_version (audit_session_id, checklist_item_id, version),
    FOREIGN KEY (audit_session_id) REFERENCES audit_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (checklist_item_id) REFERENCES checklist_items(id) ON DELETE RESTRICT,
    FOREIGN KEY (reviewed_by_id) REFERENCES employees(id)
);

-- Log aktivitas (siapa melakukan apa). Nama aktor disimpan sebagai salinan agar tetap terbaca bila akun berubah.
CREATE TABLE IF NOT EXISTS activity_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    actor_id INT NULL,
    actor_name VARCHAR(160) NOT NULL,
    actor_type ENUM('STAFF', 'LINK', 'SYSTEM') NOT NULL DEFAULT 'STAFF',
    action VARCHAR(40) NOT NULL,
    session_id INT NULL,
    branch_code VARCHAR(10) NULL,
    audit_year SMALLINT NULL,
    item_id INT NULL,
    summary VARCHAR(400) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_log_created (created_at),
    INDEX idx_log_action (action, created_at),
    INDEX idx_log_session (session_id, created_at)
);

-- Data lama: tindak lanjut yang sudah terisi dijadikan versi 1; pada audit Closed otomatis dianggap Diterima.
INSERT INTO followup_versions (audit_session_id, checklist_item_id, version, notes, photo_url, submitted_by_name, source)
SELECT r.audit_session_id, r.checklist_item_id, 1, COALESCE(r.followup_notes, ''),
       JSON_UNQUOTE(JSON_EXTRACT(r.followup_photos, '$[0].url')), COALESCE(r.followup_by_name, 'Tidak tercatat'), 'STAFF'
  FROM audit_item_results r
 WHERE r.result_status = 'NC' AND r.followup_status = 'COMPLETED';

UPDATE audit_item_results r JOIN audit_sessions s ON s.id = r.audit_session_id
   SET r.review_status = 'ACCEPTED', r.reviewed_by_id = s.verified_by_id, r.reviewed_at = s.verified_at
 WHERE r.result_status = 'NC' AND r.followup_status = 'COMPLETED' AND s.status = 'CLOSED';

UPDATE followup_versions v JOIN audit_item_results r
    ON r.audit_session_id = v.audit_session_id AND r.checklist_item_id = v.checklist_item_id
   SET v.review_status = r.review_status, v.reviewed_by_id = r.reviewed_by_id, v.reviewed_at = r.reviewed_at
 WHERE r.review_status = 'ACCEPTED';

-- NC yang selesai kini berarti "Diterima auditor", bukan sekadar terisi
UPDATE audit_sessions s
   SET nc_resolved_count = (SELECT COUNT(*) FROM audit_item_results r
                             WHERE r.audit_session_id = s.id AND r.result_status = 'NC' AND r.review_status = 'ACCEPTED');
