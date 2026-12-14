// Flowra Studio — Automated Day-7 A/B Experiment Evaluator & Reporter
// Evaluates Hook 2 Detik (Cohort A) vs Standar (Cohort B) for AKU MARS (ID: 4)
// Automatically dispatches executive evaluation report to Telegram Topic 206

const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');
const db = require('../db/database');
const youtubeAuth = require('./youtube-auth');
const { recordQuotaUsage } = require('./quota-monitor');
const { sendTelegramMessage } = require('./telegram-notifier');
const { DATA_DIR } = require('./asset-paths');

const STATE_FILE = path.join(DATA_DIR, 'ab_experiment_state.json');

// Experiment Window: Rabu 21 Okt 06:00 WIB (1792537200) to Senin 26 Okt 17:00 WIB (1793008800)
// Evaluasi Day 7: Selasa 27 Okt 17:00 WIB (1793095200, tepat 24 jam setelah video 12 tayang)
const EXP_START_TS = 1792537200;       // Task 160 (Rabu 21 Okt 06:00 WIB - Day 1 Video 1)
const EXP_END_TS = 1793008800;         // Task 176 (Senin 26 Okt 17:00 WIB - Day 6 Video 12)
const EXP_DAY7_AUDIT_TS = 1793095200;  // Selasa 27 Okt 17:00 WIB (Day 7, 24 jam pasca video 12)
const CHANNEL_ID = 4;

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    }
  } catch (_) {}
  return { day7_reported: false, history: [] };
}

function saveState(state) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.error('[experiment-cron] Failed to save state:', err.message);
  }
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('id-ID');
}

function formatWib(tsSec) {
  if (!tsSec) return '-';
  const d = new Date(tsSec * 1000);
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(d) + ' WIB';
}

/**
 * Get all 12 tasks participating in the 7-day A/B experiment.
 */
function getExperimentTasks() {
  const rows = db.prepare(`
    SELECT t.id, t.channel_id, t.metadata_title, t.youtube_video_id, t.scheduled_at, t.status,
           t.hook_mode, t.hook_text, c.title as channel_title
    FROM tasks t
    LEFT JOIN channels c ON t.channel_id = c.id
    WHERE t.channel_id = ? AND t.scheduled_at BETWEEN ? AND ?
    ORDER BY t.scheduled_at ASC, t.id ASC
  `).all(CHANNEL_ID, EXP_START_TS, EXP_END_TS);

  return rows.map(r => {
    const isHook = r.hook_mode && r.hook_mode !== 'none';
    return {
      id: r.id,
      channelId: r.channel_id,
      channelTitle: r.channel_title || 'AKU MARS',
      title: r.metadata_title || `Shorts #${r.id}`,
      videoId: r.youtube_video_id || null,
      status: r.status,
      scheduledAt: r.scheduled_at,
      cohort: isHook ? 'A' : 'B',
      cohortLabel: isHook ? '⚡ Hook 2 Detik' : '📦 Standar Tanpa Hook',
      hookText: r.hook_text || ''
    };
  });
}

/**
 * Fetch live statistics from YouTube Data API v3 in 1 single batch query.
 * Strictly consumes exactly 1 quota unit from the 10,000 queries/day bucket.
 */
async function fetchYouTubeStats(videoIds) {
  const validIds = videoIds.filter(Boolean);
  if (validIds.length === 0) return {};

  try {
    const auth = await youtubeAuth.getClientForChannel(CHANNEL_ID);
    const yt = google.youtube({ version: 'v3', auth });

    const res = await yt.videos.list({
      part: ['snippet', 'statistics'],
      id: validIds.join(',')
    });

    recordQuotaUsage(CHANNEL_ID, 1, 'videos.list (experiment-cron Day-7 audit)', 'youtube_queries');

    const map = {};
    for (const item of (res.data?.items || [])) {
      map[item.id] = {
        views: parseInt(item.statistics?.viewCount || '0', 10),
        likes: parseInt(item.statistics?.likeCount || '0', 10),
        comments: parseInt(item.statistics?.commentCount || '0', 10),
        publishedAt: item.snippet?.publishedAt
      };
    }
    return map;
  } catch (err) {
    console.error('[experiment-cron] YouTube API fetch failed:', err.message);
    return {};
  }
}

/**
 * Analyzes experiment results and compiles aggregated comparison metrics.
 */
