const path = require('path');
const db = require('../db/database');
const { downloadTikTok } = require('./tiktok-dl');
const { processShorts, getVideoDuration } = require('./shorts-processor');
const { processHook } = require('./hook-processor');
const metadataAI = require('./metadata-ai');
const { assetDirForUser } = require('./asset-paths');

function parseOptions(value) { try { return JSON.parse(value || '{}'); } catch (_) { return {}; } }
function complete(text) { const value = String(text || '').trim(); const pos = Math.max(value.lastIndexOf('.'), value.lastIndexOf('!'), value.lastIndexOf('?')); return pos > 0 ? value.slice(0, pos + 1).trim() : value; }
async function processTikTok(task, emit) {
  const opts = parseOptions(task.render_options);
  emit(10, 'Mendownload video TikTok...');
  const downloaded = await downloadTikTok(task.source_path);
  const title = downloaded.title || '', description = downloaded.description || '', author = downloaded.author || 'unknown', authorHandle = downloaded.authorHandle || '';
  db.prepare("UPDATE tasks SET metadata_title=?, metadata_description=?, status='rendering', progress=25, updated_at=strftime('%s','now') WHERE id=?").run(task.metadata_title === 'Mengimpor TikTok Shorts...' ? title : task.metadata_title, task.metadata_description || description, task.id);
  let current = db.prepare('SELECT * FROM tasks WHERE id=?').get(task.id);
  if (current.hook_mode && current.hook_mode !== 'none' && current.hook_status !== 'completed') {
    db.prepare("UPDATE tasks SET hook_status='processing', hook_error=NULL WHERE id=?").run(task.id);
    await processHook(current);
  }
  current = db.prepare('SELECT * FROM tasks WHERE id=?').get(task.id);
  const currentOpts = parseOptions(current.render_options);
  const sourceDuration = await getVideoDuration(downloaded.videoPath);
  let hookDuration = 5;
  if (currentOpts.hook_audio_path) hookDuration = await getVideoDuration(currentOpts.hook_audio_path) || 5;
  const maxDuration = opts.video_type === 'long' ? 0 : Math.max(1, 59 - (currentOpts.hook_text ? hookDuration : 0));
  const outPath = path.join(assetDirForUser('shorts', task.user_id), `shorts_${task.id}_${Date.now()}.mp4`);
  const watermarkPath = opts.watermark_path ? path.join(assetDirForUser('watermarks', task.user_id), path.basename(opts.watermark_path)) : null;
  const overlayPos = opts.overlay_pos || currentOpts.overlay_pos;
  const overlayType = opts.overlay_type || currentOpts.overlay_type || 'text';
  const overlayText = opts.overlay_text || currentOpts.overlay_text || '';
  const fs = require('fs');
  let overlayImg = opts.overlay_img || currentOpts.overlay_img || null;
  if (overlayImg && !path.isAbsolute(overlayImg)) {
    const candidateDirs = [
      assetDirForUser('watermarks', task.user_id),
      assetDirForUser('watermarks', null),
      assetDirForUser('backgrounds', task.user_id),
      assetDirForUser('backgrounds', null)
    ];
    let resolvedImg = null;
    const baseName = path.basename(overlayImg);
    const baseLower = baseName.toLowerCase();
    for (const d of candidateDirs) {
      const direct = path.join(d, baseName);
      if (fs.existsSync(direct)) {
        resolvedImg = direct;
        break;
      }
      if (fs.existsSync(d)) {
        try {
          const files = fs.readdirSync(d);
          const match = files.find(f => f.toLowerCase() === baseLower);
          if (match) {
            resolvedImg = path.join(d, match);
            break;
          }
        } catch (_) {}
      }
    }
    if (resolvedImg) overlayImg = resolvedImg;
  }
  const overlayAnim = opts.overlay_anim || currentOpts.overlay_anim || 'fade_in';
  const topBoxText = opts.topBoxText || opts.top_box_text || currentOpts.top_box_text || currentOpts.topBoxText || (
    currentOpts.top_white_box === true
      ? (task.metadata_title || downloaded.title || '')
      : ''
  );
  try {
    await processShorts(downloaded.videoPath, author, outPath, {
      authorHandle,
      topBoxText,
      hookText: currentOpts.hook_text,
      hookAudioPath: currentOpts.hook_audio_path,
      hookDuration,
      watermarkPath,
      wmPosition: opts.wm_position || 'topright',
      wmMargin: parseInt(opts.wm_margin, 10) || 20,
      wmOpacity: opts.wm_opacity == null ? 80 : parseInt(opts.wm_opacity, 10),
      wmSize: parseInt(opts.wm_size, 10) || 25,
      overlayPos,
      overlayType,
      overlayText,
      overlayImg,
      overlayScale: opts.overlay_scale || currentOpts.overlay_scale || null,
      overlayAnim,
      maxDuration,
      _duration: maxDuration ? Math.min(sourceDuration, maxDuration) : sourceDuration,
      onProgress: ({ pct, msg }) => emit(pct, msg)
    });
  } finally {
    if (currentOpts.hook_audio_temporary && currentOpts.hook_audio_path) {
      const fs = require('fs');
      if (fs.existsSync(currentOpts.hook_audio_path)) fs.unlinkSync(currentOpts.hook_audio_path);
    }
  }
  let taskTitle = (task.metadata_title === 'Mengimpor TikTok Shorts...' || !task.metadata_title) ? '' : task.metadata_title;
  let taskDesc = task.metadata_description || '', taskTags = task.metadata_tags || '';

  let chNiche = 'TikTok, Shorts, Viral';
  let chTitle = '';
  if (task.channel_id) {
    const ch = db.prepare('SELECT auto_reply_niche, title FROM channels WHERE id=?').get(task.channel_id);
    if (ch) {
      chTitle = ch.title || '';
      chNiche = ch.auto_reply_niche ? `${ch.auto_reply_niche}, ${chTitle}` : chTitle || 'Shorts';
    }
  }

  if (opts.generate_metadata && metadataAI.hasApiKey(task.user_id)) {
    const generated = await metadataAI.generateMetadata({
      fileName: title || 'TikTok Shorts',
      channelName: chTitle || author,
      category: 'Shorts',
      language: current.hook_language || task.metadata_language || 'id',
      niche: chNiche,
      userId: task.user_id,
      presetIdx: opts.footer_preset_index
    });
    if (generated.title && !taskTitle) taskTitle = generated.title.slice(0, 100);
    if (generated.description && !taskDesc) taskDesc = generated.description;
    if (generated.tags && !taskTags) taskTags = generated.tags;
  }

  if (!taskTitle) taskTitle = title ? title.replace(/[^\w\s]/g, '').slice(0, 100) : 'TikTok Shorts';

  if (chTitle.toLowerCase().includes('mars') || chNiche.toLowerCase().includes('mlbb')) {
    if (!taskTitle.toLowerCase().includes('#shorts')) {
      if (!taskTitle.toLowerCase().includes('#mlbb')) taskTitle += ' #MLBB';
      if (!taskTitle.toLowerCase().includes('#akumars')) taskTitle += ' #AkuMars';
      taskTitle += ' #Shorts';
    }
  }
  if (!taskDesc) taskDesc = complete(description.replace(/[^\w\s.,!?@#$%&()\-_+=/]/g, '').slice(0, 5000));
  taskDesc = metadataAI.applyFooterToDescription(taskDesc, current.hook_language || task.metadata_language || 'id', task.user_id, opts.footer_preset_index);
  if (!taskTags) taskTags = [...new Set([...(description.match(/#\w+/g) || []).map(t => t.slice(1)), 'shorts', 'tiktok', 'viral'])].join(',');
  const nowSec = Math.floor(Date.now() / 1000);
  let nextStatus = 'pending';
  if (task.scheduled_at) {
    nextStatus = (task.scheduled_at > nowSec && !opts.youtube_scheduled) ? 'scheduled' : 'queued';
  }
  let categoryId = task.category_id || null;
  if (!categoryId && task.channel_id) {
    const ch = db.prepare('SELECT auto_reply_niche, title FROM channels WHERE id=?').get(task.channel_id);
    if (ch) {
      const niche = ((ch.auto_reply_niche || '') + ' ' + (ch.title || '')).toLowerCase();
      categoryId = (niche.includes('music') || niche.includes('musik') || niche.includes('akustik') || niche.includes('cover') || niche.includes('xymphonys')) ? '10' : (niche.includes('mlbb') || niche.includes('gaming') || niche.includes('game') || niche.includes('mars')) ? '20' : '24';
    }
  }
  if (!categoryId) categoryId = '24';

  db.prepare("UPDATE tasks SET status=?, rendered_path=?, metadata_title=?, metadata_description=?, metadata_tags=?, category_id=?, progress=100, error=NULL, updated_at=strftime('%s','now') WHERE id=?").run(nextStatus, outPath, taskTitle, taskDesc, taskTags, categoryId, task.id);
  return { title: taskTitle, hookText: currentOpts.hook_text, author };
}
module.exports = { processTikTok };
