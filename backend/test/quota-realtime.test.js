const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../db/database');
const { getMidnightPT, recordQuotaUsage, getRealtimeQuotaSummary, fetchYouTubeQuota } = require('../services/quota-monitor');

test('getMidnightPT calculates 00:00 Pacific Time accurately', () => {
  // Summer daylight saving (PDT = UTC-7)
  const pdtDate = new Date('2026-07-15T15:00:00Z');
  const ptMidnightSummer = getMidnightPT(pdtDate);
  assert.equal(ptMidnightSummer.toISOString(), '2026-07-15T07:00:00.000Z');

  // Winter standard time (PST = UTC-8)
  const pstDate = new Date('2026-01-15T15:00:00Z');
  const ptMidnightWinter = getMidnightPT(pstDate);
  assert.equal(ptMidnightWinter.toISOString(), '2026-01-15T08:00:00.000Z');
});

test('recordQuotaUsage records queries and uploads into quota_usage in real-time', () => {
  const midnightPt = getMidnightPT();
  const cycleSec = Math.floor(midnightPt.getTime() / 1000);

  // Record a dummy query
  recordQuotaUsage(null, 50, 'comments.insert', 'youtube_queries');
  recordQuotaUsage(null, 1, 'commentThreads.list', 'youtube_queries');

  const summary = getRealtimeQuotaSummary();
  assert.ok(summary.available);
  assert.ok(summary.queriesUsed >= 51);
  assert.equal(summary.queriesLimit, 10000);
  assert.equal(summary.uploadsLimit, 100);
});

test('fetchYouTubeQuota returns available: true with local fallback when Cloud Monitoring fails', async () => {
  const result = await fetchYouTubeQuota();
  assert.ok(result);
  assert.equal(result.available, true);
  assert.ok(typeof result.queriesUsed === 'number');
  assert.ok(typeof result.uploadsUsed === 'number');
  assert.ok(result.queriesLimit >= 1000);
  assert.ok(result.uploadsLimit >= 1);
});
