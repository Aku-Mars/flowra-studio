const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const router = express.Router();
const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..', '..');
const HEALTH_CACHE_PATH = '/tmp/yt_session_health.json';

function verifySyncKey(req, res, next) {
  const expected = process.env.COOKIE_SYNC_SECRET || '';
  const provided = req.headers['x-mars-sync-key'] || '';

  if (!expected || typeof provided !== 'string') {
    return res.status(401).json({ ok: false, error: 'Unauthorized: Sync secret not configured or missing' });
  }

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Invalid sync key' });
  }

  next();
}

router.get('/status', verifySyncKey, (req, res) => {
  try {
    if (fs.existsSync(HEALTH_CACHE_PATH)) {
      const data = JSON.parse(fs.readFileSync(HEALTH_CACHE_PATH, 'utf8'));
      return res.json({ ok: true, ...data });
    }
    return res.json({ ok: true, status: 'unknown', is_healthy: false, message: 'Belum ada cache status sesi' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Gagal membaca status sesi' });
  }
});

router.post('/', verifySyncKey, (req, res) => {
  const { cookies, netscape, source } = req.body || {};

  let payloadStr = '';
  let count = 0;

  if (Array.isArray(cookies) && cookies.length > 0) {
    payloadStr = JSON.stringify(cookies);
    count = cookies.length;
  } else if (typeof netscape === 'string' && netscape.trim().length > 50) {
    payloadStr = netscape;
    count = netscape.split('\n').filter((l) => l.trim() && !l.startsWith('#')).length;
  } else {
    return res.status(400).json({ ok: false, error: 'Payload cookies tidak valid atau kosong' });
  }

  const pyScript = `
import sys, json
sys.path.insert(0, ${JSON.stringify(WORKSPACE_ROOT)})
from agent.lyrics.youtube_session_checker import save_new_cookies_file
raw_input = sys.stdin.read()
success, msg, health = save_new_cookies_file(raw_input)
print(json.dumps({
    "ok": True,
    "is_healthy": bool(success),
    "status": health.get("status", "unknown"),
    "message": msg,
    "details": health.get("details", ""),
    "last_checked": health.get("last_checked", "")
}))
`;

  const child = execFile(
    'python3',
    ['-c', pyScript],
    { timeout: 25000, maxBuffer: 1024 * 1024 },
    (error, stdout, stderr) => {
      if (error) {
        console.error('[cookies-sync] Python execution error:', error.message, stderr);
        return res.status(500).json({ ok: false, error: 'Gagal memproses pembaruan cookies di server' });
      }
      try {
        const result = JSON.parse(stdout.trim().split('\n').pop());
        return res.json({ ...result, cookie_count: count, source: source || 'unknown' });
      } catch (parseErr) {
        console.error('[cookies-sync] JSON parse error:', stdout);
        return res.status(500).json({ ok: false, error: 'Respons verifikasi server tidak valid' });
      }
    }
  );

  if (child.stdin) {
    child.stdin.write(payloadStr);
    child.stdin.end();
  }
});

module.exports = router;
