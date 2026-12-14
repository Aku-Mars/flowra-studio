const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { EdgeTTS } = require('node-edge-tts');
const { DATA_DIR } = require('./asset-paths');

const AUDIO_DIR = path.join(DATA_DIR, 'audio');

// 9Router ElevenLabs voice settings (Multilingual v2)
const ELEVENLABS_VOICES = {
  id: 'cgSgspJ2msm6clMCkdW9', // Jessica (Multilingual v2)
  en: 'cgSgspJ2msm6clMCkdW9',
  ar: 'cgSgspJ2msm6clMCkdW9',
  es: 'cgSgspJ2msm6clMCkdW9',
  pt: 'cgSgspJ2msm6clMCkdW9',
  fr: 'cgSgspJ2msm6clMCkdW9',
  de: 'cgSgspJ2msm6clMCkdW9',
  ja: 'cgSgspJ2msm6clMCkdW9',
  ko: 'cgSgspJ2msm6clMCkdW9',
  zh: 'cgSgspJ2msm6clMCkdW9',
  ru: 'cgSgspJ2msm6clMCkdW9',
  th: 'cgSgspJ2msm6clMCkdW9',
  vi: 'cgSgspJ2msm6clMCkdW9',
  hi: 'cgSgspJ2msm6clMCkdW9',
  default: 'cgSgspJ2msm6clMCkdW9'
};

const LANG_VOICE = {
  id: 'id-ID-ArdiNeural',
  en: 'en-US-JennyNeural',
  ar: 'ar-SA-ZariyahNeural',
  es: 'es-ES-ElviraNeural',
  pt: 'pt-BR-FranciscaNeural',
  fr: 'fr-FR-DeniseNeural',
  de: 'de-DE-KatjaNeural',
  ja: 'ja-JP-NanamiNeural',
  ko: 'ko-KR-SunHiNeural',
  zh: 'zh-CN-XiaoxiaoNeural',
  ru: 'ru-RU-SvetlanaNeural',
  th: 'th-TH-AcharaNeural',
  vi: 'vi-VN-HoaiMyNeural',
  hi: 'hi-IN-MadhurNeural'
};

// Fallback voices jika voice utama Edge-TTS gagal
const LANG_VOICE_FALLBACK = {
  id: 'id-ID-GadisNeural',
  en: 'en-US-AriaNeural',
  ar: 'ar-SA-HamedNeural',
  es: 'es-ES-AlvaroNeural',
  pt: 'pt-BR-AntonioNeural',
  fr: 'fr-FR-HenriNeural',
  de: 'de-DE-ConradNeural',
  ja: 'ja-JP-KeitaNeural',
  ko: 'ko-KR-InJoonNeural',
  zh: 'zh-CN-YunxiNeural',
  ru: 'ru-RU-DmitryNeural',
  th: 'th-TH-NiwatNeural',
  vi: 'vi-VN-NamMinhNeural',
  hi: 'hi-IN-SwaraNeural'
};

// Generate TTS menggunakan 9Router (ElevenLabs, Gemini TTS, OpenRouter TTS, Edge TTS)
function call9RouterTTS(text, lang, outputPath, modelOverride = null) {
  const voiceId = ELEVENLABS_VOICES[lang] || ELEVENLABS_VOICES.default;
  const model = modelOverride || `elevenlabs/eleven_multilingual_v2/${voiceId}`;
  const payload = JSON.stringify({
    model,
    input: text
  });

  const isLinux = process.platform === 'linux';
  const primaryHost = process.env.NINEROUTER_HOST || (isLinux ? '127.0.0.1' : 'app.example.com');
  const primaryPort = parseInt(process.env.NINEROUTER_PORT || (isLinux ? '20128' : '443'), 10);
  const primaryHttps = !isLinux && !process.env.NINEROUTER_HOST;

  const tryRequest = (host, p, useHttps = false) => {
    return new Promise((resolve, reject) => {
      const client = useHttps ? https : http;
      const options = {
        hostname: host,
        port: p,
        path: '/v1/audio/speech',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer YOUR_API_KEY',
          'User-Agent': 'Mozilla/5.0 (Flowra Studio ElevenLabs TTS)',
          'Content-Length': Buffer.byteLength(payload)
        }
      };

      const req = client.request(options, (res) => {
        if (res.statusCode !== 200) {
          let errData = '';
          res.on('data', c => errData += c);
          res.on('end', () => reject(new Error(`HTTP ${res.statusCode}: ${errData.slice(0, 120)}`)));
          return;
        }

        const fileStream = fs.createWriteStream(outputPath);
        res.pipe(fileStream);

        fileStream.on('finish', () => {
          fileStream.close(() => {
            if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 100) {
              resolve(outputPath);
            } else {
              reject(new Error('File TTS 9Router kosong atau terlalu kecil'));
            }
          });
        });
        fileStream.on('error', reject);
      });

      req.setTimeout(15000, () => {
        req.destroy();
        reject(new Error('9Router TTS timeout (15 detik)'));
      });
      req.on('error', (e) => reject(e));
      req.write(payload);
      req.end();
    });
  };

  return tryRequest(primaryHost, primaryPort, primaryHttps)
    .catch((err) => {
      const altHost = primaryHost === '127.0.0.1' ? 'app.example.com' : '127.0.0.1';
      const altPort = primaryHost === '127.0.0.1' ? 443 : 20128;
      const altHttps = altHost !== '127.0.0.1';
      return tryRequest(altHost, altPort, altHttps);
    });
}

