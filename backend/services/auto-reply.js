// Auto-Reply Engine for YouTube Comments
// Prioritizes questions, uses few-shot persona styling, enforces daily limits (14:00 WIB reset)

const { google } = require('googleapis');
const db = require('../db/database');
const youtubeAuth = require('./youtube-auth');
const { callGeminiWithFallback, getLangName } = require('./metadata-ai');
const { scoreComment, rankComments, buildAutoReplyPrompt } = require('./comment-priority');
const { getCommentUsageToday, incrementCommentUsage } = require('../middleware/planCheck');
const { recordQuotaUsage } = require('./quota-monitor');
const { logInfo, logSuccess, logWarn, logError } = require('./logger');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Sanitize AI reply text to ensure natural, human-like responses:
 * - Strips enclosing quotes and AI template prefixes
 * - Limits stacked emoji spam (max 2)
 */
function sanitizeHumanReply(rawText, replyLength = 'adaptive') {
  if (!rawText) return '';
  let text = rawText.trim()
    // Strip stray HTML tags (e.g. </q>, <b>, <br>) that sometimes leak from LLM output
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/^(?:Balasan|Reply|Kreator|AI|Jawaban):\s*/i, '')
    .replace(/^["'«»“”‘’]+|["'«»“”‘’]+$/g, '')
    .trim();

  // Deduplicate excessive stacked emojis (limit to max 2)
  text = text.replace(/(?:[\uD83C-\uDBFF\uDC00-\uDFFF\u2600-\u27BF]|\p{Emoji_Presentation}|\p{Extended_Pictographic}){3,}/gu, (match) => {
    const runes = Array.from(match);
    return runes.slice(0, 2).join('');
  });

  return text.trim();
}

/**
 * Generate AI reply for a specific comment using creator's persona.
 */
async function generateAiReply({ channelId, commentText, authorName, videoTitle, videoDescription = '', userId = null }) {
  const channel = db.prepare('SELECT * FROM channels WHERE id=?').get(channelId);
  const replyLength = channel?.auto_reply_length || 'adaptive';
  let replyLanguage = channel?.auto_reply_language || 'auto';

  // [CHANNEL LANGUAGE POLICY]
  // - Xymphonys: 100% Full English (music acoustic covers channel)
  // - AKU MARS: Dominan Bahasa Indonesia, adaptif jika penonton internasional
  const chTitle = (channel?.title || '').toLowerCase();
  if (chTitle.includes('xymphonys')) {
    replyLanguage = 'en';
  } else if (chTitle.includes('mars') && replyLanguage !== 'id') {
    replyLanguage = 'auto';
  }

  // [KNOWLEDGE ENGINE] Deteksi niche/game dan masukkan profil pengetahuan akurat
  const knowledgeEngine = require('./knowledge-engine');
  const nicheId = knowledgeEngine.detectNiche({
    videoTitle,
    commentText,
    channelNiche: channel?.auto_reply_niche || ''
  });
  const knowledgeProfile = knowledgeEngine.getKnowledge(nicheId);

  const prompt = buildAutoReplyPrompt({
    commentText,
    authorName,
    videoTitle,
    videoDescription,
    channelTitle: channel?.title || '',
    styleSample: channel?.auto_reply_style_sample || '',
    tone: channel?.auto_reply_tone || 'friendly',
    replyLength,
    replyLanguage,
    knowledgeProfile
  });

  const maxTokens = replyLength === 'short' ? 80 : (replyLength === 'detailed' ? 260 : 160);
  const replyText = await callGeminiWithFallback(prompt, userId, maxTokens);
  return sanitizeHumanReply(replyText, replyLength);
}

/**
 * Process auto-reply cycle for a single channel.
 */
async function processAutoReplyForChannel(channelId, options = {}) {
  const channel = db.prepare('SELECT * FROM channels WHERE id=?').get(channelId);
  if (!channel) return { success: false, error: 'Channel tidak ditemukan' };
  if (!channel.auto_reply_enabled && !options.isManual) {
    return { success: false, skipped: true, reason: 'Auto-reply tidak diaktifkan pada channel ini' };
  }

  // 1. Cek Kuota Pengguna
  const usage = getCommentUsageToday(channel.user_id);
  if (usage.limit === 0) {
    return { success: false, skipped: true, reason: 'Paket Free tidak memiliki kuota balasan komentar' };
  }
  if (!usage.canReply || usage.remaining <= 0) {
    return { success: false, skipped: true, reason: `Kuota balasan harian habis (${usage.used}/${usage.limit})` };
  }

  console.log(`[auto-reply] Memulai siklus untuk channel ${channel.title} (Sisa kuota: ${usage.remaining})`);
  logInfo('comments', 'comments.check_start', `Started comment check for channel "${channel.title}" (Remaining quota: ${usage.remaining})`, {
    userId: channel.user_id,
    channelId: channel.id,
    channelTitle: channel.title,
    isManual: !!options.isManual
  });

  let client;
  try {
    client = await youtubeAuth.getClientForChannel(channel.id);
  } catch (authErr) {
    console.error(`[auto-reply] Gagal auth channel ${channel.id}:`, authErr.message);
    logError('comments', 'comments.auth_fail', `YouTube authentication failed for channel "${channel.title}": ${authErr.message}`, {
      userId: channel.user_id,
      channelId: channel.id,
      error: authErr.message
    });
    return { success: false, error: 'Gagal autentikasi YouTube: ' + authErr.message };
  }

  const yt = google.youtube({ version: 'v3', auth: client });

  // 2. Fetch Komentar Terbaru (100 item = 1 hit kuota)
  let items = [];
  try {
    const res = await yt.commentThreads.list({
      part: 'snippet,replies',
      allThreadsRelatedToChannelId: channel.channel_id,
      maxResults: 100,
      order: 'time',
      textFormat: 'plainText'
    });
    recordQuotaUsage(channel.id, 1, 'commentThreads.list', 'youtube_queries');
    items = res.data?.items || [];
  } catch (err) {
    console.warn(`[auto-reply] allThreadsRelatedToChannelId gagal untuk ${channel.channel_id}:`, err.message);
    // Fallback: coba ambil komentar dari video terbaru
    try {
      const chanRes = await yt.channels.list({ part: 'contentDetails', id: [channel.channel_id] });
      recordQuotaUsage(channel.id, 1, 'channels.list', 'youtube_queries');
      const uploadsPlaylist = chanRes.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
      if (uploadsPlaylist) {
        const vRes = await yt.playlistItems.list({ part: 'contentDetails', playlistId: uploadsPlaylist, maxResults: 5 });
        recordQuotaUsage(channel.id, 1, 'playlistItems.list', 'youtube_queries');
        const videoIds = (vRes.data.items || []).map(it => it.contentDetails?.videoId).filter(Boolean);
        for (const vid of videoIds) {
          try {
            const vComms = await yt.commentThreads.list({
              part: 'snippet,replies',
              videoId: vid,
              maxResults: 20,
              order: 'time',
              textFormat: 'plainText'
            });
            recordQuotaUsage(channel.id, 1, 'commentThreads.list', 'youtube_queries');
            if (vComms.data?.items) items.push(...vComms.data.items);
          } catch (_) {}
        }
      }
    } catch (fbErr) {
      console.error('[auto-reply] Fallback fetch gagal:', fbErr.message);
      return { success: false, error: err.message };
    }
  }

  if (!items.length) {
    db.prepare('UPDATE channels SET last_comment_check=? WHERE id=?').run(Math.floor(Date.now() / 1000), channel.id);
    return { success: true, processed: 0, message: 'Tidak ada komentar baru' };
  }

  // 3. Filter & Rank Komentar berdasarkan Priority Scoring & Time Range
  const ranked = rankComments(items, channel.channel_id);

  // Ambil batas rentang waktu publikasi komentar (default 24 jam)
  const timeRange = options.timeRange || channel.auto_reply_time_range || '24h';
  let cutoffTimestamp = 0;
  const now = Date.now();
  if (timeRange === '24h') {
    cutoffTimestamp = now - (24 * 60 * 60 * 1000);
  } else if (timeRange === '7d') {
    cutoffTimestamp = now - (7 * 24 * 60 * 60 * 1000);
  } else if (timeRange === '30d') {
    cutoffTimestamp = now - (30 * 24 * 60 * 60 * 1000);
  } else {
    cutoffTimestamp = 0; // 'all' -> no time cutoff
  }

  // Ambil daftar comment ID yang sudah pernah dibalas dari log internal
  const repliedRows = db.prepare('SELECT youtube_comment_id FROM comment_replies_log WHERE channel_id=?').all(channel.id);
  const repliedSet = new Set(repliedRows.map(r => r.youtube_comment_id));

  // Smart Quota Pacing (Hemat Kuota Cerdas) — Hardcoded otomatis:
  // Ketika sisa kuota harian <= 20% (atau sisa <= 10), sistem otomatis hanya membalas pertanyaan penonton agar kuota hemat sebelum jam reset 14:00 WIB.
  let isPacingActive = false;
  if (usage.limit > 0) {
    const quotaPercent = usage.remaining / usage.limit;
    if (quotaPercent <= 0.20 || usage.remaining <= 10) {
      isPacingActive = true;
      console.log(`[auto-reply] ⚡ Smart Quota Pacing AKTIF (Sisa kuota: ${usage.remaining}/${usage.limit}). Mode hemat otomatis: Hanya membalas pertanyaan penonton.`);
    }
  }

  // Saring hanya yang eligible untuk dibalas
  let eligible = ranked.filter(it => {
    const cId = it.id;
    if (repliedSet.has(cId)) return false;
    if (it.alreadyReplied || it.isOwner) return false;
    if (!it.priority || it.priority.score <= 0) return false;

    // Smart Pacing Guard: jika kuota menipis, simpan khusus untuk komentar berharga tinggi (pertanyaan)
    if (isPacingActive && it.priority?.category !== 'question') {
      return false;
    }

    // Filter batas usia komentar agar tidak membalas komentar lawas/lama
    if (cutoffTimestamp > 0) {
      const pubStr = it.snippet?.topLevelComment?.snippet?.publishedAt;
      if (pubStr) {
        const pubTime = new Date(pubStr).getTime();
        if (!isNaN(pubTime) && pubTime < cutoffTimestamp) {
          return false;
        }
      }
    }

    return true;
  });

  // Urutkan dari skor tertinggi (pertanyaan penonton -> apresiasi -> lainnya)
  eligible.sort((a, b) => (b.priority?.score || 0) - (a.priority?.score || 0));

  // Hitung batas pemrosesan (drainAll, 20% manual, atau batch cron):
  let maxBatch;
  if (options.limit && options.limit > 0) {
    maxBatch = options.limit;
  } else if (options.drainAll) {
    maxBatch = Math.min(50, usage.remaining);
  } else if (options.isManual) {
    const twentyPercent = Math.ceil(eligible.length * 0.20);
    maxBatch = Math.min(15, Math.max(5, twentyPercent));
  } else {
    maxBatch = 5;
  }

  const maxToProcess = Math.min(eligible.length, usage.remaining, maxBatch);
  console.log(`[auto-reply] Ditemukan ${eligible.length} komentar eligible (Pacing: ${isPacingActive ? 'ON' : 'OFF'}, drainAll: ${!!options.drainAll}). Memproses ${maxToProcess} balasan (batch limit: ${maxBatch})...`);

  let repliedCount = 0;
  const results = [];

  for (let i = 0; i < maxToProcess; i++) {
    const item = eligible[i];
    const top = item.snippet?.topLevelComment?.snippet;
    if (!top) continue;

    const commentId = item.id;
    const authorName = top.authorDisplayName || 'Penonton';
    const commentText = top.textDisplay || top.textOriginal || '';
    const videoId = item.snippet?.videoId || '';

    // Ambil judul & deskripsi video jika ada (0 kuota tambahan karena sudah 1 panggilan videos.list)
    let videoTitle = '';
    let videoDescription = '';
    if (videoId) {
      try {
        const vInfo = await yt.videos.list({ part: 'snippet', id: [videoId] });
        recordQuotaUsage(channel.id, 1, 'videos.list', 'youtube_queries');
        const snippet = vInfo.data.items?.[0]?.snippet;
        videoTitle = snippet?.title || '';
        videoDescription = snippet?.description || '';
      } catch (_) {}
      if (!videoDescription) {
        try {
          const localTask = db.prepare('SELECT metadata_title, metadata_description FROM tasks WHERE youtube_video_id=? LIMIT 1').get(videoId);
          if (localTask) {
            if (!videoTitle) videoTitle = localTask.metadata_title || '';
            videoDescription = localTask.metadata_description || '';
          }
        } catch (_) {}
      }
    }

    try {
      // Generate balasan AI dengan few-shot persona
      const aiReply = await generateAiReply({
        channelId: channel.id,
        commentText,
        authorName,
        videoTitle,
        videoDescription,
        userId: channel.user_id
      });

      if (!aiReply) {
        console.warn(`[auto-reply] AI reply kosong untuk komentar ${commentId}, skip.`);
        continue;
      }

      // Kirim balasan ke YouTube API (50 unit kuota)
      await yt.comments.insert({
        part: 'snippet',
        requestBody: {
          snippet: {
            parentId: commentId,
            textOriginal: aiReply
          }
        }
      });
      recordQuotaUsage(channel.id, 50, 'comments.insert', 'youtube_queries');

      // Catat penggunaan kuota & log
      incrementCommentUsage(channel.user_id, channel.id, 1);
      db.prepare(`
        INSERT INTO comment_replies_log (channel_id, youtube_comment_id, video_id, author_name, comment_text, reply_text, priority_score, priority_category, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'replied')
        ON CONFLICT(youtube_comment_id) DO UPDATE SET reply_text=?, status='replied'
      `).run(channel.id, commentId, videoId, authorName, commentText, aiReply, item.priority?.score || 0, item.priority?.category || 'general', aiReply);

      repliedCount++;
      results.push({ commentId, videoId, videoTitle, authorName, reply: aiReply, priority: item.priority });
      console.log(`[auto-reply] Berhasil balas ke ${authorName} (${item.priority?.category}): "${aiReply}"`);
      logSuccess('comments', 'comments.reply_success', `Successfully replied to comment from ${authorName} (${item.priority?.category || 'general'}): "${aiReply.slice(0, 80)}"`, {
        userId: channel.user_id,
        channelId: channel.id,
        channelTitle: channel.title,
        commentId,
        videoId,
        authorName,
        commentText: commentText.slice(0, 100),
        replyText: aiReply,
        priority: item.priority
      });

      // Jeda alami: drainAll 1.2 detik, manual test 1.5 detik, background 15-30 detik
      if (i < maxToProcess - 1) {
        const delay = options.drainAll ? 1200 : (options.isManual ? 1500 : (15000 + Math.floor(Math.random() * 15000)));
        await sleep(delay);
      }
    } catch (postErr) {
      console.error(`[auto-reply] Gagal membalas komentar ${commentId}:`, postErr.response?.data || postErr.message);
      logError('comments', 'comments.reply_fail', `Failed to post reply to comment from ${authorName}: ${postErr.message}`, {
        userId: channel.user_id,
        channelId: channel.id,
        commentId,
        authorName,
        error: postErr.message
      });
      // Jika quota Google habis, langsung hentikan loop
      if (postErr.response?.data?.error?.errors?.[0]?.reason === 'quotaExceeded') {
        console.error('[auto-reply] Kuota YouTube API harian habis!');
        logWarn('comments', 'comments.quota_exhausted', `Daily YouTube API quota exhausted during auto-reply for channel "${channel.title}"`, {
          userId: channel.user_id,
          channelId: channel.id
        });
        break;
      }
    }
  }

  db.prepare('UPDATE channels SET last_comment_check=? WHERE id=?').run(Math.floor(Date.now() / 1000), channel.id);

  // Notifikasi Telegram jika berhasil membalas komentar
  if (repliedCount > 0) {
    try {
      const telegram = require('./telegram-notifier');
      const samples = results.map(r => {
        const eligibleItem = eligible.find(e => e.id === r.commentId);
        const originalText = eligibleItem?.snippet?.topLevelComment?.snippet?.textDisplay || eligibleItem?.snippet?.topLevelComment?.snippet?.textOriginal || '';
        return {
          authorName: r.authorName,
          comment: originalText || r.comment || '',
          reply: r.reply,
          videoId: r.videoId,
          videoTitle: r.videoTitle,
          commentId: r.commentId
        };
      });
      telegram.notifyAutoReplyBatch({
        channelTitle: channel.title,
        repliedCount,
        samples
      }).catch(e => console.warn('[auto-reply] Gagal kirim notif Telegram auto-reply:', e.message));
    } catch (_) {}
  }

  // Notifikasi Peringatan Kuota jika tersisa <= 5
  if (usage.limit > 0 && (usage.remaining - repliedCount) <= 5) {
    try {
      const telegram = require('./telegram-notifier');
      telegram.notifyQuotaWarning({
        type: 'query',
        remaining: Math.max(0, usage.remaining - repliedCount),
        limit: usage.limit,
        resetInfo: '14:00 WIB'
      }).catch(e => console.warn('[auto-reply] Gagal kirim notif peringatan kuota:', e.message));
    } catch (_) {}
  }

  const remainingCount = Math.max(0, eligible.length - repliedCount);
  return {
    success: true,
    processed: repliedCount,
    totalEligible: eligible.length,
    remainingEligible: remainingCount,
    pacingActive: isPacingActive,
    details: results,
    quota: getCommentUsageToday(channel.user_id)
  };
}

/**
 * Worker yang dijalankan berkala (tiap 1 jam) oleh scheduler.
 */
async function runAutoReplyWorker() {
  try {
    const channels = db.prepare('SELECT id, title, channel_id, user_id FROM channels WHERE auto_reply_enabled=1').all();
    if (!channels.length) return;

    console.log(`[auto-reply-worker] Menjalankan pengecekan untuk ${channels.length} channel aktif...`);
    for (const ch of channels) {
      try {
        await processAutoReplyForChannel(ch.id);
      } catch (chErr) {
        console.error(`[auto-reply-worker] Error pada channel ${ch.title}:`, chErr.message);
      }
    }
  } catch (err) {
    console.error('[auto-reply-worker] Worker error:', err.message);
  }
}

module.exports = {
  generateAiReply,
  sanitizeHumanReply,
  processAutoReplyForChannel,
  runAutoReplyWorker
};
