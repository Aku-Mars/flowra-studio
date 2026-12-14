const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

let BASE_URL;
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowra-idor-otp-'));
const dbPath = path.join(testDir, 'database.sqlite');
const dataDir = path.join(testDir, 'data');
const password = 'FlowraPassword!123';
let serverProcess;
let serverOutput = '';

async function request(route, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.json !== undefined) headers['content-type'] = 'application/json';
  return fetch(`${BASE_URL}${route}`, {
    ...options,
    headers,
    body: options.json !== undefined ? JSON.stringify(options.json) : options.body
  });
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
        return reject(new Error(`Server failed to start: ${serverOutput}`));
      }
      setTimeout(poll, 150);
    };
    poll();
  });
}

test.before(async () => {
  serverProcess = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: '0',
      NODE_ENV: 'test',
      FLOWRA_TEST_MODE: '1',
      FLOWRA_DB_PATH: dbPath,
      FLOWRA_DATA_DIR: dataDir,
      FLOWRA_API_KEY_PEPPER: 'test-pepper',
      FLOWRA_ENC_KEY: 'test-encryption-key-for-auth'
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  });
  serverProcess.stdout.on('data', d => { serverOutput += d.toString(); });
  serverProcess.stderr.on('data', d => { serverOutput += d.toString(); });
  await waitForServer();
});

