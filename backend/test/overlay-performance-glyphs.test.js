const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const db = require('../db/database');
const { sanitizeOverlayText, sanitizeCreditAuthor } = require('../services/shorts-processor');

test('Glyph tofu fix: sanitizeCreditAuthor normalizes stylized unicode and strips emojis', () => {
  // Test stylized Unicode math/fraktur/script fonts used in TikTok handles
  assert.equal(sanitizeCreditAuthor('★ 𝔐𝔞𝔯𝔰_𝔊𝔞𝔪𝔦𝔫𝔤 👑', 'mars_gaming'), 'Mars_Gaming');
  assert.equal(sanitizeCreditAuthor('꧁༺JAGOAN MLBB༻꧂', 'jagoan_mlbb'), 'JAGOAN MLBB');
  assert.equal(sanitizeCreditAuthor('✿𝕾𝖍𝖆𝖉𝖔𝖜 𝕭𝖔𝖞✿', 'shadow_boy'), 'Shadow Boy');
  assert.equal(sanitizeCreditAuthor('𝓕𝓵𝓸𝔀𝓻𝓪 𝓢𝓽𝓾𝓭𝓲𝓸', 'flowra'), 'Flowra Studio');
  assert.equal(sanitizeCreditAuthor('Ⓜⓐⓡⓢ', 'mars'), 'Mars');
  assert.equal(sanitizeCreditAuthor('Hildegar MLBB', 'hildegar'), 'Hildegar MLBB');

  // Pure emojis should fallback to clean authorHandle
  assert.equal(sanitizeCreditAuthor('👑🔥⚡', 'king_fire'), 'king_fire');
  assert.equal(sanitizeCreditAuthor('🌸🌸🌸', '@cherry_blossom'), 'cherry_blossom');
  assert.equal(sanitizeCreditAuthor('', 'creator_name'), 'creator_name');
  assert.equal(sanitizeCreditAuthor(null, 'default_user'), 'default_user');
});

test('Overlay text fix: sanitizeOverlayText preserves emojis, quotes, and normalizes text cleanly', () => {
  assert.equal(sanitizeOverlayText("Don't Forget To Subscribe ❤️"), "Don't Forget To Subscribe ❤️");
  assert.equal(sanitizeOverlayText('🔔 Jangan Lupa Subscribe & Like! 👍'), '🔔 Jangan Lupa Subscribe & Like! 👍');
  assert.equal(sanitizeOverlayText('🔥 PROMO TERBATAS! 🔥'), '🔥 PROMO TERBATAS! 🔥');
  assert.equal(sanitizeOverlayText('   Video Tutorial MLBB   '), 'Video Tutorial MLBB');
  assert.equal(sanitizeOverlayText(''), '');
  assert.equal(sanitizeOverlayText(null), '');
});

test('Performance optimization: tasks table has composite indexes for fast querying', () => {
  const indexes = db.prepare("PRAGMA index_list('tasks')").all();
  const indexNames = indexes.map(idx => idx.name);

  assert.ok(indexNames.includes('idx_tasks_user_status'), 'idx_tasks_user_status should exist');
  assert.ok(indexNames.includes('idx_tasks_user_sort'), 'idx_tasks_user_sort should exist');
  assert.ok(indexNames.includes('idx_tasks_scheduled'), 'idx_tasks_scheduled should exist');
});
