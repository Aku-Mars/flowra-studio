const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { pipeline } = require('stream/promises');
const { DATA_DIR } = require('./asset-paths');

const isWin = process.platform === 'win32';

function resolveYtDlp() {
  if (process.env.YTDLP_PATH && fs.existsSync(process.env.YTDLP_PATH)) {
    return process.env.YTDLP_PATH;
  }
  const bundled = isWin 
    ? path.join(__dirname, '..', 'yt-dlp.exe') 
    : path.join(__dirname, '..', 'yt-dlp');
  if (fs.existsSync(bundled)) {
    return bundled;
  }
  const commonLinuxPaths = ['/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp'];
  for (const p of commonLinuxPaths) {
    if (fs.existsSync(p)) return p;
  }
  return 'yt-dlp';
}

const YTDLP = resolveYtDlp();
const RAW_VIDEOS_DIR = path.join(DATA_DIR, 'videos');
const SPAWN_TIMEOUT = 120000; // 2 minutes

// Membersihkan pesan error dari stderr yt-dlp / Python
function sanitizeErrorOutput(raw) {
  if (!raw) return 'Unknown error';
  const lines = String(raw).split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && 
      !l.includes('RequestsDependencyWarning') &&
      !l.includes('urllib3') &&
      !l.includes('Deprecated Feature: Support for Python') &&
      !l.includes('warnings.warn') &&
      !l.includes('please report this issue on') &&
      !l.includes('filling out the appropriate issue template')
    );
  
  const errorLines = lines.filter(l => l.includes('ERROR:') || l.includes('WARNING:'));
  const candidate = (errorLines.length > 0 ? errorLines.join(' ') : lines.slice(-2).join(' ')).trim();

  if (candidate.includes('This post may not be comfortable for some audiences') || candidate.includes('Log in for access')) {
    return 'Video TikTok dibatasi usia atau memerlukan login.';
  }
  return candidate || raw.slice(-150);
}

// Helper to follow redirect for shortened URLs (vm/vt/t/etc) and get final URL
async function resolveRedirect(url) {
  let targetUrl = url;
  if (url.includes('tiktok.com') && (url.includes('vm.tiktok.com') || url.includes('vt.tiktok.com') || url.includes('/t/'))) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1'
        },
        signal: AbortSignal.timeout(10000)
      });
      targetUrl = res.url;
    } catch (e) {
      console.error('[TikTok resolve] Gagal follow redirect:', e.message);
    }
  }
  return targetUrl;
}

// Metadata via TikWM API (sangat cepat, mendukung video age-restricted/sensitive tanpa cookies)
async function getMetadataTikWM(url) {
  const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`;
  const res = await fetch(apiUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(6000)
  });
  if (!res.ok) throw new Error(`TikWM HTTP ${res.status}`);
  const json = await res.json();
  if (json.code !== 0 || !json.data) {
    throw new Error(json.msg || 'TikWM tidak menemukan data video');
  }
  const d = json.data;
  return {
    id: d.id,
    title: d.title || '',
    description: d.title || '',
    uploader: (d.author && (d.author.nickname || d.author.unique_id)) || 'unknown',
    uploader_id: (d.author && d.author.unique_id) || 'unknown',
    uploader_url: d.author && d.author.unique_id ? `https://www.tiktok.com/@${d.author.unique_id}` : '',
    thumbnail: d.cover || '',
    webpage_url: `https://www.tiktok.com/@${d.author?.unique_id || 'user'}/video/${d.id}`,
    playUrl: d.play
  };
}

// Helper to normalize URL to mobile format /v/ID for fallback yt-dlp metadata
async function resolveAndNormalizeUrl(url) {
  const targetUrl = await resolveRedirect(url);
  const videoIdMatch = targetUrl.match(/\/video\/(\d+)/) || targetUrl.match(/\/v\/(\d+)/);
  if (videoIdMatch) {
    const videoId = videoIdMatch[1];
    return `https://m.tiktok.com/v/${videoId}`;
  }
  return targetUrl;
}

// Fetch metadata - multi-tiered: oEmbed -> TikWM -> yt-dlp
async function getMetadata(url) {
  // 1. Coba oEmbed resmi
  try {
    const targetUrl = await resolveRedirect(url);
    const videoIdMatch = targetUrl.match(/\/video\/(\d+)/) || targetUrl.match(/\/v\/(\d+)/);
    if (videoIdMatch) {
      const videoId = videoIdMatch[1];
      const queryUrl = `https://www.tiktok.com/oembed?url=https://www.tiktok.com/@user/video/${videoId}`;
      const oembedRes = await fetch(queryUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        },
        signal: AbortSignal.timeout(6000)
      });
      if (oembedRes.ok) {
        const oembed = await oembedRes.json();
        // Pastikan bukan payload kosong untuk konten restricted (title: "", author_name: "@")
        if (oembed.title && oembed.author_unique_id) {
          return {
            id: videoId,
            title: oembed.title || '',
            description: oembed.title || '',
            uploader: oembed.author_name || 'unknown',
            uploader_id: oembed.author_unique_id || 'unknown',
            uploader_url: oembed.author_url || '',
            thumbnail: oembed.thumbnail_url || '',
            webpage_url: `https://www.tiktok.com/@${oembed.author_unique_id}/video/${videoId}`
          };
        }
      }
    }
  } catch (_) {}

  // 2. Coba TikWM API (cepat & mendukung video sensitif/restricted)
  try {
    const tikwmMeta = await getMetadataTikWM(url);
    if (tikwmMeta && (tikwmMeta.title || tikwmMeta.id)) {
      return tikwmMeta;
    }
  } catch (e) {
    console.warn('[TikTok getMetadata TikWM fallback gagal]:', e.message);
  }

  // 3. Fallback terakhir ke yt-dlp
  return getMetadataFallback(url);
}

