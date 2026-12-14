// Crypto utilities — AES-256-GCM encryption for tokens-at-rest + HMAC-signed
// short-lived media tokens for /data static serving (browsers can't send the
// Authorization header on <img>/<video> tags).
//
// Production secrets must come from the protected runtime environment. Legacy
// SQLite fallback remains only for local development compatibility.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../db/database');

function loadEnvSafely(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#')) {
          const eq = trimmed.indexOf('=');
          if (eq > 0) {
            const key = trimmed.slice(0, eq).trim();
            const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
            if (process.env[key] === undefined) {
              process.env[key] = val;
            }
          }
        }
      }
    }
  } catch (_) {}
}

loadEnvSafely('/etc/mars/production.env');
loadEnvSafely('/etc/flowra/runtime.env');
loadEnvSafely(path.join(__dirname, '..', '.env'));
loadEnvSafely(path.join(__dirname, '..', '..', '.env'));

const ENC_PREFIX = 'enc:v1:';

// ----- persistent secret management -----
function getOrCreateSecret(settingKey, envKey, bytes = 32) {
  if (!process.env[envKey]) {
    loadEnvSafely('/etc/mars/production.env');
loadEnvSafely('/etc/flowra/runtime.env');
    loadEnvSafely(path.join(__dirname, '..', '.env'));
    loadEnvSafely(path.join(__dirname, '..', '..', '.env'));
  }
  if (process.env[envKey]) {
    const v = process.env[envKey].trim();
    // accept hex; if not 32 bytes hex, hash it down to 32 bytes
    if (/^[0-9a-fA-F]{64}$/.test(v)) return Buffer.from(v, 'hex');
    return crypto.createHash('sha256').update(v).digest();
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`${envKey} wajib diatur pada environment production yang terlindungi.`);
  }
  let row = db.prepare('SELECT value FROM settings WHERE key=?').get(settingKey);
  if (!row || !row.value) {
    const generated = crypto.randomBytes(bytes).toString('hex');
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(settingKey, generated);
    row = { value: generated };
  }
  return Buffer.from(row.value, 'hex');
}

let _encKey = null;
function encKey() {
  if (!_encKey) _encKey = getOrCreateSecret('token_encryption_key', 'FLOWRA_ENC_KEY');
  return _encKey;
}

let _mediaSecret = null;
function mediaSecret() {
  if (!_mediaSecret) _mediaSecret = getOrCreateSecret('media_token_secret', 'FLOWRA_MEDIA_SECRET');
  return _mediaSecret;
}

// ----- AES-256-GCM encrypt/decrypt (for OAuth tokens at rest) -----
function encrypt(plain) {
  if (plain === null || plain === undefined || plain === '') return plain;
  const text = String(plain);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const ct = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ENC_PREFIX + iv.toString('hex') + ':' + tag.toString('hex') + ':' + ct.toString('hex');
}

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(ENC_PREFIX);
}

function decrypt(value) {
  // Backward-compat: return plaintext (legacy unencrypted tokens) as-is.
  if (!isEncrypted(value)) return value;
  try {
    const body = value.slice(ENC_PREFIX.length);
    const [ivHex, tagHex, ctHex] = body.split(':');
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const ct = Buffer.from(ctHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  } catch (e) {
    throw new Error('Gagal dekripsi token: ' + e.message);
  }
}

// ----- HMAC-signed media token (for /data serving) -----
// Token format: base64url({uid,exp}).base64url(hmac)
function signMediaToken(userId, ttlSeconds = 86400 * 7) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp })).toString('base64url');
  const hmac = crypto.createHmac('sha256', mediaSecret()).update(payload).digest('base64url');
  return `${payload}.${hmac}`;
}

function verifyMediaToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadStr, signature] = parts;
  const expectedSig = crypto.createHmac('sha256', mediaSecret()).update(payloadStr).digest('base64url');
  try {
    const sigA = Buffer.from(signature);
    const sigB = Buffer.from(expectedSig);
    if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
      return null;
    }
  } catch {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payloadStr, 'base64url').toString('utf8'));
    if (!data.uid || !data.exp) return null;
    if (Math.floor(Date.now() / 1000) > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

module.exports = {
  encrypt,
  decrypt,
  isEncrypted,
  signMediaToken,
  verifyMediaToken,
  getOrCreateSecret,
  loadEnvSafely
};
