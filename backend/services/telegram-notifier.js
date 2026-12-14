// Flowra Studio — Telegram Notifier Service
// Integrasi notifikasi langsung ke Mars Assistant Bot (Topic Flowra)
const https = require('https');
const db = require('../db/database');

// Cache cooldown agar tidak spam
const cooldowns = new Map();

function getTelegramConfig() {
  const getDbSetting = (key) => {
    try {
      return db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value;
    } catch (_) {
      return null;
    }
  };

  const MARS_ASSISTANT_TOKEN = 'YOUR_TELEGRAM_BOT_TOKEN';
  const RAILY_BOT_TOKEN = 'YOUR_TELEGRAM_BOT_TOKEN';
  const MARS_HUB_CHAT_ID = 'YOUR_TELEGRAM_CHAT_ID';
  const FLOWRA_THREAD_ID = '206';

  // Rule 7 Guard: Flowra Studio WAJIB HANYA menggunakan bot Mars Assistant.
  let rawToken = process.env.FLOWRA_TELEGRAM_BOT_TOKEN
    || process.env.TELEGRAM_BOT_TOKEN_MARS_ASSISTANT
    || getDbSetting('telegram_bot_token')
    || process.env.TELEGRAM_BOT_TOKEN
    || MARS_ASSISTANT_TOKEN;

  // Jika token yang terbaca adalah Raily, alihkan otomatis ke Mars Assistant
  if (!rawToken || rawToken === RAILY_BOT_TOKEN) {
    rawToken = MARS_ASSISTANT_TOKEN;
  }
  const botToken = rawToken;

  // Prioritas Chat ID:
  // 1. FLOWRA_TELEGRAM_CHAT_ID (khusus Flowra)
  // 2. Setting dari database (telegram_chat_id)
  // 3. TELEGRAM_CHAT_ID HANYA jika berupa forum supergroup (-100...)
  // 4. Default: Mars Hub supergroup (YOUR_TELEGRAM_CHAT_ID)
  let rawChatId = process.env.FLOWRA_TELEGRAM_CHAT_ID || getDbSetting('telegram_chat_id');
  if (!rawChatId) {
    if (process.env.TELEGRAM_CHAT_ID && String(process.env.TELEGRAM_CHAT_ID).startsWith('-100')) {
      rawChatId = process.env.TELEGRAM_CHAT_ID;
    } else {
      rawChatId = MARS_HUB_CHAT_ID;
    }
  }
  const chatId = String(rawChatId);

  const rawThreadId = process.env.FLOWRA_TELEGRAM_THREAD_ID
    || getDbSetting('telegram_thread_id')
    || process.env.TELEGRAM_THREAD_ID
    || FLOWRA_THREAD_ID;
  const threadId = String(rawThreadId);
  const enabledSetting = getDbSetting('telegram_enabled');
  const notifyUploadSetting = getDbSetting('telegram_notify_upload');
  const notifyCommentSetting = getDbSetting('telegram_notify_comment');
  const notifyQuotaSetting = getDbSetting('telegram_notify_quota');

  return {
    enabled: enabledSetting !== null && enabledSetting !== undefined ? enabledSetting === '1' : Boolean(botToken && chatId),
    botToken,
    chatId,
    threadId,
    notifyUpload: notifyUploadSetting !== '0',
    notifyComment: notifyCommentSetting !== '0',
    notifyQuota: notifyQuotaSetting !== '0'
  };
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

let _tgSendQueue = Promise.resolve();
let _lastTgSendAt = 0;
const TG_MIN_INTERVAL_MS = 1200;

function postTelegramHttp(token, body) {
  return new Promise((resolve) => {
    const req = https.request({
      hostname: 'api.telegram.org',
      path: `/bot${token}/sendMessage`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      },
      timeout: 10000
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve({ statusCode: res.statusCode, parsed });
        } catch (err) {
          resolve({ statusCode: res.statusCode, parsed: { ok: false, description: data.slice(0, 200) } });
        }
      });
    });
    req.on('error', (err) => resolve({ statusCode: 0, parsed: { ok: false, description: err.message } }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ statusCode: 0, parsed: { ok: false, description: 'Telegram request timeout' } });
    });
    req.write(body);
    req.end();
  });
}

