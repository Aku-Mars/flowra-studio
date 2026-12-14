/**
 * Video Optimizer Router — Void/Haze Platform Bypass REST API
 * Routes:
 *   POST /api/optimizer/inspect           — Inspect container, atoms, and streams
 *   POST /api/optimizer/process           — Execute optimization with preset
 *   GET  /api/optimizer/status/:jobId     — Poll job progress & metrics
 *   GET  /api/optimizer/download/:jobId   — Download optimized deliverable
 *   POST /api/optimizer/save-to-assets/:id— Save deliverable to user's Flowra Assets
 */

const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { inspectVideo, optimizeVideo } = require('../services/video-optimizer');
const { assetDirForUser } = require('../services/asset-paths');
const db = require('../db/database');
const logger = require('../services/logger');
const { getLimitForUser, reserveUploads, releaseUploads } = require('../middleware/planCheck');
const { isAdmin } = require('../middleware/roles');

// Configure Multer for video uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const userId = req.user?.id || 1;
    const tempDir = assetDirForUser('temp', userId);
    cb(null, tempDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.mp4';
    const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    const unique = Date.now() + '_' + crypto.randomBytes(4).toString('hex');
    cb(null, `opt_in_${unique}_${base}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 * 1024 }, // 2GB limit
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = ['.mp4', '.mov', '.webm', '.mkv', '.avi'];
    if (allowed.includes(ext) || file.mimetype.startsWith('video/')) {
      cb(null, true);
    } else {
      cb(new Error('Hanya file video yang diizinkan (.mp4, .mov, .webm, .mkv, .avi)'));
    }
  }
});

// In-Memory Job Storage
const jobs = new Map();

// Periodic cleanup of completed jobs older than 2 hours (per PRD Ephemeral Lifecycle)
setInterval(() => {
  const twoHoursAgo = Date.now() - (2 * 60 * 60 * 1000);
  for (const [jobId, job] of jobs.entries()) {
    if (job.completedAt && job.completedAt < twoHoursAgo) {
      if (job.outputPath && fs.existsSync(job.outputPath)) {
        try { fs.unlinkSync(job.outputPath); } catch (_) {}
      }
      if (job.inputPath && job.isUploaded && fs.existsSync(job.inputPath)) {
        try { fs.unlinkSync(job.inputPath); } catch (_) {}
      }
      jobs.delete(jobId);
    }
  }
}, 15 * 60 * 1000);

const handleUpload = (req, res, next) => {
  upload.single('video')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: 'Multer upload error: ' + err.message });
    } else if (err) {
      return res.status(400).json({ error: err.message });
    }
    next();
  });
};

/**
 * POST /api/optimizer/inspect
 * Inspect an uploaded video file or existing local path
 */
router.post('/inspect', handleUpload, async (req, res) => {
  let targetPath = null;
  let isUploaded = false;

  try {
    if (req.file) {
      targetPath = req.file.path;
      isUploaded = true;
    } else if (req.body.filePath) {
      targetPath = req.body.filePath;
    } else if (req.body.assetPath) {
      const userId = req.user?.id || 1;
      targetPath = path.resolve(req.body.assetPath);
    }

    if (!targetPath || !fs.existsSync(targetPath)) {
      return res.status(400).json({ error: 'File video tidak ditemukan atau tidak disertakan.' });
    }

    const inspection = await inspectVideo(targetPath);
    return res.json({
      success: true,
      filePath: targetPath,
      inspection
    });
  } catch (error) {
    if (isUploaded && targetPath && fs.existsSync(targetPath)) {
      try { fs.unlinkSync(targetPath); } catch (_) {}
    }
    console.error('[optimizer:inspect error]', error);
    return res.status(500).json({ error: 'Gagal menganalisis video: ' + error.message });
  }
});

/**
 * POST /api/optimizer/process
 * Start an optimization job
 */
router.post('/process', handleUpload, async (req, res) => {
  let inputPath = null;
  let isUploaded = false;

  try {
    if (req.file) {
      inputPath = req.file.path;
      isUploaded = true;
    } else if (req.body.filePath) {
      inputPath = req.body.filePath;
    } else if (req.body.sourcePath) {
      inputPath = req.body.sourcePath;
    }

    if (!inputPath || !fs.existsSync(inputPath)) {
      return res.status(400).json({ error: 'Sumber video tidak ditemukan.' });
    }

    const userId = req.user?.id || 1;
    const adminRole = isAdmin(req);
    if (userId && !adminRole) {
      const planLimit = getLimitForUser(userId, 'uploads');
      const reservation = reserveUploads(userId, 1, false, planLimit);
      if (!reservation.ok) {
        if (isUploaded && inputPath && fs.existsSync(inputPath)) {
          try { fs.unlinkSync(inputPath); } catch (_) {}
        }
        return res.status(403).json({
          error: `Batas pemrosesan video untuk paket Anda (${reservation.limit} video) telah habis bulan ini. Kuota terpakai: ${reservation.used}/${reservation.limit}. Silakan upgrade paket Anda.`
        });
      }
    }

    const preset = req.body.preset || 'platform_bypass';
    const targetFps = parseInt(req.body.targetFps || '60', 10);

    const jobId = 'job_' + Date.now() + '_' + crypto.randomBytes(4).toString('hex');
    const outName = `optimized_${preset}_${Date.now()}_${path.basename(inputPath, path.extname(inputPath))}.mp4`;
    const outDir = assetDirForUser('rendered', userId);
    const outputPath = path.join(outDir, outName);

    const job = {
      id: jobId,
      userId,
      preset,
      targetFps,
      inputPath,
      outputPath,
      isUploaded,
      status: 'queued',
      progress: 0,
      speed: '0x',
      message: 'Menunggu antrean pemrosesan...',
      createdAt: Date.now(),
      completedAt: null,
      before: null,
      after: null,
      error: null
    };

    jobs.set(jobId, job);

    logger.logInfo('optimizer', 'job_started', `Video optimization started (Preset: ${preset}, FPS: ${targetFps || 'auto'})`, {
      req,
      userId,
      details: { jobId, preset, targetFps, inputName: req.file?.originalname || path.basename(inputPath) }
    });

    // Initial response immediately
    res.json({
      success: true,
      jobId,
      status: 'queued',
      preset,
      message: 'Pekerjaan optimasi berhasil didaftarkan.'
    });

    // Start background processing
    (async () => {
      const io = req.app.get('io');
      const emitProgress = (payload) => {
        job.progress = payload.percent || job.progress;
        job.speed = payload.speed || job.speed;
        job.message = payload.message || job.message;
        job.status = 'processing';

        if (io) {
          io.to(`user:${userId}`).emit('optimizer:progress', {
            jobId,
            ...payload
          });
        }
      };

      try {
        const result = await optimizeVideo({
          inputPath,
          outputPath,
          preset,
          targetFps,
          onProgress: emitProgress
        });

        job.status = 'completed';
        job.progress = 100;
        job.message = 'Optimasi video selesai.';
        job.completedAt = Date.now();
        job.before = result.before;
        job.after = result.after;

        logger.logSuccess('optimizer', 'job_completed', `Video optimization #${jobId} completed (${preset})`, {
          userId,
          details: { jobId, preset, before: result.before, after: result.after }
        });

        if (io) {
          io.to(`user:${userId}`).emit('optimizer:complete', {
            jobId,
            outputFileName: outName,
            before: result.before,
            after: result.after
          });
        }
      } catch (err) {
        console.error(`[optimizer job ${jobId} failed]`, err);
        job.status = 'failed';
        job.error = err.message;
        job.message = 'Optimasi gagal: ' + err.message;
        job.completedAt = Date.now();

        logger.logError('optimizer', 'job_failed', `Video optimization #${jobId} failed: ${err.message}`, {
          userId,
          details: { jobId, preset, error: err.message }
        });

        if (io) {
          io.to(`user:${userId}`).emit('optimizer:failed', {
            jobId,
            error: err.message
          });
        }
      }
    })();

  } catch (error) {
    console.error('[optimizer:process error]', error);
    return res.status(500).json({ error: 'Gagal memulai pemrosesan: ' + error.message });
  }
});

