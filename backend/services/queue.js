// Queue manager — serial queues untuk render & upload
// Memproses task sesuai urutan, mengelola status & emit progress

const fs = require('fs');
const EventEmitter = require('events');
const db = require('../db/database');
const { renderVideo } = require('./render');
const { uploadVideo } = require('./upload');
const { processHook } = require('./hook-processor');
const { processTikTok } = require('./tiktok-processor');
const webhook = require('./webhook-dispatcher');
const { alert } = require('./operational-alerts');
const logger = require('./logger');
const { createTaskPreview } = require('./asset-retention');

class SerialQueue extends EventEmitter {
  constructor(worker) {
    super();
    this.worker = worker;
    this.tasks = [];
    this.running = false;
    this.paused = false;
  }

  pause() {
    this.paused = true;
  }

  resume() {
    this.paused = false;
    if (!this.running) queueMicrotask(() => this.runNext());
  }

  push(task) {
    this.tasks.push(task);
    if (!this.running && !this.paused) queueMicrotask(() => this.runNext());
  }

  runNext() {
    if (this.paused || this.running || this.tasks.length === 0) return;
    this.running = true;
    const task = this.tasks.shift();
    let settled = false;
    const done = (error, result) => {
      if (settled) return;
      settled = true;
      this.running = false;
      this.emit(error ? 'task_failed' : 'task_finish', task, error || result);
      queueMicrotask(() => this.runNext());
    };
    try {
      Promise.resolve(this.worker(task, done)).catch(done);
    } catch (error) {
      done(error);
    }
  }
}

let io = null;

function setIO(socketIO) { io = socketIO; }
function logActivity(taskId, event, message, level = 'info') {
  let userId = null;
  let task = null;
  if (taskId) {
    try {
      task = db.prepare('SELECT user_id, metadata_title, status FROM tasks WHERE id=?').get(taskId);
      if (task) userId = task.user_id;
    } catch (_) {}
  }
  const category = (event.startsWith('render') || event.includes('render')) ? 'render' :
                   (event.startsWith('upload') || event.includes('upload')) ? 'upload' :
                   (event.startsWith('shorts') || event.startsWith('tiktok')) ? 'tiktok' :
                   event.startsWith('hook') ? 'hook' : 'task';

  logger.logActivity({
    level,
    category,
    action: event,
    message,
    userId,
    taskId,
    details: task ? { title: task.metadata_title, status: task.status } : null
  });
}
function emitForTask(taskId, event, payload) {
  if (!io) return;
  const row = db.prepare('SELECT user_id FROM tasks WHERE id=?').get(taskId);
  if (row?.user_id != null) io.to(`user:${row.user_id}`).emit(event, payload);
}

function channelExists(channelId) {
  return Boolean(channelId && db.prepare('SELECT id FROM channels WHERE id=?').get(Number(channelId)));
}

function notifyChannelMissingAlert(task, error) {
  try {
    const telegram = require('./telegram-notifier');
    telegram.notifyUploadFailure({
      videoTitle: task?.metadata_title || 'Video YouTube',
      channelTitle: 'Belum Ada Channel',
      error: error || 'Channel YouTube belum dipilih atau tidak tersedia.'
    }).catch(e => console.warn('[queue] Gagal kirim notif channel kosong Telegram:', e.message));
  } catch (_) {}
}

// Track task yang sedang diproses untuk hindari duplikat
const processing = new Set();

// Queue untuk render
const renderQueue = new SerialQueue(async (task, cb) => {
  try {
    const row = db.prepare('SELECT * FROM tasks WHERE id=?').get(task.id);
    if (!row) throw new Error('Task not found');
    if (row.status === 'completed') return cb(null, { skipped: true });
    if (row.hook_mode && row.hook_mode !== 'none') {
      let audioMissing = false;
      try {
        const ro = JSON.parse(row.render_options || '{}');
        if (!ro.hook_audio_path || !fs.existsSync(ro.hook_audio_path)) {
          audioMissing = true;
        }
      } catch (_) { audioMissing = true; }
      if (row.hook_status !== 'completed' || audioMissing) {
        db.prepare("UPDATE tasks SET hook_status='processing', hook_error=NULL WHERE id=?").run(row.id);
        try {
          await processHook(row);
        } catch (err) {
          db.prepare("UPDATE tasks SET hook_status='failed', hook_error=? WHERE id=?").run(err.message, row.id);
          throw new Error('Hook generation failed: ' + err.message);
        }
      }
    }

      const refreshed = db.prepare('SELECT * FROM tasks WHERE id=?').get(row.id);
      logActivity(row.id, 'render.started', `Starting video render: ${refreshed?.metadata_title || row.metadata_title || 'task #' + row.id}`, 'info');
      const result = await renderVideo(refreshed || row, io);
    cb(null, result);
  } catch (err) {
    cb(err);
  }
});