async function sendTelegramMessage(text, options = {}) {
  const config = getTelegramConfig();
  if (!config.enabled && !options.force) {
    return { success: false, skipped: true, reason: 'Telegram notifications disabled' };
  }

  const token = options.botToken || config.botToken;
  const chatId = options.chatId || config.chatId;
  const threadId = options.threadId !== undefined ? options.threadId : config.threadId;

  if (!token || !chatId) {
    return { success: false, error: 'Token atau Chat ID Telegram belum diatur' };
  }

  // Safety guard against Telegram 4096 character limit
  let safeText = text || '';
  if (safeText.length > 3900) {
    safeText = safeText.slice(0, 3850) + '\n\n<i>[Pesan dipotong karena batas karakter Telegram]</i>';
  }

  const payload = {
    chat_id: chatId,
    text: safeText,
    parse_mode: 'HTML',
    disable_web_page_preview: options.disablePreview !== false,
    link_preview_options: { is_disabled: options.disablePreview !== false }
  };

  if (options.reply_markup || options.replyMarkup) {
    payload.reply_markup = options.reply_markup || options.replyMarkup;
  }

  if (threadId) {
    const parsedThread = parseInt(threadId, 10);
    // Hanya sematkan message_thread_id jika chat tujuan adalah supergroup / forum (-100...)
    if (!isNaN(parsedThread) && parsedThread > 0 && String(chatId).startsWith('-100')) {
      payload.message_thread_id = parsedThread;
    }
  }

  const body = JSON.stringify(payload);

  const task = _tgSendQueue.then(async () => {
    const waitMs = Math.max(0, TG_MIN_INTERVAL_MS - (Date.now() - _lastTgSendAt));
    if (waitMs > 0) await new Promise(r => setTimeout(r, waitMs));
    _lastTgSendAt = Date.now();

    let { statusCode, parsed } = await postTelegramHttp(token, body);
    if (statusCode === 429 && parsed?.parameters?.retry_after) {
      const retryMs = (Number(parsed.parameters.retry_after) + 1) * 1000;
      await new Promise(r => setTimeout(r, Math.min(retryMs, 35000)));
      _lastTgSendAt = Date.now();
      ({ statusCode, parsed } = await postTelegramHttp(token, body));
    }

    if (statusCode >= 200 && statusCode < 300 && parsed.ok) {
      return { success: true, messageId: parsed.result?.message_id };
    }
    if (payload.message_thread_id && parsed.description && /message thread not found/i.test(parsed.description)) {
      console.warn('[telegram-notifier] Thread ID tidak ditemukan pada chat, fallback ke Mars Hub Topic #206...');
      payload.chat_id = 'YOUR_TELEGRAM_CHAT_ID';
      payload.message_thread_id = 206;
      const retryRes = await postTelegramHttp(token, JSON.stringify(payload));
      if (retryRes.statusCode >= 200 && retryRes.statusCode < 300 && retryRes.parsed.ok) {
        return { success: true, messageId: retryRes.parsed.result?.message_id, fallback: true };
      }
      console.error('[telegram-notifier] Fallback send failed:', retryRes.parsed.description || `HTTP ${retryRes.statusCode}`);
      return { success: false, error: retryRes.parsed.description || `HTTP ${retryRes.statusCode}` };
    }
    console.error('[telegram-notifier] Send failed:', parsed.description || `HTTP ${statusCode}`);
    return { success: false, error: parsed.description || `HTTP ${statusCode}` };
  });

  _tgSendQueue = task.catch(() => {});
  return task;
}

// 1. Notifikasi Upload Selesai
async function notifyUploadSuccess({ videoTitle, youtubeVideoId, channelTitle, privacy = 'public', isShorts = false, autoComment = null }) {
  const config = getTelegramConfig();
  if (!config.enabled || !config.notifyUpload) return;

  const titleEsc = escapeHtml(videoTitle || 'Video YouTube');
  const chanEsc = escapeHtml(channelTitle || 'Channel Mars');
  const privEsc = escapeHtml(privacy.toUpperCase());
  const videoUrl = isShorts
    ? `https://youtube.com/shorts/${youtubeVideoId}`
    : `https://youtu.be/${youtubeVideoId}`;

  let commentLine = '';
  if (autoComment) {
    if (autoComment.success) {
      const shortComment = escapeHtml(autoComment.text ? (autoComment.text.length > 50 ? autoComment.text.slice(0, 47) + '...' : autoComment.text) : 'Terkirim');
      commentLine = `\n• <b>Komentar Otomatis:</b> <code>${shortComment}</code>`;
    } else if (autoComment.skipped) {
      if (autoComment.reason === 'disabled') {
        commentLine = `\n• <b>Komentar Otomatis:</b> <i>Nonaktif</i>`;
      } else if (autoComment.reason === 'scheduled_private') {
        commentLine = `\n• <b>Komentar Otomatis:</b> <i>Menunggu jadwal tayang</i>`;
      } else if (autoComment.reason === 'private_video') {
        commentLine = `\n• <b>Komentar Otomatis:</b> <i>Dilewati (video private)</i>`;
      }
    } else if (autoComment.error) {
      commentLine = `\n• <b>Komentar Otomatis:</b> ⚠️ <i>${escapeHtml(autoComment.error.slice(0, 45))}</i>`;
    }
  }

  const message = [
    `<blockquote>🚀 <b>VIDEO BERHASIL TERBIT DI YOUTUBE</b></blockquote>`,
    `<blockquote>` +
    `• <b>Judul:</b> <a href="${videoUrl}">${titleEsc} ↗</a>\n` +
    `• <b>Channel:</b> <code>${chanEsc}</code>\n` +
    `• <b>Status:</b> <code>${privEsc}</code>` +
    commentLine +
    `</blockquote>`,
    `<blockquote>💡 <i>Video kini sudah tayang dan dapat ditonton oleh publik.</i></blockquote>`
  ].join('\n');

  const reply_markup = {
    inline_keyboard: [
      [
        { text: '🎬 Tonton Video', url: videoUrl },
        { text: '💬 Atur Komentar', callback_data: 'flowra_ac_menu' }
      ]
    ]
  };

  try {
    const res = await sendTelegramMessage(message, { reply_markup });
    return res;
  } catch (err) {
    console.error('[telegram-notifier] Gagal kirim notif upload:', err.message);
  }
}

