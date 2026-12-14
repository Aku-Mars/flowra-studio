// Upload service — YouTube Data API v3
// Resumable upload, progress tracking, auto-retry, max retries

const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
const db = require('../db/database');
const youtubeAuth = require('./youtube-auth');
const { applyFooterToDescription } = require('./metadata-ai');
const { isAdminRole } = require('../middleware/roles');
const { recordQuotaUsage } = require('./quota-monitor');
const { logActivity: recordSystemLog } = require('./logger');

const MAX_RETRIES = 3;
const VIDEO_UPLOAD_QUOTA_COST = 1;
const RETRYABLE_CODES = new Set([408, 429, 500, 502, 503, 504]);

function classifyUploadError(err) {
  const code = Number(err.code || err.response?.status || err.status);
  if (RETRYABLE_CODES.has(code) || ['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN'].includes(err.code)) return 'retryable';
  if (/timeout|socket hang up|temporar|rate limit|quota/i.test(err.message || '')) return 'retryable';
  return 'permanent';
}

// Update progress + emit via event bus
function emitProgress(io, taskId, progress, message) {
  db.prepare('UPDATE tasks SET progress=?, updated_at=strftime(\'%s\',\'now\') WHERE id=?')
    .run(progress, taskId);
  const task = db.prepare('SELECT user_id FROM tasks WHERE id=?').get(taskId);
  if (io && task?.user_id != null) io.to(`user:${task.user_id}`).emit('task:progress', { taskId, progress, message });
}

// Insert activity log with full context and category
function logActivity(taskId, event, message, level = 'info', extra = {}) {
  const task = db.prepare('SELECT user_id, channel_id, metadata_title FROM tasks WHERE id=?').get(taskId);
  recordSystemLog({
    taskId,
    userId: task?.user_id || null,
    action: event,
    category: 'upload',
    level,
    message,
    details: {
      taskId,
      channelId: task?.channel_id,
      title: task?.metadata_title,
      ...extra
    }
  });
}

// Google Cloud exposes videos.insert as one Video Upload operation.
function trackQuota(channelId, units = 1) {
  recordQuotaUsage(channelId, units, 'videos.insert', 'video_upload');
}

// [PLAN] Cek limit upload paket pada funnel upload (satu-satunya jalur yang
// dilewati semua sumber: import file, folder, URL, TikTok Shorts, terjadwal).
// Serial karena uploadQueue concurrent:1, jadi aman dari race. Return true jika
// upload boleh lanjut. Admin & paket unlimited (-1) selalu boleh.
function canUploadForPlan(userId) {
  if (!userId) return { ok: true };
  const { getLimitForUser } = require('../middleware/planCheck');
  const { getUsage } = require('../routes/billing');
  const u = db.prepare('SELECT role FROM users WHERE id=?').get(userId);
  if (u && isAdminRole(u.role)) return { ok: true };
  const limit = getLimitForUser(userId, 'uploads');
  if (limit === -1 || limit === undefined || limit === null) return { ok: true };
  const usage = getUsage(userId);
  if ((usage.uploads || 0) > limit) return { ok: false, limit };
  return { ok: true };
}

// [PLAN] Kuota upload telah di-reserve saat task dibuat (tasks/import, tasks-import-url, optimizer).
// Fungsi ini dijadikan no-op agar tidak terjadi double-count saat publish ke YouTube.
function countPlanUpload(userId) {
  // no-op: kuota telah di-reserve saat task dibuat
}

