const express = require('express');
const cors = require('cors');
const path = require('path');
const apiRoutes = require('./routes');
const errorMiddleware = require('./middlewares/errorMiddleware');
const { requireMedia } = require('./middlewares/authMiddleware');
const { UPLOAD_ROOT } = require('./config/paths');

const app = express();

app.disable('x-powered-by');
// Di balik reverse proxy (Nginx/Cloudflare) req.ip harus berasal dari X-Forwarded-For agar pembatas login akurat.
if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  // Server ini hanya melayani API & gambar: tidak ada skrip/gaya yang boleh dimuat dari responsnya
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; frame-ancestors 'none'");
  if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
});
// Produksi: asal lintas-situs wajib didaftarkan lewat CORS_ORIGIN (tanpa itu hanya same-origin). Dev: semua asal diizinkan.
const corsOrigins = process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean) : null;
if (corsOrigins || process.env.NODE_ENV !== 'production') app.use(cors({ origin: corsOrigins || true }));
// Impor ceklis massal membawa ribuan baris sehingga butuh batas isi lebih besar daripada endpoint lain
app.use('/api/v1/master/checklist/import', express.json({ limit: '6mb' }));
app.use(express.json({ limit: '1mb' }));
// Foto audit tidak lagi publik: wajib membawa token media milik pengguna yang masih aktif
app.use(
  '/uploads',
  requireMedia,
  express.static(UPLOAD_ROOT, {
    maxAge: '1h',
    setHeaders: (res) => res.setHeader('Cache-Control', 'private, max-age=3600'),
  })
);

app.use('/api/v1', apiRoutes);
app.use('/api', (req, res) => res.status(404).json({ success: false, message: 'Endpoint tidak ditemukan' }));
app.use(errorMiddleware);

module.exports = app;
