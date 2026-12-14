// Routes: Assets (file browser, intro/outro/watermark library CRUD)
const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db/database');
const { RETENTION_DAYS, getRetentionDays, preserveTaskPreviews } = require('../services/asset-retention');
const { isSuperAdmin } = require('../middleware/roles');

const crypto = require('crypto');
const { execFile } = require('child_process');
const { DATA_DIR, assetDirForUser } = require('../services/asset-paths');
const { assetUpload, validateUploadedAsset } = require('../services/upload-validation');
const { checkChannelOwnership } = require('../middleware/ownership');
const queue = require('../services/queue');
const { getLimitForUser } = require('../middleware/planCheck');

function getFFmpegPath() {
  const custom = db.prepare('SELECT value FROM settings WHERE key=?').get('ffmpeg_path')?.value;
  return custom || 'ffmpeg';
}

const VIDEO_EXT = ['.mp4', '.mkv', '.mov', '.avi', '.webm', '.flv'];
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];
const AUDIO_EXT = ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac'];
const RETENTION_NOTICE = `Retensi: source, rendered, shorts, dan audio yang tersimpan lebih dari ${RETENTION_DAYS} hari dihapus otomatis; preview task tetap disimpan. | Retention: source, rendered, shorts, and audio older than ${RETENTION_DAYS} days are auto-deleted; task previews are preserved.`;

function isInsideDataDir(resolved) {
  return resolved === DATA_DIR || resolved.startsWith(DATA_DIR + path.sep);
}

function currentUserId(req) {
  return req.user?.id || req.apiKey?.user_id || null;
}

function hasCanonicalUserRoot(resolved, userId) {
  if (!fs.existsSync(resolved)) return false;
  const canonicalDataDir = fs.realpathSync(DATA_DIR);
  const canonical = fs.realpathSync(resolved);
  const types = new Set(['videos', 'rendered', 'shorts', 'audio', 'intros', 'outros', 'thumbnails', 'watermarks', 'backgrounds']);
  const parts = path.relative(canonicalDataDir, canonical).split(path.sep);
  return types.has(parts[0]) && parts[1] === 'user_' + userId && parts.length >= 3;
}

function isOwnedLegacyTaskFile(resolved, userId) {
  const row = db.prepare(`
    SELECT id FROM tasks
    WHERE user_id = ? AND (source_path = ? OR rendered_path = ?)
    LIMIT 1
  `).get(userId, resolved, resolved);
  return Boolean(row);
}

function canAccessAssetPath(req, resolved) {
  if (isSuperAdmin(req)) return true;

  const userId = currentUserId(req);
  if (!userId) return false;

  if (fs.existsSync(resolved)) {
    const canonicalDataDir = fs.realpathSync(DATA_DIR);
    const canonical = fs.realpathSync(resolved);
    if (canonical !== canonicalDataDir && !canonical.startsWith(canonicalDataDir + path.sep)) return false;
  }

  return hasCanonicalUserRoot(resolved, userId) || isOwnedLegacyTaskFile(resolved, userId);
}

// In-memory cache for library listings
const libraryCache = new Map();
const CACHE_TTL_MS = 25000;

function invalidateLibraryCache() {
  libraryCache.clear();
}

router.use((req, res, next) => {
  if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
    const originalJson = res.json;
    res.json = function(body) {
      res.json = originalJson;
      const ret = res.json(body);
      if (res.statusCode >= 200 && res.statusCode < 300) {
        invalidateLibraryCache();
        const io = req.app.get('io');
        if (io) io.to(`user:${currentUserId(req)}`).emit('assets:updated');
      }
      return ret;
    };
  }
  next();
});

router.get('/retention-notice', (req, res) => {
  const days = typeof getRetentionDays === 'function' ? getRetentionDays() : RETENTION_DAYS;
  const notice = days > 0
    ? `Retensi: source, rendered, shorts, dan audio yang tersimpan lebih dari ${days} hari dihapus otomatis; preview task tetap disimpan.`
    : 'Retensi: Penghapusan otomatis dinonaktifkan (semua aset library disimpan permanen).';
  res.json({ days, notice });
});

// ===== Helper: user specific asset subdirectory =====
function getUserSubdir(req, type) {
  const userId = req.user?.id || req.apiKey?.user_id;
  let targetUserId = userId;
  if (isSuperAdmin(req)) {
    if (req.query.userId)
      targetUserId = parseInt(req.query.userId, 10);
    else
      targetUserId = null;
  }
  return assetDirForUser(type, targetUserId);
}

// ===== Helper: validasi filename aman dari directory traversal =====
function safeFilename(name) {
  if (!name || name.includes('..') || name.includes('/') || name.includes('\\')) return null;
  return name;
}

