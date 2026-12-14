// Routes: Tasks (upload & render queue)
const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../db/database');
const queue = require('../services/queue');
const { getQuotaLimitSetting, getVideoUploadLimitSetting, getRealtimeQuotaSummary } = require('../services/quota-monitor');
const { effectiveUserId, checkChannelOwnership } = require('../middleware/ownership');
const { getUsage, getUserPeriod } = require('./billing');
const { getLimitForUser, reserveUploads, releaseUploads } = require('../middleware/planCheck');
const { isAdmin, isSuperAdmin } = require('../middleware/roles');
const { matchesMagic } = require('../services/upload-validation');
const { logInfo, logSuccess, logWarn, logError } = require('../services/logger');
const { createTaskPreview } = require('../services/asset-retention');

const crypto = require('crypto');
const { DATA_DIR, assetDirForUser, resolveOwnedAssetPath } = require('../services/asset-paths');

function sanitizeTaskError(rawError, isAdminUser = false) {
  if (!rawError || typeof rawError !== 'string') return rawError;

  if (!isAdminUser) {
    if (/unauthorized_client|invalid_grant|token expired|oauth|refresh_token|access_token/i.test(rawError)) {
      return 'Sesi YouTube channel kedaluwarsa. Silakan hubungkan ulang saluran di menu Saluran.';
    }
    if (/quotaExceeded|uploadLimitExceeded|dailyLimitExceeded/i.test(rawError)) {
      return 'Batas kuota upload YouTube harian telah tercapai. Kuota di-reset pada pukul 14:00 WIB.';
    }
    if (/Video file not found|ENOENT/i.test(rawError)) {
      return 'Berkas video sumber tidak ditemukan di penyimpanan server.';
    }
    if (/FLOWRA_ENC_KEY|FLOWRA_MEDIA_SECRET|client_secret|secret|password|credential|sqlite|database|syntaxerror/i.test(rawError)) {
      return 'Terjadi gangguan internal sistem saat memproses tugas. Silakan hubungi administrator.';
    }
    return 'Gagal memproses tugas video. Silakan coba kembali beberapa saat lagi.';
  }

  // For Admin: keep technical trace but strictly strip server paths, secrets, and raw keys
  return rawError
    .replace(/\/var\/www\/html\/[^\s:]+/g, '[APP_DIR]')
    .replace(/FLOWRA_[A-Z_]+=[^\s]+/g, '[REDACTED_SECRET]')
    .replace(/([a-f0-9]{32,64})/gi, '[REDACTED_HASH]');
}

function sanitizeTaskPaths(task, req = null) {
  if (!task || typeof task !== 'object') return task;
  const clone = { ...task };
  const isAdminUser = req ? isAdmin(req) : false;
  if (clone.error) {
    clone.error = sanitizeTaskError(clone.error, isAdminUser);
  }
  const pathKeys = ['source_path', 'rendered_path', 'thumbnail_path'];
  for (const key of pathKeys) {
    if (typeof clone[key] === 'string' && clone[key]) {
      const norm = clone[key].replace(/\\/g, '/');
      const idx = norm.lastIndexOf('/data/');
      if (idx !== -1) {
        clone[key] = norm.slice(idx);
      } else if (norm.includes('data/')) {
        const dIdx = norm.indexOf('data/');
        clone[key] = '/' + norm.slice(dIdx);
      }
    }
  }

  // Jika thumbnail_path kustom tidak ada atau filenya sudah terhapus di disk, bersihkan
  if (clone.thumbnail_path) {
    const thumbNorm = clone.thumbnail_path.replace(/\\/g, '/');
    const tIdx = thumbNorm.lastIndexOf('/data/');
    const tRel = tIdx !== -1 ? thumbNorm.slice(tIdx + 6) : thumbNorm.replace(/^data\//, '').replace(/^\/+/, '');
    const fullThumbPath = path.resolve(DATA_DIR, tRel);
    if (!fs.existsSync(fullThumbPath)) {
      clone.thumbnail_path = null;
    }
  }

  // Jika thumbnail_path kustom tidak ada, cek apakah thumbnail video sudah pernah di-generate di asset_thumbs
  if (!clone.thumbnail_path) {
    const videoTarget = clone.rendered_path || clone.source_path;
    if (videoTarget) {
      const norm = videoTarget.replace(/\\/g, '/');
      const idx = norm.lastIndexOf('/data/');
      const rel = idx !== -1 ? norm.slice(idx + 6) : norm.replace(/^data\//, '').replace(/^\/+/, '');
      if (rel) {
        const hash = crypto.createHash('md5').update(rel).digest('hex');
        const cachedThumb = path.join(DATA_DIR, 'thumbnails', 'asset_thumbs', `thumb_${hash}.jpg`);
        if (fs.existsSync(cachedThumb)) {
          try {
            if (fs.statSync(cachedThumb).size > 0) {
              clone.thumb_rel = 'thumbnails/asset_thumbs/thumb_' + hash + '.jpg';
            }
          } catch (_) {}
        }
      }
    }
  }

  // Cek apakah file fisik video masih ada di storage (mis. belum dibersihkan oleh retensi)
  const videoTarget = clone.rendered_path || clone.source_path;
  let videoExists = false;
  if (videoTarget) {
    const norm = videoTarget.replace(/\\/g, '/');
    const idx = norm.lastIndexOf('/data/');
    const rel = idx !== -1 ? norm.slice(idx + 6) : norm.replace(/^data\//, '').replace(/^\/+/, '');
    const resolvedVideo = path.resolve(DATA_DIR, rel);
    try {
      videoExists = fs.existsSync(resolvedVideo);
    } catch (_) {}
  }
  clone.video_exists = videoExists;

  return clone;
}
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const userId = req.user?.id || req.apiKey?.user_id;
    const dir = assetDirForUser('videos', userId);
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const unique = Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    cb(null, unique + '_' + file.originalname.replace(/[^\w.\-]/g, '_'));
  }
});

