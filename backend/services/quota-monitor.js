const fs = require('fs');
const path = require('path');
const { GoogleAuth } = require('google-auth-library');
const db = require('../db/database');
const { CONFIG_DIR } = require('./asset-paths');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const CACHE_TTL = 30000;
const DEFAULT_KEY_PATH = path.join(CONFIG_DIR, 'service-account.json');
let cachedResult = null;
let lastFetch = 0;
let cloudBillingUnavailable = false;
let billingDisabledUntil = 0;

/**
 * YouTube API quota cycle strictly resets at midnight Pacific Time (PT).
 * Handles daylight saving transitions (PDT: UTC-7, PST: UTC-8).
 */
function getMidnightPT(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
  const ptDateStr = formatter.format(d);
  for (const offset of ['-07:00', '-08:00']) {
    const candidate = new Date(`${ptDateStr}T00:00:00${offset}`);
    const hourStr = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hour12: false }).format(candidate);
    const hour = parseInt(hourStr, 10);
    if (hour === 0 || hour === 24) {
      return candidate;
    }
  }
  return new Date(`${ptDateStr}T00:00:00-07:00`);
}

function getQuotaLimitSetting() {
  const val = db.prepare('SELECT value FROM settings WHERE key=?').get('quota_limit')?.value;
  const parsed = val ? parseInt(val, 10) : 10000;
  return parsed >= 1000 ? parsed : 10000;
}

function getVideoUploadLimitSetting() {
  const val = db.prepare('SELECT value FROM settings WHERE key=?').get('video_upload_quota_limit')?.value;
  const parsed = val ? parseInt(val, 10) : 100;
  return parsed > 0 ? parsed : 100;
}

/**
 * Catat pemakaian kuota YouTube ke database secara instan & real-time.
 * @param {number|null} channelId
 * @param {number} units - Jumlah unit kuota (mis. 50 untuk comment, 1 untuk list, 1 untuk video_upload)
 * @param {string} operation - Nama operasi YouTube API (mis. 'comments.insert', 'videos.insert')
 * @param {'youtube_queries'|'video_upload'} quotaType - Tipe kuota
 */
function recordQuotaUsage(channelId, units = 1, operation = 'unknown', quotaType = 'youtube_queries') {
  try {
    const midnightPt = getMidnightPT();
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
    const cycleDate = formatter.format(midnightPt);
    db.prepare(`
      INSERT INTO quota_usage (channel_id, units_used, date, quota_type, operation)
      VALUES (?, ?, ?, ?, ?)
    `).run(channelId || null, units, cycleDate, quotaType, operation);
    cachedResult = null; // Invalidate cache agar request berikutnya langsung segar
  } catch (err) {
    console.error('[quota-monitor] Gagal recordQuotaUsage:', err.message);
  }
}

/**
 * Hitung ringkasan pemakaian kuota real-time dari database lokal untuk siklus PT aktif.
 */
function getRealtimeQuotaSummary() {
  const midnightPt = getMidnightPT();
  const cycleResetSec = Math.floor(midnightPt.getTime() / 1000);

  // 1. Video Uploads (Independen: kuota mandiri 100 video/hari)
  const uploadRow = db.prepare(`
    SELECT COALESCE(SUM(units_used), 0) as total
    FROM quota_usage
    WHERE quota_type='video_upload' AND created_at >= ?
  `).get(cycleResetSec);

  // Fallback: periksa upload_attempts yang benar-benar selesai diunggah pada siklus ini (bukan tasks.updated_at)
  const completedAttempts = db.prepare(`
    SELECT COUNT(*) as c
    FROM upload_attempts
    WHERE state='completed' AND finished_at >= ?
  `).get(cycleResetSec)?.c || 0;

  const uploadsUsed = Math.max(uploadRow?.total || 0, completedAttempts);
  const uploadsLimit = getVideoUploadLimitSetting();

  // 2. YouTube API Queries (Independen: kuota mandiri 10.000 queries/hari)
  const queryRow = db.prepare(`
    SELECT COALESCE(SUM(units_used), 0) as total
    FROM quota_usage
    WHERE quota_type IN ('youtube_queries', 'youtube_api') AND created_at >= ?
  `).get(cycleResetSec);

  // Fallback sinkronisasi: periksa comment_replies_log jika ada balasan yang belum tercatat di quota_usage (50 unit / reply)
  const commentsCount = db.prepare(`
    SELECT COUNT(*) as c
    FROM comment_replies_log
    WHERE created_at >= ?
  `).get(cycleResetSec)?.c || 0;

  const inferredCommentQueries = commentsCount * 50;
  const queriesUsed = Math.max(queryRow?.total || 0, inferredCommentQueries);
  const queriesLimit = getQuotaLimitSetting();

  return {
    available: true,
    queriesUsed,
    uploadsUsed,
    queriesLimit,
    uploadsLimit,
    cycleResetSec,
    cycleResetIso: midnightPt.toISOString(),
    fetchedAt: Date.now()
  };
}

