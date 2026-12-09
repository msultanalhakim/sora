const path = require('path');

const ROOT = path.join(__dirname, '../..');
/** Lokasi foto unggahan. Atur UPLOAD_DIR ke disk/volume persisten (mis. /var/lib/uq-uploads atau mount Azure Files). */
const UPLOAD_ROOT = path.resolve(process.env.UPLOAD_DIR || path.join(ROOT, 'uploads'));

/** '/uploads/findings/x.webp' -> path absolut di dalam UPLOAD_ROOT; null bila keluar dari folder (anti path traversal). */
const uploadPath = (url) => {
  const rel = String(url || '').replace(/^\/?uploads\//, '');
  const file = path.resolve(UPLOAD_ROOT, rel);
  return file.startsWith(UPLOAD_ROOT + path.sep) ? file : null;
};

module.exports = { ROOT, UPLOAD_ROOT, uploadPath };