// 2. Notifikasi Upload Gagal (Sanitized & Bilingual-Aware)
async function notifyUploadFailure({ videoTitle, channelTitle, error }) {
  const config = getTelegramConfig();
  if (!config.enabled || !config.notifyUpload) return;

  const titleEsc = escapeHtml(videoTitle || 'Video YouTube');
  const chanEsc = escapeHtml(channelTitle || 'Channel Mars');

  // Sanitize and translate error for human reading & credential protection
  let displayError = 'Terjadi kesalahan tidak diketahui';
  let tipText = 'Silakan periksa log antrean di Flowra Studio untuk penanganan lanjutan.';

  const errStr = String(error || '');
  if (/unauthorized_client|invalid_grant|token expired|reconnect|oauth/i.test(errStr)) {
    displayError = 'Sesi YouTube channel kedaluwarsa (Perlu relog / hubungkan ulang di menu Saluran)';
    tipText = 'Buka Flowra Studio > Saluran > Hubungkan Ulang akun YouTube Anda, lalu klik Retry.';
  } else if (/FLOWRA_ENC_KEY|FLOWRA_MEDIA_SECRET|token_encryption_key/i.test(errStr)) {
    displayError = 'Konfigurasi enkripsi sistem internal belum aktif';
    tipText = 'Periksa environment variable sistem (FLOWRA_ENC_KEY) di server.';
  } else if (/client_secret/i.test(errStr)) {
    displayError = 'Konfigurasi OAuth YouTube belum lengkap (client_secret.json belum terpasang)';
    tipText = 'Pasang client_secret.json dari Google Cloud Console di menu Settings.';
  } else if (/quotaExceeded|uploadLimitExceeded|dailyLimitExceeded/i.test(errStr)) {
    displayError = 'Batas kuota YouTube API harian telah tercapai';
    tipText = 'Kuota otomatis di-reset oleh YouTube pada pukul 14:00 WIB (Midnight PT).';
  } else if (/Video file not found|ENOENT/i.test(errStr)) {
    displayError = 'Berkas video sumber tidak ditemukan di server';
    tipText = 'Pastikan video hasil render tersimpan di direktori data server.';
  } else if (/ETIMEDOUT|ECONNRESET|network/i.test(errStr)) {
    displayError = 'Koneksi jaringan ke YouTube timeout / terputus';
    tipText = 'Sistem akan mencoba upload kembali secara otomatis.';
  } else {
    displayError = errStr
      .replace(/\/var\/www\/html\/[^\s:]+/g, '[APP_DIR]')
      .replace(/FLOWRA_[A-Z_]+=[^\s]+/g, '[REDACTED]')
      .replace(/([a-f0-9]{32,64})/gi, '[REDACTED_HASH]')
      .slice(0, 150);
  }

  const errEsc = escapeHtml(displayError);

  const message = [
    `<blockquote>⚠️ <b>UPLOAD VIDEO GAGAL</b></blockquote>`,
    `<blockquote>` +
    `• <b>Judul:</b> <b>${titleEsc}</b>\n` +
    `• <b>Channel:</b> <code>${chanEsc}</code>\n` +
    `• <b>Penyebab:</b> <code>${errEsc}</code>` +
    `</blockquote>`,
    `<blockquote>💡 <i>${escapeHtml(tipText)}</i></blockquote>`
  ].join('\n');

  try {
    return await sendTelegramMessage(message);
  } catch (err) {
    console.error('[telegram-notifier] Gagal kirim notif gagal upload:', err.message);
  }
}

// 3. Notifikasi Siklus Auto-Reply Komentar
async function notifyAutoReplyBatch({ channelTitle, repliedCount, samples = [] }) {
  const config = getTelegramConfig();
  if (!config.enabled || !config.notifyComment || repliedCount <= 0) return;

  const chanEsc = escapeHtml(channelTitle || 'Channel');
  const blocks = [
    `<blockquote>💬 <b>AUTO-REPLY KOMENTAR YOUTUBE</b></blockquote>`,
    `<blockquote>` +
    `• <b>Channel:</b> <code>${chanEsc}</code>\n` +
    `• <b>Balasan Terkirim:</b> <code>${repliedCount} komentar</code> penonton` +
    `</blockquote>`
  ];

  if (samples.length > 0) {
    const displaySamples = samples.slice(0, 4);
    displaySamples.forEach((s) => {
      let authorEsc = '';
      let commentText = s.comment || '';

      if (s.authorName) {
        const cleanAuthor = String(s.authorName).replace(/^@+/, '');
        authorEsc = `<b>@${escapeHtml(cleanAuthor)}:</b> `;
      }

      // Strip redundant leading author username if already prepended
      commentText = commentText.replace(/^@[^:]+:\s*/, '');

      // Truncate comment text to prevent exceeding Telegram message limits
      if (commentText.length > 140) {
        commentText = commentText.slice(0, 137) + '…';
      }
      const commentEsc = escapeHtml(commentText);

      // Truncate reply text
      let replyText = s.reply || '';
      if (replyText.length > 140) {
        replyText = replyText.slice(0, 137) + '…';
      }
      const replyEsc = escapeHtml(replyText);
      
      let videoLinkHtml = '';
      if (s.videoId) {
        const vidUrl = s.commentId
          ? `https://youtu.be/${s.videoId}?lc=${s.commentId}`
          : `https://youtu.be/${s.videoId}`;
        const rawTitle = s.videoTitle || 'Buka Video di YouTube';
        const vidTitleShort = rawTitle.length > 42 ? rawTitle.slice(0, 39) + '…' : rawTitle;
        videoLinkHtml = `\n• 🎬 <a href="${vidUrl}">${escapeHtml(vidTitleShort)} ↗</a>`;
      }

      blocks.push(
        `<blockquote>` +
        `• 👤 ${authorEsc}<i>"${commentEsc}"</i>\n` +
        `• ↳ 🤖 <b>"${replyEsc}"</b>` +
        videoLinkHtml +
        `</blockquote>`
      );
    });

    if (samples.length > displaySamples.length) {
      const remainingCount = samples.length - displaySamples.length;
      blocks.push(
        `<blockquote>💡 <i>...dan <b>${remainingCount}</b> balasan lainnya telah berhasil terbit di YouTube.</i></blockquote>`
      );
    }
  }

  try {
    const res = await sendTelegramMessage(blocks.join('\n'));
    if (!res?.success) {
      console.error('[telegram-notifier] notifyAutoReplyBatch failed:', res?.error);
    }
    return res;
  } catch (err) {
    console.error('[telegram-notifier] Gagal kirim notif auto-reply:', err.message);
  }
}

