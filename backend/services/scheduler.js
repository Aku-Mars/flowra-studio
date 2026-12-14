// Scheduler — node-cron + smart distribute logic
// Auto-distribute tanggal upload untuk batch video

const cron = require('node-cron');
const { google } = require('googleapis');
const db = require('../db/database');
const queue = require('./queue');
const logger = require('./logger');
const youtubeAuth = require('./youtube-auth');
const { recordQuotaUsage } = require('./quota-monitor');

const activeJobs = new Map();

// ===== Smart Schedule: distribute tanggal =====

// Hitung tanggal berikutnya berdasarkan interval
function getNextDate(current, intervalType, intervalValue) {
  const d = new Date(current);
  switch (intervalType) {
    case 'daily':
      d.setUTCDate(d.getUTCDate() + (intervalValue || 1));
      break;
    case 'twice_daily':
    case 'thrice_daily':
      break;
    case 'weekly':
      d.setUTCDate(d.getUTCDate() + 7 * (intervalValue || 1));
      break;
    case 'custom':
      d.setUTCDate(d.getUTCDate() + (intervalValue || 1));
      break;
    case 'weekly_preset':
      d.setUTCDate(d.getUTCDate() + 1);
      break;
  }
  return d;
}

// Preset hari mingguan (Senin-Rabu-Jumat, dll)
const WEEKLY_PRESETS = {
  'mon_wed_fri': [1, 3, 5],
  'tue_thu': [2, 4],
  'weekdays': [1, 2, 3, 4, 5],
  'weekend': [0, 6]
};

// Generate jadwal untuk list task dalam batch
function generateSchedule(tasks, config) {
  const {
    startDate,
    uploadTime,
    intervalType = 'daily',
    intervalValue = 1,
    slots = null,
    skipWeekend = false,
    skipDates = []
  } = config;

  const schedule = [];
  
  const parts = (startDate || new Date().toISOString().split('T')[0]).split('-');
  const y = parseInt(parts[0], 10);
  const m_val = parseInt(parts[1], 10);
  const d_val = parseInt(parts[2], 10);
  
  let currentDate = new Date(Date.UTC(y, m_val - 1, d_val));

  const skipSet = new Set((skipDates || []).map(d => {
    const p = d.split('-');
    return new Date(Date.UTC(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10))).toUTCString();
  }));

  let slotTimes;
  if (slots) {
    if (Array.isArray(slots)) {
      slotTimes = slots;
    } else {
      try { slotTimes = JSON.parse(slots); } catch (e) { slotTimes = [uploadTime || '15:00']; }
    }
  } else {
    slotTimes = [uploadTime || '15:00'];
  }
  let slotIndex = 0;

  for (let i = 0; i < tasks.length; i++) {
    while (skipWeekend && (currentDate.getUTCDay() === 0 || currentDate.getUTCDay() === 6)) {
      currentDate.setUTCDate(currentDate.getUTCDate() + 1);
    }
    while (skipSet.has(currentDate.toUTCString())) {
      currentDate.setUTCDate(currentDate.getUTCDate() + 1);
    }

    if (intervalType === 'weekly_preset') {
      const allowedDays = WEEKLY_PRESETS[intervalValue] || WEEKLY_PRESETS['mon_wed_fri'];
      while (!allowedDays.includes(currentDate.getUTCDay())) {
        currentDate.setUTCDate(currentDate.getUTCDate() + 1);
      }
    }

    const slotTime = slotTimes[slotIndex % slotTimes.length];
    const [h, m] = slotTime.split(':').map(Number);
    
    const yy = currentDate.getUTCFullYear();
    const mm = String(currentDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(currentDate.getUTCDate()).padStart(2, '0');
    const hh = String(h).padStart(2, '0');
    const min = String(m).padStart(2, '0');
    
    const isoStr = `${yy}-${mm}-${dd}T${hh}:${min}:00+07:00`;
    const scheduledDate = new Date(isoStr);

    schedule.push({
      taskId: tasks[i].id,
      scheduledAt: Math.floor(scheduledDate.getTime() / 1000),
      dateStr: scheduledDate.toISOString()
    });

    slotIndex++;
    if (slotIndex >= slotTimes.length) {
      slotIndex = 0;
      if (intervalType !== 'twice_daily' && intervalType !== 'thrice_daily') {
        currentDate = getNextDate(currentDate, intervalType, intervalValue);
      } else {
        currentDate.setUTCDate(currentDate.getUTCDate() + 1);
      }
    }
  }

  return schedule;
}

