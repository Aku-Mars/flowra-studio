const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../db/database');
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');
const dns = require('dns').promises;
const { isPrivateAddress } = require('../services/webhook-dispatcher');

const VALID_EVENTS = ['task.completed', 'task.failed', 'task.started', 'shorts.completed', 'shorts.failed', 'quota.warning'];

const { checkWebhookLimit } = require('../middleware/planCheck');
const { effectiveUserId } = require('../middleware/ownership');

async function validateWebhookUrl(value) {
  let parsed;
  try { parsed = new URL(value); } catch { return false; }
  if ((!['http:', 'https:'].includes(parsed.protocol)) || parsed.username || parsed.password) return false;
  if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') return false;
  try {
    const addresses = await dns.lookup(parsed.hostname, { all: true, verbatim: true });
    return addresses.length > 0 && addresses.every(item => !isPrivateAddress(item.address));
  } catch (_) { return false; }
}

router.use(checkWebhookLimit);

function getOwnedWebhook(req, id) {
  const userId = effectiveUserId(req);
  const wh = db.prepare('SELECT * FROM webhooks WHERE id=?').get(id);
  if (!wh) return { notFound: true };
  if (userId && wh.user_id !== userId) return { forbidden: true };
  return { wh };
}

router.get('/', (req, res) => {
  const userId = effectiveUserId(req);
  const webhooks = userId
    ? db.prepare('SELECT id, name, url, events, is_active, retry_count, last_status, last_fired, created_at FROM webhooks WHERE user_id=? ORDER BY created_at DESC').all(userId)
    : db.prepare('SELECT id, name, url, events, is_active, retry_count, last_status, last_fired, created_at FROM webhooks ORDER BY created_at DESC').all();
  res.json(webhooks);
});

router.post('/', async (req, res) => {
  const { name, url, events, secret } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Nama webhook wajib diisi' });
  if (!url || !url.trim() || !(await validateWebhookUrl(url.trim()))) return res.status(400).json({ error: 'URL webhook tidak valid atau tidak aman' });
  let eventList;
  try {
    eventList = typeof events === 'string' ? JSON.parse(events) : events;
    if (!Array.isArray(eventList)) throw new Error('not array');
  } catch {
    return res.status(400).json({ error: 'Events harus berupa JSON array' });
  }
  for (const e of eventList) {
    if (!VALID_EVENTS.includes(e)) return res.status(400).json({ error: `Event tidak valid: ${e}` });
  }
  const genSecret = secret || crypto.randomBytes(16).toString('hex');
  const userId = req.user?.id || req.apiKey?.user_id || null;
  const info = db.prepare('INSERT INTO webhooks (name, url, events, secret, user_id) VALUES (?, ?, ?, ?, ?)')
    .run(name.trim(), url.trim(), JSON.stringify(eventList), genSecret, userId);
  res.json({ id: info.lastInsertRowid, name: name.trim(), url: url.trim(), events: eventList, secret: genSecret });
});

router.put('/:id', async (req, res) => {
  const { name, url, events, is_active } = req.body;
  const owned = getOwnedWebhook(req, req.params.id);
  if (owned.notFound) return res.status(404).json({ error: 'Webhook tidak ditemukan' });
  if (owned.forbidden) return res.status(403).json({ error: 'Akses ditolak (bukan pemilik webhook)' });
  const existing = owned.wh;
  if (url && !(await validateWebhookUrl(url))) return res.status(400).json({ error: 'URL webhook tidak valid atau tidak aman' });
  let eventList = existing.events;
  if (events) {
    try {
      eventList = typeof events === 'string' ? JSON.parse(events) : events;
      if (!Array.isArray(eventList)) throw new Error('not array');
    } catch {
      return res.status(400).json({ error: 'Events harus berupa JSON array' });
    }
    for (const e of eventList) {
      if (!VALID_EVENTS.includes(e)) return res.status(400).json({ error: `Event tidak valid: ${e}` });
    }
  }
  db.prepare('UPDATE webhooks SET name=?, url=?, events=?, is_active=? WHERE id=?')
    .run(name || existing.name, url || existing.url, JSON.stringify(eventList), is_active != null ? (is_active ? 1 : 0) : existing.is_active, req.params.id);
  res.json({ success: true });
});

router.delete('/:id', (req, res) => {
  const owned = getOwnedWebhook(req, req.params.id);
  if (owned.notFound) return res.status(404).json({ error: 'Webhook tidak ditemukan' });
  if (owned.forbidden) return res.status(403).json({ error: 'Akses ditolak (bukan pemilik webhook)' });
  db.prepare('DELETE FROM webhooks WHERE id=?').run(req.params.id);
  res.json({ success: true });
});

router.post('/:id/test', (req, res) => {
  const owned = getOwnedWebhook(req, req.params.id);
  if (owned.notFound) return res.status(404).json({ error: 'Webhook tidak ditemukan' });
  if (owned.forbidden) return res.status(403).json({ error: 'Akses ditolak (bukan pemilik webhook)' });
  const testData = { task_id: 0, title: 'Test Webhook', status: 'completed' };
  require('../services/webhook-dispatcher').dispatch('task.completed', testData, owned.wh.user_id);
  res.json({ success: true, message: 'Test event dikirim' });
});

router.get('/:id/logs', (req, res) => {
  const owned = getOwnedWebhook(req, req.params.id);
  if (owned.notFound) return res.status(404).json({ error: 'Webhook tidak ditemukan' });
  if (owned.forbidden) return res.status(403).json({ error: 'Akses ditolak (bukan pemilik webhook)' });
  const logs = db.prepare('SELECT * FROM webhook_logs WHERE webhook_id=? ORDER BY created_at DESC LIMIT 50').all(req.params.id);
  res.json(logs);
});

module.exports = router;
