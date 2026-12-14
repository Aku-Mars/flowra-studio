const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const { getFFmpegPath, getFFprobePath } = require('./render');
const { DATA_DIR, FONTS_DIR, ensureDataDir } = require('./asset-paths');

const PROBE_TIMEOUT = 30000;

function getFontPath() {
  const dejavuPath = path.join(FONTS_DIR, 'DejaVuSans-Bold.ttf');
  if (fs.existsSync(dejavuPath)) {
    return dejavuPath.replace(/\\/g, '/');
  }
  const fontPath = path.join(FONTS_DIR, 'Arial.ttf');
  if (fs.existsSync(fontPath)) {
    return fontPath.replace(/\\/g, '/');
  }
  throw new Error('Font DejaVuSans-Bold.ttf / Arial.ttf tidak ditemukan di direktori data/fonts/. Silakan tambahkan file font tersebut terlebih dahulu agar teks dapat dirender dengan benar.');
}

function escapeDrawtextPath(value) {
  return String(value)
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'");
}

function getFontConfigDir() {
  return FONTS_DIR.replace(/\\/g, '/');
}

function getVideoDimensions(videoPath) {
  return new Promise((resolve, reject) => {
    const args = ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', videoPath];
    const proc = spawn(getFFprobePath(), args);
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { proc.kill(); reject(new Error('ffprobe timeout')); }, PROBE_TIMEOUT);
    proc.stdout.on('data', d => stdout += d);
    proc.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`ffprobe gagal membaca dimensi video${stderr ? `: ${stderr.trim()}` : ''}`));
      let data;
      try { data = JSON.parse(stdout); } catch (_) { return reject(new Error('ffprobe mengembalikan data dimensi yang tidak valid')); }
      const s = data.streams?.[0];
      if (s) resolve({ width: s.width, height: s.height });
      else reject(new Error('Tidak ada video stream'));
    });
    proc.on('error', (e) => { clearTimeout(timer); reject(new Error(`Tidak dapat menjalankan ffprobe (${getFFprobePath()}): ${e.message}`)); });
  });
}

function detectBlackBars(videoPath, origDims) {
  return new Promise((resolve) => {
    if (!origDims || !origDims.width || !origDims.height) return resolve(null);
    const ffmpeg = getFFmpegPath();
    const args = [
      '-ss', '00:00:01',
      '-i', videoPath,
      '-t', '2',
      '-vf', 'cropdetect=16:2:0',
      '-f', 'null',
      '-'
    ];
    const proc = spawn(ffmpeg, args);
    let stderr = '';
    const timer = setTimeout(() => {
      try { proc.kill(); } catch (_) {}
      resolve(null);
    }, 10000);

    proc.stderr.on('data', d => { stderr += d; });
    proc.on('close', () => {
      clearTimeout(timer);
      const matches = [...stderr.matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)];
      if (matches.length > 0) {
        let minX = origDims.width;
        let minY = origDims.height;
        let maxX = 0;
        let maxY = 0;

        for (const m of matches) {
          const mw = parseInt(m[1], 10);
          const mh = parseInt(m[2], 10);
          const mx = parseInt(m[3], 10);
          const my = parseInt(m[4], 10);
          if (mw > 0 && mh > 0) {
            minX = Math.min(minX, mx);
            minY = Math.min(minY, my);
            maxX = Math.max(maxX, mx + mw);
            maxY = Math.max(maxY, my + mh);
          }
        }

        minX = Math.max(0, Math.min(origDims.width, minX));
        minY = Math.max(0, Math.min(origDims.height, minY));
        maxX = Math.max(minX, Math.min(origDims.width, maxX));
        maxY = Math.max(minY, Math.min(origDims.height, maxY));

        let w = maxX - minX;
        let h = maxY - minY;
        let x = minX;
        let y = minY;

        const minBarH = Math.max(20, Math.round(origDims.height * 0.05));
        const minBarW = Math.max(20, Math.round(origDims.width * 0.08));

        const hasTopBottomBars = (origDims.height - h) >= minBarH;
        let hasLeftRightBars = (origDims.width - w) >= minBarW;

        // Jika video letterbox (lebar penuh tapi ada bar atas/bawah), larang crop horizontal
        // kecuali bar samping benar-benar masif (> 20% dimensi lebar / windowbox)
        if (hasTopBottomBars && (origDims.width - w) < origDims.width * 0.20) {
          hasLeftRightBars = false;
          w = origDims.width;
          x = 0;
        }

        // Jika rasio video sudah vertikal (tinggi >= lebar), hindari false positive crop sisi gelap (lirik/vignette)
        // hanya crop jika bar pilar samping sangat tebal (>= 15% lebar)
        if (origDims.height >= origDims.width && (origDims.width - w) < origDims.width * 0.15) {
          hasLeftRightBars = false;
          w = origDims.width;
          x = 0;
        }

        if (hasTopBottomBars || hasLeftRightBars) {
          const evenW = Math.floor(w / 2) * 2;
          const evenH = Math.floor(h / 2) * 2;
          const evenX = Math.floor(x / 2) * 2;
          const evenY = Math.floor(y / 2) * 2;
          if (evenW >= 120 && evenH >= 120 && evenW <= origDims.width && evenH <= origDims.height) {
            return resolve({
              w: evenW,
              h: evenH,
              x: evenX,
              y: evenY,
              filter: `crop=${evenW}:${evenH}:${evenX}:${evenY}`
            });
          }
        }
      }
      resolve(null);
    });
    proc.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}

async function getVideoFPS(videoPath) {
  return new Promise((resolve, reject) => {
    const args = ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate', '-of', 'json', videoPath];
    const proc = spawn(getFFprobePath(), args);
    let stdout = '';
    const timer = setTimeout(() => { proc.kill(); reject(new Error('ffprobe fps timeout')); }, PROBE_TIMEOUT);
    proc.stdout.on('data', d => stdout += d);
    proc.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error('ffprobe fps gagal'));
      let data;
      try { data = JSON.parse(stdout); } catch (_) { return reject(new Error('ffprobe mengembalikan data FPS yang tidak valid')); }
      const r = data.streams?.[0]?.r_frame_rate || '30/1';
      const [num, den] = r.split('/').map(Number);
      resolve(num / (den || 1));
    });
    proc.on('error', (e) => { clearTimeout(timer); reject(new Error(`Tidak dapat menjalankan ffprobe (${getFFprobePath()}): ${e.message}`)); });
  });
}

