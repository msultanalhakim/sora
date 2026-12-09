// Beri SETIAP akun aktif sandi acak yang berbeda-beda (menggantikan hash bawaan seed).
// Pakai: node scripts/rotate-passwords.js [berkas-keluaran]   (bawaan: ./credentials-akun.txt, mode 600)
// Sandi hanya ditulis ke berkas, tidak dicetak ke layar/log. Hapus berkasnya setelah dibagikan ke pemilik akun.
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const fs = require('fs');
const crypto = require('crypto');
const pool = require('../src/config/db');
const { hashPassword } = require('../src/utils/password');

const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // tanpa karakter mirip (0/O, 1/l/I)
const randomPassword = (len = 16) =>
  Array.from({ length: len }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');

(async () => {
  const out = process.argv[2] || require('path').join(__dirname, '../credentials-akun.txt');
  const [rows] = await pool.query('SELECT id, email, full_name, role FROM employees WHERE is_active = 1 ORDER BY id');
  const lines = ['# Sandi sementara. Minta tiap pengguna login lalu Ganti Sandi. HAPUS berkas ini setelah dibagikan.', ''];
  for (const r of rows) {
    const pw = randomPassword();
    await pool.query(
      'UPDATE employees SET password_hash = ?, token_version = token_version + 1 WHERE id = ?',
      [await hashPassword(pw), r.id]
    );
    lines.push(`${r.email}\t${pw}\t${r.role}`);
  }
  fs.writeFileSync(out, lines.join('\n') + '\n', { mode: 0o600 });
  console.log(`Selesai: ${rows.length} akun diberi sandi acak unik. Daftar: ${out} (chmod 600).`);
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
