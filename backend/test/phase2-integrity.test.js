const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const Database = require('better-sqlite3');

test('database exposes versioned phase 2 schema without deleting existing records', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowra-migration-'));
  const dbPath = path.join(tempDir, 'database.sqlite');
  const backendDir = path.join(__dirname, '..');
  const env = { ...process.env, NODE_ENV: 'test', FLOWRA_DB_PATH: dbPath, FLOWRA_DATA_DIR: path.join(tempDir, 'data') };
  const initialize = () => spawnSync(process.execPath, ['-e', "require('./db/database').close()"], {
    cwd: backendDir,
    env,
    encoding: 'utf8'
  });

  try {
    let result = initialize();
    assert.equal(result.status, 0, result.stderr);
    let db = new Database(dbPath);
    db.prepare("INSERT INTO users (username, password_hash, role) VALUES ('migration-user', 'hash', 'user')").run();
    const userId = db.prepare("SELECT id FROM users WHERE username='migration-user'").get().id;
    db.prepare("INSERT INTO tasks (source_path, metadata_title, user_id) VALUES ('preserved.mp4', 'preserve me', ?)").run(userId);
    db.prepare('DELETE FROM schema_migrations WHERE version IN (2, 3)').run();
    db.prepare("INSERT INTO api_keys (name, key, scopes, user_id) VALUES ('legacy', 'flw_test_redacted_key_000000', 'all', ?)").run(userId);
    db.prepare("INSERT INTO quota_usage (channel_id, units_used, date, quota_type, operation) VALUES (NULL, 1600, '2026-07-28', 'youtube_api', 'videos.insert')").run();
    db.close();

    result = initialize();
    assert.equal(result.status, 0, result.stderr);
    db = new Database(dbPath, { readonly: true });
    assert.equal(db.prepare("SELECT metadata_title FROM tasks WHERE source_path='preserved.mp4'").get().metadata_title, 'preserve me');
    assert.deepEqual(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(row => row.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.notEqual(db.prepare("SELECT key FROM api_keys WHERE name='legacy'").get().key, 'flw_test_redacted_key_000000');
    assert.deepEqual(
      db.prepare("SELECT units_used, quota_type FROM quota_usage WHERE operation='videos.insert'").get(),
      { units_used: 1, quota_type: 'video_upload' }
    );
    for (const table of ['batches', 'upload_attempts', 'webhook_deliveries', 'email_otps']) {
      assert.ok(db.prepare('SELECT name FROM sqlite_master WHERE type=\'table\' AND name=?').get(table));
    }
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_tasks_upload_key'").get());
    assert.ok(db.prepare('PRAGMA table_info(plan_usage)').all().some(row => row.name === 'lyrics_videos'));
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='lyrics_jobs'").get());
    assert.ok(db.prepare('PRAGMA table_info(lyrics_jobs)').all().some(row => row.name === 'duration_ms'));
    assert.equal(db.pragma('foreign_key_check').length, 0);
    db.close();
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch (_) {}
  }
});
