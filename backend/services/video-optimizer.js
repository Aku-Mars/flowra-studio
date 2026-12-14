/**
 * Video Optimizer Service — Void/Haze Platform Bypass Engine
 * Implements PRD-Video-Optimizer-Platform specifications:
 * 1. +faststart MP4 container atom placement (moov header preceding mdat).
 * 2. Explicit BT.709 color primaries, transfer characteristics, and color matrix.
 * 3. Strict 2-second closed GOP cadence (-g {2*fps} -keyint_min {2*fps} -sc_threshold 0).
 * 4. Presets:
 *    - 'lightning': Instant remux (-c copy +faststart, <2s duration)
 *    - 'platform_bypass': Full alignment (CRF 16, BT.709, strict 2s GOP, 256k AAC)
 *    - 'extreme_clarity': 60/120 FPS normalization + subtle edge crisping (CRF 15)
 */

const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { getFFmpegPath, getFFprobePath } = require('./render');

const PROBE_TIMEOUT = 30000;

/**
 * Inspect MP4 box/atom layout by parsing binary chunks.
 * Checks whether 'moov' atom precedes 'mdat' (Faststart ready) or follows it.
 * @param {string} filePath
 * @returns {Promise<{ hasFaststart: boolean, moovOffset: number, mdatOffset: number, atoms: string[] }>}
 */
async function checkAtomLayout(filePath) {
  return new Promise((resolve, reject) => {
    fs.open(filePath, 'r', (err, fd) => {
      if (err) return reject(err);

      // Read first 1 MB which normally contains the header
      const buffer = Buffer.alloc(1024 * 1024);
      fs.read(fd, buffer, 0, buffer.length, 0, (readErr, bytesRead) => {
        fs.close(fd, () => {});
        if (readErr) return reject(readErr);

        let offset = 0;
        let moovOffset = -1;
        let mdatOffset = -1;
        const atoms = [];

        while (offset + 8 <= bytesRead) {
          const size = buffer.readUInt32BE(offset);
          const type = buffer.toString('ascii', offset + 4, offset + 8);
          atoms.push(type);

          if (type === 'moov' && moovOffset === -1) {
            moovOffset = offset;
          } else if (type === 'mdat' && mdatOffset === -1) {
            mdatOffset = offset;
          }

          if (size === 0) break; // Box extends to end of file
          if (size === 1) {
            // Extended 64-bit size
            if (offset + 16 > bytesRead) break;
            const sizeHi = buffer.readUInt32BE(offset + 8);
            const sizeLo = buffer.readUInt32BE(offset + 12);
            const extendedSize = sizeHi * 0x100000000 + sizeLo;
            if (extendedSize <= 0) break;
            offset += extendedSize;
          } else {
            offset += size;
          }
        }

        const hasFaststart = moovOffset !== -1 && (mdatOffset === -1 || moovOffset < mdatOffset);
        resolve({
          hasFaststart,
          moovOffset,
          mdatOffset,
          atoms
        });
      });
    });
  });
}

/**
 * Deep inspection of video container, streams, color gamut, and atom arrangement.
 * @param {string} filePath
 * @returns {Promise<Object>}
 */
