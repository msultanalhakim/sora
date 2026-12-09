const isProd = process.env.NODE_ENV === 'production';

const DB_ERRORS = {
  ER_NO_REFERENCED_ROW_2: [400, 'Data referensi tidak ditemukan'],
  ER_ROW_IS_REFERENCED_2: [409, 'Data masih dipakai oleh data lain'],
  ER_DATA_TOO_LONG: [400, 'Isi data terlalu panjang'],
  ER_TRUNCATED_WRONG_VALUE: [400, 'Format data tidak valid'],
  ER_TRUNCATED_WRONG_VALUE_FOR_FIELD: [400, 'Format data tidak valid'],
  ER_WRONG_VALUE_FOR_TYPE: [400, 'Format data tidak valid'],
  WARN_DATA_TRUNCATED: [400, 'Nilai data tidak valid'],
  ER_BAD_NULL_ERROR: [400, 'Data wajib belum lengkap'],
};

function duplicateMessage(err) {
  const m = err.sqlMessage || '';
  if (m.includes('email')) return 'Alamat email sudah terdaftar pada akun lain';
  if (m.includes('branch_code')) return 'Kode cabang bandara sudah terdaftar';
  return 'Data sudah terdaftar';
}

// eslint-disable-next-line no-unused-vars
function errorMiddleware(err, req, res, next) {
  let status = err.statusCode || err.status || 500;
  let message = err.message;

  if (err.code === 'ER_DUP_ENTRY') {
    status = 409;
    message = duplicateMessage(err);
  } else if (DB_ERRORS[err.code]) {
    [status, message] = DB_ERRORS[err.code];
  } else if (err.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = 'Ukuran file melebihi batas 15 MB';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Format JSON tidak valid';
  }

  if (status >= 500) {
    console.error('[SSQ API Error]:', err);
    if (isProd) message = 'Terjadi kesalahan pada server';
  }
  res.status(status).json({ success: false, message: message || 'Terjadi kesalahan pada server' });
}

module.exports = errorMiddleware;