test.after(() => {
  if (serverProcess) serverProcess.kill();
  try {
    fs.rmSync(testDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (_) {}
});

test('HIGH-01 IDOR fix: PUT /api/tasks/:id denies modification by non-owner with 403', async () => {
  // 1. Register user1 (super_admin)
  const reg1 = await request('/api/auth/register', {
    method: 'POST',
    json: { username: 'adminuser', password }
  });
  assert.equal(reg1.status, 200);

  const login1 = await request('/api/auth/login', {
    method: 'POST',
    json: { username: 'adminuser', password }
  });
  assert.equal(login1.status, 200);
  const token1 = (await login1.json()).data.token;

  // 2. Enable registration in settings
  const setRes = await request('/api/settings', {
    method: 'PUT',
    token: token1,
    json: { registration_enabled: '1' }
  });
  assert.equal(setRes.status, 200);

  // 3. Register user2 (regular user)
  const reg2 = await request('/api/auth/register', {
    method: 'POST',
    json: { username: 'victimuser', password }
  });
  assert.equal(reg2.status, 200);

  const login2 = await request('/api/auth/login', {
    method: 'POST',
    json: { username: 'victimuser', password }
  });
  const token2 = (await login2.json()).data.token;

  // 4. Register user3 (attacker user)
  const reg3 = await request('/api/auth/register', {
    method: 'POST',
    json: { username: 'attackeruser', password }
  });
  assert.equal(reg3.status, 200);

  const login3 = await request('/api/auth/login', {
    method: 'POST',
    json: { username: 'attackeruser', password }
  });
  const token3 = (await login3.json()).data.token;

  // 5. Victim creates task
  const form = new FormData();
  form.append('videos', new Blob([Buffer.from('000000186674797069736f6d0000020069736f6d69736f6d', 'hex')], { type: 'video/mp4' }), 'victim.mp4');
  form.append('mode', 'direct');
  form.append('batch_id', 'batch-victim-1');

  const importRes = await request('/api/tasks/import', { method: 'POST', token: token2, body: form });
  assert.equal(importRes.status, 200);
  const victimTaskId = (await importRes.json()).ids[0];
  assert.ok(victimTaskId, 'Victim task should be created');

  // 6. Attacker attempts to modify victim's task via PUT /api/tasks/:id
  const idorRes = await request(`/api/tasks/${victimTaskId}`, {
    method: 'PUT',
    token: token3,
    json: { metadata_title: 'HACKED_BY_ATTACKER', privacy: 'public' }
  });

  // MUST return 403 Forbidden!
  assert.equal(idorRes.status, 403);
  const idorJson = await idorRes.json();
  const errMsg = idorJson.message || (typeof idorJson.error === 'string' ? idorJson.error : idorJson.error?.message);
  assert.match(errMsg, /Akses ditolak/);

  // 7. Victim CAN modify their own task
  const victimUpdate = await request(`/api/tasks/${victimTaskId}`, {
    method: 'PUT',
    token: token2,
    json: { metadata_title: 'Victim Legitimate Update', privacy: 'private' }
  });
  assert.equal(victimUpdate.status, 200);
});

test('Cloudflare Turnstile config endpoint and Email OTP lifecycle', async () => {
  // 1. Check turnstile config endpoint
  const turnstileConfig = await request('/api/auth/turnstile-config');
  assert.equal(turnstileConfig.status, 200);
  const configJson = await turnstileConfig.json();
  assert.equal(configJson.success, true);
  assert.equal(typeof configJson.data.enabled, 'boolean');

  // 2. Request OTP for registration
  const otpRes = await request('/api/auth/send-otp', {
    method: 'POST',
    json: { email: 'creator@flowra.io', type: 'register' }
  });
  assert.equal(otpRes.status, 200);
  const otpJson = await otpRes.json();
  assert.equal(otpJson.success, true);

  // 3. Verify OTP fails with wrong code
  const verifyFail = await request('/api/auth/verify-otp', {
    method: 'POST',
    json: { email: 'creator@flowra.io', code: '000000', type: 'register' }
  });
  assert.equal(verifyFail.status, 400);

  // 4. Rate limiting: sending too many OTP requests
  let hitRateLimit = false;
  for (let i = 0; i < 4; i++) {
    const res = await request('/api/auth/send-otp', {
      method: 'POST',
      json: { email: 'creator@flowra.io', type: 'register' }
    });
    if (res.status === 429) {
      hitRateLimit = true;
      break;
    }
  }
  assert.equal(hitRateLimit, true, 'OTP rate limiter should trigger 429');
});

test('MED-01: /api/auth/login triggers 429 and Retry-After header on rapid repeated attempts', async () => {
  let hitRateLimit = false;
  let retryAfterHeader = null;

  for (let i = 0; i < 20; i++) {
    const res = await request('/api/auth/login', {
      method: 'POST',
      json: { username: 'testuser', password: 'testpassword' }
    });
    if (res.status === 429) {
      hitRateLimit = true;
      retryAfterHeader = res.headers.get('retry-after');
      const data = await res.json();
      assert.equal(data.success, false);
      assert.equal(data.error.code, 'RATE_LIMIT');
      break;
    }
  }
  assert.equal(hitRateLimit, true, 'Login IP rate limiter should trigger 429 within 16-20 requests');
  assert.ok(retryAfterHeader, 'Retry-After header must be present on 429');
});

test('INF-01: PUT /api/auth/me/password rejects non-string oldPassword with 400 and no Node.js leak', async () => {
  // Login with root user
  const loginRes = await request('/api/auth/login', {
    method: 'POST',
    json: { username: 'adminuser', password: 'FlowraPassword!123' },
    headers: { 'x-forwarded-for': '192.168.10.99' } // Use fresh IP so not affected by rate limit
  });
  assert.equal(loginRes.status, 200);
  const { data: { token } } = await loginRes.json();

  // Test array as oldPassword
  const arrayRes = await request('/api/auth/me/password', {
    method: 'PUT',
    token,
    json: { oldPassword: ['malformed-array'], newPassword: 'NewValidPassword!123' }
  });
  assert.equal(arrayRes.status, 400, 'Should return 400 Bad Request, not 500');
  const arrayJson = await arrayRes.json();
  assert.equal(arrayJson.success, false);
  assert.match(arrayJson.error.message, /teks string/);
  assert.doesNotMatch(arrayJson.error.message, /The "password" argument must be/);

  // Test object as oldPassword
  const objRes = await request('/api/auth/me/password', {
    method: 'PUT',
    token,
    json: { oldPassword: { evil: 'object' }, newPassword: 'NewValidPassword!123' }
  });
  assert.equal(objRes.status, 400);
  const objJson = await objRes.json();
  assert.equal(objJson.success, false);
  assert.match(objJson.error.message, /teks string/);
});

test('INF-04: POST /api/tasks/reorder strictly validates inputs and returns 400 instead of 500', async () => {
  const loginRes = await request('/api/auth/login', {
    method: 'POST',
    json: { username: 'adminuser', password },
    headers: { 'x-forwarded-for': '192.168.10.100' }
  });
  assert.equal(loginRes.status, 200);
  const { data: { token } } = await loginRes.json();

  // Test array of objects
  const objArrRes = await request('/api/tasks/reorder', {
    method: 'POST',
    token,
    json: { orders: [{ id: 1 }] }
  });
  assert.equal(objArrRes.status, 400, 'Array of objects should return 400 Bad Request');
  const objArrJson = await objArrRes.json();
  const errMsg = objArrJson.message || (typeof objArrJson.error === 'string' ? objArrJson.error : objArrJson.error?.message);
  assert.match(errMsg, /integer ID/i);

  // Test nested array
  const nestedRes = await request('/api/tasks/reorder', {
    method: 'POST',
    token,
    json: { orders: [[1, 2]] }
  });
  assert.equal(nestedRes.status, 400, 'Nested array should return 400 Bad Request');

  // Test invalid string body
  const strRes = await request('/api/tasks/reorder', {
    method: 'POST',
    token,
    headers: { 'content-type': 'application/json' },
    body: '"string-payload"'
  });
  assert.equal(strRes.status, 400, 'String JSON body should return 400 Bad Request');
  const strJson = await strRes.json();
  assert.equal(strJson.error.code, 'BAD_REQUEST', 'Error code should be BAD_REQUEST instead of INTERNAL_SERVER_ERROR');

  // Test negative or zero id
  const negRes = await request('/api/tasks/reorder', {
    method: 'POST',
    token,
    json: { orders: [-1] }
  });
  assert.equal(negRes.status, 400, 'Negative ID should return 400 Bad Request');

  // Valid orders
  const validRes = await request('/api/tasks/reorder', {
    method: 'POST',
    token,
    json: { orders: [1, 2] }
  });
  assert.equal(validRes.status, 200, 'Valid integer array should return 200 OK');
});

test('INF-02: GET /api/tasks/:id sanitizes paths and strips server root', async () => {
  const loginRes = await request('/api/auth/login', {
    method: 'POST',
    json: { username: 'victimuser', password },
    headers: { 'x-forwarded-for': '192.168.10.101' }
  });
  assert.equal(loginRes.status, 200);
  const { data: { token } } = await loginRes.json();

  const listRes = await request('/api/tasks', { token });
  assert.equal(listRes.status, 200);
  const tasks = await listRes.json();
  assert.ok(tasks.length > 0, 'Victim should have at least 1 task from HIGH-01 test');
  const task = tasks[0];

  const detailRes = await request(`/api/tasks/${task.id}`, { token });
  assert.equal(detailRes.status, 200);
  const detail = await detailRes.json();

  assert.ok(detail.source_path.startsWith('/data/'), 'source_path must start with /data/');
  assert.doesNotMatch(detail.source_path, /\\|\/var\/www|Users|temp/i, 'source_path must not leak filesystem root');
});

test('INF-03: GET /api/channels/oauth/status hides hasClientSecret for non-admin users', async () => {
  const nonAdminLogin = await request('/api/auth/login', {
    method: 'POST',
    json: { username: 'victimuser', password },
    headers: { 'x-forwarded-for': '192.168.10.102' }
  });
  assert.equal(nonAdminLogin.status, 200);
  const { data: { token: userToken } } = await nonAdminLogin.json();

  const userStatusRes = await request('/api/channels/oauth/status', { token: userToken });
  assert.equal(userStatusRes.status, 200);
  const userStatus = await userStatusRes.json();
  assert.equal(userStatus.hasClientSecret, undefined, 'hasClientSecret must NOT be present in non-admin response');
  assert.ok('configured' in userStatus, 'configured status must be present');

  const adminLogin = await request('/api/auth/login', {
    method: 'POST',
    json: { username: 'adminuser', password },
    headers: { 'x-forwarded-for': '192.168.10.103' }
  });
  assert.equal(adminLogin.status, 200);
  const { data: { token: adminToken } } = await adminLogin.json();

  const adminStatusRes = await request('/api/channels/oauth/status', { token: adminToken });
  assert.equal(adminStatusRes.status, 200);
  const adminStatus = await adminStatusRes.json();
  assert.ok('hasClientSecret' in adminStatus, 'hasClientSecret should be present in admin response');
});

test('MED-02: reserveUploads enforces limit and GET /stats/summary reflects plan limit for non-admin', async () => {
  const nonAdminLogin = await request('/api/auth/login', {
    method: 'POST',
    json: { username: 'victimuser', password },
    headers: { 'x-forwarded-for': '192.168.10.104' }
  });
  assert.equal(nonAdminLogin.status, 200);
  const { data: { token } } = await nonAdminLogin.json();

  // Summary reflects plan limit
  const summaryRes = await request('/api/tasks/stats/summary', { token });
  assert.equal(summaryRes.status, 200);
  const summary = await summaryRes.json();
  assert.equal(summary.userDailyLimit, 5, 'Free user upload limit is 5');
  assert.equal(summary.videoUploadsUsed, summary.uploadsToday, 'videoUploadsUsed matches uploadsToday for non-admin');

  // Attempting to upload 5 videos when 1 was already used exceeds the limit (1 + 5 = 6 > 5)
  const form = new FormData();
  for (let i = 0; i < 5; i++) {
    form.append('videos', new Blob([Buffer.from('000000186674797069736f6d0000020069736f6d69736f6d', 'hex')], { type: 'video/mp4' }), `overflow_${i}.mp4`);
  }
  form.append('mode', 'direct');

  const overflowRes = await request('/api/tasks/import', { method: 'POST', token, body: form });
  assert.equal(overflowRes.status, 403, 'Import exceeding plan limit must be rejected with 403');
  const overflowJson = await overflowRes.json();
  const errMsg = overflowJson.message || (typeof overflowJson.error === 'string' ? overflowJson.error : overflowJson.error?.message);
  assert.match(errMsg, /Batas upload video/);
});

test('Defense-in-depth: Server strips XSS script and HTML tags on task update', async () => {
  const loginRes = await request('/api/auth/login', {
    method: 'POST',
    json: { username: 'adminuser', password },
    headers: { 'x-forwarded-for': '192.168.10.105' }
  });
  assert.equal(loginRes.status, 200);
  const { data: { token } } = await loginRes.json();

  // Create a task
  const form = new FormData();
  form.append('videos', new Blob([Buffer.from('000000186674797069736f6d0000020069736f6d69736f6d', 'hex')], { type: 'video/mp4' }), 'xss_test.mp4');
  form.append('mode', 'direct');
  const importRes = await request('/api/tasks/import', { method: 'POST', token, body: form });
  assert.equal(importRes.status, 200);
  const importJson = await importRes.json();
  const taskId = importJson.ids[0];

  // Send XSS payload in metadata_title and metadata_description
  const updateRes = await request(`/api/tasks/${taskId}`, {
    method: 'PUT',
    token,
    json: {
      metadata_title: '<script>alert(1)</script>Clean Title',
      metadata_description: 'Watch this <img src=x onerror=alert(2)> safely'
    }
  });
  assert.equal(updateRes.status, 200);

  // Retrieve task and verify tags were stripped
  const getRes = await request(`/api/tasks/${taskId}`, { token });
  assert.equal(getRes.status, 200);
  const task = await getRes.json();
  assert.equal(task.metadata_title, 'Clean Title', 'Script tags and contents must be stripped');
  assert.equal(task.metadata_description, 'Watch this  safely', 'HTML tags must be stripped');

  // Deleting uncompleted task refunds quota
  const delRes = await request(`/api/tasks/${taskId}`, { method: 'DELETE', token });
  assert.equal(delRes.status, 200);
});
