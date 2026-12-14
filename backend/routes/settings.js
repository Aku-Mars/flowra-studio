// Routes: Settings (config, FFmpeg path, Gemini key, defaults)
const express = require('express');
const router = express.Router();
const db = require('../db/database');
const render = require('../services/render');
const metadataAI = require('../services/metadata-ai');
const { fetchYouTubeQuota } = require('../services/quota-monitor');
const { deliveryStatus: alertDeliveryStatus } = require('../services/operational-alerts');
const { isAdmin, isSuperAdmin } = require('../middleware/roles');
const { logInfo, logSuccess, logWarn, logError } = require('../services/logger');

const USER_SETTING_KEYS = new Set([
  'social_instagram', 'social_tiktok', 'social_facebook', 'contact_info',
  'footer_presets', 'footer_active_preset', 'footer_enabled',
  'comment_presets',
  'default_privacy', 'default_language', 'max_retries',
  'auto_comment_enabled', 'auto_comment_template', 'auto_comment_channels'
]);
const ADMIN_GLOBAL_SETTING_KEYS = new Set([
  'gemini_models', 'ffmpeg_path', 'admin_comment_daily_limit',
  'telegram_enabled', 'asset_retention_days',
  'telegram_notify_upload', 'telegram_notify_comment', 'telegram_notify_quota'
]);
const SUPERADMIN_GLOBAL_SETTING_KEYS = new Set(['registration_enabled', 'port', 'plan_configs', 'billing_bank_name', 'billing_bank_account', 'billing_account_name', 'billing_whatsapp']);
const GLOBAL_SETTING_KEYS = new Set([...ADMIN_GLOBAL_SETTING_KEYS, ...SUPERADMIN_GLOBAL_SETTING_KEYS]);
const SENSITIVE_SETTING_KEYS = new Set(['gemini_api_key', 'elevenlabs_api_key', 'gcp_service_account_path', 'client_secret', 'api_key']);
const ADMIN_SENSITIVE_SETTING_KEYS = new Set(['gemini_api_key', 'elevenlabs_api_key']);
const SUPERADMIN_SENSITIVE_SETTING_KEYS = new Set(['gcp_service_account_path']);
const MASKED_SECRET = '••••••••';

// [FIX H-1] Rate limiter khusus untuk test-telegram (maks 5 req/menit per user)
const telegramTestAttempts = new Map();
function checkTelegramTestLimit(userId) {
  const now = Date.now();
  const window = 60 * 1000;
  const recent = (telegramTestAttempts.get(userId) || []).filter(t => now - t < window);
  if (recent.length >= 5) return false;
  recent.push(now);
  telegramTestAttempts.set(userId, recent);
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of telegramTestAttempts.entries()) {
    const valid = v.filter(t => now - t < 60000);
    if (valid.length === 0) telegramTestAttempts.delete(k);
    else telegramTestAttempts.set(k, valid);
  }
}, 5 * 60 * 1000).unref();

function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Akses admin diperlukan' });
  next();
}

function maskSensitive(value) {
  return value ? MASKED_SECRET : '';
}

function canReadSensitive(key, req) {
  return (ADMIN_SENSITIVE_SETTING_KEYS.has(key) && isAdmin(req)) || (SUPERADMIN_SENSITIVE_SETTING_KEYS.has(key) && isSuperAdmin(req));
}

function canWriteGlobal(key, req) {
  return (ADMIN_GLOBAL_SETTING_KEYS.has(key) && isAdmin(req)) || (SUPERADMIN_GLOBAL_SETTING_KEYS.has(key) && isSuperAdmin(req));
}

