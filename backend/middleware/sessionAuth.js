const db = require('../db/database');
const { hashSessionToken } = require('../services/token-hash');

const PUBLIC_PATHS = [
  '/api/health',
  '/api/auth/login',
  '/api/auth/register',
  '/api/ready',
  '/api/docs',
  '/api/channels/oauth/callback',
  '/api/auth/youtube/callback',
  '/api/tiktok-sandbox/callback',
  '/api/billing/webhook'
];

function sessionAuth() {
  return (req, res, next) => {
    if (req.apiKey)
      return next();

    const cleanPath = req.originalUrl.split('?')[0].replace(/\/$/, '');
    if (PUBLIC_PATHS.includes(cleanPath) || cleanPath.startsWith('/api/docs')) {
      return next();
    }

    let token = '';
    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7);
    } else if (cleanPath === '/api/assets/thumbnail') {
      if (req.query.mt) {
        try {
          const { verifyMediaToken } = require('../services/crypto-util');
          const payload = verifyMediaToken(req.query.mt);
          if (payload && payload.uid) {
            const user = db.prepare('SELECT id, username, role, daily_limit, plan, plan_expires_at FROM users WHERE id=? AND is_active=1').get(payload.uid);
            if (user) {
              req.user = user;
              return next();
            }
          }
        } catch (_) {}
      }
      if (req.query.token && /^[a-f0-9]{64}$/i.test(req.query.token)) {
        token = req.query.token;
      }
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Token sesi diperlukan. Silakan login.' }
      });
    }

    if (!/^[a-f0-9]{64}$/i.test(token)) {
      return res.status(401).json({ success: false, error: { code: 'INVALID_SESSION', message: 'Sesi tidak valid' } });
    }

    res.setHeader('Cache-Control', 'no-store');

    const tokenHash = hashSessionToken(token);
    const session = db.prepare('SELECT * FROM sessions WHERE token_hash=? OR id=?').get(tokenHash, tokenHash);
    if (!session) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_SESSION', message: 'Sesi tidak valid' }
      });
    }

    if (session.expires_at < Math.floor(Date.now() / 1000)) {
      db.prepare('DELETE FROM sessions WHERE token_hash=? OR id=?').run(tokenHash, tokenHash);
      return res.status(401).json({
        success: false,
        error: { code: 'SESSION_EXPIRED', message: 'Sesi sudah kadaluarsa, silakan login kembali' }
      });
    }

    const user = db.prepare('SELECT id, username, role, daily_limit, plan, plan_expires_at FROM users WHERE id=? AND is_active=1').get(session.user_id);
    if (!user) {
      db.prepare('DELETE FROM sessions WHERE token_hash=? OR id=?').run(tokenHash, tokenHash);
      return res.status(401).json({
        success: false,
        error: { code: 'USER_INACTIVE', message: 'Pengguna dinonaktifkan atau tidak ditemukan' }
      });
    }

    req.user = user;
    req.sessionToken = tokenHash;
    next();
  };
}

module.exports = { sessionAuth };
