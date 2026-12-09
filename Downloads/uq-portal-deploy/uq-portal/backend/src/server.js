const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
// Zona waktu aplikasi (default WIB) agar tanggal audit/tenggat tidak bergeser di server berzona UTC
if (!process.env.TZ) process.env.TZ = 'Asia/Jakarta';

const { ensureJwtSecret } = require('./config/env');
ensureJwtSecret();

const pool = require('./config/db');
const app = require('./app');
const { ensureSchema } = require('./utils/ensureSchema');

const PORT = process.env.PORT || 4000;

async function start() {
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    console.error('Gagal terhubung ke database:', err.message);
    process.exit(1);
  }
  try {
    await ensureSchema();
  } catch (err) {
    console.error('Penyesuaian skema otomatis gagal, jalankan migrasi 012-014 manual dengan akun admin DB:', err.message);
    if (process.env.NODE_ENV === 'production') process.exit(1);
  }
  const server = app.listen(PORT, () => console.log(`SSQ Audit API berjalan di port ${PORT}`));

  const shutdown = () => server.close(() => pool.end().finally(() => process.exit(0)));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

// Jaring pengaman: kesalahan tak tertangani dicatat, tidak menjatuhkan server secara diam-diam
process.on('unhandledRejection', (reason) => console.error('[SSQ] unhandledRejection:', reason));
process.on('uncaughtException', (err) => console.error('[SSQ] uncaughtException:', err));

start();
