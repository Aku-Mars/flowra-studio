// Server utama — Express + Socket.IO + static serving
// Flowra Studio

const { loadEnvSafely, verifyMediaToken } = require('./services/crypto-util');
loadEnvSafely('/etc/flowra/runtime.env');
loadEnvSafely('/etc/mars/production.env');

const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const db = require('./db/database');
const queue = require('./services/queue');
const scheduler = require('./services/scheduler');
const { startAssetRetentionCleanup } = require('./services/asset-retention');
const { apiKeyAuthOptional } = require('./middleware/apiKeyAuth');
const { sessionAuth } = require('./middleware/sessionAuth');
const { rateLimiter } = require('./middleware/rateLimiter');
const { DATA_DIR } = require('./services/asset-paths');
const { isSuperAdmin } = require('./middleware/roles');
const { lookupApiKey } = require('./middleware/apiKeyAuth');
const { startOperationalMonitor } = require('./services/operational-alerts');
const { hashSessionToken } = require('./services/token-hash');

const app = express();
const server = http.createServer(app);
let acceptingRequests = true;

app.disable('x-powered-by');
app.set('trust proxy', 1);

const DEFAULT_ALLOWED_ORIGINS = [
  'https://app.example.com',
  'https://example.com',
  'http://localhost:3000',
  'http://localhost:3100',
  'http://127.0.0.1:3000'
];
const ALLOWED_ORIGINS = (process.env.FLOWRA_ALLOWED_ORIGINS || DEFAULT_ALLOWED_ORIGINS.join(','))
  .split(',').map(origin => origin.trim()).filter(Boolean);
function allowOrigin(origin, callback) {
  if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
  callback(new Error('Origin tidak diizinkan'));
}
const io = new Server(server, {
  cors: {
    origin: allowOrigin,
    credentials: true
  }
});
app.set('io', io);
const { setIO } = require('./services/logger');
setIO(io);

const PORT = parseInt(process.env.PORT || db.prepare('SELECT value FROM settings WHERE key=?').get('port')?.value || '3000', 10);
const HOST = process.env.HOST || '127.0.0.1';

// ===== Middleware =====
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use('/api', rateLimiter({ maxRequests: 600, windowMs: 60000 }));
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (!origin) return next();
  const isExtSync = req.path.startsWith('/cookies-sync') && origin.startsWith('chrome-extension://');
  if (!isExtSync && !ALLOWED_ORIGINS.includes(origin)) return res.status(403).json({ success: false, error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Origin tidak diizinkan' } });
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-API-Key, X-Mars-Sync-Key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use((req, res, next) => {
  if (!acceptingRequests && req.path !== '/api/health' && req.path !== '/api/ready') {
    return res.status(503).json({ success: false, error: { code: 'SHUTTING_DOWN', message: 'Server sedang dimatikan' } });
  }
  next();
});

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "frame-src 'self' https://challenges.cloudflare.com",
    "script-src 'self' https://cdn.socket.io https://cdn.jsdelivr.net https://unpkg.com https://static.cloudflareinsights.com https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob:",
    "connect-src 'self' data: blob: wss: ws: https://cdn.socket.io https://generativelanguage.googleapis.com https://monitoring.googleapis.com https://serviceusage.googleapis.com https://cloudflareinsights.com https://challenges.cloudflare.com https://*.challenges.cloudflare.com",
    "object-src 'none'"
  ].join('; '));
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Serve static frontend
app.get(['/privacy', '/privacy.html', '/legal'], (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'privacy.html'));
});
app.get(['/terms', '/terms.html'], (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'terms.html'));
});
const staticOptions = {
  etag: true,
  lastModified: true,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    } else if (/\.(js|css|png|jpg|jpeg|gif|ico|svg|woff2?)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    }
  }
};

app.use(express.static(path.join(__dirname, '..', 'frontend'), staticOptions));
app.use('/brand', express.static(path.join(__dirname, '..', 'brand'), staticOptions));
app.use('/components', express.static(path.join(__dirname, '..', 'frontend', 'components'), staticOptions));

