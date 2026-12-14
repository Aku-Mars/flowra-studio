// Routes: Billing — Sistem langganan dengan kode unik manual transfer
// Arsitektur: provider-agnostic, siap plug-in Midtrans di fase berikutnya
const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../db/database');
const { isAdmin } = require('../middleware/roles');
const logger = require('../services/logger');
const qrisHelper = require('../utils/qris');

// ===== Helper =====


function getPaymentSettings(includeSecret = false) {
  const bank_name = db.prepare("SELECT value FROM settings WHERE key='billing_bank_name'").get()?.value || '';
  const bank_account = db.prepare("SELECT value FROM settings WHERE key='billing_bank_account'").get()?.value || '';
  const account_name = db.prepare("SELECT value FROM settings WHERE key='billing_account_name'").get()?.value || '';
  const whatsapp = db.prepare("SELECT value FROM settings WHERE key='billing_whatsapp'").get()?.value || '';
  const qris_active = (db.prepare("SELECT value FROM settings WHERE key='billing_qris_active'").get()?.value ?? '1') === '1';
  const qris_payload = db.prepare("SELECT value FROM settings WHERE key='billing_qris_payload'").get()?.value || '';
  const admin_email = db.prepare("SELECT value FROM settings WHERE key='billing_admin_email'").get()?.value || 'admin@example.com';

  const res = {
    bank_name,
    bank_account,
    account_name,
    whatsapp,
    qris_active,
    admin_email
  };
  if (includeSecret) {
    res.qris_payload = qris_payload;
  }
  return res;
}

function getPlanConfigs() {
  const raw = db.prepare("SELECT value FROM settings WHERE key='plan_configs'").get()?.value;
  try { return JSON.parse(raw); } catch { return {}; }
}

function getUserPlan(userId) {
  const user = db.prepare('SELECT plan, plan_expires_at FROM users WHERE id=?').get(userId);
  if (!user) return 'free';
  if (user.plan !== 'free' && user.plan_expires_at) {
    const now = Math.floor(Date.now() / 1000);
    if (user.plan_expires_at < now) {
      // Plan habis → kembali ke free. Reset anchor agar siklus free dihitung ulang dari sini.
      db.prepare("UPDATE users SET plan='free', plan_expires_at=NULL, plan_activated_at=? WHERE id=?").run(now, userId);
      return 'free';
    }
  }
  return user.plan || 'free';
}

const PERIOD_SECONDS = 30 * 24 * 3600; // siklus kuota 30 hari

// Anchor siklus per akun: tanggal aktivasi plan (paid) atau tanggal daftar (free).
// Fallback ke created_at, lalu ke "sekarang" bila keduanya kosong.
function getPeriodAnchor(userId) {
  const u = db.prepare('SELECT plan, plan_expires_at, plan_activated_at, created_at FROM users WHERE id=?').get(userId);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!u) return nowSec;
  // Paid usage must reset when the paid plan expires. Deriving the anchor from
  // expiry keeps invoice approvals and manual plan changes on one cycle.
  if (u.plan && u.plan !== 'free' && u.plan_expires_at) return u.plan_expires_at - PERIOD_SECONDS;
  if (u.plan && u.plan !== 'free' && u.plan_activated_at) return u.plan_activated_at;
  return u.created_at || nowSec;
}

// Hitung periode kuota berjalan untuk user: siklus 30 hari yang bergulir dari anchor.
// Return: { key, periodStart, periodEnd, daysUntilReset } (semua dalam detik unix kecuali daysUntilReset).
function getUserPeriod(userId) {
  const anchor = getPeriodAnchor(userId);
  const nowSec = Math.floor(Date.now() / 1000);
  const elapsed = Math.max(0, nowSec - anchor);
  const idx = Math.floor(elapsed / PERIOD_SECONDS);
  const periodStart = anchor + idx * PERIOD_SECONDS;
  const periodEnd = periodStart + PERIOD_SECONDS;
  const daysUntilReset = Math.max(0, Math.ceil((periodEnd - nowSec) / 86400));
  // Key stabil & unik per periode: tanggal mulai periode (ISO) + indeks
  const key = new Date(periodStart * 1000).toISOString().slice(0, 10);
  return { key, periodStart, periodEnd, daysUntilReset };
}