// Queue untuk upload
const uploadQueue = new SerialQueue(async (task, cb) => {
  try {
    const row = db.prepare('SELECT * FROM tasks WHERE id=?').get(task.id);
    if (!row) throw new Error('Task not found');
    if (row.status === 'completed') return cb(null, { skipped: true });
    if (row.mode === 'render' && row.status !== 'rendered') {
      throw new Error('Task is not yet rendered');
    }

    logActivity(row.id, 'upload.started', `Starting YouTube upload: ${row.metadata_title || 'task #' + row.id}`, 'info');
    const result = await uploadVideo(row, io);
    if (result && result.success === false) {
      throw new Error(result.error || 'Upload failed');
    }
    cb(null, result);
  } catch (err) {
    cb(err);
  }
});

const tiktokQueue = new SerialQueue(async (task, cb) => {
  try {
    const row = db.prepare('SELECT * FROM tasks WHERE id=?').get(task.id);
    if (!row) throw new Error('Task tidak ditemukan');
    db.prepare("UPDATE tasks SET status='rendering', error=NULL WHERE id=?").run(task.id);
    const result = await processTikTok(row, (progress, message) => {
      db.prepare("UPDATE tasks SET progress=?, updated_at=strftime('%s','now') WHERE id=?").run(progress, task.id);
      emitForTask(task.id, 'task:progress', { taskId: task.id, progress, message });
      emitForTask(task.id, 'shorts:progress', { pct: progress, msg: message });
    });
    cb(null, result);
  } catch (err) { cb(err); }
});

function getTaskId(input) {
  if (!input) return null;
  return typeof input === 'object' ? input.id : input;
}

tiktokQueue.on('task_finish', (input, result) => {
  const taskId = getTaskId(input);
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId);
  if (task && (task.rendered_path || task.source_path)) {
    createTaskPreview(taskId, task.rendered_path || task.source_path, task.user_id).catch(() => {});
  }
  logActivity(taskId, 'shorts.completed', `TikTok Shorts processing completed: ${task?.metadata_title || 'video'}`, 'success');
  emitForTask(taskId, 'task:done', { taskId, title: task?.metadata_title });
  if (task) webhook.dispatch('shorts.completed', { task_id: taskId, title: task.metadata_title, hook_text: result?.hookText, author: result?.author }, task.user_id);
  processing.delete(taskId);
  if (task && task.status === 'queued') {
    processTask(taskId);
  }
});
tiktokQueue.on('task_failed', (input, err) => {
  const taskId = getTaskId(input);
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId);
  db.prepare("UPDATE tasks SET status='failed', error=?, progress=0, hook_status=CASE WHEN hook_status='processing' THEN 'failed' ELSE hook_status END, hook_error=CASE WHEN hook_status='processing' THEN ? ELSE hook_error END WHERE id=?").run(err.message, err.message, taskId);
  logActivity(taskId, 'shorts.failed', `TikTok Shorts processing failed: ${err.message}`, 'error');
  emitForTask(taskId, 'task:failed', { taskId, error: err.message });
  if (task) webhook.dispatch('shorts.failed', { task_id: taskId, error: err.message }, task.user_id);
  alert('shorts-failed', `TikTok Shorts failed on task #${taskId}: ${err.message}`);
  processing.delete(taskId);
});

// Event handlers — global status updates
renderQueue.on('task_failed', (input, err) => {
  const taskId = getTaskId(input);
  db.prepare('UPDATE tasks SET status=?, error=? WHERE id=?').run('render_failed', err.message, taskId);
  logActivity(taskId, 'render.failed', `Render failed: ${err.message}`, 'error');
  emitForTask(taskId, 'task:failed', { taskId, error: err.message });
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId);
  if (task) webhook.dispatch('task.failed', { task_id: task.id, title: task.metadata_title, error: err.message, status: task.status }, task.user_id);
  alert('render-failed', `Render failed on task #${taskId}: ${err.message}`);
  processing.delete(taskId);
});
renderQueue.on('task_finish', (input) => {
  const taskId = getTaskId(input);
  const task = db.prepare('SELECT id, user_id, source_path, rendered_path, metadata_title FROM tasks WHERE id=?').get(taskId);
  if (task && (task.rendered_path || task.source_path)) {
    createTaskPreview(taskId, task.rendered_path || task.source_path, task.user_id).catch(() => {});
  }
  logActivity(taskId, 'render.completed', `Render completed: ${task?.metadata_title || 'video'}`, 'success');
  emitForTask(taskId, 'render:done', { taskId });
});

