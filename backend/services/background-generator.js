// =============================================================================
// Lyrics Video Background Generator — 9Router Image AI & Procedural Engine
// Automatically crafts rich visual scenes based on song title, artist, and lyrics
// Supports AI image generation with interactive procedural fallback confirmation
// =============================================================================

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { spawnSync } = require('child_process');
const { randomUUID } = require('crypto');
const { assetDirForUser } = require('./asset-paths');
const logger = require('./logger');

const IMAGE_MODELS = [
  'ag/gemini-3.1-flash-image',
  'gemini/gemini-3.1-flash-image-preview',
  'gemini/gemini-2.5-flash-image'
];

let lastImageQuotaAlertTs = 0;

let aiCooldownState = {
  inCooldown: false,
  cooldownUntil: 0,
  remainingDuration: '~2-3 jam',
  resetEstimateTime: '',
  lastError: null
};

function parseResetTime(errorStr) {
  if (!errorStr) return '~2-3 jam';
  const str = String(errorStr);
  const mLong = str.match(/reset (?:after|in)\s*(\d+h(?:\d+m)?(?:\d+s)?)/i);
  if (mLong) {
    let s = mLong[1].toLowerCase();
    s = s.replace(/(\d+)h/g, '$1 jam ');
    s = s.replace(/(\d+)m/g, '$1 menit ');
    s = s.replace(/(\d+)s/g, '$1 detik');
    return s.trim();
  }
  const mMin = str.match(/reset (?:after|in)\s*(\d+m(?:\d+s)?)/i);
  if (mMin) {
    let s = mMin[1].toLowerCase();
    s = s.replace(/(\d+)m/g, '$1 menit ');
    s = s.replace(/(\d+)s/g, '$1 detik');
    return s.trim();
  }
  const mHourWord = str.match(/reset (?:in|after)\s*(\d+)\s*(?:hour|jam|hr)/i);
  if (mHourWord) return `${mHourWord[1]} jam`;
  return '~2-3 jam';
}

function updateAiCooldown(errMessage) {
  const resetDuration = parseResetTime(errMessage);
  let cooldownMs = 2.5 * 3600 * 1000;
  const mH = String(errMessage).match(/(\d+)h/i);
  const mM = String(errMessage).match(/(\d+)m/i);
  if (mH || mM) {
    const hours = mH ? parseInt(mH[1], 10) : 0;
    const mins = mM ? parseInt(mM[1], 10) : 0;
    cooldownMs = (hours * 3600 + mins * 60) * 1000;
  }
  const until = Date.now() + cooldownMs;
  const resetDateWib = new Date(until + 7 * 3600 * 1000);
  const hh = String(resetDateWib.getUTCHours()).padStart(2, '0');
  const mm = String(resetDateWib.getUTCMinutes()).padStart(2, '0');
  const timeWib = `${hh}:${mm} WIB`;

  aiCooldownState = {
    inCooldown: true,
    cooldownUntil: until,
    remainingDuration: resetDuration,
    resetEstimateTime: timeWib,
    lastError: errMessage
  };
  return aiCooldownState;
}

function getAiCooldownStatus() {
  if (aiCooldownState.inCooldown && Date.now() < aiCooldownState.cooldownUntil) {
    const remainingMs = Math.max(0, aiCooldownState.cooldownUntil - Date.now());
    const remHours = Math.floor(remainingMs / 3600000);
    const remMins = Math.floor((remainingMs % 3600000) / 60000);
    let remText = '';
    if (remHours > 0) remText += `${remHours} jam `;
    if (remMins > 0) remText += `${remMins} menit`;
    remText = remText.trim() || 'beberapa menit';

    const resetDateWib = new Date(aiCooldownState.cooldownUntil + 7 * 3600 * 1000);
    const hh = String(resetDateWib.getUTCHours()).padStart(2, '0');
    const mm = String(resetDateWib.getUTCMinutes()).padStart(2, '0');

    return {
      inCooldown: true,
      remainingDuration: remText,
      resetEstimateTime: `${hh}:${mm} WIB`,
      cooldownUntil: aiCooldownState.cooldownUntil
    };
  }
  if (aiCooldownState.inCooldown && Date.now() >= aiCooldownState.cooldownUntil) {
    aiCooldownState.inCooldown = false;
  }
  return { inCooldown: false };
}