// Backward-compat: sebagian kode lama masih memanggil getCurrentMonth().
// Kini mengembalikan key periode akun-spesifik bila userId diberikan.
function getCurrentMonth(userId) {
  if (userId) return getUserPeriod(userId).key;
  return new Date().toISOString().slice(0, 7);
}

function getUsage(userId) {
  const { key } = getUserPeriod(userId);
  const row = db.prepare('SELECT * FROM plan_usage WHERE user_id=? AND month=?').get(userId, key);
  return row || { uploads: 0, ai_generates: 0, tiktok_imports: 0, lyrics_videos: 0, ai_images: 0 };
}

function generateInvoiceId() {
  return crypto.randomBytes(8).toString('hex').toUpperCase();
}

// ===== GET /api/billing/plans — daftar semua plan =====
router.get('/plans', (req, res) => {
  const configs = getPlanConfigs();
  const bank = getPaymentSettings(isAdmin(req));
  res.json({ plans: configs, bank });
});

// ===== GET /api/billing/me — status plan user aktif =====
router.get('/me', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return res.status(401).json({ error: 'Tidak terautentikasi' });

  const plan = getUserPlan(userId);
  const configs = getPlanConfigs();
  const planConfig = configs[plan] || configs.free;
  const usage = getUsage(userId);

  const user = db.prepare('SELECT plan_expires_at FROM users WHERE id=?').get(userId);

  const pendingInvoice = db.prepare(
    "SELECT * FROM invoices WHERE user_id=? AND status='pending' ORDER BY created_at DESC LIMIT 1"
  ).get(userId);

  const period = getUserPeriod(userId);
  const { getCommentUsageToday } = require('../middleware/planCheck');
  const commentQuota = getCommentUsageToday(userId);

  res.json({
    isAdmin: Boolean(isAdmin(req)),
    plan,
    planConfig,
    plan_expires_at: user?.plan_expires_at || null,
    usage,
    commentQuota,
    month: period.key,
    period: {
      start: period.periodStart,
      end: period.periodEnd,
      reset_at: period.periodEnd,
      days_until_reset: period.daysUntilReset
    },
    pendingInvoice: pendingInvoice || null
  });
});

// ===== GET /api/billing/usage — increment usage (dipanggil internal) =====
// Dipakai oleh middleware checkPlanLimit untuk increment counter
router.post('/usage/increment', (req, res) => {
  if (!req.internalBillingUsage) return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Internal billing route' } });
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return res.status(401).json({ error: 'Tidak terautentikasi' });
  const { feature } = req.body;
  const allowed = ['uploads', 'ai_generates', 'tiktok_imports', 'lyrics_videos', 'ai_images'];
  if (!allowed.includes(feature)) return res.status(400).json({ error: 'Feature tidak valid' });

  const periodKey = getUserPeriod(userId).key;
  db.prepare(`
    INSERT INTO plan_usage (user_id, month, ${feature})
    VALUES (?, ?, 1)
    ON CONFLICT(user_id, month) DO UPDATE SET ${feature} = ${feature} + 1
  `).run(userId, periodKey);
  res.json({ success: true });
});

