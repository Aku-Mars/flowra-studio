const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const metadataAI = require('../services/metadata-ai');
const db = require('../db/database');
const { checkChannelOwnership } = require('../middleware/ownership');
const { isAdmin } = require('../middleware/roles');
const { checkTikTokLimit, incrementUsage, getLimitForUser } = require('../middleware/planCheck');
const { getUsage } = require('./billing');
const queue = require('../services/queue');

const LANGUAGE_MAP = { id: 'Indonesia', en: 'English', ar: 'Arabic', es: 'Spanish', pt: 'Portuguese', fr: 'French', de: 'German', ja: 'Japanese', ko: 'Korean', zh: 'Chinese', ru: 'Russian', th: 'Thai', vi: 'Vietnamese' };
function canUseAi(userId, admin) {
  if (!userId || admin) return true;
  const limit = getLimitForUser(userId, 'ai');
  return limit === -1 || limit == null || (getUsage(userId).ai_generates || 0) < limit;
}
function isApprovedTikTokUrl(value) {
  try {
    const parsed = new URL(value);
    const hostname = parsed.hostname.toLowerCase();
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.port && (hostname === 'tiktok.com' || hostname.endsWith('.tiktok.com'));
  } catch (_) {
    return false;
  }
}
router.post('/check-duplicate', (req, res) => {
  const { url } = req.body;
  if (!url || typeof url !== 'string' || !isApprovedTikTokUrl(url)) return res.json({ duplicate: false });
  const cleanUrl = url.trim();
  const existing = db.prepare(`
    SELECT id, metadata_title, status, scheduled_at, youtube_video_id, created_at
    FROM tasks
    WHERE (source = 'tiktok' AND (source_path = ? OR source_path LIKE ?))
      AND status NOT IN ('failed', 'render_failed')
    ORDER BY id DESC LIMIT 1
  `).get(cleanUrl, `%${cleanUrl}%`);

  if (existing) {
    return res.json({
      duplicate: true,
      existingTask: {
        id: existing.id,
        title: existing.metadata_title,
        status: existing.status,
        scheduled_at: existing.scheduled_at,
        youtube_video_id: existing.youtube_video_id
      }
    });
  }
  return res.json({ duplicate: false });
});