const ALLOWED_VIDEO_MIME = [
  'video/mp4', 'video/x-matroska', 'video/avi', 'video/webm',
  'video/quicktime', 'video/x-msvideo', 'video/x-flv', 'video/3gpp',
  'video/m4v', 'video/x-m4v', 'video/mp2t', 'application/octet-stream'
];
const ALLOWED_VIDEO_EXT = /\.(mp4|mkv|avi|webm|mov|flv|3gp|m4v|ts|wmv)$/i;

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024, files: 50 },
  fileFilter: (req, file, cb) => {
    const extMatch = ALLOWED_VIDEO_EXT.test(file.originalname);
    const mimeMatch = ALLOWED_VIDEO_MIME.includes(file.mimetype) || (file.mimetype && file.mimetype.startsWith('video/'));
    if (!extMatch && !mimeMatch) {
      return cb(new Error('Tipe file tidak diizinkan. Hanya file video yang dapat diupload.'));
    }
    cb(null, true);
  }
});

function normalizeMediaOptions(options, userId, extraOptions = {}) {
  const normalized = { ...options };
  const mediaTypes = { intro: 'intros', outro: 'outros', watermark: 'watermarks', watermark_path: 'watermarks' };
  for (const [key, type] of Object.entries(mediaTypes)) {
    if (!normalized[key]) continue;
    const resolved = resolveOwnedAssetPath(type, normalized[key], userId, { mustExist: true, ...extraOptions });
    if (!resolved) return { error: `Path media ${key} tidak valid atau bukan milik pengguna` };
    normalized[key] = resolved;
  }
  return { options: normalized };
}

// Middleware: Cek Kepemilikan Task
function checkTaskOwnership(req, res, next) {
  const task = db.prepare('SELECT user_id FROM tasks WHERE id=?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task tidak ditemukan' });
  const userId = isSuperAdmin(req) ? null : (req.user?.id || req.apiKey?.user_id);
  if (userId && task.user_id !== userId) {
    return res.status(403).json({ error: 'Akses ditolak (Bukan pemilik task)' });
  }
  next();
}

router.use((req, res, next) => {
  if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
    const ownerIds = new Set();
    const requestUserId = req.user?.id || req.apiKey?.user_id;
    if (requestUserId != null) ownerIds.add(requestUserId);
    const taskId = req.path.match(/^\/(\d+)(?:\/|$)/)?.[1];
    if (taskId) {
      const task = db.prepare('SELECT user_id FROM tasks WHERE id=?').get(taskId);
      if (task?.user_id != null) ownerIds.add(task.user_id);
    }
    if (Array.isArray(req.body?.ids)) {
      const ownerStmt = db.prepare('SELECT user_id FROM tasks WHERE id=?');
      req.body.ids.forEach(id => {
        const task = ownerStmt.get(id);
        if (task?.user_id != null) ownerIds.add(task.user_id);
      });
    }
    const originalJson = res.json;
    res.json = function(body) {
      res.json = originalJson;
      const ret = res.json(body);
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const io = req.app.get('io');
        if (io) ownerIds.forEach(ownerId => io.to(`user:${ownerId}`).emit('tasks:updated'));
      }
      return ret;
    };
  }
  next();
});

// List semua task
router.get('/', (req, res) => {
  const { status, batch_id } = req.query;
  let query = 'SELECT t.*, c.title as channel_title FROM tasks t LEFT JOIN channels c ON t.channel_id = c.id WHERE 1=1';
  const params = [];
  if (status) { query += ' AND t.status = ?'; params.push(status); }
  if (batch_id) { query += ' AND t.batch_id = ?'; params.push(batch_id); }

  const userId = isSuperAdmin(req) ? null : (req.user?.id || req.apiKey?.user_id);
  if (userId) {
    query += ' AND t.user_id = ?';
    params.push(userId);
  }

  query += ' ORDER BY t.sort_order ASC, t.id ASC';
  const rows = db.prepare(query).all(...params);
  res.json(rows.map(r => sanitizeTaskPaths(r, req)));
});

