// Middleware: Cek limit penggunaan berdasarkan plan tier user
const db = require('../db/database');
const { getPlanConfigs, getUserPlan, getUsage, getUserPeriod } = require('../routes/billing');
const { isAdmin } = require('./roles');

// Helper: Ambil limit fitur berdasarkan plan user
function getLimitForUser(userId, featureKey) {
  const plan = getUserPlan(userId);
  const configs = getPlanConfigs();
  const planConfig = configs[plan] || configs.free;
  return planConfig[featureKey];
}

// 1. Validasi Limit Upload Video
function checkUploadLimit(req, res, next) {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return next();

  if (isAdmin(req))
    return next();

  const limit = getLimitForUser(userId, 'uploads');
  if (limit === -1)
    return next();

  const usage = getUsage(userId);
  if (usage.uploads >= limit) {
    return res.status(403).json({
      error: `Batas upload video bulanan Anda (${limit} video) untuk paket saat ini telah habis. Silakan upgrade paket Anda.`
    });
  }
  next();
}

// 2. Validasi Limit Channel YouTube
function checkChannelLimit(req, res, next) {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return next();

  if (isAdmin(req)) return next();

  const limit = getLimitForUser(userId, 'channels');
  if (limit === -1) return next();

  const count = db.prepare('SELECT COUNT(*) as c FROM channels WHERE user_id=?').get(userId).c;
  if (count >= limit) {
    return res.status(403).json({
      error: `Batas maksimal channel untuk paket Anda (${limit} channel) telah tercapai. Silakan upgrade paket Anda.`
    });
  }
  next();
}

// 3. Validasi Limit AI Generate Metadata
function checkAiLimit(req, res, next) {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return next();

  if (isAdmin(req)) return next();

  const limit = getLimitForUser(userId, 'ai');
  if (limit === -1) return next();

  const usage = getUsage(userId);
  if (usage.ai_generates >= limit) {
    return res.status(403).json({
      error: `Batas penggunaan AI Generate Metadata (${limit} kali) untuk paket Anda telah habis bulan ini. Silakan upgrade paket Anda.`
    });
  }
  next();
}

// 3b. Validasi Limit AI Background Image
function checkAiImageLimit(req, res, next) {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return next();

  if (isAdmin(req)) return next();

  // Procedural visual generation is 100% free (0 quota deducted) and bypasses AI image limits
  if (req.body?.confirmProcedural || req.body?.confirm_procedural || req.body?.style === 'procedural') {
    return next();
  }

  const limit = getLimitForUser(userId, 'ai_images');
  if (limit === -1 || limit === undefined || limit === null) return next();

  const usage = getUsage(userId);
  if ((usage.ai_images || 0) >= limit) {
    return res.status(403).json({
      error: `Batas penggunaan AI Background Image (${limit} gambar) untuk paket Anda telah habis bulan ini. Silakan upgrade paket Anda.`
    });
  }
  next();
}

// 4. Validasi Limit TikTok Import
function checkTikTokLimit(req, res, next) {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return next();

  if (isAdmin(req)) return next();

  const limit = getLimitForUser(userId, 'tiktok');
  if (limit === -1) return next();

  const usage = getUsage(userId);
  if (usage.tiktok_imports >= limit) {
    return res.status(403).json({
      error: `Batas impor dari TikTok (${limit} kali) untuk paket Anda telah habis bulan ini. Silakan upgrade paket Anda.`
    });
  }
  next();
}

// 5. Validasi Limit File Library (Intro/Outro)
function checkLibraryLimit(req, res, next) {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return next();

  if (isAdmin(req)) return next();

  const limit = getLimitForUser(userId, 'library');
  if (limit === -1) return next();

  const fs = require('fs');
  const { assetDirForUser } = require('../services/asset-paths');
  // [FIX C-2] Gunakan assetDirForUser() agar path konsisten dengan sistem penyimpanan aktual
  // (data/intros/user_<id>), bukan data/library/intros/<id> yang tidak pernah ada
  const userDirIntro = assetDirForUser('intros', userId);
  const userDirOutro = assetDirForUser('outros', userId);

  let count = 0;
  if (fs.existsSync(userDirIntro)) {
    count += fs.readdirSync(userDirIntro).filter(f => !f.startsWith('.')).length;
  }
  if (fs.existsSync(userDirOutro)) {
    count += fs.readdirSync(userDirOutro).filter(f => !f.startsWith('.')).length;
  }

  if (count >= limit) {
    return res.status(403).json({
      error: `Batas maksimal file di library Anda (${limit} file) telah tercapai. Silakan upgrade paket Anda.`
    });
  }
  next();
}