// ===== POST /api/billing/invoice — buat invoice baru =====
router.post('/invoice', async (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return res.status(401).json({ error: 'Tidak terautentikasi' });

  const { plan } = req.body;
  const configs = getPlanConfigs();
  const planConfig = configs[plan];
  if (!planConfig || plan === 'free') {
    return res.status(400).json({ error: 'Plan tidak valid' });
  }

  db.prepare("UPDATE invoices SET status='cancelled' WHERE user_id=? AND status='pending'").run(userId);

  // Kode unik 3 digit acak maksimal 200 (Rp 1 s.d. Rp 200)
  const uniqueCode = Math.floor(Math.random() * 200) + 1;
  const totalAmount = planConfig.price + uniqueCode;
  const invoiceId = generateInvoiceId();
  const expiresAt = Math.floor(Date.now() / 1000) + 24 * 3600;

  db.prepare(`INSERT INTO invoices (id, user_id, plan, amount, unique_code, total_amount, status, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(invoiceId, userId, plan, planConfig.price, uniqueCode, totalAmount, expiresAt);

  logger.logInfo('billing', 'create_invoice', `Invoice #${invoiceId} created for plan "${planConfig.name || plan}" (Rp ${totalAmount.toLocaleString('id-ID')})`, {
    req,
    userId,
    details: { invoiceId, plan, amount: planConfig.price, uniqueCode, totalAmount }
  });

  const paySettings = getPaymentSettings(true);
  let qrisData = null;
  if (paySettings.qris_active && paySettings.qris_payload) {
    try {
      const qrisString = qrisHelper.generateDynamicQrisString(paySettings.qris_payload, totalAmount);
      const qrisImage = await qrisHelper.generateDynamicQrisDataUrl(paySettings.qris_payload, totalAmount);
      if (qrisString) {
        qrisData = {
          string: qrisString,
          image: qrisImage
        };
      }
    } catch (err) {
      logger.logWarn('billing', 'qris_generate_failed', err.message);
    }
  }

  res.json({
    success: true,
    invoice: {
      id: invoiceId,
      plan,
      planName: planConfig.name,
      amount: planConfig.price,
      unique_code: uniqueCode,
      total_amount: totalAmount,
      expires_at: expiresAt,
      status: 'pending',
      qris: qrisData
    },
    bank: getPaymentSettings(isAdmin(req))
  });
});


// ===== GET /api/billing/invoices/:id/qris — generate/refresh QRIS dinamis untuk invoice =====
router.get('/invoices/:id/qris', async (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return res.status(401).json({ error: 'Tidak terautentikasi' });

  const invoice = db.prepare('SELECT * FROM invoices WHERE id=?').get(req.params.id);
  if (!invoice) return res.status(404).json({ error: 'Invoice tidak ditemukan' });
  if (invoice.user_id !== userId && !isAdmin(req)) {
    return res.status(403).json({ error: 'Akses ditolak' });
  }

  const paySettings = getPaymentSettings(true);
  if (!paySettings.qris_active || !paySettings.qris_payload) {
    return res.json({ available: false, message: 'QRIS dinamis belum diatur atau dinonaktifkan oleh admin.' });
  }

  try {
    const qrisString = qrisHelper.generateDynamicQrisString(paySettings.qris_payload, invoice.total_amount);
    const qrisImage = await qrisHelper.generateDynamicQrisDataUrl(paySettings.qris_payload, invoice.total_amount);
    res.json({
      available: true,
      string: qrisString,
      image: qrisImage,
      total_amount: invoice.total_amount,
      unique_code: invoice.unique_code
    });
  } catch (err) {
    res.status(500).json({ available: false, error: 'Gagal membuat QRIS: ' + err.message });
  }
});

// ===== GET /api/billing/invoices/:id/status — polling status invoice real-time =====
router.get('/invoices/:id/status', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return res.status(401).json({ error: 'Tidak terautentikasi' });

  const invoice = db.prepare('SELECT id, status, plan, total_amount, paid_at FROM invoices WHERE id=?').get(req.params.id);
  if (!invoice) return res.status(404).json({ error: 'Invoice tidak ditemukan' });

  const user = db.prepare('SELECT plan, plan_expires_at FROM users WHERE id=?').get(userId);
  res.json({
    id: invoice.id,
    status: invoice.status,
    plan: invoice.plan,
    total_amount: invoice.total_amount,
    paid_at: invoice.paid_at,
    user_plan: user?.plan,
    user_plan_expires_at: user?.plan_expires_at
  });
});

