const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { signMedia, parseMedia } = require('../utils/mediaToken');

const UNAUTHORIZED = { success: false, message: 'Sesi berakhir, silakan masuk kembali' };

exports.toPublicUser = (u) => ({
  id: u.id,
  email: u.email,
  name: u.full_name,
  position: u.position,
  role: u.role,
  isAdmin: u.role === 'VERIFIER_ADMIN',
});

/** JWT memuat jti (untuk pencabutan saat logout) dan tv (token_version; naik saat sandi diganti/direset). */
exports.signToken = (user) =>
  jwt.sign({ sub: String(user.id), role: user.role, tv: user.token_version ?? 0 }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '12h',
    algorithm: 'HS256',
    jwtid: crypto.randomBytes(16).toString('hex'),
  });

/** Terbitkan JWT + token media yang masa berlakunya sama. */
exports.issueSession = (user) => {
  const token = exports.signToken(user);
  const { exp, jti } = jwt.decode(token);
  return { token, mediaToken: signMedia({ uid: user.id, tv: user.token_version ?? 0, jti, exp }) };
};

exports.requireAuth = async (req, res, next) => {
  const match = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!match) return res.status(401).json(UNAUTHORIZED);

  let decoded;
  try {
    decoded = jwt.verify(match[1].trim(), process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json(UNAUTHORIZED);
  }

  try {
    const [rows] = await pool.query(
      'SELECT id, email, full_name, position, role, is_active, token_version FROM employees WHERE id = ? LIMIT 1',
      [Number(decoded.sub)]
    );
    const user = rows[0];
    if (!user || !user.is_active) {
      return res.status(401).json({ success: false, message: 'Akun tidak aktif atau tidak ditemukan' });
    }
    // Sandi diganti/direset sejak token terbit -> seluruh token lama tidak berlaku lagi
    if (Number(decoded.tv ?? 0) !== user.token_version) return res.status(401).json(UNAUTHORIZED);
    if (decoded.jti) {
      const [revoked] = await pool.query('SELECT 1 FROM revoked_tokens WHERE jti = ? LIMIT 1', [decoded.jti]);
      if (revoked.length) return res.status(401).json(UNAUTHORIZED);
    }
    req.user = exports.toPublicUser(user);
    req.auth = { jti: decoded.jti || 'legacy', exp: decoded.exp, tv: user.token_version };
    next();
  } catch (err) {
    next(err);
  }
};

exports.requireAdmin = (req, res, next) =>
  req.user?.isAdmin ? next() : res.status(403).json({ success: false, message: 'Akses khusus verifikator' });

// Guard /uploads: foto audit hanya untuk pengguna yang sedang masuk (?mt=<token media>)
const mediaCache = new Map();
const MEDIA_CACHE_MS = 30_000;
exports.requireMedia = async (req, res, next) => {
  const t = parseMedia(req.query.mt);
  if (!t) return res.status(401).type('text/plain').send('Unauthorized');
  try {
    const key = `${t.uid}:${t.jti}`;
    let hit = mediaCache.get(key);
    if (!hit || Date.now() - hit.at > MEDIA_CACHE_MS) {
      const [[u]] = await pool.query('SELECT is_active, token_version FROM employees WHERE id = ? LIMIT 1', [t.uid]);
      const [revoked] = await pool.query('SELECT 1 FROM revoked_tokens WHERE jti = ? LIMIT 1', [t.jti]);
      hit = { ok: Boolean(u && u.is_active && u.token_version === t.tv && revoked.length === 0), at: Date.now() };
      if (mediaCache.size > 5000) mediaCache.clear();
      mediaCache.set(key, hit);
    }
    if (!hit.ok) return res.status(401).type('text/plain').send('Unauthorized');
    next();
  } catch (err) {
    next(err);
  }
};
