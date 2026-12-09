-- Migrasi: wilayah berbasis pulau + tenggat baru (Major 15 hari, Minor/Observasi 30 hari)
-- Jalankan SEKALI pada database yang sudah berisi data. Aman dijalankan ulang (idempoten).
USE gapura_uq_portal;

-- 1. Wilayah cabang -> pulau. Cabang buatan admin dengan wilayah lama dipetakan manual lewat menu Master Data.
UPDATE branches SET region = CASE
  WHEN branch_code IN ('CGK', 'HLP', 'SUB', 'YIA', 'SOC', 'SRG', 'BWX', 'KJT', 'JOG', 'BDO') THEN 'Pulau Jawa'
  WHEN branch_code IN ('DPS', 'LOP', 'LBJ', 'KOE') THEN 'Bali & Nusa Tenggara'
  WHEN branch_code IN ('KNO', 'BTH', 'PDG', 'PKU', 'PLM', 'BTJ', 'TKG', 'PGK', 'TNJ', 'BKS', 'DJB', 'DTB', 'FLZ', 'TJQ', 'GNS') THEN 'Pulau Sumatera'
  WHEN branch_code IN ('BPN', 'BDJ', 'PNK', 'AAP') THEN 'Pulau Kalimantan'
  WHEN branch_code IN ('UPG', 'MDC') THEN 'Pulau Sulawesi'
  WHEN branch_code IN ('AMQ') THEN 'Kepulauan Maluku'
  WHEN branch_code IN ('DJJ', 'MKQ', 'MKW', 'BIK') THEN 'Pulau Papua'
  ELSE region
END
WHERE region IN ('Jabotabek', 'Jawa-Bali', 'Sumatera', 'Timur');

-- 2. Tenggat: geser due_date mengikuti batas hari baru, lalu simpan batas barunya.
--    (MySQL mengevaluasi SET dari kiri ke kanan, jadi due_date harus diubah sebelum due_days.)
UPDATE audit_item_results
   SET due_date = IF(due_date IS NULL OR due_days IS NULL, due_date,
                     DATE_ADD(DATE_SUB(due_date, INTERVAL due_days DAY), INTERVAL IF(severity = 'MAJOR', 15, 30) DAY)),
       due_days = IF(severity = 'MAJOR', 15, 30)
 WHERE result_status = 'NC' AND severity IS NOT NULL AND due_days IS NOT NULL AND due_days <> IF(severity = 'MAJOR', 15, 30);

-- 3. Hitung ulang tenggat terdekat pada ringkasan sesi.
UPDATE audit_sessions s
   SET nearest_due_date = (SELECT MIN(r.due_date) FROM audit_item_results r
                            WHERE r.audit_session_id = s.id AND r.result_status = 'NC' AND r.followup_status <> 'COMPLETED');
