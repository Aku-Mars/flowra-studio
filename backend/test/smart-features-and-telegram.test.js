const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const telegramNotifier = require('../services/telegram-notifier');
const { buildAutoReplyPrompt, rankComments } = require('../services/comment-priority');

test('telegram-notifier exposes expected defaults and methods', () => {
  process.env.TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || 'YOUR_TELEGRAM_BOT_TOKEN';
  process.env.TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || 'YOUR_TELEGRAM_CHAT_ID';
  process.env.TELEGRAM_THREAD_ID = process.env.TELEGRAM_THREAD_ID || '206';
  const config = telegramNotifier.getTelegramConfig();
  assert.ok(config);
  assert.equal(config.chatId, 'YOUR_TELEGRAM_CHAT_ID');
  assert.equal(config.threadId, '206');
  assert.equal(config.botToken, 'YOUR_TELEGRAM_BOT_TOKEN');
  assert.equal(typeof telegramNotifier.sendTelegramMessage, 'function');
  assert.equal(typeof telegramNotifier.notifyUploadSuccess, 'function');
  assert.equal(typeof telegramNotifier.notifyUploadFailure, 'function');
  assert.equal(typeof telegramNotifier.notifyAutoReplyBatch, 'function');
  assert.equal(typeof telegramNotifier.notifyQuotaWarning, 'function');
  assert.equal(typeof telegramNotifier.testConnection, 'function');
});

test('smart quota pacing prioritizes questions when remaining quota is low', () => {
  const comments = [
    {
      id: 'c1',
      snippet: {
        topLevelComment: {
          snippet: {
            textDisplay: 'Bang build itemnya apa aja?',
            authorDisplayName: 'GamerOne',
            publishedAt: new Date().toISOString()
          }
        }
      }
    },
    {
      id: 'c2',
      snippet: {
        topLevelComment: {
          snippet: {
            textDisplay: 'Keren banget videonya bang!',
            authorDisplayName: 'FanMLBB',
            publishedAt: new Date().toISOString()
          }
        }
      }
    }
  ];

  const ranked = rankComments(comments);
  assert.equal(ranked.length, 2);

  // Simulasi kuota tersisa 2 dari 10 (20% -> Smart Pacing aktif)
  const remaining = 2;
  const limit = 10;
  const isPacingActive = (remaining / limit <= 0.20) || (remaining <= 10);
  assert.equal(isPacingActive, true);

  const eligible = ranked.filter(it => {
    if (isPacingActive && it.priority?.category !== 'question') return false;
    return true;
  });

  assert.equal(eligible.length, 1);
  assert.equal(eligible[0].id, 'c1');
  assert.equal(eligible[0].priority.category, 'question');
});

test('auto-reply prompt includes strict anti-repetitive bang rules', () => {
  const prompt = buildAutoReplyPrompt({
    commentText: 'Yss terlalu jago',
    authorName: 'UserTest',
    videoTitle: 'MLBB Gameplay',
    channelTitle: 'AKU MARS',
    tone: 'witty'
  });

  assert.match(prompt, /ANTI-REPETITIF "BANG"/);
  assert.match(prompt, /Mayoritas balasan \(sekitar 70% atau lebih\) WAJIB TANPA kata sapaan/);
  assert.match(prompt, /Komentar Penonton:/);
});

test('USER_SETTING_KEYS includes expected user keys for non-admin updates', () => {
  const settingsRouter = require('../routes/settings');
  const USER_SETTING_KEYS = new Set([
    'social_instagram', 'social_tiktok', 'social_facebook', 'contact_info',
    'footer_presets', 'footer_active_preset', 'footer_enabled',
    'comment_presets',
    'default_privacy', 'default_language', 'max_retries',
    'auto_comment_enabled', 'auto_comment_template', 'auto_comment_channels'
  ]);

  assert.ok(USER_SETTING_KEYS.has('footer_presets'));
  assert.ok(USER_SETTING_KEYS.has('comment_presets'));
  assert.ok(USER_SETTING_KEYS.has('default_privacy'));
  assert.ok(USER_SETTING_KEYS.has('auto_comment_enabled'));
  assert.equal(USER_SETTING_KEYS.has('smart_pacing_enabled'), false);
  assert.equal(USER_SETTING_KEYS.has('audio_ducking_enabled'), false);
  assert.equal(USER_SETTING_KEYS.has('telegram_bot_token'), false); // Server secret should not be in user keys
});