async function getVideoDuration(videoPath) {
  return new Promise((resolve, reject) => {
    const args = ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', videoPath];
    const proc = spawn(getFFprobePath(), args);
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { proc.kill(); reject(new Error('ffprobe duration timeout')); }, PROBE_TIMEOUT);
    proc.stdout.on('data', d => stdout += d);
    proc.stderr.on('data', d => stderr += d);
    proc.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`ffprobe duration gagal${stderr.trim() ? `: ${stderr.trim().slice(-500)}` : ''}`));
      let data;
      try { data = JSON.parse(stdout); } catch (_) { return reject(new Error('ffprobe mengembalikan durasi yang tidak valid')); }
      const duration = parseFloat(data.format?.duration || 0);
      if (!Number.isFinite(duration) || duration <= 0) return reject(new Error('Durasi video tidak valid atau 0 detik'));
      resolve(duration);
    });
    proc.on('error', (e) => { clearTimeout(timer); reject(new Error(`Tidak dapat menjalankan ffprobe (${getFFprobePath()}): ${e.message}`)); });
  });
}

function hasAudioTrack(videoPath) {
  return new Promise((resolve) => {
    const args = ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=index', '-of', 'csv=p=0', videoPath];
      const proc = spawn(getFFprobePath(), args);
    let stdout = '';
    proc.stdout.on('data', d => stdout += d);
    proc.on('close', code => {
      resolve(code === 0 && stdout.trim().length > 0);
    });
    proc.on('error', () => resolve(false));
  });
}

let _verifiedEncoder = null;
function detectGpuEncoder() {
  if (_verifiedEncoder) return Promise.resolve(_verifiedEncoder);
  return new Promise((resolve) => {
    try {
      const proc = spawn(getFFmpegPath(), ['-encoders']);
      let stdout = '';
      proc.stdout.on('data', d => stdout += d);
      proc.on('close', () => {
        let candidate = 'libx264';
        if (stdout.includes('h264_nvenc')) candidate = 'h264_nvenc';
        else if (stdout.includes('h264_amf')) candidate = 'h264_amf';
        else if (stdout.includes('h264_qsv')) candidate = 'h264_qsv';

        if (candidate === 'libx264') {
          _verifiedEncoder = 'libx264';
          return resolve('libx264');
        }

        const testArgs = ['-f', 'lavfi', '-i', 'nullsrc=s=64x64:d=0.05', '-c:v', candidate, '-f', 'null', '-'];
        const testProc = spawn(getFFmpegPath(), testArgs);
        testProc.on('close', (code) => {
          if (code === 0) {
            _verifiedEncoder = candidate;
            resolve(candidate);
          } else {
            _verifiedEncoder = 'libx264';
            resolve('libx264');
          }
        });
        testProc.on('error', () => {
          _verifiedEncoder = 'libx264';
          resolve('libx264');
        });
      });
      proc.on('error', () => {
        _verifiedEncoder = 'libx264';
        resolve('libx264');
      });
    } catch (e) {
      _verifiedEncoder = 'libx264';
      resolve('libx264');
    }
  });
}

