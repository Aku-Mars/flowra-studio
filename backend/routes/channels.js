// Routes: Channels (YouTube OAuth2)
const express = require('express');
const router = express.Router();
const db = require('../db/database');
const youtubeAuth = require('../services/youtube-auth');
const { getVideoUploadLimitSetting, getMidnightPT, recordQuotaUsage } = require('../services/quota-monitor');
const { CONFIG_DIR } = require('../services/asset-paths');
const { isAdmin, isSuperAdmin, isAdminRole } = require('../middleware/roles');
const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { parseOAuthCredential } = require('../services/upload-validation');
const { rankComments } = require('../services/comment-priority');
const { checkCommentLimit, checkAiLimit, getCommentUsageToday, incrementCommentUsage } = require('../middleware/planCheck');
const { generateAiReply, processAutoReplyForChannel } = require('../services/auto-reply');
const { logInfo, logSuccess, logWarn, logError } = require('../services/logger');

// List semua channel
router.get('/', (req, res) => {
  const userId = isSuperAdmin(req) ? null : (req.user?.id || req.apiKey?.user_id);
  let query = 'SELECT id, channel_id, title, thumbnail, created_at FROM channels';
  const params = [];
  if (userId) {
    query += ' WHERE user_id = ?';
    params.push(userId);

  }
  query += ' ORDER BY title';
  const rows = db.prepare(query).all(...params);
  res.json(rows);
});

// Cek status konfigurasi OAuth (INF-03)
router.get('/oauth/status', (req, res) => {
  const isConfigured = youtubeAuth.hasClientSecret();
  if (isAdmin(req)) {
    return res.json({ configured: isConfigured, hasClientSecret: isConfigured });
  }
  res.json({ configured: isConfigured });
});

// Mulai OAuth flow — redirect ke Google
const { checkChannelLimit } = require('../middleware/planCheck');