// Helper to find file in library for delete/rename operations
function findFileInLibrary(baseDir, filename) {
  const safe = safeFilename(filename);
  if (!safe) return null;
  const rootPath = path.join(baseDir, safe);
  if (fs.existsSync(rootPath)) return rootPath;
  if (fs.existsSync(baseDir)) {
    const entries = fs.readdirSync(baseDir, { withFileTypes: true });
    for (const e of entries) {
      if (e.isDirectory() && e.name.startsWith('user_')) {
        const subPath = path.join(baseDir, e.name, safe);
        if (fs.existsSync(subPath)) return subPath;
      }
    }
  }
  // Fallback: Jika mencari file tiktok_ di folder videos, cari juga di folder shorts
  if (baseDir.includes('videos') && safe.startsWith('tiktok_')) {
    const shortsDir = baseDir.replace(/videos/g, 'shorts');
    const rootShorts = path.join(shortsDir, safe);
    if (fs.existsSync(rootShorts)) return rootShorts;
    if (fs.existsSync(shortsDir)) {
      const entries = fs.readdirSync(shortsDir, { withFileTypes: true });
      for (const e of entries) {
        if (e.isDirectory() && e.name.startsWith('user_')) {
          const sub = path.join(shortsDir, e.name, safe);
          if (fs.existsSync(sub)) return sub;
        }
      }
    }
  }
  return null;
}

// ===== Helper: hapus file dari folder library =====
async function deleteLibraryFile(dirPath, filename) {
  const filePath = findFileInLibrary(dirPath, filename);
  if (!filePath) return { error: 'File tidak ditemukan', code: 404 };

  // Proteksi Task Aktif & Terjadwal: Tolak penghapusan jika file terikat pada task yang belum selesai
  try {
    const baseName = path.basename(filePath);
    const activeTask = db.prepare(`
      SELECT id, status, metadata_title FROM tasks
      WHERE (
        source_path = ? OR rendered_path = ?
        OR source_path LIKE ? OR rendered_path LIKE ?
      )
        AND status IN ('scheduled', 'queued', 'pending', 'rendering', 'uploading', 'rendered')
      LIMIT 1
    `).get(filePath, filePath, `%${baseName}`, `%${baseName}`);

    if (activeTask) {
      const taskTitle = activeTask.metadata_title || `#${activeTask.id}`;
      return {
        error: `File tidak dapat dihapus karena masih digunakan oleh task aktif/terjadwal "${taskTitle}" (Status: ${activeTask.status}). Batalkan atau selesaikan task tersebut terlebih dahulu.`,
        code: 400
      };
    }
  } catch (_) {}
  try {
    await preserveTaskPreviews(filePath);
    // Bersihkan cached thumbnail di asset_thumbs jika ada
    try {
      const rel = path.relative(DATA_DIR, filePath).split(path.sep).join('/');
      const hash = crypto.createHash('md5').update(rel).digest('hex');
      const thumbCacheDir = path.join(DATA_DIR, 'thumbnails', 'asset_thumbs');
      const possibleThumbs = [
        path.join(thumbCacheDir, `thumb_${hash}.webp`),
        path.join(thumbCacheDir, `thumb_${hash}.jpg`)
      ];
      for (const pt of possibleThumbs) {
        if (fs.existsSync(pt)) fs.unlinkSync(pt);
      }
    } catch (_) {}

    fs.unlinkSync(filePath);
    return { success: true };
  } catch (e) {
    return { error: 'Gagal hapus: ' + e.message, code: 500 };
  }
}

let _cachedUserMap = null;
let _cachedUserMapTime = 0;
function getUserMap() {
  if (_cachedUserMap && (Date.now() - _cachedUserMapTime < 60000)) {
    return _cachedUserMap;
  }
  try {
    const rows = db.prepare('SELECT id, username, role FROM users').all();
    const map = {};
    for (const r of rows) map[r.id] = { id: r.id, username: r.username, role: r.role };
    _cachedUserMap = map;
    _cachedUserMapTime = Date.now();
    return map;
  } catch (_) {
    return {};
  }
}

let _taskThumbMap = null;
let _taskThumbMapTime = 0;
function getTaskThumbMap() {
  if (_taskThumbMap && (Date.now() - _taskThumbMapTime < 30000)) {
    return _taskThumbMap;
  }
  const map = new Map();
  try {
    const rows = db.prepare('SELECT source_path, rendered_path, thumbnail_path FROM tasks WHERE thumbnail_path IS NOT NULL').all();
    for (const r of rows) {
      if (r.thumbnail_path && fs.existsSync(r.thumbnail_path)) {
        const rel = path.relative(DATA_DIR, r.thumbnail_path).split(path.sep).join('/');
        if (r.source_path) map.set(r.source_path, rel);
        if (r.rendered_path) map.set(r.rendered_path, rel);
      }
    }
    _taskThumbMap = map;
    _taskThumbMapTime = Date.now();
  } catch (_) {}
  return map;
}

function getActiveTaskPathMap() {
  try {
    const rows = db.prepare(`
      SELECT id, status, metadata_title, source_path, rendered_path
      FROM tasks
      WHERE status IN ('scheduled', 'queued', 'pending', 'rendering', 'uploading', 'rendered')
    `).all();
    const map = new Map();
    for (const r of rows) {
      if (r.source_path) {
        map.set(r.source_path, r);
        map.set(path.basename(r.source_path), r);
      }
      if (r.rendered_path) {
        map.set(r.rendered_path, r);
        map.set(path.basename(r.rendered_path), r);
      }
    }
    return map;
  } catch (_) {
    return new Map();
  }
}