// Stats untuk dashboard — HARUS sebelum /:id
router.get('/stats/summary', (req, res) => {
  const adminRole = isAdmin(req);
  const userId = isSuperAdmin(req) ? null : (req.user?.id || req.apiKey?.user_id);

  let channels, active, completed, failed, uploadsToday;
  // Hitung hari ini dalam WIB (Asia/Jakarta, UTC+7) dari jam 00:00:00 WIB
  const now = new Date();
  const wibOffset = 7 * 3600 * 1000;
  const nowWib = new Date(now.getTime() + wibOffset);
  const todayWibStr = nowWib.toISOString().slice(0, 10);
  const todayUtcStr = now.toISOString().slice(0, 10);
  const startOfTodayWibSec = Math.floor(new Date(`${todayWibStr}T00:00:00+07:00`).getTime() / 1000);

  if (userId) {
    channels = db.prepare('SELECT COUNT(*) as c FROM channels WHERE user_id = ?').get(userId).c;
    active = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status IN ('uploading','rendering','queued','rendered','scheduled')").get(userId).c;
    completed = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status='completed'").get(userId).c;
    failed = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status='failed'").get(userId).c;
    uploadsToday = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status='completed' AND updated_at >= ?").get(userId, startOfTodayWibSec).c;
  } else {
    channels = db.prepare('SELECT COUNT(*) as c FROM channels').get().c;
    active = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status IN ('uploading','rendering','queued','rendered','scheduled')").get().c;
    completed = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status='completed'").get().c;
    failed = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status='failed'").get().c;
    uploadsToday = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status='completed' AND updated_at >= ?").get(startOfTodayWibSec).c;
  }

  const successRate = (completed + failed) > 0 ? Math.round((completed / (completed + failed)) * 100) : 0;
  const quotaSummary = getRealtimeQuotaSummary();
  let videoUploadsUsed = quotaSummary.uploadsUsed;
  let videoUploadsLimit = quotaSummary.uploadsLimit;
  const quotaUsed = quotaSummary.queriesUsed;
  const quotaLimit = quotaSummary.queriesLimit;
  if (!userId) {
    uploadsToday = videoUploadsUsed;
  }
  let userDailyLimit = adminRole ? 100 : (req.user?.daily_limit || 100);

  // Penggunaan bulanan AI Generate & TikTok Import (dari plan_usage) untuk kartu
  // "Limit Penggunaan Paket" di dashboard. Admin dianggap unlimited (-1).
  let aiUsed = 0, aiLimit = -1, tiktokUsed = 0, tiktokLimit = -1, aiImagesUsed = 0, aiImagesLimit = -1, lyricsUsed = 0, lyricsLimit = -1;
  const usageUserId = req.user?.id || req.apiKey?.user_id;
  if (!adminRole && usageUserId) {
    try {
      const usage = getUsage(usageUserId);
      aiUsed = usage.ai_generates || 0;
      tiktokUsed = usage.tiktok_imports || 0;
      aiImagesUsed = usage.ai_images || 0;
      lyricsUsed = usage.lyrics_videos || 0;
      aiLimit = getLimitForUser(usageUserId, 'ai');
      tiktokLimit = getLimitForUser(usageUserId, 'tiktok');
      aiImagesLimit = getLimitForUser(usageUserId, 'ai_images');
      lyricsLimit = getLimitForUser(usageUserId, 'lyrics_videos');

      // [FIX] KPI "Upload" mengikuti counter plan_usage.uploads yang menjadi
      // dasar penegakan limit, bukan sekadar hitung task completed.
      uploadsToday = usage.uploads || 0;
      const planUploadLimit = getLimitForUser(usageUserId, 'uploads');
      if (planUploadLimit !== undefined && planUploadLimit !== null) {
        userDailyLimit = planUploadLimit;
      }
      // [FIX MED-02] Untuk user non-admin, videoUploadsUsed dan videoUploadsLimit
      // harus mencerminkan kuota upload akun user (bukan YouTube API global server 100)
      videoUploadsUsed = uploadsToday;
      videoUploadsLimit = userDailyLimit;
    } catch (e) { /* fallback ke default -1 */ }
  }

  // Sisa hari sampai kuota paket di-reset (siklus 30 hari per akun). Dipakai
  // sidebar untuk menampilkan waktu reset yang benar (bukan reset harian 14:00).
  let planResetDays = null;
  if (!adminRole && usageUserId) {
    try { planResetDays = getUserPeriod(usageUserId).daysUntilReset; } catch (e) {}
  }

  res.json({
    channels,
    active,
    completed,
    failed,
    successRate,
    quotaUsed,
    quotaLimit,
    videoUploadsUsed,
    videoUploadsLimit,
    uploadsToday,
    userDailyLimit,
    planResetDays,
    aiUsed,
    aiLimit,
    aiImagesUsed,
    aiImagesLimit,
    lyricsUsed,
    lyricsLimit,
    tiktokUsed,
    tiktokLimit
  });
});