// 4. Notifikasi Peringatan Kuota Menipis
async function notifyQuotaWarning({ type = 'query', remaining, limit, resetInfo = '14:00 WIB' }) {
  const config = getTelegramConfig();
  if (!config.enabled || !config.notifyQuota) return;

  const key = `quota-warn-${type}`;
  const now = Date.now();
  // Cooldown 3 jam antar warning serupa
  if (cooldowns.has(key) && now - cooldowns.get(key) < 3 * 3600 * 1000) {
    return;
  }

  const isUpload = type === 'upload';
  const label = isUpload ? 'Video Uploads per Day' : 'Queries per Day';

  const message = [
    `<blockquote>⚠️ <b>PERINGATAN: KUOTA YOUTUBE API MENIPIS</b></blockquote>`,
    `<blockquote>` +
    `• <b>Bucket:</b> <code>${label}</code>\n` +
    `• <b>Sisa Kuota:</b> <code>${remaining}</code> dari ${limit}\n` +
    `• <b>Reset Kuota:</b> <code>${resetInfo}</code>` +
    `</blockquote>`,
    `<blockquote>💡 <i>Sistem Flowra otomatis mengaktifkan mode hemat cerdas untuk menjaga kestabilan operasional.</i></blockquote>`
  ].join('\n');

  try {
    const res = await sendTelegramMessage(message);
    if (res.success) cooldowns.set(key, now);
    return res;
  } catch (err) {
    console.error('[telegram-notifier] Gagal kirim notif kuota:', err.message);
  }
}

// 5. Test Connection
async function testConnection({ botToken, chatId, threadId } = {}) {
  const config = getTelegramConfig();
  const targetToken = botToken || config.botToken;
  const targetChatId = chatId || config.chatId;
  const targetThreadId = threadId !== undefined ? threadId : config.threadId;

  const nowWib = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
  const testMsg = [
    `<blockquote>🚀 <b>TES KONEKSI FLOWRA STUDIO</b></blockquote>`,
    `<blockquote>` +
    `• <b>Status:</b> <code>Online &amp; Terhubung</code>\n` +
    `• <b>Waktu:</b> <code>${nowWib} WIB</code>\n` +
    `• <b>Layanan:</b> Notifikasi upload, auto-reply, &amp; kuota aktif realtime.` +
    `</blockquote>`,
    `<blockquote>💡 <i>Notifikasi bot Mars Assistant Topic Flowra siap beroperasi.</i></blockquote>`
  ].join('\n');

  return await sendTelegramMessage(testMsg, {
    force: true,
    botToken: targetToken,
    chatId: targetChatId,
    threadId: targetThreadId
  });
}