router.get('/oauth/start', checkChannelLimit, (req, res) => {
  try {
    const url = youtubeAuth.getAuthUrl(req);
    res.json({ authUrl: url });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

function getFrontendSettingsUrl(req) {
  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host || '';
  const isLocalhost = host.includes('localhost') || host.includes('127.0.0.1');
  if (isLocalhost) {
    const proto = req?.headers?.['x-forwarded-proto'] || 'http';
    return `${proto}://${host}/settings`;
  }
  return 'https://app.example.com/settings';
}

function renderOAuthSuccessHtml(settingsUrl = 'https://app.example.com/settings') {
  const safeUrl = String(settingsUrl).replace(/"/g, '&quot;');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Channel Connected - Flowra Studio</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0f172a;
      color: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 24px;
    }
    .card {
      background: #1e293b;
      border: 1px solid #334155;
      padding: 40px 32px;
      border-radius: 20px;
      max-width: 440px;
      width: 100%;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0,0,0,0.6);
    }
    .icon {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: rgba(74,222,128,0.12);
      border: 1px solid rgba(74,222,128,0.25);
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 20px;
    }
    .icon svg {
      width: 32px;
      height: 32px;
      stroke: #4ade80;
      fill: none;
      stroke-width: 2.5;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    h2 {
      font-size: 20px;
      font-weight: 700;
      color: #f8fafc;
      margin-bottom: 8px;
      letter-spacing: -0.3px;
    }
    p {
      color: #94a3b8;
      font-size: 14px;
      line-height: 1.6;
      margin-bottom: 22px;
    }
    .btn-return {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      width: 100%;
      padding: 12px 20px;
      background: #2563eb;
      color: #ffffff;
      font-weight: 600;
      font-size: 14px;
      border-radius: 10px;
      text-decoration: none;
      cursor: pointer;
      border: none;
      transition: background 0.2s ease, transform 0.1s ease;
      box-shadow: 0 4px 14px rgba(37, 99, 235, 0.35);
      margin-bottom: 14px;
    }
    .btn-return:hover {
      background: #1d4ed8;
      transform: translateY(-1px);
    }
    .btn-return:active {
      transform: scale(0.98);
    }
    .close-hint {
      font-size: 12px;
      color: #64748b;
      margin-top: 4px;
    }
    .close-hint span {
      color: #38bdf8;
      font-weight: 600;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">
      <svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
    </div>
    <h2 id="heading">Channel Connected!</h2>
    <p id="desc">Your YouTube channel has been successfully linked to Flowra Studio.</p>
    <a href="${safeUrl}" class="btn-return" id="btnAction">
      <span id="btnText">Close Window</span>
      <svg id="btnIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
    </a>
    <div class="close-hint" id="closeHint">Closing window automatically...</div>
  </div>
  <script>
    (function() {
      var target = ${JSON.stringify(settingsUrl)};
      var isMobile = /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || (window.innerWidth <= 768 && !window.opener);
      var isPopup = Boolean(window.opener && !window.opener.closed) || (window.name === 'flowra_youtube_oauth');

      var lang = 'en';
      try {
        var stored = localStorage.getItem('flowra_lang');
        if (stored === 'id' || stored === 'en') {
          lang = stored;
        } else if ((navigator.language || '').toLowerCase().startsWith('id')) {
          lang = 'id';
        }
      } catch (_) {
        lang = 'en';
      }

      var t = {
        en: {
          title: 'Channel Connected - Flowra Studio',
          heading: 'Channel Connected!',
          desc: 'Your YouTube channel has been successfully linked to Flowra Studio.',
          btnDesktop: 'Close Window',
          btnMobile: 'Return to Flowra Studio',
          hintDesktop: 'Closing window automatically...',
          hintMobile: 'Redirecting back in ',
          hintMobileSuffix: 's...'
        },
        id: {
          title: 'Channel Terhubung - Flowra Studio',
          heading: 'Channel Terhubung!',
          desc: 'Channel YouTube Anda berhasil dihubungkan ke Flowra Studio.',
          btnDesktop: 'Tutup Jendela',
          btnMobile: 'Kembali ke Flowra Studio',
          hintDesktop: 'Menutup jendela otomatis...',
          hintMobile: 'Mengalihkan kembali dalam ',
          hintMobileSuffix: ' detik...'
        }
      }[lang] || {};

      document.title = t.title || 'Channel Connected - Flowra Studio';
      var h2El = document.getElementById('heading');
      var descEl = document.getElementById('desc');
      var btnEl = document.getElementById('btnAction');
      var btnTextEl = document.getElementById('btnText');
      var btnIconEl = document.getElementById('btnIcon');
      var closeHintEl = document.getElementById('closeHint');

      if (h2El) h2El.textContent = t.heading;
      if (descEl) descEl.textContent = t.desc;

      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage({ type: 'FLOWRA_CHANNEL_CONNECTED' }, '*');
        }
      } catch (_) {}

      if (isPopup) {
        if (btnTextEl) btnTextEl.textContent = t.btnDesktop;
        if (closeHintEl) closeHintEl.textContent = t.hintDesktop;
        if (btnIconEl) btnIconEl.innerHTML = '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>';

        if (btnEl) {
          btnEl.onclick = function(e) {
            e.preventDefault();
            window.close();
          };
        }

        try { window.close(); } catch (_) {}

        var attempts = 0;
        var closeInterval = setInterval(function() {
          attempts++;
          try { window.close(); } catch (_) {}
          if (attempts >= 10) clearInterval(closeInterval);
        }, 200);
      } else {
        if (btnTextEl) btnTextEl.textContent = t.btnMobile;
        if (btnIconEl) btnIconEl.innerHTML = '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>';
        if (btnEl) btnEl.href = target;

        var sec = 1;
        function updateHint() {
          if (closeHintEl) {
            closeHintEl.innerHTML = (t.hintMobile || 'Redirecting back in ') + '<span id="secCount">' + sec + '</span>' + (t.hintMobileSuffix || 's...');
          }
        }
        updateHint();

        var redirTimer = setInterval(function() {
          sec--;
          var secEl = document.getElementById('secCount');
          if (secEl) secEl.textContent = sec;
          if (sec <= 0) {
            clearInterval(redirTimer);
            window.location.replace(target);
          }
        }, 1000);
      }
    })();
  </script>
</body>
</html>`;
}

const OAUTH_SUCCESS_HTML = renderOAuthSuccessHtml();

function renderOAuthErrorHtml(msg, settingsUrl = 'https://app.example.com/settings') {
  const safeMsg = String(msg || 'Authorization failed or cancelled.').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safeUrl = String(settingsUrl).replace(/"/g, '&quot;');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Authorization Failed - Flowra Studio</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0f172a;
      color: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 24px;
    }
    .card {
      background: #1e293b;
      border: 1px solid #334155;
      padding: 36px 32px;
      border-radius: 20px;
      max-width: 440px;
      width: 100%;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0,0,0,0.6);
    }
    .icon {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: rgba(239,68,68,0.12);
      border: 1px solid rgba(239,68,68,0.25);
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 20px;
    }
    .icon svg {
      width: 32px;
      height: 32px;
      stroke: #ef4444;
      fill: none;
      stroke-width: 2.5;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    h2 {
      font-size: 20px;
      font-weight: 700;
      color: #f87171;
      margin-bottom: 8px;
    }
    p {
      color: #94a3b8;
      font-size: 14px;
      line-height: 1.6;
      margin-bottom: 20px;
    }
    .err {
      background: #334155;
      padding: 10px 14px;
      border-radius: 8px;
      font-family: monospace;
      font-size: 13px;
      color: #fca5a5;
      margin: 16px 0;
      word-break: break-all;
    }
    .btn-return {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      width: 100%;
      padding: 12px 20px;
      background: #334155;
      color: #f8fafc;
      font-weight: 600;
      font-size: 14px;
      border-radius: 10px;
      text-decoration: none;
      cursor: pointer;
      border: none;
      transition: background 0.2s, transform 0.1s;
    }
    .btn-return:hover {
      background: #475569;
      transform: translateY(-1px);
    }
    .btn-return:active {
      transform: scale(0.98);
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">
      <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
    </div>
    <h2 id="errHeading">Authorization Failed</h2>
    <div class="err">${safeMsg}</div>
    <p id="errDesc">Please close this window or return to Flowra Studio.</p>
    <a href="${safeUrl}" class="btn-return" id="errBtn">
      <span id="errBtnText">Close Window</span>
    </a>
  </div>
  <script>
    (function() {
      var isPopup = Boolean(window.opener && !window.opener.closed) || (window.name === 'flowra_youtube_oauth');
      var lang = 'en';
      try {
        var stored = localStorage.getItem('flowra_lang');
        if (stored === 'id' || stored === 'en') {
          lang = stored;
        } else if ((navigator.language || '').toLowerCase().startsWith('id')) {
          lang = 'id';
        }
      } catch (_) {
        lang = 'en';
      }

      var t = {
        en: {
          title: 'Authorization Failed - Flowra Studio',
          heading: 'Authorization Failed',
          desc: 'Please close this window or return to Flowra Studio.',
          btnDesktop: 'Close Window',
          btnMobile: 'Return to Flowra Studio'
        },
        id: {
          title: 'Autorisasi Gagal - Flowra Studio',
          heading: 'Autorisasi Gagal',
          desc: 'Silakan tutup jendela ini atau kembali ke Flowra Studio.',
          btnDesktop: 'Tutup Jendela',
          btnMobile: 'Kembali ke Flowra Studio'
        }
      }[lang] || {};

      document.title = t.title || 'Authorization Failed - Flowra Studio';
      var h2El = document.getElementById('errHeading');
      var descEl = document.getElementById('errDesc');
      var btnEl = document.getElementById('errBtn');
      var btnTextEl = document.getElementById('errBtnText');

      if (h2El) h2El.textContent = t.heading;
      if (descEl) descEl.textContent = t.desc;

      if (isPopup) {
        if (btnTextEl) btnTextEl.textContent = t.btnDesktop;
        if (btnEl) {
          btnEl.onclick = function(e) {
            e.preventDefault();
            window.close();
          };
        }
      } else {
        if (btnTextEl) btnTextEl.textContent = t.btnMobile;
      }
    })();
  </script>
</body>
</html>`;
}

async function oauthCallback(req, res) {
  const { code, state, error, error_description } = req.query;
  const settingsUrl = getFrontendSettingsUrl(req);
  res.type('html');
  if (error) {
    console.error('[youtube-auth OAuth error from Google]', error, error_description);
    return res.status(400).send(renderOAuthErrorHtml(error_description || error, settingsUrl));
  }
  try {
    // [FIX M-5] JANGAN parsing userId dari state secara manual — state tidak diverifikasi di sini.
    // exchangeCode() sudah menyimpan state + userId di DB saat /oauth/start dan memverifikasi
    // signature + expiry di DB sebelum memproses token. Channel limit sudah dicek di /oauth/start.
    // Cek channel limit kedua kali di sini sudah redundant & berbahaya (bisa dibypass dengan state palsu).
    const channelData = await youtubeAuth.exchangeCode(code, state, req);
    logSuccess('channel', 'channel.connect', 'YouTube channel successfully connected via OAuth', { req, channel: channelData });
    res.send(renderOAuthSuccessHtml(settingsUrl));
  } catch (e) {
    console.error('[youtube-auth exchangeCode error]', e);
    logError('channel', 'channel.connect_fail', `Failed to connect YouTube channel via OAuth: ${e.message}`, { req, error: e.message });
    res.status(400).send(renderOAuthErrorHtml(e.message || String(e), settingsUrl));
  }
}
router.get('/oauth/callback', oauthCallback);
router.oauthCallback = oauthCallback;

// Stats semua channel (untuk dashboard) — HARUS sebelum /:id
router.get('/stats/all', (req, res) => {
  const userId = isSuperAdmin(req) ? null : (req.user?.id || req.apiKey?.user_id);

  const result = db.prepare(`
    SELECT
      c.id, c.title, c.thumbnail,
      COUNT(t.id) as total,
      COALESCE(SUM(CASE WHEN t.status='completed' THEN 1 ELSE 0 END), 0) as completed,
      COALESCE(SUM(CASE WHEN t.status='failed' THEN 1 ELSE 0 END), 0) as failed
    FROM channels c
    LEFT JOIN tasks t ON t.channel_id = c.id
    ${userId ? 'WHERE c.user_id = ?' : ''}
    GROUP BY c.id
    ORDER BY c.title
  `).all(...(userId ? [userId] : []));

  const withRate = result.map(ch => ({
    ...ch,
    successRate: (ch.completed + ch.failed) > 0
      ? Math.round((ch.completed / (ch.completed + ch.failed)) * 100)
      : 0
  }));

  res.json(withRate);
});

function getOwnedChannel(req, id) {
  const channel = db.prepare('SELECT id, channel_id, title, user_id FROM channels WHERE id=?').get(id);
  if (!channel) return { status: 404, error: 'Channel tidak ditemukan' };
  const userId = isSuperAdmin(req) ? null : (req.user?.id || req.apiKey?.user_id);
  if (userId && channel.user_id !== userId) return { status: 403, error: 'Akses ditolak' };
  return { channel };
}

router.get('/:id([0-9]+)/youtube/videos', async (req, res) => {
  const owned = getOwnedChannel(req, req.params.id);
  if (!owned.channel) return res.status(owned.status).json({ error: owned.error });
  try {
    const client = await youtubeAuth.getClientForChannel(owned.channel.id);
    const yt = google.youtube({ version: 'v3', auth: client });
    const channelResponse = await yt.channels.list({ part: 'contentDetails', id: [owned.channel.channel_id] });
    const uploadsPlaylistId = channelResponse.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsPlaylistId) return res.json({ items: [], nextPageToken: null });
    const response = await yt.playlistItems.list({
      part: 'snippet,contentDetails,status',
      playlistId: uploadsPlaylistId,
      maxResults: Math.min(50, Math.max(1, Number(req.query.maxResults) || 25)),
      pageToken: req.query.pageToken || undefined
    });
    res.json({ items: response.data.items || [], nextPageToken: response.data.nextPageToken || null });
  } catch (error) {
    res.status(error.response?.status || 502).json({ error: 'Gagal membaca video YouTube untuk channel ini' });
  }
});

router.get('/:id([0-9]+)/youtube/comments', async (req, res) => {
  const owned = getOwnedChannel(req, req.params.id);
  if (!owned.channel) return res.status(owned.status).json({ error: owned.error });
  try {
    const client = await youtubeAuth.getClientForChannel(owned.channel.id);
    const yt = google.youtube({ version: 'v3', auth: client });
    const order = req.query.order === 'relevance' ? 'relevance' : 'time';
    const maxResults = Math.min(100, Math.max(1, Number(req.query.maxResults) || 100));
    const quota = getCommentUsageToday(owned.channel.user_id);

    if (req.query.videoId) {
      try {
        recordQuotaUsage(owned.channel.id, 1, 'commentThreads.list', 'youtube_queries');
        const response = await yt.commentThreads.list({
          part: 'snippet,replies',
          videoId: String(req.query.videoId),
          maxResults,
          order,
          pageToken: req.query.pageToken || undefined,
          textFormat: 'plainText'
        });
        const ranked = rankComments(response.data.items || [], owned.channel.channel_id);
        return res.json({ items: ranked, nextPageToken: response.data.nextPageToken || null, quota });
      } catch (vidErr) {
        const reason = vidErr.response?.data?.error?.errors?.[0]?.reason || vidErr.message;
        if (reason === 'commentsDisabled') {
          return res.json({ items: [], nextPageToken: null, notice: 'comments_disabled', quota });
        }
        throw vidErr;
      }
    }

    // Try fetching channel-wide comments first
    try {
      recordQuotaUsage(owned.channel.id, 1, 'commentThreads.list', 'youtube_queries');
      const response = await yt.commentThreads.list({
        part: 'snippet,replies',
        allThreadsRelatedToChannelId: owned.channel.channel_id,
        maxResults,
        order,
        pageToken: req.query.pageToken || undefined,
        textFormat: 'plainText'
      });
      const ranked = rankComments(response.data.items || [], owned.channel.channel_id);
      return res.json({ items: ranked, nextPageToken: response.data.nextPageToken || null, quota });
    } catch (chanErr) {
      const reason = chanErr.response?.data?.error?.errors?.[0]?.reason || '';
      console.warn(`[youtube:comments] allThreadsRelatedToChannelId failed for ${owned.channel.channel_id} (${reason || chanErr.message}), falling back to video comments...`);

      if (reason === 'commentsDisabled') {
        return res.json({ items: [], nextPageToken: null, notice: 'comments_disabled', quota });
      }

      if (chanErr.response?.status === 401 || reason === 'tokenExpired' || reason === 'authError') {
        return res.status(401).json({
          error: 'Sesi YouTube channel telah berakhir atau izin dicabut. Silakan hubungkan ulang channel di Pengaturan.',
          errorEn: 'YouTube channel session has expired or authorization was revoked. Please reconnect the channel in Settings.',
          code: 'AUTH_EXPIRED'
        });
      }

      // Fallback: Fetch uploads playlist -> get latest video comments
      try {
        recordQuotaUsage(owned.channel.id, 1, 'channels.list', 'youtube_queries');
        const channelResponse = await yt.channels.list({ part: 'contentDetails', id: [owned.channel.channel_id] });
        const uploadsPlaylistId = channelResponse.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
        if (!uploadsPlaylistId) {
          return res.json({ items: [], nextPageToken: null, quota });
        }

        recordQuotaUsage(owned.channel.id, 1, 'playlistItems.list', 'youtube_queries');
        const videosResponse = await yt.playlistItems.list({
          part: 'contentDetails',
          playlistId: uploadsPlaylistId,
          maxResults: 6
        });
        const videoIds = (videosResponse.data.items || []).map(it => it.contentDetails?.videoId).filter(Boolean);
        if (!videoIds.length) {
          return res.json({ items: [], nextPageToken: null, quota });
        }

        const threadsPerVideo = Math.max(5, Math.floor(maxResults / videoIds.length));
        const results = await Promise.allSettled(
          videoIds.map(vId => {
            recordQuotaUsage(owned.channel.id, 1, 'commentThreads.list', 'youtube_queries');
            return yt.commentThreads.list({
              part: 'snippet,replies',
              videoId: vId,
              maxResults: threadsPerVideo,
              order,
              textFormat: 'plainText'
            });
          })
        );

        let combined = [];
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value.data?.items) {
            combined.push(...r.value.data.items);
          }
        }

        if (order === 'time') {
          combined.sort((a, b) => {
            const tA = new Date(a.snippet?.topLevelComment?.snippet?.publishedAt || 0).getTime();
            const tB = new Date(b.snippet?.topLevelComment?.snippet?.publishedAt || 0).getTime();
            return tB - tA;
          });
        }

        const ranked = rankComments(combined, owned.channel.channel_id);
        return res.json({ items: ranked, nextPageToken: null, fallback: true, quota });
      } catch (fallbackError) {
        console.error('[youtube:comments fallback failed]', fallbackError.response?.data || fallbackError.message);
        throw chanErr;
      }
    }
  } catch (error) {
    const errorData = error.response?.data?.error;
    const reason = errorData?.errors?.[0]?.reason || error.code || '';
    const message = errorData?.message || error.message || 'Unknown error';
    console.error(`[youtube:comments error] channel=${owned.channel.channel_id} (reason: ${reason}):`, message);

    if (error.response?.status === 401 || reason === 'tokenExpired' || reason === 'authError') {
      return res.status(401).json({
        error: 'Sesi YouTube channel telah berakhir atau izin dicabut. Silakan hubungkan ulang channel di Pengaturan.',
        errorEn: 'YouTube channel session has expired or authorization was revoked. Please reconnect the channel in Settings.',
        code: 'AUTH_EXPIRED'
      });
    }

    if (reason === 'quotaExceeded') {
      return res.status(429).json({
        error: 'Kuota YouTube API harian habis. Silakan coba lagi besok.',
        errorEn: 'YouTube API daily quota exceeded. Please try again tomorrow.',
        code: 'QUOTA_EXCEEDED'
      });
    }

    res.status(error.response?.status || 502).json({
      error: `Gagal membaca komentar YouTube: ${message}`,
      errorEn: `Failed to fetch YouTube comments: ${message}`,
      reason,
      code: 'YOUTUBE_API_ERROR'
    });
  }
});

