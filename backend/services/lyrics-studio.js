// =============================================================================
// Lyrics Video Studio -- asynchronous renderer orchestration and queue handoff
// =============================================================================
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const db = require('../db/database');
const queue = require('./queue');
const { assetDirForUser } = require('./asset-paths');
const { releaseLyricsVideo } = require('../middleware/planCheck');
const logger = require('./logger');

// -----------------------------------------------------------------------------
// Runtime job state
// -----------------------------------------------------------------------------
const jobs = new Map();
let io = null;
const pendingJobs = [];
const runningJobs = new Set();
const MAX_CONCURRENT_RENDERS = Math.max(1, Number(process.env.FLOWRA_LYRICS_MAX_CONCURRENT || 1));
const MAX_USER_CONCURRENT_RENDERS = Math.max(1, Number(process.env.FLOWRA_LYRICS_MAX_PER_USER || 1));
const MAX_RENDER_MS = Math.max(60_000, Number(process.env.FLOWRA_LYRICS_TIMEOUT_MS || 2 * 60 * 60 * 1000));

function persistJob(job) {
  db.prepare(`INSERT INTO lyrics_jobs
    (id, user_id, input_path, status, progress, status_code, error, task_ids, output_paths, reservation_count, logs, render_options, exit_code, duration_ms, output_bytes, started_at, finished_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET status=excluded.status, progress=excluded.progress, status_code=excluded.status_code,
      error=excluded.error, task_ids=excluded.task_ids, output_paths=excluded.output_paths,
      reservation_count=excluded.reservation_count, logs=excluded.logs, render_options=excluded.render_options, exit_code=excluded.exit_code,
      duration_ms=excluded.duration_ms, output_bytes=excluded.output_bytes, started_at=excluded.started_at, finished_at=excluded.finished_at`)
    .run(job.id, job.userId, job.inputPath, job.status, job.progress || 0, job.statusCode || 'waiting', job.error || null,
      job.taskIds ? JSON.stringify(job.taskIds) : null, job.outputs ? JSON.stringify(job.outputs) : null,
      job.lyricsVideoReserved || 0, JSON.stringify(job.logs || []), JSON.stringify({ query: job.query, mode: job.mode, channelId: job.channelId, scheduledAt: job.scheduledAt, privacy: job.privacy, offset: job.offset, backgroundImage: job.backgroundImage || null }), Number.isInteger(job.exitCode) ? job.exitCode : null,
      job.durationMs || null, job.outputBytes || null, job.startedAt ? Math.floor(job.startedAt / 1000) : null,
      job.finishedAt ? Math.floor(job.finishedAt / 1000) : null);
}

function setIO(socketIO) { io = socketIO; }
function canJoinJob(jobId, userId) { return jobs.get(jobId)?.userId === userId; }
function getJob(jobId, userId) {
  const job = jobs.get(jobId);
  if (job && job.userId === userId) return {
    id: job.id, mode: job.mode, status: job.status, progress: job.progress || 0, statusCode: job.statusCode || 'preparing',
    startedAt: job.startedAt || null, finishedAt: job.finishedAt || null, taskIds: job.taskIds || [], outputPaths: (job.outputs || []).map(output => dataPath(output)), error: job.error || null,
    durationMs: job.durationMs || null, outputBytes: job.outputBytes || null, exitCode: job.exitCode ?? null,
    backgroundImage: job.backgroundImage || null,
    canRetry: Boolean(job.status === 'failed' && job.inputPath && fs.existsSync(job.inputPath))
  };
  const row = db.prepare('SELECT * FROM lyrics_jobs WHERE id=? AND user_id=?').get(jobId, userId);
  if (!row) return null;
  const renderOpts = JSON.parse(row.render_options || '{}');
  return {
    id: row.id, mode: renderOpts.mode || null, status: row.status, progress: row.progress || 0, statusCode: row.status_code || 'preparing',
    startedAt: row.started_at ? row.started_at * 1000 : null,
    finishedAt: row.finished_at ? row.finished_at * 1000 : null, taskIds: JSON.parse(row.task_ids || '[]'), outputPaths: JSON.parse(row.output_paths || '[]').map(output => dataPath(output)), error: row.error || null,
    durationMs: row.duration_ms || null, outputBytes: row.output_bytes || null, exitCode: row.exit_code ?? null,
    backgroundImage: renderOpts.backgroundImage || null,
    canRetry: Boolean(row.status === 'failed' && row.input_path && fs.existsSync(row.input_path))
  };
}
function listJobs(userId, limit = 12) {
  return db.prepare('SELECT id FROM lyrics_jobs WHERE user_id=? ORDER BY created_at DESC LIMIT ?').all(userId, limit).map(row => getJob(row.id, userId));
}
function emit(job, event, payload) {
  if (io) io.to(`job-${job.id}`).emit(event, { jobId: job.id, ...payload });
}