// Fallback metadata extraction using yt-dlp with mobile URL format
async function getMetadataFallback(url) {
  const normalizedUrl = await resolveAndNormalizeUrl(url);
  return new Promise((resolve, reject) => {
    const args = ['--dump-json', '--no-playlist', '--impersonate', 'chrome', normalizedUrl];
    const proc = spawn(YTDLP, args, {
      env: { ...process.env, PYTHONWARNINGS: 'ignore' }
    });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { proc.kill(); reject(new Error('yt-dlp metadata timeout')); }, SPAWN_TIMEOUT);
    proc.stdout.on('data', d => stdout += d);
    proc.stderr.on('data', d => stderr += d);
    proc.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error('Gagal ambil metadata TikTok: ' + sanitizeErrorOutput(stderr)));
      try {
        const json = JSON.parse(stdout.trim());
        resolve({
          id: json.id,
          title: json.title || '',
          description: json.description || '',
          uploader: json.uploader || 'unknown',
          uploader_id: json.uploader_id || 'unknown',
          thumbnail: json.thumbnail || '',
          webpage_url: json.webpage_url || ''
        });
      }
      catch (e) { reject(new Error('Gagal parse metadata: ' + e.message)); }
    });
    proc.on('error', (e) => {
      clearTimeout(timer);
      if (e.code === 'ENOENT') {
        reject(new Error(`Executable yt-dlp tidak ditemukan di sistem (${YTDLP}). Pastikan yt-dlp terpasang di /usr/local/bin/yt-dlp.`));
      } else {
        reject(e);
      }
    });
  });
}

// Download video langsung via TikWM (CDN direct MP4 stream tanpa watermark)
async function downloadViaTikWM(url, outputPath) {
  const meta = await getMetadataTikWM(url);
  if (!meta.playUrl) throw new Error('TikWM tidak memiliki URL unduhan video langsung');

  const vidRes = await fetch(meta.playUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    },
    signal: AbortSignal.timeout(60000)
  });
  if (!vidRes.ok) throw new Error(`TikWM CDN stream gagal (HTTP ${vidRes.status})`);

  const fileStream = fs.createWriteStream(outputPath);
  await pipeline(vidRes.body, fileStream);

  const stat = fs.statSync(outputPath);
  if (stat.size < 10000) {
    throw new Error(`File video hasil download terlalu kecil (${stat.size} bytes)`);
  }

  return {
    videoPath: outputPath,
    author: meta.uploader || meta.uploader_id || 'unknown',
    authorHandle: meta.uploader_id || '',
    title: meta.title || '',
    description: meta.description || ''
  };
}

// Download via yt-dlp
function downloadVideo(url, outputPath) {
  return new Promise((resolve, reject) => {
    const args = [
      '-f', 'best[ext=mp4]/best',
      '-o', outputPath,
      '--no-playlist',
      '--no-warnings',
      '--impersonate', 'chrome',
      '--referer', 'https://www.tiktok.com/',
      '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      '--print', 'after_move:filepath',
      url
    ];
    const proc = spawn(YTDLP, args, {
      env: { ...process.env, PYTHONWARNINGS: 'ignore' }
    });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { proc.kill(); reject(new Error('yt-dlp download timeout')); }, SPAWN_TIMEOUT);
    proc.stdout.on('data', d => stdout += d);
    proc.stderr.on('data', d => stderr += d);
    proc.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error('yt-dlp download gagal: ' + sanitizeErrorOutput(stderr)));
      const filepath = stdout.trim().split('\n').pop();
      resolve(filepath);
    });
    proc.on('error', (e) => {
      clearTimeout(timer);
      if (e.code === 'ENOENT') {
        reject(new Error(`Executable yt-dlp tidak ditemukan di sistem (${YTDLP}). Pastikan yt-dlp terpasang di /usr/local/bin/yt-dlp.`));
      } else {
        reject(e);
      }
    });
  });
}

// Download TikTok video - Primary: TikWM (No-watermark, bypasses age-gate & cookies) -> Fallback: yt-dlp
async function downloadTikTok(url) {
  if (!fs.existsSync(RAW_VIDEOS_DIR)) fs.mkdirSync(RAW_VIDEOS_DIR, { recursive: true });

  const ext = 'mp4';
  const outName = 'tiktok_' + Date.now() + '.' + ext;
  const outPath = path.join(RAW_VIDEOS_DIR, outName);

  // 1. Coba TikWM dulu (Sangat handal untuk video yang dibatasi usia / login gate TikTok)
  try {
    const res = await downloadViaTikWM(url, outPath);
    return res;
  } catch (err) {
    console.warn('[TikTok download via TikWM gagal, mencoba fallback yt-dlp]:', err.message);
    // Hapus file partial jika ada
    try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch (_) {}
  }

  // 2. Fallback: yt-dlp
  try {
    const meta = await getMetadata(url);
    const uploader = meta.uploader_id || meta.uploader || 'user';
    const cleanUploader = String(uploader).replace(/^@/, '');
    const downloadUrl = `https://www.tiktok.com/@${cleanUploader}/video/${meta.id}`;
    const author = meta.uploader || 'unknown';

    const videoPath = await downloadVideo(downloadUrl, outPath);

    return {
      videoPath,
      author,
      authorHandle: cleanUploader || '',
      title: meta.title || '',
      description: meta.description || ''
    };
  } catch (ytErr) {
    try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch (_) {}
    throw ytErr;
  }
}

module.exports = { downloadTikTok, getMetadata, YTDLP };
