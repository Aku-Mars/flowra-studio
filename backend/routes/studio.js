// =============================================================================
// Lyrics Video Studio API -- LRCLIB lookup, audio input, and render job launch
// =============================================================================
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawnSync } = require('child_process');
const { randomUUID } = require('crypto');
const db = require('../db/database');
const { checkChannelOwnership } = require('../middleware/ownership');
const { reserveLyricsVideo, getLimitForUser, reserveAiImages, releaseAiImages, checkAiImageLimit } = require('../middleware/planCheck');
const { isAdmin } = require('../middleware/roles');
const studio = require('../services/lyrics-studio');
const bgGen = require('../services/background-generator');
const { assetDirForUser, resolveOwnedAssetPath } = require('../services/asset-paths');
const logger = require('../services/logger');
const { rateLimiter } = require('../middleware/rateLimiter');

// Rate limiters for computationally heavy studio operations
const renderLimiter = rateLimiter({ maxRequests: 10, windowMs: 60000 });
const aiBgLimiter = rateLimiter({ maxRequests: 15, windowMs: 60000 });
const lrcSearchLimiter = rateLimiter({ maxRequests: 30, windowMs: 60000 });

// -----------------------------------------------------------------------------
// Isolated temporary audio uploads
// -----------------------------------------------------------------------------
const router = express.Router();
const SCRATCH = path.resolve(process.env.FLOWRA_STUDIO_SCRATCH || path.join(require('os').tmpdir(), 'flowra-lyrics'));
fs.mkdirSync(SCRATCH, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({ destination: SCRATCH, filename: (req, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`) }),
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/m4a'].includes(file.mimetype) || ['.mp3', '.m4a'].includes(path.extname(file.originalname).toLowerCase()))
});

// -----------------------------------------------------------------------------
// LRCLIB synced-lyrics lookup
// -----------------------------------------------------------------------------
function requestLrc(query) {
  return new Promise((resolve, reject) => {
    const req = https.get(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, { headers: { 'User-Agent': 'Flowra-Studio/2.2.6' }, timeout: 10000 }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; if (body.length > 1024 * 1024) req.destroy(new Error('LRCLIB response too large')); });
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch { reject(new Error('Invalid LRCLIB response')); } });
    });
    req.on('timeout', () => req.destroy(new Error('LRCLIB search timed out')));
    req.on('error', reject);
  });
}
function parseLyrics(lrc) {
  const lines = [];
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const match = raw.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if (match && match[3]) lines.push({ time: Number(match[1]) * 60 + Number(match[2]), text: match[3].trim() });
  }
  return lines;
}

// -----------------------------------------------------------------------------
// Audio metadata extraction
// -----------------------------------------------------------------------------
function metadataFromFilename(filePath, originalName) {
  const base = path.basename(originalName || filePath, path.extname(originalName || filePath)).replace(/[_]+/g, ' ').trim();
  const match = base.match(/^(.+?)\s+-\s+(.+)$/);
  return match ? { artist: match[1].trim(), title: match[2].trim() } : { artist: '', title: base };
}

function readAudioMetadata(filePath, originalName) {
  const fallback = metadataFromFilename(filePath, originalName);
  try {
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags=artist,title,ARTIST,TITLE', '-of', 'json', filePath], {
      encoding: 'utf8', timeout: 10000, windowsHide: true
    });
    if (probe.error || probe.status !== 0) return fallback;
    const tags = JSON.parse(probe.stdout || '{}').format?.tags || {};
    return {
      artist: String(tags.artist || tags.ARTIST || fallback.artist || '').trim().slice(0, 120),
      title: String(tags.title || tags.TITLE || fallback.title || '').trim().slice(0, 160)
    };
  } catch (_) {
    return fallback;
  }
}
function isDecodableAudio(filePath) {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=format_name', '-of', 'json', filePath], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  return !probe.error && probe.status === 0 && /mp3|mp4|m4a|aac/i.test(probe.stdout || '');
}

// -----------------------------------------------------------------------------
// Studio endpoints
// -----------------------------------------------------------------------------
router.post('/lyrics/search', lrcSearchLimiter, async (req, res) => {
  const query = String(req.body?.query || req.body?.title || '').trim().slice(0, 200);
  const artist = String(req.body?.artist || '').trim().slice(0, 120);
  const combined = [artist, query].filter(Boolean).join(' - ');
  if (combined.length < 3) return res.status(400).json({ error: 'Judul lagu atau artis wajib diisi.' });
  try {
    const matches = await requestLrc(combined);
    const track = matches.find(item => item.syncedLyrics) || matches[0];
    if (!track?.syncedLyrics) return res.status(404).json({ error: 'Lirik tersinkronisasi tidak ditemukan di LRCLIB.' });
    const lyrics = parseLyrics(track.syncedLyrics);
    if (!lyrics.length) return res.status(404).json({ error: 'LRCLIB returned lyrics without usable timestamps.' });
    res.json({ success: true, track: { title: track.trackName, artist: track.artistName, duration: track.duration }, lyrics });
  } catch (error) { res.status(502).json({ error: `LRCLIB search failed: ${error.message}` }); }
});

router.get('/lyrics/jobs/:id', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const job = studio.getJob(req.params.id, userId);
  if (!job) return res.status(404).json({ error: 'Render job not found or has expired.' });
  res.json({ success: true, job });
});
router.get('/lyrics/jobs', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 12));
  res.json({ success: true, jobs: studio.listJobs(userId, limit) });
});
router.post('/lyrics/jobs/:id/retry', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const previous = studio.getJob(req.params.id, userId);
  if (!previous || previous.status !== 'failed') return res.status(404).json({ error: 'Failed retryable job not found.' });
  const reservationCount = previous.mode === 'all' ? 2 : 1;
  const reservation = reserveLyricsVideo(userId, isAdmin(req), reservationCount);
  if (!reservation.ok) return res.status(403).json({ error: 'Lyrics Video quota for your plan has been exhausted.' });
  const job = studio.retryJob(req.params.id, userId, isAdmin(req) ? 0 : reservationCount);
  if (!job) {
    if (!isAdmin(req)) require('../middleware/planCheck').releaseLyricsVideo(userId, reservationCount);
    return res.status(400).json({ error: 'Sumber render sudah tidak tersedia. Upload ulang audio untuk mencoba lagi.' });
  }
  res.status(202).json({ success: true, jobId: job.id, status: job.status });
});
router.post('/lyrics/jobs/:id/cancel', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const job = studio.cancelJob(req.params.id, userId);
  if (!job) return res.status(404).json({ error: 'Job aktif tidak ditemukan.' });
  res.json({ success: true, job });
});
router.delete('/lyrics/jobs/:id', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const deleted = studio.deleteJob(req.params.id, userId);
  if (!deleted) return res.status(404).json({ error: 'Job render tidak ditemukan.' });
  res.json({ success: true });
});
router.delete('/lyrics/jobs', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  studio.clearJobs(userId);
  res.json({ success: true });
});

router.post('/audio/metadata', upload.single('audio'), (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const libraryAudio = req.body?.audio_library_path
    ? resolveOwnedAssetPath('audio', req.body.audio_library_path, userId, { mustExist: true })
    : null;
  const audioPath = req.file?.path || libraryAudio;
  if (!audioPath) return res.status(400).json({ error: 'File audio atau audio dari library wajib dipilih.' });
  try {
    const metadata = readAudioMetadata(audioPath, req.file?.originalname);
    res.json({ success: true, metadata });
  } finally {
    if (req.file) fs.unlink(req.file.path, () => {});
  }
});

router.post('/lyrics/render', renderLimiter, upload.single('audio'), (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const mode = String(req.body.mode || 'long').toLowerCase();
  const privacy = String(req.body.privacy || 'public').toLowerCase();
  const query = String(req.body.custom_lyrics_query || '').trim().slice(0, 200);
  const offset = Number(req.body.offset || 0);
  const scheduledAt = req.body.scheduled_timestamp ? Number(req.body.scheduled_timestamp) : null;
  const channelId = req.body.channel_id ? Number(req.body.channel_id) : null;
  const libraryAudio = req.body.audio_library_path ? resolveOwnedAssetPath('audio', req.body.audio_library_path, userId, { mustExist: true }) : null;
  if (!req.file && !libraryAudio) return res.status(400).json({ error: 'File audio MP3/M4A atau audio dari library wajib dipilih.' });
  if (!isDecodableAudio(req.file?.path || libraryAudio)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Audio tidak valid atau tidak dapat dibaca.' });
  }
  if (!['short', 'long', 'preview', 'all'].includes(mode) || !['public', 'private', 'unlisted'].includes(privacy) || !query || !Number.isFinite(offset) || Math.abs(offset) > 1 || (scheduledAt && (!Number.isInteger(scheduledAt) || scheduledAt < 0))) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Parameter render tidak valid.' });
  }
  const ownership = checkChannelOwnership(channelId, req);
  if (!ownership.ok) { if (req.file) fs.unlink(req.file.path, () => {}); return res.status(ownership.code).json({ error: ownership.error }); }
  if (scheduledAt && scheduledAt > Math.floor(Date.now() / 1000) && !isAdmin(req) && !getLimitForUser(userId, 'scheduling')) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'Fitur penjadwalan tersedia mulai paket Starter.' });
  }
  const outputCount = mode === 'all' ? 2 : 1;
  const reservation = reserveLyricsVideo(userId, isAdmin(req), outputCount);
  if (!reservation.ok) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: `Batas Lyrics Video (${reservation.limit} video) untuk paket Anda telah habis. Silakan upgrade paket Anda.` });
  }
  const rawBg = req.body.background_path || req.body.background_image;
  const backgroundPath = rawBg
    ? resolveOwnedAssetPath('backgrounds', rawBg, userId, { mustExist: true })
    : null;
  const job = studio.createJob({ userId, inputPath: req.file?.path || libraryAudio, query, mode, channelId, scheduledAt, privacy, offset, backgroundImage: backgroundPath });
  job.inputIsTemporary = Boolean(req.file);
  job.lyricsVideoReserved = !isAdmin(req) ? outputCount : 0;

  logger.logInfo('lyrics', 'job_started', `Lyrics render job created: "${query}" (mode: ${mode}, bg: ${backgroundPath ? path.basename(backgroundPath) : 'default-gradient'})`, {
    req,
    userId,
    details: { jobId: job.id, query, mode, channelId, privacy, scheduledAt, backgroundImage: backgroundPath }
  });

  res.status(202).json({ success: true, jobId: job.id, status: job.status });
  // Let the client join its authenticated Socket.IO room before renderer output starts.
  setImmediate(() => studio.startJob(job));
});

router.get('/audio-library', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const folder = assetDirForUser('audio', userId);
  const files = fs.readdirSync(folder).filter(file => ['.mp3', '.m4a'].includes(path.extname(file).toLowerCase())).map(name => ({
    name,
    path: path.join(folder, name),
    url: `/data/audio/${userId ? 'user_' + userId : ''}/${name}`.replace(/\/+/g, '/')
  }));
  res.json(files);
});

// -----------------------------------------------------------------------------
// Lyrics Video Background Endpoints (AI Generator & Library)
// -----------------------------------------------------------------------------
const bgUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const userId = req.user?.id || req.apiKey?.user_id;
      cb(null, assetDirForUser('backgrounds', userId));
    },
    filename: (req, file, cb) => cb(null, `custom_bg_${Date.now()}_${randomUUID().slice(0, 8)}${path.extname(file.originalname).toLowerCase()}`)
  }),
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, ['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(file.originalname).toLowerCase()))
});

router.post('/backgrounds/generate', aiBgLimiter, checkAiImageLimit, async (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const title = String(req.body?.title || '').trim().slice(0, 160);
  const artist = String(req.body?.artist || '').trim().slice(0, 120);
  const lyricsSnippet = String(req.body?.lyrics || req.body?.lyrics_snippet || '').trim().slice(0, 800);
  const mode = String(req.body?.mode || 'short').toLowerCase();
  const count = Math.max(1, Math.min(2, Number(req.body?.count) || 2));
  const style = String(req.body?.style || 'realistic').toLowerCase();
  const confirmProcedural = Boolean(req.body?.confirmProcedural || req.body?.confirm_procedural || style === 'procedural');

  if (!title && !artist) {
    return res.status(400).json({ error: 'Judul lagu atau nama artis wajib diisi untuk membuat background AI.' });
  }

  // 1. Procedural generation is 100% free — zero quota deducted!
  if (confirmProcedural) {
    try {
      const result = await bgGen.generateSongBackgrounds({
        userId, title, artist, lyricsSnippet, mode, count, style, confirmProcedural: true
      });
      return res.json(result);
    } catch (err) {
      logger.logError('studio', 'procedural_background_failed', `Procedural background generation failed: ${err.message}`, {
        req, userId, details: { title, artist, mode, count, style }
      });
      return res.status(500).json({ error: `Gagal membuat visual kustom prosedural: ${err.message}` });
    }
  }

  // 2. Pre-flight check: Is AI image generation currently in cooldown?
  // If so, return interactive confirmation payload immediately without deducting any quota!
  const currentCooldown = bgGen.getAiCooldownStatus ? bgGen.getAiCooldownStatus() : { inCooldown: false };
  if (currentCooldown.inCooldown) {
    return res.json({
      status: 'cooldown',
      needsConfirmation: true,
      resetDuration: currentCooldown.remainingDuration,
      resetEstimateTime: currentCooldown.resetEstimateTime,
      cooldownUntil: currentCooldown.cooldownUntil,
      message: 'Kapasitas visual AI sedang mencapai batas cooldown.'
    });
  }

  const isAdminUser = isAdmin(req);
  let effectiveCount = count;
  if (!isAdminUser) {
    const limit = getLimitForUser(userId, 'ai_images');
    if (limit !== -1 && limit !== undefined && limit !== null) {
      const usage = require('./billing').getUsage(userId);
      const remaining = Math.max(0, limit - (usage.ai_images || 0));
      if (remaining <= 0) {
        return res.status(403).json({
          error: `Batas penggunaan AI Background Image (${limit} gambar) untuk paket Anda telah habis bulan ini. Silakan upgrade paket Anda.`,
          code: 'AI_IMAGE_LIMIT_REACHED',
          limit,
          used: usage.ai_images || 0,
          remaining: 0
        });
      }
      effectiveCount = Math.min(count, remaining);
    }
  }

  const reservation = reserveAiImages(userId, isAdminUser, effectiveCount);
  if (!reservation.ok) {
    const remaining = Math.max(0, reservation.limit - (reservation.used || 0));
    return res.status(403).json({
      error: `Sisa kuota AI Background Image Anda (${remaining} gambar) tidak mencukupi untuk membuat ${effectiveCount} gambar. Silakan upgrade paket Anda.`,
      code: 'AI_IMAGE_LIMIT_REACHED',
      limit: reservation.limit,
      used: reservation.used,
      remaining
    });
  }

  try {
    const result = await bgGen.generateSongBackgrounds({
      userId, title, artist, lyricsSnippet, mode, count: effectiveCount, style
    });

    // Check if AI cooldown occurred during generation
    if (result?.status === 'cooldown' || result?.needsConfirmation) {
      // Release entire reserved quota so 0 tokens are lost!
      releaseAiImages(userId, effectiveCount);
      return res.json(result);
    }

    const generatedCount = result?.images?.length || 0;
    if (generatedCount < effectiveCount) {
      releaseAiImages(userId, effectiveCount - generatedCount);
    }
    res.json(result);
  } catch (err) {
    releaseAiImages(userId, effectiveCount);
    logger.logError('studio', 'background_generate_failed', `Background generation failed: ${err.message}`, {
      req, userId, details: { title, artist, mode, count: effectiveCount, style }
    });
    res.status(502).json({ error: `Failed to generate AI background: ${err.message}` });
  }
});

router.get('/backgrounds/status', (req, res) => {
  const cooldown = bgGen.getAiCooldownStatus ? bgGen.getAiCooldownStatus() : { inCooldown: false };
  res.json({
    success: true,
    cooldown
  });
});

router.get('/backgrounds', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const backgrounds = bgGen.listBackgrounds(userId);
  res.json({ success: true, backgrounds });
});

router.post('/backgrounds/upload', bgUpload.single('image'), (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!req.file) return res.status(400).json({ error: 'File gambar (JPG, PNG, WEBP) wajib dipilih.' });
  const relUrl = `/data/backgrounds/user_${userId}/${req.file.filename}`;
  res.json({
    success: true,
    background: {
      id: req.file.filename,
      filename: req.file.filename,
      name: req.file.originalname,
      url: relUrl,
      path: req.file.path,
      size: req.file.size,
      createdAt: Date.now()
    }
  });
});

router.delete('/backgrounds/:filename', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const deleted = bgGen.deleteBackground(userId, req.params.filename);
  if (!deleted) return res.status(404).json({ error: 'Background tidak ditemukan.' });
  res.json({ success: true });
});

module.exports = router;