// Terapkan jadwal ke task di DB
// Hanya task yang belum selesai (bukan completed/failed) yang dijadwalkan ulang
function applySchedule(batchId, config, userId = null) {
  const tasks = userId
    ? db.prepare("SELECT * FROM tasks WHERE batch_id=? AND user_id=? AND status NOT IN ('completed') ORDER BY sort_order ASC, id ASC").all(batchId, userId)
    : db.prepare("SELECT * FROM tasks WHERE batch_id=? AND status NOT IN ('completed') ORDER BY sort_order ASC, id ASC").all(batchId);
  if (tasks.length === 0) return [];

  // Validasi ketat: Seluruh video dalam batch wajib memiliki channel sebelum dijadwalkan
  const unassigned = tasks.filter(t => !t.channel_id || !db.prepare('SELECT id FROM channels WHERE id=?').get(Number(t.channel_id)));
  if (unassigned.length > 0) {
    throw new Error(`Terdapat ${unassigned.length} video yang belum memiliki channel YouTube yang valid. Silakan tentukan channel untuk semua video sebelum menjadwalkan upload.`);
  }

  const schedule = generateSchedule(tasks, config);

  const update = userId
    ? db.prepare("UPDATE tasks SET scheduled_at=?, status='scheduled', error=NULL WHERE id=? AND user_id=?")
    : db.prepare("UPDATE tasks SET scheduled_at=?, status='scheduled', error=NULL WHERE id=?");
  const tx = db.transaction(() => {
    for (const s of schedule) {
      if (userId) update.run(s.scheduledAt, s.taskId, userId);
      else update.run(s.scheduledAt, s.taskId);
    }
  });
  tx();

  db.prepare(`INSERT INTO schedule_config (batch_id, mode, start_date, upload_time, interval_type, interval_value, slots, skip_weekend, skip_dates)
              VALUES (?, 'smart', ?, ?, ?, ?, ?, ?, ?)`).run(
    batchId, config.startDate, config.uploadTime, config.intervalType,
    config.intervalValue || null, config.slots ? JSON.stringify(config.slots) : null,
    config.skipWeekend ? 1 : 0, config.skipDates ? JSON.stringify(config.skipDates) : null
  );

  logger.logInfo('scheduler', 'apply_schedule', `Schedule for batch #${batchId} applied successfully (${schedule.length} videos)`, {
    userId,
    details: { batchId, totalTasks: schedule.length, startDate: config.startDate, uploadTime: config.uploadTime, intervalType: config.intervalType }
  });

  return schedule;
}

// ===== Cron: cek task yang sudah waktunya di-upload =====
function startScheduler() {
  const job = cron.schedule('* * * * *', () => {
    const now = Math.floor(Date.now() / 1000);
    const due = db.prepare(`SELECT * FROM tasks
                            WHERE status='scheduled' AND scheduled_at <= ?
                            ORDER BY scheduled_at ASC`).all(now);
    if (due.length > 0) {
      logger.logInfo('scheduler', 'queue_due_tasks', `Cron scheduler activated ${due.length} scheduled task(s) for processing`, {
        details: { count: due.length, taskIds: due.map(d => d.id) }
      });
    }
    due.forEach(t => {
      db.prepare('UPDATE tasks SET status=? WHERE id=?').run('queued', t.id);
      queue.processTask(t.id);
    });
  });
  activeJobs.set('scheduler', job);
  console.log('[scheduler] Cron aktif — cek task tiap menit');

  // Auto-Reply Worker: Cek & balas komentar tiap 1 jam (:05)
  const autoReplyJob = cron.schedule('5 * * * *', () => {
    try {
      const { runAutoReplyWorker } = require('./auto-reply');
      runAutoReplyWorker();
    } catch (err) {
      console.error('[scheduler] Auto-reply worker trigger error:', err.message);
    }
  });
  activeJobs.set('autoReply', autoReplyJob);
  console.log('[scheduler] Cron aktif — auto-reply komentar tiap 1 jam (:05)');

  // Knowledge & Meta Sync: Riset & update otomatis patch/meta game tiap 5 hari pukul 04:00 WIB
  const knowledgeJob = cron.schedule('0 4 */5 * *', () => {
    try {
      const { syncAllKnowledgeProfiles } = require('./knowledge-engine');
      syncAllKnowledgeProfiles();
    } catch (err) {
      console.error('[scheduler] Knowledge sync cron trigger error:', err.message);
    }
  });
  activeJobs.set('knowledgeSync', knowledgeJob);
  console.log('[scheduler] Cron aktif — sinkronisasi riset meta game tiap 5 hari (04:00 WIB)');

  // Deferred Auto-Comment Executor: Cek video terjadwal yang sudah tayang (public) tiap 5 menit
  const deferredCommentJob = cron.schedule('*/5 * * * *', () => {
    processDeferredAutoComments().catch(err => {
      console.error('[scheduler] Deferred auto-comment error:', err.message);
    });
  });
  activeJobs.set('deferredAutoComments', deferredCommentJob);
  console.log('[scheduler] Cron aktif — eksekutor komentar tertunda tiap 5 menit');
}