// 6. Validasi Akses Fitur Scheduling
function checkSchedulingLimit(req, res, next) {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return next();

  if (isAdmin(req)) return next();

  const allowed = getLimitForUser(userId, 'scheduling');
  if (!allowed) {
    return res.status(403).json({
      error: `Fitur penjadwalan (scheduling) tidak tersedia di paket Anda saat ini. Silakan upgrade paket Anda.`
    });
  }
  next();
}

// 7. Validasi Limit Pembuatan API Key
function checkApiKeyLimit(req, res, next) {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return next();

  if (isAdmin(req)) return next();

  const limit = getLimitForUser(userId, 'api_keys');
  if (limit === -1) return next();
  if (limit === 0) {
    return res.status(403).json({
      error: `Fitur API & Integrasi tidak tersedia di paket Anda saat ini. Silakan upgrade paket Anda.`
    });
  }

  const count = db.prepare('SELECT COUNT(*) as c FROM api_keys WHERE user_id=? AND is_active=1').get(userId).c;
  if (count >= limit) {
    return res.status(403).json({
      error: `Batas maksimal API Key aktif untuk paket Anda (${limit} key) telah tercapai. Silakan upgrade paket Anda.`
    });
  }
  next();
}

// 8. Validasi Akses Fitur Webhook
function checkWebhookLimit(req, res, next) {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return next();

  if (isAdmin(req)) return next();

  const allowed = getLimitForUser(userId, 'webhooks');
  if (!allowed) {
    return res.status(403).json({
      error: `Fitur Webhook otomatis tidak tersedia di paket Anda saat ini. Silakan upgrade paket Anda.`
    });
  }
  next();
}

// Whitelist kolom usage yang boleh di-increment (cegah SQL injection via string interpolasi)
const USAGE_FEATURES = ['uploads', 'ai_generates', 'tiktok_imports', 'lyrics_videos', 'ai_images'];

// 9. Increment Usage Counter
function incrementUsage(userId, feature, amount = 1) {
  if (!USAGE_FEATURES.includes(feature)) throw new Error('Fitur usage tidak valid: ' + feature);
  const periodKey = getUserPeriod(userId).key;
  db.prepare(`
    INSERT INTO plan_usage (user_id, month, ${feature})
    VALUES (?, ?, ?)
    ON CONFLICT(user_id, month) DO UPDATE SET ${feature} = ${feature} + ?
  `).run(userId, periodKey, amount, amount);
}

// [RACE] Reservasi kuota upload secara atomik. Menghitung ulang limit di dalam
// transaksi lalu meng-increment counter, sehingga upload paralel tidak bisa
// melewati limit (check-then-act digabung dalam satu transaksi SQLite).
// Return: { ok: true } | { ok: false, limit }
function reserveAiUsage(userId) {
  if (!userId) return { ok: true, reserved: false };
  const user = db.prepare('SELECT role FROM users WHERE id=?').get(userId);
  // Admin tidak dibatasi kuota, tetapi request sukses tetap dicatat agar counter
  // pada UI mencerminkan penggunaan AI yang sebenarnya.
  if (user && require('./roles').isAdminRole(user.role)) {
    incrementUsage(userId, 'ai_generates');
    return { ok: true, reserved: true };
  }
  const limit = getLimitForUser(userId, 'ai');
  if (limit === -1 || limit === undefined || limit === null) {
    incrementUsage(userId, 'ai_generates');
    return { ok: true, reserved: true };
  }
  const periodKey = getUserPeriod(userId).key;
  return db.transaction(() => {
    const row = db.prepare('SELECT ai_generates FROM plan_usage WHERE user_id=? AND month=?').get(userId, periodKey);
    const used = row ? row.ai_generates : 0;
    if (used >= limit) return { ok: false, limit, used, reserved: false };
    db.prepare(`
      INSERT INTO plan_usage (user_id, month, ai_generates)
      VALUES (?, ?, 1)
      ON CONFLICT(user_id, month) DO UPDATE SET ai_generates = ai_generates + 1
    `).run(userId, periodKey);
    return { ok: true, reserved: true };
  })();
}

function releaseAiUsage(userId) {
  if (!userId) return;
  const periodKey = getUserPeriod(userId).key;
  db.prepare('UPDATE plan_usage SET ai_generates=MAX(0, ai_generates-1) WHERE user_id=? AND month=?')
    .run(userId, periodKey);
}

