const crypto = require('crypto');

/**
 * Token media: tiket baca-saja untuk <img src> (browser tidak bisa mengirim header Authorization).
 * Terikat ke pengguna + jti + token_version dan kedaluwarsa bersamaan dengan JWT-nya,
 * sehingga logout / ganti sandi / nonaktifkan akun ikut mencabut akses foto.
 */
const mac = (data) => crypto.createHmac('sha256', `${process.env.JWT_SECRET}:media`).update(data).digest('base64url');

exports.signMedia = ({ uid, tv, jti, exp }) => {
  const body = `${uid}.${tv}.${jti}.${exp}`;
  return `${body}.${mac(body)}`;
};

exports.parseMedia = (token) => {
  if (typeof token !== 'string') return null;
  const i = token.lastIndexOf('.');
  if (i < 0) return null;
  const body = token.slice(0, i);
  const a = Buffer.from(token.slice(i + 1));
  const b = Buffer.from(mac(body));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const [uid, tv, jti, exp] = body.split('.');
  if (!uid || !jti || Number(exp) * 1000 < Date.now()) return null;
  return { uid: Number(uid), tv: Number(tv), jti, exp: Number(exp) };
};
