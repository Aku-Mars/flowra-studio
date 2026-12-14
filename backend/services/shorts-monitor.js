// Flowra Studio — Automated Multi-Channel Video Performance Monitor
// Monitors the 5 latest published videos from ALL channels owned by Super Admin (User ID: 1)
// Batch queries YouTube Data API v3 (consumes exactly 1 query unit)
// Tracks velocity, growth deltas (today & recent), engagement ratios, and stores time-series snapshots

const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');
const db = require('../db/database');
const youtubeAuth = require('./youtube-auth');
const { recordQuotaUsage } = require('./quota-monitor');
const { DATA_DIR } = require('./asset-paths');

const SNAPSHOT_FILE = path.join(DATA_DIR, 'video_monitor_snapshots.json');
const LATEST_FILE = path.join(DATA_DIR, 'latest_video_monitor.json');
const MAX_SNAPSHOTS = 140;

/**
 * Load snapshot history from persistent JSON file.
 */
function loadSnapshotHistory() {
  try {
    if (fs.existsSync(SNAPSHOT_FILE)) {
      const raw = fs.readFileSync(SNAPSHOT_FILE, 'utf8');
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data;
    }
  } catch (err) {
    console.warn('[video-monitor] Failed to load snapshot history:', err.message);
  }
  return [];
}

/**
 * Save snapshot history safely.
 */
function saveSnapshotHistory(history) {
  try {
    fs.mkdirSync(path.dirname(SNAPSHOT_FILE), { recursive: true });
    const trimmed = history.slice(-MAX_SNAPSHOTS);
    fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify(trimmed, null, 2), 'utf8');
  } catch (err) {
    console.error('[video-monitor] Failed to save snapshot history:', err.message);
  }
}

/**
 * Format numbers with Indonesian thousand separator.
 */
function fmtNum(n) {
  return Number(n || 0).toLocaleString('id-ID');
}

/**
 * Format timestamp into Indonesian WIB date string.
 */
function formatWib(tsSec) {
  if (!tsSec) return '-';
  const d = new Date(tsSec * 1000);
  const formatter = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  return `${formatter.format(d)} WIB`;
}

/**
 * Safely escapes HTML special characters for Telegram Bot HTML parse mode.
 */
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Queries all channels belonging to the Super Admin (user_id = 1 or role = 'super_admin').
 */
function getSuperAdminChannels() {
  try {
    return db.prepare(`
      SELECT c.id, c.user_id, c.title, c.channel_id as youtube_channel_id, c.auto_reply_niche
      FROM channels c
      JOIN users u ON c.user_id = u.id
      WHERE u.id = 1 OR u.role = 'super_admin'
      ORDER BY c.id ASC
    `).all();
  } catch (err) {
    console.warn('[video-monitor] Fallback channel query:', err.message);
    return db.prepare(`SELECT id, user_id, title, channel_id as youtube_channel_id, auto_reply_niche FROM channels WHERE user_id = 1 ORDER BY id ASC`).all();
  }
}

/**
 * Queries the 5 latest published videos for each channel of Super Admin.
 */
function getMonitoredTasks() {
  const channels = getSuperAdminChannels();
  const allTasks = [];

  for (const ch of channels) {
    const rows = db.prepare(`
      SELECT t.id, t.channel_id, t.metadata_title, t.youtube_video_id, t.scheduled_at, t.updated_at,
             t.render_options, t.kind, t.hook_mode, t.hook_text
      FROM tasks t
      WHERE t.channel_id = ? AND t.status = 'completed' AND t.youtube_video_id IS NOT NULL
      ORDER BY COALESCE(t.scheduled_at, t.updated_at) DESC, t.id DESC
      LIMIT 5
    `).all(ch.id);

    for (const r of rows) {
      let isShort = true;
      try {
        const opts = JSON.parse(r.render_options || '{}');
        if (opts.video_type === 'long') isShort = false;
      } catch (_) {}

      allTasks.push({
        id: r.id,
        channelId: ch.id,
        channelTitle: ch.title || `Channel #${ch.id}`,
        channelYtId: ch.youtube_channel_id,
        niche: ch.auto_reply_niche || 'Umum',
        videoId: r.youtube_video_id,
        title: r.metadata_title || `Video #${r.id}`,
        scheduledAt: r.scheduled_at || r.updated_at,
        isShort,
        formatLabel: isShort ? '⚡ Shorts' : '🎬 Regular Video',
        hookMode: r.hook_mode || 'none',
        hookText: r.hook_text || ''
      });
    }
  }

  return allTasks;
}

