const crypto = require('crypto');

const states = new Map();
const AUTH_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
const USER_URL = 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url';

function config() {
  return {
    clientKey: process.env.FLOWRA_TIKTOK_SANDBOX_CLIENT_KEY || '',
    clientSecret: process.env.FLOWRA_TIKTOK_SANDBOX_CLIENT_SECRET || '',
    redirectUri: process.env.FLOWRA_TIKTOK_SANDBOX_REDIRECT_URI || 'https://app.example.com/api/tiktok-sandbox/callback'
  };
}

function isConfigured() {
  const current = config();
  return Boolean(current.clientKey && current.clientSecret && current.redirectUri);
}

function createState(userId) {
  const state = crypto.randomBytes(24).toString('hex');
  states.set(state, { userId, expiresAt: Date.now() + 10 * 60 * 1000 });
  return state;
}

function consumeState(state) {
  const entry = states.get(state);
  states.delete(state);
  if (!entry || entry.expiresAt < Date.now()) return null;
  return entry;
}

function authorizationUrl(userId) {
  const current = config();
  if (!isConfigured()) throw new Error('TikTok sandbox credential belum dikonfigurasi di environment.');
  const state = createState(userId);
  const url = new URL(AUTH_URL);
  url.searchParams.set('client_key', current.clientKey);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'user.info.basic');
  url.searchParams.set('redirect_uri', current.redirectUri);
  url.searchParams.set('state', state);
  return url.toString();
}

async function exchangeCode(code, state) {
  const entry = consumeState(state);
  if (!entry) throw new Error('State TikTok tidak valid atau sudah kedaluwarsa.');
  const current = config();
  const body = new URLSearchParams({ client_key: current.clientKey, client_secret: current.clientSecret, code, grant_type: 'authorization_code', redirect_uri: current.redirectUri });
  const response = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const payload = await response.json();
  if (!response.ok || payload.error) throw new Error(payload.error_description || payload.error || `TikTok token exchange HTTP ${response.status}`);
  return { userId: entry.userId, accessToken: payload.access_token, openId: payload.open_id, expiresIn: payload.expires_in };
}

async function getUser(accessToken) {
  const response = await fetch(USER_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
  const payload = await response.json();
  const apiError = payload.error;
  if (!response.ok || (apiError && apiError.code && apiError.code !== 'ok')) {
    const detail = apiError?.message || apiError?.code || `HTTP ${response.status}`;
    throw new Error(`TikTok user info gagal: ${detail}`);
  }
  if (!payload.data?.user) throw new Error('TikTok user info tidak mengembalikan data user. Periksa scope user.info.basic dan akun target.');
  return payload.data;
}

module.exports = { config, isConfigured, authorizationUrl, exchangeCode, getUser };