function notifyImageQuotaCooldown(errorMsg) {
  const now = Date.now();
  if (now - lastImageQuotaAlertTs < 15 * 60 * 1000) return;
  lastImageQuotaAlertTs = now;

  try {
    const { sendTelegramMessage } = require('./telegram-notifier');
    const resetText = parseResetTime(errorMsg);
    const card = 
      `<blockquote>ℹ️ <b>Kapasitas Generator Gambar Penuh</b>\n` +
      `──────────────\n` +
      `⏳ <b>Estimasi Reset:</b> dalam ${resetText}\n` +
      `🏞️ <b>Status:</b> Otomatis beralih ke latar pemandangan scenic fallback.\n` +
      `🎬 <b>Proses Video:</b> Pembuatan video tetap berjalan lancar tanpa kendala.</blockquote>`;
    sendTelegramMessage(card, { force: true }).catch(() => {});
  } catch (_) {}
}

/**
 * Detect emotional sentiment of the song based on title, artist, and lyrics snippet.
 */
function detectSongMood(text) {
  const t = String(text || '').toLowerCase();
  
  const melancholicKeywords = [
    'duka', 'luka', 'hancur', 'perih', 'pedih', 'tangis', 'menangis', 'tangisan', 'air mata',
    'patah', 'retak', 'sedih', 'kesedihan', 'terluka', 'tersakiti', 'kecewa', 'kekecewaan',
    'sesal', 'penyesalan', 'sendiri', 'sepi', 'kesepian', 'sunyi', 'hilang', 'kehilangan',
    'pergi', 'perginya', 'mati', 'sekarat', 'kelam', 'gelap', 'hampa', 'kehampaan', 'rapuh',
    'sad', 'sadness', 'tear', 'tears', 'cry', 'crying', 'hurt', 'hurts', 'pain', 'painful',
    'grief', 'sorrow', 'mourn', 'mourning', 'heartbreak', 'broken', 'broke', 'stitch',
    'bleed', 'bleeding', 'wound', 'alone', 'lonely', 'loneliness', 'miss', 'missing',
    'goodbye', 'farewell', 'die', 'dying', 'dead', 'death', 'loss', 'lost', 'leave', 'left',
    'empty', 'emptiness', 'darkness', 'hopeless', 'drown', 'regret', 'scars', 'scar'
  ];

  const synthwaveKeywords = [
    'synth', 'neon', 'cyber', 'retro', 'disco', 'dance', 'nightclub', 'electric', 'blinding', 'starboy', 'speed', 'racing'
  ];

  const lofiKeywords = [
    'lofi', 'chill', 'relax', 'study', 'coffee', 'bedroom', 'cozy', 'sleep', 'late night', 'pillow'
  ];

  let melancholicScore = 0;
  for (const kw of melancholicKeywords) {
    if (t.includes(kw)) melancholicScore++;
  }

  let synthScore = 0;
  for (const kw of synthwaveKeywords) {
    if (t.includes(kw)) synthScore++;
  }

  let lofiScore = 0;
  for (const kw of lofiKeywords) {
    if (t.includes(kw)) lofiScore++;
  }

  return {
    isMelancholic: melancholicScore > 0,
    melancholicScore,
    isSynth: synthScore > 0,
    isLofi: lofiScore > 0
  };
}

/**
 * Formulate distinct prompts for candidate images with dynamic sentiment & style awareness.
 */