// Sisa kuota balas komentar harian & status plan
router.get('/:id([0-9]+)/youtube/comments/quota', (req, res) => {
  const owned = getOwnedChannel(req, req.params.id);
  if (!owned.channel) return res.status(owned.status).json({ error: owned.error });
  const usage = getCommentUsageToday(owned.channel.user_id);
  res.json(usage);
});

// AI Generate Draft Reply menggunakan Few-Shot Persona (dibatasi kuota AI bulanan)
router.post('/:id([0-9]+)/youtube/comments/ai-draft', checkAiLimit, async (req, res) => {
  const owned = getOwnedChannel(req, req.params.id);
  if (!owned.channel) return res.status(owned.status).json({ error: owned.error });
  const { commentText, authorName, videoTitle } = req.body;
  if (!commentText) return res.status(400).json({ error: 'commentText wajib diisi' });

  try {
    const reply = await generateAiReply({
      channelId: owned.channel.id,
      commentText,
      authorName,
      videoTitle,
      userId: owned.channel.user_id
    });
    res.json({ success: true, replyText: reply });
  } catch (err) {
    console.error('[youtube:ai-draft error]', err.message);
    res.status(500).json({ error: 'Gagal membuat draf balasan AI: ' + err.message });
  }
});

// Balas komentar YouTube (Dibatasi kuota harian & dicatat)
router.post('/:id([0-9]+)/youtube/comments/reply', checkCommentLimit, async (req, res) => {
  const owned = getOwnedChannel(req, req.params.id);
  if (!owned.channel) return res.status(owned.status).json({ error: owned.error });
  const { parentId, text } = req.body;
  if (!parentId || !text || !text.trim()) {
    return res.status(400).json({ error: 'parentId dan text wajib diisi' });
  }
  try {
    const client = await youtubeAuth.getClientForChannel(owned.channel.id);
    const yt = google.youtube({ version: 'v3', auth: client });
    const response = await yt.comments.insert({
      part: 'snippet',
      requestBody: {
        snippet: {
          parentId: String(parentId),
          textOriginal: String(text).trim()
        }
      }
    });

    recordQuotaUsage(owned.channel.id, 50, 'comments.insert', 'youtube_queries');

    // Catat pemakaian kuota komentar harian
    incrementCommentUsage(owned.channel.user_id, owned.channel.id, 1);

    // Simpan ke log balasan agar terdeteksi sudah dibalas
    try {
      db.prepare(`
        INSERT INTO comment_replies_log (channel_id, youtube_comment_id, author_name, reply_text, status)
        VALUES (?, ?, 'User Manual Reply', ?, 'replied')
        ON CONFLICT(youtube_comment_id) DO UPDATE SET reply_text=?, status='replied'
      `).run(owned.channel.id, parentId, text.trim(), text.trim());
    } catch (_) {}

    res.json({ success: true, item: response.data, quota: getCommentUsageToday(owned.channel.user_id) });
  } catch (error) {
    console.error('[youtube:reply error]', error.response?.data || error.message);
    res.status(error.response?.status || 502).json({ error: error.response?.data?.error?.message || 'Gagal membalas komentar YouTube' });
  }
});