// ===== Render Presets CRUD — HARUS sebelum /:id =====
router.get('/presets', (req, res) => {
  const userId = effectiveUserId(req);
  const rows = userId
    ? db.prepare('SELECT * FROM render_presets WHERE user_id=? OR user_id IS NULL ORDER BY name ASC').all(userId)
    : db.prepare('SELECT * FROM render_presets ORDER BY name ASC').all();
  res.json(rows);
});

router.post('/presets', (req, res) => {
  const { name, mode, render_options } = req.body;
  if (!name) return res.status(400).json({ error: 'Nama preset wajib diisi' });
  const userId = req.user?.id || req.apiKey?.user_id || null;
  const info = db.prepare('INSERT INTO render_presets (name, mode, render_options, user_id) VALUES (?, ?, ?, ?)')
    .run(name, mode || 'render', typeof render_options === 'object' ? JSON.stringify(render_options) : (render_options || '{}'), userId);
  res.json({ success: true, id: info.lastInsertRowid });
});

router.delete('/presets/:id', (req, res) => {
  const userId = effectiveUserId(req);
  const preset = db.prepare('SELECT user_id FROM render_presets WHERE id=?').get(req.params.id);
  if (!preset) return res.status(404).json({ error: 'Preset tidak ditemukan' });
  if (userId && preset.user_id !== userId) {
    return res.status(403).json({ error: 'Akses ditolak (bukan pemilik preset)' });
  }
  db.prepare('DELETE FROM render_presets WHERE id=?').run(req.params.id);
  res.json({ success: true });
});

// Detail task
router.get('/:id', checkTaskOwnership, (req, res) => {
  const row = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Task tidak ditemukan' });
  res.json(sanitizeTaskPaths(row, req));
});

const { checkUploadLimit } = require('../middleware/planCheck');