function reserveAiImages(userId, isAdminRequest, count = 1) {
  if (!userId || isAdminRequest) return { ok: true };
  if (!Number.isInteger(count) || count < 1) return { ok: false, limit: 0, used: 0 };
  const limit = getLimitForUser(userId, 'ai_images');
  if (limit === -1 || limit === undefined || limit === null) return { ok: true };
  const periodKey = getUserPeriod(userId).key;
  return db.transaction(() => {
    const row = db.prepare('SELECT ai_images FROM plan_usage WHERE user_id=? AND month=?').get(userId, periodKey);
    const used = row?.ai_images || 0;
    if (used + count > limit) return { ok: false, limit, used };
    db.prepare(`INSERT INTO plan_usage (user_id, month, ai_images) VALUES (?, ?, ?)
      ON CONFLICT(user_id, month) DO UPDATE SET ai_images = ai_images + ?`).run(userId, periodKey, count, count);
    return { ok: true, limit, used: used + count };
  })();
}

function releaseAiImages(userId, count = 1) {
  if (!userId) return;
  const periodKey = getUserPeriod(userId).key;
  db.prepare('UPDATE plan_usage SET ai_images = MAX(0, ai_images - ?) WHERE user_id=? AND month=?')
    .run(count, userId, periodKey);
}

function reserveUploads(userId, count, isAdmin, planLimit) {
  if (!userId || isAdmin) return { ok: true };
  if (planLimit === -1 || planLimit === undefined || planLimit === null) return { ok: true };

  const periodKey = getUserPeriod(userId).key;
  const tx = db.transaction(() => {
    const row = db.prepare('SELECT uploads FROM plan_usage WHERE user_id=? AND month=?').get(userId, periodKey);
    const used = row ? row.uploads : 0;
    if (used + count > planLimit) {
      return { ok: false, limit: planLimit, used };
    }
    db.prepare(`
      INSERT INTO plan_usage (user_id, month, uploads)
      VALUES (?, ?, ?)
      ON CONFLICT(user_id, month) DO UPDATE SET uploads = uploads + ?
    `).run(userId, periodKey, count, count);
    return { ok: true, limit: planLimit, used: used + count };
  });
  return tx();
}

function releaseUploads(userId, count = 1) {
  if (!userId) return;
  const periodKey = getUserPeriod(userId).key;
  db.prepare('UPDATE plan_usage SET uploads = MAX(0, uploads - ?) WHERE user_id=? AND month=?')
    .run(count, userId, periodKey);
}

function reserveLyricsVideo(userId, isAdminRequest, count = 1) {
  if (!userId || isAdminRequest) return { ok: true };
  if (!Number.isInteger(count) || count < 1) return { ok: false, limit: 0 };
  const limit = getLimitForUser(userId, 'lyrics_videos');
  if (limit === -1 || limit === undefined || limit === null) return { ok: true };
  const periodKey = getUserPeriod(userId).key;
  return db.transaction(() => {
    const row = db.prepare('SELECT lyrics_videos FROM plan_usage WHERE user_id=? AND month=?').get(userId, periodKey);
    const used = row?.lyrics_videos || 0;
    if (used + count > limit) return { ok: false, limit, used };
    db.prepare(`INSERT INTO plan_usage (user_id, month, lyrics_videos) VALUES (?, ?, ?)
      ON CONFLICT(user_id, month) DO UPDATE SET lyrics_videos=lyrics_videos+?`).run(userId, periodKey, count, count);
    return { ok: true, limit, used: used + count };
  })();
}

function releaseLyricsVideo(userId, count = 1) {
  if (!userId) return;
  const periodKey = getUserPeriod(userId).key;
  db.prepare('UPDATE plan_usage SET lyrics_videos=MAX(0, lyrics_videos-?) WHERE user_id=? AND month=?')
    .run(count, userId, periodKey);
}

// ===== Comment Reply Quota (Siklus Harian Reset 14:00 WIB / 00:00 PST) =====