function sanitizeOverlayText(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let cleaned = raw.normalize('NFKC');
  cleaned = cleaned.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D]/gu, '');
  cleaned = cleaned.replace(/[^\p{L}\p{N}\p{Extended_Pictographic}\p{So}\p{Mn}\s.,!?@#$%&()\-_+=/'"’“”❤]/gu, '');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return cleaned;
}

function sanitizeCreditAuthor(rawAuthor, fallbackHandle = '') {
  if (!rawAuthor || typeof rawAuthor !== 'string') {
    return fallbackHandle ? String(fallbackHandle).replace(/^@/, '').trim() : '';
  }
  let cleaned = rawAuthor.normalize('NFKD');
  cleaned = cleaned.replace(/\p{Extended_Pictographic}/gu, '');
  cleaned = cleaned.replace(/[\u200B-\u200D\uFE0E\uFE0F]/gu, '');
  cleaned = cleaned.replace(/[^\p{L}\p{N}\s._\-]/gu, '');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length < 2) {
    if (fallbackHandle) return String(fallbackHandle).replace(/^@/, '').trim();
  }
  return cleaned || (fallbackHandle ? String(fallbackHandle).replace(/^@/, '').trim() : '');
}

function escapeDrawtext(s) {
  return String(s)
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/%/g, '\\%')
    .replace(/'/g, "\u2019");
}

function wrapLongText(text, maxLen = 24) {
  const words = String(text || '').trim().split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    let rest = w;
    while (rest.length > maxLen) {
      if (cur) {
        lines.push(cur);
        cur = '';
      }
      lines.push(rest.slice(0, maxLen));
      rest = rest.slice(maxLen);
    }
    if (!rest) continue;
    if (!cur) {
      cur = rest;
    } else if ((cur + ' ' + rest).length <= maxLen) {
      cur += ' ' + rest;
    } else {
      lines.push(cur);
      cur = rest;
    }
  }
  if (cur) lines.push(cur);
  return lines.join('\n');
}

function calcOverlayXY(wmW, wmH, position, margin, canvasW, canvasH) {
  switch (position) {
    case 'topleft': return { x: margin, y: margin };
    case 'topcenter': return { x: Math.round((canvasW - wmW) / 2), y: margin };
    case 'topright': return { x: canvasW - wmW - margin, y: margin };
    case 'centerleft': return { x: margin, y: Math.round((canvasH - wmH) / 2) };
    case 'center': return { x: Math.round((canvasW - wmW) / 2), y: Math.round((canvasH - wmH) / 2) };
    case 'centerright': return { x: canvasW - wmW - margin, y: Math.round((canvasH - wmH) / 2) };
    case 'bottomleft': return { x: margin, y: canvasH - wmH - margin };
    case 'bottomcenter': return { x: Math.round((canvasW - wmW) / 2), y: canvasH - wmH - margin };
    case 'bottomright': return { x: canvasW - wmW - margin, y: canvasH - wmH - margin };
    default: return { x: canvasW - wmW - margin, y: margin };
  }
}

function getAudioSpeechBounds(audioPath, totalDur) {
  return new Promise((resolve) => {
    if (!audioPath || !fs.existsSync(audioPath) || !totalDur || totalDur <= 0) {
      return resolve({ start: 0, end: totalDur || 5 });
    }
    const ffmpeg = getFFmpegPath();
    const args = ['-v', 'error', '-i', audioPath, '-af', 'silencedetect=noise=-35dB:d=0.03', '-f', 'null', '-'];
    const proc = spawn(ffmpeg, args);
    let output = '';
    const timer = setTimeout(() => {
      try { proc.kill(); } catch (_) {}
      resolve({ start: 0, end: totalDur });
    }, 4000);

    proc.stdout.on('data', d => output += d);
    proc.stderr.on('data', d => output += d);
    proc.on('close', () => {
      clearTimeout(timer);
      let start = 0;
      let end = totalDur;
      const lines = output.split(/[\r\n]+/);
      for (const line of lines) {
        const mStart = line.match(/silence_start:\s*([0-9.]+)/);
        const mEnd = line.match(/silence_end:\s*([0-9.]+)/);
        if (mStart) {
          const val = parseFloat(mStart[1]);
          // Trailing silence biasanya terjadi di bagian akhir (> 50% dari durasi audio)
          if (val > totalDur * 0.5) {
            end = Math.min(end, val);
          }
        }
        if (mEnd) {
          const val = parseFloat(mEnd[1]);
          // Lead-in silence di awal audio (< 35% dari durasi audio)
          if (val < totalDur * 0.35 && start === 0) {
            start = val;
          }
        }
      }
      // Validasi: pastikan durasi bicara aktif minimal 0.4s
      if (end - start < 0.4) {
        start = 0;
        end = totalDur;
      }
      resolve({ start, end });
    });
    proc.on('error', () => {
      clearTimeout(timer);
      resolve({ start: 0, end: totalDur });
    });
  });
}