router.post('/create', checkTikTokLimit, (req, res) => {
  const {
    url, channel_id, privacy, hook_mode, hook_text, language,
    watermark_path, wm_position, wm_margin, wm_opacity, wm_size,
    metadata_title, metadata_description, metadata_tags, footer_preset_index,
    generate_metadata, video_type, overlay_pos, overlay_type, overlay_text,
    overlay_img, overlay_anim, category_id, scheduled_at, allow_duplicate, force,
    top_box_text, top_white_box, youtube_scheduled,
    custom_comment_text, comment_text, comment_preset_index, auto_comment_enabled
  } = req.body;
  if (!url || typeof url !== 'string' || url.length > 2048 || !isApprovedTikTokUrl(url)) return res.status(400).json({ error: 'URL TikTok tidak valid' });

  // Anti-Duplicate Protection: cek apakah URL sudah ada di antrean atau pernah dipublikasikan
  const allowDup = allow_duplicate === true || allow_duplicate === 'true' || force === true || force === 'true';
  if (!allowDup) {
    const cleanUrl = url.trim();
    const existing = db.prepare(`
      SELECT id, metadata_title, status, scheduled_at, youtube_video_id, created_at
      FROM tasks
      WHERE (source = 'tiktok' AND (source_path = ? OR source_path LIKE ?))
        AND status NOT IN ('failed', 'render_failed')
      ORDER BY id DESC LIMIT 1
    `).get(cleanUrl, `%${cleanUrl}%`);

    if (existing) {
      return res.status(409).json({
        error: `Link TikTok ini sudah pernah diantrekan sebelumnya (Task #${existing.id}: "${existing.metadata_title}", Status: ${existing.status}).`,
        duplicate: true,
        existingTask: {
          id: existing.id,
          title: existing.metadata_title,
          status: existing.status,
          scheduled_at: existing.scheduled_at,
          youtube_video_id: existing.youtube_video_id
        }
      });
    }
  }
  if (!['none', 'auto', 'manual'].includes(hook_mode || 'none')) return res.status(400).json({ error: 'Mode hook tidak valid' });
  if ((hook_mode === 'manual') && (!hook_text || !String(hook_text).trim())) return res.status(400).json({ error: 'Teks hook manual wajib diisi' });
  const own = checkChannelOwnership(channel_id, req);
  if (!own.ok) return res.status(own.code).json({ error: own.error });
  const userId = req.user?.id || req.apiKey?.user_id || null;
  const defaultPrivacy = db.prepare('SELECT value FROM settings WHERE key=?').get('default_privacy')?.value || 'public';
  const mode = hook_mode || 'none';

  // Resolusi category_id otomatis berdasarkan channel jika tidak diberikan
  let resolvedCatId = category_id || null;
  if (!resolvedCatId && channel_id) {
    const ch = db.prepare('SELECT auto_reply_niche, title FROM channels WHERE id=?').get(channel_id);
    if (ch) {
      const niche = ((ch.auto_reply_niche || '') + ' ' + (ch.title || '')).toLowerCase();
      if (niche.includes('music') || niche.includes('musik') || niche.includes('akustik') || niche.includes('cover') || niche.includes('xymphonys')) {
        resolvedCatId = '10'; // Music
      } else if (niche.includes('mlbb') || niche.includes('gaming') || niche.includes('game') || niche.includes('mars')) {
        resolvedCatId = '20'; // Gaming
      } else {
        resolvedCatId = '24'; // Entertainment
      }
    }
  }
  if (!resolvedCatId) resolvedCatId = '24';

  // Resolusi jadwal tayang
  let schedTs = null;
  if (scheduled_at) {
    schedTs = typeof scheduled_at === 'number' ? scheduled_at : parseInt(scheduled_at, 10);
    if (isNaN(schedTs) || schedTs <= 0) schedTs = null;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (schedTs && schedTs <= nowSec) {
    // Cegah upload langsung bila jam yang dikirim sudah lewat hari ini — geser ke hari berikutnya
    while (schedTs <= nowSec) {
      schedTs += 86400;
    }
  }
  const isYoutubeScheduled = youtube_scheduled === true || youtube_scheduled === 'true' || youtube_scheduled === 1 || youtube_scheduled === '1';
  const initialStatus = (schedTs && schedTs > nowSec && !isYoutubeScheduled) ? 'scheduled' : 'queued';

  let resolvedFooterPreset = footer_preset_index ?? 'none';
  if (resolvedFooterPreset === 'default' || (resolvedFooterPreset === 'none' && !req.body.hasOwnProperty('footer_preset_index'))) {
    const activePreset = db.getSetting('footer_active_preset', userId);
    if (activePreset !== null && activePreset !== undefined && activePreset !== '') {
      resolvedFooterPreset = activePreset;
    } else {
      try {
        const presets = JSON.parse(db.getSetting('footer_presets', userId) || '[]');
        if (presets && presets.length > 0) {
          let chTitle = '';
          if (channel_id) {
            const ch = db.prepare('SELECT title FROM channels WHERE id=?').get(channel_id);
            if (ch) chTitle = (ch.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          }
          const matchedIdx = presets.findIndex(p => {
            const pName = (p.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            return pName && chTitle && (pName.includes(chTitle) || chTitle.includes(pName));
          });
          resolvedFooterPreset = matchedIdx !== -1 ? String(matchedIdx) : 'generic';
        } else {
          resolvedFooterPreset = 'generic';
        }
      } catch (_) {
        resolvedFooterPreset = 'generic';
      }
    }
  }

  const resolvedCommentText = (typeof custom_comment_text === 'string' && custom_comment_text.trim().length > 0)
    ? custom_comment_text.trim()
    : (typeof comment_text === 'string' && comment_text.trim().length > 0 ? comment_text.trim() : null);

  const resolvedCommentPreset = comment_preset_index !== undefined ? String(comment_preset_index) : (resolvedCommentText ? 'custom' : undefined);

  let resolvedAutoComment = undefined;
  if (auto_comment_enabled !== undefined) {
    resolvedAutoComment = (auto_comment_enabled === true || auto_comment_enabled === 'true' || auto_comment_enabled === 1 || auto_comment_enabled === '1');
  } else if (resolvedCommentText || (resolvedCommentPreset && !['none', 'custom'].includes(resolvedCommentPreset))) {
    resolvedAutoComment = true;
  }

  const options = {
    footer_preset_index: resolvedFooterPreset,
    video_type: video_type === 'long' ? 'long' : 'short',
    hook_mode: mode,
    hook_text: hook_text || '',
    language: language || 'auto',
    watermark_path: watermark_path ? path.basename(watermark_path) : null,
    wm_position,
    wm_margin,
    wm_opacity,
    wm_size,
    overlay_pos: overlay_pos || null,
    overlay_type: overlay_type || 'text',
    overlay_text: overlay_text || '',
    overlay_img: overlay_img || null,
    overlay_anim: overlay_anim || 'fade_in',
    top_box_text: top_box_text || null,
    top_white_box: top_white_box !== undefined ? top_white_box : null,
    generate_metadata: generate_metadata === true || generate_metadata === 'true',
    custom_comment_text: resolvedCommentText || undefined,
    comment_preset_index: resolvedCommentPreset,
    auto_comment_enabled: resolvedAutoComment,
    youtube_scheduled: isYoutubeScheduled || undefined,
    tiktok_author: (typeof req.body.tiktok_author === 'string' && req.body.tiktok_author.trim()) ? req.body.tiktok_author.trim().replace(/^@/, '') : undefined
  };
  let taskId;
  try {
    const result = db.prepare(`INSERT INTO tasks (
      kind, source, source_path, status, channel_id, mode, privacy,
      metadata_title, metadata_description, metadata_tags, metadata_language,
      category_id, scheduled_at, render_options, progress, user_id,
      hook_mode, hook_text, hook_language, hook_status, created_at, updated_at
    ) VALUES (
      'upload', 'tiktok', ?, ?, ?, 'direct', ?,
      ?, ?, ?, ?,
      ?, ?, ?, 0, ?,
      ?, ?, ?, ?, strftime('%s','now'), strftime('%s','now')
    )`).run(
      url, initialStatus, channel_id || null, privacy || defaultPrivacy,
      metadata_title || 'Mengimpor TikTok Shorts...', metadata_description || '', metadata_tags || '', language || 'auto',
      resolvedCatId, schedTs, JSON.stringify(options), userId,
      mode, hook_text || null, language || 'auto', mode === 'none' ? 'none' : 'pending'
    );
    taskId = result.lastInsertRowid;
    if (userId) incrementUsage(userId, 'tiktok_imports');
    const io = req.app?.get('io');
    if (io) {
      if (userId) io.to(`user:${userId}`).emit('tasks:updated');
      else io.emit('tasks:updated');
    }
    queue.processTask(taskId);
  } catch (e) { return res.status(500).json({ error: 'Gagal inisialisasi tugas di database: ' + e.message }); }
  res.json({
    success: true,
    message: 'Proses konversi Shorts telah dimulai di latar belakang.',
    taskId,
    title: metadata_title || 'Mengimpor TikTok Shorts...',
    categoryId: resolvedCatId,
    status: initialStatus,
    scheduledAt: schedTs
  });
});
router.post('/preview', async (req, res) => {
  const { url, language } = req.body;
  if (!url || !isApprovedTikTokUrl(url)) return res.status(400).json({ error: 'URL TikTok tidak valid' });
  try {
    const meta = await require('../services/tiktok-dl').getMetadata(url);
    const author = meta.uploader || meta.channel || meta.author || 'unknown';
    const title = meta.title || '', description = meta.description || '';
    const hashtags = (description.match(/#\w+/g) || []).map(t => t.slice(1));
    let suggestedTitle = title ? title.replace(/[^\w\s]/g, '').slice(0, 100) : '';
    let suggestedDesc = '', suggestedTags = [...new Set([...hashtags, 'shorts', 'tiktok', 'viral'])].join(','), suggestedHook = '';
    const userId = req.user?.id || req.apiKey?.user_id || null;
    if (metadataAI.hasApiKey(userId) && canUseAi(userId, isAdmin(req))) {
      try { const m = await metadataAI.generateMetadata({ fileName: title || 'TikTok Shorts', channelName: author, category: 'Shorts', language: language || 'id', niche: 'TikTok, Shorts, Viral', userId }); if (m.title) suggestedTitle = m.title.slice(0, 100); if (m.description) suggestedDesc = m.description; if (m.tags) suggestedTags = [...new Set([...hashtags, ...m.tags.split(',').map(t => t.trim()), 'shorts', 'tiktok', 'viral'])].join(','); } catch (_) {}
      try { suggestedHook = (await metadataAI.callGeminiWithFallback(`Buat hook text pendek max 7 kata dalam Bahasa ${LANGUAGE_MAP[language] || 'Indonesia'} untuk judul "${title}". Berikan hanya hook.`, userId)).trim().replace(/^"|"$/g, '').slice(0, 80); } catch (_) {}
    }
    res.json({ success: true, author, title, description, suggestedTitle, suggestedDesc, suggestedTags, suggestedHook });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
router.get('/check', (req, res) => {
  const { YTDLP: ytDlpPath } = require('../services/tiktok-dl');
  let available = false;
  try { available = require('child_process').spawnSync(ytDlpPath, ['--version'], { timeout: 5000, windowsHide: true }).status === 0; } catch (_) {}
  res.json({ available, path: ytDlpPath, ttsAvailable: true });
});
module.exports = router;
