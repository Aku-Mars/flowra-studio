const db = require('../db/database');
const { matchesApiKey, apiKeyPrefix } = require('../services/api-key-crypto');

const PUBLIC_ROUTES = ['/api/health'];
const APIKEY_ROUTES = ['/api/apikeys', '/api/webhooks'];

function canAccessKey(scopes, required) {
  if (!scopes || !required) return true;
  const list = typeof scopes === 'string' ? scopes.split(',').map(s => s.trim()) : scopes;
  return list.includes('*') || list.includes(required);
}

// [PERF] Lookup API key langsung via kolom UNIQUE `key` (indexed) alih-alih
// memuat seluruh baris lalu di-loop. Tetap verifikasi konstan-waktu pada hasil
// untuk menahan timing attack, lalu cek is_active.
function lookupApiKey(key) {
  const row = db.prepare('SELECT * FROM api_keys WHERE key_prefix=?').get(apiKeyPrefix(key));
  if (!row) return null;
  if (!matchesApiKey(row.key, key) || row.is_active !== 1) return null;
  return row;
}

function apiKeyAuth(requiredScope) {
  return (req, res, next) => {
    if (req.query.api_key !== undefined) {
      return res.status(400).json({
        success: false,
        error: { code: 'QUERY_API_KEY_NOT_ALLOWED', message: 'API key hanya boleh dikirim melalui header X-API-Key' }
      });
    }
    const key = req.headers['x-api-key'];

    if (key) {
      // [PERF] Lookup langsung via kolom UNIQUE `key` (indexed), bukan SELECT * ALL + loop.
      const row = lookupApiKey(key);

      if (!row) {
        return res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'API key tidak valid atau sudah dinonaktifkan' }
        });
      }

      if (row.expires_at && row.expires_at < Math.floor(Date.now() / 1000)) {
        return res.status(401).json({
          success: false,
          error: { code: 'KEY_EXPIRED', message: 'API key sudah expired' }
        });
      }

      if (requiredScope && !canAccessKey(row.scopes, requiredScope)) {
        return res.status(403).json({
          success: false,
          error: { code: 'INSUFFICIENT_SCOPE', message: 'API key tidak memiliki akses ke endpoint ini' }
        });
      }

      db.prepare('UPDATE api_keys SET last_used=? WHERE id=?').run(Math.floor(Date.now() / 1000), row.id);
      req.apiKey = row;
      return next();
    }

    return res.status(401).json({
      success: false,
      error: { code: 'MISSING_API_KEY', message: 'Header X-API-Key diperlukan' }
    });
  };
}

function apiKeyAuthOptional(requiredScope) {
  return (req, res, next) => {
    if (req.query.api_key !== undefined) {
      return res.status(400).json({
        success: false,
        error: { code: 'QUERY_API_KEY_NOT_ALLOWED', message: 'API key hanya boleh dikirim melalui header X-API-Key' }
      });
    }
    const key = req.headers['x-api-key'];
    if (!key) return next();
    const row = lookupApiKey(key);
    if (!row || (row.expires_at && row.expires_at < Math.floor(Date.now() / 1000))) return res.status(401).json({ error: 'API key tidak valid atau kedaluwarsa' });
    let scope = requiredScope;
    if (!scope) {
      if (req.path.startsWith('/assets')) scope = ['GET', 'HEAD'].includes(req.method) ? 'assets:read' : 'assets:write';
      else if (req.path.startsWith('/shorts')) scope = 'shorts:create';
      else if (req.path.startsWith('/tasks')) scope = ['GET', 'HEAD'].includes(req.method) ? 'tasks:read' : 'tasks:write';
      else if (req.path.startsWith('/channels/') && req.path.includes('/youtube/')) scope = 'youtube:read';
      else if (req.path.includes('stats') || req.path.startsWith('/settings/activity')) scope = 'stats:read';
      else if (req.path.startsWith('/studio')) scope = ['GET', 'HEAD'].includes(req.method) ? 'lyrics:read' : 'lyrics:write';
      else if (req.path.startsWith('/billing')) scope = 'billing:read';
      else if (req.path.startsWith('/webhooks')) scope = 'webhooks:manage';
      else if (req.path.startsWith('/templates') || req.path.startsWith('/metadata')) scope = ['GET', 'HEAD'].includes(req.method) ? 'metadata:read' : 'metadata:write';
      else scope = 'all';
    }
    if (!canAccessKey(row.scopes, scope) && !canAccessKey(row.scopes, 'all')) return res.status(403).json({ error: 'API key tidak memiliki scope yang diperlukan' });
    db.prepare('UPDATE api_keys SET last_used=? WHERE id=?').run(Math.floor(Date.now() / 1000), row.id);
    req.apiKey = row;
    next();
  };
}

module.exports = { apiKeyAuth, apiKeyAuthOptional, canAccessKey, lookupApiKey };
