// Routes: Authentication (register, login, logout, profile)
const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../db/database');
const { sessionAuth } = require('../middleware/sessionAuth');
const { signMediaToken } = require('../services/crypto-util');
const { isAdminRole } = require('../middleware/roles');
const { hashPassword, verifyPassword } = require('../services/password');
const { logInfo, logSuccess, logWarn } = require('../services/logger');
const { getTurnstileConfig, verifyTurnstileToken } = require('../services/turnstile');
const { generateAndSaveOTP, verifyOTP } = require('../services/email-otp');
const { rateLimiter } = require('../middleware/rateLimiter');
const { getClientIp } = require('../services/client-ip');
const { hashSessionToken } = require('../services/token-hash');

// Formal IP-based rate limiters (MED-01 defense-in-depth)
const loginLimiter = rateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 15,
  prefix: 'auth:login',
  message: 'Terlalu banyak request login. Silakan tunggu 1 menit.'
});

const registerLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  prefix: 'auth:register',
  message: 'Terlalu banyak percobaan pendaftaran akun. Silakan coba lagi nanti.'
});

const sendOtpLimiter = rateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 5,
  prefix: 'auth:otp',
  message: 'Terlalu banyak permintaan OTP. Silakan tunggu 5 menit.'
});

const verifyOtpLimiter = rateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 10,
  prefix: 'auth:verify-otp',
  message: 'Terlalu banyak percobaan verifikasi kode OTP. Silakan tunggu 1 menit.'
});

const loginAttempts = new Map();
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 menit
const REGISTER_MAX_ATTEMPTS = 5;
const registerAttempts = new Map();
const otpAttempts = new Map();
const OTP_MAX_ATTEMPTS = 3;
const OTP_WINDOW_MS = 5 * 60 * 1000; // 5 menit

function checkLoginRateLimit(ip, username) {
  const now = Date.now();
  const ipAttempts = (loginAttempts.get(ip) || []).filter(t => now - t < LOGIN_WINDOW_MS);
  if (ipAttempts.length >= LOGIN_MAX_ATTEMPTS) {
    const oldestAttempt = Math.min(...ipAttempts);
    const retryAfter = Math.ceil((LOGIN_WINDOW_MS - (now - oldestAttempt)) / 1000);
    throw { code: 'RATE_LIMIT', retryAfter, reason: 'ip' };
  }

  if (username) {
    const userKey = `user:${username.toLowerCase().trim()}`;
    const userAttempts = (loginAttempts.get(userKey) || []).filter(t => now - t < LOGIN_WINDOW_MS);
    if (userAttempts.length >= LOGIN_MAX_ATTEMPTS) {
      const oldestAttempt = Math.min(...userAttempts);
      const retryAfter = Math.ceil((LOGIN_WINDOW_MS - (now - oldestAttempt)) / 1000);
      throw { code: 'RATE_LIMIT', retryAfter, reason: 'user' };
    }
  }
}

function recordFailedLogin(ip, username) {
  const now = Date.now();
  const ipAttempts = (loginAttempts.get(ip) || []).filter(t => now - t < LOGIN_WINDOW_MS);
  ipAttempts.push(now);
  loginAttempts.set(ip, ipAttempts);

  if (username) {
    const userKey = `user:${username.toLowerCase().trim()}`;
    const userAttempts = (loginAttempts.get(userKey) || []).filter(t => now - t < LOGIN_WINDOW_MS);
    userAttempts.push(now);
    loginAttempts.set(userKey, userAttempts);
  }
}

function clearLoginRateLimit(ip, username) {
  loginAttempts.delete(ip);
  if (username) {
    loginAttempts.delete(`user:${username.toLowerCase().trim()}`);
  }
}

function checkRegistrationRateLimit(ip) {
  const now = Date.now();
  const attempts = (registerAttempts.get(ip) || []).filter(t => now - t < LOGIN_WINDOW_MS);
  if (attempts.length >= REGISTER_MAX_ATTEMPTS) {
    return { limited: true, retryAfter: Math.ceil((LOGIN_WINDOW_MS - (now - attempts[0])) / 1000) };
  }
  attempts.push(now);
  registerAttempts.set(ip, attempts);
  return { limited: false };
}

function checkOtpRateLimit(ip, email) {
  const now = Date.now();
  const key = `${ip}:${email.toLowerCase().trim()}`;
  const attempts = (otpAttempts.get(key) || []).filter(t => now - t < OTP_WINDOW_MS);
  if (attempts.length >= OTP_MAX_ATTEMPTS) {
    const oldest = Math.min(...attempts);
    const retryAfter = Math.ceil((OTP_WINDOW_MS - (now - oldest)) / 1000);
    return { limited: true, retryAfter };
  }
  attempts.push(now);
  otpAttempts.set(key, attempts);
  return { limited: false };
}