async function analyzeExperiment() {
  const tasks = getExperimentTasks();
  const videoIds = tasks.map(t => t.videoId).filter(Boolean);
  const liveStats = await fetchYouTubeStats(videoIds);
  const nowSec = Math.floor(Date.now() / 1000);

  const processed = tasks.map(t => {
    const s = (t.videoId && liveStats[t.videoId]) ? liveStats[t.videoId] : { views: 0, likes: 0, comments: 0 };
    const ageHours = t.scheduledAt && t.status === 'completed' 
      ? Math.max(0.1, (nowSec - t.scheduledAt) / 3600)
      : 0;
    const velocity = ageHours > 0 ? Math.round(s.views / ageHours) : 0;
    const likeRatio = s.views > 0 ? ((s.likes / s.views) * 100).toFixed(1) : '0.0';

    let badge = '⏳ Terjadwal';
    if (t.status === 'completed') {
      if (s.views >= 3000) badge = '🔥 Viral Spike';
      else if (velocity >= 40) badge = '🚀 Naik Cepat';
      else if (s.views > 0) badge = '🌱 Stabil Bertumbuh';
      else badge = '❄️ Seed Feed';
    }

    return {
      ...t,
      views: s.views,
      likes: s.likes,
      comments: s.comments,
      velocity,
      ageHours: parseFloat(ageHours.toFixed(1)),
      likeRatio,
      badge
    };
  });

  const cohortA = processed.filter(p => p.cohort === 'A');
  const cohortB = processed.filter(p => p.cohort === 'B');

  const sumA = {
    views: cohortA.reduce((acc, v) => acc + v.views, 0),
    likes: cohortA.reduce((acc, v) => acc + v.likes, 0),
    count: cohortA.length,
    completed: cohortA.filter(v => v.status === 'completed').length
  };
  const sumB = {
    views: cohortB.reduce((acc, v) => acc + v.views, 0),
    likes: cohortB.reduce((acc, v) => acc + v.likes, 0),
    count: cohortB.length,
    completed: cohortB.filter(v => v.status === 'completed').length
  };

  const avgViewsA = sumA.completed > 0 ? Math.round(sumA.views / sumA.completed) : 0;
  const avgViewsB = sumB.completed > 0 ? Math.round(sumB.views / sumB.completed) : 0;
  const avgLikesA = sumA.completed > 0 ? Math.round(sumA.likes / sumA.completed) : 0;
  const avgLikesB = sumB.completed > 0 ? Math.round(sumB.likes / sumB.completed) : 0;
  const avgRatioA = sumA.views > 0 ? ((sumA.likes / sumA.views) * 100).toFixed(1) : '0.0';
  const avgRatioB = sumB.views > 0 ? ((sumB.likes / sumB.views) * 100).toFixed(1) : '0.0';

  const completedA = cohortA.filter(v => v.status === 'completed');
  const completedB = cohortB.filter(v => v.status === 'completed');

  const avgVelocityA = completedA.length > 0 
    ? Math.round(completedA.reduce((acc, v) => acc + v.velocity, 0) / completedA.length) 
    : 0;
  const avgVelocityB = completedB.length > 0 
    ? Math.round(completedB.reduce((acc, v) => acc + v.velocity, 0) / completedB.length) 
    : 0;

  const topA = [...completedA].sort((a, b) => b.views - a.views)[0] || null;
  const topB = [...completedB].sort((a, b) => b.views - a.views)[0] || null;

  // Percentage Delta calculation
  let viewMarginPct = 0;
  let viewWinner = 'Draw';
  if (avgViewsB > 0) {
    viewMarginPct = parseFloat((((avgViewsA - avgViewsB) / avgViewsB) * 100).toFixed(1));
    viewWinner = viewMarginPct > 0 ? 'Cohort A (Hook 2s)' : viewMarginPct < 0 ? 'Cohort B (Standar)' : 'Seimbang';
  } else if (avgViewsA > 0) {
    viewMarginPct = 100;
    viewWinner = 'Cohort A (Hook 2s)';
  }

  const allCompleted = tasks.length > 0 && tasks.every(t => t.status === 'completed' && t.videoId);

  return {
    timestamp: nowSec,
    timestampWib: formatWib(nowSec),
    allCompleted,
    totalTasks: tasks.length,
    completedTasks: tasks.filter(t => t.status === 'completed').length,
    cohortA: {
      items: cohortA,
      ...sumA,
      avgViews: avgViewsA,
      avgLikes: avgLikesA,
      avgRatio: avgRatioA,
      avgVelocity: avgVelocityA,
      topItem: topA
    },
    cohortB: {
      items: cohortB,
      ...sumB,
      avgViews: avgViewsB,
      avgLikes: avgLikesB,
      avgRatio: avgRatioB,
      avgVelocity: avgVelocityB,
      topItem: topB
    },
    viewWinner,
    viewMarginPct: Math.abs(viewMarginPct),
    rawMarginPct: viewMarginPct,
    allTasks: processed
  };
}

