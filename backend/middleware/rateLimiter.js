const { getClientIp } = require('../services/client-ip');
const defaults = { windowMs: 60000, maxRequests: 600, maxKeys: 10000 };

function getClientKey(req, prefix = '') {
  let key = null;
  if (req.apiKey?.id) {
    key = `key:${req.apiKey.id}`;
  } else {
    // Isolate per session / Bearer token so one tab doesn't exhaust the whole server
    const auth = req.headers?.authorization;
    if (auth && typeof auth === 'string') {
      const token = auth.replace(/^Bearer\s+/i, '').trim();
      if (token) key = `token:${token.slice(0, 32)}`;
    }
  }
  if (!key && (req.query?.token || req.query?.session)) {
    key = `token:${String(req.query.token || req.query.session).slice(0, 32)}`;
  }
  if (!key) {
    const ip = getClientIp(req);
    key = `ip:${ip}`;
  }
  return prefix ? `${prefix}:${key}` : key;
}

function rateLimiter(opts = {}) {
  const {
    windowMs = defaults.windowMs,
    maxRequests = defaults.maxRequests,
    maxKeys = defaults.maxKeys,
    prefix = '',
    message = null
  } = opts;
  const store = new Map();

  return (req, res, next) => {
    const key = getClientKey(req, prefix);
    const now = Date.now();
    if (store.size >= maxKeys && !store.has(key)) {
      for (const [storedKey, timestamps] of store) {
        if (!timestamps.length || now - timestamps[timestamps.length - 1] >= windowMs) store.delete(storedKey);
        if (store.size < maxKeys) break;
      }
    }
    if (!store.has(key)) store.set(key, []);
    const timestamps = store.get(key).filter(t => now - t < windowMs);
    if (timestamps.length >= maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((windowMs - (now - timestamps[0])) / 1000));
      res.setHeader('Retry-After', retryAfter);
      res.setHeader('RateLimit-Limit', maxRequests);
      res.setHeader('RateLimit-Remaining', 0);
      res.setHeader('RateLimit-Reset', Math.ceil((now + windowMs) / 1000));
      return res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT',
          message: message || `Terlalu banyak request. Silakan coba lagi dalam ${retryAfter} detik.`
        }
      });
    }
    timestamps.push(now);
    store.set(key, timestamps);
    res.setHeader('RateLimit-Limit', maxRequests);
    res.setHeader('RateLimit-Remaining', Math.max(0, maxRequests - timestamps.length));
    next();
  };
}

module.exports = { rateLimiter, defaults, getClientKey };