// Cleanup map setiap 30 menit untuk cegah memory leak
const cleanupAttempts = setInterval(() => {
  const now = Date.now();
  for (const [ip, times] of loginAttempts.entries()) {
    const valid = times.filter(t => now - t < LOGIN_WINDOW_MS);
    if (valid.length === 0) loginAttempts.delete(ip);
    else loginAttempts.set(ip, valid);
  }
  for (const [ip, times] of registerAttempts.entries()) {
    const valid = times.filter(t => now - t < LOGIN_WINDOW_MS);
    if (valid.length === 0) registerAttempts.delete(ip);
    else registerAttempts.set(ip, valid);
  }
  for (const [key, times] of otpAttempts.entries()) {
    const valid = times.filter(t => now - t < OTP_WINDOW_MS);
    if (valid.length === 0) otpAttempts.delete(key);
    else otpAttempts.set(key, valid);
  }
}, 30 * 60 * 1000);
cleanupAttempts.unref();

// Turnstile config endpoint (public)
router.get('/turnstile-config', (req, res) => {
  res.json({ success: true, data: getTurnstileConfig() });
});

// Send OTP to email
router.post('/send-otp', sendOtpLimiter, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const clientIp = getClientIp(req);
  const { email, type } = req.body;
  if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return res.status(400).json({ success: false, error: { message: 'Format alamat email tidak valid.' } });
  }

  // Verify Turnstile CAPTCHA (mandatory when Turnstile is enabled on server)
  const turnstileToken = req.body.turnstile_token || req.body['cf-turnstile-response'];
  const turnstileResult = await verifyTurnstileToken(turnstileToken, clientIp);
  if (!turnstileResult.success) {
    return res.status(400).json({ success: false, error: { code: 'CAPTCHA_FAILED', message: turnstileResult.error } });
  }

  const otpRate = checkOtpRateLimit(clientIp, email);
  if (otpRate.limited) {
    res.setHeader('Retry-After', otpRate.retryAfter);
    return res.status(429).json({ success: false, error: { code: 'RATE_LIMIT', message: `Terlalu banyak permintaan OTP. Silakan coba lagi dalam ${Math.ceil(otpRate.retryAfter / 60)} menit.` } });
  }

  const otpType = ['register', 'login', 'reset_password'].includes(type) ? type : 'register';
  try {
    const result = await generateAndSaveOTP(email, otpType);
    return res.json({
      success: true,
      message: 'A 6-digit verification code has been sent to your email. Valid for 5 minutes.',
      expiresAt: result.expiresAt
    });
  } catch (err) {
    console.error('[auth.send-otp]', err.message);
    return res.status(500).json({ success: false, error: { message: err.message || 'Failed to send OTP email.' } });
  }
});

// Verify OTP endpoint (protected with formal verifyOtpLimiter)
router.post('/verify-otp', verifyOtpLimiter, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { email, code, type } = req.body;
  if (!email || !code) {
    return res.status(400).json({ success: false, error: { message: 'Email and OTP code are required.' } });
  }

  const otpType = ['register', 'login', 'reset_password'].includes(type) ? type : 'register';
  const result = verifyOTP(email, code, otpType);
  if (!result.success) {
    return res.status(400).json({ success: false, error: { message: result.error } });
  }

  return res.json({ success: true, message: 'Verification code verified successfully.' });
});