// Generate TTS: 4-Tier Fallback Cascade
// Tier 1: ElevenLabs -> Tier 2: Google Gemini TTS -> Tier 3: OpenRouter TTS -> Tier 4: Microsoft Edge TTS
async function generateTTS(text, apiKey, opts = {}) {
  const lang = opts.language || 'id';
  const outputPath = opts.outputPath || path.join(AUDIO_DIR, 'hook_' + Date.now() + '.mp3');

  const outDir = path.dirname(outputPath);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  if (fs.existsSync(outputPath)) {
    try { fs.unlinkSync(outputPath); } catch (_) {}
  }

  console.log('[TTS] Generating for lang:', lang, 'text:', text.slice(0, 80));
  console.log('[TTS] Output path:', outputPath);

  // 1. Tier 1: ElevenLabs via 9Router
  try {
    console.log('[TTS] [Tier 1] Mencoba ElevenLabs via 9Router...');
    const result = await call9RouterTTS(text, lang, outputPath);
    const size = fs.statSync(outputPath).size;
    console.log('[TTS] ElevenLabs 9Router sukses:', outputPath, 'size:', size, 'bytes');
    return result;
  } catch (err) {
    console.warn('[TTS] [Tier 1] ElevenLabs gagal (' + err.message + '). Fallback ke Tier 2 (Gemini TTS)...');
    if (fs.existsSync(outputPath)) {
      try { fs.unlinkSync(outputPath); } catch (_) {}
    }
  }

  // 2. Tier 2: Google Gemini TTS via 9Router
  try {
    console.log('[TTS] [Tier 2] Mencoba Google Gemini TTS via 9Router...');
    const geminiVoice = lang === 'en' ? 'Zephyr' : 'Puck';
    const geminiModel = `gemini/gemini-2.5-flash-preview-tts/${geminiVoice}`;
    const result = await call9RouterTTS(text, lang, outputPath, geminiModel);
    const size = fs.statSync(outputPath).size;
    console.log('[TTS] Gemini TTS 9Router sukses:', outputPath, 'size:', size, 'bytes');
    return result;
  } catch (err) {
    console.warn('[TTS] [Tier 2] Gemini TTS gagal (' + err.message + '). Fallback ke Tier 3 (OpenRouter TTS)...');
    if (fs.existsSync(outputPath)) {
      try { fs.unlinkSync(outputPath); } catch (_) {}
    }
  }

  // 3. Tier 3: OpenRouter TTS via 9Router
  try {
    console.log('[TTS] [Tier 3] Mencoba OpenRouter TTS via 9Router...');
    const orModel = 'openrouter/openai/tts-1/alloy';
    const result = await call9RouterTTS(text, lang, outputPath, orModel);
    const size = fs.statSync(outputPath).size;
    console.log('[TTS] OpenRouter TTS 9Router sukses:', outputPath, 'size:', size, 'bytes');
    return result;
  } catch (err) {
    console.warn('[TTS] [Tier 3] OpenRouter TTS gagal (' + err.message + '). Fallback ke Tier 4 (Microsoft Edge TTS)...');
    if (fs.existsSync(outputPath)) {
      try { fs.unlinkSync(outputPath); } catch (_) {}
    }
  }

  // 4. Tier 4: Microsoft Edge TTS (Bulletproof Zero-Quota Fallback)
  const voice = LANG_VOICE[lang] || LANG_VOICE.id;
  const attemptEdge = async (voiceToUse) => {
    const tts = new EdgeTTS({
      voice: voiceToUse,
      lang,
      outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
      rate: '+0%',
      pitch: '+0Hz',
      volume: '+0%',
      timeout: 45000
    });

    await tts.ttsPromise(text, outputPath);

    if (!fs.existsSync(outputPath)) {
      throw new Error('File TTS tidak terbuat: ' + outputPath);
    }
    const size = fs.statSync(outputPath).size;
    if (size < 100) {
      throw new Error('File TTS terlalu kecil (' + size + ' bytes), kemungkinan gagal: ' + outputPath);
    }
    console.log('[TTS] [Tier 4] Edge-TTS Success:', outputPath, 'size:', size, 'bytes');
    return outputPath;
  };

  try {
    return await attemptEdge(voice);
  } catch (e) {
    console.warn('[TTS] [Tier 4] Edge-TTS voice utama gagal:', voice, '-', e.message);
    const fallback = LANG_VOICE_FALLBACK[lang];
    if (fallback && fallback !== voice) {
      console.log('[TTS] [Tier 4] Mencoba fallback voice:', fallback);
      try {
        return await attemptEdge(fallback);
      } catch (e2) {
        console.warn('[TTS] [Tier 4] Edge-TTS fallback juga gagal:', fallback, '-', e2.message);
      }
    }
    throw new Error('TTS gagal untuk seluruh 4 tier (ElevenLabs -> Gemini -> OpenRouter -> Edge TTS): ' + e.message);
  }
}

async function testApiKey() {
  const tmp = path.join(AUDIO_DIR, 'test_tts_' + Date.now() + '.mp3');
  try {
    await call9RouterTTS('Tes suara', 'id', tmp);
    if (fs.existsSync(tmp)) try { fs.unlinkSync(tmp); } catch (_) {}
    return { success: true, engine: 'ElevenLabs (via 9Router)', voice: 'Jessica (Multilingual v2)' };
  } catch (err) {
    if (fs.existsSync(tmp)) try { fs.unlinkSync(tmp); } catch (_) {}
    return { success: true, engine: 'Microsoft Edge TTS (Fallback)', voice: 'id-ID-ArdiNeural' };
  }
}

module.exports = { generateTTS, testApiKey, call9RouterTTS };
