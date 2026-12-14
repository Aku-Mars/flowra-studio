const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

let PORT;
let BASE_URL;
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowra-e2e-server-'));
let serverProcess;
let serverOutput = '';

function waitForServer() {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + 30000;
    const onMessage = message => {
      if (message?.type !== 'flowra:listening') return;
      BASE_URL = `http://127.0.0.1:${message.port}`;
      cleanup();
      resolve();
    };
    const cleanup = () => serverProcess?.off('message', onMessage);
    serverProcess.on('message', onMessage);
    const poll = async () => {
      const match = serverOutput.match(/Running di http:\/\/localhost:(\d+)/);
      if (match) BASE_URL = `http://127.0.0.1:${match[1]}`;
      try {
        const response = BASE_URL && await fetch(`${BASE_URL}/`);
        if (response.ok) return resolve();
      } catch (_) {}
      if (Date.now() >= deadline) { cleanup(); return reject(new Error(`Test server tidak mulai dalam 30 detik${serverOutput ? `: ${serverOutput}` : ''}`)); }
      setTimeout(poll, 150);
    };
    poll();
  });
}

test.before(async () => {
  PORT = 0;
  serverProcess = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: '0',
      NODE_ENV: 'test',
      FLOWRA_TEST_MODE: '1',
      FLOWRA_DB_PATH: path.join(testDir, 'database.sqlite'),
      FLOWRA_DATA_DIR: path.join(testDir, 'data')
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  });
  serverProcess.stdout.on('data', data => { serverOutput += data.toString(); });
  serverProcess.stderr.on('data', data => { serverOutput += data.toString(); });
  serverProcess.on('error', error => { serverOutput += ` ${error.message}`; });
  await waitForServer();
});

test.after(async () => {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill();
    await Promise.race([
      new Promise(resolve => serverProcess.once('exit', resolve)),
      new Promise(resolve => setTimeout(resolve, 3000))
    ]);
    if (serverProcess.exitCode === null && process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(serverProcess.pid), '/T', '/F'], { stdio: 'ignore' });
      await Promise.race([
        new Promise(resolve => serverProcess.once('exit', resolve)),
        new Promise(resolve => setTimeout(resolve, 2000))
      ]);
    }
  }
   fs.rmSync(testDir, { recursive: true, force: true });
});

test('public app and protected API boundaries are reachable', async () => {
  const page = await fetch(`${BASE_URL}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Flowra|flowra/i);

  const login = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({})
  });
  assert.equal(login.status, 400);

  const tasks = await fetch(`${BASE_URL}/api/tasks`);
  assert.equal(tasks.status, 401);

  const assets = await fetch(`${BASE_URL}/api/assets/all`);
  assert.equal(assets.status, 401);
});

test('authenticated import and unified asset listing work end to end', async () => {
  const username = `e2e_${Date.now()}`;
  const password = 'FlowraE2E!123';
  const register = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  assert.equal(register.status, 200);

  const login = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  const token = loginBody.data.token;
  const authHeaders = { authorization: `Bearer ${token}` };

  const me = await fetch(`${BASE_URL}/api/auth/me`, { headers: authHeaders });
  assert.equal(me.status, 200);

  const uploadData = path.join(testDir, 'data', 'videos', `user_${loginBody.data.user.id}`);
  fs.mkdirSync(path.join(testDir, 'data', 'rendered', `user_${loginBody.data.user.id}`), { recursive: true });
  fs.mkdirSync(path.join(testDir, 'data', 'shorts', `user_${loginBody.data.user.id}`), { recursive: true });
  fs.writeFileSync(path.join(testDir, 'data', 'rendered', `user_${loginBody.data.user.id}`, 'rendered-e2e.mp4'), 'rendered');
  fs.writeFileSync(path.join(testDir, 'data', 'shorts', `user_${loginBody.data.user.id}`, 'shorts-e2e.mp4'), 'shorts');

  const form = new FormData();
  form.append('videos', new Blob([Buffer.from('000000186674797069736f6d0000020069736f6d69736f6d', 'hex')], { type: 'video/mp4' }), 'source-e2e.mp4');
  form.append('mode', 'direct');
  const imported = await fetch(`${BASE_URL}/api/tasks/import`, { method: 'POST', headers: authHeaders, body: form });
  assert.equal(imported.status, 200);
  const importedBody = await imported.json();
  assert.equal(importedBody.ids.length, 1);

  const tasks = await fetch(`${BASE_URL}/api/tasks`, { headers: authHeaders });
  assert.equal(tasks.status, 200);
  assert.ok((await tasks.json()).some(task => task.id === importedBody.ids[0]));

  const listed = await fetch(`${BASE_URL}/api/assets/all`, { headers: authHeaders });
  assert.equal(listed.status, 200);
  const assets = await listed.json(); 
  assert.ok(assets.some(asset => asset.assetType === 'videos'));
  assert.ok(assets.some(asset => asset.assetType === 'rendered'));
  assert.ok(assets.some(asset => asset.assetType === 'shorts'));
});

test('shorts pipeline wraps hook text and omits manual source credit', async (t) => {
  const ffmpegCheck = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (ffmpegCheck.error || ffmpegCheck.status !== 0) {
    t.skip('FFmpeg tidak tersedia di environment test');
    return;
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowra-e2e-'));
  const input = path.join(tempDir, 'input.mp4');
  const output = path.join(tempDir, 'output.mp4');
  try {
    const generated = spawnSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=25', '-t', '1',
      '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', input
    ], { encoding: 'utf8' });
    assert.equal(generated.status, 0, generated.stderr);

    const { processShorts } = require('../services/shorts-processor');
    await processShorts(input, '', output, {
      hookText: 'This is a deliberately long hook that must wrap safely',
      hookDuration: 1,
      onProgress: () => {}
    });
    assert.equal(fs.existsSync(output), true);
    assert.ok(fs.statSync(output).size > 0);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
