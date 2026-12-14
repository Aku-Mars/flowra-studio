const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const Database = require('better-sqlite3');

let PORT;
let BASE_URL;
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowra-security-'));
const dbPath = path.join(testDir, 'database.sqlite');
const dataDir = path.join(testDir, 'data');
const password = 'FlowraSecurity!123';
let serverProcess;
let serverOutput = '';
const actors = {};

async function request(route, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.apiKey) headers['x-api-key'] = options.apiKey;
  if (options.json !== undefined) headers['content-type'] = 'application/json';
  return fetch(`${BASE_URL}${route}`, {
    ...options,
    headers,
    body: options.json !== undefined ? JSON.stringify(options.json) : options.body
  });
}

async function login(username) {
  const response = await request('/api/auth/login', { method: 'POST', json: { username, password } });
  assert.equal(response.status, 200);
  return (await response.json()).data;
}

async function createUser(token, username, role, plan = 'pro') {
  const response = await request('/api/users', {
    method: 'POST',
    token,
    json: { username, password, role, plan }
  });
  assert.equal(response.status, 200, await response.text());
  return login(username);
}

async function importVideo(token, batchId, name = 'video.mp4') {
  const form = new FormData();
  form.append('videos', new Blob([Buffer.from('000000186674797069736f6d0000020069736f6d69736f6d', 'hex')], { type: 'video/mp4' }), name);
  form.append('mode', 'direct');
  form.append('batch_id', batchId);
  return request('/api/tasks/import', { method: 'POST', token, body: form });
}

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
      const match = serverOutput.match(/Running di http:\/\/(?:localhost|127\.0\.0\.1):(\d+)/);
      if (match) BASE_URL = `http://127.0.0.1:${match[1]}`;
      try {
        const response = BASE_URL && await fetch(`${BASE_URL}/`);
        if (response.ok) { cleanup(); return resolve(); }
      } catch (_) {}
      if (Date.now() >= deadline) {
        cleanup();
        return reject(new Error(`Security test server failed to start: ${serverOutput}`));
      }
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
      FLOWRA_DB_PATH: dbPath,
      FLOWRA_DATA_DIR: dataDir,
      FLOWRA_API_KEY_PEPPER: 'security-test-pepper',
      FLOWRA_ENC_KEY: 'security-test-encryption-key'
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  });
  serverProcess.stdout.on('data', data => { serverOutput += data.toString(); });
  serverProcess.stderr.on('data', data => { serverOutput += data.toString(); });
  serverProcess.on('error', error => { serverOutput += ` ${error.message}`; });
  await waitForServer();

  const bootstrap = await request('/api/auth/register', {
    method: 'POST',
    json: { username: 'root-security', password }
  });
  assert.equal(bootstrap.status, 200, await bootstrap.text());
  actors.root = await login('root-security');
  actors.admin = await createUser(actors.root.token, 'admin-security', 'admin');
  actors.alice = await createUser(actors.root.token, 'alice-security', 'user');
  actors.bob = await createUser(actors.root.token, 'bob-security', 'user');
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

test('admin remains tenant-scoped while super_admin has global access and role control', async () => {
  const batchId = crypto.randomUUID();
  const imported = await importVideo(actors.alice.token, batchId, 'alice-role-test.mp4');
  assert.equal(imported.status, 200, await imported.text());

  const adminTasks = await request('/api/tasks', { token: actors.admin.token });
  assert.equal(adminTasks.status, 200);
  assert.equal((await adminTasks.json()).length, 0);

  const rootTasks = await request('/api/tasks', { token: actors.root.token });
  assert.equal(rootTasks.status, 200);
  assert.ok((await rootTasks.json()).some(task => task.batch_id === batchId));

  const denied = await request('/api/users', {
    method: 'POST',
    token: actors.admin.token,
    json: { username: 'forbidden-root', password, role: 'super_admin', plan: 'pro' }
  });
  assert.equal(denied.status, 403);

  const allowed = await request('/api/users', {
    method: 'POST',
    token: actors.root.token,
    json: { username: 'second-root', password, role: 'super_admin', plan: 'pro' }
  });
  assert.equal(allowed.status, 200, await allowed.text());
});

