const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const KEY_LEN = 64;

const hashPassword = async (plain) => {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = await scrypt(String(plain), salt, KEY_LEN);
  return `scrypt$${salt}$${key.toString('hex')}`;
};

const verifyPassword = async (plain, stored) => {
  const [scheme, salt, hash] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = await scrypt(String(plain), salt, expected.length || KEY_LEN);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};

module.exports = { hashPassword, verifyPassword };
