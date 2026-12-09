CREATE DATABASE IF NOT EXISTS gapura_uq_portal
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE gapura_uq_portal;

-- 1. MASTER AKUN KARYAWAN (Tanpa NIP, menggunakan Email & Password Hash)
CREATE TABLE IF NOT EXISTS employees (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(150) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL,
    position VARCHAR(100) NOT NULL,
    role ENUM('AUDITOR', 'VERIFIER_ADMIN') NOT NULL DEFAULT 'AUDITOR',
    password_hash VARCHAR(255) NOT NULL,
    token_version INT UNSIGNED NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Token JWT yang dicabut (logout); baris kedaluwarsa dibersihkan otomatis saat logout
CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti CHAR(32) PRIMARY KEY,
    expires_at DATETIME NOT NULL,
    INDEX idx_revoked_expires (expires_at)
);

-- 2. MASTER CABANG BANDARA
CREATE TABLE IF NOT EXISTS branches (
    id INT AUTO_INCREMENT PRIMARY KEY,
    branch_code VARCHAR(10) NOT NULL UNIQUE,
    branch_name VARCHAR(150) NOT NULL,
    region VARCHAR(80) NOT NULL,
    branch_class INT NOT NULL,
    -- Cabang yang menjalani audit ISAGO (nilai bawaan penanda ISAGO pada sesi baru). Default: bukan ISAGO
    is_isago BOOLEAN NOT NULL DEFAULT FALSE,
    -- Interval wajib audit (tahun). NULL = otomatis: Kelas 1-3 = 1 tahun, Kelas 4-5 = 2 tahun, Kelas 6/Representative = 3 tahun
    audit_interval_years TINYINT NULL,
    operational_status ENUM('Aktif', 'Pemeliharaan', 'Nonaktif') NOT NULL DEFAULT 'Aktif',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 3. MASTER KATEGORI CEKLIS
CREATE TABLE IF NOT EXISTS checklist_categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    category_name VARCHAR(150) NOT NULL,
    -- 'ISAGO' = seluruh isi section hanya berlaku untuk sesi ISAGO
    audit_scope ENUM('UMUM', 'ISAGO') NOT NULL DEFAULT 'UMUM',
    sort_order INT NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 4. MASTER SUB-LIST CEKLIS
CREATE TABLE IF NOT EXISTS checklist_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    category_id INT NOT NULL,
    -- child-list: bila terisi, baris ini adalah anak dari sub-list lain (induknya menjadi judul kelompok)
    parent_id INT NULL,
    -- Tingkat: 2 = section judul (1.1), 3 = rincian (1.1.1). Section utama (1) adalah checklist_categories.
    item_level TINYINT NOT NULL DEFAULT 2,
    -- 'ISAGO' = item (atau seluruh rincian di bawah section judul ini) hanya berlaku untuk sesi ISAGO
    audit_scope ENUM('UMUM', 'ISAGO') NOT NULL DEFAULT 'UMUM',
    question_text TEXT NOT NULL,
    reference_standard VARCHAR(100) NULL,
    default_severity ENUM('MAJOR', 'MINOR', 'OBSERVATION') NOT NULL DEFAULT 'MAJOR',
    sort_order INT NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES checklist_categories(id) ON DELETE RESTRICT,
    FOREIGN KEY (parent_id) REFERENCES checklist_items(id) ON DELETE RESTRICT
);

-- 5. SESI AUDIT UTAMA
CREATE TABLE IF NOT EXISTS audit_sessions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    branch_id INT NOT NULL,
    audit_year YEAR NOT NULL,
    audit_date DATE NOT NULL,
    audit_end_date DATE NULL,
    method ENUM('On-Site', 'Online') NOT NULL DEFAULT 'On-Site',
    -- Salinan penanda ISAGO saat sesi dibuat; menentukan ceklis yang berlaku
    is_isago BOOLEAN NOT NULL DEFAULT FALSE,
    status ENUM('DRAFT', 'OPEN', 'IN_PROCESS', 'CLOSED') NOT NULL DEFAULT 'DRAFT',
    total_c INT NOT NULL DEFAULT 0,
    total_nc INT NOT NULL DEFAULT 0,
    total_na INT NOT NULL DEFAULT 0,
    major_count INT NOT NULL DEFAULT 0,
    minor_count INT NOT NULL DEFAULT 0,
    observation_count INT NOT NULL DEFAULT 0,
    nc_resolved_count INT NOT NULL DEFAULT 0,
    was_late BOOLEAN NOT NULL DEFAULT FALSE,
    compliance_score DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    nearest_due_date DATE NULL,
    revision_requested BOOLEAN NOT NULL DEFAULT FALSE,
    revision_notes TEXT NULL,
    verified_by_id INT NULL,
    verified_at TIMESTAMP NULL,
    verification_notes TEXT NULL,
    created_by_id INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (branch_id) REFERENCES branches(id),
    FOREIGN KEY (verified_by_id) REFERENCES employees(id),
    FOREIGN KEY (created_by_id) REFERENCES employees(id),
    INDEX idx_session_filter (audit_year, status, method, branch_id),
    INDEX idx_session_branch_date (branch_id, audit_date, id)
);