// ===== GET /api/billing/invoices — riwayat invoice user =====
router.get('/invoices', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return res.status(401).json({ error: 'Tidak terautentikasi' });

  const invoices = db.prepare(
    'SELECT * FROM invoices WHERE user_id=? ORDER BY created_at DESC LIMIT 20'
  ).all(userId);
  res.json(invoices);
});

// ===== GET /api/billing/invoices/all — semua invoice (admin) =====
router.get('/invoices/all', (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Khusus admin' });
  const { status } = req.query;
  let q = `SELECT i.*, u.username, u.email FROM invoices i
           JOIN users u ON u.id = i.user_id`;
  const params = [];
  if (status) { q += ' WHERE i.status=?'; params.push(status); }
  q += ' ORDER BY i.created_at DESC LIMIT 100';
  res.json(db.prepare(q).all(...params));
});

// ===== POST /api/billing/invoices/:id/approve — admin approve =====
router.post('/invoices/:id/approve', (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Khusus admin' });
  const { notes, duration_days } = req.body;
  const days = parseInt(duration_days || '30', 10);

  const invoice = db.prepare('SELECT * FROM invoices WHERE id=?').get(req.params.id);
  if (!invoice) return res.status(404).json({ error: 'Invoice tidak ditemukan' });
  if (invoice.status !== 'pending') return res.status(400).json({ error: 'Invoice bukan status pending' });

  const now = Math.floor(Date.now() / 1000);

  const user = db.prepare('SELECT plan, plan_expires_at, plan_activated_at FROM users WHERE id=?').get(invoice.user_id);
  const isActiveSamePlan = user?.plan === invoice.plan && user?.plan_expires_at > now;
  const currentExpiry = isActiveSamePlan ? user.plan_expires_at : now;
  const newExpiry = currentExpiry + (days * 24 * 3600);

  // Anchor siklus kuota: perpanjangan plan yang sama & masih aktif → pertahankan anchor lama
  // agar siklus reset tetap konsisten. Upgrade baru / plan expired → mulai siklus dari sekarang.
  const activatedAt = (isActiveSamePlan && user?.plan_activated_at) ? user.plan_activated_at : now;

  db.prepare("UPDATE users SET plan=?, plan_expires_at=?, plan_activated_at=? WHERE id=?")
    .run(invoice.plan, newExpiry, activatedAt, invoice.user_id);

  db.prepare("UPDATE invoices SET status='paid', notes=?, paid_at=?, approved_by=? WHERE id=?")
    .run(notes || null, now, req.user.id, invoice.id);

  logger.logSuccess('billing', 'approve_invoice', `Invoice #${invoice.id} approved (Plan ${invoice.plan} for user #${invoice.user_id})`, {
    req,
    userId: req.user.id,
    details: { invoiceId: invoice.id, targetUserId: invoice.user_id, plan: invoice.plan, durationDays: days, expiresAt: newExpiry }
  });

  const io = req.app.get('io');
  if (io) io.to(`user:${invoice.user_id}`).emit('billing:approved', { plan: invoice.plan, expires_at: newExpiry });

  res.json({ success: true, plan: invoice.plan, expires_at: newExpiry });
});

// ===== POST /api/billing/invoices/:id/reject — admin reject =====
router.post('/invoices/:id/reject', (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Khusus admin' });
  const { notes } = req.body;

  const invoice = db.prepare('SELECT * FROM invoices WHERE id=?').get(req.params.id);
  if (!invoice) return res.status(404).json({ error: 'Invoice tidak ditemukan' });
  if (invoice.status !== 'pending') return res.status(400).json({ error: 'Invoice bukan status pending' });

  db.prepare("UPDATE invoices SET status='rejected', notes=?, approved_by=? WHERE id=?")
    .run(notes || null, req.user.id, invoice.id);

  logger.logWarn('billing', 'reject_invoice', `Invoice #${invoice.id} rejected: ${notes || '-'}`, {
    req,
    userId: req.user.id,
    details: { invoiceId: invoice.id, targetUserId: invoice.user_id, notes }
  });

  res.json({ success: true });
});