async function inspectVideo(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error('File tidak ditemukan: ' + filePath);
  }

  const stat = fs.statSync(filePath);
  const ffprobe = getFFprobePath();

  const probeData = await new Promise((resolve, reject) => {
    const args = [
      '-v', 'error',
      '-show_format',
      '-show_streams',
      '-of', 'json',
      filePath
    ];
    const proc = spawn(ffprobe, args);
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { proc.kill(); reject(new Error('ffprobe timeout')); }, PROBE_TIMEOUT);

    proc.stdout.on('data', d => stdout += d);
    proc.stderr.on('data', d => stderr += d);
    proc.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`ffprobe error: ${stderr}`));
      try {
        resolve(JSON.parse(stdout));
      } catch (e) {
        reject(new Error('Gagal mem-parsing output ffprobe'));
      }
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  const vStream = probeData.streams?.find(s => s.codec_type === 'video');
  const aStream = probeData.streams?.find(s => s.codec_type === 'audio');

  if (!vStream) {
    throw new Error('Tidak ada stream video yang valid di file ini');
  }

  // Parse FPS
  let fps = 30;
  if (vStream.r_frame_rate) {
    const [num, den] = vStream.r_frame_rate.split('/').map(Number);
    if (num && den) fps = Math.round((num / den) * 100) / 100;
  }

  const duration = parseFloat(probeData.format?.duration || vStream.duration || 0);
  const width = vStream.width || 0;
  const height = vStream.height || 0;
  const codec = vStream.codec_name || 'unknown';
  const pixFmt = vStream.pix_fmt || 'unknown';
  const colorPrimaries = vStream.color_primaries || 'unspecified';
  const colorSpace = vStream.color_space || 'unspecified';
  const colorTrc = vStream.color_transfer || 'unspecified';
  const bitrate = parseInt(probeData.format?.bit_rate || vStream.bit_rate || 0, 10);

  // Atom layout check
  let atomInfo = { hasFaststart: false, moovOffset: -1, mdatOffset: -1, atoms: [] };
  try {
    atomInfo = await checkAtomLayout(filePath);
  } catch (e) {
    console.warn('[video-optimizer] Gagal membaca atom binary:', e.message);
  }

  // Evaluation
  const isBT709 = colorPrimaries === 'bt709' && colorSpace === 'bt709' && colorTrc === 'bt709';
  const isH264 = codec === 'h264';
  const isYUV420P = pixFmt === 'yuv420p';
  const is60FPS = Math.round(fps) >= 59;
  const isVertical = height > width;

  // Determine optimal preset recommendation
  let recommendedPreset = 'platform_bypass';
  if (isH264 && isYUV420P && isBT709 && !atomInfo.hasFaststart) {
    recommendedPreset = 'lightning'; // Only atom shift needed!
  } else if (fps >= 50 || width >= 1920) {
    recommendedPreset = 'platform_bypass';
  }

  return {
    file: {
      path: filePath,
      name: path.basename(filePath),
      size: stat.size,
      sizeFormatted: formatBytes(stat.size),
      duration,
      durationFormatted: formatDuration(duration),
      bitrate,
      bitrateFormatted: Math.round(bitrate / 1000) + ' kbps'
    },
    video: {
      codec,
      profile: vStream.profile || 'unknown',
      level: vStream.level || 0,
      width,
      height,
      resolution: `${width}x${height}`,
      aspectRatio: width && height ? getAspectRatio(width, height) : 'unknown',
      isVertical,
      fps,
      pixFmt,
      colorPrimaries,
      colorSpace,
      colorTrc,
      isBT709
    },
    audio: aStream ? {
      codec: aStream.codec_name,
      channels: aStream.channels,
      sampleRate: aStream.sample_rate,
      bitrate: parseInt(aStream.bit_rate || 0, 10)
    } : null,
    container: {
      hasFaststart: atomInfo.hasFaststart,
      moovOffset: atomInfo.moovOffset,
      mdatOffset: atomInfo.mdatOffset,
      atoms: atomInfo.atoms
    },
    audit: {
      faststartCompliant: atomInfo.hasFaststart,
      colorGamutCompliant: isBT709,
      codecCompliant: isH264 && isYUV420P,
      recommendedPreset,
      bypassScore: calculateBypassScore({ atomInfo, isBT709, isH264, isYUV420P, fps })
    }
  };
}

/**
 * Calculates platform ingestion compliance score (0 - 100%).
 */
function calculateBypassScore({ atomInfo, isBT709, isH264, isYUV420P, fps }) {
  let score = 0;
  if (atomInfo.hasFaststart) score += 35; // Faststart avoids chunk buffer drop
  if (isBT709) score += 25;              // Exact BT.709 avoids color wash-out
  if (isH264) score += 20;               // H.264 high profile matches hardware decoders
  if (isYUV420P) score += 10;            // Standard 8-bit chroma subsampling
  if (fps === 30 || fps === 60) score += 10; // Clean integer frame rates avoid jitter
  return score;
}

/**
 * Main optimization execution engine.
 * @param {Object} opts
 * @param {string} opts.inputPath
 * @param {string} opts.outputPath
 * @param {('lightning'|'platform_bypass'|'extreme_clarity')} opts.preset
 * @param {number} [opts.targetFps]
 * @param {Function} [opts.onProgress] - callback({ percent, timeSec, speed, message })
 * @returns {Promise<Object>}
 */