test('API-key lifecycle is session-only and lookup uses a non-reversible digest', async () => {
  const created = await request('/api/apikeys', {
    method: 'POST',
    token: actors.alice.token,
    json: { name: 'security lifecycle' }
  });
  const createdBody = await created.json();
  assert.equal(created.status, 200, JSON.stringify(createdBody));
  const key = createdBody;
  assert.match(key.key, /^sk_live_[a-f0-9]{48}$/);

  const db = new Database(dbPath, { readonly: true });
  const stored = db.prepare('SELECT key, key_prefix FROM api_keys WHERE id=?').get(key.id);
  db.close();
  assert.notEqual(stored.key, key.key);
  assert.equal(stored.key.length, 64);
  assert.equal(stored.key_prefix, key.key.slice(0, 16));

  const lookup = await request('/api/tasks', { apiKey: key.key });
  assert.equal(lookup.status, 200, await lookup.text());
  const lifecycleViaKey = await request('/api/apikeys', { apiKey: key.key });
  assert.equal(lifecycleViaKey.status, 403);

  const listed = await request('/api/apikeys', { token: actors.alice.token });
  const listedBody = await listed.json();
  assert.equal(listed.status, 200);
  assert.ok(listedBody.some(row => row.id === key.id));
  assert.equal(JSON.stringify(listedBody).includes(key.key), false);

  const removed = await request(`/api/apikeys/${key.id}`, { method: 'DELETE', token: actors.alice.token });
  assert.equal(removed.status, 200);
  const rejected = await request('/api/tasks', { apiKey: key.key });
  assert.equal(rejected.status, 401);
});

test('API keys in query parameters are rejected before session fallback', async () => {
  const response = await request('/api/tasks?api_key=sk_live_query_leak', { token: actors.alice.token });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'QUERY_API_KEY_NOT_ALLOWED');
});

test('OAuth callback never reflects provider-controlled query values', async () => {
  const marker = '<script>globalThis.reflected=true</script>';
  const response = await request(`/api/channels/oauth/callback?error=${encodeURIComponent(marker)}&error_description=${encodeURIComponent(marker)}&state=${encodeURIComponent(marker)}`);
  const html = await response.text();
  assert.equal(response.status, 400);
  assert.equal(html.includes(marker), false);
  assert.equal(html.includes('error_description'), false);
});

test('legacy YouTube OAuth callback alias is public but still state-validated', async () => {
  const response = await request('/api/auth/youtube/callback?code=invalid&state=invalid');
  const html = await response.text();
  assert.equal(response.status, 400);
  assert.equal(response.headers.get('content-type').includes('text/html'), true);
  assert.equal(html.includes('Token sesi diperlukan'), false);
});

test('tenant batch collisions are rejected without retaining the rejected upload', async () => {
  const batchId = crypto.randomUUID();
  const first = await importVideo(actors.alice.token, batchId, 'alice-batch.mp4');
  assert.equal(first.status, 200, await first.text());

  const bobDir = path.join(dataDir, 'videos', `user_${actors.bob.user.id}`);
  const before = fs.existsSync(bobDir) ? fs.readdirSync(bobDir) : [];
  const collision = await importVideo(actors.bob.token, batchId, 'bob-collision.mp4');
  assert.equal(collision.status, 403);
  await new Promise(resolve => setTimeout(resolve, 100));
  const after = fs.existsSync(bobDir) ? fs.readdirSync(bobDir) : [];
  assert.deepEqual(after, before);

  const db = new Database(dbPath, { readonly: true });
  assert.equal(db.prepare('SELECT user_id FROM batches WHERE id=?').get(batchId).user_id, actors.alice.user.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM tasks WHERE batch_id=? AND user_id=?').get(batchId, actors.bob.user.id).count, 0);
  db.close();
});

test('data paths enforce ownership for users and admins but allow super_admin', async () => {
  const aliceDir = path.join(dataDir, 'videos', `user_${actors.alice.user.id}`);
  fs.mkdirSync(aliceDir, { recursive: true });
  fs.writeFileSync(path.join(aliceDir, 'owned.txt'), 'owned-by-alice');
  const route = `/data/videos/user_${actors.alice.user.id}/owned.txt`;

  const owner = await request(route, { token: actors.alice.token });
  assert.equal(owner.status, 200);
  assert.equal(await owner.text(), 'owned-by-alice');
  assert.equal((await request(route, { token: actors.bob.token })).status, 403);
  assert.equal((await request(route, { token: actors.admin.token })).status, 403);
  assert.equal((await request(route, { token: actors.root.token })).status, 200);
});

test.after(() => {
  if (serverProcess) {
    serverProcess.kill();
  }
  try {
    fs.rmSync(testDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (_) {}
});