// Import video (single/batch)
router.post('/import', checkUploadLimit, (req, res, next) => {
  upload.array('videos', 50)(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Gagal mengunggah file video' });
    }
    next();
  });
}, (req, res) => {
  const { channel_id, mode, render_options, extra_options, batch_id, sort_order_start } = req.body;

  const own = checkChannelOwnership(channel_id, req);
  if (!own.ok) {
    if (req.files) req.files.forEach(f => fs.unlink(f.path, () => {}));
    return res.status(own.code).json({ error: own.error });
  }

   const batchId = batch_id || require('crypto').randomUUID();
  const startOrder = parseInt(sort_order_start || '0', 10);

  let mergedOpts = {};
  try { if (render_options) mergedOpts = { ...mergedOpts, ...JSON.parse(render_options) }; } catch (e) {}
  let metaFromExtra = {};
  try { if (extra_options) { const eo = JSON.parse(extra_options); mergedOpts = { ...mergedOpts, ...eo }; metaFromExtra = { metadata_title: eo.metadata_title || '', metadata_description: eo.metadata_description || '', metadata_tags: eo.metadata_tags || '' }; } } catch (e) {}
   const userId = req.user?.id || req.apiKey?.user_id || null;
   if (userId) {
     const batch = db.prepare('SELECT user_id FROM batches WHERE id=?').get(batchId);
     if (batch && batch.user_id !== userId) {
       if (req.files) req.files.forEach(file => fs.unlink(file.path, () => {}));
       return res.status(403).json({ error: 'Batch bukan milik pengguna' });
     }
     db.prepare('INSERT OR IGNORE INTO batches (id, user_id) VALUES (?, ?)').run(batchId, userId);
   }
  const normalizedMedia = normalizeMediaOptions(mergedOpts, userId, { isSuperAdmin: isSuperAdmin(req) });
  if (normalizedMedia.error) {
    if (req.files) req.files.forEach(f => fs.unlink(f.path, () => {}));
    return res.status(403).json({ error: normalizedMedia.error });
  }
  const invalid = (req.files || []).find(file => {
    const header = Buffer.alloc(16);
    const fd = fs.openSync(file.path, 'r');
    try { fs.readSync(fd, header, 0, header.length, 0); } finally { fs.closeSync(fd); }
    return !matchesMagic(header, path.extname(file.originalname).toLowerCase());
  });
  if (invalid) {
    req.files.forEach(file => fs.unlink(file.path, () => {}));
    return res.status(415).json({ error: 'Isi salah satu file tidak sesuai dengan format video.' });
  }
  mergedOpts = normalizedMedia.options;
  const processingRequested = Boolean(mergedOpts.transcode || mergedOpts.resize || mergedOpts.compress || mergedOpts.intro || mergedOpts.outro || mergedOpts.watermark_path || mergedOpts.watermark || (mergedOpts.hook_mode && mergedOpts.hook_mode !== 'none'));
  const hookMode = mergedOpts.hook_mode || 'none';
  const hookText = mergedOpts.hook_text || null;
  const hookLanguage = mergedOpts.language || mergedOpts.metadata_language || 'auto';
  const renderOpts = Object.keys(mergedOpts).length > 0 ? JSON.stringify(mergedOpts) : null;

  let metaLang = null;
  try { if (extra_options) { const eo = JSON.parse(extra_options); metaLang = eo.metadata_language || eo.language || null; } } catch (e) {}
  if (!metaLang) {
    metaLang = db.prepare("SELECT value FROM settings WHERE key='default_language'").get()?.value || 'id';
  } else {
    try {
      db.prepare("INSERT INTO settings (key, value) VALUES ('default_language', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .run(metaLang);
    } catch (err) {}
  }

  const insert = db.prepare(`INSERT INTO tasks
    (kind, source_path, status, channel_id, mode, render_options, batch_id, sort_order, privacy,
     metadata_title, metadata_description, metadata_tags, metadata_language, user_id, hook_mode, hook_text, hook_language, hook_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const privacy = db.prepare('SELECT value FROM settings WHERE key=?').get('default_privacy')?.value || 'public';

  const fileCount = req.files ? req.files.length : 0;
  if (fileCount === 0) {
    return res.status(400).json({ error: 'Tidak ada file video yang diunggah.' });
  }

  // [PLAN MED-02] Enforce limit kuota upload secara atomik saat task dibuat.
  // Mencegah eksploitasi upload file & ffmpeg tanpa batas pada paket gratis.
  const adminRole = isAdmin(req);
  if (userId && !adminRole) {
    const planLimit = getLimitForUser(userId, 'uploads');
    const reservation = reserveUploads(userId, fileCount, adminRole, planLimit);
    if (!reservation.ok) {
      if (req.files) req.files.forEach(f => fs.unlink(f.path, () => {}));
      return res.status(403).json({
        error: `Batas upload video untuk paket Anda (${reservation.limit} video) telah habis atau terlampaui. Kuota terpakai: ${reservation.used}/${reservation.limit}. Silakan upgrade paket Anda.`
      });
    }
  }

  const ids = [];
  try {
    const tx = db.transaction(() => {
      req.files.forEach((f, i) => {
        const taskMode = processingRequested ? 'render' : (mode || 'direct');
        const initialStatus = processingRequested ? 'rendering' : 'pending';
        const info = insert.run('upload', f.path, initialStatus, channel_id || null, taskMode, renderOpts, batchId, startOrder + i, privacy,
          metaFromExtra.metadata_title || null, metaFromExtra.metadata_description || null, metaFromExtra.metadata_tags || null, metaLang, userId, hookMode, hookText, hookLanguage, hookMode === 'none' ? 'none' : 'pending');
        ids.push(info.lastInsertRowid);
      });
    });
    tx();

    // Auto-generate preview thumbnail for all imported video assets
    if (req.files && Array.isArray(req.files)) {
      req.files.forEach((f, idx) => {
        if (ids[idx]) {
          createTaskPreview(ids[idx], f.path, userId).catch(() => {});
        }
      });
    }
  } catch (err) {
    if (userId && !adminRole) {
      releaseUploads(userId, fileCount);
    }
    if (req.files) req.files.forEach(f => fs.unlink(f.path, () => {}));
    return res.status(500).json({ error: 'Gagal menyimpan task: ' + err.message });
  }

  const autoUpload = req.body.auto_upload === 'true' || req.body.auto_upload === true || processingRequested;
  if (autoUpload) {
    ids.forEach(id => queue.processTask(id));
  }

  logSuccess('task', 'task.upload', `User "${req.user?.username || 'user'}" uploaded ${fileCount} video(s) (Batch: ${batchId.slice(0, 8)})`, {
    req,
    batchId,
    count: fileCount,
    taskIds: ids,
    autoUpload
  });

  res.json({ success: true, batchId, ids, autoUpload });
});

// Import dari folder path (tanpa upload, hanya catat path)
router.post('/import-folder', checkUploadLimit, (req, res) => {
  const { folder, channel_id, mode, render_options, batch_id } = req.body;
  if (!folder) return res.status(400).json({ error: 'Folder wajib diisi' });

  const own = checkChannelOwnership(channel_id, req);
  if (!own.ok) return res.status(own.code).json({ error: own.error });

  const userId = req.user?.id || req.apiKey?.user_id || null;
  const resolvedFolder = resolveOwnedAssetPath('videos', folder, userId, { mustExist: true, isSuperAdmin: isSuperAdmin(req) });
  if (!resolvedFolder) return res.status(403).json({ error: 'Folder harus berada di direktori video milik pengguna' });
  if (!fs.statSync(resolvedFolder).isDirectory()) return res.status(400).json({ error: 'Path folder bukan direktori' });

  const videoExt = ['.mp4', '.mkv', '.mov', '.avi', '.webm', '.flv'];
  const files = fs.readdirSync(resolvedFolder)
    .filter(f => videoExt.includes(path.extname(f).toLowerCase()))
    .map(f => path.join(resolvedFolder, f));

  if (files.length === 0) return res.status(400).json({ error: 'Tidak ada file video di folder tersebut' });

  const batchId = batch_id || require('crypto').randomUUID();
  const maxOrder = db.prepare('SELECT MAX(sort_order) as m FROM tasks').get();
  const startOrder = (maxOrder?.m || 0) + 1;
  const insert = db.prepare('INSERT INTO tasks (kind, source_path, status, channel_id, mode, render_options, batch_id, sort_order, privacy, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const privacy = db.prepare('SELECT value FROM settings WHERE key=?').get('default_privacy')?.value || 'public';

  const ids = [];
  const tx = db.transaction(() => {
    files.forEach((filePath, i) => {
      const info = insert.run('upload', filePath, 'pending', channel_id || null, mode || 'direct', render_options ? JSON.stringify(render_options) : null, batchId, startOrder + i, privacy, userId);
      ids.push(info.lastInsertRowid);
    });
  });
  tx();

  logSuccess('task', 'task.import_folder', `User "${req.user?.username || 'user'}" imported ${files.length} video(s) from folder "${path.basename(folder)}"`, {
    req,
    batchId,
    count: files.length,
    taskIds: ids
  });

  res.json({ success: true, batchId, count: files.length, ids });
});

// Update task (metadata, schedule, privacy, channel, sort_order, render_options)
router.put('/:id', checkTaskOwnership, async (req, res) => {
  if (req.body.channel_id !== undefined && req.body.channel_id !== null && req.body.channel_id !== '') {
    const own = checkChannelOwnership(req.body.channel_id, req);
    if (!own.ok) return res.status(own.code).json({ error: own.error });
  }

  const userId = req.user?.id || req.apiKey?.user_id || null;
  if (req.body.thumbnail_path === null || req.body.thumbnail_path === '') {
    req.body.thumbnail_path = null;
  } else if (req.body.thumbnail_path) {
    const thumbnailPath = resolveOwnedAssetPath('thumbnails', req.body.thumbnail_path, userId, { mustExist: true, isSuperAdmin: isSuperAdmin(req) });
    if (!thumbnailPath) return res.status(403).json({ error: 'Path thumbnail tidak valid atau bukan milik pengguna' });
    req.body.thumbnail_path = thumbnailPath;
  }

  // Support top-level comment parameters by auto-merging into render_options
  if (req.body.custom_comment_text !== undefined || req.body.auto_comment_enabled !== undefined || req.body.comment_preset_index !== undefined) {
    let currentRo = {};
    if (req.body.render_options !== undefined) {
      try {
        currentRo = typeof req.body.render_options === 'string' ? JSON.parse(req.body.render_options) : (req.body.render_options || {});
      } catch (_) {
        currentRo = {};
      }
    } else {
      const existing = db.prepare('SELECT render_options FROM tasks WHERE id=?').get(req.params.id);
      try {
        currentRo = JSON.parse(existing?.render_options || '{}');
      } catch (_) {
        currentRo = {};
      }
    }
    if (req.body.custom_comment_text !== undefined) {
      currentRo.custom_comment_text = String(req.body.custom_comment_text).trim();
    }
    if (req.body.auto_comment_enabled !== undefined) {
      currentRo.auto_comment_enabled = (req.body.auto_comment_enabled === true || req.body.auto_comment_enabled === 'true' || req.body.auto_comment_enabled === 1 || req.body.auto_comment_enabled === '1');
    }
    if (req.body.comment_preset_index !== undefined) {
      currentRo.comment_preset_index = String(req.body.comment_preset_index);
    }
    req.body.render_options = currentRo;
  }

  if (req.body.render_options !== undefined) {
    let options;
    try {
      options = typeof req.body.render_options === 'string' ? JSON.parse(req.body.render_options) : req.body.render_options;
    } catch {
      return res.status(400).json({ error: 'render_options tidak valid' });
    }
    if (!options || typeof options !== 'object' || Array.isArray(options)) return res.status(400).json({ error: 'render_options tidak valid' });
    const normalizedMedia = normalizeMediaOptions(options, userId, { isSuperAdmin: isSuperAdmin(req) });
    if (normalizedMedia.error) return res.status(403).json({ error: normalizedMedia.error });
    req.body.render_options = JSON.stringify(normalizedMedia.options);
  }

  const allowed = ['metadata_title','metadata_description','metadata_tags','category_id','privacy','thumbnail_path','metadata_mode','channel_id','sort_order','scheduled_at','status','render_options','metadata_language'];
  const sets = [];
  const vals = [];
  for (const k of allowed) {
    if (req.body[k] !== undefined) { sets.push(`${k}=?`); vals.push(req.body[k]); }
  }
  if (sets.length === 0) return res.json({ success: true, unchanged: true });

  if (req.body.status && ['scheduled', 'pending', 'queued'].includes(req.body.status)) {
    sets.push("error=NULL");
    sets.push("retries=0");
  }

  sets.push("updated_at=strftime('%s','now')");
  vals.push(req.params.id);
  db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id=?`).run(...vals);

  // Sync to YouTube if video was already published
  let syncedToYouTube = false;
  const updatedTask = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
  if (updatedTask && updatedTask.status === 'completed' && updatedTask.youtube_video_id && updatedTask.channel_id) {
    try {
      const youtubeAuth = require('../services/youtube-auth');
      const { google } = require('googleapis');
      const client = await youtubeAuth.getClientForChannel(updatedTask.channel_id);
      const yt = google.youtube({ version: 'v3', auth: client });
      const tags = updatedTask.metadata_tags ? updatedTask.metadata_tags.split(',').map(t => t.trim()).filter(Boolean) : [];
      await yt.videos.update({
        part: 'snippet,status',
        requestBody: {
          id: updatedTask.youtube_video_id,
          snippet: {
            title: updatedTask.metadata_title || path.basename(updatedTask.source_path),
            description: updatedTask.metadata_description || '',
            tags,
            categoryId: updatedTask.category_id || '22'
          },
          status: {
            privacyStatus: updatedTask.privacy || 'unlisted',
            selfDeclaredMadeForKids: false
          }
        }
      });
      db.prepare('INSERT INTO activity_log (task_id, event, message, level) VALUES (?, ?, ?, ?)').run(
        updatedTask.id, 'youtube.updated', `Metadata for video "${updatedTask.metadata_title}" successfully synced to YouTube`, 'success'
      );
      syncedToYouTube = true;
    } catch (ytErr) {
      console.error('[tasks] Failed to sync metadata to YouTube:', ytErr.message);
      db.prepare('INSERT INTO activity_log (task_id, event, message, level) VALUES (?, ?, ?, ?)').run(
        updatedTask.id, 'youtube.update_failed', `Failed to sync metadata to YouTube: ${ytErr.message}`, 'warn'
      );
    }
  }

  res.json({ success: true, syncedToYouTube });
});