// ===== Helper: daftar file library dengan path relatif =====
// Mengembalikan {name, size, rel, owner, path, retention} di mana `rel` adalah path relatif terhadap
// DATA_DIR (mis. 'videos/user_4/foo.mp4'). Frontend memakai `rel` untuk
// membangun URL preview/download agar file di subfolder per-user tetap terbaca.
function listLibrary(baseDir, extList, assetType = null) {
  if (!fs.existsSync(baseDir)) return [];
  const cacheKey = `${baseDir}:${extList.join(',')}:${assetType || ''}`;
  const hit = libraryCache.get(cacheKey);
  if (hit && (Date.now() - hit.time < CACHE_TTL_MS)) {
    return hit.data;
  }

  const results = [];
  const userMap = getUserMap();
  const activeTaskMap = getActiveTaskPathMap();
  const MANAGED_RETENTION_TYPES = new Set(['videos', 'rendered', 'shorts', 'audio', 'backgrounds']);
  const retDays = typeof getRetentionDays === 'function' ? getRetentionDays() : RETENTION_DAYS;

  function scan(dir, isRoot) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      if (e.isDirectory() && isRoot && e.name.startsWith('user_')) {
        scan(path.join(dir, e.name), false);
      } else if (e.isFile() && extList.includes(path.extname(e.name).toLowerCase())) {
        const full = path.join(dir, e.name);
        let stat;
        try { stat = fs.statSync(full); } catch (_) { return; }
        if (!stat || stat.size === 0) return; // Lewati file 0-byte (gagal/rusak)
        const rel = path.relative(DATA_DIR, full).split(path.sep).join('/');
        const parts = rel.split('/');
        let owner = null;
        if (parts.length > 2 && parts[1].startsWith('user_')) {
          const uid = parseInt(parts[1].slice(5), 10);
          const u = userMap[uid];
          owner = { id: uid, username: u ? u.username : `User #${uid}`, role: u ? u.role : 'user', isGlobal: false };
        } else {
          owner = { id: null, username: 'Global / Sistem', isGlobal: true };
        }

        const isVideo = VIDEO_EXT.includes(path.extname(e.name).toLowerCase());
        let thumbRel = null;
        if (isVideo) {
          const thumbMap = getTaskThumbMap();
          thumbRel = thumbMap.get(full) || null;
          if (!thumbRel) {
            const thumbCacheDir = path.join(DATA_DIR, 'thumbnails', 'asset_thumbs');
            const hash = crypto.createHash('md5').update(rel).digest('hex');
            const cachedThumb = path.join(thumbCacheDir, `thumb_${hash}.jpg`);
            if (fs.existsSync(cachedThumb)) {
              try {
                if (fs.statSync(cachedThumb).size > 0) {
                  thumbRel = path.relative(DATA_DIR, cachedThumb).split(path.sep).join('/');
                }
              } catch (_) {}
            }
          }
        }

        let effectiveType = assetType;
        if (!effectiveType) {
          const norm = full.replace(/\\/g, '/');
          if (norm.includes('/videos/')) effectiveType = 'videos';
          else if (norm.includes('/rendered/')) effectiveType = 'rendered';
          else if (norm.includes('/shorts/')) effectiveType = 'shorts';
          else if (norm.includes('/audio/')) effectiveType = 'audio';
          else if (norm.includes('/backgrounds/')) effectiveType = 'backgrounds';
          else if (norm.includes('/intros/')) effectiveType = 'intros';
          else if (norm.includes('/outros/')) effectiveType = 'outros';
          else if (norm.includes('/watermarks/')) effectiveType = 'watermarks';
        }

        let retention = null;
        if (MANAGED_RETENTION_TYPES.has(effectiveType)) {
          const activeTask = activeTaskMap.get(full) || activeTaskMap.get(e.name);
          if (activeTask) {
            retention = {
              managed: true,
              isProtected: true,
              activeTaskId: activeTask.id,
              activeTaskStatus: activeTask.status,
              activeTaskTitle: activeTask.metadata_title || `#${activeTask.id}`,
              daysTotal: retDays
            };
          } else if (retDays > 0) {
            const mtime = stat.mtimeMs || (stat.mtime ? stat.mtime.getTime() : Date.now());
            const ageMs = Date.now() - mtime;
            const totalMs = retDays * 24 * 60 * 60 * 1000;
            const remainingMs = Math.max(0, totalMs - ageMs);
            const remainingHours = Math.floor(remainingMs / (60 * 60 * 1000));
            const remainingDays = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
            retention = {
              managed: true,
              isProtected: false,
              daysTotal: retDays,
              remainingHours,
              remainingDays
            };
          } else {
            retention = {
              managed: true,
              isProtected: false,
              daysTotal: 0
            };
          }
        }

        results.push({
          name: e.name,
          size: stat.size,
          mtime: stat.mtimeMs || 0,
          rel,
          owner,
          path: full,
          thumbRel,
          retention,
          ...(assetType ? { assetType } : {})
        });
      }
    }
  }
  scan(baseDir, true);
  results.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  libraryCache.set(cacheKey, { time: Date.now(), data: results });
  return results;
}