async function optimizeVideo(opts) {
  const {
    inputPath,
    outputPath,
    preset = 'platform_bypass',
    targetFps = 60,
    onProgress = () => {}
  } = opts;

  if (!fs.existsSync(inputPath)) {
    throw new Error('Input video tidak ditemukan: ' + inputPath);
  }

  // Pre-probe
  const inspection = await inspectVideo(inputPath);
  const duration = inspection.file.duration || 1;
  const srcFps = inspection.video.fps || 30;
  const effectiveFps = preset === 'extreme_clarity' ? (targetFps || 60) : srcFps;
  const gopSize = Math.max(24, Math.round(effectiveFps * 2)); // Strict 2s closed GOP

  const ffmpeg = getFFmpegPath();
  const args = ['-y', '-i', inputPath];

  if (preset === 'lightning') {
    // 1. Lightning Remux: Zero Re-encoding, Move Moov Atom to Head
    args.push(
      '-c', 'copy',
      '-movflags', '+faststart',
      outputPath
    );
  } else if (preset === 'platform_bypass') {
    // 2. Full Platform Alignment (TikTok/Shorts Tier 1 Cluster Profile)
    args.push(
      '-c:v', 'libx264',
      '-preset', 'slow',
      '-crf', '16',
      '-profile:v', 'high',
      '-level:v', '4.2',
      '-pix_fmt', 'yuv420p',
      // Explicit BT.709 Color Space & Transfer
      '-color_primaries', 'bt709',
      '-color_trc', 'bt709',
      '-colorspace', 'bt709',
      // Strict 2s Closed GOP Cadence (Bypasses TikTok Transcoder Penalty)
      '-g', String(gopSize),
      '-keyint_min', String(gopSize),
      '-sc_threshold', '0',
      // High-Fidelity Audio
      '-c:a', 'aac',
      '-b:a', '256k',
      '-ar', '44100',
      '-ac', '2',
      // Web Optimized Container
      '-movflags', '+faststart',
      outputPath
    );
  } else if (preset === 'extreme_clarity') {
    // 3. Extreme Clarity: 60/120 FPS Uniform Timebase + Edge Crisping Filter
    const targetRate = targetFps || 60;
    const filterChain = `fps=${targetRate},unsharp=5:5:0.5:5:5:0.0,format=yuv420p`;

    args.push(
      '-filter:v', filterChain,
      '-c:v', 'libx264',
      '-preset', 'slow',
      '-crf', '15',
      '-profile:v', 'high',
      '-level:v', '4.2',
      '-color_primaries', 'bt709',
      '-color_trc', 'bt709',
      '-colorspace', 'bt709',
      '-g', String(Math.round(targetRate * 2)),
      '-keyint_min', String(Math.round(targetRate * 2)),
      '-sc_threshold', '0',
      '-c:a', 'aac',
      '-b:a', '256k',
      '-ar', '44100',
      '-ac', '2',
      '-movflags', '+faststart',
      outputPath
    );
  } else {
    throw new Error('Preset optimasi tidak dikenal: ' + preset);
  }

  console.log(`[video-optimizer] Executing preset "${preset}":`, ffmpeg, args.join(' '));
  onProgress({ percent: 1, message: `Memulai optimasi (${preset})...`, speed: '0x' });

  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpeg, args, { windowsHide: true });
    let stderr = '';
    const MAX_STDERR = 8000;

    proc.stderr.on('data', (data) => {
      const chunk = data.toString();
      stderr += chunk;
      if (stderr.length > MAX_STDERR) stderr = stderr.slice(-MAX_STDERR);

      // Parse FFmpeg progress
      const timeMatch = chunk.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/);
      const speedMatch = chunk.match(/speed=\s*([\d\.]+)x/);
      const speed = speedMatch ? speedMatch[1] + 'x' : '1.0x';

      if (timeMatch && duration > 0) {
        const sec = parseInt(timeMatch[1], 10) * 3600 + parseInt(timeMatch[2], 10) * 60 + parseFloat(timeMatch[3]);
        const pct = Math.min(99, Math.max(1, Math.round((sec / duration) * 100)));
        onProgress({
          percent: pct,
          timeSec: sec,
          duration,
          speed,
          message: `Mengoptimasi stream video... ${pct}% (${speed})`
        });
      }
    });

    proc.on('error', (err) => {
      reject(new Error(`Gagal menjalankan engine FFmpeg: ${err.message}`));
    });

    proc.on('close', async (code) => {
      if (code === 0) {
        onProgress({ percent: 100, message: 'Optimasi selesai!', speed: '1.0x' });

        // Post-inspection on the optimized output
        let postInspection = null;
        try {
          postInspection = await inspectVideo(outputPath);
        } catch (e) {
          console.warn('[video-optimizer] Gagal inspect output:', e.message);
        }

        resolve({
          success: true,
          preset,
          inputPath,
          outputPath,
          outputFileName: path.basename(outputPath),
          before: inspection,
          after: postInspection
        });
      } else {
        reject(new Error(`FFmpeg optimasi gagal (code ${code}): ${stderr.slice(-600)}`));
      }
    });
  });
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function formatDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function getAspectRatio(w, h) {
  const gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
  const divisor = gcd(w, h);
  return `${w / divisor}:${h / divisor}`;
}

module.exports = {
  checkAtomLayout,
  inspectVideo,
  optimizeVideo
};
