// Render service — FFmpeg wrapper
// Transcode, resize, add intro/outro, watermark (opacity/pos/size/margin), compress
// Audio handling: pertahankan audio main video, concat audio jika intro/outro punya audio

const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const db = require('../db/database');
const { assetDirForUser } = require('./asset-paths');

let ffmpegAvailable = null;
let ffmpegCheckedAt = 0;
const FFMPEG_CACHE_TTL = 5000; // cache 5 detik saja

function checkFFmpeg(force = false) {
  if (!force && ffmpegAvailable !== null && (Date.now() - ffmpegCheckedAt) < FFMPEG_CACHE_TTL) {
    return Promise.resolve(ffmpegAvailable);
  }
  return new Promise((resolve) => {
    const cmd = getFFmpegPath();
    execFile(cmd, ['-version'], (err, stdout) => {
      ffmpegAvailable = !err;
      ffmpegCheckedAt = Date.now();
      if (ffmpegAvailable) {
        console.log('[ffmpeg] Terdeteksi:', cmd);
      } else {
        console.log('[ffmpeg] Tidak terdeteksi via:', cmd, err ? err.message : '');
      }
      resolve(ffmpegAvailable);
    });
  });
}

function getFFmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  if (process.platform === 'linux') {
    if (fs.existsSync('/usr/bin/ffmpeg')) return '/usr/bin/ffmpeg';
    if (fs.existsSync('/usr/local/bin/ffmpeg')) return '/usr/local/bin/ffmpeg';
  } else if (process.platform === 'win32') {
    if (fs.existsSync('C:\\ffmpeg\\bin\\ffmpeg.exe')) return 'C:\\ffmpeg\\bin\\ffmpeg.exe';
  }
  try {
    const custom = db.prepare('SELECT value FROM settings WHERE key=?').get('ffmpeg_path')?.value;
    if (custom && custom.trim() && fs.existsSync(custom.trim())) return custom.trim();
  } catch (_) {}
  return 'ffmpeg';
}

function getFFprobePath() {
  return resolveFFprobePath(getFFmpegPath());
}

function resolveFFprobePath(ffmpeg) {
  if (!ffmpeg || ffmpeg === 'ffmpeg') return 'ffprobe';
  const parsed = path.parse(ffmpeg);
  const ffprobeName = /^ffmpeg(\.exe)?$/i.test(parsed.base)
    ? parsed.base.replace(/^ffmpeg/i, 'ffprobe')
    : process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
  return parsed.dir ? path.join(parsed.dir, ffprobeName) : ffprobeName;
}

const VALID_POSITIONS = ['topleft', 'topcenter', 'topright', 'centerleft', 'center', 'centerright', 'bottomleft', 'bottomcenter', 'bottomright'];

// Hitung ukuran video akhir setelah scale+pad (sama seperti logika FFmpeg)
function calcFinalVideoDimensions(srcW, srcH, resizeStr, targetW, targetH) {
  if (targetW && targetH) return { width: targetW, height: targetH };
  if (resizeStr) {
    const parts = resizeStr.split(':').map(Number);
    const tW = parts[0], tH = parts[1];
    const factor = Math.min(tW / srcW, tH / srcH, 1);
    const scaledW = Math.round(srcW * factor);
    const scaledH = Math.round(srcH * factor);
    return { width: Math.ceil(scaledW / 2) * 2, height: Math.ceil(scaledH / 2) * 2 };
  }
  return { width: srcW, height: srcH };
}

function resolveResizeDimensions(resizeStr, srcW, srcH) {
  if (!resizeStr || !srcW || !srcH) return null;
  const [width, height] = resizeStr.split(':').map(Number);
  if (!width || !height) return null;
  return srcH > srcW ? { width: height, height: width } : { width, height };
}

// Hitung posisi overlay watermark dalam pixel literal
function calcOverlayXY(pos, margin, videoW, videoH, wmW, wmH) {
  const m = margin;
  switch (pos) {
    case 'topleft': return { x: m, y: m };
    case 'topcenter': return { x: Math.round((videoW - wmW) / 2), y: m };
    case 'topright': return { x: videoW - wmW - m, y: m };
    case 'centerleft': return { x: m, y: Math.round((videoH - wmH) / 2) };
    case 'center': return { x: Math.round((videoW - wmW) / 2), y: Math.round((videoH - wmH) / 2) };
    case 'centerright': return { x: videoW - wmW - m, y: Math.round((videoH - wmH) / 2) };
    case 'bottomleft': return { x: m, y: videoH - wmH - m };
    case 'bottomcenter': return { x: Math.round((videoW - wmW) / 2), y: videoH - wmH - m };
    case 'bottomright': return { x: videoW - wmW - m, y: videoH - wmH - m };
    default: return { x: videoW - wmW - m, y: videoH - wmH - m };
  }
}