/**
 * GET /api/optimizer/status/:jobId
 * Check live status & telemetry of a job
 */
router.get('/status/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Job ID tidak ditemukan atau telah kedaluwarsa.' });
  }

  res.json({
    success: true,
    job: {
      id: job.id,
      status: job.status,
      progress: job.progress,
      speed: job.speed,
      message: job.message,
      preset: job.preset,
      createdAt: job.createdAt,
      completedAt: job.completedAt,
      outputFileName: job.status === 'completed' ? path.basename(job.outputPath) : null,
      before: job.before,
      after: job.after,
      error: job.error
    }
  });
});

/**
 * GET /api/optimizer/download/:jobId
 * Download deliverable file
 */
router.get('/download/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job || job.status !== 'completed' || !fs.existsSync(job.outputPath)) {
    return res.status(404).json({ error: 'Berkas hasil optimasi tidak ditemukan atau belum selesai.' });
  }

  const fileName = path.basename(job.outputPath);
  res.download(job.outputPath, fileName);
});

/**
 * POST /api/optimizer/save-to-assets/:jobId
 * Copy deliverable into permanent library and register in tasks table
 */
router.post('/save-to-assets/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job || job.status !== 'completed' || !fs.existsSync(job.outputPath)) {
    return res.status(404).json({ error: 'Berkas tidak ditemukan.' });
  }

  try {
    const userId = req.user?.id || 1;
    const finalDir = assetDirForUser('videos', userId);
    const targetName = 'opt_' + path.basename(job.outputPath);
    const targetPath = path.join(finalDir, targetName);

    fs.copyFileSync(job.outputPath, targetPath);

    // Register as a task so it appears in tasks dashboard and can be published to YouTube
    const title = 'Optimized - ' + path.basename(job.inputPath, path.extname(job.inputPath));
    const info = db.prepare(`
      INSERT INTO tasks (kind, source_path, rendered_path, status, metadata_title, metadata_mode, user_id, render_options)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'upload',
      targetPath,
      targetPath,
      'rendered',
      title,
      'manual',
      userId,
      JSON.stringify({ optimize_bypass: true, preset: job.preset })
    );

    res.json({
      success: true,
      message: 'Video berhasil disimpan ke Pustaka Aset & Tugas.',
      taskId: info.lastInsertRowid,
      assetPath: targetPath
    });
  } catch (err) {
    console.error('[optimizer:save-to-assets error]', err);
    res.status(500).json({ error: 'Gagal menyimpan ke aset: ' + err.message });
  }
});

module.exports = router;