async function processShorts(inputPath, author, outputPath, opts = {}) {
  if (!fs.existsSync(inputPath)) throw new Error('File tidak ditemukan: ' + inputPath);

  const tempFilesToClean = [];
  const cleanupTempFiles = () => {
    for (const f of tempFilesToClean) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {}
    }
  };

  const emit = opts.onProgress || (() => {});

  emit({ pct: 5, msg: 'Mendapatkan dimensi video...' });
  const dims = await getVideoDimensions(inputPath);
  const canvasW = 1080;
  const canvasH = 1920;

  emit({ pct: 8, msg: 'Mendeteksi bar hitam / letterbox...' });
  let cropInfo = null;
  try {
    cropInfo = await detectBlackBars(inputPath, dims);
    if (cropInfo) {
      console.log(`[shorts-processor] Deteksi bar hitam: ${cropInfo.filter} (Konten: ${cropInfo.w}x${cropInfo.h})`);
    }
  } catch (_) {}

  const effectiveDims = cropInfo ? { width: cropInfo.w, height: cropInfo.h } : dims;
  const ar = effectiveDims.width / (effectiveDims.height || 1);
  const isLandscape = ar >= 1.25;
  const isPortrait = ar <= 0.82;
  const isSquareOrNear = !isLandscape && !isPortrait;

  const fontFile = getFontPath();
  const fontFilterPath = escapeDrawtextPath(fontFile);
  const cleanAuthor = sanitizeCreditAuthor(author, opts.authorHandle);
  const hasAuthor = Boolean(cleanAuthor && cleanAuthor.toLowerCase() !== 'unknown');
  const creditText = hasAuthor ? 'SC @' + cleanAuthor : '';
  const fontSize = isPortrait ? 26 : Math.round(canvasW * 0.028);

  const overlayPos = opts.overlayPos;
  const overlayType = opts.overlayType || 'text';
  let hasOverlayText = Boolean(overlayPos && overlayType === 'text' && opts.overlayText && opts.overlayText.trim());
  let overlayImgPath = opts.overlayImg;
  if (overlayImgPath && !path.isAbsolute(overlayImgPath)) {
    const candidateWatermark = path.join(DATA_DIR, 'watermarks', path.basename(overlayImgPath));
    if (fs.existsSync(candidateWatermark)) {
      overlayImgPath = candidateWatermark;
      opts.overlayImg = candidateWatermark;
    }
  }
  let hasOverlayImg = Boolean(overlayPos && overlayType === 'image' && overlayImgPath && fs.existsSync(overlayImgPath));

  // [EMOJI & TEXT FIX] Render teks banner via script Python Pillow + NotoColorEmoji
  // Menghilangkan kotak-kotak (tofu glyph missing) dan menampilkan emoji asli berwarna!
  if (hasOverlayText) {
    try {
      const bannerScript = path.join(__dirname, 'render-text-banner.py');
      if (fs.existsSync(bannerScript)) {
        const tempBannerPath = path.join(DATA_DIR, 'temp', `banner_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`);
        ensureDataDir('temp');
        const res = spawnSync('python3', [bannerScript, opts.overlayText.trim(), tempBannerPath], { timeout: 10000 });
        if (res.status === 0 && fs.existsSync(tempBannerPath)) {
          tempFilesToClean.push(tempBannerPath);
          opts.overlayImg = tempBannerPath;
          hasOverlayImg = true;
          hasOverlayText = false;
        }
      }
    } catch (e) {
      console.warn('[shorts-processor] Gagal render text banner via python:', e.message);
    }
  }

  const isHeader = overlayPos === 'header';
  const isFooter = overlayPos === 'footer';
  const hasHeaderOverlay = isHeader && (hasOverlayText || hasOverlayImg);
  const hasFooterOverlay = isFooter && (hasOverlayText || hasOverlayImg);
  const rawTopBoxText = (opts.topBoxText || opts.top_box_text || '').trim();
  const hasTopBox = Boolean(rawTopBoxText);

  emit({ pct: 10, msg: 'Menghitung layout adaptif...' });

  let overlayW, overlayH, videoTopY, videoBotY, leftGap;
  let drawWhiteFrame = false;

  if (isLandscape) {
    overlayW = Math.round(canvasW * 0.90);
    overlayH = Math.round(overlayW / ar);
    if (overlayH > canvasH * 0.90) {
      overlayH = Math.round(canvasH * 0.90);
      overlayW = Math.round(overlayH * ar);
    }
  } else if (isPortrait) {
    if (!hasHeaderOverlay && !hasFooterOverlay && !hasTopBox) {
      // Video vertikal murni tanpa overlay: full-screen 1080x1920 bersih tanpa bar blur samping
      overlayW = canvasW;
      overlayH = canvasH;
    } else {
      // Video vertikal DENGAN Header atau Footer:
      // Diperbesar sedikit: targetH 72% dari tinggi kanvas (~1382px)
      let targetH = Math.round(canvasH * 0.72);
      let targetW = Math.round(targetH * ar);
      if (targetW > Math.round(canvasW * 0.92)) {
        targetW = Math.round(canvasW * 0.92);
        targetH = Math.round(targetW / ar);
      }
      overlayW = targetW;
      overlayH = targetH;
    }
  } else {
    // Square / 1:1 / 4:5
    let maxAvailH = (hasHeaderOverlay || hasFooterOverlay)
      ? Math.round(canvasH * 0.70)
      : Math.round(canvasH * 0.85);
    let targetW = Math.round(canvasW * 0.92);
    let targetH = Math.round(targetW / ar);
    if (targetH > maxAvailH) {
      targetH = maxAvailH;
      targetW = Math.round(targetH * ar);
    }
    overlayW = targetW;
    overlayH = targetH;
  }

  // Border putih untuk semua video yang tidak full-bleed (portrait ber-overlay, landscape, square)
  drawWhiteFrame = !(overlayW === canvasW && overlayH === canvasH);

  // WAJIB INVARIANT: Video konten selalu berada tepat di tengah kanvas vertikal (Center Y = 960)!
  videoTopY = (overlayW === canvasW && overlayH === canvasH) ? 0 : Math.round((canvasH - overlayH) / 2);
  videoBotY = videoTopY + overlayH;
  leftGap = Math.round((canvasW - overlayW) / 2);

  let topBoxImgPath = null;
  const topBoxH = parseInt(opts.topBoxHeight || opts.top_box_height, 10) || 140;
  const borderW = overlayW + 8;

  if (hasTopBox && drawWhiteFrame) {
    try {
      const topBoxScript = path.join(__dirname, 'render-top-box.py');
      if (fs.existsSync(topBoxScript)) {
        const tempTopBoxPath = path.join(DATA_DIR, 'temp', `topbox_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`);
        ensureDataDir('temp');
        const res = spawnSync('python3', [topBoxScript, rawTopBoxText, tempTopBoxPath, String(borderW), String(topBoxH)], { timeout: 10000 });
        if (res.status === 0 && fs.existsSync(tempTopBoxPath)) {
          tempFilesToClean.push(tempTopBoxPath);
          topBoxImgPath = tempTopBoxPath;
        } else {
          console.warn('[shorts-processor] render-top-box.py status:', res.status, res.stderr ? res.stderr.toString() : '');
        }
      }
    } catch (e) {
      console.warn('[shorts-processor] Gagal render top white box:', e.message);
    }
  }

  emit({ pct: 15, msg: 'Menyiapkan filter...' });

  const hookDuration = opts.hookDuration || 5;
  const hasHook = Boolean(opts.hookText && opts.hookText.trim());
  const hookWords = hasHook ? opts.hookText.trim().split(/\s+/).filter(Boolean) : [];
  const hasValidHook = hasHook && hookWords.length > 0;
  const hasHookAudio = hasValidHook && opts.hookAudioPath && fs.existsSync(opts.hookAudioPath);
  const creditEscaped = escapeDrawtext(creditText);

  let speechBounds = null;
  if (hasHookAudio) {
    try {
      speechBounds = await getAudioSpeechBounds(opts.hookAudioPath, hookDuration);
    } catch (_) {}
  }

  const hasOrigAudio = await hasAudioTrack(inputPath);
  const hasWatermark = opts.watermarkPath && fs.existsSync(opts.watermarkPath);

  let nextIdx = 1;
  const hookAudioIdx = hasHookAudio ? nextIdx++ : -1;
  const wmInputIdx = hasWatermark ? nextIdx++ : -1;
  const overlayImgInputIdx = hasOverlayImg ? nextIdx++ : -1;
  const topBoxInputIdx = (hasTopBox && topBoxImgPath) ? nextIdx++ : -1;

  const hookDurPad = parseFloat(hookDuration.toFixed(3));

  emit({ pct: 20, msg: 'Membangun filter_complex...' });

  const wmSizePct = opts.wmSize || 25;
  const wmPosition = opts.wmPosition || 'topright';
  const wmMargin = opts.wmMargin || 20;
  const wmOpacity = opts.wmOpacity != null ? opts.wmOpacity : 80;

  const parts = [];

  if (overlayW === canvasW && overlayH === canvasH && videoTopY === 0) {
    // Video vertikal full screen tanpa frame samping
    if (cropInfo) {
      parts.push(`[0:v]${cropInfo.filter},scale=${canvasW}:${canvasH}:force_original_aspect_ratio=increase,crop=${canvasW}:${canvasH}[base]`);
    } else {
      parts.push(`[0:v]scale=${canvasW}:${canvasH}:force_original_aspect_ratio=increase,crop=${canvasW}:${canvasH}[base]`);
    }
  } else {
    if (cropInfo) {
      parts.push(`[0:v]${cropInfo.filter},split=2[cropped_bg][cropped_fg]`);
      parts.push(`[cropped_bg]scale=${canvasW}:${canvasH}:force_original_aspect_ratio=increase,crop=${canvasW}:${canvasH},boxblur=25:5,eq=brightness=-0.08:contrast=1.05[bg]`);
      parts.push(`[cropped_fg]scale=${overlayW}:${overlayH}:force_original_aspect_ratio=decrease[fg]`);
    } else {
      parts.push(`[0:v]scale=${canvasW}:${canvasH}:force_original_aspect_ratio=increase,crop=${canvasW}:${canvasH},boxblur=25:5,eq=brightness=-0.08:contrast=1.05[bg]`);
      parts.push(`[0:v]scale=${overlayW}:${overlayH}:force_original_aspect_ratio=decrease[fg]`);
    }
    parts.push(`[bg][fg]overlay=(W-w)/2:${videoTopY}[base]`);
  }

  if (drawWhiteFrame) {
    parts.push(`[base]drawbox=x=${leftGap - 4}:y=${videoTopY - 4}:w=${borderW}:h=4:color=white:t=fill[tb]`);
    parts.push(`[tb]drawbox=x=${leftGap - 4}:y=${videoBotY}:w=${borderW}:h=4:color=white:t=fill[bb]`);
    parts.push(`[bb]drawbox=x=${leftGap - 4}:y=${videoTopY}:w=4:h=${overlayH}:color=white:t=fill[lb]`);
    parts.push(`[lb]drawbox=x=${canvasW - leftGap}:y=${videoTopY}:w=4:h=${overlayH}:color=white:t=fill[frame_out]`);
  } else {
    parts.push(`[base]null[frame_out]`);
  }

  let filterLabel = 'frame_out';

  if (topBoxInputIdx !== -1) {
    const boxY = videoTopY - topBoxH - 4;
    parts.push(`[${filterLabel}][${topBoxInputIdx}:v]overlay=x=${leftGap - 4}:y=${boxY}:shortest=1[vid_topbox]`);
    filterLabel = 'vid_topbox';
  }

  if (hasWatermark) {
    emit({ pct: 30, msg: 'Menambahkan watermark...' });
    const wmTargetW = Math.round(canvasW * (wmSizePct / 100));
    const wmTargetH = Math.round(wmTargetW * 0.5625);

    parts.push(`[${wmInputIdx}:v]scale=w=${wmTargetW}:h=${wmTargetH}:force_original_aspect_ratio=decrease,format=rgba,colorchannelmixer=aa=${(wmOpacity/100).toFixed(2)}[wm_alpha]`);

    const xy = calcOverlayXY(wmTargetW, wmTargetH, wmPosition, wmMargin, canvasW, canvasH);
    parts.push(`[${filterLabel}][wm_alpha]overlay=x=${xy.x}:y=${xy.y}:format=auto[vid_wm]`);
    filterLabel = 'vid_wm';
  }

  // ===== Header / Footer Overlay Banner (Text or Image with Entrance Animation) =====
  if (hasOverlayText || hasOverlayImg) {
    let overlayTargetY;
    if (isHeader) {
      if (videoTopY > 140) {
        overlayTargetY = Math.max(140, Math.min(Math.round(videoTopY * 0.52), videoTopY - 70));
      } else {
        overlayTargetY = Math.round(canvasH * 0.07);
      }
    } else {
      // Footer: berikan jarak lega antara video/SC dan elemen footer/Subscribe
      if (isPortrait) {
        overlayTargetY = hasAuthor ? Math.min(canvasH - 115, videoBotY + 154) : Math.round((videoBotY + canvasH) / 2);
      } else if (isLandscape) {
        overlayTargetY = videoBotY + (hasAuthor ? 230 : 170);
      } else {
        overlayTargetY = videoBotY + (hasAuthor ? 185 : 140);
      }
    }
    const animFade = opts.overlayAnim !== 'none';

    if (hasOverlayText) {
      const cleanText = sanitizeOverlayText(opts.overlayText);
      if (cleanText) {
        const wrappedText = wrapLongText(cleanText, 32);
        const baseFontSize = Math.round(canvasW * 0.05);
        const ovFontSize = cleanText.length > 30
          ? Math.max(34, Math.round(baseFontSize * 0.85))
          : baseFontSize;

        const escapedText = escapeDrawtext(wrappedText);
        const animAlphaExpr = animFade ? `alpha='if(lt(t,0.8),t/0.8,1)'` : 'alpha=1';

        parts.push(
          `[${filterLabel}]drawtext=fontfile='${fontFilterPath}':text='${escapedText}':fontsize=${ovFontSize}:` +
          `fontcolor=white:line_spacing=8:borderw=5:bordercolor=black:` +
          `shadowcolor=black@0.6:shadowx=2:shadowy=2:x=(w-text_w)/2:y=${overlayTargetY}-(text_h/2):${animAlphaExpr}[vid_overlay]`
        );
        filterLabel = 'vid_overlay';
      }
    } else if (hasOverlayImg) {
      let defaultScale = isLandscape ? 0.60 : isPortrait ? 0.40 : 0.50;
      const ovScaleRatio = opts.overlayScale ? parseFloat(opts.overlayScale) : defaultScale;
      const ovTargetW = Math.round(canvasW * Math.min(0.90, Math.max(0.20, ovScaleRatio)));
      const ovAnimFilter = animFade ? `,fade=t=in:st=0:d=0.8:alpha=1` : '';
      parts.push(`[${overlayImgInputIdx}:v]scale=${ovTargetW}:-1:force_original_aspect_ratio=decrease,format=rgba${ovAnimFilter}[ov_img_ready]`);
      parts.push(`[${filterLabel}][ov_img_ready]overlay=x=(W-w)/2:y=${overlayTargetY}-(h/2):format=auto:shortest=1[vid_overlay]`);
      filterLabel = 'vid_overlay';
    }
  }

  const creditY = isPortrait ? (videoBotY + 16) : (videoBotY + 22);
  const hookFontSize = Math.round(canvasW * 0.072);

  // Hook text muncul bergantian 1 kata per waktu (TikTok / Shorts Punchy Style)
  // Sinkronisasi audio-visual presisi tinggi: bobot fonetik tiap kata, jeda napas/tanda baca,
  // deteksi batas suara aktif (silencedetect), dan lead antisipasi mata (-50ms)
  const appendHookWordFilters = (startInputLabel, totalDur) => {
    const dur = parseFloat(totalDur.toFixed(3));
    let curInput = startInputLabel;

    const weights = hookWords.map(w => {
      const clean = w.replace(/[^\p{L}\p{N}]/gu, '');
      let weight = Math.max(2.5, clean.length);
      if (/[,;]$/.test(w)) weight += 2.0;
      else if (/[.!?]$/.test(w)) weight += 3.0;
      return weight;
    });
    const totalWeight = weights.reduce((acc, w) => acc + w, 0);

    const sStart = speechBounds ? Math.max(0, speechBounds.start) : 0;
    const sEnd = speechBounds ? Math.min(dur, Math.max(sStart + 0.4, speechBounds.end)) : dur;
    const activeDur = sEnd - sStart;
    const ANTICIPATION_LEAD = 0.05;

    let accumulatedDur = 0;
    const timings = hookWords.map((word, idx) => {
      const wDur = (weights[idx] / totalWeight) * activeDur;
      const rawStart = sStart + accumulatedDur;
      accumulatedDur += wDur;
      const rawEnd = (idx === hookWords.length - 1) ? dur : sStart + accumulatedDur;

      const tStart = idx === 0 ? 0 : Math.max(0, parseFloat((rawStart - ANTICIPATION_LEAD).toFixed(3)));
      const tEnd = (idx === hookWords.length - 1) ? dur : Math.max(tStart + 0.08, parseFloat((rawEnd - ANTICIPATION_LEAD).toFixed(3)));

      return { word, tStart, tEnd };
    });

    timings.forEach(({ word, tStart, tEnd }, idx) => {
      const nextLabel = (idx === hookWords.length - 1) ? 'hook_out' : `hook_w${idx}`;
      const wordFontSize = word.length > 10 ? Math.max(42, Math.round(hookFontSize * (10 / word.length))) : hookFontSize;
      const escapedWord = escapeDrawtext(word);

      parts.push(`[${curInput}]drawtext=fontfile='${fontFilterPath}':text='${escapedWord}':fontsize=${wordFontSize}:fontcolor=white:borderw=5:bordercolor=black:shadowcolor=black@0.9:shadowx=4:shadowy=4:x=(w-text_w)/2:y=(h-text_h)/2:fix_bounds=1:enable='between(t,${tStart},${tEnd})'[${nextLabel}]`);
      curInput = nextLabel;
    });
  };

  if (hasValidHook && hasHookAudio) {
    parts.push(`[${filterLabel}]setpts=PTS-STARTPTS,tpad=start_duration=${hookDurPad}:start_mode=clone[hook_padded]`);
    appendHookWordFilters('hook_padded', hookDurPad);
    if (hasAuthor) parts.push(`[hook_out]drawtext=text='${creditEscaped}':fontsize=${fontSize}:fontcolor=white:shadowcolor=black:shadowx=2:shadowy=2:x=(w-text_w)/2:y=${creditY}:fontfile='${fontFilterPath}'[out]`);
    else parts.push('[hook_out]null[out]');
  } else if (hasValidHook) {
    appendHookWordFilters(filterLabel, hookDuration);
    if (hasAuthor) parts.push(`[hook_out]drawtext=text='${creditEscaped}':fontsize=${fontSize}:fontcolor=white:shadowcolor=black:shadowx=2:shadowy=2:x=(w-text_w)/2:y=${creditY}:fontfile='${fontFilterPath}'[out]`);
    else parts.push('[hook_out]null[out]');
  } else {
    if (hasAuthor) parts.push(`[${filterLabel}]drawtext=text='${creditEscaped}':fontsize=${fontSize}:fontcolor=white:shadowcolor=black:shadowx=2:shadowy=2:x=(w-text_w)/2:y=${creditY}:fontfile='${fontFilterPath}'[out]`);
    else parts.push(`[${filterLabel}]null[out]`);
  }

  if (hasHook && hasHookAudio) {
    if (hasOrigAudio) {
      // Audio timeline sequential: [0..hookDuration] = suara hook (TTS) selama video freeze di frame 0, lalu suara video asli berjalan sinkron saat video bergerak
      parts.push(`[1:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,atrim=duration=${hookDurPad},apad,atrim=duration=${hookDurPad},asetpts=PTS-STARTPTS[hooka]`);
      parts.push(`[0:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS[corea]`);
      parts.push(`[hooka][corea]concat=n=2:v=0:a=1,asetpts=PTS-STARTPTS[audio]`);
    } else {
      parts.push(`[1:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS[audio]`);
    }
  } else if (hasHookAudio) {
    if (hasOrigAudio) {
       parts.push(`[1:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS[hooka]`);
       parts.push(`[0:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS[corea]`);
       parts.push(`[hooka][corea]concat=n=2:v=0:a=1,asetpts=PTS-STARTPTS[audio]`);
    } else {
      parts.push(`[1:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS[audio]`);
    }
  }

  const filterComplex = parts.join(';');

  emit({ pct: 40, msg: 'Mendeteksi GPU encoder...' });
  const detectedEncoder = await detectGpuEncoder();
  const videoDuration = opts._duration || (await getVideoDuration(inputPath));

  const runFfmpeg = (encoder) => {
    const args = ['-err_detect', 'ignore_err', '-max_error_rate', '1.0'];
    // Trim durasi sumber jika ada batas (misal: mode short ≤59 detik)
    if (opts.maxDuration && opts.maxDuration > 0) {
      args.push('-t', String(opts.maxDuration));
    }
    args.push('-i', inputPath);
    if (hasHookAudio) args.push('-i', opts.hookAudioPath);
    if (hasWatermark) args.push('-i', opts.watermarkPath);
    if (hasOverlayImg) args.push('-loop', '1', '-i', opts.overlayImg);
    if (topBoxInputIdx !== -1 && topBoxImgPath) args.push('-loop', '1', '-i', topBoxImgPath);

    args.push('-filter_complex', filterComplex);

    if (hasHookAudio) {
      args.push('-map', '[out]', '-map', '[audio]');
    } else {
      args.push('-map', '[out]', '-map', '0:a?');
    }

    let encoderOpts;
    if (encoder === 'h264_nvenc') {
      encoderOpts = ['-preset', 'p4', '-tune', 'hq', '-rc', 'vbr', '-b:v', '5M', '-maxrate', '8M', '-bufsize', '10M'];
    } else if (encoder === 'h264_amf') {
      encoderOpts = ['-quality', 'quality', '-rc', 'cqp', '-qp_i', '20', '-qp_p', '20'];
    } else if (encoder === 'h264_qsv') {
      encoderOpts = ['-preset', 'medium', '-global_quality', '23'];
    } else {
      encoderOpts = ['-preset', 'medium', '-crf', '23'];
    }

    args.push(
      '-c:v', encoder,
      ...encoderOpts,
      '-c:a', 'aac',
      '-b:a', '128k',
      '-movflags', '+faststart',
      '-shortest',
      '-y', outputPath
    );

    emit({ pct: 50, msg: `Memproses dengan ${encoder}...` });

    return new Promise((resolve, reject) => {
      const proc = spawn(getFFmpegPath(), args, {
        cwd: DATA_DIR,
        env: { ...process.env, FONTCONFIG_PATH: getFontConfigDir() }
      });
      let stderr = '';

      proc.stderr.on('data', d => {
        const chunk = d.toString();
        stderr += chunk;
        const matches = chunk.match(/time=(\d+:\d+:\d+\.\d+)/g);
        if (matches && matches.length > 0) {
          const timeStr = matches[matches.length - 1].replace('time=', '');
          const timeParts = timeStr.split(':');
          const secs = parseInt(timeParts[0]) * 3600 + parseInt(timeParts[1]) * 60 + parseFloat(timeParts[2]);
          const duration = videoDuration || 30;
          const pct = Math.min(95, 50 + Math.round((secs / duration) * 45));
          emit({ pct, msg: `Encoding... ${timeStr}` });
        }
      });

      proc.on('close', async code => {
        if (code === 0) {
          cleanupTempFiles();
          emit({ pct: 100, msg: 'Done!' });
          resolve(outputPath);
        } else {
          if (encoder !== 'libx264') {
            console.warn(`[shorts-processor] Encoder GPU ${encoder} gagal (code ${code}). Mengulang dengan CPU (libx264)...`);
            emit({ pct: 50, msg: `GPU encoder gagal. Mengulang dengan CPU (libx264)...` });
            try {
              const fallbackResult = await runFfmpeg('libx264');
              resolve(fallbackResult);
            } catch (err) {
              cleanupTempFiles();
              reject(err);
            }
          } else {
            cleanupTempFiles();
            reject(new Error('FFmpeg shorts error (code ' + code + '):\n' + args.join(' ') + '\n' + stderr.slice(-800)));
          }
        }
      });

      proc.on('error', async (e) => {
        if (encoder !== 'libx264') {
          console.warn(`[shorts-processor] Encoder GPU ${encoder} error: ${e.message}. Mengulang dengan CPU (libx264)...`);
          emit({ pct: 50, msg: `GPU encoder error. Mengulang dengan CPU (libx264)...` });
          try {
            const fallbackResult = await runFfmpeg('libx264');
            resolve(fallbackResult);
          } catch (err) {
            cleanupTempFiles();
            reject(err);
          }
        } else {
          cleanupTempFiles();
          reject(e);
        }
      });
    });
  };

  return runFfmpeg(detectedEncoder);
}

module.exports = { processShorts, getVideoDimensions, getVideoDuration, getVideoFPS, detectGpuEncoder, detectBlackBars, wrapLongText, getAudioSpeechBounds, sanitizeOverlayText, sanitizeCreditAuthor };
