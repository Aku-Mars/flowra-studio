const path = require('path');
const db = require('../db/database');
const metadataAI = require('./metadata-ai');
const { generateTTS } = require('./edge-tts');
const { assetDirForUser } = require('./asset-paths');

const LANGUAGE_NAMES = { id: 'Indonesia', en: 'English', ar: 'Arabic', es: 'Spanish', pt: 'Portuguese', fr: 'French', de: 'German', ja: 'Japanese', ko: 'Korean', zh: 'Chinese', ru: 'Russian', th: 'Thai', vi: 'Vietnamese', hi: 'Hindi' };
function resolveLanguage(task, text) {
  let opts = {};
  try { opts = task.render_options ? JSON.parse(task.render_options) : {}; } catch (_) {}
  const requested = task.hook_language || opts.hook_language || task.metadata_language || opts.language || opts.metadata_language;
  if (requested && requested !== 'auto' && LANGUAGE_NAMES[requested]) return requested;
  const sample = String(text || '').slice(0, 2000);
  if (/[\u0600-\u06ff]/.test(sample)) return 'ar';
  if (/[\u0400-\u04ff]/.test(sample)) return 'ru';
  if (/[\u3040-\u30ff]/.test(sample)) return 'ja';
  if (/[\u4e00-\u9fff]/.test(sample)) return 'zh';
  if (/[\u0e00-\u0e7f]/.test(sample)) return 'th';
  if (/[\u0900-\u097f]/.test(sample)) return 'hi';
  const lower = ` ${sample.toLowerCase()} `;
  const english = (lower.match(/\b(the|this|that|with|from|your|video|how|why|what|and|for|you)\b/g) || []).length;
  const indonesian = (lower.match(/\b(yang|dan|untuk|dengan|dari|ini|itu|kamu|cara|mengapa|video)\b/g) || []).length;
  if (english > indonesian) return 'en';
  return requested === 'en' ? 'en' : 'id';
}
async function processHook(task) {
  const mode = task.hook_mode || 'none';
  if (mode === 'none') return;
  let opts = {};
  try { opts = task.render_options ? JSON.parse(task.render_options) : {}; } catch (_) {}
  const sourceText = [
    task.metadata_title,
    task.metadata_description,
    task.metadata_tags,
    task.hook_text,
    task.source_path && path.basename(task.source_path)
  ].filter(Boolean).join(' ');
  const language = resolveLanguage(task, sourceText);
  let hook = mode === 'manual' ? String(task.hook_text || '').trim() : '';
  if (mode === 'auto') {
     const langName = LANGUAGE_NAMES[language] || 'Indonesia';
     hook = (await metadataAI.callGeminiWithFallback(`Buat hook text pendek maksimal 7 kata dalam Bahasa ${langName} untuk video ini: ${sourceText.slice(0, 500)}. Berikan hanya hook.`, task.user_id)).trim().replace(/^"|"$/g, '').slice(0, 80);
  }
  if (!hook) throw new Error('Hook tidak menghasilkan teks');
  const audioPath = path.join(assetDirForUser('audio', task.user_id), `hook_${task.id}_${Date.now()}.mp3`);
  await generateTTS(hook, '', { outputPath: audioPath, language });
  opts.hook_text = hook;
  opts.hook_audio_path = audioPath;
  opts.hook_audio_temporary = true;
  opts.hook_language = language;
  db.prepare("UPDATE tasks SET render_options=?, hook_text=?, hook_language=?, hook_status='completed', hook_error=NULL, updated_at=strftime('%s','now') WHERE id=?").run(JSON.stringify(opts), hook, language, task.id);
}
module.exports = { processHook, resolveLanguage };