// Reorder batch (INF-04)
router.post('/reorder', (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ code: 'BAD_REQUEST', error: 'Body must be a JSON object' });
    }
    const { orders } = req.body;
    if (!Array.isArray(orders)) {
      return res.status(400).json({ code: 'BAD_REQUEST', error: 'orders must be an array of task IDs' });
    }
    if (orders.length === 0) {
      return res.status(400).json({ code: 'BAD_REQUEST', error: 'orders cannot be empty' });
    }
    const allValid = orders.every(id => typeof id === 'number' && Number.isSafeInteger(id) && id > 0 && id <= 2147483647);
    if (!allValid) {
      return res.status(400).json({ code: 'BAD_REQUEST', error: 'Each element in orders must be a valid integer ID' });
    }

    const userId = effectiveUserId(req);
    const tx = db.transaction(() => {
      const ownStmt = db.prepare('SELECT user_id FROM tasks WHERE id=?');
      const stmt = db.prepare('UPDATE tasks SET sort_order=? WHERE id=?');
      orders.forEach((taskId, idx) => {
        if (userId) {
          const t = ownStmt.get(taskId);
          if (!t || t.user_id !== userId) return; // skip tasks not owned by user
        }
        stmt.run(idx, taskId);
      });
    });
    tx();
    res.json({ success: true });
  } catch (err) {
    return res.status(400).json({ code: 'BAD_REQUEST', error: 'Invalid reorder request: ' + err.message });
  }
});

