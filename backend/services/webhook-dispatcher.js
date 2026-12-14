const https = require('https');
const http = require('http');
const crypto = require('crypto');
const db = require('../db/database');
const dns = require('dns').promises;
const net = require('net');

function isPrivateAddress(address) {
  const normalized = address.toLowerCase().startsWith('::ffff:') ? address.slice(7) : address;
  if (net.isIPv4(normalized)) {
    const [a, b] = normalized.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  return normalized === '::' || normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:');
}

async function sendWebhook(url, event, data, secret) {
  const parsed = new URL(url);
  const addresses = await dns.lookup(parsed.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(item => isPrivateAddress(item.address))) throw new Error('private webhook target');
  const target = addresses[0];
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ event, timestamp: new Date().toISOString(), data });
    const signature = secret ? 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex') : '';
    const mod = parsed.protocol === 'https:' ? https : http;
    const req = mod.request({ hostname: target.address, family: target.family, servername: parsed.protocol === 'https:' ? parsed.hostname : undefined, port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80), path: parsed.pathname + parsed.search, method: 'POST', timeout: 10000, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Webhook-Signature': signature, 'User-Agent': 'Flowra-Webhook/2.0', Host: parsed.host } }, res => {
      let response = '';
      res.on('data', chunk => { if (response.length < 8192) response += chunk.toString().slice(0, 8192 - response.length); });
      res.on('end', () => resolve({ statusCode: res.statusCode || 0, response }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.end(body);
  });
}

function dispatch(event, data, userId) {
  if (!userId) return;
  for (const wh of db.prepare('SELECT * FROM webhooks WHERE is_active=1 AND user_id=?').all(userId)) {
    let events;
    try { events = JSON.parse(wh.events); } catch { events = [wh.events]; }
    if (!events.includes(event)) continue;
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO webhook_deliveries (id, webhook_id, event, payload) VALUES (?, ?, ?, ?)')
      .run(id, wh.id, event, JSON.stringify(data));
  }
  processDue();
}

async function deliver(row) {
  const webhook = db.prepare('SELECT * FROM webhooks WHERE id=?').get(row.webhook_id);
  if (!webhook) return db.prepare("UPDATE webhook_deliveries SET state='dead', last_error='webhook deleted' WHERE id=?").run(row.id);
  try {
    const result = await sendWebhook(webhook.url, row.event, JSON.parse(row.payload), webhook.secret);
    const ok = result.statusCode >= 200 && result.statusCode < 300;
    const nextAttempt = Math.floor(Date.now() / 1000) + Math.min(1800, 60 * (2 ** Math.max(0, row.attempt)));
    db.prepare(`UPDATE webhook_deliveries SET state=?, attempt=attempt+1, response_code=?, response=?, last_error=?, next_attempt_at=?, delivered_at=CASE WHEN ? THEN strftime('%s','now') ELSE delivered_at END WHERE id=?`)
      .run(ok ? 'delivered' : (row.attempt + 1 >= (webhook.retry_count || 3) ? 'dead' : 'pending'), result.statusCode, result.response, ok ? null : `HTTP ${result.statusCode}`, nextAttempt, ok ? 1 : 0, row.id);
    db.prepare('INSERT INTO webhook_logs (webhook_id, event, status_code, response, attempt) VALUES (?, ?, ?, ?, ?)').run(webhook.id, row.event, result.statusCode, result.response, row.attempt + 1);
  } catch (error) {
    const nextAttempt = Math.floor(Date.now() / 1000) + Math.min(1800, 60 * (2 ** Math.max(0, row.attempt)));
    db.prepare("UPDATE webhook_deliveries SET state=?, attempt=attempt+1, last_error=?, next_attempt_at=? WHERE id=?")
      .run(row.attempt + 1 >= (webhook.retry_count || 3) ? 'dead' : 'pending', error.message, nextAttempt, row.id);
  }
}

function processDue() {
  const rows = db.prepare("SELECT * FROM webhook_deliveries WHERE state='pending' AND next_attempt_at<=? ORDER BY created_at LIMIT 10").all(Math.floor(Date.now() / 1000));
  for (const row of rows) {
    db.prepare("UPDATE webhook_deliveries SET state='sending' WHERE id=? AND state='pending'").run(row.id);
    deliver(row).catch(error => console.error('[webhook] delivery failed:', error.message));
  }
}

// A process restart can leave rows in sending. Recover them once at startup;
// keeping this out of the interval prevents duplicate concurrent deliveries.
db.prepare("UPDATE webhook_deliveries SET state='pending' WHERE state='sending'").run();
const timer = setInterval(processDue, 5000);
timer.unref();
processDue();

module.exports = { dispatch, processDue, sendWebhook, isPrivateAddress };
