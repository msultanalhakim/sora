// Pemakaian: npm run hash -- "kata-sandi"  (hasil dipakai untuk kolom employees.password_hash)
const { hashPassword } = require('../src/utils/password');

if (!process.argv[2]) {
  console.error('Pemakaian: npm run hash -- "kata-sandi"');
  process.exit(1);
}
hashPassword(process.argv[2]).then((h) => console.log(h));
