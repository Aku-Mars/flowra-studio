const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const backendDir = path.join(__dirname, '..');
const projectDir = path.join(backendDir, '..');

test('uses one Video Upload unit, youtube.upload, and youtube.force-ssl scope', () => {
  const uploadSource = fs.readFileSync(path.join(backendDir, 'services', 'upload.js'), 'utf8');
  const authSource = fs.readFileSync(path.join(backendDir, 'services', 'youtube-auth.js'), 'utf8');
  assert.match(uploadSource, /VIDEO_UPLOAD_QUOTA_COST\s*=\s*1/);
  assert.doesNotMatch(uploadSource, /trackQuota\(task\.channel_id,\s*1600\)/);
  assert.match(authSource, /youtube\.upload/);
  assert.match(authSource, /youtube\.force-ssl/);
  assert.doesNotMatch(authSource, /['"]https:\/\/www\.googleapis\.com\/auth\/youtube['"]/);
});

test('project, backend, specs, visible version and cache keys are 2.2.6', () => {
  assert.equal(require(path.join(projectDir, 'package.json')).version, '2.2.6');
  assert.equal(require(path.join(backendDir, 'package.json')).version, '2.2.6');
  for (const name of ['api-spec.yaml', 'api-spec-dev.yaml', 'api-spec-public.yaml']) {
    assert.match(fs.readFileSync(path.join(backendDir, name), 'utf8'), /version:\s*["']?2\.2\.6/);
  }
  const appHtml = fs.readFileSync(path.join(projectDir, 'frontend', 'app.html'), 'utf8');
  assert.doesNotMatch(appHtml, /\?v=2\.2\.5/);
  assert.ok((appHtml.match(/\?v=2\.(?:2\.[6-9]|[3-9]\.\d+)/g) || []).length >= 10);
});