// Ambil semua settings
router.get('/', (req, res) => {
  let targetUserId = req.user?.id || req.apiKey?.user_id;
  if (isSuperAdmin(req) && req.query.userId) {
    targetUserId = parseInt(req.query.userId, 10);
  }

  const globalRows = db.prepare('SELECT key, value FROM settings').all();
  const obj = {};
  globalRows.forEach(r => {
    if (!SENSITIVE_SETTING_KEYS.has(r.key) && GLOBAL_SETTING_KEYS.has(r.key) && canWriteGlobal(r.key, req)) obj[r.key] = r.value;
  });

  if (targetUserId) {
    const userRows = db.prepare('SELECT key, value FROM user_settings WHERE user_id=?').all(targetUserId);
    const userSpecificObj = {};
    userRows.forEach(r => userSpecificObj[r.key] = r.value);

    const userSpecificKeys = [
      'social_instagram', 'social_tiktok', 'social_facebook', 'contact_info',
      'footer_presets', 'footer_active_preset', 'footer_enabled',
      'comment_presets',
      'default_privacy', 'default_language', 'max_retries',
      'auto_comment_enabled', 'auto_comment_template', 'auto_comment_channels'
    ];

    const userDefaults = {
      social_instagram: '',
      social_tiktok: '',
      social_facebook: '',
      contact_info: '',
      footer_presets: '[]',
      footer_active_preset: '',
      footer_enabled: '1',
      comment_presets: '[]',
      default_privacy: 'public',
      default_language: 'id',
      max_retries: '3',
      auto_comment_enabled: '0',
      auto_comment_template: '',
      auto_comment_channels: ''
    };

    userSpecificKeys.forEach(k => {
      if (userSpecificObj[k] !== undefined) {
        obj[k] = userSpecificObj[k];
      } else if (obj[k] === undefined) {
        obj[k] = userDefaults[k];
      }
    });

    for (const [k, v] of Object.entries(userSpecificObj)) {
      if (USER_SETTING_KEYS.has(k) && !userSpecificKeys.includes(k)) {
        obj[k] = v;
      }
    }
  }

  globalRows.forEach(({ key, value }) => {
    if (!SENSITIVE_SETTING_KEYS.has(key) || !canReadSensitive(key, req)) return;
    obj[`${key}_configured`] = Boolean(value);
    obj[key] = maskSensitive(value);
  });

  if (isAdmin(req)) {
    // [FIX C-1] Hapus hardcoded token — baca dari DB (sudah disimpan via Settings UI)
    // atau dari env var sebagai fallback. Tidak ada credential di source code.
    const getTelegramSetting = (key, envVar, dbFallback = '') => {
      if (obj[key] !== undefined) return; // sudah ada di DB
      const envVal = process.env[envVar];
      obj[key] = envVal || dbFallback;
    };
    getTelegramSetting('telegram_bot_token', 'TELEGRAM_BOT_TOKEN');
    getTelegramSetting('telegram_chat_id', 'TELEGRAM_CHAT_ID');
    getTelegramSetting('telegram_thread_id', 'TELEGRAM_THREAD_ID');
    if (obj.telegram_enabled === undefined) obj.telegram_enabled = '1';
    if (obj.telegram_notify_upload === undefined) obj.telegram_notify_upload = '1';
    if (obj.telegram_notify_comment === undefined) obj.telegram_notify_comment = '1';
    if (obj.telegram_notify_quota === undefined) obj.telegram_notify_quota = '1';
  }

  res.json(obj);
});