function buildPrompts({ title, artist, lyricsSnippet, count = 2, style = 'realistic', mode = 'short' }) {
  const songQuery = [artist, title].filter(Boolean).join(' - ') || title || 'Music';
  const snippet = lyricsSnippet ? String(lyricsSnippet).slice(0, 300).split(/\r?\n/).join(' ') : '';
  const fullText = `${artist || ''} ${title || ''} ${snippet}`;
  const mood = detectSongMood(fullText);

  let effectiveStyle = style;
  if (!effectiveStyle || effectiveStyle === 'auto' || effectiveStyle === 'procedural') {
    if (mood.isSynth) effectiveStyle = 'synthwave';
    else if (mood.isLofi) effectiveStyle = 'lofi';
    else effectiveStyle = 'realistic';
  }

  const orientationDesc = mode === 'long' 
    ? 'wide landscape 16:9 wallpaper orientation' 
    : 'vertical smartphone 9:16 wallpaper orientation';

  const baseNegative = 'no text, no letters, no watermark, no logos, no signature, no frame, no borders, no split screen, no collage, no overexposure, no blown-out highlights, subtle edge vignette, elegant balanced contrast';
  const realisticNegative = 'no anime, no cartoon, no 3d render, no illustration, no painting, no drawing, no digital art, no CGI, no fantasy art, no artificial CGI glow, no people, no human, no person, no woman, no man, no crowd, no silhouettes, no text, no letters, no typography, no watermark, no logos, no borders, no split screen, subtle edge vignette, elegant balanced contrast, authentic 35mm photograph only';

  let perspectives = [];

  if (effectiveStyle === 'realistic') {
    if (mood.isMelancholic) {
      perspectives = [
        {
          theme: 'Fotografi Lanskap Hujan Realistis (35mm)',
          prompt: `Award-winning National Geographic documentary landscape photograph capturing the poignant essence of "${songQuery}". ${snippet ? `Lyric essence: "${snippet}".` : ''} Moody overcast twilight landscape after rain, solitary wet reflective asphalt road winding through dense misty pine forest, authentic rain puddles with soft reflections, subtle atmospheric fog rolling between trees, deep moody charcoal and slate blue tones, shot on 35mm full-frame camera at f/2.8, hyper-detailed authentic textures, natural atmospheric lighting, zero humans, ${orientationDesc}, ${realisticNegative}`
        },
        {
          theme: 'Fotografi Pesisir Berkabut Realistis (35mm)',
          prompt: `Hyper-realistic coastal landscape photograph capturing the melancholic emotion of "${songQuery}". Calm ocean swells washing against dark wet rocks under soft coastal sea mist, authentic overcast twilight sky, subtle cool blue and slate palette, authentic ocean spray, crisp natural depth of field, shot on Sony A7R V with 50mm f/1.8 lens, authentic real-world scenery, zero people, ${orientationDesc}, ${realisticNegative}`
        }
      ];
    } else {
      perspectives = [
        {
          theme: 'Fotografi Alam Golden Hour Realistis (35mm)',
          prompt: `Breathtaking ultra-realistic landscape photograph inspired by "${songQuery}". ${snippet ? `Lyric essence: "${snippet}".` : ''} Majestic mountain valley with a crystal clear alpine lake, radiant golden hour sunlight casting authentic warm crepuscular rays through trees, blooming wild mountain flora, hyper-detailed natural rock textures, genuine 35mm film photography feel, sharp focus, natural rich colors, zero humans, ${orientationDesc}, ${realisticNegative}`
        },
        {
          theme: 'Fotografi Senja Alami Realistis (35mm)',
          prompt: `Photorealistic peaceful sunset landscape for "${songQuery}". Serene calm reflective lake mirroring warm amber and soft lavender twilight clouds, tranquil untouched pine forest along the shoreline, authentic atmospheric dusk haze, soft natural bokeh, shot on full-frame DSLR, crisp 8k wallpaper photography, zero people, ${orientationDesc}, ${realisticNegative}`
        }
      ];
    }
  } else if (effectiveStyle === 'anime') {
    if (mood.isMelancholic) {
      perspectives = [
        {
          theme: 'Rainy Garden Anime (Makoto Shinkai)',
          prompt: `Melancholic and emotional anime background scenery inspired by "${songQuery}". Lyric mood: "${snippet}". Solitary rainy Japanese garden courtyard at twilight, glistening wet stones, gentle ripples on quiet pond, glowing traditional lantern reflection, soft distant rain mist, overcast dusky indigo and pale violet sky, Makoto Shinkai aesthetic, poignant solitary mood, zero humans, ${orientationDesc}, ${baseNegative}`
        },
        {
          theme: 'Twilight Overcast Clouds (Anime)',
          prompt: `Breathtaking emotional anime scenery inspired by the heartbreak of "${songQuery}". Towering melancholic storm clouds at twilight, distant solitary train tracks fading into misty mountain fog, deep slate blue and dusty rose pastel gradient sky, solitary poignant atmosphere, high detailed anime wallpaper, zero characters, ${orientationDesc}, ${baseNegative}`
        }
      ];
    } else {
      perspectives = [
        {
          theme: 'Vibrant Anime Skies (Makoto Shinkai)',
          prompt: `Breathtaking, bright and radiant anime background inspired by "${songQuery}". ${snippet ? `Lyric essence: "${snippet}".` : ''} Towering sunlit cumulus clouds in intensely vibrant cobalt blue and pastel pink sunset sky, golden crepuscular sunbeams piercing through clouds, shooting star trails in deep twilight, picturesque rolling green hills, sparkling distant lights, Makoto Shinkai aesthetic, pristine environmental art, zero characters, ${orientationDesc}, ${baseNegative}`
        },
        {
          theme: 'Sunset Horizon Twilight (Anime)',
          prompt: `Stunning anime sunset landscape for "${songQuery}". Radiant golden hour sky transitioning to deep starry indigo, dramatic luminous cloud formations glowing with fiery amber and lavender rim light, wind blowing through a grassy hill, pure cinematic anime background, zero people, ${orientationDesc}, ${baseNegative}`
        }
      ];
    }
  } else if (effectiveStyle === 'lofi') {
    perspectives = [
      {
        theme: 'Cozy Twilight Window (Lofi)',
        prompt: `Warm cozy lofi sunset window scenery inspired by "${songQuery}". Peaceful room window looking out at a gentle pastel twilight sky, silhouetted potted plants on windowsill, soft warm fairy lights and desk lamp glow, nostalgic aesthetic, zero people, ${orientationDesc}, ${baseNegative}`
      },
      {
        theme: 'Peaceful Evening Skyline (Lofi)',
        prompt: `Calm lofi evening rooftop landscape for "${songQuery}". Distant soft city skyline under deep plum and peach twilight, gentle breeze, cozy relaxed atmosphere, aesthetic concept art, zero characters, ${orientationDesc}, ${baseNegative}`
      }
    ];
  } else if (effectiveStyle === 'synthwave' || effectiveStyle === 'cyberpunk') {
    perspectives = [
      {
        theme: 'Cyberpunk Neon Cityscape',
        prompt: `Atmospheric cyberpunk synthwave city street at night for "${songQuery}". Glistening wet asphalt reflecting vibrant neon magenta and cyan signs, futuristic towering skyscrapers under hazy purple night sky, retro 80s outrun aesthetic, volumetric neon glow, zero people, ${orientationDesc}, ${baseNegative}`
      },
      {
        theme: 'Retro Synthwave Grid Horizon',
        prompt: `Retro synthwave cyberpunk landscape for "${songQuery}". Distant glowing wireframe grid terrain leading to a massive digital wireframe wire sun on the horizon, neon purple and deep indigo gradient sky, 80s outrun aesthetic, zero humans, ${orientationDesc}, ${baseNegative}`
      }
    ];
  } else {
    // Cinematic style
    if (mood.isMelancholic) {
      perspectives = [
        {
          theme: 'Moody Overcast Rain Landscape',
          prompt: `Moody, atmospheric cinematic wide landscape inspired by the sorrowful heartbreak of the song "${songQuery}". ${snippet ? `Lyric essence: "${snippet}".` : ''} Solitary misty mountain road in the rain, wet reflective asphalt under dim overcast twilight, dark brooding indigo storm clouds, distant foggy pine trees, solemn environmental scenery, zero humans, ${orientationDesc}, ${baseNegative}`
        },
        {
          theme: 'Misty Rainy Coastal Cliffs',
          prompt: `Cinematic atmospheric coastal scenery capturing the melancholic emotion of "${songQuery}". Calm ocean waves washing against dark wet rocks under misty rain, overcast stormy twilight sky, distant solitary lighthouse light blinking faintly through sea mist, deep moody navy and slate gray palette, zero people, ${orientationDesc}, ${baseNegative}`
        }
      ];
    } else {
      perspectives = [
        {
          theme: 'Atmospheric Cinematic Landscape',
          prompt: `Breathtaking, bright and vibrant cinematic landscape inspired by the emotional mood of the song "${songQuery}". ${snippet ? `Lyric essence: "${snippet}".` : ''} Epic towering mountains, crystal clear alpine lake, sunlit blooming wildflower meadow, radiant golden hour sunlight, brilliant luminous atmosphere, intensely vibrant colorful sky, pure uninhabited environment, zero humans, ${orientationDesc}, ${baseNegative}`
        },
        {
          theme: 'Emotive Golden Hour Scenery',
          prompt: `Artistic emotional scenery inspired by "${songQuery}". Sunlit serene forest, calm reflective lake under brilliant golden sunset, bright warm nostalgic film aesthetic, cozy radiant atmospheric lighting, cinematic depth of field bokeh, zero people, ${orientationDesc}, ${baseNegative}`
        }
      ];
    }
  }

  const num = Number(count);
  const requestedCount = Math.max(1, Math.min(2, Number.isFinite(num) ? num : 2));
  return perspectives.slice(0, requestedCount);
}

