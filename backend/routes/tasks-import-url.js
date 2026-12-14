const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');
const { URL } = require('url');
const dns = require('dns');
const net = require('net');
const crypto = require('crypto');
const db = require('../db/database');
const { checkChannelOwnership } = require('../middleware/ownership');
const { assetDirForUser } = require('../services/asset-paths');
const { checkUploadLimit, getLimitForUser, reserveUploads, releaseUploads } = require('../middleware/planCheck');
const { isAdmin } = require('../middleware/roles');
const { isPrivateAddress } = require('../services/webhook-dispatcher');
const { logSuccess, logError } = require('../services/logger');

function validateUrlForSSRF(rawUrl) {
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error('URL tidak valid');
  }

  if (!['http:', 'https:'].includes(u.protocol)) {
    throw new Error('Hanya protokol http/https yang diizinkan');
  }

  const hostname = u.hostname.toLowerCase();

  const forbiddenPatterns = [
    /^localhost$/,
    /^127\./,
    /^0\.0\.0\.0$/,
    /^::1$/,
    /^169\.254\./,
    /^10\./,
    /^192\.168\./,
    /^172\.(1[6-9]|2\d|3[01])\./,
    /^fd[0-9a-f]{2}:/,
    /^fe80:/,
    /^0\./,
    /^metadata\.google\.internal$/,
  ];

  for (const pattern of forbiddenPatterns) {
    if (pattern.test(hostname)) {
      throw new Error('Host yang diminta tidak diizinkan (internal/private)');
    }
  }

  return u;
}

const isPrivateIp = isPrivateAddress;

// Resolusi DNS semua alamat host, tolak bila ada yang private/internal
function assertPublicHost(hostname) {
  return new Promise((resolve, reject) => {
    dns.lookup(hostname, { all: true }, (err, addresses) => {
      if (err) return reject(new Error('Gagal resolusi DNS host'));
      if (!addresses || addresses.length === 0) return reject(new Error('Host tidak dapat diresolusi'));
      for (const a of addresses) {
        if (isPrivateIp(a.address)) {
          return reject(new Error('Host resolve ke IP internal/private yang tidak diizinkan'));
        }
      }
      resolve(true);
    });
  });
}