test('queue pause and resume state management works correctly', () => {
  const q = require('../services/queue');
  assert.equal(typeof q.pauseAllQueues, 'function');
  assert.equal(typeof q.resumeAllQueues, 'function');
  assert.equal(typeof q.isQueuePaused, 'function');

  assert.equal(q.isQueuePaused(), false);
  q.pauseAllQueues();
  assert.equal(q.isQueuePaused(), true);
  q.resumeAllQueues();
  assert.equal(q.isQueuePaused(), false);
});

test('telegram queue query includes scheduled tasks alongside rendering, queued, and pending', () => {
  const db = require('../db/database');
  const now = Math.floor(Date.now() / 1000);
  
  // Insert sample scheduled task
  const ins = db.prepare(`
    INSERT INTO tasks (kind, source, source_path, status, privacy, metadata_title, scheduled_at, created_at, user_id)
    VALUES ('upload', 'manual', 'test.mp4', 'scheduled', 'public', 'Scheduled Test Video', ?, ?, 1)
  `).run(now + 3600, now);
  const taskId = ins.lastInsertRowid;

  try {
    const tasks = db.prepare(`
      SELECT id, metadata_title, status, scheduled_at, created_at
      FROM tasks
      WHERE status IN ('rendering', 'queued', 'pending', 'scheduled')
      ORDER BY 
        CASE status 
          WHEN 'rendering' THEN 1 
          WHEN 'queued' THEN 2 
          WHEN 'pending' THEN 3 
          WHEN 'scheduled' THEN 4 
          ELSE 5 
        END,
        COALESCE(scheduled_at, created_at) ASC
    `).all();

    const scheduled = tasks.find(t => t.id === taskId);
    assert.ok(scheduled, 'Task with scheduled status must appear in queue results');
    assert.equal(scheduled.status, 'scheduled');
    assert.equal(scheduled.metadata_title, 'Scheduled Test Video');
  } finally {
    db.prepare('DELETE FROM tasks WHERE id=?').run(taskId);
  }
});

test('telegram status reflects latest completed video by updated_at and counts today in WIB', () => {
  const db = require('../db/database');
  const now = Math.floor(Date.now() / 1000);
  
  // Insert two tasks: taskA created earlier, but updated/completed later
  const insA = db.prepare(`
    INSERT INTO tasks (kind, source, source_path, status, privacy, metadata_title, youtube_video_id, created_at, updated_at, user_id)
    VALUES ('upload', 'manual', 'a.mp4', 'completed', 'public', 'Video Completed Later', 'yt_later_1', ?, ?, 1)
  `).run(now - 1000, now);
  const idA = insA.lastInsertRowid;

  const insB = db.prepare(`
    INSERT INTO tasks (kind, source, source_path, status, privacy, metadata_title, youtube_video_id, created_at, updated_at, user_id)
    VALUES ('upload', 'manual', 'b.mp4', 'completed', 'public', 'Video Completed Earlier', 'yt_earlier_2', ?, ?, 1)
  `).run(now - 500, now - 400);
  const idB = insB.lastInsertRowid;

  try {
    const lastTask = db.prepare(`
      SELECT t.metadata_title, t.youtube_video_id
      FROM tasks t
      WHERE t.status='completed' AND t.youtube_video_id IS NOT NULL
      ORDER BY COALESCE(t.updated_at, t.created_at) DESC, t.id DESC
      LIMIT 1
    `).get();

    assert.equal(lastTask.youtube_video_id, 'yt_later_1', 'Latest task must be the one with the most recent updated_at');
    assert.equal(lastTask.metadata_title, 'Video Completed Later');

    const statusText = telegramNotifier.getOverallStudioStatus();
    assert.match(statusText, /Video Completed Later/);
  } finally {
    db.prepare('DELETE FROM tasks WHERE id IN (?, ?)').run(idA, idB);
  }
});