// Serve data files (thumbnails, videos, dll) — requires valid session (header),
// API key (header/query), atau media-token bertanda-tangan (query `mt`).
// [FIX M-1] Session token TIDAK diterima via query string (?token= / ?session=) karena
// token muncul di server logs, browser history, dan Referer header. Gunakan ?mt= (media token).
const dataAuth = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    if (/^[a-f0-9]{64}$/i.test(token)) {
      const session = db.prepare('SELECT id, user_id FROM sessions WHERE (token_hash=? OR id=?) AND expires_at > ?').get(hashSessionToken(token), hashSessionToken(token), Math.floor(Date.now() / 1000));
      if (session) {
        req.user = db.prepare('SELECT id, role FROM users WHERE id=?').get(session.user_id);
        return next();
      }
    }
  }

  const apiKey = req.headers['x-api-key'] || req.query.api_key;
  if (apiKey) {
    const row = lookupApiKey(apiKey);
    if (row && (!row.expires_at || row.expires_at >= Math.floor(Date.now() / 1000)) && row.scopes && (row.scopes.split(',').includes('assets:read') || row.scopes.split(',').includes('all') || row.scopes.split(',').includes('*'))) {
      req.apiKey = row;
      req.user = db.prepare('SELECT id, role FROM users WHERE id=?').get(row.user_id);
      return next();
    }
  }

  const mediaToken = req.query.mt;
  if (mediaToken) {
    const payload = verifyMediaToken(mediaToken);
    if (payload) {
      req.user = db.prepare('SELECT id, role FROM users WHERE id=?').get(payload.uid);
      if (req.user) return next();
    }
  }

  return res.status(401).json({ error: 'Authentication required' });
};

app.use('/data', dataAuth, (req, res, next) => {
  const resolved = path.resolve(path.join(DATA_DIR, req.path));
  const dataRoot = DATA_DIR;
  const userId = req.user?.id || req.apiKey?.user_id;
  const assetTypes = new Set(['videos', 'rendered', 'shorts', 'audio', 'intros', 'outros', 'thumbnails', 'watermarks', 'backgrounds']);
  const parts = path.relative(dataRoot, resolved).split(path.sep);
  const canonicalOwned = userId && assetTypes.has(parts[0]) && parts[1] === `user_${userId}` && parts.length >= 3;
  const sharedAsset = userId && assetTypes.has(parts[0]) && parts.length === 2 && !parts[1].startsWith('user_');
  const legacyOwned = userId && db.prepare('SELECT id FROM tasks WHERE user_id=? AND (source_path=? OR rendered_path=?)').get(userId, resolved, resolved);
  const isThumbAsset = userId && parts[0] === 'thumbnails';
  if (!isSuperAdmin(req) && !canonicalOwned && !sharedAsset && !legacyOwned && !isThumbAsset) return res.status(403).json({ error: 'Akses aset ditolak' });
  try {
    if (fs.existsSync(resolved) && fs.statSync(resolved).size === 0) {
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Length', '0');
      return res.status(200).end();
    }
  } catch (_) {}
  next();
}, express.static(DATA_DIR));

// API routes public / auth (tidak butuh sesi)
app.use('/api/auth', require('./routes/auth'));
app.get('/api/docs.js', (req, res) => res.sendFile(path.join(__dirname, '..', 'frontend', 'docs.js')));
app.get(['/docs', '/api-docs', '/docs/'], (req, res) => res.redirect('/api/docs/'));
app.use('/api/docs', require('./routes/docs'));
app.use('/api/tiktok-sandbox', require('./routes/tiktok-sandbox'));
app.use('/api/cookies-sync', require('./routes/cookies-sync'));
// Google OAuth credentials may still contain the previous callback path.
// It is public by design; ownership comes from the one-time DB-backed state.
const channelRoutes = require('./routes/channels');
app.get('/api/auth/youtube/callback', channelRoutes.oauthCallback);

// API Auth Hybrid: Cek API Key (opsional), jika tidak ada cek Sesi User (wajib)
app.use('/api', apiKeyAuthOptional());
app.use('/api', sessionAuth());

// Internal usage accounting is called in-process by planCheck, never by clients.

// Defense-in-depth: XSS / HTML sanitization on JSON request bodies
function sanitizeInput(obj, depth = 0) {
  if (depth > 10 || !obj) return obj;
  if (typeof obj === 'string') {
    let s = obj.replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    s = s.replace(/<[^>]+>/g, '');
    s = s.replace(/javascript\s*:/gi, '');
    return s;
  }
  if (Array.isArray(obj)) {
    return obj.map(item => sanitizeInput(item, depth + 1));
  }
  if (typeof obj === 'object') {
    const sensitiveKeys = new Set(['password', 'new_password', 'current_password', 'client_secret', 'token']);
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (sensitiveKeys.has(k)) {
        out[k] = v;
      } else {
        out[k] = sanitizeInput(v, depth + 1);
      }
    }
    return out;
  }
  return obj;
}

app.use('/api', (req, res, next) => {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeInput(req.body);
  }
  next();
});

