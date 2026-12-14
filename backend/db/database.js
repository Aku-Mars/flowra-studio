// Database SQLite — schema & koneksi
// Mengelola task queue, history, channel config, template metadata, jadwal

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.FLOWRA_DB_PATH || path.join(__dirname, 'database.sqlite');

if (DB_PATH !== ':memory:') { const dbDir = path.dirname(path.resolve(DB_PATH)); if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true }); }
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.pragma('temp_store = MEMORY');
db.pragma('mmap_size = 268435456');

function columnExists(table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some(row => row.name === column);
}

function addColumn(table, column, definition) {
  if (!columnExists(table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

function runMigrations() {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  )`);
  const migrations = [
    {
      version: 1,
      name: 'phase2-integrity-and-deliveries',
      run() {
        db.exec(`
          CREATE TABLE IF NOT EXISTS batches (
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
            UNIQUE(user_id, id)
          );
          CREATE INDEX IF NOT EXISTS idx_batches_user ON batches(user_id);
          CREATE TABLE IF NOT EXISTS upload_attempts (
            id TEXT PRIMARY KEY,
            task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            state TEXT NOT NULL,
            attempt_no INTEGER NOT NULL,
            video_id TEXT,
            error TEXT,
            started_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
            finished_at INTEGER,
            UNIQUE(task_id, attempt_no)
          );
          CREATE UNIQUE INDEX IF NOT EXISTS idx_upload_active_task
            ON upload_attempts(task_id) WHERE state IN ('starting','uploading','ambiguous');
          CREATE TABLE IF NOT EXISTS webhook_deliveries (
            id TEXT PRIMARY KEY,
            webhook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
            event TEXT NOT NULL,
            payload TEXT NOT NULL,
            state TEXT NOT NULL DEFAULT 'pending',
            attempt INTEGER NOT NULL DEFAULT 0,
            next_attempt_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
            response_code INTEGER,
            response TEXT,
            last_error TEXT,
            created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
            delivered_at INTEGER
          );
          CREATE INDEX IF NOT EXISTS idx_webhook_delivery_due
            ON webhook_deliveries(state, next_attempt_at);
        `);
        addColumn('quota_usage', 'quota_type', "TEXT NOT NULL DEFAULT 'youtube_api'");
        addColumn('quota_usage', 'operation', "TEXT NOT NULL DEFAULT 'videos.insert'");
        addColumn('tasks', 'upload_key', 'TEXT');
        addColumn('api_keys', 'key_prefix', 'TEXT');
        db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_upload_key ON tasks(upload_key) WHERE upload_key IS NOT NULL');
      }
    },
    {
      version: 2,
      name: 'hash-api-keys-at-rest',
      run() {
        const { digestApiKey, apiKeyPrefix } = require('../services/api-key-crypto');
        addColumn('api_keys', 'key_prefix', 'TEXT');
        const rows = db.prepare('SELECT id, key, key_prefix FROM api_keys').all();
        const update = db.prepare('UPDATE api_keys SET key=?, key_prefix=? WHERE id=?');
        for (const row of rows) {
          if (typeof row.key === 'string' && row.key.startsWith('sk_live_')) {
            update.run(digestApiKey(row.key), apiKeyPrefix(row.key), row.id);
          } else if (!row.key_prefix && row.key) {
            update.run(row.key, row.key_prefix || '', row.id);
          }
        }
        db.exec('CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys(key_prefix)');
      }
    },
    {
      version: 3,
      name: 'video-upload-quota-unit',
      run() {
        db.prepare(`UPDATE quota_usage
                    SET units_used=1, quota_type='video_upload'
                    WHERE operation='videos.insert' AND units_used=1600`).run();
        db.prepare(`UPDATE quota_usage
                    SET quota_type='video_upload'
                    WHERE operation='videos.insert' AND units_used=1`).run();
      }
    },
    {
      version: 4,
      name: 'lyrics-video-plan-usage',
      run() {
        addColumn('plan_usage', 'lyrics_videos', 'INTEGER DEFAULT 0');
      }
    },
    {
      version: 5,
      name: 'durable-lyrics-render-jobs',
      run() {
        db.exec(`CREATE TABLE IF NOT EXISTS lyrics_jobs (
          id TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          input_path TEXT,
          status TEXT NOT NULL,
          progress INTEGER NOT NULL DEFAULT 0,
          status_code TEXT NOT NULL DEFAULT 'waiting',
          error TEXT,
          task_ids TEXT,
          output_paths TEXT,
          reservation_count INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
          started_at INTEGER,
          finished_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_lyrics_jobs_user_status ON lyrics_jobs(user_id, status);`);
      }
    },
    {
      version: 6,
      name: 'lyrics-job-observability',
      run() {
        addColumn('lyrics_jobs', 'logs', 'TEXT');
        addColumn('lyrics_jobs', 'render_options', 'TEXT');
        addColumn('lyrics_jobs', 'exit_code', 'INTEGER');
        addColumn('lyrics_jobs', 'duration_ms', 'INTEGER');
        addColumn('lyrics_jobs', 'output_bytes', 'INTEGER');
        db.exec('CREATE INDEX IF NOT EXISTS idx_lyrics_jobs_user_created ON lyrics_jobs(user_id, created_at DESC)');
      }
    },
    {
      version: 7,
      name: 'user-template-name-uniqueness',
      run() {
        db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_templates_user_name ON templates(user_id, name)');
      }
    },
    {
      version: 8,
      name: 'comprehensive-system-and-audit-logs',
      run() {
        addColumn('activity_log', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
        addColumn('activity_log', 'action', "TEXT DEFAULT 'task.event'");
        addColumn('activity_log', 'category', "TEXT DEFAULT 'task'");
        addColumn('activity_log', 'details', 'TEXT');
        addColumn('activity_log', 'ip_address', 'TEXT');
        db.exec(`
          CREATE INDEX IF NOT EXISTS idx_activity_log_category ON activity_log(category);
          CREATE INDEX IF NOT EXISTS idx_activity_log_level ON activity_log(level);
          CREATE INDEX IF NOT EXISTS idx_activity_log_user_id ON activity_log(user_id);
          CREATE INDEX IF NOT EXISTS idx_activity_log_created_at ON activity_log(created_at);
        `);
      }
    },
    {
      version: 9,
      name: 'ai-image-generation-plan-usage',
      run() {
        addColumn('plan_usage', 'ai_images', 'INTEGER DEFAULT 0');
      }
    },
    {
      version: 10,
      name: 'email-otp-verification-system',
      run() {
        db.exec(`
          CREATE TABLE IF NOT EXISTS email_otps (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            code TEXT NOT NULL,
            type TEXT NOT NULL DEFAULT 'register',
            expires_at INTEGER NOT NULL,
            used INTEGER DEFAULT 0,
            created_at INTEGER DEFAULT (strftime('%s','now'))
          );
          CREATE INDEX IF NOT EXISTS idx_email_otps_lookup ON email_otps(email, type, used, expires_at);
        `);
        addColumn('users', 'email_verified', 'INTEGER DEFAULT 0');
      }
    },
    {
      version: 11,
      name: 'hash-sessions-and-otp-hardening',
      run() {
        addColumn('email_otps', 'failed_attempts', 'INTEGER DEFAULT 0');
        addColumn('email_otps', 'code_hash', 'TEXT');
        db.exec('CREATE INDEX IF NOT EXISTS idx_email_otps_code_hash ON email_otps(email, type, used, expires_at)');

        // Hash existing unhashed sessions so active users stay logged in safely
        const crypto = require('crypto');
        const sessions = db.prepare('SELECT id FROM sessions').all();
        const updateSession = db.prepare('UPDATE sessions SET id=? WHERE id=?');
        for (const s of sessions) {
          if (typeof s.id === 'string' && s.id.length === 64) {
            const hashed = crypto.createHash('sha256').update(s.id).digest('hex');
            updateSession.run(hashed, s.id);
          }
        }
        db.exec('UPDATE email_otps SET used=1 WHERE used=0');
      }
    },
    {
      version: 12,
      name: 'add-token-hash-column-to-sessions',
      run() {
        addColumn('sessions', 'token_hash', 'TEXT');
        db.exec("UPDATE sessions SET token_hash = id WHERE token_hash IS NULL OR token_hash = ''");
        const rows = db.prepare("SELECT id, token_hash FROM sessions").all();
        const updateId = db.prepare("UPDATE sessions SET id = ? WHERE id = ?");
        for (const r of rows) {
          if (typeof r.id === 'string' && r.id.length === 64 && !r.id.startsWith('sess_')) {
            const newId = 'sess_' + r.id.substring(0, 16);
            updateId.run(newId, r.id);
          }
        }
        db.exec("CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash)");
      }
    }
  ];
  for (const migration of migrations) {
    if (db.prepare('SELECT 1 FROM schema_migrations WHERE version=?').get(migration.version)) continue;
    db.transaction(() => {
      migration.run();
      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(migration.version, migration.name);
    })();
  }
}

// ===== Inisialisasi schema =====
function init() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id TEXT UNIQUE,
      title TEXT NOT NULL,
      thumbnail TEXT,
      access_token TEXT,
      refresh_token TEXT,
      token_expiry INTEGER,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL DEFAULT 'upload',
      source_path TEXT NOT NULL,
      rendered_path TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      progress INTEGER DEFAULT 0,
      channel_id INTEGER REFERENCES channels(id) ON DELETE SET NULL,
      mode TEXT DEFAULT 'direct',
      render_options TEXT,
      metadata_title TEXT,
      metadata_description TEXT,
      metadata_tags TEXT,
      category_id TEXT,
      privacy TEXT DEFAULT 'public',
      thumbnail_path TEXT,
      metadata_mode TEXT DEFAULT 'manual',
      batch_id TEXT,
      sort_order INTEGER DEFAULT 0,
      scheduled_at INTEGER,
      youtube_video_id TEXT,
      error TEXT,
      retries INTEGER DEFAULT 0,
      created_at INTEGER DEFAULT (strftime('%s','now')),
      updated_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  addColumn('tasks', 'source', "TEXT DEFAULT 'local'");
  addColumn('tasks', 'metadata_language', "TEXT DEFAULT 'id'");
  addColumn('tasks', 'hook_mode', "TEXT DEFAULT 'none'");
  addColumn('tasks', 'hook_text', 'TEXT');
  addColumn('tasks', 'hook_language', 'TEXT');
  addColumn('tasks', 'hook_status', "TEXT DEFAULT 'none'");
  addColumn('tasks', 'hook_error', 'TEXT');

  db.exec(`
    CREATE TABLE IF NOT EXISTS templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      title TEXT,
      description TEXT,
      tags TEXT,
      category_id TEXT,
      custom1 TEXT DEFAULT '',
      custom2 TEXT DEFAULT '',
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS schedule_config (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id TEXT,
      mode TEXT DEFAULT 'manual',
      start_date TEXT,
      upload_time TEXT,
      interval_type TEXT,
      interval_value INTEGER,
      slots TEXT,
      skip_weekend INTEGER DEFAULT 0,
      skip_dates TEXT,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER,
      event TEXT NOT NULL,
      message TEXT,
      level TEXT DEFAULT 'info',
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT DEFAULT 'task.event',
      category TEXT DEFAULT 'task',
      details TEXT,
      ip_address TEXT,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS render_presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      mode TEXT DEFAULT 'render',
      render_options TEXT,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      key TEXT UNIQUE NOT NULL,
      scopes TEXT DEFAULT 'all',
      last_used INTEGER,
      created_at INTEGER DEFAULT (strftime('%s','now')),
      expires_at INTEGER,
      is_active INTEGER DEFAULT 1
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS webhooks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      events TEXT NOT NULL,
      secret TEXT,
      is_active INTEGER DEFAULT 1,
      retry_count INTEGER DEFAULT 3,
      last_status INTEGER,
      last_fired INTEGER,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS webhook_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      webhook_id INTEGER REFERENCES webhooks(id) ON DELETE CASCADE,
      event TEXT,
      status_code INTEGER,
      response TEXT,
      attempt INTEGER DEFAULT 1,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS quota_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER,
      units_used INTEGER DEFAULT 0,
      date TEXT,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT DEFAULT 'user',
      is_active INTEGER DEFAULT 1,
      daily_limit INTEGER DEFAULT 5,
      created_at INTEGER DEFAULT (strftime('%s','now')),
      last_login INTEGER
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  addColumn('sessions', 'token_hash', 'TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);');

  addColumn('tasks', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  addColumn('api_keys', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE CASCADE');
  addColumn('templates', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE CASCADE');
  addColumn('channels', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE CASCADE');
  addColumn('webhooks', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE CASCADE');
  addColumn('render_presets', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE CASCADE');

  // Auto-Reply Settings & Columns for Channels
  addColumn('channels', 'auto_reply_enabled', 'INTEGER DEFAULT 0');
  addColumn('channels', 'auto_reply_style_sample', 'TEXT');
  addColumn('channels', 'auto_reply_tone', "TEXT DEFAULT 'friendly'");
  addColumn('channels', 'auto_reply_length', "TEXT DEFAULT 'adaptive'");
  addColumn('channels', 'auto_reply_language', "TEXT DEFAULT 'auto'");
  addColumn('channels', 'auto_reply_mode', "TEXT DEFAULT 'auto'");
  addColumn('channels', 'auto_reply_time_range', "TEXT DEFAULT '24h'");
  addColumn('channels', 'auto_reply_niche', "TEXT DEFAULT 'Tidak ada'");
  addColumn('channels', 'last_comment_check', 'INTEGER DEFAULT 0');

  // Daily Comment Reply Quota & Logging Tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS comment_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      channel_id INTEGER REFERENCES channels(id) ON DELETE CASCADE,
      cycle_date TEXT NOT NULL,
      count INTEGER DEFAULT 0,
      updated_at INTEGER DEFAULT (strftime('%s','now')),
      UNIQUE(user_id, cycle_date)
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS comment_replies_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER REFERENCES channels(id) ON DELETE CASCADE,
      youtube_comment_id TEXT UNIQUE NOT NULL,
      video_id TEXT,
      author_name TEXT,
      comment_text TEXT,
      reply_text TEXT,
      priority_score INTEGER DEFAULT 0,
      priority_category TEXT DEFAULT 'general',
      status TEXT DEFAULT 'replied',
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS user_settings (
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      key TEXT,
      value TEXT,
      PRIMARY KEY (user_id, key)
    );
  `);

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');

  db.exec(`
    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      plan TEXT NOT NULL,
      amount INTEGER NOT NULL,
      unique_code INTEGER NOT NULL DEFAULT 0,
      total_amount INTEGER NOT NULL,
      status TEXT DEFAULT 'pending',
      notes TEXT,
      expires_at INTEGER,
      paid_at INTEGER,
      approved_by INTEGER REFERENCES users(id),
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS plan_usage (
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      month TEXT NOT NULL,
      uploads INTEGER DEFAULT 0,
      ai_generates INTEGER DEFAULT 0,
      tiktok_imports INTEGER DEFAULT 0,
      PRIMARY KEY (user_id, month)
    );
  `);
  addColumn('plan_usage', 'lyrics_videos', 'INTEGER DEFAULT 0');
  addColumn('plan_usage', 'ai_images', 'INTEGER DEFAULT 0');

  addColumn('users', 'plan', "TEXT DEFAULT 'free'");
  addColumn('users', 'plan_expires_at', 'INTEGER');
  // Anchor tanggal aktivasi plan → dasar siklus reset kuota 30-harian per akun
  addColumn('users', 'plan_activated_at', 'INTEGER');

  const defaults = {
    ffmpeg_path: '',
    gemini_api_key: '',
    gemini_models: 'gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-2.5-flash-lite',
    default_privacy: 'public',
    default_category: '22',
    default_language: 'id',
    max_retries: '3',
    port: '3000',
    elevenlabs_api_key: '',
    admin_comment_daily_limit: '100',
    asset_retention_days: '30',
    footer_enabled: '1',
    footer_presets: '[]',
    footer_active_preset: '',
    billing_bank_name: 'BRI',
    billing_bank_account: '',
    billing_account_name: '',
    billing_whatsapp: '',
    plan_configs: JSON.stringify({
      free:    { name: 'Free',    price: 0,      color: '#6b7280', uploads: 5,   channels: 1,  ai: 5,   ai_images: 3,   tiktok: 1,  lyrics_videos: 1,  comments_per_day: 0,  library: 1,  scheduling: false, api_keys: 0, webhooks: false },
      starter: { name: 'Starter', price: 29000,  color: '#10b981', uploads: 30,  channels: 3,  ai: 50,  ai_images: 20,  tiktok: 15, lyrics_videos: 5,  comments_per_day: 0,  library: 10, scheduling: true,  api_keys: 0, webhooks: false },
      pro:     { name: 'Pro',     price: 79000,  color: '#6366f1', uploads: 100, channels: 10, ai: 200, ai_images: 80,  tiktok: 50, lyrics_videos: 20, comments_per_day: 10, library: -1, scheduling: true,  api_keys: 3, webhooks: true  },
      agency:  { name: 'Agency',  price: 199000, color: '#f59e0b', uploads: 250, channels: 25, ai: 500, ai_images: 200, tiktok: 125,lyrics_videos: 50, comments_per_day: 30, library: -1, scheduling: true,  api_keys: 8, webhooks: true  }
    })
  };
  for (const [k, v] of Object.entries(defaults)) {
    insertSetting.run(k, v);
  }

  // Existing installations retain customized plan values while gaining the new
  // per-period Lyrics Video allowance, AI image allowance & daily comment limits.
  try {
    const existingPlans = JSON.parse(db.prepare("SELECT value FROM settings WHERE key='plan_configs'").get()?.value || '{}');
    const lyricsLimits = { free: 1, starter: 5, pro: 20, agency: 50 };
    const commentLimits = { free: 0, starter: 0, pro: 10, agency: 30 };
    const aiImageLimits = { free: 3, starter: 20, pro: 80, agency: 200 };
    let changed = false;
    for (const [plan, limit] of Object.entries(lyricsLimits)) {
      if (existingPlans[plan] && existingPlans[plan].lyrics_videos === undefined) {
        existingPlans[plan].lyrics_videos = limit;
        changed = true;
      }
    }
    for (const [plan, limit] of Object.entries(commentLimits)) {
      if (existingPlans[plan] && existingPlans[plan].comments_per_day === undefined) {
        existingPlans[plan].comments_per_day = limit;
        changed = true;
      }
    }
    for (const [plan, limit] of Object.entries(aiImageLimits)) {
      if (existingPlans[plan] && existingPlans[plan].ai_images === undefined) {
        existingPlans[plan].ai_images = limit;
        changed = true;
      }
    }
    if (existingPlans.agency && existingPlans.agency.ai_images === 250) {
      existingPlans.agency.ai_images = 200;
      changed = true;
    }
    if (changed) db.prepare("UPDATE settings SET value=? WHERE key='plan_configs'").run(JSON.stringify(existingPlans));
  } catch (_) {}

  // Upgrade hanya daftar model bawaan dari instalasi lama. Konfigurasi kustom
  // pengguna tidak diubah, sementara Flash Lite menjadi prioritas default.
  const legacyGeminiModels = [
    'gemini-2.5-flash,gemini-3.5-flash,gemini-3-flash,gemini-3.1-flash-lite,gemini-2.5-flash-lite',
    'gemini-3.1-flash-lite,gemini-2.5-flash,gemini-3.5-flash,gemini-3-flash,gemini-2.5-flash-lite'
  ];
  for (const legacyModels of legacyGeminiModels) {
    db.prepare("UPDATE settings SET value=? WHERE key='gemini_models' AND value=?")
      .run(defaults.gemini_models, legacyModels);
  }

  // Migrasi satu kali: pindah dari bucket kalender-bulanan ke siklus 30-harian per akun.
  // Dijaga flag settings agar counter tidak ter-reset setiap kali server restart.
  const periodMigrationDone = db.prepare("SELECT value FROM settings WHERE key='usage_period_migrated'").get()?.value;
  if (!periodMigrationDone) {
    const migrate = db.transaction(() => {
      // Perkirakan anchor aktivasi paid user aktif dari (expiry - 30 hari)
      db.prepare(`
        UPDATE users
        SET plan_activated_at = plan_expires_at - 30*24*3600
        WHERE plan IS NOT NULL AND plan != 'free'
          AND plan_expires_at IS NOT NULL
          AND plan_activated_at IS NULL
      `).run();
      // Keep existing counters. The new period key naturally starts a new row;
      // deleting historical usage would make billing/audit data irrecoverable.
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('usage_period_migrated', '1')").run();
    });
    migrate();
  }

  // Role model: super_admin adalah satu-satunya role dengan akses file global dan
  // manajemen user. Instalasi lama yang hanya punya admin dipromosikan sekali.
  const hasSuperAdmin = db.prepare("SELECT id FROM users WHERE role='super_admin' LIMIT 1").get();
  if (!hasSuperAdmin) {
    const firstAdmin = db.prepare("SELECT id FROM users WHERE role='admin' ORDER BY id ASC LIMIT 1").get();
    if (firstAdmin) db.prepare("UPDATE users SET role='super_admin' WHERE id=?").run(firstAdmin.id);
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON tasks(user_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_sort ON tasks(user_id, sort_order, id);
    CREATE INDEX IF NOT EXISTS idx_tasks_scheduled ON tasks(scheduled_at);
    CREATE INDEX IF NOT EXISTS idx_tasks_batch_id ON tasks(batch_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_activity_log_task_id ON activity_log(task_id);
    CREATE INDEX IF NOT EXISTS idx_activity_log_user_created ON activity_log(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys(user_id);
  `);

  runMigrations();
  // A queued task without a channel cannot be uploaded. Older Lyrics Video jobs
  // are restored to a user-actionable pending state instead of appearing stuck.
  db.prepare("UPDATE tasks SET status='pending', error=NULL WHERE status='queued' AND channel_id IS NULL").run();
  console.log('[db] Database siap di', DB_PATH);
}

init();

const cleanupTimer = setInterval(() => {
  try {
    const now = Math.floor(Date.now() / 1000);
    const deletedSessions = db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
    if (deletedSessions.changes > 0) {
      console.log(`[cleanup] Dihapus ${deletedSessions.changes} sesi expired`);
    }
    const cutoff90d = now - (90 * 24 * 3600);
    const deletedLogs = db.prepare('DELETE FROM activity_log WHERE created_at < ?').run(cutoff90d);
    if (deletedLogs.changes > 0) {
      console.log(`[cleanup] Dihapus ${deletedLogs.changes} entri activity log lama (>90 hari)`);
    }
    const oauthCutoff = Date.now();
    const oauthStates = db.prepare("SELECT key, value FROM settings WHERE key LIKE 'oauth_state_%'").all();
    for (const row of oauthStates) {
      try {
        const parsed = JSON.parse(row.value);
        if (parsed.expiresAt && parsed.expiresAt < oauthCutoff) {
          db.prepare('DELETE FROM settings WHERE key=?').run(row.key);
        }
      } catch {}
    }
  } catch (e) {
    console.warn('[cleanup] Error saat cleanup:', e.message);
  }
}, 60 * 60 * 1000); // Setiap 1 jam
cleanupTimer.unref();

db.getSetting = function(key, userId = null) {
  if (userId) {
    const row = db.prepare('SELECT value FROM user_settings WHERE user_id=? AND key=?').get(userId, key);
    if (row !== undefined) return row.value;
  }
  
  const globalRow = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  if (globalRow !== undefined) return globalRow.value;

  const userSpecificKeys = {
    social_instagram: '',
    social_tiktok: '',
    social_facebook: '',
    contact_info: '',
    footer_presets: '[]',
    footer_active_preset: '',
    footer_enabled: '1',
    default_privacy: 'public',
    default_language: 'id',
    max_retries: '3',
    gemini_api_key: '',
    gemini_models: 'gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-2.5-flash-lite'
  };
  
  if (userSpecificKeys[key] !== undefined) {
    return userSpecificKeys[key];
  }
  
  return '';
};

module.exports = db;