// 6. Ringkasan Status Keseluruhan Studio (Respons untuk /status di Topic Flowra)
function getOverallStudioStatus() {
  const { getCommentUsageToday } = require('../middleware/planCheck');

  // Hitung awal hari ini dalam WIB (Asia/Jakarta, UTC+7) dari jam 00:00:00 WIB
  const now = new Date();
  const wibTime = new Date(now.getTime() + 7 * 3600 * 1000);
  const todayWibStr = wibTime.toISOString().slice(0, 10);
  const startOfTodayWibSec = Math.floor(new Date(`${todayWibStr}T00:00:00+07:00`).getTime() / 1000);

  const activeTasks = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status IN ('rendering', 'queued', 'pending')").get()?.c || 0;
  const scheduledTasks = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status='scheduled'").get()?.c || 0;
  const completedToday = db.prepare(`
    SELECT COUNT(*) as c
    FROM tasks
    WHERE status='completed' AND COALESCE(updated_at, created_at) >= ?
  `).get(startOfTodayWibSec)?.c || 0;
  const lastTask = db.prepare(`
    SELECT t.metadata_title, t.youtube_video_id, t.status, t.updated_at, t.created_at, c.title as channel_title
    FROM tasks t
    LEFT JOIN channels c ON c.id = t.channel_id
    WHERE t.status='completed' AND t.youtube_video_id IS NOT NULL
    ORDER BY COALESCE(t.updated_at, t.created_at) DESC, t.id DESC
    LIMIT 1
  `).get();
  const channels = db.prepare("SELECT id, title, channel_id, auto_reply_enabled, last_comment_check, user_id FROM channels").all();

  // Global komentar & 3 balasan terakhir
  let recentReplies = [];
  try {
    recentReplies = db.prepare(`
      SELECT author_name, comment_text, reply_text, priority_category, created_at
      FROM comment_replies_log
      ORDER BY id DESC LIMIT 3
    `).all();
  } catch (_) {}

  let totalRepliesUsedToday = 0;
  let totalRepliesLimit = 0;
  let anyAutoReplyActive = false;
  let anyPacingActive = false;
  let latestCheckTime = null;

  channels.forEach(ch => {
    const quota = getCommentUsageToday(ch.user_id);
    totalRepliesUsedToday += (quota.used || 0);
    totalRepliesLimit = Math.max(totalRepliesLimit, quota.limit || 0);
    if (ch.auto_reply_enabled) anyAutoReplyActive = true;
    if (quota.limit > 0 && (quota.remaining <= 10 || (quota.remaining / quota.limit <= 0.20))) {
      anyPacingActive = true;
    }
    if (ch.last_comment_check && (!latestCheckTime || ch.last_comment_check > latestCheckTime)) {
      latestCheckTime = ch.last_comment_check;
    }
  });

  let totalRepliedAllTime = 0;
  try {
    totalRepliedAllTime = db.prepare("SELECT COUNT(*) as c FROM comment_replies_log WHERE status='replied'").get()?.c || 0;
  } catch (_) {}

  const lastCheckStr = latestCheckTime
    ? new Date(latestCheckTime * 1000).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) + ' WIB'
    : '-';

  const activeChannelsCount = channels.filter(c => c.auto_reply_enabled).length;
  let statusDetail = 'Semua channel nonaktif';
  if (activeChannelsCount > 0) {
    const chLabel = channels.length === 1 ? '1 channel aktif' : `${activeChannelsCount}/${channels.length} channel aktif`;
    statusDetail = `${chLabel} • Cek tiap jam :05 • Terakhir: <code>${lastCheckStr}</code>`;
    if (anyPacingActive) statusDetail += ' • Pacing: ⚡ Hemat';
  }

  const commentBlock = [
    `• Status Global: ${activeChannelsCount > 0 ? '✅ <b>Aktif</b>' : '⏸️ <b>Nonaktif</b>'} (${statusDetail})`,
    `• Total Terjawab Otomatis: <b>${totalRepliedAllTime.toLocaleString('id-ID')} komentar</b> (Hari ini: <b>${totalRepliesUsedToday} balasan</b>)`
  ];

  if (recentReplies.length > 0) {
    commentBlock.push(`<b>3 Balasan Komentar Terakhir:</b>`);
    recentReplies.forEach((r, idx) => {
      const author = escapeHtml(r.author_name || 'Penonton');
      const cText = escapeHtml(r.comment_text.length > 45 ? r.comment_text.slice(0, 42) + '...' : r.comment_text);
      const rText = escapeHtml(r.reply_text.length > 55 ? r.reply_text.slice(0, 52) + '...' : r.reply_text);
      commentBlock.push(`${idx + 1}. 👤 <b>${author}:</b> <i>"${cText}"</i>\n   ↳ 🤖 <i>"${rText}"</i>`);
    });
  } else {
    commentBlock.push(`• <i>Belum ada komentar yang dibalas pada siklus hari ini.</i>`);
  }

  const nowWib = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
  const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  const uptimeMin = Math.round(process.uptime() / 60);

  const { getRealtimeQuotaSummary } = require('./quota-monitor');
  const globalQuota = getRealtimeQuotaSummary();
  const queriesRemaining = Math.max(0, globalQuota.queriesLimit - globalQuota.queriesUsed);
  const uploadsRemaining = Math.max(0, globalQuota.uploadsLimit - globalQuota.uploadsUsed);

  const lastTimeWib = lastTask
    ? new Date((lastTask.updated_at || lastTask.created_at) * 1000).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) + ' WIB'
    : '';

  const lines = [
    `<blockquote>📊 <b>STATUS KESELURUHAN FLOWRA STUDIO</b></blockquote>`,
    `<blockquote>` +
    `• <b>Waktu Server:</b> <code>${nowWib} WIB</code>\n` +
    `• <b>Status Server:</b> <code>ONLINE (Port 3100)</code>\n` +
    `• <b>Memory RSS:</b> <code>${memMb} MB</code> (Uptime: ${uptimeMin}m)` +
    `</blockquote>`,
    `<blockquote>` +
    `🎬 <b>Antrean &amp; Task Video:</b>\n` +
    `• <b>Task Berjalan / Queued:</b> <code>${activeTasks}</code> (Terjadwal: <code>${scheduledTasks}</code>)\n` +
    `• <b>Selesai Hari Ini:</b> <code>${completedToday} video</code>\n` +
    (lastTask ? `• <b>Video Terakhir:</b> <a href="https://youtube.com/shorts/${lastTask.youtube_video_id}">${escapeHtml(lastTask.metadata_title || 'Video')} ↗</a>${lastTimeWib ? ` (<code>${lastTimeWib}</code>${lastTask.channel_title ? ' • ' + escapeHtml(lastTask.channel_title) : ''})` : ''}` : `• <b>Video Terakhir:</b> <i>Belum ada video terbit</i>`) +
    `</blockquote>`,
    `<blockquote>` +
    `🌐 <b>Limit Global Kuota YouTube (Reset 14:00 WIB):</b>\n` +
    `• 📤 <b>Video Uploads:</b> <code>${globalQuota.uploadsUsed}/${globalQuota.uploadsLimit}</code> video (Sisa: <code>${uploadsRemaining}</code>)\n` +
    `• 🔍 <b>Queries / API:</b> <code>${globalQuota.queriesUsed.toLocaleString('id-ID')}/${globalQuota.queriesLimit.toLocaleString('id-ID')}</code> unit (Sisa: <code>${queriesRemaining.toLocaleString('id-ID')}</code>)` +
    `</blockquote>`,
    `<blockquote>` +
    `💬 <b>Komentar &amp; Auto-Reply:</b>\n` +
    commentBlock.join('\n').trim() +
    `</blockquote>`,
    `<blockquote>💡 <i>Gunakan menu di keyboard bawah atau ketik /queue untuk rincian antrean.</i></blockquote>`
  ];

  return lines.join('\n');
}

// 7. Companion Bot Interactive Polling Loop (Topic Flowra #206)
let isBotRunning = false;
let lastUpdateId = 0;

