const mysql = require('mysql2/promise');
require('dotenv').config();

/** Offset zona waktu server aplikasi (mis. +07:00) agar CURDATE()/NOW() MySQL sejalan dengan Date di Node. */
function localOffset() {
  const min = -new Date().getTimezoneOffset();
  const abs = Math.abs(min);
  return `${min >= 0 ? '+' : '-'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'gapura_uq_portal',
  waitForConnections: true,
  connectionLimit: 15,
  queueLimit: 0,
  // Azure Database for MySQL dan MySQL terkelola lain mewajibkan TLS: set DB_SSL=true
  ssl: process.env.DB_SSL === 'true' ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
});

const dbTimeZone = process.env.DB_TIME_ZONE || localOffset();
pool.pool.on('connection', (conn) => conn.query('SET time_zone = ?', [dbTimeZone]));

module.exports = pool;