// Upload satu video ke YouTube
async function uploadVideo(task, io) {
  if (task.status === 'completed' && task.youtube_video_id) {
    return { success: true, videoId: task.youtube_video_id, skipped: true };
  }

  // [PLAN] Tegakkan limit upload paket sebelum benar-benar upload. Ini funnel
  // tunggal semua sumber (file/folder/URL/Shorts/terjadwal) sehingga billing
  // konsisten. uploadQueue concurrent:1 → cek ini serial & bebas race.
  const gate = canUploadForPlan(task.user_id);
  if (!gate.ok) {
    const msg = `Batas upload paket Anda (${gate.limit} video) telah habis untuk periode ini. Silakan upgrade paket.`;
    db.prepare(`UPDATE tasks SET status='failed', error=?, updated_at=strftime('%s','now') WHERE id=?`).run(msg, task.id);
    emitProgress(io, task.id, 0, msg);
    logActivity(task.id, 'upload.limit', `Plan upload quota (${gate.limit} videos) exhausted for this period. Please upgrade your plan.`, 'error');
    return { success: false, error: msg };
  }

  const maxRetries = parseInt(db.prepare('SELECT value FROM settings WHERE key=?').get('max_retries')?.value || MAX_RETRIES, 10);

  const active = db.prepare("SELECT * FROM upload_attempts WHERE task_id=? AND state IN ('starting','uploading','ambiguous') ORDER BY attempt_no DESC LIMIT 1").get(task.id);
  if (active) return { success: false, error: 'Upload task sedang diproses atau hasil remote belum dapat dipastikan.' };

  const lastAttempt = db.prepare("SELECT COALESCE(MAX(attempt_no), 0) AS max_att FROM upload_attempts WHERE task_id=?").get(task.id)?.max_att || 0;

  for (let step = 1; step <= maxRetries; step++) {
    const attempt = lastAttempt + step;
    const attemptId = require('crypto').randomUUID();
    let requestStarted = false;
    db.prepare(`INSERT INTO upload_attempts (id, task_id, state, attempt_no) VALUES (?, ?, 'starting', ?)
                ON CONFLICT(task_id, attempt_no) DO UPDATE SET id=excluded.id, state='starting', error=NULL, started_at=strftime('%s','now'), finished_at=NULL`)
      .run(attemptId, task.id, attempt);
    try {
      const client = await youtubeAuth.getClientForChannel(task.channel_id);
      const yt = google.youtube({ version: 'v3', auth: client });

      const filePath = task.rendered_path || task.source_path;
      if (!fs.existsSync(filePath)) {
        throw new Error('Video file not found: ' + filePath);
      }
      const fileSize = fs.statSync(filePath).size;

      let tags = task.metadata_tags ? task.metadata_tags.split(',').map(t => t.trim()).filter(Boolean) : [];
      let currentLength = 0;
      let validTags = [];
      for (const t of tags) {
        const addedLength = t.length + (validTags.length > 0 ? 1 : 0);
        if (currentLength + addedLength <= 490) {
          validTags.push(t);
          currentLength += addedLength;
        }
      }
      tags = validTags;
      let presetIdx = null;
      try {
        if (task.render_options) {
          const ro = JSON.parse(task.render_options);
          presetIdx = ro.footer_preset_index;
        }
      } catch (e) {}
      // [FIX] Jika tidak ada preset footer dipilih, tampilkan disclaimer general
      // saja (bukan footer social media global). 'none' memicu DEFAULT_NO_SOCIAL.
      if (presetIdx === null || presetIdx === undefined || presetIdx === '') {
        presetIdx = 'none';
      }
      const description = applyFooterToDescription(task.metadata_description || '', task.metadata_language || 'id', task.user_id, presetIdx);

      db.prepare('UPDATE tasks SET status=?, progress=0, updated_at=strftime(\'%s\',\'now\') WHERE id=?')
        .run('uploading', task.id);
      db.prepare("UPDATE upload_attempts SET state='uploading' WHERE id=?").run(attemptId);
      emitProgress(io, task.id, 0, 'Memulai upload...');

       let _ytSchedOpts = {};
       try {
         _ytSchedOpts = typeof task.render_options === 'string'
           ? JSON.parse(task.render_options || '{}')
           : (task.render_options || {});
       } catch (_) {}
       const nowSec = Math.floor(Date.now() / 1000);
       const useYoutubePublishAt = Boolean(_ytSchedOpts.youtube_scheduled) && task.scheduled_at && Number(task.scheduled_at) > nowSec;
       const videoStatus = useYoutubePublishAt
         ? {
             privacyStatus: 'private',
             publishAt: new Date(Number(task.scheduled_at) * 1000).toISOString(),
             selfDeclaredMadeForKids: false
           }
         : {
             privacyStatus: task.privacy || 'public',
             selfDeclaredMadeForKids: false
           };

       const primaryTitle = task.metadata_title || path.basename(filePath);
       const rawLang = String(task.metadata_language || _ytSchedOpts.language || 'id').toLowerCase();
       const primaryLang = rawLang.startsWith('en') ? 'en' : 'id';
       const targetLang = primaryLang === 'id' ? 'en' : 'id';

       let localizations = (_ytSchedOpts.localizations && typeof _ytSchedOpts.localizations === 'object')
         ? { ..._ytSchedOpts.localizations }
         : null;

       if (!localizations) {
         try {
           const routerUrl = (process.env.NINEROUTER_URL || 'http://127.0.0.1:20128/v1').replace(/\/$/, '');
           const routerKey = process.env.NINEROUTER_KEY || 'YOUR_API_KEY';
           const targetLabel = targetLang === 'en' ? 'English' : 'Indonesian';
           const trRes = await fetch(`${routerUrl}/chat/completions`, {
             method: 'POST',
             headers: { 'Authorization': `Bearer ${routerKey}`, 'Content-Type': 'application/json' },
             body: JSON.stringify({
               model: 'ag/gemini-3-flash',
               messages: [{
                 role: 'user',
                 content: `Translate this YouTube Shorts title and description naturally into ${targetLabel}, keeping hashtags (#MLBB #AkuMars #Shorts) intact. Return ONLY valid JSON {"title":"...","description":"..."}.\nTitle: ${primaryTitle}\nDescription: ${description}`
               }],
               max_tokens: 300,
               stream: false
             }),
             signal: AbortSignal.timeout(6000)
           });
           if (trRes.ok) {
             const trJson = await trRes.json();
             let rawOut = (trJson.choices?.[0]?.message?.content || '').trim();
             rawOut = rawOut.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
             const parsed = JSON.parse(rawOut);
             if (parsed.title) {
               localizations = {
                 [primaryLang]: { title: primaryTitle.slice(0, 100), description: description.slice(0, 5000) },
                 [targetLang]: { title: String(parsed.title).slice(0, 100), description: String(parsed.description || description).slice(0, 5000) }
               };
             }
           }
         } catch (_) {}
       }

       const hasLocalizations = Boolean(localizations && Object.keys(localizations).length > 0);
       const insertBody = {
         snippet: {
           title: primaryTitle,
           description,
           tags,
           categoryId: task.category_id || '22',
           defaultLanguage: primaryLang,
           defaultAudioLanguage: primaryLang
         },
         status: videoStatus
       };
       if (hasLocalizations) {
         insertBody.localizations = localizations;
       }

       requestStarted = true;
       const res = await yt.videos.insert({
        part: hasLocalizations ? 'snippet,status,localizations' : 'snippet,status',
        requestBody: insertBody,
        media: {
          body: fs.createReadStream(filePath)
        }
      }, {
        timeout: 120000,
        onUploadProgress: (evt) => {
          const pct = Math.round((evt.bytesRead / fileSize) * 100);
          emitProgress(io, task.id, pct, `Uploading... ${pct}%`);
        }
      });

      const videoId = res.data.id;
      db.prepare(`UPDATE tasks SET status=?, progress=100, youtube_video_id=?, updated_at=strftime('%s','now') WHERE id=?`)
        .run('completed', videoId, task.id);
      emitProgress(io, task.id, 100, 'Upload completed');
      const uploadedTitle = task.metadata_title || path.basename(filePath);
      logActivity(task.id, 'upload.success', `"${uploadedTitle}" successfully uploaded to YouTube`);
       db.prepare("UPDATE upload_attempts SET state='completed', video_id=?, finished_at=strftime('%s','now') WHERE id=?").run(videoId, attemptId);
       trackQuota(task.channel_id, VIDEO_UPLOAD_QUOTA_COST);
      countPlanUpload(task.user_id);

      // Auto-Comment YouTube jika diaktifkan di user_settings milik akun pengunggah
      let autoCommentResult = null;
      try {
        const taskUserId = task.user_id;

        // Keamanan 1: Verifikasi kepemilikan channel — video YouTube hanya boleh dikomentari jika channel adalah milik taskUserId
        const channelRow = db.prepare('SELECT id, user_id, title FROM channels WHERE id = ?').get(task.channel_id);
        if (!channelRow || channelRow.user_id !== taskUserId) {
          logActivity(task.id, 'upload.auto_comment_skipped', `Channel #${task.channel_id} bukan milik user #${taskUserId}. Auto-comment dibatalkan demi keamanan.`, 'warn');
          autoCommentResult = { skipped: true, reason: 'unauthorized_channel' };
        } else {
          // Keamanan 2: Baca pengaturan spesifik dari user_settings milik taskUserId (bukan global settings!)
          const getUserSetting = (k) => {
            const r = db.prepare('SELECT value FROM user_settings WHERE user_id = ? AND key = ?').get(taskUserId, k);
            return r?.value;
          };

          // Cek preferensi per-task dari render_options
          let renderOpts = {};
          try {
            if (task.render_options) renderOpts = JSON.parse(task.render_options);
          } catch (_) {}

          let finalCommentText = '';
          const isTaskOptOut = renderOpts.comment_preset_index === 'none' || renderOpts.auto_comment_enabled === false;

          if (isTaskOptOut) {
            logActivity(task.id, 'upload.auto_comment_skipped', `Auto-comment dinonaktifkan khusus untuk task #${task.id}.`);
            autoCommentResult = { skipped: true, reason: 'task_disabled' };
          } else {
            // Prioritas 1: Teks komentar kustom per-video (Task Level)
            if (typeof renderOpts.custom_comment_text === 'string' && renderOpts.custom_comment_text.trim().length > 0) {
              finalCommentText = renderOpts.custom_comment_text.trim();
            } else if (renderOpts.comment_preset_index !== undefined && renderOpts.comment_preset_index !== 'custom' && renderOpts.comment_preset_index !== 'none') {
              // Prioritas 2: Indeks preset komentar akun per-video
              try {
                const presets = JSON.parse(getUserSetting('comment_presets') || '[]');
                const pIdx = parseInt(renderOpts.comment_preset_index, 10);
                if (!isNaN(pIdx) && presets[pIdx] && presets[pIdx].text) {
                  finalCommentText = presets[pIdx].text.trim();
                }
              } catch (_) {}
            }

            if (finalCommentText && finalCommentText.length > 0) {
              finalCommentText = finalCommentText.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').trim();
            }

            if (finalCommentText.length > 0 && videoStatus.privacyStatus === 'private') {
              const reason = videoStatus.publishAt ? 'scheduled_private' : 'private_video';
              try {
                const updatedOpts = { ...renderOpts, pending_auto_comment: finalCommentText, pending_publish_at: videoStatus.publishAt || null };
                db.prepare('UPDATE tasks SET render_options = ? WHERE id = ?').run(JSON.stringify(updatedOpts), task.id);
              } catch (_) {}
              logActivity(task.id, 'upload.auto_comment_deferred', `Auto-comment ditunda karena video masih ${videoStatus.publishAt ? 'terjadwal (' + videoStatus.publishAt + ')' : 'private'}.`);
              autoCommentResult = { skipped: true, reason, publishAt: videoStatus.publishAt || null };
            } else if (finalCommentText.length > 0) {
              logActivity(task.id, 'upload.auto_comment_start', `Posting auto-comment to YouTube video ${videoId} for channel "${channelRow.title}"...`);
              // Buffer 6 detik agar kluster transcode container YouTube menyelesaikan inisialisasi awal video
              await new Promise((resolve) => setTimeout(resolve, 6000));
              const commentRes = await yt.commentThreads.insert({
                part: 'snippet',
                requestBody: {
                  snippet: {
                    videoId: String(videoId),
                    topLevelComment: {
                      snippet: {
                        textOriginal: finalCommentText
                      }
                    }
                  }
                }
              });
              const commentId = commentRes.data?.id;
              recordQuotaUsage(task.channel_id, 50, 'commentThreads.insert', 'youtube_queries');
              logActivity(task.id, 'upload.auto_comment_success', `Auto-comment posted: ${commentId}`, 'success');
              autoCommentResult = { success: true, id: commentId, text: finalCommentText };
            } else {
              autoCommentResult = {
                skipped: true,
                reason: 'no_comment_text'
              };
            }
          }
        }
      } catch (commentErr) {
        console.warn(`[upload] Auto-comment failed for video ${videoId}:`, commentErr.response?.data || commentErr.message);
        logActivity(task.id, 'upload.auto_comment_failed', `Auto-comment failed: ${commentErr.message}`, 'warn');
        autoCommentResult = { success: false, error: commentErr.message };
      }

      // [ARCHIVE] yt.thumbnails.set dinonaktifkan untuk video Shorts karena YouTube secara resmi
      // mengabaikan custom thumbnail pada Shorts (Google status: 'Won't Fix / Infeasible').
      // Ini menghemat 50 unit kuota YouTube API per upload. Rincian lengkap & kode asli:
      // docs/ARCHIVE_YOUTUBE_SHORTS_THUMBNAIL_API.md

      return { success: true, videoId, autoComment: autoCommentResult };
    } catch (err) {
      const classification = requestStarted ? 'ambiguous' : classifyUploadError(err);
      db.prepare("UPDATE upload_attempts SET state=?, error=?, finished_at=CASE WHEN ?='permanent' THEN strftime('%s','now') ELSE finished_at END WHERE id=?")
        .run(classification === 'retryable' ? 'ambiguous' : 'failed', err.message, classification, attemptId);
      logActivity(task.id, 'upload.attempt_failed', `Attempt ${step}/${maxRetries} failed: ${err.message}`, 'warn');
      if (classification !== 'retryable' || step >= maxRetries) {
        db.prepare(`UPDATE tasks SET status=?, error=?, retries=?, updated_at=strftime('%s','now') WHERE id=?`)
          .run('failed', err.message, step, task.id);
        emitProgress(io, task.id, 0, 'Upload failed: ' + err.message);
        logActivity(task.id, 'upload.failed', err.message, 'error');
        return { success: false, error: err.message };
      }
      await new Promise(r => setTimeout(r, 5000 * step));
    }
  }
}

module.exports = { uploadVideo, MAX_RETRIES, VIDEO_UPLOAD_QUOTA_COST };