// Update satu setting
router.put('/:key', (req, res) => {
  const { value } = req.body;
  const key = req.params.key;
  if (SENSITIVE_SETTING_KEYS.has(key)) {
    if (!canReadSensitive(key, req)) return res.status(403).json({ error: 'Akses admin tidak mencukupi' });
    if (value === MASKED_SECRET) return res.json({ success: true, masked: true });
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
    return res.json({ success: true, configured: Boolean(value) });
  }

  let targetUserId = req.user?.id || req.apiKey?.user_id;
  if (isSuperAdmin(req) && req.query.userId) {
    targetUserId = parseInt(req.query.userId, 10);
  }

  // 1. Jika key ini adalah user setting (berlaku untuk semua user, baik admin maupun non-admin):
  if (targetUserId && USER_SETTING_KEYS.has(key)) {
    let safeValue = value;
    if (key === 'max_retries') {
      const numVal = parseInt(value, 10);
      if (isNaN(numVal) || numVal < 1 || numVal > 10) {
        return res.status(400).json({ error: 'max_retries harus berupa angka antara 1 sampai 10' });
      }
      safeValue = String(numVal);
    }
    if (key === 'comment_presets') {
      try {
        const parsed = typeof value === 'string' ? JSON.parse(value) : value;
        if (!Array.isArray(parsed)) throw new Error('comment_presets harus berupa array');
        if (parsed.length > 50) return res.status(400).json({ error: 'Maksimal 50 preset komentar' });
        for (const p of parsed) {
          if (!p || typeof p !== 'object') throw new Error('Item preset tidak valid');
          if (p.name && typeof p.name !== 'string') throw new Error('Nama preset harus string');
          if (p.text && (typeof p.text !== 'string' || p.text.length > 500)) {
            return res.status(400).json({ error: 'Teks preset komentar maksimal 500 karakter' });
          }
        }
        safeValue = JSON.stringify(parsed);
      } catch (err) {
        return res.status(400).json({ error: 'Format comment_presets tidak valid' });
      }
    }
    if (key === 'auto_comment_enabled') {
      if (!['0', '1'].includes(String(value))) {
        return res.status(400).json({ error: 'auto_comment_enabled harus bernilai 0 atau 1' });
      }
      safeValue = String(value);
    }
    if (key === 'auto_comment_template') {
      if (typeof value !== 'string' || value.length > 500) {
        return res.status(400).json({ error: 'auto_comment_template maksimal 500 karakter' });
      }
      safeValue = value.trim();
    }
    if (key === 'auto_comment_channels') {
      safeValue = String(value || '').trim();
      if (safeValue && safeValue !== 'all') {
        const requestedIds = safeValue.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
        for (const chId of requestedIds) {
          const owned = db.prepare('SELECT id FROM channels WHERE id = ? AND user_id = ?').get(chId, targetUserId);
          if (!owned) {
            return res.status(403).json({ error: `Channel ID ${chId} bukan milik akun Anda` });
          }
        }
      }
    }

    db.prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value=excluded.value')
      .run(targetUserId, key, safeValue);
    return res.json({ success: true });
  }

  // 2. Jika key ini adalah setting global admin / superadmin:
  if (GLOBAL_SETTING_KEYS.has(key)) {
    if (!canWriteGlobal(key, req)) return res.status(403).json({ error: 'Setting global tidak diizinkan' });
    let safeValue = value;
    if (key === 'asset_retention_days') {
      const numVal = parseInt(value, 10);
      if (isNaN(numVal) || numVal < 0 || numVal > 3650) {
        return res.status(400).json({ error: 'asset_retention_days harus berupa angka hari antara 0 sampai 3650 (0 = nonaktif)' });
      }
      safeValue = String(numVal);
    }
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, safeValue);
    return res.json({ success: true });
  }

  return res.status(400).json({ error: `Setting tidak diizinkan: ${key}` });
});