function getCommentCycleDate(date = new Date()) {
  const d = new Date(date);
  // Shift by -7 hours in UTC so 07:00 UTC (14:00 WIB) becomes midnight 00:00 UTC
  const shifted = new Date(d.getTime() - 7 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

function getCommentNextReset(date = new Date()) {
  const d = new Date(date);
  const nextReset = new Date(d);
  // Set to 07:00:00 UTC (14:00 WIB)
  nextReset.setUTCHours(7, 0, 0, 0);
  if (nextReset <= d) {
    nextReset.setUTCDate(nextReset.getUTCDate() + 1);
  }
  const diffMs = Math.max(0, nextReset.getTime() - d.getTime());
  const hours = Math.floor(diffMs / (3600 * 1000));
  const minutes = Math.floor((diffMs % (3600 * 1000)) / (60 * 1000));
  return {
    nextResetIso: nextReset.toISOString(),
    hoursRemaining: hours,
    minutesRemaining: minutes,
    displayWib: '14:00 WIB'
  };
}

function getCommentLimitForUser(userId) {
  if (!userId) return 0;
  const user = db.prepare('SELECT role, plan FROM users WHERE id=?').get(userId);
  if (user && require('./roles').isAdminRole(user.role)) {
    try {
      const setting = db.prepare("SELECT value FROM settings WHERE key='admin_comment_daily_limit'").get();
      if (setting && setting.value !== undefined && setting.value !== null) {
        const val = parseInt(setting.value, 10);
        if (!isNaN(val) && val > 0) return val;
        if (val === -1) return -1;
      }
    } catch (_) {}
    return 100; // Batas aman default admin: 100 balasan/hari (5.000 query YouTube API)
  }

  const configs = getPlanConfigs();
  const plan = user?.plan || 'free';
  const planConfig = configs[plan] || configs.free;
  const limit = planConfig?.comments_per_day;
  return limit !== undefined ? limit : (plan === 'pro' ? 10 : (plan === 'agency' ? 30 : 0));
}

function getCommentUsageToday(userId) {
  const cycleDate = getCommentCycleDate();
  const limit = getCommentLimitForUser(userId);
  const row = db.prepare('SELECT count FROM comment_usage WHERE user_id=? AND cycle_date=?').get(userId, cycleDate);
  const used = row ? row.count : 0;
  const remaining = limit === -1 ? 9999 : Math.max(0, limit - used);
  const nextReset = getCommentNextReset();
  const canReply = limit === -1 || (limit > 0 && used < limit);

  return {
    limit,
    used,
    remaining,
    canReply,
    cycleDate,
    nextReset
  };
}

function incrementCommentUsage(userId, channelId = null, amount = 1) {
  if (!userId) return;
  const cycleDate = getCommentCycleDate();
  db.prepare(`
    INSERT INTO comment_usage (user_id, channel_id, cycle_date, count)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, cycle_date) DO UPDATE SET count = count + ?, updated_at = strftime('%s','now')
  `).run(userId, channelId, cycleDate, amount, amount);
}

function checkCommentLimit(req, res, next) {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return res.status(401).json({ error: 'Autentikasi diperlukan', code: 'UNAUTHORIZED' });

  const usage = getCommentUsageToday(userId);
  if (usage.limit === 0) {
    return res.status(403).json({
      error: 'Fitur balas komentar dinonaktifkan pada paket Free. Silakan upgrade ke paket Pro (10 komentar/hari) atau Agency (30 komentar/hari).',
      code: 'COMMENT_FEATURE_DISABLED',
      plan: 'free',
      limit: 0
    });
  }

  if (!usage.canReply) {
    const isUserAdmin = isAdmin(req);
    const msg = isUserAdmin
      ? `Batas kuota balasan komentar harian Admin (${usage.limit} komentar) telah tercapai hari ini. Kuota di-reset pada pukul 14:00 WIB untuk melindungi kuota YouTube API.`
      : `Batas kuota balasan komentar harian untuk paket Anda (${usage.limit} komentar) telah habis hari ini. Kuota akan di-reset pada pukul 14:00 WIB.`;
    return res.status(403).json({
      error: msg,
      code: 'COMMENT_LIMIT_REACHED',
      limit: usage.limit,
      used: usage.used,
      remaining: 0,
      resetTime: '14:00 WIB'
    });
  }

  next();
}

module.exports = {
  checkUploadLimit,
  checkChannelLimit,
  checkAiLimit,
  checkTikTokLimit,
  checkLibraryLimit,
  checkSchedulingLimit,
  checkApiKeyLimit,
  checkWebhookLimit,
  checkCommentLimit,
  getCommentUsageToday,
  getCommentLimitForUser,
  incrementCommentUsage,
  getCommentCycleDate,
  getCommentNextReset,
  incrementUsage,
  reserveAiUsage,
  releaseAiUsage,
  reserveUploads,
  releaseUploads,
  reserveLyricsVideo,
  releaseLyricsVideo,
  checkAiImageLimit,
  reserveAiImages,
  releaseAiImages,
  getLimitForUser
};