/**
 * Call 9Router image generation
 */
function call9RouterImageGeneration(prompt, targetSize, modelIndex = 0) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    let req = null;

    const cleanup = () => {
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const safeResolve = (val) => {
      if (settled) return;
      cleanup();
      resolve(val);
    };

    const safeReject = (err) => {
      if (settled) return;
      cleanup();
      reject(err);
    };

    const model = IMAGE_MODELS[modelIndex] || IMAGE_MODELS[0];
    const body = JSON.stringify({
      model: model,
      prompt: prompt,
      n: 1
    });

    const isLinux = process.platform === 'linux';
    const host = process.env.NINEROUTER_HOST || (isLinux ? '127.0.0.1' : 'app.example.com');
    const port = parseInt(process.env.NINEROUTER_PORT || (isLinux ? '20128' : '443'), 10);
    const useHttps = !isLinux && !process.env.NINEROUTER_HOST;
    const client = useHttps ? https : http;

    const options = {
      hostname: host,
      port: port,
      path: '/v1/images/generations',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer YOUR_API_KEY',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Flowra-Studio/2.2.6',
        'Content-Length': Buffer.byteLength(body)
      }
    };

    req = client.request(options, (res) => {
      let data = '';
      res.on('data', chunk => {
        if (!settled) data += chunk;
      });
      res.on('end', () => {
        if (settled) return;
        try {
          if (res.statusCode !== 200) {
            if (modelIndex < IMAGE_MODELS.length - 1) {
              cleanup();
              return resolve(call9RouterImageGeneration(prompt, targetSize, modelIndex + 1));
            }
            return safeReject(new Error(`9Router error (${res.statusCode}): ${data.slice(0, 800)}`));
          }

          const parsed = JSON.parse(data);
          const b64 = parsed.data?.[0]?.b64_json;
          if (!b64) {
            if (modelIndex < IMAGE_MODELS.length - 1) {
              cleanup();
              return resolve(call9RouterImageGeneration(prompt, targetSize, modelIndex + 1));
            }
            return safeReject(new Error('Respons 9Router tidak menyertakan b64_json gambar.'));
          }

          safeResolve({ b64, model });
        } catch (err) {
          if (modelIndex < IMAGE_MODELS.length - 1) {
            cleanup();
            return resolve(call9RouterImageGeneration(prompt, targetSize, modelIndex + 1));
          }
          safeReject(new Error(`Failed to parse 9Router response: ${err.message}`));
        }
      });
    });

    timer = setTimeout(() => {
      if (settled) return;
      cleanup();
      try { req.destroy(); } catch (_) {}
      reject(new Error('Image generation timeout (30s) exceeded.'));
    }, 30000);

    req.on('error', (err) => {
      if (settled) return;
      if (modelIndex < IMAGE_MODELS.length - 1) {
        cleanup();
        return resolve(call9RouterImageGeneration(prompt, targetSize, modelIndex + 1));
      }
      safeReject(err);
    });

    req.write(body);
    req.end();
  });
}