// ===== Quick Asset Counts per Category =====
router.get('/counts', (req, res) => {
  const counts = {
    intros: 0,
    outros: 0,
    watermarks: 0,
    backgrounds: 0,
    audio: 0,
    shorts: 0,
    videos: 0,
    rendered: 0,
    all: 0
  };

  try {
    const introsDir = getUserSubdir(req, 'intros');
    if (fs.existsSync(introsDir)) counts.intros = listLibrary(introsDir, VIDEO_EXT).length;

    const outrosDir = getUserSubdir(req, 'outros');
    if (fs.existsSync(outrosDir)) counts.outros = listLibrary(outrosDir, VIDEO_EXT).length;

    const wmDir = getUserSubdir(req, 'watermarks');
    if (fs.existsSync(wmDir)) counts.watermarks = listLibrary(wmDir, IMAGE_EXT).length;

    const bgDir = getUserSubdir(req, 'backgrounds');
    if (fs.existsSync(bgDir)) counts.backgrounds = listLibrary(bgDir, IMAGE_EXT).length;

    const audioDir = getUserSubdir(req, 'audio');
    if (fs.existsSync(audioDir)) counts.audio = listLibrary(audioDir, AUDIO_EXT).length;

    const shortsDir = getUserSubdir(req, 'shorts');
    let rawTikTokCount = 0;
    if (fs.existsSync(shortsDir)) {
      const allShorts = listLibrary(shortsDir, VIDEO_EXT);
      counts.shorts = allShorts.filter(f => !f.name.startsWith('tiktok_')).length;
      rawTikTokCount = allShorts.filter(f => f.name.startsWith('tiktok_')).length;
    }

    const videosDir = getUserSubdir(req, 'videos');
    if (fs.existsSync(videosDir)) {
      counts.videos = listLibrary(videosDir, VIDEO_EXT).length + rawTikTokCount;
    } else {
      counts.videos = rawTikTokCount;
    }

    const renderedDir = getUserSubdir(req, 'rendered');
    if (fs.existsSync(renderedDir)) counts.rendered = listLibrary(renderedDir, VIDEO_EXT).length;

    counts.all = counts.intros + counts.outros + counts.watermarks + counts.backgrounds + counts.audio + counts.shorts + counts.videos + counts.rendered;
  } catch (err) {
    console.warn('[assets:counts error]', err.message);
  }

  res.json(counts);
});

// ===== Video/Asset Thumbnail Generator & Server =====
router.get('/thumbnail', (req, res) => {
  const rel = req.query.rel;
  if (!rel || typeof rel !== 'string') return res.status(400).send('Path rel diperlukan');

  const resolved = path.resolve(DATA_DIR, rel);
  if (!isInsideDataDir(resolved)) return res.status(403).send('Akses dilarang');
  if (!canAccessAssetPath(req, resolved)) return res.status(403).send('Akses dilarang');

  // Fallback SVG valid (HTTP 200) jika file video hilang atau gagal diekstrak
  const sendFallbackSvg = () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120"><rect width="120" height="120" rx="10" fill="#181e29"/><polygon points="48,36 84,60 48,84" fill="#475569"/></svg>`;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(svg);
  };

  if (!fs.existsSync(resolved)) {
    return sendFallbackSvg();
  }

  const ext = path.extname(resolved).toLowerCase();
  if (IMAGE_EXT.includes(ext)) {
    return res.sendFile(resolved, { headers: { 'Cache-Control': 'public, max-age=86400' } });
  }

  // 1. Cek task preview di database
  try {
    const task = db.prepare('SELECT thumbnail_path FROM tasks WHERE (source_path=? OR rendered_path=?) AND thumbnail_path IS NOT NULL LIMIT 1').get(resolved, resolved);
    if (task && task.thumbnail_path && fs.existsSync(task.thumbnail_path)) {
      return res.sendFile(task.thumbnail_path, { headers: { 'Cache-Control': 'public, max-age=86400' } });
    }
  } catch (_) {}

  // 2. Cek disk cache di thumbnails/asset_thumbs
  const thumbCacheDir = path.join(DATA_DIR, 'thumbnails', 'asset_thumbs');
  if (!fs.existsSync(thumbCacheDir)) {
    try { fs.mkdirSync(thumbCacheDir, { recursive: true }); } catch (_) {}
  }

  const hash = crypto.createHash('md5').update(rel).digest('hex');
  const cacheFileWebp = path.join(thumbCacheDir, `thumb_${hash}.webp`);
  const cacheFileJpg = path.join(thumbCacheDir, `thumb_${hash}.jpg`);

  if (fs.existsSync(cacheFileWebp)) {
    try {
      if (fs.statSync(cacheFileWebp).size > 0) {
        return res.sendFile(cacheFileWebp, { headers: { 'Cache-Control': 'public, max-age=86400' } });
      }
    } catch (_) {}
  }
  const cacheFile = cacheFileJpg;

  if (fs.existsSync(cacheFile)) {
    try {
      if (fs.statSync(cacheFile).size > 0) {
        return res.sendFile(cacheFile, { headers: { 'Cache-Control': 'public, max-age=86400' } });
      }
    } catch (_) {}
  }

  // 3. Generate thumbnail via FFmpeg
  const ffmpeg = getFFmpegPath();
  const args = ['-y', '-ss', '00:00:01', '-i', resolved, '-frames:v', '1', '-vf', "scale='min(360,iw)':-2", '-c:v', 'libwebp', '-quality', '75', cacheFileWebp];

  execFile(ffmpeg, args, { timeout: 15000 }, (err) => {
    if (err) {
      const argsFallback = ['-y', '-ss', '00:00:00.1', '-i', resolved, '-frames:v', '1', '-vf', "scale='min(360,iw)':-2", '-c:v', 'libwebp', '-quality', '75', cacheFileWebp];
      execFile(ffmpeg, argsFallback, { timeout: 15000 }, (fbErr) => {
        if (fbErr || !fs.existsSync(cacheFileWebp)) {
          const argsJpg = ['-y', '-ss', '00:00:00.1', '-i', resolved, '-frames:v', '1', '-vf', 'scale=240:-1', '-q:v', '6', cacheFileJpg];
          return execFile(ffmpeg, argsJpg, { timeout: 15000 }, (jpgErr) => {
            if (jpgErr || !fs.existsSync(cacheFileJpg)) return sendFallbackSvg();
            res.sendFile(cacheFileJpg, { headers: { 'Cache-Control': 'public, max-age=86400' } });
          });
        }
        res.sendFile(cacheFileWebp, { headers: { 'Cache-Control': 'public, max-age=86400' } });
      });
      return;
    }
    res.sendFile(cacheFileWebp, { headers: { 'Cache-Control': 'public, max-age=86400' } });
  });
});

