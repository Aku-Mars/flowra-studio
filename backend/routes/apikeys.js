const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../db/database');
const { digestApiKey, apiKeyPrefix } = require('../services/api-key-crypto');
const logger = require('../services/logger');

const VALID_SCOPES = ['all', 'tasks:read', 'tasks:write', 'shorts:create', 'assets:read', 'assets:write', 'stats:read', 'youtube:read', 'lyrics:read', 'lyrics:write', 'billing:read', 'webhooks:manage', 'metadata:read', 'metadata:write'];

function generateKey() {
  return 'sk_live_' + crypto.randomBytes(24).toString('hex');
}

// Key lifecycle is deliberately session-only: a key cannot enumerate, mint,
// or delete keys (including keys belonging to another tenant).
router.use((req, res, next) => {
  if (req.apiKey || !req.user?.id || !req.sessionToken) {
    return res.status(403).json({ error: 'Pengelolaan API key memerlukan sesi pengguna' });
  }
  next();
});

router.get('/', (req, res) => {
  const keys = db.prepare(`
    SELECT id, name, key_prefix, scopes, last_used, created_at, expires_at, is_active
    FROM api_keys WHERE user_id=? ORDER BY created_at DESC
  `).all(req.user.id);
  res.json(keys);
});

const { checkApiKeyLimit } = require('../middleware/planCheck');

router.post('/', checkApiKeyLimit, (req, res) => {
  const { name, expires_at = null, scopes = ['all'] } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Nama key wajib diisi' });
  }
  const requestedScopes = Array.isArray(scopes)
    ? scopes
    : String(scopes).split(',').map(scope => scope.trim()).filter(Boolean);
  const scopeList = [...new Set(requestedScopes)];
  if (scopeList.length === 0 || scopeList.some(scope => !VALID_SCOPES.includes(scope))) {
    return res.status(400).json({ error: 'Scope API key tidak valid' });
  }
  if (scopeList.includes('all') && scopeList.length > 1) {
    return res.status(400).json({ error: 'Scope all tidak boleh digabung dengan scope lain' });
  }
  const userId = req.user.id;

  const key = generateKey();
  const info = db.prepare('INSERT INTO api_keys (name, key, key_prefix, scopes, expires_at, user_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(name.trim(), digestApiKey(key), apiKeyPrefix(key), scopeList.join(','), expires_at || null, userId);

  logger.logInfo('auth', 'create_api_key', `API Key "${name.trim()}" created (prefix: ${apiKeyPrefix(key)}...)`, {
    req,
    userId,
    details: { keyId: info.lastInsertRowid, name: name.trim(), scopes: scopeList }
  });

  res.json({ id: info.lastInsertRowid, name: name.trim(), key, scopes: scopeList.join(','), expires_at: expires_at || null });
});

router.delete('/:id', (req, res) => {
  const key = db.prepare('SELECT user_id, name FROM api_keys WHERE id=?').get(req.params.id);
  if (!key) return res.status(404).json({ error: 'API key tidak ditemukan' });
  if (key.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Akses ditolak' });
  }

  db.prepare('DELETE FROM api_keys WHERE id=?').run(req.params.id);

  logger.logWarn('auth', 'delete_api_key', `API Key "${key.name || req.params.id}" revoked`, {
    req,
    userId: req.user.id,
    details: { keyId: req.params.id, name: key.name }
  });

  res.json({ success: true });
});

module.exports = router;