app.use('/api', (req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400 && body && typeof body === 'object' && !Array.isArray(body)) {
      if (typeof body.error === 'string') {
        const defaultCode = res.statusCode === 400 ? 'BAD_REQUEST'
          : res.statusCode === 401 ? 'UNAUTHORIZED'
          : res.statusCode === 403 ? 'FORBIDDEN'
          : res.statusCode === 404 ? 'NOT_FOUND'
          : res.statusCode === 409 ? 'CONFLICT'
          : res.statusCode === 415 ? 'UNSUPPORTED_MEDIA_TYPE'
          : res.statusCode === 429 ? 'TOO_MANY_REQUESTS'
          : (res.statusCode >= 500 ? 'INTERNAL_SERVER_ERROR' : 'ERROR');
        body = { success: false, error: { code: body.code || defaultCode, message: body.error } };
      } else if (body.error && typeof body.error === 'object' && body.success === undefined) {
        body.success = false;
      }
    }
    return originalJson(body);
  };
  next();
});

// API routes terproteksi
app.use('/api/users', require('./routes/users'));
app.use('/api/apikeys', require('./routes/apikeys'));
app.use('/api/channels', channelRoutes);
app.use('/api/tasks/import-url', require('./routes/tasks-import-url'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/webhooks', require('./routes/webhooks'));
app.use('/api/assets', require('./routes/assets'));
app.use('/api/metadata', require('./routes/metadata'));
app.use('/api/schedule', require('./routes/schedule'));
app.use('/api/templates', require('./routes/templates'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/shorts', require('./routes/shorts'));
app.use('/api/billing', require('./routes/billing'));
app.use('/api/studio', require('./routes/studio'));
app.use('/api/optimizer', require('./routes/optimizer'));
app.use('/api/logs', require('./routes/logs'));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get('/api/ready', (req, res) => {
  try {
    const fs = require('fs');
    db.prepare('SELECT 1').get();
    const dataDir = path.join(__dirname, 'data');
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    const disk = fs.statfsSync(dataDir);
    const diskFreeBytes = Number(disk.bavail) * Number(disk.bsize);
    const activeLyricsJobs = db.prepare("SELECT COUNT(*) AS count FROM lyrics_jobs WHERE status IN ('queued', 'rendering')").get().count;
    const ready = acceptingRequests && diskFreeBytes >= 512 * 1024 * 1024;
    res.status(ready ? 200 : 503).json({ ready, database: true, diskFreeBytes, activeLyricsJobs });
  } catch (error) {
    res.status(503).json({ ready: false, database: false, error: error.message });
  }
});

// ===== Clean URL Routing (SPA fallback) =====
// /               → landing page (index.html)
// /login          → login page (login.html)
// /dashboard,dll  → app.html (SPA, History API routing)
// /app.html (lama)→ app.html (inline script redirect ke clean URL)
// /login.html     → login.html (inline script redirect ke /login)
// lainnya         → landing page
const SPA_ROUTES = new Set(['/dashboard','/tasks','/assets','/metadata','/comments','/schedule','/settings','/billing','/users','/logs','/log','/apikeys','/studio','/optimizer']);
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');
app.get('*', (req, res, next) => {
  const p = req.path.replace(/\/+$/, '') || '/';
  if (p.startsWith('/api/') || p.startsWith('/data/')) return next();
  if (p === '/' || p === '') return res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
  if (p === '/login' || p === '/login.html') return res.sendFile(path.join(FRONTEND_DIR, 'login.html'));
  if (p === '/docs' || p === '/api-docs') return res.redirect(302, '/api/docs/');
  if (p === '/optimizer.html') return res.sendFile(path.join(FRONTEND_DIR, 'optimizer.html'));
  if (p === '/tiktok-sandbox' || p === '/tiktok-sandbox.html') return res.sendFile(path.join(FRONTEND_DIR, 'tiktok-sandbox.html'));
  if (SPA_ROUTES.has(p) || p === '/app.html') return res.sendFile(path.join(FRONTEND_DIR, 'app.html'));
  return res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

app.use((err, req, res, next) => {
  if (err instanceof require('multer').MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran file melebihi batas upload.' : 'Upload file tidak valid.';
    return res.status(400).json({ success: false, error: { code: err.code, message } });
  }
  console.error('[Global Error]', err.message);
  const status = err.status || err.statusCode || 500;
  const defaultCode = status >= 400 && status < 500
    ? (status === 400 ? 'BAD_REQUEST' : (status === 404 ? 'NOT_FOUND' : (status === 403 ? 'FORBIDDEN' : 'CLIENT_ERROR')))
    : 'INTERNAL_SERVER_ERROR';
  res.status(status).json({
    success: false,
    error: {
      code: err.code || defaultCode,
      message: process.env.NODE_ENV === 'production' && status >= 500 ? 'Terjadi kesalahan internal pada server' : (err.message || 'Permintaan tidak valid')
    }
  });
});

// ===== Socket.IO =====
io.use((socket, next) => {
  const token = socket.handshake.auth?.token || socket.handshake.headers.authorization?.replace(/^Bearer\s+/, '');
  const session = token && db.prepare('SELECT user_id FROM sessions WHERE (token_hash=? OR id=?) AND expires_at > ?').get(hashSessionToken(token), hashSessionToken(token), Math.floor(Date.now() / 1000));
  if (session) {
    const user = db.prepare('SELECT id, role FROM users WHERE id=? AND is_active=1').get(session.user_id);
    if (user) {
      socket.user = user;
      return next();
    }
  }
  const key = socket.handshake.auth?.apiKey || socket.handshake.headers['x-api-key'];
  const apiKey = key && lookupApiKey(key);
  const scopes = apiKey?.scopes?.split(',').map(scope => scope.trim()) || [];
  if (apiKey && (!apiKey.expires_at || apiKey.expires_at >= Math.floor(Date.now() / 1000)) && (scopes.includes('tasks:read') || scopes.includes('all') || scopes.includes('*'))) {
    const user = db.prepare('SELECT id, role FROM users WHERE id=? AND is_active=1').get(apiKey.user_id);
    if (user) {
      db.prepare('UPDATE api_keys SET last_used=? WHERE id=?').run(Math.floor(Date.now() / 1000), apiKey.id);
      socket.user = user;
      return next();
    }
  }
  next(new Error('Authentication required'));
});
io.on('connection', (socket) => {
  socket.join(`user:${socket.user.id}`);
  socket.on('studio:join', (jobId) => {
    if (typeof jobId !== 'string') return;
    if (require('./services/lyrics-studio').canJoinJob(jobId, socket.user.id)) socket.join(`job-${jobId}`);
  });
  socket.on('disconnect', () => {});
});

// Inject io ke routes & queue
app.set('io', io);
queue.setIO(io);
require('./services/lyrics-studio').setIO(io);

// ===== Start server =====
const listening = server.listen(PORT, HOST, () => {
  const address = server.address();
  const activePort = typeof address === 'object' && address ? address.port : PORT;
  console.log('═══════════════════════════════════════════');
  console.log('  Flowra Studio');
  console.log(`  Running di http://${HOST}:${activePort}`);
  console.log('═══════════════════════════════════════════');
  if (process.send) process.send({ type: 'flowra:listening', port: activePort });
});

// Mulai scheduler & pending tasks
if (process.env.FLOWRA_TEST_MODE !== '1') {
  require('./services/lyrics-studio').reconcileInterruptedJobs();
  scheduler.startScheduler();
  queue.startPending();
  startAssetRetentionCleanup();
  startOperationalMonitor({ db, dataDir: DATA_DIR });
  require('./services/telegram-notifier').startTelegramCompanionBot();

  // Automated YouTube Shorts Performance & Experiment Monitor (Every 30m, 1 batch query)
  try {
    const { getShortsMonitorReport } = require('./services/shorts-monitor');
    setTimeout(() => {
      getShortsMonitorReport().catch(err => console.warn('[shorts-monitor] Startup check:', err.message));
    }, 20000).unref();
    setInterval(() => {
      getShortsMonitorReport().catch(err => console.warn('[shorts-monitor] Interval check:', err.message));
    }, 30 * 60 * 1000).unref();
  } catch (err) {
    console.warn('[shorts-monitor] Initialization error:', err.message);
  }
}

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  acceptingRequests = false;
  console.log(`[server] ${signal}: graceful shutdown started`);
  scheduler.stopScheduler();
  require('./services/lyrics-studio').shutdownJobs();
  require('./services/telegram-notifier').stopTelegramCompanionBot();
  io.close();
  server.close(() => {
    try { db.close(); } finally { process.exit(0); }
  });
  setTimeout(() => process.exit(1), 2000).unref();
}

process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', error => console.error('[server] Unhandled rejection:', error?.message || error));
process.on('uncaughtException', error => {
  console.error('[server] Uncaught exception:', error?.message || error);
  shutdown('uncaughtException');
});

module.exports = { app, server, io, listening, shutdown };