// Tulis komentar baru pada video (Dibatasi kuota harian)
router.post('/:id([0-9]+)/youtube/comments', checkCommentLimit, async (req, res) => {
  const owned = getOwnedChannel(req, req.params.id);
  if (!owned.channel) return res.status(owned.status).json({ error: owned.error });
  const { videoId, text } = req.body;
  if (!videoId || !text || !text.trim()) {
    return res.status(400).json({ error: 'videoId dan text wajib diisi' });
  }
  try {
    const client = await youtubeAuth.getClientForChannel(owned.channel.id);
    const yt = google.youtube({ version: 'v3', auth: client });
    const response = await yt.commentThreads.insert({
      part: 'snippet',
      requestBody: {
        snippet: {
          videoId: String(videoId),
          topLevelComment: {
            snippet: {
              textOriginal: String(text).trim()
            }
          }
        }
      }
    });

    recordQuotaUsage(owned.channel.id, 50, 'commentThreads.insert', 'youtube_queries');

    incrementCommentUsage(owned.channel.user_id, owned.channel.id, 1);
    res.json({ success: true, item: response.data, quota: getCommentUsageToday(owned.channel.user_id) });
  } catch (error) {
    console.error('[youtube:comment error]', error.response?.data || error.message);
    res.status(error.response?.status || 502).json({ error: error.response?.data?.error?.message || 'Gagal mengirim komentar YouTube' });
  }
});