/**
 * Fetch live statistics from YouTube Data API v3 in 1 single batch query.
 * Strictly consumes exactly 1 query unit from the 10,000 queries/day bucket.
 */
async function fetchYouTubeStats(tasks) {
  if (!tasks || tasks.length === 0) return {};

  const videoIds = tasks.map(t => t.videoId).filter(Boolean);
  if (videoIds.length === 0) return {};

  try {
    // Dynamically find first authenticated channel with valid OAuth tokens
    const adminChannels = getSuperAdminChannels();
    let auth = null;
    let authChannelId = null;
    for (const ch of adminChannels) {
      try {
        auth = await youtubeAuth.getClientForChannel(ch.id);
        authChannelId = ch.id;
        break;
      } catch (_) {}
    }
    if (!auth) {
      throw new Error('Tidak ada channel terhubung dengan kredensial YouTube aktif.');
    }
    const yt = google.youtube({ version: 'v3', auth });

    const res = await yt.videos.list({
      part: ['snippet', 'statistics'],
      id: videoIds.join(',')
    });

    // Record 1 query unit strictly
    recordQuotaUsage(authChannelId, 1, 'videos.list (multi-channel video monitor)', 'youtube_queries');

    const statsMap = {};
    const items = res.data?.items || [];
    for (const item of items) {
      statsMap[item.id] = {
        views: parseInt(item.statistics?.viewCount || '0', 10),
        likes: parseInt(item.statistics?.likeCount || '0', 10),
        comments: parseInt(item.statistics?.commentCount || '0', 10),
        publishedAt: item.snippet?.publishedAt
      };
    }
    return statsMap;
  } catch (err) {
    console.error('[video-monitor] YouTube API fetch failed:', err.message);
    throw err;
  }
}

/**
 * Main monitoring analyzer: aggregates live stats, calculates deltas & velocities, saves snapshot.
 */
async function getVideoMonitorReport() {
  const channels = getSuperAdminChannels();
  const tasks = getMonitoredTasks();
  const liveStats = await fetchYouTubeStats(tasks);
  const nowSec = Math.floor(Date.now() / 1000);
  const history = loadSnapshotHistory();
  const lastSnapshot = history.length > 0 ? history[history.length - 1] : null;

  // Earliest snapshot today (for delta_today)
  const todayStartSec = nowSec - (nowSec % 86400);
  const earliestToday = history.find(h => h.timestamp >= todayStartSec) || history[0] || null;

  const currentSnapshotItems = {};
  const processed = [];

  for (const t of tasks) {
    const s = liveStats[t.videoId] || { views: 0, likes: 0, comments: 0 };
    const prevItem = lastSnapshot?.items?.[t.videoId] || null;
    const baseTodayItem = earliestToday?.items?.[t.videoId] || null;

    const ageHours = Math.max(0.1, (nowSec - t.scheduledAt) / 3600);
    const velocity = Math.round(s.views / ageHours); // views per hour since publish
    const deltaRecent = prevItem ? (s.views - prevItem.views) : 0;
    const deltaToday = baseTodayItem ? (s.views - baseTodayItem.views) : 0;
    const likeRatio = s.views > 0 ? ((s.likes / s.views) * 100).toFixed(1) : '0.0';

    let statusBadge = '⏳ Seeding';
    if (s.views >= 3000) {
      statusBadge = '🔥 Algoritma Spike';
    } else if (velocity >= 40) {
      statusBadge = '🚀 Naik Cepat';
    } else if (s.views === 0) {
      statusBadge = '❄️ Pending Feed Test';
    } else {
      statusBadge = '🌱 Stabil Bertumbuh';
    }

    const item = {
      ...t,
      views: s.views,
      likes: s.likes,
      comments: s.comments,
      deltaRecent,
      deltaToday,
      velocity,
      ageHours: parseFloat(ageHours.toFixed(1)),
      likeRatio,
      statusBadge
    };

    processed.push(item);
    currentSnapshotItems[t.videoId] = {
      channelId: t.channelId,
      views: s.views,
      likes: s.likes,
      comments: s.comments,
      velocity,
      timestamp: nowSec
    };
  }

  // Group processed tasks by channel
  const channelReports = [];
  for (const ch of channels) {
    const chTasks = processed.filter(p => p.channelId === ch.id);
    const totalViews = chTasks.reduce((acc, v) => acc + v.views, 0);
    const totalLikes = chTasks.reduce((acc, v) => acc + v.likes, 0);
    const avgViews = chTasks.length > 0 ? Math.round(totalViews / chTasks.length) : 0;
    const avgVelocity = chTasks.length > 0 ? Math.round(chTasks.reduce((acc, v) => acc + v.velocity, 0) / chTasks.length) : 0;
    const topVideo = [...chTasks].sort((a, b) => b.views - a.views)[0] || null;

    channelReports.push({
      channelId: ch.id,
      channelTitle: ch.title,
      niche: ch.auto_reply_niche || 'Umum',
      tasks: chTasks,
      totalViews,
      totalLikes,
      avgViews,
      avgVelocity,
      topVideo
    });
  }

  // Push new snapshot to history
  const snapshotData = {
    timestamp: nowSec,
    dateStr: formatWib(nowSec),
    totalChannels: channels.length,
    totalVideos: processed.length,
    items: currentSnapshotItems
  };

  history.push(snapshotData);
  saveSnapshotHistory(history);

  const reportResult = {
    timestamp: nowSec,
    timestampWib: formatWib(nowSec),
    lastSnapshotWib: lastSnapshot?.dateStr || 'Pertama Kali',
    totalChannels: channels.length,
    activeChannelsCount: channelReports.filter(c => c.tasks.length > 0).length,
    grandTotalViews: processed.reduce((acc, v) => acc + v.views, 0),
    grandTotalLikes: processed.reduce((acc, v) => acc + v.likes, 0),
    channels: channelReports,
    allTasks: processed
  };

  try {
    fs.writeFileSync(LATEST_FILE, JSON.stringify(reportResult, null, 2), 'utf8');
  } catch (_) {}

  return reportResult;
}

