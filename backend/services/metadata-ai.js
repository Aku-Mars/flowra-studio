// Metadata AI — Gemini 2.5 Flash integration
// Generate judul, deskripsi, tags dari nama file & konteks channel

const https = require('https');
const db = require('../db/database');
const { logInfo, logSuccess, logWarn, logError } = require('./logger');

const GEMINI_ENDPOINT = 'generativelanguage.googleapis.com';
const DEFAULT_MODELS = 'gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-2.5-flash-lite';

function getApiKey(userId = null) {
  return db.getSetting('gemini_api_key', userId) || '';
}

function hasApiKey(userId = null) {
  // 9Router is active as unified primary AI gateway
  return true;
}

// Ambil daftar model dari settings, pisah koma
function getModels(userId = null) {
  const val = db.getSetting('gemini_models', userId);
  return val ? val.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_MODELS.split(',');
}

// Cek apakah error layak retry di model lain (rate limit, quota, server error, model not found)
function isRetryableError(err) {
  const msg = (err.message || '').toLowerCase();
  return msg.includes('429') || msg.includes('rate limit') || msg.includes('quota') ||
         msg.includes('500') || msg.includes('503') || msg.includes('unavailable') ||
         msg.includes('overloaded') || msg.includes('resource exhausted') ||
         msg.includes('404') || msg.includes('not found') ||
         msg.includes('demand') || msg.includes('temporary') || msg.includes('try again') ||
         msg.includes('spike');
}

// Panggil Gemini API dengan model tertentu
function callGemini(prompt, model, userId = null) {
  return new Promise((resolve, reject) => {
    const apiKey = getApiKey(userId);
    if (!apiKey) return reject(new Error('Gemini API key belum di-set.'));

    const body = JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.8, maxOutputTokens: 2048 }
    });

    const options = {
      hostname: GEMINI_ENDPOINT,
      path: `/v1beta/models/${model}:generateContent?key=${apiKey}`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    };

    let settled = false;
    const settle = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (c) => data += c);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.error) return settle(new Error(parsed.error.message || 'Gemini error'));
          const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text || '';
          settle(null, text);
        } catch (e) {
          settle(new Error('Respons Gemini tidak valid: ' + e.message));
        }
      });
    });
    req.setTimeout(60000, () => {
      req.destroy();
      settle(new Error('Gemini API timeout (60 detik). Periksa koneksi internet.'));
    });
    req.on('error', (e) => settle(e));
    req.write(body);
    req.end();
  });
}

const http = require('http');

const ROUTER_MODELS = [
  'ag/gemini-3-flash',
  'ag/gemini-2.5-flash',
  'ar/deepseek-v4.1-flash',
  'ag/gemini-3.1-flash-lite',
  'gemini/gemini-2.5-flash'
];