// ===== Helper: rename file di folder library =====
function renameLibraryFile(dirPath, filename, newName) {
  const filePath = findFileInLibrary(dirPath, filename);
  if (!filePath) return { error: 'File asal tidak ditemukan', code: 404 };
  const origExt = path.extname(filePath).toLowerCase();

  let cleanName = (newName || '').trim();
  if (!cleanName) return { error: 'Filename tidak valid', code: 400 };

  // Otomatis pertahankan ekstensi file asli jika pengguna tidak menyertakan ekstensi atau berbeda ekstensi
  const currentExt = path.extname(cleanName).toLowerCase();
  if (currentExt !== origExt) {
    if (currentExt) {
      cleanName = path.basename(cleanName, currentExt) + origExt;
    } else {
      cleanName = cleanName + origExt;
    }
  }

  const safeNew = safeFilename(cleanName);
  if (!safeNew) return { error: 'Filename tidak valid', code: 400 };

  const newPath = path.join(path.dirname(filePath), safeNew);
  if (fs.existsSync(newPath)) return { error: 'File tujuan sudah ada', code: 400 };
  try {
    fs.renameSync(filePath, newPath);
    return { success: true, newName: safeNew };
  } catch (e) {
    return { error: 'Gagal ganti nama: ' + e.message, code: 500 };
  }
}

// ===== Streaming Video/Audio =====
router.get('/stream', (req, res) => {
  const targetPath = req.query.path;
  if (!targetPath) return res.status(400).send('Path wajib diisi');
  
  const resolved = path.resolve(targetPath);
  if (!isInsideDataDir(resolved)) {
    return res.status(403).send('Akses dilarang');
  }

  if (!canAccessAssetPath(req, resolved)) return res.status(403).send('Akses dilarang');
  if (!fs.existsSync(resolved)) return res.status(404).send('File tidak ditemukan');

  const stat = fs.statSync(resolved);
  const fileSize = stat.size;
  if (fileSize === 0) {
    res.writeHead(200, { 'Content-Length': 0, 'Content-Type': VIDEO_EXT.includes(path.extname(resolved).toLowerCase()) ? 'video/mp4' : 'audio/mpeg' });
    return res.end();
  }
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    
    if (isNaN(start) || start >= fileSize || end >= fileSize || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
      return res.end();
    }

    const chunksize = (end - start) + 1;
    const file = fs.createReadStream(resolved, { start, end });
    const head = {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunksize,
      'Content-Type': VIDEO_EXT.includes(path.extname(resolved).toLowerCase()) ? 'video/mp4' : 'audio/mpeg',
    };
    res.writeHead(206, head);
    file.pipe(res);
  } else {
    const head = {
      'Content-Length': fileSize,
      'Content-Type': VIDEO_EXT.includes(path.extname(resolved).toLowerCase()) ? 'video/mp4' : 'audio/mpeg',
    };
    res.writeHead(200, head);
    fs.createReadStream(resolved).pipe(res);
  }
});

