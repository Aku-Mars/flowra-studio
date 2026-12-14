// YouTube OAuth2 — autentikasi & token management
// Flow: authorize di browser -> dapat token -> simpan refresh token -> auto refresh

const { google } = require('googleapis');
const OAuth2 = google.auth.OAuth2;
const fs = require('fs');
const path = require('path');
const https = require('https');
const db = require('../db/database');
const { encrypt, decrypt } = require('./crypto-util');
const { CONFIG_DIR } = require('./asset-paths');

function downloadImageAsBase64(url) {
  return new Promise((resolve) => {
    https.get(url, (res) => {
      if (res.statusCode !== 200) {
        resolve(url);
        return;
      }
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const contentType = res.headers['content-type'] || 'image/jpeg';
        resolve(`data:${contentType};base64,${buffer.toString('base64')}`);
      });
    }).on('error', () => {
      resolve(url);
    });
  });
}

async function migrateThumbnails() {
  try {
    const channels = db.prepare("SELECT id, thumbnail FROM channels WHERE thumbnail LIKE 'http%'").all();
    if (channels.length === 0) return;
    console.log(`[youtube-auth] Menemukan ${channels.length} channel dengan thumbnail luar. Memigrasi ke Base64...`);
    for (const ch of channels) {
      const base64 = await downloadImageAsBase64(ch.thumbnail);
      if (base64 && base64.startsWith('data:image')) {
        db.prepare('UPDATE channels SET thumbnail=? WHERE id=?').run(base64, ch.id);
        console.log(`[youtube-auth] Thumbnail channel ID ${ch.id} berhasil dimigrasikan.`);
      }
    }
  } catch (e) {
    console.warn('[youtube-auth] Gagal migrasi thumbnail:', e.message);
  }
}
setTimeout(migrateThumbnails, 1000);

const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.force-ssl'
];

const CLIENT_SECRET_PATH = path.join(CONFIG_DIR, 'client_secret.json');

// Cek apakah client_secret.json ada atau tersedia via environment variable
function hasClientSecret() {
  if (fs.existsSync(CLIENT_SECRET_PATH)) return true;
  return Boolean(
    (process.env.YOUTUBE_CLIENT_ID || process.env.FLOWRA_GOOGLE_CLIENT_ID) &&
    (process.env.YOUTUBE_CLIENT_SECRET || process.env.FLOWRA_GOOGLE_CLIENT_SECRET)
  );
}

// Baca konfigurasi client dari file atau environment variables (Sovereign Redeploy Standard)
function getClientConfig() {
  let fileConfig = null;
  if (fs.existsSync(CLIENT_SECRET_PATH)) {
    try {
      const raw = fs.readFileSync(CLIENT_SECRET_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      fileConfig = parsed.installed || parsed.web || parsed;
    } catch (e) {
      console.error('[youtube-auth] Error reading client_secret.json:', e.message);
    }
  }

  // Jika file berasal dari acaris-app (mismatched project) tapi env variable YOUTUBE_CLIENT_ID ada, prioritaskan env variable
  const envClientId = (process.env.YOUTUBE_CLIENT_ID || process.env.FLOWRA_GOOGLE_CLIENT_ID || '').trim();
  const envClientSecret = (process.env.YOUTUBE_CLIENT_SECRET || process.env.FLOWRA_GOOGLE_CLIENT_SECRET || '').trim();
  const isAcarisMismatch = fileConfig && (fileConfig.project_id === 'acaris-app' || (fileConfig.client_id && fileConfig.client_id.startsWith('649442063927')));

  if (envClientId && envClientSecret && (!fileConfig || isAcarisMismatch)) {
    return {
      client_id: envClientId,
      client_secret: envClientSecret,
      project_id: 'flowra-youtube',
      redirect_uris: [
        'https://app.example.com/api/channels/oauth/callback',
        'http://localhost:3000/api/channels/oauth/callback'
      ]
    };
  }

  if (fileConfig && fileConfig.client_id) {
    return fileConfig;
  }

  if (envClientId && envClientSecret) {
    return {
      client_id: envClientId,
      client_secret: envClientSecret,
      project_id: 'flowra-youtube',
      redirect_uris: [
        'https://app.example.com/api/channels/oauth/callback',
        'http://localhost:3000/api/channels/oauth/callback'
      ]
    };
  }

  return null;
}

// Inisialisasi OAuth2 client
function getOAuthClient(req, explicitRedirect) {
  const cfg = getClientConfig();
  if (!cfg) throw new Error('client_secret.json belum ditemukan di data/config/. Letakkan file dari Google Cloud Console.');
  
  if (explicitRedirect) {
    const client = new OAuth2(cfg.client_id, cfg.client_secret, explicitRedirect);
    client._computedRedirectUri = explicitRedirect;
    return client;
  }

  let redirect = '';
  const registeredUris = cfg.redirect_uris || [];

  if (req) {
    const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
    const matchedUri = registeredUris.find(uri => uri.includes(host));
    
    if (matchedUri) {
      redirect = matchedUri;
    } else if (registeredUris.length > 0) {
      // Prioritaskan URI yang sudah terdaftar di Google Cloud Console untuk menghindari redirect_uri_mismatch
      redirect = registeredUris[0];
    } else {
      const isLocalhost = host.includes('localhost') || host.includes('127.0.0.1');
      if (isLocalhost) {
        const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
        redirect = `${protocol}://${host}/api/channels/oauth/callback`;
      } else {
        const protocol = req.headers['x-forwarded-proto'] || 'https';
        redirect = host === 'app.example.com'
          ? `${protocol}://${host}/api/channels/oauth/callback`
          : `${protocol}://${host}/flowra/api/channels/oauth/callback`;
      }
    }
  } else {
    const port = db.prepare('SELECT value FROM settings WHERE key=?').get('port')?.value || '3000';
    redirect = registeredUris.length > 0 ? registeredUris[0] : `http://localhost:${port}/api/channels/oauth/callback`;
  }
  
  const client = new OAuth2(cfg.client_id, cfg.client_secret, redirect);
  client._computedRedirectUri = redirect;
  return client;
}

// Generate URL otorisasi
function getAuthUrl(req) {
  const client = getOAuthClient(req);
  const userId = req.user ? req.user.id : (req.apiKey ? req.apiKey.user_id : '');
  const state = Math.random().toString(36).slice(2) + '_' + userId;
  const redirectUri = client._computedRedirectUri;

  const expiresAt = Date.now() + 10 * 60 * 1000;
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
    .run(`oauth_state_${state}`, JSON.stringify({ userId, redirectUri, expiresAt }));

  return client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    state,
    prompt: 'consent select_account'
  });
}