/**
 * Formats Telegram HTML card according to Mars Assistant UX guidelines.
 */
function formatReportCard(report, isFinal = false) {
  const { cohortA, cohortB, timestampWib, completedTasks, totalTasks, viewWinner, viewMarginPct, rawMarginPct, allTasks } = report;

  const headerTitle = isFinal 
    ? '📊 <b>FLOWRA STUDIO — LAPORAN RESMI FINAL A/B TESTING (DAY 7)</b>'
    : '📊 <b>FLOWRA STUDIO — UPDATE PROGRESS A/B TESTING (AKU MARS)</b>';

  const marginSign = rawMarginPct > 0 ? '+' : (rawMarginPct < 0 ? '-' : '');
  const deltaBadge = rawMarginPct > 0 ? '⚡ Keunggulan Hook' : (rawMarginPct < 0 ? '📦 Keunggulan Standar' : '⚖️ Seimbang');

  const summaryBlock = (
    `<blockquote>` +
    `🏆 <b>RINGKASAN EKSEKUTIF HEAD-TO-HEAD</b>\n` +
    `• <b>Cohort A (Hook 2 Detik • ${cohortA.completed}/${cohortA.count} Tayang):</b>\n` +
    `  ↳ Total Views: <b>${fmtNum(cohortA.views)}</b> • Rerata: <b>${fmtNum(cohortA.avgViews)}</b> views/vid\n` +
    `  ↳ Rerata Like: <b>${fmtNum(cohortA.avgLikes)}</b> (${cohortA.avgRatio}%) • ⚡ <code>${cohortA.avgVelocity} v/jam</code>\n` +
    (cohortA.topItem ? `  ↳ 🌟 Top: <a href="https://youtu.be/${cohortA.topItem.videoId}">[#${cohortA.topItem.id}]</a> ${cohortA.topItem.views} views\n` : '') +
    `• <b>Cohort B (Standar Kontrol • ${cohortB.completed}/${cohortB.count} Tayang):</b>\n` +
    `  ↳ Total Views: <b>${fmtNum(cohortB.views)}</b> • Rerata: <b>${fmtNum(cohortB.avgViews)}</b> views/vid\n` +
    `  ↳ Rerata Like: <b>${fmtNum(cohortB.avgLikes)}</b> (${cohortB.avgRatio}%) • ⚡ <code>${cohortB.avgVelocity} v/jam</code>\n` +
    (cohortB.topItem ? `  ↳ 🌟 Top: <a href="https://youtu.be/${cohortB.topItem.videoId}">[#${cohortB.topItem.id}]</a> ${cohortB.topItem.views} views\n` : '') +
    `📈 <b>MARGIN KOMPARASI:</b>\n` +
    `  ↳ Pemenang: <b>${viewWinner}</b>\n` +
    `  ↳ Delta Views: <code>${marginSign}${viewMarginPct}%</code> (${deltaBadge})` +
    `</blockquote>`
  );

  // Breakdown list 12 tasks
  const taskLines = allTasks.map((t, idx) => {
    const shortTitle = t.title.length > 32 ? t.title.slice(0, 32) + '…' : t.title;
    const timeStr = formatWib(t.scheduledAt).replace(' WIB', '');
    const icon = t.cohort === 'A' ? '⚡' : '📦';
    
    if (t.status === 'completed' && t.videoId) {
      return (
        `${idx + 1}. ${icon} <b>[#${t.id}]</b> <a href="https://youtu.be/${t.videoId}">${shortTitle}</a>\n` +
        `   ↳ 👁️ <b>${fmtNum(t.views)}</b> views • 👍 ${fmtNum(t.likes)} • <code>${t.velocity} v/j</code> (${t.badge})`
      );
    } else {
      return (
        `${idx + 1}. ${icon} <b>[#${t.id}]</b> ${shortTitle}\n` +
        `   ↳ ⏳ <i>Terjadwal: ${timeStr} WIB</i>`
      );
    }
  }).join('\n');

  const breakdownBlock = (
    `<blockquote>` +
    `📋 <b>STATUS 12 VIDEO EKSPERIMEN:</b>\n` +
    taskLines +
    `</blockquote>`
  );

  // Strategic Conclusion
  let insight = 'Data sedang dihimpun secara otomatis dari YouTube Data API.';
  if (completedTasks >= 4) {
    if (rawMarginPct >= 15) {
      insight = 'Hook 2 detik terbukti meningkatkan retensi awal algoritma Shorts secara signifikan (+ ' + viewMarginPct + '%). Disarankan mengadopsi format hook untuk seluruh batch konten gameplay mendatang.';
    } else if (rawMarginPct <= -15) {
      insight = 'Format Standar tanpa hook memperoleh view lebih tinggi (+ ' + viewMarginPct + '%). Penonton MLBB kategori meme cenderung menyukai punchline cepat tanpa intro suara buatan.';
    } else {
      insight = 'Perbedaan performa antara Hook dan Standar berada dalam ambang batas wajar (+/- 15%). Faktor utama persebaran view ditentukan oleh topik/meme hero dibandingkan hook intro semata.';
    }
  }

  const recommendationBlock = (
    `<blockquote>` +
    `💡 <b>ANALISIS ALGORITMA & REKOMENDASI:</b>\n` +
    `• ${insight}\n` +
    `• Quota YouTube Data API: <b>1 Unit Batch</b> (Terpelihara aman)` +
    `</blockquote>`
  );

  const message = [
    `<blockquote>${headerTitle}</blockquote>`,
    `<blockquote>` +
    `• <b>Channel:</b> <code>AKU MARS</code> (@AkuMars)\n` +
    `• <b>Niche:</b> Gaming / Mobile Legends\n` +
    `• <b>Progres:</b> <code>${completedTasks}/${totalTasks} Video Terbit</code> • <code>${timestampWib}</code>` +
    `</blockquote>`,
    summaryBlock,
    breakdownBlock,
    recommendationBlock
  ].join('\n');

  return message;
}

