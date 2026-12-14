const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const db = require('../db/database');
const { DATA_DIR, assetDirForUser } = require('./asset-paths');

const DEFAULT_RETENTION_DAYS = 30;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MANAGED_TYPES = ['videos', 'rendered', 'shorts', 'audio', 'backgrounds', 'temp'];
const SCRATCH_DIR = path.resolve(process.env.FLOWRA_STUDIO_SCRATCH || path.join(require('os').tmpdir(), 'flowra-lyrics'));
const VIDEO_EXT = new Set(['.mp4', '.mkv', '.mov', '.avi', '.webm', '.flv', '.m4v', '.3gp']);
let cleanupRunning = false;

function isInsideDataDir(resolved) {
  return resolved === DATA_DIR || resolved.startsWith(DATA_DIR + path.sep);
}

function getFFmpegPath() {
  const custom = db.prepare('SELECT value FROM settings WHERE key=?').get('ffmpeg_path')?.value;
  return custom || 'ffmpeg';
}

function getRetentionDays() {
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key='asset_retention_days'").get();
    if (row && row.value !== undefined && row.value !== null && row.value !== '') {
      const parsed = parseInt(row.value, 10);
      if (!isNaN(parsed) && parsed >= 0) return parsed;
    }
  } catch (_) {}
  return DEFAULT_RETENTION_DAYS;
}

function runExecFile(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 30000 }, (err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

async function createTaskPreview(taskId, videoPath, userId) {
  const task = db.prepare('SELECT id, thumbnail_path FROM tasks WHERE id=?').get(taskId);
  if (!task || task.thumbnail_path) return;

  const previewDir = assetDirForUser('thumbnails', userId || null);
  if (!fs.existsSync(previewDir)) {
    try { fs.mkdirSync(previewDir, { recursive: true }); } catch (_) {}
  }
  const previewPath = path.join(previewDir, `preview_${taskId}_${Date.now()}.webp`);
  const ffmpeg = getFFmpegPath();

  // WebP ultra-ringan: skala 480px maks, kualitas 75 (ukuran rata-rata 10-25KB, tajam dan jernih)
  const args = [
    '-y', '-ss', '00:00:01', '-i', videoPath,
    '-frames:v', '1',
    '-vf', "scale='min(480,iw)':-2",
    '-c:v', 'libwebp',
    '-quality', '75',
    previewPath
  ];

  try {
    await runExecFile(ffmpeg, args);
  } catch (_) {
    // Fallback jika video sangat pendek (< 1 detik)
    const fallbackArgs = [
      '-y', '-ss', '00:00:00.1', '-i', videoPath,
      '-frames:v', '1',
      '-vf', "scale='min(480,iw)':-2",
      '-c:v', 'libwebp',
      '-quality', '75',
      previewPath
    ];
    try {
      await runExecFile(ffmpeg, fallbackArgs);
    } catch (fbErr) {
      // Fallback darurat jika encoder libwebp tidak tersedia di host
      const jpgPath = previewPath.replace(/\.webp$/, '.jpg');
      await runExecFile(ffmpeg, [
        '-y', '-ss', '00:00:00.1', '-i', videoPath,
        '-frames:v', '1',
        '-vf', "scale='min(480,iw)':-2",
        '-q:v', '5',
        jpgPath
      ]);
      db.prepare('UPDATE tasks SET thumbnail_path=?, updated_at=strftime(\'%s\',\'now\') WHERE id=?').run(jpgPath, taskId);
      return;
    }
  }

  if (fs.existsSync(previewPath) && fs.statSync(previewPath).size > 0) {
    db.prepare('UPDATE tasks SET thumbnail_path=?, updated_at=strftime(\'%s\',\'now\') WHERE id=?').run(previewPath, taskId);
  }
}

async function preserveTaskPreviews(filePath) {
  const tasks = db.prepare(`
    SELECT id, user_id FROM tasks
    WHERE (source_path = ? OR rendered_path = ?) AND thumbnail_path IS NULL
  `).all(filePath, filePath);

  if (tasks.length === 0) return;

  const ext = path.extname(filePath).toLowerCase();
  if (!VIDEO_EXT.has(ext)) return;

  for (const task of tasks) {
    try {
      await createTaskPreview(task.id, filePath, task.user_id);
    } catch (e) {
      console.warn(`[asset-retention] Gagal membuat preview task ${task.id}:`, e.message);
    }
  }
}

function isFileUsedByActiveTask(filePath) {
  try {
    const baseName = path.basename(filePath);
    const activeTask = db.prepare(`
      SELECT id, status FROM tasks
      WHERE (
        source_path = ? OR rendered_path = ?
        OR source_path LIKE ? OR rendered_path LIKE ?
      )
      AND status IN ('scheduled', 'queued', 'pending', 'rendering', 'uploading', 'rendered')
      LIMIT 1
    `).get(filePath, filePath, `%${baseName}`, `%${baseName}`);
    return !!activeTask;
  } catch (_) {
    return false;
  }
}

async function cleanupDirectory(dir, cutoffMs) {
  if (!fs.existsSync(dir)) return 0;

  let deleted = 0;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const resolved = path.resolve(full);
    if (!isInsideDataDir(resolved)) continue;

    if (entry.isDirectory()) {
      deleted += await cleanupDirectory(resolved, cutoffMs);
      continue;
    }
    if (!entry.isFile()) continue;

    const stat = fs.statSync(resolved);
    if (stat.mtimeMs > cutoffMs) continue;

    // Proteksi Task Aktif / Terjadwal: Jangan hapus jika file masih dibutuhkan task yang belum selesai
    if (isFileUsedByActiveTask(resolved)) {
      continue;
    }

    await preserveTaskPreviews(resolved);

    try {
      fs.unlinkSync(resolved);
      deleted++;
    } catch (e) {
      console.warn('[asset-retention] Gagal menghapus file lama:', resolved, e.message);
    }
  }
  return deleted;
}