router.post('/', checkUploadLimit, async (req, res) => {
  const { url, channel_id, mode, metadata, privacy } = req.body;
  if (!url) return res.status(400).json({ error: 'URL video wajib diisi' });

  const own = checkChannelOwnership(channel_id, req);
  if (!own.ok) return res.status(own.code).json({ error: own.error });

  let validatedUrl;
  try {
    validatedUrl = validateUrlForSSRF(url);
  } catch (e) {
    return res.status(400).json({ error: 'URL tidak valid: ' + e.message });
  }

  try {
   const resolved = await new Promise((resolve, reject) => dns.lookup(validatedUrl.hostname, { all: true }, (err, addresses) => err ? reject(err) : resolve(addresses)));
   if (!resolved.length || resolved.some(address => isPrivateIp(address.address))) {
     throw new Error('Host resolve ke IP internal/private yang tidak diizinkan');
   }
  } catch (e) {
    return res.status(400).json({ error: 'URL tidak valid: ' + e.message });
  }

   const fileName = 'url_' + crypto.randomBytes(16).toString('hex') + '.mp4';
  const userId = req.user?.id || req.apiKey?.user_id || null;
  if (!userId) return res.status(403).json({ error: 'Pemilik file tidak dapat ditentukan' });
  const destPath = path.join(assetDirForUser('videos', userId), fileName);

  const mod = validatedUrl.protocol === 'https:' ? https : http;

  const requestOptions = {
     hostname: resolved[0].address,
     family: resolved[0].family,
    port: validatedUrl.port || (validatedUrl.protocol === 'https:' ? 443 : 80),
    path: validatedUrl.pathname + validatedUrl.search,
    method: 'GET',
     headers: { 'User-Agent': 'Flowra-Studio/1.0', Host: validatedUrl.host },
    timeout: 15000,
  };

  const request = mod.request(requestOptions, (response) => {
    // [FIX H-3] Blokir semua redirect (301-308), bukan hanya 301/302
    if (response.statusCode >= 300 && response.statusCode < 400) {
      response.resume();
      return res.status(400).json({ error: 'Redirect tidak diizinkan' });
    }
     if (response.statusCode !== 200) {
      return res.status(400).json({ error: 'Gagal download: HTTP ' + response.statusCode });
     }
     const contentType = String(response.headers['content-type'] || '').toLowerCase();
     if (contentType && !contentType.includes('video/') && !contentType.includes('octet-stream')) {
       response.resume();
       return res.status(400).json({ error: 'URL tidak mengembalikan media video' });
     }
     if (response.headers['content-length'] && Number(response.headers['content-length']) > 500 * 1024 * 1024) {
       response.resume();
       return res.status(400).json({ error: 'File terlalu besar (maks 500 MB)' });
     }

    const MAX_SIZE = 500 * 1024 * 1024;
    let downloaded = 0;

    const file = fs.createWriteStream(destPath);
    response.on('data', (chunk) => {
      downloaded += chunk.length;
      if (downloaded > MAX_SIZE) {
        request.destroy();
        file.destroy();
        fs.unlink(destPath, () => {});
        return res.status(400).json({ error: 'File terlalu besar (maks 500 MB)' });
      }
    });
    response.pipe(file);
     file.on('finish', () => {
       file.close();
       const header = Buffer.alloc(16);
       const fd = fs.openSync(destPath, 'r');
       fs.readSync(fd, header, 0, header.length, 0);
       fs.closeSync(fd);
       const validMedia = header.slice(4, 8).toString() === 'ftyp' || header.slice(0, 4).toString() === '\x1a\x45\xdf\xa3';
       if (!validMedia) {
         fs.unlink(destPath, () => {});
         return res.status(400).json({ error: 'Konten yang diunduh bukan file video yang valid' });
       }

       const adminRole = isAdmin(req);
       if (!adminRole && userId) {
         const planLimit = getLimitForUser(userId, 'uploads');
         const reservation = reserveUploads(userId, 1, false, planLimit);
         if (!reservation.ok) {
           fs.unlink(destPath, () => {});
           return res.status(403).json({
             error: `Batas upload video untuk paket Anda (${reservation.limit} video) telah habis. Kuota terpakai: ${reservation.used}/${reservation.limit}. Silakan upgrade paket Anda.`
           });
         }
       }

      const defaultPrivacy = db.prepare('SELECT value FROM settings WHERE key=?').get('default_privacy')?.value || 'public';
      const insert = db.prepare(`INSERT INTO tasks
        (kind, source_path, status, channel_id, mode, metadata_title, metadata_description, metadata_tags, privacy, user_id)
        VALUES ('upload', ?, 'pending', ?, ?, ?, ?, ?, ?, ?)`);
      let info;
      try {
        info = insert.run(destPath, channel_id || null, mode || 'direct',
          metadata?.title || null, metadata?.description || null, metadata?.tags || null,
          privacy || defaultPrivacy, userId);
      } catch (insertErr) {
        if (!adminRole && userId) releaseUploads(userId, 1);
        fs.unlink(destPath, () => {});
        return res.status(500).json({ error: 'Gagal membuat task dari URL: ' + insertErr.message });
      }

      logSuccess('task', 'task.import_url', `User "${req.user?.username || 'user'}" imported video from URL: "${url.slice(0, 60)}"`, {
        req,
        taskId: info.lastInsertRowid,
        url,
        title: metadata?.title
      });

      const normDest = destPath.replace(/\\/g, '/');
      const relPath = normDest.includes('/data/') ? normDest.slice(normDest.lastIndexOf('/data/')) : '/data/videos/' + path.basename(destPath);
      res.json({ success: true, id: info.lastInsertRowid, path: relPath });
    });
    file.on('error', (e) => {
      fs.unlink(destPath, () => {});
      logError('task', 'task.import_url_fail', `Failed to save downloaded URL file: ${e.message}`, { req, url, error: e.message });
      res.status(500).json({ error: 'Gagal menyimpan file: ' + e.message });
    });
  });

  request.on('timeout', () => {
    request.destroy();
    fs.unlink(destPath, () => {});
    logError('task', 'task.import_url_timeout', `Download timed out for URL: "${url.slice(0, 60)}"`, { req, url });
    res.status(408).json({ error: 'Koneksi timeout (15 detik)' });
  });

  request.on('error', (e) => {
    fs.unlink(destPath, () => {});
    logError('task', 'task.import_url_fail', `Failed to connect to URL: ${e.message}`, { req, url, error: e.message });
    res.status(500).json({ error: 'Gagal koneksi: ' + e.message });
  });

  request.end();
});

module.exports = router;
