// One-time server-local migration of legacy SQLite secrets into root-only env.
const fs = require('fs');
const path = require('path');
const db = require('../db/database');

const target = process.env.FLOWRA_RUNTIME_ENV_PATH || '/etc/flowra/runtime.env';
const rows = db.prepare('SELECT key, value FROM settings WHERE key IN (?, ?)').all('token_encryption_key', 'media_token_secret');
const values = Object.fromEntries(rows.map(row => [row.key, row.value]));
if (!values.token_encryption_key || !values.media_token_secret) {
  throw new Error('Legacy Flowra secrets tidak lengkap; migration dibatalkan.');
}
fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
fs.writeFileSync(target, `FLOWRA_ENC_KEY=${values.token_encryption_key}\nFLOWRA_MEDIA_SECRET=${values.media_token_secret}\n`, { mode: 0o600 });
fs.chmodSync(target, 0o600);
db.close();