uploadQueue.on('task_failed', (input, err) => {
  const taskId = getTaskId(input);
  try {
    const row = db.prepare('SELECT status FROM tasks WHERE id=?').get(taskId);
    if (row && row.status !== 'completed') {
      db.prepare("UPDATE tasks SET status='failed', error=?, updated_at=strftime('%s','now') WHERE id=?")
        .run(err.message, taskId);
    }
  } catch (e) {
    console.error('[queue] Gagal update status task gagal:', e.message);
  }
  logActivity(taskId, 'upload.failed', `Upload failed: ${err.message}`, 'error');
  emitForTask(taskId, 'task:failed', { taskId, error: err.message });
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId);
  if (task) {
    webhook.dispatch('task.failed', { task_id: task.id, title: task.metadata_title, error: err.message, status: task.status }, task.user_id);
    try {
      const telegram = require('./telegram-notifier');
      const channel = task.channel_id ? db.prepare('SELECT title FROM channels WHERE id=?').get(task.channel_id) : null;
      telegram.notifyUploadFailure({
        videoTitle: task.metadata_title,
        channelTitle: channel?.title || 'YouTube Channel',
        error: err.message
      }).catch(e => console.warn('[queue] Gagal kirim notif gagal upload Telegram:', e.message));
    } catch (_) {}
  }
  processing.delete(taskId);
});
uploadQueue.on('task_finish', (input, output) => {
  const taskId = getTaskId(input);
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId);
  logActivity(taskId, 'upload.completed', `Upload completed: ${task?.metadata_title || 'video'}`, 'success');
  emitForTask(taskId, 'task:done', { taskId, title: task?.metadata_title });
  if (task) {
    webhook.dispatch('task.completed', { task_id: task.id, title: task.metadata_title, youtube_video_id: task.youtube_video_id, status: 'completed' }, task.user_id);
    
    // 1. Notifikasi Sukses Telegram (Mars Assistant)
    try {
      const telegram = require('./telegram-notifier');
      const channel = task.channel_id ? db.prepare('SELECT title FROM channels WHERE id=?').get(task.channel_id) : null;
      telegram.notifyUploadSuccess({
        videoTitle: task.metadata_title,
        youtubeVideoId: task.youtube_video_id,
        channelTitle: channel?.title || 'YouTube Channel',
        privacy: task.privacy || 'public',
        isShorts: task.source === 'tiktok' || (task.hook_mode && task.hook_mode !== 'none'),
        autoComment: output?.autoComment || null
      }).catch(e => console.warn('[queue] Gagal kirim notif upload Telegram:', e.message));
    } catch (_) {}
  }
  processing.delete(taskId);
});

// Tambah task ke queue render
function pushRender(taskId) {
  renderQueue.push({ id: taskId });
}

// Tambah task ke queue upload
function pushUpload(taskId) {
  processing.delete(taskId);
  uploadQueue.push({ id: taskId });
}