// Bulk delete tasks
router.post('/bulk-delete', (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ code: 'BAD_REQUEST', error: 'No tasks selected' });

  const superAdmin = isSuperAdmin(req);
  const userId = req.user?.id || req.apiKey?.user_id;

  let safeIds = ids;
  if (!superAdmin && userId) {
    const checkStmt = db.prepare('SELECT id, user_id FROM tasks WHERE id=?');
    safeIds = ids.filter(id => {
      const t = checkStmt.get(id);
      return t && t.user_id === userId;
    });
    if (safeIds.length === 0) {
      return res.status(403).json({ code: 'FORBIDDEN', error: 'No tasks can be deleted (permission denied)' });
    }
  }

  // [FIX M-3] Hapus juga source_path dan rendered_path dari disk, bukan hanya thumbnail.
  // Semua path divalidasi berada di dalam DATA_DIR sebelum dihapus.
  const { DATA_DIR } = require('../services/asset-paths');
  const taskFileRows = safeIds.length > 0
    ? db.prepare(`SELECT thumbnail_path, source_path, rendered_path FROM tasks WHERE id IN (${safeIds.map(() => '?').join(',')})`).all(...safeIds)
    : [];
  taskFileRows.forEach(t => {
    const toDelete = [t.thumbnail_path, t.source_path, t.rendered_path].filter(Boolean);
    toDelete.forEach(filePath => {
      try {
        const resolved = path.resolve(filePath);
        // Keamanan: hanya hapus file yang berada di dalam DATA_DIR
        if (!resolved.startsWith(DATA_DIR + path.sep) && resolved !== DATA_DIR) return;
        if (fs.existsSync(resolved)) fs.unlink(resolved, () => {});
      } catch (_) {}
    });
  });

  // [FIX] Refund kuota upload untuk task yang belum selesai/terbit ke YouTube
  const { releaseUploads } = require('../middleware/planCheck');
  const userRefundMap = new Map();
  const taskStatusRows = safeIds.length > 0
    ? db.prepare(`SELECT id, user_id, status FROM tasks WHERE id IN (${safeIds.map(() => '?').join(',')})`).all(...safeIds)
    : [];
  taskStatusRows.forEach(t => {
    if (t.user_id && t.status !== 'completed') {
      userRefundMap.set(t.user_id, (userRefundMap.get(t.user_id) || 0) + 1);
    }
  });
  userRefundMap.forEach((count, uId) => {
    try { releaseUploads(uId, count); } catch (_) {}
  });

  const tx = db.transaction(() => {
    const delTask = db.prepare('DELETE FROM tasks WHERE id=?');
    const delLog = db.prepare('DELETE FROM activity_log WHERE task_id=?');
    for (const id of safeIds) {
      delTask.run(id);
      delLog.run(id);
    }
  });
  tx();
  res.json({ success: true, deleted: safeIds.length });
});