let _deferredCommentRunning = false;
async function processDeferredAutoComments() {
  if (_deferredCommentRunning) return;
  _deferredCommentRunning = true;
  try {
    const rows = db.prepare(`
      SELECT id, channel_id, youtube_video_id, render_options
      FROM tasks
      WHERE status = 'completed'
        AND youtube_video_id IS NOT NULL
        AND render_options LIKE '%pending_auto_comment%'
      ORDER BY id ASC
      LIMIT 15
    `).all();

    const nowMs = Date.now();
    for (const row of rows) {
      let opts = {};
      try {
        opts = JSON.parse(row.render_options || '{}');
      } catch (_) {
        continue;
      }
      const pendingText = typeof opts.pending_auto_comment === 'string' ? opts.pending_auto_comment.trim() : '';
      if (!pendingText) continue;

      if (opts.pending_publish_at) {
        const pubMs = Date.parse(opts.pending_publish_at);
        if (!isNaN(pubMs) && nowMs < pubMs + 60000) {
          continue; // Belum melewati jadwal tayang
        }
      }

      try {
        const auth = await youtubeAuth.getClientForChannel(row.channel_id);
        const yt = google.youtube({ version: 'v3', auth });
        const vidRes = await yt.videos.list({ part: 'status', id: String(row.youtube_video_id) });
        recordQuotaUsage(row.channel_id, 1, 'videos.list', 'youtube_queries');
        const vidItem = vidRes.data?.items?.[0];

        if (!vidItem) {
          // Video tidak ditemukan / sudah dihapus — bersihkan agar tidak loop
          delete opts.pending_auto_comment;
          delete opts.pending_publish_at;
          db.prepare('UPDATE tasks SET render_options = ? WHERE id = ?').run(JSON.stringify(opts), row.id);
          continue;
        }

        if (vidItem.status?.privacyStatus === 'private') {
          continue; // Masih private/terjadwal
        }

        const commentRes = await yt.commentThreads.insert({
          part: 'snippet',
          requestBody: {
            snippet: {
              videoId: String(row.youtube_video_id),
              topLevelComment: { snippet: { textOriginal: pendingText } }
            }
          }
        });
        recordQuotaUsage(row.channel_id, 50, 'commentThreads.insert', 'youtube_queries');
        delete opts.pending_auto_comment;
        delete opts.pending_publish_at;
        opts.deferred_comment_id = commentRes.data?.id || null;
        db.prepare('UPDATE tasks SET render_options = ? WHERE id = ?').run(JSON.stringify(opts), row.id);
        console.log(`[scheduler] Deferred auto-comment posted for task #${row.id} (${row.youtube_video_id})`);
      } catch (err) {
        console.warn(`[scheduler] Deferred auto-comment failed for task #${row.id}:`, err.message);
      }
    }
  } finally {
    _deferredCommentRunning = false;
  }
}

function stopScheduler() {
  activeJobs.forEach(j => j.stop());
  activeJobs.clear();
}

module.exports = {
  generateSchedule,
  applySchedule,
  startScheduler,
  stopScheduler,
  WEEKLY_PRESETS
};