// Ambil konfigurasi Auto-Reply channel
router.get('/:id([0-9]+)/auto-reply-config', (req, res) => {
  const owned = getOwnedChannel(req, req.params.id);
  if (!owned.channel) return res.status(owned.status).json({ error: owned.error });
  const row = db.prepare('SELECT auto_reply_enabled, auto_reply_style_sample, auto_reply_tone, auto_reply_length, auto_reply_language, auto_reply_mode, auto_reply_time_range, last_comment_check FROM channels WHERE id=?').get(owned.channel.id);
  res.json(row || {
    auto_reply_enabled: 0,
    auto_reply_style_sample: '',
    auto_reply_tone: 'friendly',
    auto_reply_length: 'adaptive',
    auto_reply_language: 'auto',
    auto_reply_mode: 'auto',
    auto_reply_time_range: '24h',
    last_comment_check: 0
  });
});

// Simpan konfigurasi Auto-Reply channel
router.put('/:id([0-9]+)/auto-reply-config', (req, res) => {
  const owned = getOwnedChannel(req, req.params.id);
  if (!owned.channel) return res.status(owned.status).json({ error: owned.error });
  const { auto_reply_enabled, auto_reply_style_sample, auto_reply_tone, auto_reply_length, auto_reply_language, auto_reply_mode, auto_reply_time_range } = req.body;
  const validLength = ['adaptive', 'short', 'medium', 'detailed'].includes(auto_reply_length) ? auto_reply_length : 'adaptive';
  const validLang = ['auto', 'id', 'en', 'ar', 'es', 'pt', 'fr', 'de', 'ja', 'ko', 'zh', 'ru', 'th', 'vi', 'hi', 'jv', 'sunda'].includes(auto_reply_language) ? auto_reply_language : 'auto';

  db.prepare(`
    UPDATE channels
    SET auto_reply_enabled = ?,
        auto_reply_style_sample = ?,
        auto_reply_tone = ?,
        auto_reply_length = ?,
        auto_reply_language = ?,
        auto_reply_mode = ?,
        auto_reply_time_range = ?
    WHERE id = ?
  `).run(
    auto_reply_enabled ? 1 : 0,
    auto_reply_style_sample || '',
    auto_reply_tone || 'friendly',
    validLength,
    validLang,
    auto_reply_mode || 'auto',
    auto_reply_time_range || '24h',
    owned.channel.id
  );

  logInfo('auto_comment', 'config_update', `Auto-reply settings updated for channel "${owned.channel.title || owned.channel.id}" (status: ${auto_reply_enabled ? 'enabled' : 'disabled'}, tone: ${auto_reply_tone || 'friendly'}, length: ${validLength}, language: ${validLang}, mode: ${auto_reply_mode || 'auto'}, range: ${auto_reply_time_range || '24h'})`, {
    req,
    userId: req.user?.id || owned.channel.user_id,
    details: { channelId: owned.channel.id, enabled: Boolean(auto_reply_enabled), tone: auto_reply_tone, length: validLength, language: validLang, mode: auto_reply_mode, timeRange: auto_reply_time_range || '24h' }
  });

  res.json({ success: true, message: 'Pengaturan auto-reply berhasil disimpan' });
});