// ===== File Browser =====
router.get('/browse', (req, res) => {
  const defaultDir = getUserSubdir(req, 'videos');
  let dir = req.query.dir || defaultDir;
  try {
    dir = path.resolve(dir);
    if (!isInsideDataDir(dir) || !canAccessAssetPath(req, dir)) {
      dir = defaultDir;
    }
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const items = entries.map(e => {
      const ext = path.extname(e.name).toLowerCase();
      const isVideo = e.isFile() && VIDEO_EXT.includes(ext);
      const isImage = e.isFile() && IMAGE_EXT.includes(ext);
      const isAudio = e.isFile() && AUDIO_EXT.includes(ext);
      const fullPath = path.join(dir, e.name);
      return {
        name: e.name,
        path: fullPath,
        isDir: e.isDirectory(),
        isVideo,
        isImage,
        isAudio,
        size: e.isFile() ? fs.statSync(fullPath).size : null,
        previewUrl: (isVideo || isImage || isAudio) ? '/api/assets/stream?path=' + encodeURIComponent(fullPath) : null
      };
    });
    res.json({ current: dir, parent: path.dirname(dir), items });
  } catch (e) {
    res.status(400).json({ error: 'Tidak bisa membaca folder: ' + e.message });
  }
});

// ===== INTRO Library CRUD =====
router.get('/intros', (req, res) => {
  const dir = getUserSubdir(req, 'intros');
  res.json(listLibrary(dir, VIDEO_EXT).map(f => ({ ...f, path: f.path || path.join(DATA_DIR, f.rel) })));
});

const { checkLibraryLimit } = require('../middleware/planCheck');

const introStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, getUserSubdir(req, 'intros')),
  filename: (req, file, cb) => cb(null, Date.now() + '_' + file.originalname.replace(/[^\w.\-]/g, '_'))
});
router.post('/intros', checkLibraryLimit, assetUpload(introStorage, 'video'), validateUploadedAsset, (req, res) => {
  res.json({ success: true, path: req.file.path, name: req.file.filename });
});

