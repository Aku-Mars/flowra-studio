// Helper otorisasi kepemilikan resource per-user (multi-tenant isolation).
const db = require('../db/database');
const { isSuperAdmin } = require('./roles');

// Ambil userId efektif dari request (session atau API key). Super admin => null (akses penuh).
function effectiveUserId(req) {
  if (isSuperAdmin(req)) return null;
  if (req.apiKey) return req.apiKey.user_id || null;
  return req.user?.id || null;
}

// Validasi bahwa channel_id (PK numerik tabel channels) dimiliki oleh user.
// Return: { ok: true } | { ok: false, code, error }
// Admin (userId null) selalu lolos. channel_id kosong/null dianggap valid (tanpa channel).
function checkChannelOwnership(channelId, req) {
  if (channelId === undefined || channelId === null || channelId === '') {
    return { ok: true };
  }
  const userId = effectiveUserId(req);
  if (!userId) return { ok: true }; // admin

  const ch = db.prepare('SELECT user_id FROM channels WHERE id=?').get(channelId);
  if (!ch) {
    return { ok: false, code: 404, error: 'Channel tidak ditemukan' };
  }
  if (ch.user_id !== userId) {
    return { ok: false, code: 403, error: 'Akses ditolak (channel bukan milik Anda)' };
  }
  return { ok: true };
}

module.exports = { effectiveUserId, checkChannelOwnership };