async function fetchCloudQuotaLimits(client, projectId) {
  const limits = { queries: 10000, uploads: 100 };
  try {
    const response = await client.request({
      url: `https://serviceusage.googleapis.com/v1beta1/projects/${projectId}/services/youtube.googleapis.com/consumerQuotaMetrics`,
      params: { view: 'FULL' }
    });
    const metrics = response.data?.metrics || [];
    for (const m of metrics) {
      if (m.metric && m.metric.includes('youtube')) {
        const metricName = m.metric;
        const qLimits = m.quotaLimits || [];
        for (const l of qLimits) {
          if (l.unit === '1/d' && l.maxLimit) {
            const limitVal = parseInt(l.maxLimit, 10);
            if (metricName.includes('default') || metricName.includes('queries')) {
              limits.queries = limitVal;
            } else if (metricName.includes('video_insert') || metricName.includes('uploads')) {
              limits.uploads = limitVal;
            }
          }
        }
      }
    }
  } catch (_) {}
  return limits;
}

async function fetchYouTubeQuota() {
  if (cachedResult && (Date.now() - lastFetch) < CACHE_TTL) return cachedResult;

  const localSummary = getRealtimeQuotaSummary();

  if (cloudBillingUnavailable && Date.now() < billingDisabledUntil) {
    cachedResult = { ...localSummary, source: 'local_tracker' };
    lastFetch = Date.now();
    return cachedResult;
  }

  const settingPath = db.prepare('SELECT value FROM settings WHERE key=?').get('gcp_service_account_path')?.value;
  const keyPath = settingPath
    ? path.resolve(PROJECT_ROOT, settingPath.replace(/^[/\\]/, ''))
    : DEFAULT_KEY_PATH;

  if (!fs.existsSync(keyPath)) {
    cachedResult = { ...localSummary, source: 'local_tracker' };
    lastFetch = Date.now();
    return cachedResult;
  }

  try {
    const keyData = JSON.parse(fs.readFileSync(keyPath, 'utf-8'));
    const projectId = keyData.project_id;

    const auth = new GoogleAuth({
      keyFile: keyPath,
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    });
    const client = await auth.getClient();

    const now = new Date();
    const midnightPT = getMidnightPT(now);

    const filter = 'metric.type="serviceruntime.googleapis.com/quota/rate/net_usage" AND resource.labels.service="youtube.googleapis.com"';

    const response = await client.request({
      url: `https://monitoring.googleapis.com/v3/projects/${projectId}/timeSeries`,
      params: {
        filter,
        'interval.startTime': midnightPT.toISOString(),
        'interval.endTime': now.toISOString(),
      },
    });

    const timeSeries = response.data?.timeSeries || [];
    let cloudQueries = 0;
    let cloudUploads = 0;

    for (const ts of timeSeries) {
      const metricName = ts.metric?.labels?.quota_metric || '';
      const points = ts.points || [];
      let val = 0;
      for (const p of points) {
        val += parseInt(p.value?.int64Value || '0', 10);
      }
      
      if (metricName.includes('default') || metricName.includes('queries')) {
        cloudQueries = val;
      } else if (metricName.includes('video_insert') || metricName.includes('uploads')) {
        cloudUploads = val;
      }
    }

    const limits = await fetchCloudQuotaLimits(client, projectId);

    cachedResult = {
      available: true,
      queriesUsed: Math.max(cloudQueries, localSummary.queriesUsed),
      uploadsUsed: Math.max(cloudUploads, localSummary.uploadsUsed),
      queriesLimit: limits.queries || localSummary.queriesLimit,
      uploadsLimit: limits.uploads || localSummary.uploadsLimit,
      cycleResetSec: localSummary.cycleResetSec,
      cycleResetIso: localSummary.cycleResetIso,
      fetchedAt: Date.now(),
      source: 'cloud_monitoring'
    };
    lastFetch = Date.now();
    return cachedResult;
  } catch (e) {
    // Jika Cloud Monitoring gagal (mis. billing GCP belum diaktifkan), gunakan kalkulasi real-time lokal
    if (/billing/i.test(e.message)) {
      cloudBillingUnavailable = true;
      billingDisabledUntil = Date.now() + (24 * 3600 * 1000);
    }
    console.warn('[quota-monitor] Cloud Monitoring API unavailable, fallback to local tracking:', e.message);
    cachedResult = {
      ...localSummary,
      source: 'local_tracker',
      cloudError: e.message
    };
    lastFetch = Date.now();
    return cachedResult;
  }
}

function getCachedQuota() {
  return cachedResult;
}

module.exports = {
  fetchYouTubeQuota,
  getQuotaLimitSetting,
  getVideoUploadLimitSetting,
  getCachedQuota,
  getMidnightPT,
  recordQuotaUsage,
  getRealtimeQuotaSummary
};
