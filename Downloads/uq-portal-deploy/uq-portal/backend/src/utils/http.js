const pool = require('../config/db');

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

/** Nilai kolom JSON (objek pada MySQL, string pada MariaDB) menjadi array. */
const parseJson = (v) => {
  if (!v) return [];
  if (typeof v !== 'string') return Array.isArray(v) ? v : [];
  try {
    const parsed = JSON.parse(v);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

module.exports = { httpError, withTransaction, parseJson };