// Proses task berdasarkan mode
function processTask(taskId) {
  const row = db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId);
  if (!row) return;
  if (row.status === 'completed')
    return;
  if (processing.has(taskId)) {
    if (['queued', 'scheduled', 'pending', 'failed', 'render_failed'].includes(row.status)) {
      processing.delete(taskId);
    } else {
      return;
    }
  }
  processing.add(taskId);

  const isUrl = Boolean(row.source_path && (row.source_path.startsWith('http://') || row.source_path.startsWith('https://')));

  if (row.source === 'tiktok' && isUrl) {
    if (row.rendered_path && fs.existsSync(row.rendered_path)) {
      if (row.channel_id && channelExists(row.channel_id)) {
        logActivity(taskId, 'upload.started', `Starting upload for rendered TikTok Shorts: ${row.metadata_title || 'video'}`);
        pushUpload(taskId);
      } else {
        const error = row.channel_id
          ? 'Channel task sudah tidak tersedia. Pilih channel baru sebelum upload.'
          : 'Channel YouTube belum dipilih. Silakan pilih channel pada task ini di Flowra Studio sebelum upload.';
        db.prepare("UPDATE tasks SET status='failed', error=?, progress=0, updated_at=strftime('%s','now') WHERE id=?").run(error, taskId);
        emitForTask(taskId, 'task:failed', { taskId, error });
        notifyChannelMissingAlert(row, error);
        processing.delete(taskId);
      }
      return;
    }
    db.prepare("UPDATE tasks SET status='rendering', error=NULL, updated_at=strftime('%s','now') WHERE id=?").run(taskId);
    logActivity(taskId, 'shorts.started', `Processing TikTok Shorts: ${row.metadata_title || 'video'}`);
    tiktokQueue.push({ id: taskId });
  } else if (row.source !== 'tiktok' && (row.mode === 'render' || (row.hook_mode && row.hook_mode !== 'none'))) {
    if (row.status === 'rendered') {
      if (row.channel_id && channelExists(row.channel_id)) {
        pushUpload(taskId);
      } else {
        const error = row.channel_id
          ? 'Channel task sudah tidak tersedia. Pilih channel baru sebelum upload.'
          : 'Channel task belum dipilih. Silakan pilih channel pada task ini di Flowra Studio sebelum upload.';
        db.prepare("UPDATE tasks SET status='failed', error=?, progress=0, updated_at=strftime('%s','now') WHERE id=?").run(error, taskId);
        emitForTask(taskId, 'task:failed', { taskId, error });
        notifyChannelMissingAlert(row, error);
        processing.delete(taskId);
      }
    } else {
      db.prepare("UPDATE tasks SET status='rendering', error=NULL, updated_at=strftime('%s','now') WHERE id=?").run(taskId);
      logActivity(taskId, 'render.started', `Starting render: ${row.metadata_title || 'video'}`);
      pushRender(taskId);
      const finishHandler = (input) => {
        if (getTaskId(input) === taskId) {
          renderQueue.removeListener('task_finish', finishHandler);
          renderQueue.removeListener('task_failed', failHandler);
          const updated = db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId);
          if (updated && updated.status === 'rendered') {
            if (updated.channel_id && channelExists(updated.channel_id)) {
              pushUpload(taskId);
            } else {
              const error = updated.channel_id
                ? 'Channel task sudah tidak tersedia. Pilih channel baru sebelum upload.'
                : 'Channel task belum dipilih. Silakan pilih channel pada task ini di Flowra Studio sebelum upload.';
              db.prepare("UPDATE tasks SET status='failed', error=?, progress=0, updated_at=strftime('%s','now') WHERE id=?").run(error, taskId);
              emitForTask(taskId, 'task:failed', { taskId, error });
              notifyChannelMissingAlert(updated, error);
              processing.delete(taskId);
            }
          } else {
            processing.delete(taskId);
          }
        }
      };
      const failHandler = (input) => {
        if (getTaskId(input) === taskId) {
          renderQueue.removeListener('task_finish', finishHandler);
          renderQueue.removeListener('task_failed', failHandler);
          processing.delete(taskId);
        }
      };
      renderQueue.on('task_finish', finishHandler);
      renderQueue.on('task_failed', failHandler);
    }
  } else if (row.channel_id && channelExists(row.channel_id)) {
    logActivity(taskId, 'upload.started', `Starting upload: ${row.metadata_title || 'video'}`);
    pushUpload(taskId);
  } else {
    const error = row.channel_id
      ? 'Channel task sudah tidak tersedia. Pilih channel baru sebelum upload.'
      : 'Channel YouTube belum dipilih. Silakan pilih channel pada task ini di Flowra Studio sebelum upload.';
    db.prepare("UPDATE tasks SET status='failed', error=?, progress=0, updated_at=strftime('%s','now') WHERE id=?").run(error, taskId);
    emitForTask(taskId, 'task:failed', { taskId, error });
    logActivity(taskId, 'upload.failed', error, 'error');
    notifyChannelMissingAlert(row, error);
    processing.delete(taskId);
  }
}

// Ambil semua task yang queued untuk diproses saat server start
function startPending() {
  const renderedRenderMode = db.prepare("SELECT * FROM tasks WHERE status='rendered' AND mode='render'").all();
  renderedRenderMode.forEach(t => {
    if (t.channel_id && channelExists(t.channel_id)) pushUpload(t.id);
  });

  db.prepare("UPDATE tasks SET status='queued', progress=0 WHERE status IN ('uploading','rendering')").run();

  const queued = db.prepare("SELECT id FROM tasks WHERE status='queued' ORDER BY sort_order ASC, id ASC").all();
  queued.forEach(t => processTask(t.id));
}

function pauseAllQueues() {
  renderQueue.pause();
  uploadQueue.pause();
  tiktokQueue.pause();
  return true;
}

function resumeAllQueues() {
  renderQueue.resume();
  uploadQueue.resume();
  tiktokQueue.resume();
  return true;
}

function isQueuePaused() {
  return Boolean(renderQueue.paused || uploadQueue.paused || tiktokQueue.paused);
}

module.exports = {
  setIO,
  pushRender,
  pushUpload,
  processTask,
  startPending,
  renderQueue,
  uploadQueue,
  tiktokQueue,
  pauseAllQueues,
  resumeAllQueues,
  isQueuePaused
};