// Eksekusi manual 1 siklus Auto-Reply (Mendukung porsi 20% standar atau drainAll)
router.post('/:id([0-9]+)/youtube/comments/auto-run', async (req, res) => {
  const owned = getOwnedChannel(req, req.params.id);
  if (!owned.channel) return res.status(owned.status).json({ error: owned.error });

  const isDrainAll = req.body?.drainAll === true || req.query?.drainAll === 'true';
  const customLimit = req.body?.limit ? parseInt(req.body.limit, 10) : undefined;

  logInfo('auto_comment', 'manual_trigger', `Manual auto-reply trigger executed for channel "${owned.channel.title || owned.channel.id}" (drainAll: ${isDrainAll})`, {
    req,
    userId: req.user?.id || owned.channel.user_id,
    details: { channelId: owned.channel.id, drainAll: isDrainAll }
  });

  const result = await processAutoReplyForChannel(owned.channel.id, {
    isManual: true,
    drainAll: isDrainAll,
    limit: customLimit
  });
  res.json(result);
});

// Hapus channel
router.delete('/:id([0-9]+)', (req, res) => {
  const ch = db.prepare('SELECT user_id, title FROM channels WHERE id=?').get(req.params.id);
  if (!ch) return res.status(404).json({ error: 'Channel tidak ditemukan' });
  const userId = isSuperAdmin(req) ? null : (req.user?.id || req.apiKey?.user_id);
  if (userId && ch.user_id !== userId) {
    return res.status(403).json({ error: 'Akses ditolak' });
  }

  db.prepare('DELETE FROM channels WHERE id=?').run(req.params.id);

  logWarn('channel', 'delete', `YouTube channel "${ch.title || req.params.id}" disconnected`, {
    req,
    userId: req.user?.id || ch.user_id,
    details: { channelId: req.params.id, title: ch.title }
  });

  res.json({ success: true });
});