function call9Router(prompt, model = 'ag/gemini-3-flash', maxTokens = 400) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      model: model,
      messages: [
        { role: 'system', content: 'You are a fast, high-quality YouTube SEO metadata generator. Output strictly in the requested format without any extra markdown or conversational text.' },
        { role: 'user', content: prompt }
      ],
      temperature: 0.2,
      max_tokens: maxTokens,
      stream: false
    });

    const isLinux = process.platform === 'linux';
    const primaryHost = process.env.NINEROUTER_HOST || (isLinux ? '127.0.0.1' : 'app.example.com');
    const primaryPort = parseInt(process.env.NINEROUTER_PORT || (isLinux ? '20128' : '443'), 10);
    const primaryHttps = !isLinux && !process.env.NINEROUTER_HOST;

    const tryRequest = (host, p, useHttps = false) => {
      return new Promise((resResolve, resReject) => {
        const client = useHttps ? https : http;
        const options = {
          hostname: host,
          port: p,
          path: '/v1/chat/completions',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer YOUR_API_KEY',
            'User-Agent': 'Mozilla/5.0 (Flowra Studio AI)',
            'Content-Length': Buffer.byteLength(body)
          }
        };

        const req = client.request(options, (res) => {
          let data = '';
          res.on('data', (c) => data += c);
          res.on('end', () => {
            try {
              if (res.statusCode !== 200) {
                return resReject(new Error(`9Router error ${res.statusCode}: ${data.slice(0, 150)}`));
              }
              const parsed = JSON.parse(data);
              const text = parsed.choices?.[0]?.message?.content || '';
              if (!text) return resReject(new Error('9Router mengembalikan respons kosong.'));
              resResolve(text);
            } catch (e) {
              resReject(new Error('Respons 9Router tidak valid: ' + e.message));
            }
          });
        });

        req.setTimeout(12000, () => {
          req.destroy();
          resReject(new Error('9Router API timeout (12 detik).'));
        });
        req.on('error', (e) => resReject(e));
        req.write(body);
        req.end();
      });
    };

    // Panggil host utama (Linux VPS = 127.0.0.1:20128, Windows lokal = app.example.com:443)
    tryRequest(primaryHost, primaryPort, primaryHttps)
      .then(resolve)
      .catch((err) => {
        const altHost = primaryHost === '127.0.0.1' ? 'app.example.com' : '127.0.0.1';
        const altPort = primaryHost === '127.0.0.1' ? 443 : 20128;
        const altHttps = altHost !== '127.0.0.1';
        return tryRequest(altHost, altPort, altHttps).then(resolve).catch(reject);
      });
  });
}

// Panggil Gemini / 9Router dengan auto-fallback ke model berikutnya jika error
async function callGeminiWithFallback(prompt, userId = null, maxTokens = 400) {
  const quota = userId
    ? require('../middleware/planCheck').reserveAiUsage(userId)
    : { ok: true, reserved: false };
  if (!quota.ok) {
    const error = new Error(`Batas penggunaan AI (${quota.limit}) telah habis.`);
    error.code = 'AI_QUOTA_EXCEEDED';
    logWarn('ai', 'ai.quota_exceeded', `Monthly AI generation quota reached (${quota.limit})`, { userId, limit: quota.limit });
    throw error;
  }

  // 1. Prioritas Utama: 9Router AI Gateway (Gemini 3.7 Flash Low)
  for (const model of ROUTER_MODELS) {
    try {
      const result = await call9Router(prompt, model, maxTokens);
      logSuccess('ai', 'ai.generate_success', `AI response generated successfully using model ${model} via 9Router`, {
        userId,
        provider: '9router',
        model,
        outputLength: result.length
      });
      return result;
    } catch (err) {
      console.log(`[ai-gateway] 9Router model ${model} gagal: ${err.message}, mencoba model berikutnya...`);
      logWarn('ai', 'ai.model_fallback', `Model ${model} via 9Router failed (${err.message}), falling back to next model`, {
        userId,
        provider: '9router',
        failedModel: model,
        error: err.message
      });
    }
  }

  // 2. Fallback Cadangan: Direct Google AI Studio
  const models = getModels(userId);
  let lastError;
  try {
    for (const model of models) {
      try {
        const result = await callGemini(prompt, model, userId);
        logSuccess('ai', 'ai.generate_success', `AI response generated successfully using Direct Gemini (${model})`, {
          userId,
          provider: 'gemini-direct',
          model,
          outputLength: result.length
        });
        return result;
      } catch (err) {
        lastError = err;
        console.log(`[gemini-direct] Model ${model} gagal: ${err.message}, coba model berikutnya...`);
        logWarn('ai', 'ai.model_fallback', `Direct Gemini model ${model} failed (${err.message}), falling back to next model`, {
          userId,
          provider: 'gemini-direct',
          failedModel: model,
          error: err.message
        });
        if (!isRetryableError(err)) throw err;
      }
    }
  } catch (err) {
    if (quota.reserved) require('../middleware/planCheck').releaseAiUsage(userId);
    logError('ai', 'ai.generate_fail', `All AI models failed: ${err.message}`, { userId, error: err.message });
    throw err;
  }
  if (quota.reserved) require('../middleware/planCheck').releaseAiUsage(userId);
  const finalErr = new Error('All AI providers (9Router & Direct Gemini) failed: ' + (lastError?.message || 'Unknown error'));
  logError('ai', 'ai.generate_fail', finalErr.message, { userId, lastError: lastError?.message });
  throw finalErr;
}