// Cek apakah file punya audio stream via ffprobe
function hasAudioStream(ffprobePath, filePath) {
  return new Promise((resolve) => {
    execFile(ffprobePath, ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', filePath], (err, stdout) => {
      if (err) return resolve(false);
      resolve(stdout.trim() === 'audio');
    });
  });
}

// Ambil durasi video via ffprobe
function getVideoDuration(ffprobePath, filePath) {
  return new Promise((resolve) => {
    execFile(ffprobePath, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath], (err, stdout) => {
      if (err) return resolve(null);
      const dur = parseFloat(stdout.trim());
      resolve(isNaN(dur) ? null : dur);
    });
  });
}

// Ambil dimensi video via ffprobe
function getVideoDimensions(ffprobePath, filePath) {
  return new Promise((resolve) => {
    execFile(ffprobePath, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', filePath], (err, stdout) => {
      if (err) return resolve(null);
      const parts = stdout.trim().split(',');
      if (parts.length === 2) {
        const w = parseInt(parts[0], 10), h = parseInt(parts[1], 10);
        if (!isNaN(w) && !isNaN(h)) return resolve({ width: w, height: h });
      }
      resolve(null);
    });
  });
}

function getVideoFPS(ffprobePath, filePath) {
  return new Promise((resolve) => {
    execFile(ffprobePath, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate', '-of', 'csv=p=0', filePath], (err, stdout) => {
      if (err) return resolve(30);
      const parts = stdout.trim().split('/');
      if (parts.length === 2) {
        const num = parseFloat(parts[0]), den = parseFloat(parts[1]);
        if (!isNaN(num) && !isNaN(den) && den > 0) return resolve(Math.round((num / den) * 100) / 100);
      }
      resolve(30);
    });
  });
}