// Stats per-channel
router.get('/:id([0-9]+)/stats', (req, res) => {
  const ch = db.prepare('SELECT id, title, thumbnail, user_id FROM channels WHERE id=?').get(req.params.id);
  if (!ch) return res.status(404).json({ error: 'Channel tidak ditemukan' });
  const userId = isSuperAdmin(req) ? null : (req.user?.id || req.apiKey?.user_id);
  if (userId && ch.user_id !== userId) {
    return res.status(403).json({ error: 'Akses ditolak' });
  }

  const stats = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) as completed,
      SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) as failed,
      SUM(CASE WHEN status IN ('uploading','rendering','queued','rendered','scheduled') THEN 1 ELSE 0 END) as active,
      SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) as pending
    FROM tasks WHERE channel_id=?
  `).get(req.params.id);
  const cycleResetSec = Math.floor(getMidnightPT().getTime() / 1000);
  const quota = db.prepare("SELECT COALESCE(SUM(units_used),0) as used FROM quota_usage WHERE channel_id=? AND quota_type='video_upload' AND created_at >= ?").get(req.params.id, cycleResetSec);
  const successRate = (stats.completed + stats.failed) > 0 ? Math.round((stats.completed / (stats.completed + stats.failed)) * 100) : 0;
  res.json({ ...ch, ...stats, successRate, quotaUsed: quota.used, quotaLimit: getVideoUploadLimitSetting(), quotaType: 'video_upload' });
});

// Upload client_secret.json (admin only)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 64 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, path.extname(file.originalname).toLowerCase() === '.json' && file.mimetype === 'application/json')
});
router.post('/oauth/secret', upload.single('file'), (req, res) => {
  if (!isAdmin(req)) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  if (!req.file) return res.status(400).json({ error: 'File tidak ditemukan' });
  try {
    const credential = parseOAuthCredential(req.file.buffer);
    const configDir = CONFIG_DIR;
    fs.mkdirSync(configDir, { recursive: true });
    const newPath = path.join(configDir, 'client_secret.json');
    const tempPath = `${newPath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(credential), { mode: 0o600 });
    fs.renameSync(tempPath, newPath);
    res.json({ success: true });
  } catch (error) {
    res.status(415).json({ success: false, error: { code: 'INVALID_CREDENTIAL', message: error.message } });
  }
});

module.exports = router;