// Parse output Gemini jadi struktur metadata
// Handle deskripsi & tags multi-baris (sampai label berikutnya / EOF)
function parseMetadata(text) {
  const result = { title: '', description: '', tags: '' };
  const lines = text.split('\n');

  let titleStart = -1, descStart = -1, tagsStart = -1;
  for (let i = 0; i < lines.length; i++) {
    const lower = lines[i].replace(/\*\*/g, '').toLowerCase().trim();
    if (titleStart < 0 && (lower.startsWith('judul:') || lower.startsWith('title:'))) titleStart = i;
    else if (descStart < 0 && (lower.startsWith('deskripsi:') || lower.startsWith('description:'))) descStart = i;
    else if (tagsStart < 0 && lower.startsWith('tags:')) tagsStart = i;
  }

  // Ekstrak nilai: ambil teks setelah label pada baris yg sama + baris berikutnya sampai label lain
  function extractBlock(startIdx) {
    if (startIdx < 0) return '';
    const firstLine = lines[startIdx].split(':').slice(1).join(':').trim();
    const collected = [firstLine];
    for (let i = startIdx + 1; i < lines.length; i++) {
      const lower = lines[i].replace(/\*\*/g, '').toLowerCase().trim();
      if (lower.startsWith('judul:') || lower.startsWith('title:') || lower.startsWith('deskripsi:') || lower.startsWith('description:') || lower.startsWith('tags:')) break;
      if (lines[i].trim()) collected.push(lines[i].trim());
    }
    return collected.join('\n').trim();
  }

  result.title = extractBlock(titleStart);
  result.description = extractBlock(descStart);
  result.tags = extractBlock(tagsStart);

  if (!result.title) {
    const nonEmpty = lines.find(l => l.trim());
    if (nonEmpty) result.title = nonEmpty.trim();
  }

  return result;
}

// ===== Localizable footer strings =====
const FOOTER_STRINGS = {
  id: {
    social: '📱 Follow media sosial:',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    disclaimer: '⚠️ Disclaimer:',
    disclaimerBody: 'Jika Anda merasa memiliki hak atas konten ini dan ingin dihapus,',
    contact: 'silakan hubungi kami melalui:'
  },
  en: {
    social: '📱 Follow us on social media:',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    disclaimer: '⚠️ Disclaimer:',
    disclaimerBody: 'If you feel you have rights to this content and want it removed,',
    contact: 'please contact us at:'
  },
  ja: {
    social: '📱 ソーシャルメディアでフォローしてください：',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    disclaimer: '⚠️ 免責事項：',
    disclaimerBody: 'このコンテンツに権利があると感じて削除を希望する場合は、',
    contact: 'こちらまでご連絡ください：'
  },
  ko: {
    social: '📱 소셜 미디어에서 팔로우하세요:',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    disclaimer: '⚠️ 면책 조항:',
    disclaimerBody: '이 콘텐츠에 대한 권리가 있어 삭제를 원하신다면,',
    contact: '다음 주소로 연락해 주세요:'
  },
  es: {
    social: '📱 Síguenos en redes sociales:',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    disclaimer: '⚠️ Aviso legal:',
    disclaimerBody: 'Si crees que tienes derechos sobre este contenido y deseas eliminarlo,',
    contact: 'contáctanos en:'
  },
  pt: {
    social: '📱 Siga-nos nas redes sociais:',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    disclaimer: '⚠️ Aviso:',
    disclaimerBody: 'Se você acredita ter direitos sobre este conteúdo e deseja removê-lo,',
    contact: 'entre em contato:'
  },
  fr: {
    social: '📱 Suivez-nous sur les réseaux sociaux :',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    disclaimer: '⚠️ Avertissement :',
    disclaimerBody: 'Si vous pensez avoir des droits sur ce contenu et souhaitez le supprimer,',
    contact: 'veuillez nous contacter à :'
  },
  de: {
    social: '📱 Folge uns in den sozialen Medien:',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    disclaimer: '⚠️ Haftungsausschluss:',
    disclaimerBody: 'Wenn Sie das Gefühl haben, Rechte an diesem Inhalt zu haben und ihn entfernen möchten,',
    contact: 'kontaktieren Sie uns bitte unter:'
  },
  ar: {
    social: '📱 تابعنا على وسائل التواصل الاجتماعي:',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    disclaimer: '⚠️ إخلاء المسؤولية:',
    disclaimerBody: 'إذا كنت تعتقد أن لديك حقوقاً في هذا المحتوى وتريد إزالته،',
    contact: 'يرجى التواصل معنا على:'
  },
  hi: {
    social: '📱 हमें सोशल मीडिया पर फॉलो करें:',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    disclaimer: '⚠️ अस्वीकरण:',
    disclaimerBody: 'यदि आपको लगता है कि आपके पास इस सामग्री पर अधिकार है और इसे हटाना चाहते हैं,',
    contact: 'कृपया हमसे संपर्क करें:'
  }
};