function cleanupScratch(dir, cutoffMs) {
  if (!fs.existsSync(dir)) return 0;
  let deleted = 0;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile()) {
        const full = path.join(dir, entry.name);
        const stat = fs.statSync(full);
        if (stat.mtimeMs < cutoffMs) {
          fs.unlinkSync(full);
          deleted++;
        }
      }
    }
  } catch (_) {}
  return deleted;
}

function cleanupOrphanThumbnails() {
  const thumbsDir = path.join(DATA_DIR, 'thumbnails');
  if (!fs.existsSync(thumbsDir)) return 0;

  let deleted = 0;
  const now = Date.now();
  const gracePeriodMs = 24 * 60 * 60 * 1000; // 24 jam masa tenggang untuk thumbnail baru

  const activeThumbPaths = new Set();
  try {
    const rows = db.prepare('SELECT thumbnail_path FROM tasks WHERE thumbnail_path IS NOT NULL').all();
    for (const r of rows) {
      if (r.thumbnail_path) {
        activeThumbPaths.add(path.resolve(r.thumbnail_path));
        activeThumbPaths.add(path.basename(r.thumbnail_path));
      }
    }
  } catch (e) {
    console.warn('[asset-retention] Gagal query tasks thumbnail_path:', e.message);
    return 0;
  }

  function scanDir(dir) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const resolved = path.resolve(full);

      if (entry.isDirectory()) {
        if (entry.name === 'asset_thumbs') {
          // Bersihkan cache asset_thumbs lama yang sudah melewati batas retensi
          const days = getRetentionDays() || 30;
          const cutoff = now - (days * 24 * 60 * 60 * 1000);
          try {
            const cacheFiles = fs.readdirSync(resolved, { withFileTypes: true });
            for (const cf of cacheFiles) {
              if (cf.isFile() && cf.name !== '.gitkeep') {
                const cFull = path.join(resolved, cf.name);
                const stat = fs.statSync(cFull);
                if (stat.mtimeMs < cutoff) {
                  fs.unlinkSync(cFull);
                  deleted++;
                }
              }
            }
          } catch (_) {}
        } else if (entry.name.startsWith('user_')) {
          scanDir(resolved);
        }
        continue;
      }

      if (!entry.isFile() || entry.name === '.gitkeep') continue;

      // Hapus thumbnail task yang sudah tidak terhubung ke task apapun (> 24 jam)
      if (entry.name.startsWith('preview_')) {
        const stat = fs.statSync(resolved);
        if (now - stat.mtimeMs > gracePeriodMs) {
          if (!activeThumbPaths.has(resolved) && !activeThumbPaths.has(entry.name)) {
            try {
              fs.unlinkSync(resolved);
              deleted++;
            } catch (err) {
              console.warn('[asset-retention] Gagal menghapus orphan thumbnail:', resolved, err.message);
            }
          }
        }
      }
    }
  }

  scanDir(thumbsDir);
  if (deleted > 0) {
    console.log(`[asset-retention] Dihapus ${deleted} file orphan/stale thumbnail dari disk`);
  }
  return deleted;
}