// 1. Register User Baru
router.post('/register', registerLimiter, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const clientIp = getClientIp(req);
  const registrationLimit = checkRegistrationRateLimit(clientIp);
  if (registrationLimit.limited) {
    res.setHeader('Retry-After', registrationLimit.retryAfter);
    return res.status(429).json({ success: false, error: { code: 'RATE_LIMIT', message: 'Terlalu banyak percobaan pendaftaran' } });
  }

  // Verify Turnstile CAPTCHA
  const turnstileToken = req.body.turnstile_token || req.body['cf-turnstile-response'];
  const turnstileResult = await verifyTurnstileToken(turnstileToken, clientIp);
  if (!turnstileResult.success) {
    return res.status(400).json({ success: false, error: { code: 'CAPTCHA_FAILED', message: turnstileResult.error } });
  }

  const { username, email, password, otp_code } = req.body;
  if (!username || !password) {
    return res.status(400).json({ success: false, error: { message: 'Username dan Password wajib diisi' } });
  }
  if (username.trim().length < 3) {
    return res.status(400).json({ success: false, error: { message: 'Username minimal 3 karakter' } });
  }
  if (password.length < 8) {
    return res.status(400).json({ success: false, error: { message: 'Password minimal 8 karakter' } });
  }

  // Verify email OTP if email is provided
  let emailVerified = 0;
  if (email && email.trim()) {
    if (!otp_code) {
      return res.status(400).json({ success: false, error: { message: 'Kode OTP email diperlukan untuk verifikasi.' } });
    }
    const otpVerify = verifyOTP(email, otp_code, 'register');
    if (!otpVerify.success) {
      return res.status(400).json({ success: false, error: { message: otpVerify.error } });
    }
    emailVerified = 1;
  }

  try {
    const password_hash = await hashPassword(password);

    // [RACE] Bootstrap admin & pembuatan user dilakukan atomik dalam satu transaksi:
    // penghitungan user pertama, cek registrasi, cek duplikat username, dan INSERT
    // digabung agar dua registrasi paralel tidak sama-sama menjadi admin.
    const result = db.transaction(() => {
      const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
      if (userCount > 0) {
        const regEnabled = db.prepare("SELECT value FROM settings WHERE key='registration_enabled'").get()?.value;
        if (regEnabled !== '1') {
          return { status: 403, body: { success: false, error: { message: 'Pendaftaran akun baru saat ini ditutup oleh administrator.' } } };
        }
      }

      const existing = db.prepare('SELECT id FROM users WHERE LOWER(username)=LOWER(?)').get(username);
      if (existing) {
        return { status: 400, body: { success: false, error: { message: 'Username sudah digunakan' } } };
      }

      const role = userCount === 0 ? 'super_admin' : 'user';
      const dailyLimit = isAdminRole(role) ? 999999 : 5;

      if (userCount === 0) {
        db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('registration_enabled', '0')").run();
      }

      const info = db.prepare('INSERT INTO users (username, email, password_hash, role, daily_limit, email_verified) VALUES (?, ?, ?, ?, ?, ?)')
        .run(username, email || null, password_hash, role, dailyLimit, emailVerified);
      const newUserId = info.lastInsertRowid;

      // Buat session token langsung agar user tidak perlu login ulang dan langsung ke dashboard
      const token = crypto.randomBytes(32).toString('hex');
      const sessionId = 'sess_' + crypto.randomBytes(16).toString('hex');
      const now = Math.floor(Date.now() / 1000);
      const expiresAt = now + 7 * 86400; // 7 hari
      db.prepare('INSERT INTO sessions (id, token_hash, user_id, expires_at) VALUES (?, ?, ?, ?)').run(sessionId, hashSessionToken(token), newUserId, expiresAt);
      db.prepare('UPDATE users SET last_login=? WHERE id=?').run(now, newUserId);

      return {
        status: 200,
        body: {
          success: true,
          message: 'Pendaftaran akun berhasil!',
          data: {
            token,
            user: {
              id: newUserId,
              username,
              email: email || null,
              role,
              daily_limit: dailyLimit,
              plan: 'free',
              email_verified: emailVerified
            }
          }
        }
      };
    })();

    if (result.status === 200) {
      logSuccess('auth', 'auth.register', `New user registered: "${username}" (${result.body.data.role})`, {
        req,
        userId: result.body.data.id,
        username,
        email: email || null,
        role: result.body.data.role
      });
    } else {
      logWarn('auth', 'auth.register_rejected', `User registration rejected for "${username}": ${result.body.error?.message}`, { req, username });
    }

    return res.status(result.status).json(result.body);
  } catch (e) {
    console.error('[auth.register]', e.message);
    res.status(500).json({ success: false, error: { message: 'Terjadi kesalahan server saat mendaftarkan akun.' } });
  }
});