async function pollUpdates() {
  if (!isBotRunning) return;

  const config = getTelegramConfig();
  if (!config.botToken || !config.chatId) return;

  const url = `https://api.telegram.org/bot${config.botToken}/getUpdates?offset=${lastUpdateId + 1}&timeout=20&allowed_updates=["message"]`;

  return new Promise((resolve) => {
    const req = https.get(url, { timeout: 28000 }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', async () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.ok && Array.isArray(parsed.result)) {
            for (const upd of parsed.result) {
              lastUpdateId = Math.max(lastUpdateId, upd.update_id);
              const msg = upd.message;
              if (!msg) continue;

              const chatId = String(msg.chat?.id || '');
              const threadId = String(msg.message_thread_id || '');

              // Verifikasi bahwa pesan berasal dari chat resmi & topic Flowra (#206)
              if (chatId === String(config.chatId) && (!config.threadId || threadId === String(config.threadId))) {
                const rawText = (msg.text || '').trim();
                let text = rawText.toLowerCase();

                // Abaikan jika command diawali '/' tapi ditujukan secara eksplisit ke bot lain (misal: @Mars_VPS_Bot / @raily)
                if (text.startsWith('/')) {
                  const parts = text.split(/\s+/);
                  const firstWord = parts[0];
                  if (firstWord.includes('@')) {
                    const [baseCmd, targetBot] = firstWord.split('@');
                    if (targetBot && targetBot !== 'marscommander_bot') {
                      continue; // Pesan untuk bot lain, JANGAN direspon oleh Mars Assistant!
                    }
                    text = [baseCmd, ...parts.slice(1)].join(' ');
                  }
                }

                // 1. Cek apakah pesan berisi link TikTok untuk auto-enqueue
                const tiktokMatch = rawText.match(/https?:\/\/(?:vt\.tiktok\.com|www\.tiktok\.com|tiktok\.com)\/[^\s]+/i);
                if (tiktokMatch) {
                  const tiktokUrl = tiktokMatch[0];
                  try {
                    const defaultChannel = db.prepare("SELECT id, title FROM channels ORDER BY id ASC LIMIT 1").get();
                    const defaultPrivacy = db.prepare("SELECT value FROM settings WHERE key='default_privacy'").get()?.value || 'public';
                    const options = {
                      footer_preset_index: 'none',
                      video_type: 'short',
                      hook_mode: 'none',
                      hook_text: '',
                      language: 'auto',
                      watermark_path: null,
                      overlay_pos: null,
                      generate_metadata: true
                    };
                    const queue = require('./queue');
                    const ins = db.prepare(`
                      INSERT INTO tasks (kind, source, source_path, status, channel_id, mode, privacy, metadata_title, metadata_description, metadata_tags, metadata_language, render_options, progress, user_id, hook_mode, hook_status)
                      VALUES ('upload', 'tiktok', ?, 'queued', ?, 'direct', ?, ?, '', '', 'id', ?, 0, 1, 'none', 'none')
                    `).run(tiktokUrl, defaultChannel?.id || null, defaultPrivacy, 'Mengimpor TikTok Shorts (via Telegram)...', JSON.stringify(options));
                    const taskId = ins.lastInsertRowid;
                    queue.processTask(taskId);

                    await sendTelegramMessage([
                      `<blockquote>📥 <b>LINK TIKTOK DITERIMA</b></blockquote>`,
                      `<blockquote>` +
                      `• <b>Task ID:</b> <code>#${taskId}</code>\n` +
                      `• <b>Target Channel:</b> <code>${escapeHtml(defaultChannel?.title || 'Default')}</code>\n` +
                      `• <b>Metadata AI:</b> Otomatis dibuatkan oleh AI\n` +
                      `• <b>Komentar Pertama:</b> Nonaktif (Default)` +
                      `</blockquote>`,
                      `<blockquote>💡 <i>Video sedang di-download &amp; diproses ke antrean YouTube Shorts...</i></blockquote>`
                    ].join('\n'), { force: true });
                  } catch (ttErr) {
                    await sendTelegramMessage([
                      `<blockquote>❌ <b>GAGAL MENAMBAHKAN TASK TIKTOK</b></blockquote>`,
                      `<blockquote>• <b>Kendala:</b> <code>${escapeHtml(ttErr.message)}</code></blockquote>`
                    ].join('\n'), { force: true });
                  }
                } else if (['status', '/status', 'cek status', 'info', '/info'].includes(text) || text.startsWith('/status')) {
                  const replyText = getOverallStudioStatus();
                  await sendTelegramMessage(replyText, { force: true });
                } else if (['queue', '/queue', 'antrean', '/antrean'].includes(text) || text.startsWith('/queue')) {
                  const tasks = db.prepare(`
                    SELECT id, metadata_title, status, scheduled_at, created_at
                    FROM tasks
                    WHERE status IN ('rendering', 'queued', 'pending', 'scheduled')
                    ORDER BY 
                      CASE status 
                        WHEN 'rendering' THEN 1 
                        WHEN 'queued' THEN 2 
                        WHEN 'pending' THEN 3 
                        WHEN 'scheduled' THEN 4 
                        ELSE 5 
                      END,
                      COALESCE(scheduled_at, created_at) ASC
                    LIMIT 10
                  `).all();

                  if (!tasks.length) {
                    await sendTelegramMessage([
                      `<blockquote>📋 <b>ANTREAN &amp; JADWAL FLOWRA STUDIO</b></blockquote>`,
                      `<blockquote>• <i>Saat ini antrean kosong (tidak ada task aktif atau terjadwal).</i></blockquote>`
                    ].join('\n'), { force: true });
                  } else {
                    const queueLines = tasks.map((t, i) => {
                      const statusIcon = t.status === 'rendering' ? '🟡 Rendering'
                        : t.status === 'queued' ? '⏳ Antre'
                        : t.status === 'scheduled' ? '🗓️ Terjadwal'
                        : '⏸️ Pending';
                      const schedStr = t.scheduled_at
                        ? new Date(t.scheduled_at * 1000).toLocaleString('id-ID', {
                            timeZone: 'Asia/Jakarta',
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          }) + ' WIB'
                        : 'Segera';
                      const titleEsc = escapeHtml(t.metadata_title || 'Video Shorts #' + t.id);
                      return `• <b>#${t.id}</b> ${titleEsc} (<code>${statusIcon}</code> | <code>${schedStr}</code>)`;
                    });
                    await sendTelegramMessage([
                      `<blockquote>📋 <b>ANTREAN &amp; JADWAL STUDIO (${tasks.length} TASK)</b></blockquote>`,
                      `<blockquote>` + queueLines.join('\n') + `</blockquote>`,
                      `<blockquote>💡 <i>Gunakan perintah /pause untuk menjeda atau /status untuk melihat kuota.</i></blockquote>`
                    ].join('\n'), { force: true });
                  }
                } else if (['pause', '/pause', 'jeda', '/jeda'].includes(text) || text.startsWith('/pause')) {
                  const queue = require('./queue');
                  queue.pauseAllQueues();
                  await sendTelegramMessage([
                    `<blockquote>⏸️ <b>ANTREAN STUDIO DIJEDA</b></blockquote>`,
                    `<blockquote>• Proses render dan upload otomatis dihentikan sementara.\n• Ketik <code>/resume</code> untuk melanjutkan kembali.</blockquote>`
                  ].join('\n'), { force: true });
                } else if (['resume', '/resume', 'lanjut', '/lanjut'].includes(text) || text.startsWith('/resume')) {
                  const queue = require('./queue');
                  queue.resumeAllQueues();
                  await sendTelegramMessage([
                    `<blockquote>▶️ <b>ANTREAN STUDIO DILANJUTKAN</b></blockquote>`,
                    `<blockquote>• Proses render dan upload aktif kembali dan memproses antrean menunggu.</blockquote>`
                  ].join('\n'), { force: true });
                } else if (['latest', '/latest', 'terbaru', '/terbaru'].includes(text) || text.startsWith('/latest')) {
                  const latestTask = db.prepare(`
                    SELECT t.id, t.metadata_title, t.youtube_video_id, t.channel_id, t.created_at, t.updated_at, c.title as channel_title
                    FROM tasks t
                    LEFT JOIN channels c ON c.id = t.channel_id
                    WHERE t.status = 'completed' AND t.youtube_video_id IS NOT NULL
                    ORDER BY COALESCE(t.updated_at, t.created_at) DESC, t.id DESC LIMIT 1
                  `).get();

                  if (!latestTask) {
                    await sendTelegramMessage([
                      `<blockquote>🎬 <b>VIDEO TERAKHIR TERBIT DI YOUTUBE</b></blockquote>`,
                      `<blockquote>• <i>Belum ada video yang terbit di YouTube.</i></blockquote>`
                    ].join('\n'), { force: true });
                  } else {
                    const pubTime = new Date((latestTask.updated_at || latestTask.created_at) * 1000).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
                    const videoUrl = `https://youtube.com/shorts/${latestTask.youtube_video_id}`;
                    const titleEsc = escapeHtml(latestTask.metadata_title || 'Shorts');
                    const chanEsc = escapeHtml(latestTask.channel_title || 'Channel Mars');
                    await sendTelegramMessage([
                      `<blockquote>🎬 <b>VIDEO TERAKHIR TERBIT DI YOUTUBE</b></blockquote>`,
                      `<blockquote>` +
                      `• <b>Judul:</b> ${titleEsc}\n` +
                      `• <b>Channel:</b> <code>${chanEsc}</code>\n` +
                      `• <b>Waktu:</b> <code>${pubTime} WIB</code>` +
                      `</blockquote>`
                    ].join('\n'), {
                      force: true,
                      reply_markup: {
                        inline_keyboard: [[{ text: '🎬 Tonton Video', url: videoUrl }]]
                      }
                    });
                  }
                } else if (['syncmeta', '/syncmeta', 'sync meta', '/sync_meta'].includes(text) || text.startsWith('/syncmeta')) {
                  await sendTelegramMessage([
                    `<blockquote>🔄 <b>RISET META GAME &amp; PATCH MLBB</b></blockquote>`,
                    `<blockquote>• <i>Mohon tunggu beberapa detik, AI sedang menganalisis update hero, mekanik, dan komunitas terkini...</i></blockquote>`
                  ].join('\n'), { force: true });
                  try {
                    const { updateKnowledge } = require('./knowledge-engine');
                    const result = await updateKnowledge('mlbb');
                    if (result.success) {
                      const p = result.profile;
                      await sendTelegramMessage([
                        `<blockquote>✅ <b>RISET META GAME MLBB DIPERBARUI</b></blockquote>`,
                        `<blockquote>` +
                        `• <b>Game:</b> <code>${escapeHtml(p.gameName)}</code>\n` +
                        `• <b>Tanggal:</b> <code>${escapeHtml(p.lastUpdated)}</code>\n` +
                        `• <b>Season:</b> <code>${escapeHtml(p.season || 'Terkini')}</code>\n` +
                        `• <b>Aturan Mekanik:</b> <code>${p.mechanicsRules?.length || 0} aturan</code>\n` +
                        `• <b>Kamus Slang:</b> <code>${p.slangAndMemes?.length || 0} istilah/meme</code>` +
                        `</blockquote>`,
                        `<blockquote>💡 <i>Auto-Reply komentar sekarang otomatis menggunakan data patch dan meta terbaru ini.</i></blockquote>`
                      ].join('\n'), { force: true });
                    } else {
                      await sendTelegramMessage([
                        `<blockquote>⚠️ <b>GAGAL RISET META GAME</b></blockquote>`,
                        `<blockquote>• <b>Kendala:</b> <code>${escapeHtml(result.error || 'Terjadi kesalahan AI')}</code>\n• <i>Profil aktif sebelumnya tetap dipertahankan.</i></blockquote>`
                      ].join('\n'), { force: true });
                    }
                  } catch (syncErr) {
                    await sendTelegramMessage([
                      `<blockquote>❌ <b>ERROR EKSEKUSI RISET META</b></blockquote>`,
                      `<blockquote>• <code>${escapeHtml(syncErr.message)}</code></blockquote>`
                    ].join('\n'), { force: true });
                  }
                } else if (['ping', '/ping'].includes(text)) {
                  const nowWib = new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' });
                  await sendTelegramMessage([
                    `<blockquote>🏓 <b>FLOWRA STUDIO ONLINE</b></blockquote>`,
                    `<blockquote>• Responsif dan siap beroperasi (<code>${nowWib} WIB</code>).</blockquote>`
                  ].join('\n'), { force: true });
                } else if (['menu', '/menu', 'help', '/help', 'bantuan', 'perintah'].includes(text) || text.startsWith('/menu') || text.startsWith('/help')) {
                  const menuText = [
                    `<blockquote>📋 <b>MENU &amp; DAFTAR PERINTAH FLOWRA STUDIO</b></blockquote>`,
                    `<blockquote>` +
                    `• <code>/menu</code> — Tampilkan daftar menu dan perintah bot\n` +
                    `• <code>/status</code> — Cek status server, kuota YouTube API &amp; komentar\n` +
                    `• <code>/queue</code> — Cek antrean task terdekat, status render &amp; jadwal rilis\n` +
                    `• <code>/latest</code> — Info dan link video Shorts terakhir yang terbit\n` +
                    `• <code>/syncmeta</code> — Riset &amp; sinkronisasi meta patch game MLBB terbaru via AI\n` +
                    `• <code>/pause</code> — Jeda proses antrean render &amp; upload studio sementara\n` +
                    `• <code>/resume</code> — Lanjutkan kembali pemrosesan antrean studio\n` +
                    `• <code>/ping</code> — Tes koneksi dan respons cepat bot server` +
                    `</blockquote>`,
                    `<blockquote>⚡ <b>Quick Action TikTok:</b>\n• Kirim/paste tautan TikTok langsung ke topic ini untuk di-download, dikonversi ke Shorts 9:16, dan dijadwalkan otomatis!</blockquote>`
                  ].join('\n');
                  await sendTelegramMessage(menuText, { force: true });
                }
              }
            }
          }
        } catch (_) {}
        resolve();
      });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve();
    });

    req.on('error', () => {
      resolve();
    });
  });
}

