#!/bin/bash
# Backup harian database + foto. Pasang di cron: 0 2 * * * root /srv/uq-portal/deploy/backup.sh
# Isi kredensial lewat /root/.my.cnf ([client] user=... password=...) agar sandi tidak muncul di daftar proses.
set -euo pipefail
D=${BACKUP_DIR:-/var/backups/uq}; T=$(date +%F_%H%M)
UP=${UPLOAD_DIR:-/srv/uq-portal/backend/uploads}
mkdir -p "$D"
mysqldump --single-transaction --routines gapura_uq_portal | gzip > "$D/db_$T.sql.gz"
tar -czf "$D/uploads_$T.tgz" -C "$(dirname "$UP")" "$(basename "$UP")"
find "$D" -type f -mtime +14 -delete
# Salin ke luar server (wajib): azcopy copy "$D/*_$T*" "<URL-Blob-SAS>"  atau  rclone copy "$D" remote:uq-backup
