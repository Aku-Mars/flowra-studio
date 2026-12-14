const https = require('https');

const cooldowns = new Map();
const DEFAULT_COOLDOWN_MS = 15 * 60 * 1000;
const status = { lastSuccessAt: null, lastFailureAt: null, lastError: null };

function configured() {
  return Boolean(process.env.FLOWRA_ALERT_TELEGRAM_BOT_TOKEN && process.env.FLOWRA_ALERT_TELEGRAM_CHAT_ID);
}

function sendTelegram(text) {
  const token = process.env.FLOWRA_ALERT_TELEGRAM_BOT_TOKEN;
  const chatId = process.env.FLOWRA_ALERT_TELEGRAM_CHAT_ID;
  if (!token || !chatId) return Promise.resolve(false);
  const body = JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true, link_preview_options: { is_disabled: true } });
  return new Promise(resolve => {
    const request = https.request({
      hostname: 'api.telegram.org', path: `/bot${token}/sendMessage`, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, timeout: 10000
    }, response => { response.resume(); resolve(response.statusCode >= 200 && response.statusCode < 300); });
    request.on('timeout', () => { request.destroy(); resolve(false); });
    request.on('error', () => resolve(false));
    request.end(body);
  });
}

function alert(key, message, options = {}) {
  const now = Date.now();
  const cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  if (cooldowns.get(key) && now - cooldowns.get(key) < cooldownMs) return;
  console.warn(`[alert:${key}] ${message}`);
  sendTelegram(`Flowra alert\n${message}`).then(ok => {
    if (ok) { cooldowns.set(key, Date.now()); status.lastSuccessAt = Date.now(); status.lastError = null; }
    else { status.lastFailureAt = Date.now(); status.lastError = 'Telegram delivery failed'; }
  }).catch(() => { status.lastFailureAt = Date.now(); status.lastError = 'Telegram delivery failed'; });
}

function startOperationalMonitor({ db, dataDir }) {
  const check = () => {
    try {
      const disk = require('fs').statfsSync(dataDir);
      const free = Number(disk.bavail) * Number(disk.bsize);
      if (free < 5 * 1024 * 1024 * 1024) alert('disk-critical', `Disk Flowra kritis: ${(free / 1024 / 1024 / 1024).toFixed(1)} GB tersisa.`, { cooldownMs: 60 * 60 * 1000 });
      else if (free < 10 * 1024 * 1024 * 1024) alert('disk-warning', `Disk Flowra menipis: ${(free / 1024 / 1024 / 1024).toFixed(1)} GB tersisa.`, { cooldownMs: 4 * 60 * 60 * 1000 });
      const stuck = db.prepare("SELECT COUNT(*) AS count FROM lyrics_jobs WHERE status IN ('queued', 'rendering') AND started_at < ?").get(Math.floor(Date.now() / 1000) - 2 * 60 * 60).count;
      if (stuck) alert('lyrics-stuck', `${stuck} render Lyrics Video berjalan lebih dari dua jam.`);
    } catch (error) {
      alert('monitor-error', 'Monitor operasional Flowra gagal membaca status server.', { cooldownMs: 60 * 60 * 1000 });
    }
  };
  check();
  const timer = setInterval(check, 5 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}

function deliveryStatus() { return { configured: configured(), ...status }; }

module.exports = { configured, deliveryStatus, alert, startOperationalMonitor };