// Bangun footer tetap (social media + disclaimer) secara programatik
// Footer ini TIDAK dikirimkan ke AI — langsung di-append setelah AI generate
// lang: kode bahasa ('id', 'en', dst.) — default 'id' jika tidak ditemukan
function buildDescriptionFooter(ig, tiktok, fb, contactInfo, lang = 'id', activePreset = null) {
  const footerEnabled = db.prepare('SELECT value FROM settings WHERE key=?').get('footer_enabled')?.value;
  if (footerEnabled === '0' || footerEnabled === 'false') return '';

  const finalIg      = (activePreset && activePreset.ig !== undefined) ? activePreset.ig : ig;
  const finalTiktok  = (activePreset && activePreset.tiktok !== undefined) ? activePreset.tiktok : tiktok;
  const finalFb      = (activePreset && activePreset.fb !== undefined) ? activePreset.fb : fb;
  const finalContact = (activePreset && activePreset.contact !== undefined) ? activePreset.contact : contactInfo;

  const s = FOOTER_STRINGS[lang] || FOOTER_STRINGS['id'];
  const hasSocialFinal = !!(finalIg || finalTiktok || finalFb);
  const hasContactFinal = !!finalContact;

  if (!hasSocialFinal && !hasContactFinal) return '';

  const lines = ['\n\n──────────────'];
  if (hasSocialFinal) {
    lines.push(s.social);
    if (finalIg)     lines.push(`• ${s.instagram} : ${finalIg}`);
    if (finalTiktok) lines.push(`• ${s.tiktok} : ${finalTiktok}`);
    if (finalFb)     lines.push(`• ${s.facebook} : ${finalFb}`);
  }
  if (hasContactFinal) {
    if (hasSocialFinal) lines.push('');
    lines.push(s.disclaimer);
    lines.push(s.disclaimerBody);
    if (finalContact === 'DEFAULT_NO_SOCIAL') {
      const cleanContact = s.contact.replace(/[:：]\s*$/, '').replace(/\s*(melalui|at|at:|melalui:)\s*$/, '').trim();
      lines.push(cleanContact);
    } else {
      lines.push(`${s.contact} ${finalContact}`);
    }
  }
  lines.push('──────────────');
  return lines.join('\n');
}