// Tukar code dengan token & simpan channel
async function exchangeCode(code, state, req) {
  const stateKey = `oauth_state_${state}`;
  const storedRaw = db.prepare('SELECT value FROM settings WHERE key=?').get(stateKey);

  db.prepare('DELETE FROM settings WHERE key=?').run(stateKey);

  if (!storedRaw) {
    throw new Error('OAuth state tidak valid atau sudah kedaluwarsa.');
  }

  let storedData;
  try {
    storedData = JSON.parse(storedRaw.value);
  } catch {
    throw new Error('OAuth state rusak.');
  }

  if (Date.now() > storedData.expiresAt) {
    throw new Error('OAuth state telah kedaluwarsa. Silakan ulangi proses koneksi channel.');
  }
  const client = getOAuthClient(req, storedData.redirectUri);
  const { tokens } = await client.getToken(code);
  console.log('[youtube-auth exchangeCode] Granted tokens.scope:', tokens.scope);
  client.setCredentials(tokens);

  const yt = google.youtube({ version: 'v3', auth: client });
  let chResp;
  try {
    chResp = await yt.channels.list({
      part: 'snippet',
      mine: true
    });
  } catch (err) {
    console.error('[youtube-auth exchangeCode] yt.channels.list error:', err.message, err.response?.data);
    throw new Error(`Gagal membaca data channel YouTube dari Google API: ${err.message}`);
  }

  const items = chResp.data?.items || [];
  console.log(`[youtube-auth exchangeCode] Channels found: ${items.length}`);
  const ch = items[0];
  if (!ch) {
    console.warn('[youtube-auth exchangeCode] Zero channels in response:', JSON.stringify(chResp.data));
    throw new Error(
      'Tidak ada channel YouTube aktif pada profil Google yang Anda pilih. ' +
      'Jika channel Anda adalah Brand Account (seperti AKU MARS atau Xymphonys), pastikan memilih nama channel tersebut saat Google menampilkan daftar akun, bukan nama email utama.'
    );
  }

  let base64Thumb = ch.snippet.thumbnails.default.url;
  try {
    base64Thumb = await downloadImageAsBase64(ch.snippet.thumbnails.default.url);
  } catch (err) {
    console.warn('[youtube-auth] Gagal download thumbnail, fallback ke URL asli:', err.message);
  }

  const userId = storedData.userId ? Number(storedData.userId) : null;

  const encAccess = tokens.access_token ? encrypt(tokens.access_token) : null;
  const encRefresh = tokens.refresh_token ? encrypt(tokens.refresh_token) : null;

  const existing = db.prepare('SELECT id, user_id FROM channels WHERE channel_id = ?').get(ch.id);
  if (existing) {
    if (existing.user_id != null && Number(existing.user_id) !== userId) {
      throw new Error('Channel sudah dimiliki user lain; reconnect tidak boleh memindahkan kepemilikan secara diam-diam.');
    }
    db.prepare(`UPDATE channels SET title=?, thumbnail=?, access_token=COALESCE(?, access_token), refresh_token=COALESCE(?, refresh_token), token_expiry=COALESCE(?, token_expiry), user_id=?
                WHERE channel_id=?`).run(
      ch.snippet.title, base64Thumb,
      encAccess, encRefresh, tokens.expiry_date, existing.user_id ?? userId,
      ch.id
    );
  } else {
    db.prepare(`INSERT INTO channels (channel_id, title, thumbnail, access_token, refresh_token, token_expiry, user_id)
                VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
      ch.id, ch.snippet.title, base64Thumb,
      encAccess, encRefresh, tokens.expiry_date, userId
    );
  }
  return { id: ch.id, title: ch.snippet.title };
}

// Dapatkan OAuth2 client untuk channel tertentu (auto refresh token)
async function getClientForChannel(channelRowId) {
  const row = db.prepare('SELECT * FROM channels WHERE id = ?').get(channelRowId);
  if (!row) throw new Error('Channel tidak ditemukan.');
  const client = getOAuthClient();
  client.setCredentials({
    access_token: decrypt(row.access_token),
    refresh_token: decrypt(row.refresh_token),
    expiry_date: row.token_expiry
  });
  if (row.token_expiry && Date.now() >= row.token_expiry) {
    const refreshed = await client.refreshAccessToken();
    const newTokens = refreshed.credentials;
    client.setCredentials(newTokens);
    db.prepare(`UPDATE channels SET access_token=?, token_expiry=? WHERE id=?`).run(
      encrypt(newTokens.access_token), newTokens.expiry_date, row.id
    );
  }
  return client;
}

module.exports = {
  hasClientSecret,
  getClientConfig,
  getOAuthClient,
  getAuthUrl,
  exchangeCode,
  getClientForChannel,
  SCOPES
};