async function runPollingLoop() {
  while (isBotRunning) {
    try {
      await pollUpdates();
    } catch (_) {}
    // Delay 1.2 detik antar request (rate-limiting anti-429)
    await new Promise(r => setTimeout(r, 1200));
  }
}

function syncBotCommands() {
  const commands = [
    { command: 'menu', description: 'Lihat seluruh menu dan daftar perintah bot' },
    { command: 'status', description: 'Status Flowra Studio dan kuota YouTube' },
    { command: 'queue', description: 'Daftar antrean task dan jadwal upload' },
    { command: 'latest', description: 'Info video Shorts terakhir yang terbit' },
    { command: 'syncmeta', description: 'Riset & update meta patch game MLBB terbaru' },
    { command: 'pause', description: 'Jeda antrean pemrosesan video Flowra' },
    { command: 'resume', description: 'Lanjutkan kembali antrean Flowra' },
    { command: 'help', description: 'Panduan perintah bot Mars Assistant' }
  ];

  const config = getTelegramConfig();
  if (!config.botToken || !config.chatId) return;

  const payloadGlobal = JSON.stringify({ commands });
  const payloadChat = JSON.stringify({
    scope: { type: 'chat', chat_id: Number(config.chatId) },
    commands
  });

  const sendSetCmd = (payload) => {
    try {
      const req = https.request({
        hostname: 'api.telegram.org',
        path: `/bot${config.botToken}/setMyCommands`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
      });
      req.on('error', () => {});
      req.setTimeout(5000, () => req.destroy());
      req.write(payload);
      req.end();
    } catch (_) {}
  };

  sendSetCmd(payloadGlobal);
  sendSetCmd(payloadChat);
}

async function startTelegramCompanionBot() {
  // Polling Telegram dikonsolidasikan secara eksklusif ke mars-assistant.service
  // guna mencegah konflik polling (HTTP 409) dan penimpaan allowed_updates Telegram Bot API.
  console.log('[telegram-bot] Telegram polling dikelola oleh mars-assistant.service daemon');
  return;
}

function stopTelegramCompanionBot() {
  isBotRunning = false;
  console.log('[telegram-bot] Companion bot dihentikan');
}

module.exports = {
  getTelegramConfig,
  sendTelegramMessage,
  notifyUploadSuccess,
  notifyUploadFailure,
  notifyAutoReplyBatch,
  notifyQuotaWarning,
  testConnection,
  getOverallStudioStatus,
  startTelegramCompanionBot,
  stopTelegramCompanionBot
};