// Baca social media & kontak dari settings (per-user jika ada, fallback ke global)
function getSocialSettings(userId = null) {
  return {
    ig:      db.getSetting('social_instagram', userId),
    tiktok:  db.getSetting('social_tiktok', userId),
    fb:      db.getSetting('social_facebook', userId),
    contact: db.getSetting('contact_info', userId)
  };
}

// Generate semua metadata untuk satu video
async function generateMetadata(context) {
  const { fileName, channelName, category, language, niche, currentTitle, currentDesc, currentTags } = context;
  const lang = language || 'id';
  const langName = getLangName(lang);

  let prompt = `You are an experienced YouTube content creator. Create YouTube video metadata that is very specific, relevant, and engaging.\n\n`;
  prompt += `Video context:\n- File name: ${fileName}\n- Channel: ${channelName || '(unknown)'}\n- YouTube category: ${category || 'General'}\n- Output language: ${langName}\n`;
  if (niche) prompt += `- Niche: ${niche}\n`;
  prompt += '\n';

  if (currentTitle) {
    prompt += `IMPORTANT — Reference title from user: "${currentTitle}"\nCreate metadata that is 100% relevant and centered on this title. Do not deviate from this topic!\n\n`;
  }
  if (currentDesc) {
    prompt += `Current description reference (for context): "${currentDesc.slice(0, 300)}..."\n`;
  }
  if (currentTags) {
    prompt += `Current tags reference: "${currentTags}". Use as a base and improve relevance.\n`;
  }

  prompt += `\nProvide output ONLY in this format (no markdown, no extra explanation, no quotes):\n`;
  prompt += `Title: <engaging title, positive click-bait, SEO-friendly, max 100 chars, in ${langName}>\n`;
  prompt += `Description: <ONE short paragraph (2-4 sentences) that briefly explains the video content and ends with a call-to-action. DO NOT cut sentences mid-way. Write in ${langName}>\n`;
  prompt += `Tags: <10-15 relevant tags separated by commas, in ${langName}>`;

  const text = await callGeminiWithFallback(prompt, context.userId);
  const result = parseMetadata(text);

  let activePreset = null;
  const presetIdx = context.presetIdx;
  if (presetIdx !== undefined && presetIdx !== null && presetIdx !== '') {
    try {
      if (presetIdx === 'generic') {
        activePreset = { ig: '', tiktok: '', fb: '', contact: 'DEFAULT_NO_SOCIAL' };
      } else if (presetIdx !== 'none') {
        const presetsRaw = db.getSetting('footer_presets', context.userId) || '[]';
        const presets = JSON.parse(presetsRaw);
        const idx = parseInt(presetIdx, 10);
        if (presets[idx]) {
          activePreset = presets[idx];
        }
      }
    } catch (e) {}
  }

  if (presetIdx === 'generic' || (presetIdx !== 'none' && activePreset)) {
    const { ig, tiktok, fb, contact } = getSocialSettings(context.userId);
    result.description += buildDescriptionFooter(ig, tiktok, fb, contact, lang, activePreset);
  }

  return result;
}

