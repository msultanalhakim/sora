const express = require('express');
const upload = require('../middlewares/uploadWebpMiddleware');
const { requireAuth, requireAdmin } = require('../middlewares/authMiddleware');
const session = require('../controllers/sessionController');
const master = require('../controllers/masterController');
const dashboard = require('../controllers/dashboardController');
const followup = require('../controllers/followupController');
const activity = require('../controllers/activityController');
const { logActivity } = require('../utils/activity');
const pool = require('../config/db');

const router = express.Router();

// RESTRICT_SESSION_ADMIN=true: hapus sesi, ubah status, dan koreksi item hanya untuk verifikator (disarankan di produksi).
// Bawaan (tidak diatur): semua pengguna login boleh, sesuai perilaku sebelumnya.
const sessionAdminGuard = process.env.RESTRICT_SESSION_ADMIN === 'true' ? requireAdmin : (req, res, next) => next();

router.get('/health', (req, res) => res.json({ success: true, timestamp: new Date().toISOString() }));
// Kesiapan: ikut memeriksa koneksi database (untuk health check App Service / monitoring)
router.get('/ready', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ success: true, db: 'ok', timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ success: false, db: 'down' });
  }
});
router.post('/auth/login', session.login);

// Pihak bandara: tanpa login, hanya lewat tautan unik per sesi (hanya membaca temuan sesi itu & mengisi tindak lanjut)
router.get('/public/followup/:token', followup.publicGet);
router.get('/public/followup/:token/photo/:itemId/:type', followup.publicPhoto);
router.post('/public/followup/:token/items/:itemId', upload.single('photo'), followup.publicSubmit);

router.use(requireAuth);

router.get('/auth/me', session.getMe);
router.post('/auth/logout', session.logout);
router.post('/auth/change-password', session.changePassword);

// Data baca
router.get('/stations', dashboard.getStations);
router.get('/sessions', dashboard.getSessions);
router.get('/summary', dashboard.getSummary);
router.get('/sessions/:sessionId', dashboard.getSession);
router.get('/stations/:code/history', dashboard.getBranchHistory);
router.get('/dashboard', dashboard.getDashboard);
router.get('/dashboard/compare', dashboard.getComparison);
router.get('/photos', dashboard.getPhotos);
router.get('/checklist', master.getChecklist);
router.get('/employees/auditors', master.getAuditors);

// Sesi audit
router.post('/sessions', session.createSession);
router.get('/sessions/:sessionId/results', session.getSessionResults);
router.patch('/sessions/:sessionId/items/:itemId/autosave', session.autosaveItem);
router.post('/sessions/:sessionId/items/:itemId/upload-photo', upload.single('photo'), session.uploadItemPhoto);
router.post('/sessions/:sessionId/submit', session.submitSession);
// Auditor memiliki hak akses luas seperti verifikator untuk seluruh sesi; yang dibedakan hanya Master Data (di bawah)
router.post('/sessions/:sessionId/verify', session.verifySession);
router.patch('/sessions/:sessionId/items/:itemId/review', session.reviewFinding);
router.patch('/sessions/:sessionId', session.updateSession);
router.patch('/sessions/:sessionId/items/:itemId/admin-edit', sessionAdminGuard, session.adminEditItem);
router.patch('/sessions/:sessionId/status', sessionAdminGuard, session.adminSetStatus);
router.delete('/sessions/:sessionId', sessionAdminGuard, session.deleteSession);

// Tautan tindak lanjut untuk pihak bandara
router.get('/sessions/:sessionId/followup-link', followup.getLink);
router.post('/sessions/:sessionId/followup-link', followup.createLink);
router.delete('/sessions/:sessionId/followup-link', followup.revokeLink);

// Master data (satu-satunya area khusus verifikator)
// Log aktivitas: hanya verifikator
router.get('/activity-logs', requireAdmin, activity.list);

router.use('/master', requireAdmin);
// Setiap perubahan master data yang berhasil dicatat di log aktivitas
router.use('/master', (req, res, next) => {
  if (req.method !== 'GET') {
    res.on('finish', () => {
      if (res.statusCode < 400) void logActivity({ user: req.user, action: 'MASTER', summary: activity.describeMaster(req) });
    });
  }
  next();
});
router.get('/master', master.getAllMasterData);
router.patch('/master/:table/:id/toggle-active', master.toggleActive);
router.delete('/master/:table/:id', master.deleteMaster);
router.post('/master/categories', master.createCategory);
router.patch('/master/categories/:id', master.updateCategory);
router.patch('/master/items/:id', master.updateItem);
router.patch('/master/employees/:id', master.updateEmployee);
router.post('/master/items', master.createItem);
router.post('/master/checklist/import', master.importChecklist);
router.post('/master/branches', master.createBranch);
router.patch('/master/branches/:code', master.updateBranch);
router.post('/master/employees', master.createEmployee);
router.post('/master/employees/:id/reset-password', master.resetEmployeePassword);

module.exports = router;