router.delete('/intros/:filename', async (req, res) => {
  const dir = getUserSubdir(req, 'intros');
  const result = await deleteLibraryFile(dir, req.params.filename);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

router.put('/intros/:filename', (req, res) => {
  const dir = getUserSubdir(req, 'intros');
  const result = renameLibraryFile(dir, req.params.filename, req.body.newName);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

// ===== OUTRO Library CRUD =====
router.get('/outros', (req, res) => {
  const dir = getUserSubdir(req, 'outros');
  res.json(listLibrary(dir, VIDEO_EXT).map(f => ({ ...f, path: f.path || path.join(DATA_DIR, f.rel) })));
});

const outroStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, getUserSubdir(req, 'outros')),
  filename: (req, file, cb) => cb(null, Date.now() + '_' + file.originalname.replace(/[^\w.\-]/g, '_'))
});
router.post('/outros', checkLibraryLimit, assetUpload(outroStorage, 'video'), validateUploadedAsset, (req, res) => {
  res.json({ success: true, path: req.file.path, name: req.file.filename });
});

router.delete('/outros/:filename', async (req, res) => {
  const dir = getUserSubdir(req, 'outros');
  const result = await deleteLibraryFile(dir, req.params.filename);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

router.put('/outros/:filename', (req, res) => {
  const dir = getUserSubdir(req, 'outros');
  const result = renameLibraryFile(dir, req.params.filename, req.body.newName);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

// ===== VIDEOS library (source / raw videos only) =====
router.get('/videos', (req, res) => {
  // Hanya video sumber mentah: file di folder videos + file mentah tiktok_*.mp4 di folder shorts
  const userVideosDir = getUserSubdir(req, 'videos');
  const userShortsDir = getUserSubdir(req, 'shorts');
  const regularSources = listLibrary(userVideosDir, VIDEO_EXT, 'videos');
  const rawTikTokSources = listLibrary(userShortsDir, VIDEO_EXT, 'videos')
    .filter(f => f.name.startsWith('tiktok_'));
  const items = [...regularSources, ...rawTikTokSources];
  items.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  res.json(items);
});

// Queue an owned video asset again without copying the source file.
router.post('/videos/reupload', (req, res) => {
  const userId = currentUserId(req);
  const { rel, channel_id, privacy, scheduled_timestamp, title } = req.body || {};
  if (typeof rel !== 'string' || !rel.trim()) return res.status(400).json({ error: 'Video asset wajib dipilih' });
  const resolved = path.resolve(DATA_DIR, rel);
  if (!VIDEO_EXT.includes(path.extname(resolved).toLowerCase()) || !fs.existsSync(resolved) || !isInsideDataDir(resolved) || !canAccessAssetPath(req, resolved)) {
    return res.status(403).json({ error: 'Video asset tidak valid atau bukan milik Anda' });
  }
  const ownership = checkChannelOwnership(channel_id, req);
  if (!ownership.ok) return res.status(ownership.code).json({ error: ownership.error });
  if (!channel_id) return res.status(400).json({ error: 'Pilih channel sebelum mengantrekan upload' });
  const targetChannel = db.prepare('SELECT id FROM channels WHERE id=?').get(channel_id);
  if (!targetChannel) return res.status(404).json({ error: 'Channel tidak ditemukan' });
  const safePrivacy = ['public', 'private', 'unlisted'].includes(privacy) ? privacy : 'public';
  const scheduledAt = scheduled_timestamp ? Number(scheduled_timestamp) : null;
  if (scheduledAt && (!Number.isInteger(scheduledAt) || scheduledAt < 0)) return res.status(400).json({ error: 'Jadwal upload tidak valid' });
  const status = scheduledAt && scheduledAt > Math.floor(Date.now() / 1000) ? 'scheduled' : 'queued';
  const fallbackTitle = path.basename(resolved, path.extname(resolved));
  const taskTitle = String(title || fallbackTitle).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 100) || fallbackTitle;
  if (scheduledAt && scheduledAt > Math.floor(Date.now() / 1000) && !isSuperAdmin(req) && !getLimitForUser(userId, 'scheduling')) {
    return res.status(403).json({ error: 'Fitur penjadwalan tersedia mulai paket Starter.' });
  }
  const result = db.prepare(`INSERT INTO tasks
    (kind, source, source_path, status, progress, channel_id, mode, metadata_title, privacy, scheduled_at, user_id)
    VALUES ('upload', 'local', ?, ?, 0, ?, 'direct', ?, ?, ?, ?)`)
    .run(resolved, status, Number(channel_id), taskTitle, safePrivacy, scheduledAt, userId);
  db.prepare('INSERT INTO activity_log (task_id, event, message, level) VALUES (?, ?, ?, ?)')
    .run(result.lastInsertRowid, 'upload.queued', `Upload ulang diantrikan: ${taskTitle}`, 'info');
  if (status === 'queued') queue.processTask(result.lastInsertRowid);
  res.json({ success: true, taskId: result.lastInsertRowid, status });
});

router.delete('/videos/:filename', async (req, res) => {
  const dir = getUserSubdir(req, 'videos');
  const result = await deleteLibraryFile(dir, req.params.filename);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

router.put('/videos/:filename', (req, res) => {
  const dir = getUserSubdir(req, 'videos');
  const result = renameLibraryFile(dir, req.params.filename, req.body.newName);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

// ===== RENDERED library (output render) =====
router.get('/rendered', (req, res) => {
  res.json(listLibrary(getUserSubdir(req, 'rendered'), VIDEO_EXT));
});

router.delete('/rendered/:filename', async (req, res) => {
  const dir = getUserSubdir(req, 'rendered');
  const result = await deleteLibraryFile(dir, req.params.filename);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

router.put('/rendered/:filename', (req, res) => {
  const dir = getUserSubdir(req, 'rendered');
  const result = renameLibraryFile(dir, req.params.filename, req.body.newName);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

// ===== SHORTS Library (TikTok → YouTube Shorts) =====
router.get('/shorts', (req, res) => {
  // Hanya video Shorts yang sudah diproses (shorts_*.mp4), bukan raw download tiktok_*.mp4
  const dir = getUserSubdir(req, 'shorts');
  const files = listLibrary(dir, VIDEO_EXT, 'shorts').filter(f => !f.name.startsWith('tiktok_'));
  res.json(files);
});

// ===== ALL ASSETS Library (Unified across all categories) =====
router.get('/all', (req, res) => {
  const categories = [
    { key: 'intros', label: 'Intro', icon: '🎬', ext: VIDEO_EXT },
    { key: 'outros', label: 'Outro', icon: '🎬', ext: VIDEO_EXT },
    { key: 'watermarks', label: 'Watermark', icon: '💧', ext: IMAGE_EXT },
    { key: 'backgrounds', label: 'Gambar', icon: '🖼️', ext: IMAGE_EXT },
    { key: 'shorts', label: 'Shorts', icon: '🎵', ext: VIDEO_EXT, filter: f => !f.name.startsWith('tiktok_') },
    { key: 'videos', label: 'Source', icon: '📁', ext: VIDEO_EXT },
    { key: 'rendered', label: 'Rendered', icon: '📁', ext: VIDEO_EXT }
  ];

  const results = [];
  for (const cat of categories) {
    try {
      const dir = getUserSubdir(req, cat.key);
      let items = listLibrary(dir, cat.ext, cat.key);
      if (cat.filter) items = items.filter(cat.filter);
      items.forEach(item => {
        results.push({
          ...item,
          categoryKey: cat.key,
          categoryLabel: cat.label,
          categoryIcon: cat.icon
        });
      });
    } catch (_) {}
  }
  // Masukkan juga file mentah tiktok_*.mp4 ke kategori Source
  try {
    const rawTikTok = listLibrary(getUserSubdir(req, 'shorts'), VIDEO_EXT, 'videos')
      .filter(f => f.name.startsWith('tiktok_'));
    rawTikTok.forEach(item => {
      results.push({
        ...item,
        categoryKey: 'videos',
        categoryLabel: 'Source',
        categoryIcon: '📁'
      });
    });
  } catch (_) {}

  results.sort((a, b) => a.name.localeCompare(b.name));
  res.json(results);
});

router.delete('/shorts/:filename', async (req, res) => {
  const dir = getUserSubdir(req, 'shorts');
  const result = await deleteLibraryFile(dir, req.params.filename);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

router.put('/shorts/:filename', (req, res) => {
  const dir = getUserSubdir(req, 'shorts');
  const result = renameLibraryFile(dir, req.params.filename, req.body.newName);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

// ===== BACKGROUNDS / GAMBAR Library (JPG, PNG, WEBP, etc.) =====
router.get('/backgrounds', (req, res) => {
  res.json(listLibrary(getUserSubdir(req, 'backgrounds'), IMAGE_EXT, 'backgrounds'));
});

router.delete('/backgrounds/:filename', async (req, res) => {
  const dir = getUserSubdir(req, 'backgrounds');
  const result = await deleteLibraryFile(dir, req.params.filename);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

router.put('/backgrounds/:filename', (req, res) => {
  const dir = getUserSubdir(req, 'backgrounds');
  const result = renameLibraryFile(dir, req.params.filename, req.body.newName);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

const bgAssetStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, getUserSubdir(req, 'backgrounds')),
  filename: (req, file, cb) => cb(null, 'bg_' + Date.now() + '_' + file.originalname.replace(/[^\w.\-]/g, '_'))
});
router.post('/backgrounds/upload', assetUpload(bgAssetStorage, 'image'), validateUploadedAsset, (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Tidak ada file' });
  res.json({ success: true, path: req.file.path, name: req.file.filename });
});

// ===== AUDIO Library (MP3, WAV, etc.) =====
router.get('/audio', (req, res) => {
  res.json(listLibrary(getUserSubdir(req, 'audio'), AUDIO_EXT));
});

router.delete('/audio/:filename', async (req, res) => {
  const dir = getUserSubdir(req, 'audio');
  const result = await deleteLibraryFile(dir, req.params.filename);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

router.put('/audio/:filename', (req, res) => {
  const dir = getUserSubdir(req, 'audio');
  const result = renameLibraryFile(dir, req.params.filename, req.body.newName);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

// Upload audio file
const audioStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, getUserSubdir(req, 'audio')),
  filename: (req, file, cb) => cb(null, Date.now() + '_' + file.originalname.replace(/[^\w.\-]/g, '_'))
});
router.post('/audio/upload', assetUpload(audioStorage, 'audio'), validateUploadedAsset, (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Tidak ada file' });
  res.json({ success: true, path: req.file.path, name: req.file.filename });
});

// ===== WATERMARK Library CRUD =====
router.get('/watermarks', (req, res) => {
  const dir = getUserSubdir(req, 'watermarks');
  res.json(listLibrary(dir, IMAGE_EXT).map(f => ({ ...f, path: f.path || path.join(DATA_DIR, f.rel) })));
});

const wmStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, getUserSubdir(req, 'watermarks')),
  filename: (req, file, cb) => cb(null, Date.now() + '_' + file.originalname.replace(/[^\w.\-]/g, '_'))
});
router.post('/watermarks', assetUpload(wmStorage, 'image'), validateUploadedAsset, (req, res) => {
  res.json({ success: true, path: req.file.path, name: req.file.filename });
});

router.delete('/watermarks/:filename', async (req, res) => {
  const dir = getUserSubdir(req, 'watermarks');
  const result = await deleteLibraryFile(dir, req.params.filename);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

router.put('/watermarks/:filename', (req, res) => {
  const dir = getUserSubdir(req, 'watermarks');
  const result = renameLibraryFile(dir, req.params.filename, req.body.newName);
  const code = result.code || 200;
  delete result.code;
  res.status(code).json(result);
});

// ===== Bulk delete =====
const BULK_TYPES = ['videos', 'rendered', 'intros', 'outros', 'watermarks', 'shorts', 'audio', 'backgrounds'];
router.post('/:type/bulk-delete', async (req, res) => {
  const { type } = req.params;
  if (!BULK_TYPES.includes(type)) return res.status(400).json({ error: 'Type tidak valid' });
  const { names } = req.body;
  if (!Array.isArray(names) || names.length === 0) return res.status(400).json({ error: 'Tidak ada file dipilih' });
  
  const dir = getUserSubdir(req, type);
  let deleted = 0;
  for (const name of names) {
    const result = await deleteLibraryFile(dir, name);
    if (result.success) deleted++;
  }
  res.json({ success: true, deleted });
});

// ===== User List for Super Admin Filter =====
router.get('/users', (req, res) => {
  if (!isSuperAdmin(req)) return res.status(403).json({ error: 'Akses ditolak' });
  const users = db.prepare('SELECT id, username, role FROM users ORDER BY username ASC').all();
  res.json({ users });
});

module.exports = router;