// Generate ulang satu field saja
async function regenerateField(field, context) {
  const lang = context.language || 'id';
  const langName = getLangName(lang);

  const fieldMap = {
    title: `an engaging and SEO-friendly title, max 100 characters, in ${langName}`,
    description: `ONE short paragraph (2-4 sentences) that briefly explains the video content with a call-to-action at the end. The paragraph must be complete — never cut mid-sentence. Write in ${langName}`,
    tags: `10-15 relevant tags separated by commas, in ${langName}`
  };

  let prompt = `You are an experienced YouTube content creator. Generate the ${field} for this video in ${langName}.\n\n`;
  prompt += `Info:\n- File name: ${context.fileName}\n- Channel: ${context.channelName || '-'}\n- Category: ${context.category || 'General'}\n\n`;

  if (context.currentTitle && field !== 'title') {
    prompt += `Current title context: "${context.currentTitle}". Make sure the ${field} result is 100% relevant to this title!\n\n`;
  }
  if (context.currentTitle && field === 'title') {
    prompt += `The current title is: "${context.currentTitle}". Generate a fresh, different alternative title (do NOT repeat the current one) that stays relevant to the same video content.\n\n`;
  }
  if (context.currentTags && field !== 'tags') {
    prompt += `Tags reference: "${context.currentTags}".\n`;
  }

  prompt += `Provide ONLY the ${field} (no label, no prefix, no quotes): ${fieldMap[field]}`;

  const maxFieldTokens = field === 'description' ? 250 : 120;
  const text = await callGeminiWithFallback(prompt, context.userId, maxFieldTokens);
  let value = text.trim().replace(/^\"|\"$/g, '');

  if (field === 'description') {
    let activePreset = null;
    const presetIdx = context.footer_preset_index;
    if (presetIdx !== undefined && presetIdx !== null && presetIdx !== '') {
      try {
        if (presetIdx === 'generic') {
          activePreset = { ig: '', tiktok: '', fb: '', contact: 'DEFAULT_NO_SOCIAL' };
        } else if (presetIdx !== 'none') {
          const presetsRaw = db.getSetting('footer_presets', context.userId) || '[]';
          const presets = JSON.parse(presetsRaw);
          const idx = parseInt(presetIdx, 10);
          if (presets[idx]) {
            activePreset = presets[idx];
          }
        }
      } catch (e) {}
    }

    if (presetIdx === 'generic' || (presetIdx !== 'none' && activePreset)) {
      const { ig, tiktok, fb, contact } = getSocialSettings(context.userId);
      value += buildDescriptionFooter(ig, tiktok, fb, contact, lang, activePreset);
    }
  }

  return value;
}

// Helper: kode bahasa -> nama lengkap
function getLangName(code) {
  const map = {
    id: 'Indonesian (Bahasa Indonesia)',
    en: 'English',
    ja: 'Japanese (日本語)',
    ko: 'Korean (한국어)',
    es: 'Spanish (Español)',
    pt: 'Portuguese (Português)',
    fr: 'French (Français)',
    de: 'German (Deutsch)',
    ar: 'Arabic (العربية)',
    hi: 'Hindi (हिन्दी)'
  };
  return map[code] || 'Indonesian (Bahasa Indonesia)';
}

// Isi placeholder template
// FIX: VIDEO_TITLE harus dari nama file bersih, bukan ID_random_judul
function fillTemplate(template, vars) {
  let result = template || '';

  let rawFileName = vars.fileName ? vars.fileName.replace(/\.[^.]+$/, '') : '';
  rawFileName = rawFileName.replace(/^\d+_[a-z0-9]{4,8}_/i, '');
  const cleanTitle = rawFileName.replace(/[-_]+/g, ' ').trim();

  const placeholders = {
    VIDEO_TITLE:   cleanTitle,
    CHANNEL_NAME:  vars.channelName || '',
    DATE:          new Date().toLocaleDateString('id-ID'),
    NUMBER:        vars.number || 1,
    CATEGORY:      vars.category || '',
    DURATION:      vars.duration || '',
    CUSTOM_1:      vars.custom1 || '',
    CUSTOM_2:      vars.custom2 || '',
    // Alias lama (backward compatibility untuk template yang sudah tersimpan)
    JUDUL_VIDEO:   cleanTitle,
    TANGGAL:       new Date().toLocaleDateString('id-ID'),
    NOMOR:         vars.number || 1,
    KATEGORI:      vars.category || '',
    DURASI:        vars.duration || ''
  };
  for (const [key, val] of Object.entries(placeholders)) {
    result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), () => val);
  }
  return result;
}