// ===== POST /api/billing/invoices/:id/cancel — user cancel sendiri =====
router.post('/invoices/:id/cancel', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  const invoice = db.prepare('SELECT * FROM invoices WHERE id=?').get(req.params.id);
  if (!invoice) return res.status(404).json({ error: 'Invoice tidak ditemukan' });
  if (invoice.user_id !== userId && !isAdmin(req)) {
    return res.status(403).json({ error: 'Akses ditolak' });
  }
  if (invoice.status !== 'pending') return res.status(400).json({ error: 'Invoice tidak bisa dibatalkan' });

  db.prepare("UPDATE invoices SET status='cancelled' WHERE id=?").run(invoice.id);
  res.json({ success: true });
});

// ===== PUT /api/billing/settings — admin update pengaturan billing =====
router.put('/settings', (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Khusus admin' });
  const {
    billing_bank_name,
    billing_bank_account,
    billing_account_name,
    billing_whatsapp,
    billing_qris_active,
    billing_qris_payload,
    billing_admin_email
  } = req.body;
  const update = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  if (billing_bank_name !== undefined) update.run('billing_bank_name', billing_bank_name);
  if (billing_bank_account !== undefined) update.run('billing_bank_account', billing_bank_account);
  if (billing_account_name !== undefined) update.run('billing_account_name', billing_account_name);
  if (billing_whatsapp !== undefined) update.run('billing_whatsapp', billing_whatsapp);
  if (billing_qris_active !== undefined) update.run('billing_qris_active', billing_qris_active ? '1' : '0');
  if (billing_qris_payload !== undefined) update.run('billing_qris_payload', String(billing_qris_payload || '').trim());
  if (billing_admin_email !== undefined) update.run('billing_admin_email', String(billing_admin_email || '').trim());
  res.json({ success: true });
});

// ===== GET /api/billing/check — cek limit sebelum aksi (dipanggil frontend) =====
router.get('/check/:feature', (req, res) => {
  const userId = req.user?.id || req.apiKey?.user_id;
  if (!userId) return res.status(401).json({ error: 'Tidak terautentikasi' });

  const plan = getUserPlan(userId);
  const configs = getPlanConfigs();
  const planConfig = configs[plan] || configs.free;
  const usage = getUsage(userId);
  const feature = req.params.feature;

  if (feature === 'comments') {
    const { getCommentUsageToday } = require('../middleware/planCheck');
    const commentUsage = getCommentUsageToday(userId);
    return res.json({
      allowed: commentUsage.canReply,
      used: commentUsage.used,
      limit: commentUsage.limit,
      remaining: commentUsage.remaining,
      plan,
      planName: planConfig.name,
      nextReset: commentUsage.nextReset
    });
  }

  const limitKey = feature === 'uploads' ? 'uploads' : feature === 'ai_generates' ? 'ai' : feature === 'lyrics_videos' ? 'lyrics_videos' : 'tiktok';
  const limit = planConfig[limitKey] ?? 0;
  const used = usage[feature] || 0;
  const allowed = limit === -1 || used < limit;

  res.json({ allowed, used, limit, plan, planName: planConfig.name });
});