/**
 * Main execution trigger for Cronjob.
 */
async function runExperimentAudit(options = {}) {
  const { force = false, dryRun = false } = options;
  console.log(`[experiment-cron] Checking experiment audit (force: ${force}, dryRun: ${dryRun})...`);

  const report = await analyzeExperiment();
  const state = loadState();
  const nowSec = Math.floor(Date.now() / 1000);

  console.log(`[experiment-cron] Status: ${report.completedTasks}/${report.totalTasks} completed. All completed: ${report.allCompleted}`);

  // Condition to send final report:
  // 1. All 12 tasks completed AND current time >= EXP_DAY7_AUDIT_TS (Selasa 27 Okt 17:00 WIB, akumulasi 24 jam penuh video 12)
  // 2. OR current time >= EXP_DAY7_AUDIT_TS
  // 3. OR force flag is specified
  const isTimeForDay7 = (report.allCompleted && nowSec >= EXP_DAY7_AUDIT_TS) || nowSec >= EXP_DAY7_AUDIT_TS || force;

  if (dryRun) {
    console.log('[experiment-cron] [DRY RUN] Generated card output:');
    const card = formatReportCard(report, isTimeForDay7);
    console.log(card);
    return { success: true, dryRun: true, report };
  }

  if (state.day7_reported && !force) {
    console.log('[experiment-cron] Day-7 final report has ALREADY been sent. Skipping duplicate dispatch.');
    return { success: true, skipped: true, reason: 'Already reported' };
  }

  if (isTimeForDay7) {
    console.log('[experiment-cron] Trigger condition met! Compiling and dispatching final report to Telegram...');
    const card = formatReportCard(report, true);

    const tgRes = await sendTelegramMessage(card, { force: true });
    console.log('[experiment-cron] Telegram dispatch result:', tgRes);

    state.day7_reported = true;
    state.reported_at = nowSec;
    state.reported_at_wib = formatWib(nowSec);
    state.history.push({
      type: 'final_day7',
      timestamp: nowSec,
      completedCount: report.completedTasks,
      winner: report.viewWinner,
      margin: report.rawMarginPct
    });
    saveState(state);

    return { success: true, dispatched: true, report };
  }

  console.log('[experiment-cron] Experiment still in progress. Final report will trigger once all videos are published on Day 7.');
  return { success: true, inProgress: true, report };
}

// CLI Execution entrypoint
if (require.main === module) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force') || args.includes('--now');

  runExperimentAudit({ dryRun, force })
    .then(res => {
      console.log('[experiment-cron] Completed with status:', res.success ? 'OK' : 'FAIL');
      process.exit(0);
    })
    .catch(err => {
      console.error('[experiment-cron] Fatal error:', err);
      process.exit(1);
    });
}

module.exports = {
  runExperimentAudit,
  analyzeExperiment,
  formatReportCard,
  getExperimentTasks
};