async function compressExistingThumbnails() {
  const ffmpeg = getFFmpegPath();
  let converted = 0;
  try {
    const rows = db.prepare("SELECT id, thumbnail_path FROM tasks WHERE thumbnail_path LIKE '%.jpg' OR thumbnail_path LIKE '%.jpeg'").all();
    for (const r of rows) {
      if (!r.thumbnail_path) continue;
      const oldPath = path.resolve(r.thumbnail_path);
      if (!fs.existsSync(oldPath)) continue;

      const newPath = oldPath.replace(/\.(jpg|jpeg)$/i, '.webp');
      const args = [
        '-y', '-i', oldPath,
        '-vf', "scale='min(480,iw)':-2",
        '-c:v', 'libwebp',
        '-quality', '75',
        newPath
      ];

      try {
        await runExecFile(ffmpeg, args);
        if (fs.existsSync(newPath) && fs.statSync(newPath).size > 0) {
          db.prepare('UPDATE tasks SET thumbnail_path=? WHERE id=?').run(newPath, r.id);
          try { fs.unlinkSync(oldPath); } catch (_) {}
          converted++;
        }
      } catch (e) {
        console.warn(`[asset-retention] Gagal konversi legacy thumb task ${r.id}:`, e.message);
      }
    }
  } catch (e) {
    console.warn('[asset-retention] Error saat kompresi legacy thumbnails:', e.message);
  }
  if (converted > 0) {
    console.log(`[asset-retention] Berhasil mengompresi ${converted} legacy thumbnail ke format WebP ultra-ringan (<100KB)`);
  }
  return converted;
}

async function cleanupOldAssets() {
  if (cleanupRunning) return 0;
  cleanupRunning = true;

  try {
    const retentionDays = getRetentionDays();
    let deleted = 0;

    if (retentionDays > 0) {
      const cutoffMs = Date.now() - (retentionDays * 24 * 60 * 60 * 1000);
      for (const type of MANAGED_TYPES) {
        deleted += await cleanupDirectory(path.join(DATA_DIR, type), cutoffMs);
      }
      if (deleted > 0) console.log(`[asset-retention] Dihapus ${deleted} file aset lama (> ${retentionDays} hari)`);
    } else {
      console.log('[asset-retention] Retensi dinonaktifkan (asset_retention_days = 0). File aset library tidak dihapus.');
    }

    const scratchCutoff = Date.now() - 24 * 60 * 60 * 1000;
    const scratchDeleted = cleanupScratch(SCRATCH_DIR, scratchCutoff);
    if (scratchDeleted > 0) {
      console.log(`[asset-retention] Dihapus ${scratchDeleted} file scratch temporary lama (> 24 jam)`);
      deleted += scratchDeleted;
    }

    const orphanDeleted = cleanupOrphanThumbnails();
    deleted += orphanDeleted;

    return deleted;
  } finally {
    cleanupRunning = false;
  }
}

function startAssetRetentionCleanup() {
  setTimeout(() => {
    compressExistingThumbnails().catch(e => console.warn('[asset-retention] Error kompresi thumb awal:', e.message));
    cleanupOldAssets().catch(e => console.warn('[asset-retention] Error cleanup awal:', e.message));
  }, 15 * 1000);

  setInterval(() => cleanupOldAssets().catch(e => console.warn('[asset-retention] Error interval cleanup:', e.message)), CLEANUP_INTERVAL_MS);
}

module.exports = {
  cleanupOldAssets,
  preserveTaskPreviews,
  createTaskPreview,
  startAssetRetentionCleanup,
  getRetentionDays,
  cleanupOrphanThumbnails,
  compressExistingThumbnails,
  RETENTION_DAYS: DEFAULT_RETENTION_DAYS
};