// ===== POST /api/billing/webhook — Webhook Pembayaran Otomatis (Mars Payment Hub) =====
router.post('/webhook', (req, res) => {
  const body = req.body || {};
  const incomingSecret = req.headers['x-webhook-secret'] || body.secret || '';
  const expectedSecret = process.env.PAYMENT_WEBHOOK_SECRET || 'mars-pay-secret-2026';

  if (expectedSecret && incomingSecret && incomingSecret !== expectedSecret) {
    return res.status(401).json({ ok: false, error: 'Unauthorized: Invalid secret token' });
  }

  const amount = Number(body.amount || 0);
  if (!amount || amount <= 0) {
    return res.status(400).json({ ok: false, error: 'Nominal tidak valid' });
  }

  // 1. Cari invoice pending dengan total_amount yang cocok persis (harga plan + kode unik)
  let invoice = db.prepare(
    "SELECT * FROM invoices WHERE status='pending' AND total_amount=? ORDER BY created_at ASC LIMIT 1"
  ).get(amount);

  // 2. Fallback pencocokan jika ada invoice ID di text notifikasi atau body
  if (!invoice && (body.invoiceId || body.text || body.rawText)) {
    const rawSearch = String(body.invoiceId || body.text || body.rawText || '');
    const matchedInv = rawSearch.match(/[A-F0-9]{16}|INV[A-Z0-9]+/i);
    if (matchedInv) {
      invoice = db.prepare("SELECT * FROM invoices WHERE status='pending' AND id=?").get(matchedInv[0].toUpperCase());
    }
  }

  if (!invoice) {
    return res.json({
      ok: true,
      matched: false,
      amount,
      message: `Nominal Rp ${amount.toLocaleString('id-ID')} tercatat, tidak ada invoice pending Flowra dengan total ini.`
    });
  }

  // Lulus verifikasi! Aktifkan paket langganan secara instan
  const now = Math.floor(Date.now() / 1000);
  const days = 30; // 30 hari standar periode paket

  const user = db.prepare('SELECT plan, plan_expires_at, plan_activated_at FROM users WHERE id=?').get(invoice.user_id);
  const isActiveSamePlan = user?.plan === invoice.plan && user?.plan_expires_at > now;
  const currentExpiry = isActiveSamePlan ? user.plan_expires_at : now;
  const newExpiry = currentExpiry + (days * 24 * 3600);
  const activatedAt = (isActiveSamePlan && user?.plan_activated_at) ? user.plan_activated_at : now;

  db.prepare("UPDATE users SET plan=?, plan_expires_at=?, plan_activated_at=? WHERE id=?")
    .run(invoice.plan, newExpiry, activatedAt, invoice.user_id);

  const providerName = body.appName || body.app || 'DANA / QRIS';
  db.prepare("UPDATE invoices SET status='paid', notes=?, paid_at=?, approved_by=? WHERE id=?")
    .run(`Lunas otomatis via ${providerName} (Total: Rp ${amount.toLocaleString('id-ID')}, Kode Unik: +${invoice.unique_code})`, now, 1, invoice.id);

  logger.logSuccess('billing', 'auto_approve_invoice', `Invoice #${invoice.id} otomatis lunas via ${providerName} (Plan ${invoice.plan} for user #${invoice.user_id})`, {
    details: { invoiceId: invoice.id, targetUserId: invoice.user_id, plan: invoice.plan, totalAmount: amount, uniqueCode: invoice.unique_code }
  });

  const io = req.app.get('io');
  if (io) {
    io.to(`user:${invoice.user_id}`).emit('billing:approved', {
      invoiceId: invoice.id,
      plan: invoice.plan,
      expires_at: newExpiry
    });
    io.emit('invoice:updated', { id: invoice.id, status: 'paid' });
  }

  res.json({
    ok: true,
    matched: true,
    invoiceId: invoice.id,
    plan: invoice.plan,
    userId: invoice.user_id,
    uniqueCode: invoice.unique_code,
    message: `Invoice #${invoice.id} (Plan ${invoice.plan}) berhasil diaktifkan otomatis!`
  });
});

// Export helper untuk dipakai middleware
module.exports = router;
module.exports.getPlanConfigs = getPlanConfigs;
module.exports.getUserPlan = getUserPlan;
module.exports.getUsage = getUsage;
module.exports.getCurrentMonth = getCurrentMonth;
module.exports.getUserPeriod = getUserPeriod;
