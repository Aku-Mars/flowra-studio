const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

const { resolveLanguage } = require('../services/hook-processor');
const { wrapLongText } = require('../services/shorts-processor');

test('resolveLanguage correctly identifies requested language from task and options', () => {
  assert.equal(resolveLanguage({ hook_language: 'id' }), 'id');
  assert.equal(resolveLanguage({ hook_language: 'es' }), 'es');
  assert.equal(resolveLanguage({ hook_language: 'ar' }), 'ar');
  assert.equal(resolveLanguage({ hook_language: 'ja' }), 'ja');
  assert.equal(resolveLanguage({ metadata_language: 'fr' }), 'fr');
  assert.equal(resolveLanguage({ render_options: JSON.stringify({ hook_language: 'de' }) }), 'de');
  assert.equal(resolveLanguage({ render_options: JSON.stringify({ language: 'ko' }) }), 'ko');
});

test('resolveLanguage falls back to content detection if auto or unset', () => {
  assert.equal(resolveLanguage({ hook_language: 'auto' }, 'Sakitnya jadi roamer di Mobile Legends'), 'id');
  assert.equal(resolveLanguage({ hook_language: 'auto' }, 'The best tips to rank up faster in gaming'), 'en');
});

test('wrapLongText wraps long sentences into lines without concatenating words', () => {
  const input = "Sakitnya jadi roamer, cuman kita yang ngerti";
  const wrapped = wrapLongText(input, 24);
  const lines = wrapped.split('\n');

  // Verify lines are cleanly split and words are never merged
  assert.equal(lines.length, 2);
  assert.equal(lines[0], "Sakitnya jadi roamer,");
  assert.equal(lines[1], "cuman kita yang ngerti");
  assert.ok(!wrapped.includes("jadinroamer"), "Words must never be concatenated together");
  assert.ok(!wrapped.includes("cumankita"), "Words must never be concatenated together");

  // Check shorts-processor filter source for word-by-word styling flags (no background box, thick 5px outline, shadow)
  const shortsSrc = fs.readFileSync(path.join(__dirname, '../services/shorts-processor.js'), 'utf8');
  assert.ok(shortsSrc.includes("appendHookWordFilters"), 'Must implement word-by-word chaining helper');
  assert.ok(shortsSrc.includes("borderw=5:bordercolor=black"), 'Must include bold 5px letter outline');
  assert.ok(shortsSrc.includes("shadowcolor=black@0.9:shadowx=4:shadowy=4"), 'Must include drop shadow for crisp visibility');
  assert.ok(!shortsSrc.includes("box=1:boxcolor=black@0.75"), 'Must NOT have background box on hook text');
});

test('edge-tts uses eleven_multilingual_v2 and supports multilingual voices', () => {
  const edgeTtsSrc = fs.readFileSync(path.join(__dirname, '../services/edge-tts.js'), 'utf8');
  assert.ok(edgeTtsSrc.includes('elevenlabs/eleven_multilingual_v2/'), 'Must explicitly call eleven_multilingual_v2 model');
  assert.ok(edgeTtsSrc.includes('id:'), 'Must configure Indonesian voice');
  assert.ok(edgeTtsSrc.includes('en:'), 'Must configure English voice');
  assert.ok(edgeTtsSrc.includes('es:'), 'Must configure Spanish voice');
  assert.ok(edgeTtsSrc.includes('ar:'), 'Must configure Arabic voice');
  assert.ok(edgeTtsSrc.includes('ja:'), 'Must configure Japanese voice');
});

test('shorts-processor implements getAudioSpeechBounds and phonetic timing', async () => {
  const { getAudioSpeechBounds } = require('../services/shorts-processor');
  assert.equal(typeof getAudioSpeechBounds, 'function');

  // Edge case: null or non-existent file returns default bounds
  const bounds = await getAudioSpeechBounds(null, 3.0);
  assert.equal(bounds.start, 0);
  assert.equal(bounds.end, 3.0);

  // Verify phonetic weights and speech-bounds logic in source
  const shortsSrc = fs.readFileSync(path.join(__dirname, '../services/shorts-processor.js'), 'utf8');
  assert.ok(shortsSrc.includes('getAudioSpeechBounds'), 'Must call getAudioSpeechBounds');
  assert.ok(shortsSrc.includes('silencedetect=noise=-35dB:d=0.03'), 'Must run precision silencedetect');
  assert.ok(shortsSrc.includes('ANTICIPATION_LEAD = 0.05'), 'Must apply anticipation lead for seamless subtitle reading');
});

test('centralized AI gateway ensures zero personal API key requirement', () => {
  const metadataAI = require('../services/metadata-ai');
  assert.equal(metadataAI.hasApiKey(null), true, 'Global AI access must be true');
  assert.equal(metadataAI.hasApiKey(1), true, 'User 1 AI access must be true');
  assert.equal(metadataAI.hasApiKey(999), true, 'Regular user AI access must be true');
});