-- 6. TIM AUDITOR BERTUGAS
CREATE TABLE IF NOT EXISTS audit_session_auditors (
    audit_session_id INT NOT NULL,
    employee_id INT NOT NULL,
    role_in_session ENUM('LEAD', 'MEMBER') NOT NULL DEFAULT 'MEMBER',
    PRIMARY KEY (audit_session_id, employee_id),
    FOREIGN KEY (audit_session_id) REFERENCES audit_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT
);

-- 7. KATEGORI YANG DISERTAKAN DALAM SESI AUDIT
CREATE TABLE IF NOT EXISTS audit_session_categories (
    audit_session_id INT NOT NULL,
    category_id INT NOT NULL,
    is_included BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (audit_session_id, category_id),
    FOREIGN KEY (audit_session_id) REFERENCES audit_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES checklist_categories(id) ON DELETE RESTRICT
);

-- 8. HASIL CEKLIS & TINDAK LANJUT NC
CREATE TABLE IF NOT EXISTS audit_item_results (
    id INT AUTO_INCREMENT PRIMARY KEY,
    audit_session_id INT NOT NULL,
    checklist_item_id INT NOT NULL,
    result_status ENUM('C', 'NC', 'NA') NULL,
    severity ENUM('MAJOR', 'MINOR', 'OBSERVATION') NULL,
    due_days INT NULL,
    due_date DATE NULL,
    is_repeat_finding BOOLEAN NOT NULL DEFAULT FALSE,
    auditor_notes TEXT NULL,
    nc_reference VARCHAR(500) NULL,
    pic VARCHAR(100) NULL,
    finding_photos JSON NULL,
    followup_status ENUM('NONE', 'OPEN', 'COMPLETED') NOT NULL DEFAULT 'NONE',
    followup_notes TEXT NULL,
    followup_photos JSON NULL,
    followup_by_name VARCHAR(120) NULL,
    followup_by_email VARCHAR(160) NULL,
    review_status ENUM('ACCEPTED', 'REJECTED') NULL,
    review_notes TEXT NULL,
    reviewed_by_id INT NULL,
    reviewed_at TIMESTAMP NULL,
    followup_updated_by_id INT NULL,
    followup_updated_at TIMESTAMP NULL,
    last_updated_by_id INT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_session_item (audit_session_id, checklist_item_id),
    FOREIGN KEY (audit_session_id) REFERENCES audit_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (checklist_item_id) REFERENCES checklist_items(id) ON DELETE RESTRICT,
    FOREIGN KEY (followup_updated_by_id) REFERENCES employees(id),
    FOREIGN KEY (last_updated_by_id) REFERENCES employees(id),
    FOREIGN KEY (reviewed_by_id) REFERENCES employees(id)
);

-- 9. TAUTAN TINDAK LANJUT UNTUK PIHAK BANDARA (tanpa login; hanya hash token yang disimpan)
CREATE TABLE IF NOT EXISTS followup_links (
    id INT AUTO_INCREMENT PRIMARY KEY,
    audit_session_id INT NOT NULL,
    token_hash CHAR(64) NOT NULL UNIQUE,
    token VARCHAR(64) NULL,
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

-- 10. RIWAYAT KIRIMAN TINDAK LANJUT & LOG AKTIVITAS
-- Riwayat setiap kiriman tindak lanjut (tidak ada yang ditimpa)
CREATE TABLE IF NOT EXISTS followup_versions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    audit_session_id INT NOT NULL,
    checklist_item_id INT NOT NULL,
    version INT NOT NULL,
    notes TEXT NOT NULL,
    photo_url VARCHAR(255) NULL,
    submitted_by_name VARCHAR(120) NOT NULL,
    submitted_by_email VARCHAR(160) NULL,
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