// Render satu video sesuai options
async function renderVideo(task, io) {
  const available = await checkFFmpeg();
  if (!available) {
    throw new Error('FFmpeg belum ter-install. Install dari https://ffmpeg.org/ lalu tambahkan ke PATH, atau set path di Settings.');
  }
  const ffmpeg = getFFmpegPath();
  const ffprobe = ffmpeg.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
  let opts;
  try {
    opts = typeof task.render_options === 'string' ? JSON.parse(task.render_options) : (task.render_options || {});
  } catch (e) {
    opts = {};
  }
  const inputPath = task.source_path;
  if (!fs.existsSync(inputPath)) throw new Error('Source file not found: ' + inputPath);

  const outName = 'rendered_' + Date.now() + '_' + path.basename(inputPath, path.extname(inputPath)) + '.mp4';
  const { assetDirForUser } = require('./asset-paths');
  const outDir = assetDirForUser('rendered', task.user_id);
  const outPath = path.join(outDir, outName);

  if (opts.hook_text) {
    const { processShorts, getVideoDuration: probeDuration } = require('./shorts-processor');
    const compositionPath = path.join(assetDirForUser('temp', task.user_id), `hook_composition_${task.id}_${Date.now()}.mp4`);
    const hookAudioPath = opts.hook_audio_path;
    try {
      await processShorts(inputPath, '', compositionPath, {
        hookText: opts.hook_text,
        hookAudioPath,
        hookDuration: hookAudioPath ? await probeDuration(hookAudioPath) : 5,
        audioDucking: opts.audio_ducking !== undefined ? Boolean(opts.audio_ducking) : true,
        _duration: await probeDuration(inputPath),
        onProgress: ({ pct, msg }) => {
          if (io) io.to(`user:${task.user_id}`).emit('task:progress', { taskId: task.id, progress: Math.min(49, Math.round(pct / 2)), message: msg });
        }
      });
      const pipelineOpts = { ...opts };
      delete pipelineOpts.hook_text;
      delete pipelineOpts.hook_audio_path;
      delete pipelineOpts.hook_audio_temporary;
      return await renderVideo({ ...task, source_path: compositionPath, render_options: JSON.stringify(pipelineOpts) }, io);
    } finally {
      if (fs.existsSync(compositionPath)) fs.unlinkSync(compositionPath);
      if (opts.hook_audio_temporary && hookAudioPath && fs.existsSync(hookAudioPath)) fs.unlinkSync(hookAudioPath);
    }
  }

  const codec = opts.transcode === 'h265' ? 'libx265' : 'libx264';
  const resizeMap = { '144p': '256:144', '240p': '426:240', '360p': '640:360', '480p': '854:480', '720p': '1280:720', '1080p': '1920:1080', '1440p': '2560:1440', '4k': '3840:2160' };
  const resize = opts.resize ? resizeMap[opts.resize] : null;

  const hasIntro = opts.intro && fs.existsSync(opts.intro);
  const hasOutro = opts.outro && fs.existsSync(opts.outro);
  const watermarkPath = opts.watermark || opts.watermark_path;
  const hasWatermark = watermarkPath && fs.existsSync(watermarkPath);

  const args = ['-y', '-i', inputPath];
  let introIdx = -1, outroIdx = -1, wmIdx = -1;
  let inputCount = 0;

  if (hasIntro) { inputCount++; introIdx = inputCount; args.push('-i', opts.intro); }
  if (hasOutro) { inputCount++; outroIdx = inputCount; args.push('-i', opts.outro); }
  if (hasWatermark) { inputCount++; wmIdx = inputCount; args.push('-i', watermarkPath); }

  const mainHasAudio = await hasAudioStream(ffprobe, inputPath);
  const introHasAudio = hasIntro ? await hasAudioStream(ffprobe, opts.intro) : false;
  const outroHasAudio = hasOutro ? await hasAudioStream(ffprobe, opts.outro) : false;
  const concatAudio = (hasIntro || hasOutro) && mainHasAudio && (!hasIntro || introHasAudio) && (!hasOutro || outroHasAudio);

  const sourceDims = await getVideoDimensions(ffprobe, inputPath);
  let targetW = null, targetH = null;
  if (resize && sourceDims) {
    const target = resolveResizeDimensions(resize, sourceDims.width, sourceDims.height);
    if (target) { targetW = target.width; targetH = target.height; }
  } else if (hasIntro || hasOutro) {
    if (sourceDims) { targetW = sourceDims.width; targetH = sourceDims.height; }
  }

  const mainDuration = await getVideoDuration(ffprobe, inputPath);
  if (mainDuration === null || mainDuration <= 0) {
    throw new Error('Video sumber tidak memiliki durasi (0 detik atau tidak bisa dibaca): ' + inputPath);
  }
  const introDuration = hasIntro ? await getVideoDuration(ffprobe, opts.intro) : 0;
  const outroDuration = hasOutro ? await getVideoDuration(ffprobe, opts.outro) : 0;

  const isBypass = !!(opts.optimize_bypass || opts.platform_bypass);
  const srcFps = await getVideoFPS(ffprobe, inputPath);
  const gopSize = Math.max(24, Math.round(srcFps * 2));

  const needsFilter = resize || hasIntro || hasOutro || hasWatermark;

  if (!needsFilter) {
    args.push('-map', '0:v');
    if (mainHasAudio) args.push('-map', '0:a');
    if (isBypass) {
      const vProfile = codec.includes('265') ? 'main' : 'high';
      const vLevel = codec.includes('265') ? '4.1' : '4.2';
      args.push(
        '-c:v', codec, '-preset', 'slow', '-crf', '16', '-profile:v', vProfile, '-level:v', vLevel, '-pix_fmt', 'yuv420p',
        '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
        '-g', String(gopSize), '-keyint_min', String(gopSize), '-sc_threshold', '0'
      );
      if (mainHasAudio) args.push('-c:a', 'aac', '-b:a', '256k', '-ar', '44100', '-ac', '2');
    } else {
      args.push('-c:v', codec, '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', opts.compress ? '28' : '23');
      if (mainHasAudio) args.push('-c:a', 'aac', '-b:a', '128k');
    }
    args.push('-movflags', '+faststart', outPath);
  } else {
    let mainFilter = `[0:v]setpts=PTS-STARTPTS,`;
    if (targetW && targetH) {
      mainFilter += `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p`;
    } else if (resize) {
      mainFilter += `scale=${resize}:force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2,setsar=1,format=yuv420p`;
    } else {
      mainFilter += `format=yuv420p`;
    }

    if (hasWatermark) {
      const pos = VALID_POSITIONS.includes(opts.wm_position) ? opts.wm_position : 'bottomright';
      const opacity = opts.wm_opacity != null ? Math.max(0, Math.min(1, opts.wm_opacity / 100)) : 1;
      const sizePct = opts.wm_size != null ? Math.max(0.05, opts.wm_size / 100) : 1;
      const margin = opts.wm_margin != null ? opts.wm_margin : 20;
      const mainDims = await getVideoDimensions(ffprobe, inputPath);
       const wmDims = await getVideoDimensions(ffprobe, watermarkPath);
      const finalVid = mainDims ? calcFinalVideoDimensions(mainDims.width, mainDims.height, resize, targetW, targetH) : null;
      const wmScaledW = wmDims ? Math.round(wmDims.width * sizePct) : null;
      const wmScaledH = wmDims ? Math.round(wmDims.height * sizePct) : null;
      let xyStr;
      if (finalVid && wmDims && wmScaledW > 0 && wmScaledH > 0) {
        const xy = calcOverlayXY(pos, margin, finalVid.width, finalVid.height, wmScaledW, wmScaledH);
        xyStr = `x=${xy.x}:y=${xy.y}`;
        console.log('[watermark] Posisi pixel literal:', xyStr, 'Video akhir:', finalVid.width + 'x' + finalVid.height, 'WM setelah scale:', wmScaledW + 'x' + wmScaledH);
      } else {
        const fallbacks = {
          topleft: `x=${margin}:y=${margin}`, topcenter: `x=(w-overlay_w)/2:y=${margin}`, topright: `x=w-overlay_w-${margin}:y=${margin}`,
          centerleft: `x=${margin}:y=(h-overlay_h)/2`, center: `x=(w-overlay_w)/2:y=(h-overlay_h)/2`, centerright: `x=w-overlay_w-${margin}:y=(h-overlay_h)/2`,
          bottomleft: `x=${margin}:y=h-overlay_h-${margin}`, bottomcenter: `x=(w-overlay_w)/2:y=h-overlay_h-${margin}`, bottomright: `x=w-overlay_w-${margin}:y=h-overlay_h-${margin}`
        };
        xyStr = fallbacks[pos] || fallbacks.bottomright;
        console.warn('[watermark] Fallback ke FFmpeg expression:', xyStr);
      }
      mainFilter += `[resized];[${wmIdx}:v]scale=trunc(iw*${sizePct}):trunc(ih*${sizePct}),format=rgba,colorchannelmixer=aa=${opacity}[wm];[resized][wm]overlay=${xyStr}[mainv]`;
    } else {
      mainFilter += `[mainv]`;
    }

    let filterComplex = '';
    let audioMap = '';

    if (hasIntro || hasOutro) {
      const videoLabels = [];
      if (hasIntro) {
        if (targetW && targetH) {
          filterComplex += `[${introIdx}:v]setpts=PTS-STARTPTS,scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[introv];`;
        } else {
          filterComplex += `[${introIdx}:v]setpts=PTS-STARTPTS,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,format=yuv420p[introv];`;
        }
        videoLabels.push('[introv]');
      }
      filterComplex += mainFilter + ';';
      videoLabels.push('[mainv]');
      if (hasOutro) {
        if (targetW && targetH) {
          filterComplex += `[${outroIdx}:v]setpts=PTS-STARTPTS,scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[outrov];`;
        } else {
          filterComplex += `[${outroIdx}:v]setpts=PTS-STARTPTS,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,format=yuv420p[outrov];`;
        }
        videoLabels.push('[outrov]');
      }
      filterComplex += `${videoLabels.join('')}concat=n=${videoLabels.length}:v=1:a=0[outv];`;

      if (mainHasAudio || introHasAudio || outroHasAudio) {
        const audioLabels = [];
        if (hasIntro) {
            if (introHasAudio) { filterComplex += `[${introIdx}:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS,atrim=duration=${introDuration},apad,atrim=duration=${introDuration}[introa];`; audioLabels.push('[introa]'); }
          else {
            filterComplex += `aevalsrc=0:d=${introDuration}[introa];`;
            audioLabels.push(`[introa]`);
          }
        }
        if (mainHasAudio) { filterComplex += `[0:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS,atrim=duration=${mainDuration},apad,atrim=duration=${mainDuration}[maina];`; audioLabels.push('[maina]'); }
        else {
          filterComplex += `aevalsrc=0:d=${mainDuration}[maina];`;
          audioLabels.push(`[maina]`);
        }
        if (hasOutro) {
            if (outroHasAudio) { filterComplex += `[${outroIdx}:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS,atrim=duration=${outroDuration},apad,atrim=duration=${outroDuration}[outroa];`; audioLabels.push('[outroa]'); }
          else {
            filterComplex += `aevalsrc=0:d=${outroDuration}[outroa];`;
            audioLabels.push(`[outroa]`);
          }
        }
        filterComplex += `${audioLabels.join('')}concat=n=${audioLabels.length}:v=0:a=1[outa]`;
        audioMap = '[outa]';
      } else {
        audioMap = '';
      }
    } else {
      filterComplex = mainFilter + ';[mainv]format=yuv420p[outv]';
      audioMap = mainHasAudio ? '0:a' : '';
    }

    args.push('-filter_complex', filterComplex);
    args.push('-map', '[outv]');
    if (audioMap) args.push('-map', audioMap);
    if (isBypass) {
      const vProfile = codec.includes('265') ? 'main' : 'high';
      const vLevel = codec.includes('265') ? '4.1' : '4.2';
      args.push(
        '-c:v', codec, '-preset', 'slow', '-crf', '16', '-profile:v', vProfile, '-level:v', vLevel,
        '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
        '-g', String(gopSize), '-keyint_min', String(gopSize), '-sc_threshold', '0'
      );
      if (audioMap) args.push('-c:a', 'aac', '-b:a', '256k', '-ar', '44100', '-ac', '2');
    } else {
      args.push('-c:v', codec, '-preset', 'medium', '-crf', opts.compress ? '28' : '23');
      if (audioMap) args.push('-c:a', 'aac', '-b:a', '128k');
    }
    args.push('-movflags', '+faststart', outPath);
  }

  db.prepare('UPDATE tasks SET status=? WHERE id=?').run('rendering', task.id);
  if (io && task.user_id != null) io.to(`user:${task.user_id}`).emit('task:progress', { taskId: task.id, progress: 0, message: 'Rendering dengan FFmpeg...' });
  console.log('[ffmpeg] Args:', args.join(' '));

  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpeg, args, { windowsHide: true });
    let stderr = '';
    const MAX_STDERR = 8000;
    proc.stderr.on('data', (d) => {
      const chunk = d.toString();
      stderr += chunk;
      if (stderr.length > MAX_STDERR) stderr = stderr.slice(-MAX_STDERR);
      if (mainDuration) {
        const timeMatch = chunk.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/);
        if (timeMatch) {
          const sec = parseInt(timeMatch[1]) * 3600 + parseInt(timeMatch[2]) * 60 + parseFloat(timeMatch[3]);
          const pct = Math.min(99, Math.round((sec / mainDuration) * 100));
          if (io && task.user_id != null) io.to(`user:${task.user_id}`).emit('task:progress', { taskId: task.id, progress: pct, message: `Rendering... ${pct}%` });
        }
      }
    });
    proc.on('error', (err) => reject(new Error('Failed to execute FFmpeg: ' + err.message)));
    proc.on('close', (code) => {
      if (code === 0) {
        db.prepare('UPDATE tasks SET rendered_path=?, status=? WHERE id=?').run(outPath, 'rendered', task.id);
        if (io && task.user_id != null) io.to(`user:${task.user_id}`).emit('task:progress', { taskId: task.id, progress: 100, message: 'Render completed' });
        resolve({ success: true, output: outPath });
      } else {
        if (fs.existsSync(outPath)) {
          try { fs.unlinkSync(outPath); } catch (_) {}
        }
        reject(new Error('FFmpeg error (code ' + code + '): ' + stderr.slice(-800) + '\n[args] ' + args.join(' ')));
      }
    });
  });
}

module.exports = { renderVideo, checkFFmpeg, getFFmpegPath, getFFprobePath, resolveFFprobePath, resolveResizeDimensions };
