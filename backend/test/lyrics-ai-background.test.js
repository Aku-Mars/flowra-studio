const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { buildPrompts, listBackgrounds, deleteBackground, generateSongBackgrounds } = require('../services/background-generator');
const { assetDirForUser, resolveOwnedAssetPath } = require('../services/asset-paths');
const studio = require('../services/lyrics-studio');

test('AI Background Generator: prompt builder generates 1-2 distinct perspectives', () => {
  const prompts1 = buildPrompts({
    title: 'Yellow',
    artist: 'Coldplay',
    lyricsSnippet: 'Look at the stars, look how they shine for you',
    count: 1,
    mode: 'short'
  });
  assert.equal(prompts1.length, 1);
  assert.match(prompts1[0].prompt, /Coldplay - Yellow/);
  assert.match(prompts1[0].prompt, /Look at the stars/);
  assert.match(prompts1[0].prompt, /9:16/);
  assert.match(prompts1[0].prompt, /no text/i);

  const prompts2 = buildPrompts({
    title: 'Prom Queen',
    artist: 'Beach Bunny',
    lyricsSnippet: 'Shut up, count your calories',
    count: 2,
    mode: 'long'
  });
  assert.equal(prompts2.length, 2);
  assert.match(prompts2[0].prompt, /16:9/);
  // Verify both themes are distinct
  const themes = prompts2.map(p => p.theme);
  const uniqueThemes = new Set(themes);
  assert.equal(uniqueThemes.size, 2);

  // Test clamp limits: max 2, min 1
  assert.equal(buildPrompts({ title: 'Song', count: 10 }).length, 2);
  assert.equal(buildPrompts({ title: 'Song', count: 0 }).length, 1);
});

test('AI Background Generator: style presets apply correctly', () => {
  const animePrompts = buildPrompts({ title: 'Sparkle', artist: 'RADWIMPS', style: 'anime', count: 2 });
  assert.match(animePrompts[0].prompt, /anime/i);

  const cyberpunkPrompts = buildPrompts({ title: 'Resonance', artist: 'HOME', style: 'cyberpunk', count: 2 });
  assert.match(cyberpunkPrompts[0].prompt, /cyberpunk/i);
});

test('AI Background Storage & Security: file management and resolveOwnedAssetPath', () => {
  const userId = 9999;
  const userDir = assetDirForUser('backgrounds', userId);
  assert.ok(fs.existsSync(userDir));

  // Create a dummy image
  const dummyFile = path.join(userDir, 'ai_bg_test_dummy.jpg');
  fs.writeFileSync(dummyFile, Buffer.from('test-image-content'));

  // Test listBackgrounds
  const list = listBackgrounds(userId);
  const found = list.find(b => b.filename === 'ai_bg_test_dummy.jpg');
  assert.ok(found);
  assert.equal(found.url, `/data/backgrounds/user_${userId}/ai_bg_test_dummy.jpg`);

  // Test resolveOwnedAssetPath
  const resolved = resolveOwnedAssetPath('backgrounds', 'ai_bg_test_dummy.jpg', userId, { mustExist: true });
  assert.equal(resolved, dummyFile);

  // Test security: reject path traversal
  const hackPath = resolveOwnedAssetPath('backgrounds', '../../etc/passwd', userId);
  assert.equal(hackPath, null);

  // Test deleteBackground
  const deleted = deleteBackground(userId, 'ai_bg_test_dummy.jpg');
  assert.equal(deleted, true);
  assert.ok(!fs.existsSync(dummyFile));

  // Clean up directory
  fs.rmdirSync(userDir);
});

test('Lyrics Studio: job persistence preserves backgroundImage', () => {
  const userId = 1;
  const job = studio.createJob({
    userId,
    inputPath: '/tmp/test.mp3',
    query: 'Test Song',
    mode: 'short',
    channelId: 1,
    scheduledAt: null,
    privacy: 'public',
    offset: 0,
    backgroundImage: '/data/backgrounds/user_1/test_bg.jpg'
  });

  assert.equal(job.backgroundImage, '/data/backgrounds/user_1/test_bg.jpg');

  // Verify getJob reads backgroundImage
  const retrieved = studio.getJob(job.id, userId);
  assert.equal(retrieved.backgroundImage, '/data/backgrounds/user_1/test_bg.jpg');

  // Cleanup job completely
  studio.deleteJob(job.id, userId);
});

test('Lyrics Studio: deleteJob removes job from history', () => {
  const userId = 1;
  const job = studio.createJob({ userId, inputPath: '/tmp/test.mp3', query: 'Clean Me', mode: 'short' });
  assert.ok(studio.getJob(job.id, userId));
  const deleted = studio.deleteJob(job.id, userId);
  assert.equal(deleted, true);
  assert.equal(studio.getJob(job.id, userId), null);
});

test('Lyrics Studio: task creation sets thumbnail_path from backgroundImage', () => {
  const userId = 1;
  const dummyBg = path.join(require('os').tmpdir(), 'dummy_cover_test.jpg');
  fs.writeFileSync(dummyBg, Buffer.from('dummy image content'));

  const job = studio.createJob({
    userId,
    inputPath: '/tmp/test.mp3',
    query: 'Thumbnail Cover Song',
    mode: 'short',
    channelId: null,
    backgroundImage: dummyBg
  });

  const dummyVideo = path.join(require('os').tmpdir(), 'dummy_out.mp4');
  fs.writeFileSync(dummyVideo, Buffer.from('dummy video'));

  const db = require('../db/database');
  const taskId = studio.createTask(job, dummyVideo, 0);
  const task = db.prepare('SELECT id, thumbnail_path FROM tasks WHERE id=?').get(taskId);
  assert.ok(task);
  assert.ok(task.thumbnail_path);
  assert.ok(fs.existsSync(task.thumbnail_path));

  // Cleanup
  db.prepare('DELETE FROM tasks WHERE id=?').run(taskId);
  if (task.thumbnail_path && fs.existsSync(task.thumbnail_path)) fs.unlinkSync(task.thumbnail_path);
  if (fs.existsSync(dummyBg)) fs.unlinkSync(dummyBg);
  if (fs.existsSync(dummyVideo)) fs.unlinkSync(dummyVideo);
  studio.deleteJob(job.id, userId);
});

test('AI Background Generator: fallback creates valid background files', async () => {
  const userId = 1;
  const result = await generateSongBackgrounds({
    userId,
    title: 'Autumn Leaves',
    artist: 'Nat King Cole',
    count: 2,
    mode: 'short',
    style: 'cinematic'
  });
  assert.ok(result.success);
  assert.equal(result.images.length, 2);
  for (const img of result.images) {
    assert.ok(fs.existsSync(img.path));
    deleteBackground(userId, img.filename);
  }
});