/**
 * Next-Gen Offline Procedural Scenic Generator (NumPy + Pillow Engine)
 * Crafts studio-grade atmospheric landscapes, aurora reflections, volumetric skies,
 * lofi skylines & synthwave horizons tailored to song mood & style — 0 API quota used.
 */
function generateProceduralScenicBackground({
  width, height, theme, style = 'realistic', index = 0, title = '', artist = '',
  targetFilePath, targetAspectRatio, filename, userId, prompt
}) {
  const pyBin = process.platform === 'win32' ? 'python' : 'python3';
  const scriptPath = path.resolve(__dirname, '..', '..', 'renderer', 'scenic_generator.py');
  let resolvedTheme = theme;

  try {
    fs.mkdirSync(path.dirname(targetFilePath), { recursive: true });
    const res = spawnSync(
      pyBin,
      [
        scriptPath,
        '--output', targetFilePath,
        '--width', String(width),
        '--height', String(height),
        '--title', String(title || ''),
        '--artist', String(artist || ''),
        '--lyrics', String(prompt || '').slice(0, 400),
        '--style', String(style || 'auto'),
        '--variant', String(Number(index) || 0),
        '--theme', String(theme || '')
      ],
      { encoding: 'utf8', timeout: 25000 }
    );
    if (res.status === 0 && res.stdout) {
      try {
        const parsed = JSON.parse(res.stdout.trim().split('\n').pop());
        if (parsed && parsed.scene) resolvedTheme = `${theme ? theme + ' • ' : ''}${parsed.scene}`;
      } catch (_) {}
    } else if (res.stderr) {
      logger.logWarn('studio', 'procedural_python_notice', `scenic_generator notice: ${res.stderr.slice(0, 300)}`);
    }
  } catch (err) {
    logger.logWarn('studio', 'procedural_python_err', `scenic_generator spawn error: ${err.message}`);
  }

  // Emergency fallback only if Python generator failed
  if (!fs.existsSync(targetFilePath) || fs.statSync(targetFilePath).size < 1000) {
    try {
      spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=0x1e1b4b:s=${width}x${height}:d=1`, '-frames:v', '1', '-update', '1', targetFilePath], { stdio: 'ignore' });
    } catch (_) {}
  }

  const stat = fs.existsSync(targetFilePath) ? fs.statSync(targetFilePath) : { size: 0 };
  return {
    id: filename,
    filename: filename,
    name: `${title || 'Song'} - ${resolvedTheme}`,
    theme: resolvedTheme,
    aspectRatio: targetAspectRatio,
    url: `/data/backgrounds/user_${userId}/${filename}`,
    path: targetFilePath,
    size: stat.size,
    prompt: prompt || resolvedTheme,
    model: 'procedural-scenic-v2',
    isProcedural: true,
    isFallback: true,
    createdAt: Date.now()
  };
}

/**
 * Generate 1 to 2 background images for a song
 * Supports interactive procedural confirmation and AI cooldown awareness
 */
async function generateSongBackgrounds({
  userId, title, artist, lyricsSnippet, mode = 'short', count = 2,
  style = 'realistic', confirmProcedural = false, allowAutoFallback = false
}) {
  if (!title && !artist) {
    throw new Error('Judul lagu atau artis wajib diisi untuk menghasilkan background AI.');
  }

  const cleanCount = Math.max(1, Math.min(2, Number(count) || 2));
  const isShort = mode === 'short' || mode === 'preview';
  const targetSize = isShort ? '1024x1792' : '1792x1024';
  const targetAspectRatio = isShort ? '9:16' : '16:9';

  const perspectives = buildPrompts({ title, artist, lyricsSnippet, count: cleanCount, style, mode });
  const userDir = assetDirForUser('backgrounds', userId);
  const startTime = Date.now();

  // If user explicitly confirmed procedural generation, render directly with 0 quota deducted
  if (confirmProcedural || style === 'procedural') {
    const promises = perspectives.map(async (item, index) => {
      const candidateId = randomUUID().slice(0, 8);
      const filename = `procedural_bg_${Date.now()}_${index + 1}_${candidateId}.jpg`;
      const targetFilePath = path.join(userDir, filename);

      const bg = generateProceduralScenicBackground({
        width: isShort ? 1024 : 1792,
        height: isShort ? 1792 : 1024,
        theme: item.theme,
        style,
        index,
        title,
        artist,
        targetFilePath,
        targetAspectRatio,
        filename,
        userId,
        prompt: item.prompt
      });
      return bg;
    });

    const successful = await Promise.all(promises);
    return {
      success: true,
      isProcedural: true,
      quotaDeducted: false,
      message: 'Visual kustom prosedural berhasil dibuat tanpa memotong kuota.',
      total: cleanCount,
      count: successful.length,
      durationMs: Date.now() - startTime,
      images: successful
    };
  }

  // Pre-flight check: Is AI image generator already in cooldown?
  const cooldownStatus = getAiCooldownStatus();
  if (cooldownStatus.inCooldown && !allowAutoFallback) {
    return {
      status: 'cooldown',
      needsConfirmation: true,
      resetDuration: cooldownStatus.remainingDuration,
      resetEstimateTime: cooldownStatus.resetEstimateTime,
      cooldownUntil: cooldownStatus.cooldownUntil,
      message: 'Kapasitas visual AI sedang mencapai batas cooldown.'
    };
  }

  logger.logInfo('studio', 'image_generation_start', `Generating ${cleanCount} AI backgrounds for "${title}" (${targetAspectRatio})...`, {
    userId,
    details: { title, artist, mode, count: cleanCount, style }
  });

  let fallbackCount = 0;
  let lastFallbackError = '';

  const promises = perspectives.map(async (item, index) => {
    const candidateId = randomUUID().slice(0, 8);
    const filename = `ai_bg_${Date.now()}_${index + 1}_${candidateId}.jpg`;
    const targetFilePath = path.join(userDir, filename);

    try {
      if (index > 0) {
        await new Promise(r => setTimeout(r, index * 300));
      }
      const { b64, model } = await call9RouterImageGeneration(item.prompt, targetSize);
      const imgBuffer = Buffer.from(b64, 'base64');
      fs.writeFileSync(targetFilePath, imgBuffer);

      return {
        id: filename,
        filename: filename,
        name: `${title || 'Song'} - ${item.theme}`,
        theme: item.theme,
        aspectRatio: targetAspectRatio,
        url: `/data/backgrounds/user_${userId}/${filename}`,
        path: targetFilePath,
        size: imgBuffer.length,
        prompt: item.prompt,
        model: model,
        isFallback: false,
        createdAt: Date.now()
      };
    } catch (err) {
      fallbackCount++;
      lastFallbackError = err.message || '';
      const isQuotaErr = err.message && (
        err.message.includes('429') ||
        err.message.toLowerCase().includes('quota') ||
        err.message.toLowerCase().includes('capacity') ||
        err.message.toLowerCase().includes('exhausted') ||
        err.message.toLowerCase().includes('locked')
      );
      if (isQuotaErr) {
        updateAiCooldown(err.message);
        notifyImageQuotaCooldown(err.message);
      }
      logger.logWarn('studio', 'image_candidate_fallback', `Image generation candidate #${index + 1} unavailable (${err.message}), evaluating fallback mode...`);

      if (allowAutoFallback) {
        try {
          const fallbackBg = generateProceduralScenicBackground({
            width: isShort ? 1024 : 1792,
            height: isShort ? 1792 : 1024,
            theme: item.theme,
            style,
            index,
            title,
            artist,
            targetFilePath,
            targetAspectRatio,
            filename,
            userId,
            prompt: item.prompt
          });
          return fallbackBg;
        } catch (fallbackErr) {
          logger.logError('studio', 'image_candidate_failed', `Failed generating fallback candidate #${index + 1}: ${fallbackErr.message}`);
          return { error: fallbackErr.message, index };
        }
      } else {
        return { error: err.message, isCooldown: isQuotaErr };
      }
    }
  });

  const results = await Promise.all(promises);

  // If interactive mode and all candidates failed due to cooldown, return confirmation payload
  if (!allowAutoFallback && fallbackCount >= perspectives.length) {
    const cd = getAiCooldownStatus();
    return {
      status: 'cooldown',
      needsConfirmation: true,
      resetDuration: cd.remainingDuration || parseResetTime(lastFallbackError),
      resetEstimateTime: cd.resetEstimateTime || '',
      cooldownUntil: cd.cooldownUntil || 0,
      message: 'Kapasitas visual AI sedang mencapai batas cooldown.'
    };
  }

  const successful = results.filter(r => !r.error);

  if (successful.length === 0) {
    const firstErr = results.find(r => r.error)?.error || 'Gagal menghasilkan background gambar.';
    throw new Error(firstErr);
  }

  const durationMs = Date.now() - startTime;
  const hasFallback = fallbackCount > 0;
  const resetDuration = hasFallback ? parseResetTime(lastFallbackError) : null;
  const cooldownNotice = hasFallback
    ? `Kapasitas visual AI sedang mencapai batas cooldown (estimasi reset dalam ${resetDuration}). Menggunakan visual latar pemandangan prosedural yang selaras mood lagu.`
    : null;

  logger.logSuccess('studio', 'image_generation_complete', `Generated ${successful.length}/${cleanCount} backgrounds in ${(durationMs / 1000).toFixed(1)}s (fallback: ${hasFallback})`, {
    userId,
    details: { successful: successful.length, count: cleanCount, durationMs, hasFallback, resetDuration }
  });

  return {
    success: true,
    total: cleanCount,
    count: successful.length,
    durationMs: durationMs,
    isFallback: hasFallback,
    resetDuration,
    cooldownNotice,
    images: successful
  };
}