// Generate template metadata menggunakan AI
async function generateTemplateMetadata(context) {
  const { niche } = context;
  const prompt = `You are a YouTube SEO specialist. Create a metadata TEMPLATE for a YouTube channel based on the niche/topic: "${niche}".
The template must use the following placeholders in curly braces where appropriate:
- {VIDEO_TITLE}: The clean file name of the video
- {CHANNEL_NAME}: The name of the YouTube channel
- {DATE}: Today's date
- {NUMBER}: Video index number in a batch
- {CATEGORY}: Video category name
- {DURATION}: Duration of the video
- {CUSTOM_1}: Custom text 1
- {CUSTOM_2}: Custom text 2

Provide output ONLY in this format (no markdown, no extra explanation, no quotes):
Template Name: <a short, descriptive name for this template, max 4 words>
Title Pattern: <engaging title structure using placeholders, e.g. {VIDEO_TITLE} - Episode {NUMBER} 🎮>
Description Pattern: <a template description paragraph utilizing placeholders to introduce the video content and channel, ending with a call-to-action>
Tags Pattern: <10-15 relevant template tags separated by commas, utilizing placeholders like {CUSTOM_1} or static keywords>`;

  const text = await callGeminiWithFallback(prompt, context.userId);
  const lines = text.split('\n');

  const result = { name: '', title: '', description: '', tags: '' };
  
  let nameStart = -1, titleStart = -1, descStart = -1, tagsStart = -1;
  for (let i = 0; i < lines.length; i++) {
    const lower = lines[i].replace(/\*\*/g, '').toLowerCase().trim();
    if (nameStart < 0 && lower.startsWith('template name:')) nameStart = i;
    else if (titleStart < 0 && lower.startsWith('title pattern:')) titleStart = i;
    else if (descStart < 0 && lower.startsWith('description pattern:')) descStart = i;
    else if (tagsStart < 0 && lower.startsWith('tags pattern:')) tagsStart = i;
  }

  function extractBlock(startIdx) {
    if (startIdx < 0) return '';
    const firstLine = lines[startIdx].split(':').slice(1).join(':').trim();
    const collected = [firstLine];
    for (let i = startIdx + 1; i < lines.length; i++) {
      const lower = lines[i].replace(/\*\*/g, '').toLowerCase().trim();
      if (lower.startsWith('template name:') || lower.startsWith('title pattern:') || lower.startsWith('description pattern:') || lower.startsWith('tags pattern:')) break;
      if (lines[i].trim()) collected.push(lines[i].trim());
    }
    return collected.join('\n').trim();
  }

  result.name = extractBlock(nameStart);
  result.title = extractBlock(titleStart);
  result.description = extractBlock(descStart);
  result.tags = extractBlock(tagsStart);

  return result;
}

// Apply footer to user-provided description (for import/tiktok flows)
function applyFooterToDescription(description, lang, userId, presetIdx = null) {
  if (!description) return description;
  if (description.includes('──────────────') || description.includes('──────────────────') || description.includes('─────────────────────────────────────'))
    return description;

  if (presetIdx === 'none' || presetIdx === null || presetIdx === undefined || presetIdx === '') {
    return description;
  }

  let activePreset = null;
  try {
    if (presetIdx === 'generic') {
      activePreset = { ig: '', tiktok: '', fb: '', contact: 'DEFAULT_NO_SOCIAL' };
    } else {
      const presetsRaw = db.getSetting('footer_presets', userId) || '[]';
      const presets = JSON.parse(presetsRaw);
      const idx = parseInt(presetIdx, 10);
      if (presets[idx]) {
        activePreset = presets[idx];
      }
    }
  } catch (e) {
    console.warn('[shorts] applyFooterToDescription preset parse error:', e.message);
  }

  if (presetIdx === 'generic' || activePreset) {
    const { ig, tiktok, fb, contact } = getSocialSettings(userId);
    const footer = buildDescriptionFooter(ig, tiktok, fb, contact, lang, activePreset);
    return footer ? description + footer : description;
  }

  return description;
}

module.exports = { generateMetadata, regenerateField, fillTemplate, hasApiKey, getApiKey, getModels, callGeminiWithFallback, buildDescriptionFooter, getLangName, generateTemplateMetadata, applyFooterToDescription };
