const multer = require('multer');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.mimetype)) return cb(null, true);
    cb(Object.assign(new Error('File harus berupa gambar (JPG, PNG, WebP, HEIC)'), { statusCode: 400 }));
  },
});

module.exports = upload;