/**
 * Formats a clean, executive Telegram HTML card following Mars Workspace standards.
 * Supports channel-specific tabs to strictly stay well under Telegram's 4,096 char limit.
 */
function formatVideoMonitorCard(report, channelFilter = 'akumars') {
  const { channels, timestampWib, grandTotalViews, grandTotalLikes, activeChannelsCount, lastSnapshotWib } = report;

  // Resolve target channel if filtered
  let targetChannel = null;
  const fLower = String(channelFilter || 'akumars').toLowerCase().trim();
  if (fLower !== 'all' && fLower !== 'portofolio') {
    targetChannel = channels.find(c => 
      String(c.channelId) === fLower || 
      c.channelTitle.toLowerCase().includes(fLower) || 
      (fLower === 'akumars' && c.channelTitle.toLowerCase().includes('mars'))
    );
  }

  // 1. IF SPECIFIC CHANNEL (e.g. AKU MARS, Xymphonys, GrizzC)
  if (targetChannel && targetChannel.tasks.length > 0) {
    const ch = targetChannel;
    let chEmoji = '📺';
    if (ch.channelTitle.toLowerCase().includes('mars') || ch.channelId === 4 || ch.channelId === 13) chEmoji = '🎮';
    else if (ch.channelTitle.toLowerCase().includes('xymphonys') || ch.channelId === 5) chEmoji = '🎵';

    const header = `<blockquote>📊 <b>FLOWRA STUDIO — MONITOR PERFORMA: ${chEmoji} ${escapeHtml(ch.channelTitle)}</b></blockquote>`;
    const metaBlock = (
      `<blockquote>` +
      `• <b>Niche:</b> ${escapeHtml(ch.niche)} • <b>5 Video Terbaru</b>\n` +
      `• <b>Total Views:</b> <b>${fmtNum(ch.totalViews)}</b> views <i>(Rerata: ${fmtNum(ch.avgViews)})</i>\n` +
      `• <b>Rerata Kecepatan:</b> ⚡ <code>${ch.avgVelocity} views/jam</code> • <b>Likes:</b> <b>${fmtNum(ch.totalLikes)}</b>\n` +
      `• <b>Pembaruan:</b> <code>${timestampWib}</code> <i>(Pembanding: ${lastSnapshotWib})</i>` +
      `</blockquote>`
    );

    const videoBlocks = ch.tasks.map((t, idx) => {
      const cleanTitle = escapeHtml(t.title);
      const shortTitle = cleanTitle.length > 40 ? cleanTitle.slice(0, 40) + '…' : cleanTitle;
      const growthParts = [];
      if (t.deltaToday > 0) growthParts.push(`+${fmtNum(t.deltaToday)} hari ini`);
      if (t.deltaRecent > 0 && t.deltaRecent !== t.deltaToday) growthParts.push(`+${fmtNum(t.deltaRecent)} baru saja`);
      const growthStr = growthParts.length > 0 ? ` <i>(${growthParts.join(' • ')})</i>` : '';

      return (
        `<blockquote>` +
        `<b>${idx + 1}. [#${t.id}]</b> <a href="https://youtu.be/${t.videoId}">${shortTitle}</a>\n` +
        `↳ 👁️ <b>${fmtNum(t.views)}</b> views${growthStr} • ⚡ <code>${t.velocity} views/jam</code>\n` +
        `↳ 👍 ${fmtNum(t.likes)} likes (${t.likeRatio}%) • ⏳ ${t.ageHours} jam lalu • <b>${t.statusBadge}</b>` +
        `</blockquote>`
      );
    }).join('\n');

    const footer = `<blockquote>💡 <i>Gunakan tombol di bawah untuk beralih saluran atau melihat ringkasan portofolio.</i></blockquote>`;

    return [header, metaBlock, videoBlocks, footer].join('\n');
  }

  // 2. IF 'ALL' / 'PORTOFOLIO' (Executive Portfolio Summary - ~1,200 chars)
  const topOverall = [...report.allTasks].sort((a, b) => b.views - a.views)[0];
  const topOverallStr = topOverall 
    ? `• 🌟 <b>Top Video:</b> <a href="https://youtu.be/${topOverall.videoId}">[#${topOverall.id}]</a> <b>${fmtNum(topOverall.views)}</b> views <i>(${escapeHtml(topOverall.channelTitle)})</i>\n`
    : '';

  const header = `<blockquote>📊 <b>FLOWRA STUDIO — MONITOR PERFORMA PORTOFOLIO</b></blockquote>`;
  const snapshotBlock = (
    `<blockquote>` +
    `• <b>Fokus:</b> 5 Video Terbaru Semua Channel Super Admin (@akumars)\n` +
    `• <b>Pembaruan:</b> <code>${timestampWib}</code> <i>(Pembanding: ${lastSnapshotWib})</i>` +
    `</blockquote>`
  );

  const portfolioBlock = (
    `<blockquote>` +
    `📈 <b>RINGKASAN PORTOFOLIO SUPER ADMIN:</b>\n` +
    `• Channel Aktif: <b>${activeChannelsCount}</b> Saluran\n` +
    `• Akumulasi Views (5 Video Terbaru): <b>${fmtNum(grandTotalViews)}</b> views\n` +
    `• Akumulasi Likes: <b>${fmtNum(grandTotalLikes || 0)}</b> likes\n` +
    topOverallStr +
    `• Quota YouTube Data API: <b>1 Unit Batch</b> (Terpelihara hemat)` +
    `</blockquote>`
  );

  const channelSummaryLines = channels
    .filter(c => c.tasks.length > 0)
    .map(c => {
      let chEmoji = '📺';
      if (c.channelTitle.toLowerCase().includes('mars') || c.channelId === 4 || c.channelId === 13) chEmoji = '🎮';
      else if (c.channelTitle.toLowerCase().includes('xymphonys') || c.channelId === 5) chEmoji = '🎵';

      const topVid = c.topVideo;
      const topStr = topVid 
        ? `  ↳ 🌟 Top: <a href="https://youtu.be/${topVid.videoId}">[#${topVid.id}] ${escapeHtml(topVid.title.slice(0, 26))}…</a> (${fmtNum(topVid.views)} views)`
        : '';
      return (
        `• ${chEmoji} <b>${escapeHtml(c.channelTitle)}:</b> <b>${fmtNum(c.totalViews)}</b> views • ⚡ <code>${c.avgVelocity} v/jam</code>\n` +
        topStr
      );
    }).join('\n');

  const channelListBlock = (
    `<blockquote>` +
    `📺 <b>PERFORMA PER SALURAN:</b>\n` +
    channelSummaryLines +
    `</blockquote>`
  );

  const footer = `<blockquote>💡 <i>Pilih tombol channel di bawah untuk melihat rincian lengkap 5 video.</i></blockquote>`;

  return [header, snapshotBlock, portfolioBlock, channelListBlock, footer].join('\n');
}

// Aliases for backwards compatibility
const getShortsMonitorReport = getVideoMonitorReport;
const formatShortsMonitorCard = formatVideoMonitorCard;

// Standalone CLI execution
if (require.main === module) {
  const args = process.argv.slice(2);
  const chArgIdx = args.indexOf('--channel');
  const channelFilter = chArgIdx !== -1 && args[chArgIdx + 1] ? args[chArgIdx + 1] : 'akumars';

  getVideoMonitorReport()
    .then(report => {
      if (args.includes('--json')) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(formatVideoMonitorCard(report, channelFilter));
      }
      process.exit(0);
    })
    .catch(err => {
      console.error('Video Monitor Error:', err);
      process.exit(1);
    });
}

module.exports = {
  getVideoMonitorReport,
  formatVideoMonitorCard,
  getShortsMonitorReport,
  formatShortsMonitorCard,
  getMonitoredTasks,
  fetchYouTubeStats
};