function safeTitle(value) {
  return String(value || 'Lyrics Video').trim().replace(/[\r\n]+/g, ' ').slice(0, 100) || 'Lyrics Video';
}

const STATUS_PROGRESS = {
  starting_generator: 5,
  preparing_audio: 15,
  searching_lyrics: 30,
  lyrics_found: 45,
  preparing_subtitles: 60,
  rendering_video: 75,
  validating_render: 90,
  finalizing_render: 96,
  completed: 100
};

function publicRendererStatus(output) {
  const text = String(output || '');
  if (/mencari lirik|lrc quality|\[lrclib/i.test(text)) return 'searching_lyrics';
  if (/lirik ditemukan|selected:/i.test(text)) return 'lyrics_found';
  if (/menggunakan file audio lokal|\[audio\]|\[local\]|\[metadata\]/i.test(text)) return 'preparing_audio';
  if (/membuat subtitle|\[offset\]|\[overrides\]/i.test(text)) return 'preparing_subtitles';
  if (/membuat video lirik|\[bg\]|\[chorus\]|\[ffmpeg\]/i.test(text)) return 'rendering_video';
  if (/\[validate\]/i.test(text)) return 'validating_render';
  if (/berhasil dirender|selesai memproses/i.test(text)) return 'finalizing_render';
  return null;
}

function createJob({ userId, inputPath, query, mode, channelId, scheduledAt, privacy, offset, backgroundImage }) {
  const id = randomUUID();
  const outputDir = assetDirForUser('videos', userId);
  const job = { id, userId, inputPath, query, mode, channelId, scheduledAt, privacy, offset, backgroundImage: backgroundImage || null, outputDir, status: 'queued', progress: 0, statusCode: 'waiting', logs: [] };
  jobs.set(id, job);
  persistJob(job);
  setTimeout(() => jobs.delete(id), 24 * 60 * 60 * 1000).unref();
  return job;
}

// -----------------------------------------------------------------------------
// Python renderer process
// -----------------------------------------------------------------------------
function startJob(job) {
  if (job.finished || pendingJobs.includes(job) || runningJobs.has(job)) return;
  pendingJobs.push(job);
  persistJob(job);
  drainQueue();
}

function drainQueue() {
  while (runningJobs.size < MAX_CONCURRENT_RENDERS) {
    const index = pendingJobs.findIndex(job => !job.finished && [...runningJobs].filter(item => item.userId === job.userId).length < MAX_USER_CONCURRENT_RENDERS);
    if (index < 0) return;
    const job = pendingJobs.splice(index, 1)[0];
    runningJobs.add(job);
    runJob(job);
  }
}

function runJob(job) {
  const localScript = path.resolve(__dirname, '..', '..', 'renderer', 'generate-lyrics-video.py');
  const script = process.env.FLOWRA_LYRICS_SCRIPT || localScript;
  const python = process.env.FLOWRA_LYRICS_PYTHON || 'python3';
  const before = new Set(fs.readdirSync(job.outputDir));
  const args = [script, job.inputPath, '0', job.mode, '0', '', job.query, job.privacy, 'noflowra', `offset=${job.offset}`];
  if (job.backgroundImage && fs.existsSync(job.backgroundImage)) {
    args.push(`bg_image=${job.backgroundImage}`);
  }
  job.status = 'rendering';
  job.startedAt = Date.now();
  job.progress = 5;
  job.statusCode = 'starting_generator';
  persistJob(job);
  emit(job, 'studio:progress', { progress: job.progress, statusCode: job.statusCode });
  const child = spawn(python, args, {
    env: { ...process.env, LYRICS_OUTPUT_DIR: job.outputDir, LYRICS_SKIP_TELEGRAM: '1' },
    windowsHide: true,
    detached: process.platform !== 'win32'
  });
  job.child = child;
  job.timeout = setTimeout(() => abortProcess(job), MAX_RENDER_MS).unref();
  let progress = 5;
  const receive = (data) => {
    const text = data.toString().trim();
    if (!text) return;
    job.logs.push(text);
    job.logs = job.logs.slice(-100);
    const statusCode = publicRendererStatus(text);
    if (statusCode) {
      const baseProgress = STATUS_PROGRESS[statusCode] || progress;
      if (baseProgress > progress) {
        progress = baseProgress;
      }
      job.statusCode = statusCode;
    } else if (job.statusCode === 'rendering_video' && progress < 88) {
      progress = Math.min(88, progress + 1);
    }
    job.progress = progress;
    persistJob(job);
    emit(job, 'studio:progress', { progress, statusCode: job.statusCode });
  };
  child.stdout.on('data', receive);
  child.stderr.on('data', receive);
  child.on('error', error => {
    console.error('[lyrics-studio] Generator process error:', error.message);
    finishError(job, 'Generator video lirik tidak dapat dijalankan.');
  });
  child.on('close', (code) => {
    clearTimeout(job.timeout);
    runningJobs.delete(job);
    drainQueue();
    if (job.finished) return;
    job.exitCode = code;
    if (code !== 0) return finishError(job, 'Lyrics video render failed. Please check the audio file and retry.');
    const outputs = fs.readdirSync(job.outputDir)
      .filter(name => !before.has(name) && name.toLowerCase().endsWith('.mp4'))
      .map(name => path.join(job.outputDir, name));
    if (!outputs.length) return finishError(job, 'Render finished but output video file was not found.');
    try {
      const taskIds = outputs.map((output, index) => createTask(job, output, index));
      job.finished = true;
      job.status = 'completed';
      job.progress = 100;
      job.statusCode = 'completed';
      job.taskIds = taskIds;
      job.outputs = outputs;
      job.finishedAt = Date.now();
      job.durationMs = job.finishedAt - job.startedAt;
      job.outputBytes = outputs.reduce((total, output) => total + fs.statSync(output).size, 0);
      job.lyricsVideoReserved = 0;
      persistJob(job);
      taskIds.forEach(taskId => {
        const task = db.prepare('SELECT status FROM tasks WHERE id=?').get(taskId);
        if (task?.status === 'queued') queue.processTask(taskId);
      });
      emit(job, 'studio:completed', { progress: job.progress, statusCode: job.statusCode, taskIds, outputPaths: outputs.map(output => dataPath(output)), durationMs: job.durationMs, outputBytes: job.outputBytes });
      if (io) io.to(`user:${job.userId}`).emit('tasks:updated');
      cleanupInput(job);
    } catch (error) {
      console.error('[lyrics-studio] Queue handoff error:', error.message);
      finishError(job, 'Failed to enqueue rendered output into upload queue.');
    }
  });
}

// -----------------------------------------------------------------------------
// Flowra task queue handoff
// -----------------------------------------------------------------------------
function dataPath(output) {
  return '/data/' + path.relative(path.resolve(process.env.FLOWRA_DATA_DIR || path.join(__dirname, '..', '..', 'data')), output).split(path.sep).join('/');
}

function prepareThumbnailForTask(job, output, index) {
  try {
    const thumbDir = assetDirForUser('thumbnails', job.userId);
    const thumbFilename = `thumb_lyrics_${Date.now()}_${index}_${randomUUID().slice(0, 8)}.jpg`;
    const targetThumbPath = path.join(thumbDir, thumbFilename);

    const isOutputShort = path.basename(output).startsWith('short_') || job.mode === 'short';

    // 1. If user selected a custom background/cover image
    if (job.backgroundImage && fs.existsSync(job.backgroundImage)) {
      if (isOutputShort) {
        fs.copyFileSync(job.backgroundImage, targetThumbPath);
        return targetThumbPath;
      } else {
        // Horizontal 16:9: ensure standard YouTube thumbnail dimensions
        const { spawnSync } = require('child_process');
        const res = spawnSync('ffmpeg', [
          '-y', '-i', job.backgroundImage,
          '-vf', 'split[bg][fg];[bg]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,boxblur=20:20[bgblur];[fg]scale=1280:720:force_original_aspect_ratio=decrease[fgscaled];[bgblur][fgscaled]overlay=(W-w)/2:(H-h)/2',
          '-frames:v', '1',
          '-q:v', '2',
          targetThumbPath
        ], { stdio: 'ignore' });
        if (res.status === 0 && fs.existsSync(targetThumbPath) && fs.statSync(targetThumbPath).size > 1000) {
          return targetThumbPath;
        }
        fs.copyFileSync(job.backgroundImage, targetThumbPath);
        return targetThumbPath;
      }
    }

    // 2. Fallback: extract representative frame from rendered video
    if (fs.existsSync(output)) {
      const { spawnSync } = require('child_process');
      const res = spawnSync('ffmpeg', [
        '-y', '-ss', '00:00:03', '-i', output,
        '-frames:v', '1', '-q:v', '2',
        targetThumbPath
      ], { stdio: 'ignore' });
      if (res.status === 0 && fs.existsSync(targetThumbPath) && fs.statSync(targetThumbPath).size > 1000) {
        return targetThumbPath;
      }
    }
  } catch (err) {
    console.error('[lyrics-studio] Failed to prepare thumbnail:', err.message);
  }
  return null;
}

function createTask(job, output, index) {
  const title = safeTitle(job.query);
  const scheduled = job.scheduledAt || null;
  const status = scheduled && scheduled > Math.floor(Date.now() / 1000)
    ? 'scheduled'
    : (job.channelId ? 'queued' : 'pending');
  const suffix = job.mode === 'all' ? (path.basename(output).startsWith('short_') ? ' #Shorts' : '') : '';
  const thumbnailPath = prepareThumbnailForTask(job, output, index);

  const isShort = suffix.includes('Shorts');
  const cleanTitle = title.replace(/[^\w\s-]/gi, '').trim();
  const artistTag = `#${cleanTitle.replace(/\s+/g, '')}`;
  const desc = `🎵 Official synchronized lyrics video for "${title}".\nSing along with crystal clear, line-by-line synchronized lyrics on screen!\n\n──────────────\n🎧 Track Information:\n• Song: ${title}\n• Version: ${isShort ? 'Shorts / Chorus Highlight' : 'Full Song (Synchronized Lyrics)'}\n• Channel: Xymphonys (@Xymphonys)\n──────────────\n\n🔔 Subscribe to @Xymphonys for daily synchronized lyrics videos!\n👍 Leave a like if you enjoyed the song, and comment your favorite line below.\n💬 Have a song request? Let us know in the comments!\n\n──────────────\n⚠️ Copyright & Licensing Disclaimer:\nAll audio, melodies, and lyrics belong exclusively to the original artist and respective copyright holders. This video is created solely for promotional, entertainment, and lyric appreciation purposes under Fair Use guidelines. No copyright infringement is intended.\n\nIf you are the copyright owner and wish for this content to be removed, please contact us directly:\n📧 Contact: contact@example.com\n──────────────\n\n${artistTag} #Lyrics #Xymphonys #Music #SongLyrics #PopHits`;
  const tags = `${title}, ${title} lyrics, lyrics ${title}, song lyrics, lyrics video, full song, sing along, xymphonys, pop music, trending music`;

  const result = db.prepare(`INSERT INTO tasks
    (kind, source, source_path, status, progress, channel_id, mode, metadata_title, metadata_description, metadata_tags, privacy, scheduled_at, user_id, thumbnail_path)
    VALUES ('upload', 'local', ?, ?, 0, ?, 'direct', ?, ?, ?, ?, ?, ?, ?)`)
    .run(output, status, job.channelId || null, `${title}${suffix}`, desc, tags, job.privacy, scheduled, job.userId, thumbnailPath);
  const logMessage = job.channelId ? `Lyrics Video enqueued for upload: ${title}` : `Lyrics Video rendered successfully. Assign a channel before upload: ${title}`;
  logger.logSuccess('studio', 'lyrics.completed', logMessage, {
    taskId: result.lastInsertRowid,
    userId: job.userId,
    details: { jobId: job.id, title, channelId: job.channelId, mode: job.mode }
  });
  return result.lastInsertRowid;
}

function finishError(job, message) {
  if (job.finished) return;
  job.finished = true;
  job.status = 'failed';
  job.progress = 0;
  job.statusCode = 'failed';
  job.error = message;
  if (job.lyricsVideoReserved) {
    releaseLyricsVideo(job.userId, job.lyricsVideoReserved);
    job.lyricsVideoReserved = false;
  }
  job.finishedAt = Date.now();
  job.durationMs = job.startedAt ? job.finishedAt - job.startedAt : null;
  persistJob(job);
  // Keep failed uploads briefly so the user can retry without uploading again.
  if (job.inputIsTemporary) setTimeout(() => cleanupInput(job), 24 * 60 * 60 * 1000).unref();
  logger.logError('studio', 'lyrics.failed', `Lyrics video render failed: ${message}`, {
    userId: job.userId,
    details: { jobId: job.id, query: job.query, error: message }
  });
  emit(job, 'studio:failed', { progress: 0, error: message });
}

function abortProcess(job) {
  if (!job.child || job.child.exitCode !== null) return;
  try {
    if (process.platform === 'win32') require('child_process').spawnSync('taskkill', ['/PID', String(job.child.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-job.child.pid, 'SIGTERM');
  } catch (_) { try { job.child.kill('SIGTERM'); } catch (_) {} }
}

function retryJob(jobId, userId, reservationCount) {
  const row = db.prepare('SELECT * FROM lyrics_jobs WHERE id=? AND user_id=?').get(jobId, userId);
  if (!row || row.status !== 'failed' || !row.input_path || !fs.existsSync(row.input_path)) return null;
  const options = JSON.parse(row.render_options || '{}');
  const job = createJob({
    userId, inputPath: row.input_path, query: options.query, mode: options.mode,
    channelId: options.channelId, scheduledAt: options.scheduledAt, privacy: options.privacy, offset: options.offset,
    backgroundImage: options.backgroundImage
  });
  job.inputIsTemporary = row.input_path.startsWith(require('os').tmpdir());
  job.lyricsVideoReserved = reservationCount;
  persistJob(job);
  setImmediate(() => startJob(job));
  return job;
}

function cancelJob(jobId, userId) {
  const job = jobs.get(jobId);
  if (!job || job.userId !== userId || !['queued', 'rendering'].includes(job.status)) return null;
  const pendingIndex = pendingJobs.indexOf(job);
  if (pendingIndex >= 0) pendingJobs.splice(pendingIndex, 1);
  abortProcess(job);
  finishError(job, 'Render dibatalkan oleh pengguna.');
  return getJob(jobId, userId);
}

function shutdownJobs() {
  for (const job of pendingJobs.splice(0)) finishError(job, 'Render dihentikan karena server dimatikan.');
  for (const job of runningJobs) abortProcess(job);
}

function cleanupInput(job) {
  if (job.inputIsTemporary) fs.unlink(job.inputPath, () => {});
}

function reconcileInterruptedJobs() {
  const interrupted = db.prepare("SELECT * FROM lyrics_jobs WHERE status IN ('queued','rendering')").all();
  for (const row of interrupted) {
    if (row.reservation_count > 0) releaseLyricsVideo(row.user_id, row.reservation_count);
    // Note: Do not unlink row.input_path immediately so the user can retry after server restart.
    db.prepare(`UPDATE lyrics_jobs SET status='failed', progress=0, status_code='failed',
      error=?, reservation_count=0, finished_at=strftime('%s','now') WHERE id=?`)
      .run('Render dihentikan karena server direstart. Silakan jalankan ulang.', row.id);
  }
}

function deleteJob(jobId, userId) {
  const job = jobs.get(jobId);
  if (job && job.userId === userId) {
    if (['queued', 'rendering'].includes(job.status)) cancelJob(jobId, userId);
    jobs.delete(jobId);
  }
  const result = db.prepare('DELETE FROM lyrics_jobs WHERE id=? AND user_id=?').run(jobId, userId);
  return result.changes > 0;
}

function clearJobs(userId) {
  for (const [id, job] of jobs.entries()) {
    if (job.userId === userId && ['failed', 'completed'].includes(job.status)) {
      jobs.delete(id);
    }
  }
  db.prepare("DELETE FROM lyrics_jobs WHERE user_id=? AND status IN ('failed', 'completed')").run(userId);
}

module.exports = { setIO, canJoinJob, getJob, listJobs, createJob, startJob, retryJob, cancelJob, deleteJob, clearJobs, shutdownJobs, reconcileInterruptedJobs, createTask };