/**
 * List existing generated/uploaded backgrounds for a user
 */
function listBackgrounds(userId, limit = 30) {
  const userDir = assetDirForUser('backgrounds', userId);
  if (!fs.existsSync(userDir)) return [];

  const files = fs.readdirSync(userDir)
    .filter(f => ['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(f).toLowerCase()))
    .map(filename => {
      const filePath = path.join(userDir, filename);
      try {
        const stat = fs.statSync(filePath);
        return {
          id: filename,
          filename: filename,
          name: filename,
          url: `/data/backgrounds/user_${userId}/${filename}`,
          path: filePath,
          size: stat.size,
          createdAt: stat.mtimeMs
        };
      } catch (_) { return null; }
    })
    .filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);

  return files;
}

/**
 * Delete a user's generated/uploaded background
 */
function deleteBackground(userId, filename) {
  const safeFilename = path.basename(filename);
  const userDir = assetDirForUser('backgrounds', userId);
  const targetPath = path.join(userDir, safeFilename);

  if (fs.existsSync(targetPath)) {
    fs.unlinkSync(targetPath);
    return true;
  }
  return false;
}

module.exports = {
  buildPrompts,
  generateSongBackgrounds,
  generateProceduralScenicBackground,
  listBackgrounds,
  deleteBackground,
  getAiCooldownStatus,
  updateAiCooldown
};
