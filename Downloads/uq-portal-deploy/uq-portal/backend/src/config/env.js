const crypto = require('crypto');

/** Pastikan JWT_SECRET tersedia. Produksi wajib diatur; dev memakai secret acak per proses. */
function ensureJwtSecret() {
  if (process.env.JWT_SECRET) return;
  if (process.env.NODE_ENV === 'production') {
    console.error('JWT_SECRET wajib diatur di .env pada mode production.');
    process.exit(1);
  }
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
  console.warn('Peringatan: JWT_SECRET belum diatur, memakai secret acak sementara (token hangus saat server restart).');
}

module.exports = { ensureJwtSecret };
