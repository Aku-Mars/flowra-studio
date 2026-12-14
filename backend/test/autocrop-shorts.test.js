const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const { detectBlackBars } = require('../services/shorts-processor');
const { getFFmpegPath } = require('../services/render');

test('Auto-crop black bars detection in shorts-processor', async (t) => {
  const tmpDir = path.join(__dirname, '..', '..', 'scratch');
  fs.mkdirSync(tmpDir, { recursive: true });
  const videoWithBars = path.join(tmpDir, 'test_bars.mp4');
  const videoNoBars = path.join(tmpDir, 'test_nobars.mp4');
  const videoDarkBg = path.join(tmpDir, 'test_darkbg.mp4');

  const ffmpeg = getFFmpegPath();

  // Buat video dengan bar hitam di atas dan bawah (ukuran 320x480, area aktif tengah 320x240, bar atas 120px, bar bawah 120px)
  spawnSync(ffmpeg, [
    '-y',
    '-f', 'lavfi',
    '-i', 'color=c=red:s=320x240:d=1.5',
    '-vf', 'pad=320:480:0:120:color=black',
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    videoWithBars
  ], { timeout: 15000 });

  // Buat video bersih tanpa bar hitam (320x480 full warna)
  spawnSync(ffmpeg, [
    '-y',
    '-f', 'lavfi',
    '-i', 'color=c=blue:s=320x480:d=1.5',
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    videoNoBars
  ], { timeout: 15000 });

  t.after(() => {
    try { if (fs.existsSync(videoWithBars)) fs.unlinkSync(videoWithBars); } catch (_) {}
    try { if (fs.existsSync(videoNoBars)) fs.unlinkSync(videoNoBars); } catch (_) {}
    try { if (fs.existsSync(videoDarkBg)) fs.unlinkSync(videoDarkBg); } catch (_) {}
  });

  await t.test('detects black bars on letterboxed video', async () => {
    assert.ok(fs.existsSync(videoWithBars), 'test_bars.mp4 should exist');
    const crop = await detectBlackBars(videoWithBars, { width: 320, height: 480 });
    assert.ok(crop, 'Should detect crop for letterboxed video');
    assert.strictEqual(crop.w, 320, 'Width should be full width');
    assert.ok(crop.h <= 260 && crop.h >= 220, `Height should be ~240, got ${crop.h}`);
    assert.ok(crop.y >= 100 && crop.y <= 130, `Y offset should be ~120, got ${crop.y}`);
    assert.match(crop.filter, /^crop=320:\d+:0:\d+$/, 'Filter string should match crop pattern');
  });

  await t.test('does not crop full video without black bars', async () => {
    assert.ok(fs.existsSync(videoNoBars), 'test_nobars.mp4 should exist');
    const crop = await detectBlackBars(videoNoBars, { width: 320, height: 480 });
    assert.strictEqual(crop, null, 'Should return null for clean full-bleed video');
  });

  await t.test('does not falsely crop dark background / low light vertical video', async () => {
    // Video 320x480 dengan background gelap 0x080808 dan konten tengah putih (seperti video lirik gelap)
    spawnSync(ffmpeg, [
      '-y',
      '-f', 'lavfi',
      '-i', 'color=c=0x080808:s=320x480:d=1.5',
      '-vf', 'drawbox=x=30:y=100:w=260:h=280:color=white:t=fill',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      videoDarkBg
    ], { timeout: 15000 });

    assert.ok(fs.existsSync(videoDarkBg), 'test_darkbg.mp4 should exist');
    const crop = await detectBlackBars(videoDarkBg, { width: 320, height: 480 });
    assert.strictEqual(crop, null, 'Should not crop dark background vertical video');
  });
});