// Proses task (start upload/render)
router.post('/:id/start', checkTaskOwnership, (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task tidak ditemukan' });
  if (!task.channel_id || !db.prepare('SELECT id FROM channels WHERE id=?').get(Number(task.channel_id))) {
    return res.status(400).json({ error: 'Pilih channel YouTube terlebih dahulu sebelum upload' });
  }
  if (task.status === 'rendered') {
    // uploadQueue validates the rendered state before starting the upload.
    queue.pushUpload(req.params.id);
  } else {
    db.prepare('UPDATE tasks SET status=? WHERE id=?').run('queued', req.params.id);
    queue.processTask(req.params.id);
  }
  res.json({ success: true });
});

// Retry task yang gagal
router.post('/:id/retry', checkTaskOwnership, (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task tidak ditemukan' });
  if (!task.channel_id || !db.prepare('SELECT id FROM channels WHERE id=?').get(Number(task.channel_id))) {
    return res.status(400).json({ error: 'Pilih channel YouTube terlebih dahulu sebelum retry' });
  }
  const now = Math.floor(Date.now() / 1000);
  db.prepare("DELETE FROM upload_attempts WHERE task_id=? AND state != 'completed'").run(req.params.id);
  
  let isYtSched = false;
  try {
    const ro = task.render_options ? JSON.parse(task.render_options) : {};
    isYtSched = Boolean(ro && ro.youtube_scheduled);
  } catch (_) {}
  if (task.scheduled_at && task.scheduled_at > now && !isYtSched) {
    db.prepare('UPDATE tasks SET status=?, error=NULL, retries=0 WHERE id=?').run('scheduled', req.params.id);
  } else {
    db.prepare('UPDATE tasks SET status=?, error=NULL, retries=0 WHERE id=?').run('queued', req.params.id);
    queue.processTask(req.params.id);
  }
  res.json({ success: true });
});

// Hapus task
router.delete('/:id', checkTaskOwnership, (req, res) => {
  const task = db.prepare('SELECT user_id, status, thumbnail_path, source_path, rendered_path FROM tasks WHERE id=?').get(req.params.id);
  if (task) {
    // [FIX] Refund kuota upload jika task belum pernah selesai/terbit ke YouTube
    if (task.user_id && task.status !== 'completed') {
      try {
        const { releaseUploads } = require('../middleware/planCheck');
        releaseUploads(task.user_id, 1);
      } catch (_) {}
    }
    if (task.thumbnail_path && fs.existsSync(task.thumbnail_path)) {
      fs.unlink(task.thumbnail_path, () => {});
    }
    const { DATA_DIR } = require('../services/asset-paths');
    [task.source_path, task.rendered_path].filter(Boolean).forEach(filePath => {
      try {
        const resolved = path.resolve(filePath);
        if (resolved.startsWith(DATA_DIR + path.sep) && fs.existsSync(resolved)) {
          fs.unlink(resolved, () => {});
        }
      } catch (_) {}
    });
  }
  db.prepare('DELETE FROM tasks WHERE id=?').run(req.params.id);
  db.prepare('DELETE FROM activity_log WHERE task_id=?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