// Update batch settings
router.put('/', (req, res) => {
  let targetUserId = req.user?.id || req.apiKey?.user_id;
  if (isSuperAdmin(req) && req.query.userId) {
    targetUserId = parseInt(req.query.userId, 10);
  }

  if (!targetUserId && !isAdmin(req)) {
    return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only admins can update global settings' } });
  }

  const entries = Object.entries(req.body || {});
  for (const [key, value] of entries) {
    if (key === 'asset_retention_days') {
      const numVal = parseInt(value, 10);
      if (isNaN(numVal) || numVal < 0 || numVal > 3650) {
        return res.status(400).json({ error: 'asset_retention_days harus berupa angka hari antara 0 sampai 3650 (0 = nonaktif)' });
      }
    }
    if (key === 'max_retries') {
      const numVal = parseInt(value, 10);
      if (isNaN(numVal) || numVal < 1 || numVal > 10) {
        return res.status(400).json({ error: 'max_retries harus berupa angka antara 1 sampai 10' });
      }
    }
    if (key === 'comment_presets') {
      try {
        const parsed = typeof value === 'string' ? JSON.parse(value) : value;
        if (!Array.isArray(parsed)) throw new Error('comment_presets harus berupa array');
        if (parsed.length > 50) return res.status(400).json({ error: 'Maksimal 50 preset komentar' });
        for (const p of parsed) {
          if (!p || typeof p !== 'object') throw new Error('Item preset tidak valid');
          if (p.name && typeof p.name !== 'string') throw new Error('Nama preset harus string');
          if (p.text && (typeof p.text !== 'string' || p.text.length > 500)) {
            return res.status(400).json({ error: 'Teks preset komentar maksimal 500 karakter' });
          }
        }
        safeValue = JSON.stringify(parsed);
      } catch (err) {
        return res.status(400).json({ error: 'Format comment_presets tidak valid' });
      }
    }
    if (key === 'auto_comment_enabled') {
      if (!['0', '1'].includes(String(value))) {
        return res.status(400).json({ error: 'auto_comment_enabled harus bernilai 0 atau 1' });
      }
    }
    if (key === 'auto_comment_template') {
      if (typeof value !== 'string' || value.length > 500) {
        return res.status(400).json({ error: 'auto_comment_template maksimal 500 karakter' });
      }
    }
    if (key === 'auto_comment_channels') {
      const safeVal = String(value || '').trim();
      if (safeVal && safeVal !== 'all' && targetUserId) {
        const requestedIds = safeVal.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
        for (const chId of requestedIds) {
          const owned = db.prepare('SELECT id FROM channels WHERE id = ? AND user_id = ?').get(chId, targetUserId);
          if (!owned) {
            return res.status(403).json({ error: `Channel ID ${chId} bukan milik akun Anda` });
          }
        }
      }
    }
    if (SENSITIVE_SETTING_KEYS.has(key)) {
      if (!canReadSensitive(key, req)) return res.status(403).json({ error: `Setting tidak diizinkan: ${key}` });
    } else if (!isAdmin(req)) {
      // Non-admin user hanya boleh update USER_SETTING_KEYS
      if (!USER_SETTING_KEYS.has(key)) {
        return res.status(403).json({ error: `Setting tidak diizinkan: ${key}` });
      }
    } else if (GLOBAL_SETTING_KEYS.has(key)) {
      if (!canWriteGlobal(key, req)) return res.status(403).json({ error: `Setting tidak diizinkan: ${key}` });
    } else if (!USER_SETTING_KEYS.has(key) || !targetUserId) {
      return res.status(400).json({ error: `Setting tidak dikenal: ${key}` });
    }
  }

  const tx = db.transaction(() => {
    const userStmt = db.prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value=excluded.value');
    const globalStmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');

    for (const [key, value] of entries) {
      if (SENSITIVE_SETTING_KEYS.has(key)) {
        if (value !== MASKED_SECRET) globalStmt.run(key, value);
      } else if (USER_SETTING_KEYS.has(key)) {
        userStmt.run(targetUserId, key, String(value ?? '').trim());
      } else if (GLOBAL_SETTING_KEYS.has(key)) {
        globalStmt.run(key, value);
      } else {
        userStmt.run(targetUserId, key, value);
      }
    }
  });
  tx();

  logInfo('settings', 'settings.update', `User "${req.user?.username || 'admin'}" updated settings (${entries.map(e => e[0]).join(', ')})`, {
    req,
    userId: targetUserId,
    username: req.user?.username,
    updatedKeys: entries.map(e => e[0])
  });

  res.json({ success: true });
});

// Ambil real-time quota dari Google Cloud Monitoring
router.get('/quota/realtime', requireAdmin, async (req, res) => {
  const data = await fetchYouTubeQuota();
  if (!data) return res.json({ available: false });
  res.json(data);
});

// Cek status FFmpeg
router.get('/ffmpeg/status', requireAdmin, async (req, res) => {
  const force = req.query.force === 'true';
  const available = await render.checkFFmpeg(force);
  res.json({ available, path: render.getFFmpegPath() });
});

