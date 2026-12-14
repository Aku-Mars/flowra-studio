#!/usr/bin/env node
const path = require('path');
const { spawnSync } = require('child_process');
const Database = require(path.join(__dirname, '..', 'backend', 'node_modules', 'better-sqlite3'));

const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');
const confirmed = args.has('--preserve-users-and-api-keys');
const preserveSessions = args.has('--preserve-sessions');
const dbPathArg = process.argv.indexOf('--database');
const dbPath = path.resolve(dbPathArg >= 0 && process.argv[dbPathArg + 1]
  ? process.argv[dbPathArg + 1]
  : process.env.FLOWRA_DB_PATH || path.join(__dirname, '..', 'backend', 'db', 'database.sqlite'));

if (args.has('--help')) {
  console.log(`Flowra clean application-data reset

Usage:
  node scripts/reset-application-data.cjs [--database <file>]
  node scripts/reset-application-data.cjs --apply --preserve-users-and-api-keys [--preserve-sessions] [--database <file>]

Preserved:
  users, api_keys, schema_migrations, and optionally sessions

Deleted:
  channels/OAuth tokens, tasks, batches, upload attempts, templates,
  schedules, activity/quota/usage, invoices, webhooks/deliveries/logs,
  render presets, user settings, and global settings.

The command is dry-run unless both confirmation flags are supplied.`);
  process.exit(0);
}

const db = new Database(dbPath, { fileMustExist: true });
db.pragma('foreign_keys = ON');

function snapshot() {
  return {
    users: db.prepare('SELECT COUNT(id) AS count FROM users').get().count,
    usersByRole: db.prepare('SELECT role, COUNT(id) AS count FROM users GROUP BY role ORDER BY role').all(),
    apiKeys: db.prepare('SELECT COUNT(id) AS count FROM api_keys').get().count,
    activeApiKeys: db.prepare('SELECT COUNT(id) AS count FROM api_keys WHERE is_active=1').get().count,
    sessions: db.prepare('SELECT COUNT(id) AS count FROM sessions').get().count,
    userFingerprint: db.prepare("SELECT COALESCE(GROUP_CONCAT(id || ':' || role || ':' || is_active, '|'),'') AS value FROM (SELECT id, role, is_active FROM users ORDER BY id)").get().value,
    apiKeyFingerprint: db.prepare("SELECT COALESCE(GROUP_CONCAT(id || ':' || key || ':' || is_active, '|'),'') AS value FROM (SELECT id, key, is_active FROM api_keys ORDER BY id)").get().value
  };
}

const before = snapshot();
console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', database: dbPath, preserve: { users: before.users, usersByRole: before.usersByRole, apiKeys: before.apiKeys, activeApiKeys: before.activeApiKeys, sessions: preserveSessions ? before.sessions : 0 } }));

if (!apply) {
  db.close();
  process.exit(0);
}
if (!confirmed) {
  db.close();
  console.error('Refusing reset: add --preserve-users-and-api-keys.');
  process.exit(2);
}

const tables = [
  'webhook_logs', 'webhook_deliveries', 'webhooks',
  'upload_attempts', 'activity_log', 'schedule_config', 'tasks', 'batches',
  'channels', 'templates', 'render_presets', 'quota_usage', 'invoices',
  'plan_usage', 'user_settings', 'settings'
];
if (!preserveSessions) tables.push('sessions');

db.transaction(() => {
  for (const table of tables) db.prepare(`DELETE FROM ${table}`).run();
  const resetSequence = db.prepare('DELETE FROM sqlite_sequence WHERE name=?');
  for (const table of tables) resetSequence.run(table);
})();

const after = snapshot();
if (before.userFingerprint !== after.userFingerprint || before.apiKeyFingerprint !== after.apiKeyFingerprint) {
  db.close();
  throw new Error('Preserved users or API keys changed during reset. Restore the verified backup.');
}
const integrity = db.pragma('integrity_check');
const foreignKeyViolations = db.pragma('foreign_key_check').length;
db.close();

const backendDir = path.join(__dirname, '..', 'backend');
const initialize = spawnSync(process.execPath, ['-e', "require('./db/database').close()"], {
  cwd: backendDir,
  env: { ...process.env, FLOWRA_DB_PATH: dbPath },
  encoding: 'utf8'
});
if (initialize.status !== 0) throw new Error(`Default settings reinitialization failed: ${initialize.stderr}`);

console.log(JSON.stringify({ reset: 'completed', preserved: { users: after.users, usersByRole: after.usersByRole, apiKeys: after.apiKeys, activeApiKeys: after.activeApiKeys, sessions: preserveSessions ? after.sessions : 0 }, integrity, foreignKeyViolations }));
