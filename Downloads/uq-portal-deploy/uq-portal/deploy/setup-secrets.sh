#!/bin/bash
# Pembuat konfigurasi aman untuk UQ Portal (jalankan SEKALI di server, sebagai user biasa yang punya sudo).
# Pakai:  bash deploy/setup-secrets.sh <domain> [--with-db] [--lock-root]
#   <domain>     mis. uqportal-uat.southeastasia.cloudapp.azure.com (untuk CORS_ORIGIN)
#   --with-db    buat database + user 'uqapp' (sandi acak), impor schema, seed, lalu acak sandi semua akun
#   --lock-root  beri root MySQL sandi acak (mode sandi); tanpa ini root tetap lewat auth_socket (sudah aman)
set -euo pipefail
DOMAIN="${1:?Isi domain: bash deploy/setup-secrets.sh <domain> [--with-db] [--lock-root]}"; shift || true
WITH_DB=0; LOCK_ROOT=0
for a in "$@"; do [ "$a" = "--with-db" ] && WITH_DB=1; [ "$a" = "--lock-root" ] && LOCK_ROOT=1; done

ROOT="$(cd "$(dirname "$0")/.." && pwd)"; B="$ROOT/backend"
rnd() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c "$1"; }   # alfanumerik: aman di .env dan SQL

JWT_SECRET="$(openssl rand -hex 48)"
DB_PASSWORD="$(rnd 32)"
DEFAULT_PASSWORD="$(rnd 20)"
ROOT_PASSWORD="$(rnd 32)"
UPLOAD_DIR="${UPLOAD_DIR:-/var/lib/uq-uploads}"

# 1) Folder foto persisten di luar folder aplikasi (tidak tertimpa saat update)
sudo mkdir -p "$UPLOAD_DIR"/{findings,followups} && sudo chown -R "$USER" "$UPLOAD_DIR" && chmod 750 "$UPLOAD_DIR"

# 2) backend/.env
[ -f "$B/.env" ] && cp "$B/.env" "$B/.env.bak.$(date +%s)" && echo "Catatan: .env lama dicadangkan."
umask 077
cat > "$B/.env" <<ENV
NODE_ENV=production
PORT=4000
TZ=Asia/Jakarta
TRUST_PROXY=1
CORS_ORIGIN=https://$DOMAIN
RESTRICT_SESSION_ADMIN=true

DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=uqapp
DB_PASSWORD=$DB_PASSWORD
DB_NAME=gapura_uq_portal
DB_TIME_ZONE=+07:00
DB_SSL=false

JWT_SECRET=$JWT_SECRET
JWT_EXPIRES_IN=12h
DEFAULT_PASSWORD=$DEFAULT_PASSWORD
UPLOAD_DIR=$UPLOAD_DIR
ENV
chmod 600 "$B/.env"
echo "OK  backend/.env dibuat (chmod 600)."

# 3) Database (opsional)
if [ "$WITH_DB" = 1 ]; then
  sudo mysql <<SQL
CREATE DATABASE IF NOT EXISTS gapura_uq_portal CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'uqapp'@'localhost' IDENTIFIED BY '$DB_PASSWORD';
ALTER USER 'uqapp'@'localhost' IDENTIFIED BY '$DB_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX ON gapura_uq_portal.* TO 'uqapp'@'localhost';
FLUSH PRIVILEGES;
SQL
  sudo mysql gapura_uq_portal < "$B/database/schema.sql"
  ( cd "$B" && npm ci --omit=dev >/dev/null && node scripts/seed.js && node scripts/rotate-passwords.js )
  echo "OK  database, user uqapp, skema, seed; sandi akun diacak (lihat backend/credentials-akun.txt)."
fi

# 4) Root MySQL (opsional)
if [ "$LOCK_ROOT" = 1 ]; then
  sudo mysql -e "ALTER USER 'root'@'localhost' IDENTIFIED WITH caching_sha2_password BY '$ROOT_PASSWORD'; FLUSH PRIVILEGES;"
  printf '[client]\nuser=root\npassword=%s\n' "$ROOT_PASSWORD" | sudo tee /root/.my.cnf >/dev/null && sudo chmod 600 /root/.my.cnf
  echo "OK  root MySQL diberi sandi acak, disimpan di /root/.my.cnf (dipakai backup.sh)."
fi

# 5) Ringkasan rahasia (satu berkas, 600)
S="$HOME/uq-secrets.txt"
{ echo "DB_PASSWORD=$DB_PASSWORD"; echo "JWT_SECRET=$JWT_SECRET";
  [ "$LOCK_ROOT" = 1 ] && echo "MYSQL_ROOT_PASSWORD=$ROOT_PASSWORD"; } > "$S"; chmod 600 "$S"
echo "Rahasia dicatat di $S. Pindahkan ke password manager, lalu: shred -u $S"
echo "Selanjutnya: pm2 start deploy/ecosystem.config.cjs && pm2 save"