// Test Edge TTS (no API key needed)
router.post('/elevenlabs/test', requireAdmin, async (req, res) => {
  try {
    const { testApiKey } = require('../services/edge-tts');
    const result = await testApiKey();
    res.json(result);
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

// Test AI Gateway / Gemini API key
router.post('/gemini/test', requireAdmin, async (req, res) => {
  try {
    try {
      await metadataAI.callGeminiWithFallback('Test AI connection', req.user?.id || null, 10);
      return res.json({ success: true, model: '9Router (Gemini 3.7 Flash)' });
    } catch (_) {}

    if (!metadataAI.hasApiKey()) return res.json({ success: false, error: 'API key belum di-set' });
    const models = metadataAI.getModels();
    for (const model of models) {
      try {
        const https = require('https');
        const db = require('../db/database');
        const apiKey = db.prepare('SELECT value FROM settings WHERE key=?').get('gemini_api_key')?.value;
        if (!apiKey) continue;
        const body = JSON.stringify({ contents: [{ parts: [{ text: 'Hi' }] }], generationConfig: { maxOutputTokens: 10 } });
        await new Promise((resolve, reject) => {
          const req2 = https.request({
            hostname: 'generativelanguage.googleapis.com',
            path: `/v1beta/models/${model}:generateContent?key=${apiKey}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
          }, (r) => {
            let data = '';
            r.on('data', c => data += c);
            r.on('end', () => {
              try {
                const p = JSON.parse(data);
                if (p.error) reject(new Error(p.error.message));
                else resolve();
              } catch (e) { reject(e); }
            });
          });
          req2.setTimeout(15000, () => { req2.destroy(); reject(new Error('timeout')); });
          req2.on('error', reject);
          req2.write(body);
          req2.end();
        });
        return res.json({ success: true, model });
      } catch (e) {
        continue;
      }
    }
    res.json({ success: false, error: 'Semua model gagal diakses' });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

// Recent activity log (Important user-facing milestones for notifications and dashboard)
router.get('/activity', (req, res) => {
  const requestedLimit = Number(req.query.limit || 20);
  const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : 20;
  const userId = isSuperAdmin(req) ? null : (req.user?.id || req.apiKey?.user_id);

  const milestoneFilter = `(
    (
      a.event IN (
        'upload.success', 'upload.completed', 'upload.failed', 'upload.attempt_failed',
        'render.completed', 'render.failed',
        'shorts.completed', 'shorts.failed',
        'task.completed', 'task.failed',
        'channel.connected', 'channel.reconnect',
        'billing.approved', 'billing.rejected',
        'thumbnail.failed',
        'lyrics.completed', 'lyrics.failed', 'lyrics.started', 'lyrics.enqueued'
      )
      OR a.action IN (
        'upload.success', 'upload.completed', 'upload.failed', 'upload.attempt_failed',
        'render.completed', 'render.failed',
        'shorts.completed', 'shorts.failed',
        'task.completed', 'task.failed',
        'channel.connected', 'channel.reconnect',
        'billing.approved', 'billing.rejected',
        'thumbnail.failed',
        'lyrics.completed', 'lyrics.failed', 'lyrics.started', 'lyrics.enqueued'
      )
    )
    AND (a.category NOT IN ('ai', 'comments', 'metadata_ai', 'auto_comment') OR a.category IS NULL)
    AND (a.action NOT LIKE 'ai.%' OR a.action IS NULL)
    AND (a.action NOT LIKE 'comments.%' OR a.action IS NULL)
    AND (a.event NOT LIKE 'ai.%' OR a.event IS NULL)
    AND (a.event NOT LIKE 'comments.%' OR a.event IS NULL)
  )`;
  
  let rows;
  if (userId) {
    rows = db.prepare(`
      SELECT a.*, t.source_path, t.metadata_title FROM activity_log a
      LEFT JOIN tasks t ON a.task_id = t.id
      WHERE ${milestoneFilter} AND (t.user_id = ? OR a.user_id = ?)
      ORDER BY a.created_at DESC LIMIT ?
    `).all(userId, userId, limit);
  } else {
    rows = db.prepare(`
      SELECT a.*, t.source_path, t.metadata_title FROM activity_log a
      LEFT JOIN tasks t ON a.task_id = t.id
      WHERE ${milestoneFilter}
      ORDER BY a.created_at DESC LIMIT ?
    `).all(limit);
  }
  res.json(rows);
});

// Operational snapshot for an authenticated administrator or external monitor.
router.get('/operations', requireAdmin, (req, res) => {
  try {
    const { DATA_DIR } = require('../services/asset-paths');
    const disk = require('fs').statfsSync(DATA_DIR);
    const now = Math.floor(Date.now() / 1000);
    const activeLyricsJobs = db.prepare("SELECT COUNT(*) AS count FROM lyrics_jobs WHERE status IN ('queued', 'rendering')").get().count;
    const failedLyricsJobs24h = db.prepare("SELECT COUNT(*) AS count FROM lyrics_jobs WHERE status='failed' AND finished_at >= ?").get(now - 86400).count;
    const queuedTasks = db.prepare("SELECT COUNT(*) AS count FROM tasks WHERE status IN ('pending', 'queued', 'uploading', 'rendering')").get().count;
    res.json({
      ok: true,
      time: new Date().toISOString(),
      diskFreeBytes: Number(disk.bavail) * Number(disk.bsize),
      activeLyricsJobs,
      failedLyricsJobs24h,
      queuedTasks,
      alerts: alertDeliveryStatus()
    });
  } catch (error) {
    res.status(503).json({ ok: false, error: 'Operational metrics unavailable' });
  }
});

// User-owned configuration portability. Credentials, channels, tasks, and API
// keys are deliberately excluded because they cannot be safely transferred.
router.get('/configuration', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return res.status(401).json({ error: 'Tidak terautentikasi' });
  const settings = db.prepare('SELECT key, value FROM user_settings WHERE user_id=?').all(userId);
  const templates = db.prepare('SELECT name, title, description, tags, category_id, custom1, custom2 FROM templates WHERE user_id=? ORDER BY name').all(userId);
  res.json({ version: 1, exportedAt: new Date().toISOString(), settings: Object.fromEntries(settings.map(row => [row.key, row.value])), templates });
});

router.post('/configuration', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const payload = req.body;
  if (!userId || !payload || payload.version !== 1 || typeof payload.settings !== 'object' || !Array.isArray(payload.templates)) return res.status(400).json({ error: 'File konfigurasi Flowra tidak valid.' });
  const templates = payload.templates.slice(0, 100);
  if (templates.some(template => !template || typeof template.name !== 'string' || !template.name.trim() || template.name.length > 120 || ['title', 'description', 'tags', 'category_id', 'custom1', 'custom2'].some(key => template[key] !== undefined && (typeof template[key] !== 'string' || template[key].length > 10000)))) return res.status(400).json({ error: 'Salah satu template tidak valid.' });
  db.transaction(() => {
    const set = db.prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value=excluded.value');
    for (const [key, value] of Object.entries(payload.settings)) if (USER_SETTING_KEYS.has(key)) set.run(userId, key, String(value).slice(0, 10000));
    const upsert = db.prepare(`INSERT INTO templates (name, title, description, tags, category_id, custom1, custom2, user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, name) DO UPDATE SET title=excluded.title, description=excluded.description, tags=excluded.tags, category_id=excluded.category_id, custom1=excluded.custom1, custom2=excluded.custom2`);
    for (const template of templates) upsert.run(template.name.trim(), String(template.title || ''), String(template.description || ''), String(template.tags || ''), String(template.category_id || '22'), String(template.custom1 || ''), String(template.custom2 || ''), userId);
  })();
  res.json({ success: true, importedTemplates: templates.length });
});

router.post('/footer-preview', (req, res) => {
  try {
    const { ig, tiktok, fb, contact, lang } = req.body || {};
    const userId = req.user?.id || req.apiKey?.user_id;
    const getUserSetting = (key, fallback = '') => userId ? (db.prepare('SELECT value FROM user_settings WHERE user_id=? AND key=?').get(userId, key)?.value ?? fallback) : fallback;
    const finalIg = ig === undefined ? getUserSetting('social_instagram') : ig;
    const finalTiktok = tiktok === undefined ? getUserSetting('social_tiktok') : tiktok;
    const finalFb = fb === undefined ? getUserSetting('social_facebook') : fb;
    const finalContact = contact === undefined ? getUserSetting('contact_info') : contact;
    const finalLang = lang === undefined ? getUserSetting('default_language', 'id') : lang;

    const preview = metadataAI.buildDescriptionFooter(finalIg, finalTiktok, finalFb, finalContact, finalLang);
    // Footer diawali "\n\n" karena dilekatkan setelah deskripsi. Untuk preview
    // yang berdiri sendiri, buang baris kosong di awal agar tidak ada 2 baris kosong.
    const cleanPreview = preview ? preview.replace(/^\n+/, '') : preview;
    if (!cleanPreview && ig && !ig.startsWith('http') === false) {
      res.json({ preview: '(Footer dinonaktifkan di Settings)' });
    } else {
      res.json({ preview: cleanPreview || '(Tidak ada social media yang diisi)' });
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Endpoint untuk menguji notifikasi Telegram dari Settings UI
router.post('/test-telegram', requireAdmin, async (req, res) => {
  // [FIX H-1] Rate limit: maks 5 request/menit per admin
  const userId = req.user?.id;
  if (!checkTelegramTestLimit(userId)) {
    return res.status(429).json({ success: false, error: 'Terlalu banyak percobaan. Coba lagi dalam 1 menit.' });
  }

  try {
    const { botToken, chatId, threadId } = req.body || {};

    // [FIX H-1] Validasi token: botToken yang diterima HARUS cocok dengan yang tersimpan di DB
    // (atau nilai env var). Mencegah endpoint ini dipakai untuk mengirim pesan via bot arbitrer.
    const storedToken = db.prepare("SELECT value FROM settings WHERE key='telegram_bot_token'").get()?.value
      || process.env.FLOWRA_TELEGRAM_BOT_TOKEN
      || process.env.TELEGRAM_BOT_TOKEN_MARS_ASSISTANT
      || process.env.TELEGRAM_BOT_TOKEN || '';
    if (botToken && storedToken && botToken.trim() !== storedToken.trim()) {
      logWarn('settings', 'telegram.test_token_mismatch', `Admin "${req.user?.username}" attempted Telegram test with mismatched token`, { req });
      return res.status(403).json({ success: false, error: 'Token does not match saved configuration.' });
    }

    const telegramNotifier = require('../services/telegram-notifier');
    const result = await telegramNotifier.testConnection({ botToken, chatId, threadId });
    if (result.success) {
      logSuccess('settings', 'telegram.test_success', 'Telegram test notification sent successfully to topic');
      res.json({ success: true, messageId: result.messageId });
    } else {
      logWarn('settings', 'telegram.test_fail', `Telegram test notification failed: ${result.error}`);
      res.status(400).json({ success: false, error: result.error || 'Failed to send test message' });
    }
  } catch (err) {
    res.status(500).json({ success: false, error: 'Gagal menguji koneksi Telegram' });
  }
});

// Knowledge Base & Game Meta Profiles
router.get('/knowledge', (req, res) => {
  try {
    const knowledgeEngine = require('../services/knowledge-engine');
    const profiles = knowledgeEngine.listProfiles();
    res.json({ success: true, profiles });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Gagal memuat profil pengetahuan' });
  }
});

router.post('/knowledge/sync', requireAdmin, async (req, res) => {
  try {
    const knowledgeEngine = require('../services/knowledge-engine');
    const nicheId = req.body?.nicheId || 'mlbb';
    const result = await knowledgeEngine.updateKnowledge(nicheId, req.user?.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: 'Gagal memperbarui profil pengetahuan' });
  }
});

module.exports = router;


