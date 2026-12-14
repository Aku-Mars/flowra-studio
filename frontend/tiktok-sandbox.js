(() => {
  const API = '/api';
  const tokenKey = 'flowra_session_token';
  const userKey = 'flowra_user';
  const $ = id => document.getElementById(id);
  const message = (text, error = false) => { $('sandboxMessage').textContent = text; $('sandboxMessage').className = `sandbox-message${error ? ' error' : ''}`; };
  async function request(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    const token = localStorage.getItem(tokenKey);
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.body && !headers['Content-Type']) { headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(options.body); }
    const response = await fetch(API + path, { ...options, headers });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error?.message || body.error || `Request failed (${response.status})`);
    return body;
  }
  async function loadStatus() { try { const status = await request('/tiktok-sandbox/status'); $('sandboxStatus').textContent = status.configured ? 'Sandbox credentials configured.' : 'Sandbox credentials are not configured on the server yet.'; $('sandboxStatus').classList.toggle('ok', status.configured); } catch (error) { $('sandboxStatus').textContent = error.message; } }
  function showSession() { const user = JSON.parse(localStorage.getItem(userKey) || 'null'); const loggedIn = Boolean(localStorage.getItem(tokenKey)); $('loginForm').hidden = loggedIn; $('sessionPanel').hidden = !loggedIn; if (loggedIn) $('sessionUser').textContent = `Logged in as ${user?.username || 'Flowra user'}`; }
  $('loginButton').addEventListener('click', async () => { $('loginButton').disabled = true; try { const result = await request('/auth/login', { method: 'POST', body: { username: $('username').value.trim(), password: $('password').value } }); localStorage.setItem(tokenKey, result.data.token); localStorage.setItem(userKey, JSON.stringify(result.data.user)); message('Flowra session ready.'); showSession(); } catch (error) { message(error.message, true); } finally { $('loginButton').disabled = false; } });
  $('startButton').addEventListener('click', async () => { $('startButton').disabled = true; try { const result = await request('/tiktok-sandbox/auth/start'); window.location.href = result.authorizationUrl; } catch (error) { message(error.message, true); $('startButton').disabled = false; } });
  $('logoutButton').addEventListener('click', () => { localStorage.removeItem(tokenKey); localStorage.removeItem(userKey); showSession(); message('Session cleared.'); });
  loadStatus(); showSession();
})();