// 2. Login User
router.post('/login', loginLimiter, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const clientIp = getClientIp(req);
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ success: false, error: { message: 'Username dan Password wajib diisi' } });
  }

  try {
    checkLoginRateLimit(clientIp, username);
  } catch (e) {
    if (e.code === 'RATE_LIMIT') {
      res.setHeader('Retry-After', e.retryAfter);
      logWarn('auth', 'auth.login_rate_limit', `Login rate limit exceeded for ${e.reason}: ${e.reason === 'user' ? username : clientIp}`, { req, ip: clientIp, username });
      return res.status(429).json({
        success: false,
        error: { code: 'RATE_LIMIT', message: `Terlalu banyak percobaan login. Coba lagi dalam ${Math.ceil(e.retryAfter / 60)} menit.` }
      });
    }
    throw e;
  }

  // Verify Turnstile CAPTCHA
  const turnstileToken = req.body.turnstile_token || req.body['cf-turnstile-response'];
  const turnstileResult = await verifyTurnstileToken(turnstileToken, clientIp);
  if (!turnstileResult.success) {
    return res.status(400).json({ success: false, error: { code: 'CAPTCHA_FAILED', message: turnstileResult.error } });
  }

  try {
    const user = db.prepare('SELECT * FROM users WHERE LOWER(username)=LOWER(?) AND is_active=1').get(username);
    if (!user || !await verifyPassword(password, user.password_hash)) {
      recordFailedLogin(clientIp, username);
      logWarn('auth', 'auth.login_fail', `Failed login attempt for username "${username}"`, { req, username });
      return res.status(401).json({ success: false, error: { message: 'Username atau Password salah' } });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const sessionId = 'sess_' + crypto.randomBytes(16).toString('hex');
    const expiresAt = Math.floor(Date.now() / 1000) + 86400 * 7;

    db.transaction(() => {
      const now = Math.floor(Date.now() / 1000);
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
      const oldSessions = db.prepare('SELECT id FROM sessions WHERE user_id=? ORDER BY expires_at DESC LIMIT -1 OFFSET 4').all(user.id);
      const deleteSession = db.prepare('DELETE FROM sessions WHERE id=?');
      oldSessions.forEach(session => deleteSession.run(session.id));
      db.prepare('INSERT INTO sessions (id, token_hash, user_id, expires_at) VALUES (?, ?, ?, ?)').run(sessionId, hashSessionToken(token), user.id, expiresAt);
      db.prepare('UPDATE users SET last_login=? WHERE id=?').run(now, user.id);
    })();
    clearLoginRateLimit(clientIp, user.username);

    logSuccess('auth', 'auth.login_success', `User "${user.username}" (${user.role}) logged in successfully`, {
      req,
      userId: user.id,
      username: user.username,
      role: user.role
    });

    res.json({
      success: true,
      data: {
        token,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role,
          daily_limit: user.daily_limit,
          plan: user.plan || 'free'
        }
      }
    });
  } catch (e) {
    console.error('[auth.login]', e.message);
    res.status(500).json({ success: false, error: { message: 'Terjadi kesalahan server saat login.' } });
  }
});

// 3. Logout User
router.post('/logout', sessionAuth(), (req, res) => {
  try {
    logInfo('auth', 'auth.logout', `User "${req.user?.username}" logged out`, {
      req,
      userId: req.user?.id,
      username: req.user?.username
    });
    db.prepare('DELETE FROM sessions WHERE token_hash=? OR id=?').run(req.sessionToken, req.sessionToken);
    res.json({ success: true, message: 'Logout berhasil' });
  } catch (e) {
    console.error('[auth.logout]', e.message);
    res.status(500).json({ success: false, error: { message: 'Terjadi kesalahan server saat logout.' } });
  }
});

// 4. Ambil Profil Aktif (Me)
// Kembalikan plan yang sudah divalidasi masa berlakunya (getUserPlan menurunkan
// ke 'free' bila expired) agar frontend selalu sinkron dengan kondisi DB terkini.
router.get('/me', sessionAuth(), (req, res) => {
  const { getUserPlan } = require('./billing');
  let plan = req.user.plan || 'free';
  try { plan = getUserPlan(req.user.id); } catch (e) {}
  res.json({
    success: true,
    data: { ...req.user, plan }
  });
});

// 4b. Media token — token HMAC untuk memuat /data (img/video)
// tanpa membocorkan session id di query string.
router.get('/media-token', sessionAuth(), (req, res) => {
  const token = signMediaToken(req.user.id, 86400 * 7);
  res.json({ success: true, data: { token, expiresIn: 86400 * 7 } });
});

// 5. Ganti Password
router.put('/me/password', sessionAuth(), async (req, res) => {
  const { oldPassword, newPassword } = req.body;
  if (typeof oldPassword !== 'string' || typeof newPassword !== 'string' || !oldPassword.trim() || !newPassword.trim()) {
    return res.status(400).json({ success: false, error: { message: 'Password lama dan baru wajib diisi berupa teks string.' } });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ success: false, error: { message: 'Password baru minimal 8 karakter' } });
  }
  if (newPassword.length > 128) {
    return res.status(400).json({ success: false, error: { message: 'Password baru maksimal 128 karakter' } });
  }

  try {
    const user = db.prepare('SELECT password_hash FROM users WHERE id=?').get(req.user.id);
    if (!user || !await verifyPassword(oldPassword, user.password_hash)) {
      logWarn('auth', 'auth.change_password_fail', `Password change failed for user "${req.user.username}" (incorrect old password)`, {
        req,
        userId: req.user.id,
        username: req.user.username
      });
      return res.status(400).json({ success: false, error: { message: 'Password lama tidak cocok' } });
    }

    const newHash = await hashPassword(newPassword);
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(newHash, req.user.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.user.id);
    })();

    logSuccess('auth', 'auth.change_password', `User "${req.user.username}" updated password successfully`, {
      req,
      userId: req.user.id,
      username: req.user.username
    });

    res.json({ success: true, message: 'Password berhasil diperbarui. Silakan login kembali.' });
  } catch (e) {
    console.error('[auth.change_password]', e.message);
    res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan pada server saat memperbarui kata sandi.' } });
  }
});

module.exports = router;
