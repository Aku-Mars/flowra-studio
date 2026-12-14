// Cloudflare Turnstile Verification Service
const db = require('../db/database');

function getTurnstileSecretKey() {
  return process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY ||
         db.prepare("SELECT value FROM settings WHERE key='turnstile_secret_key'").get()?.value ||
         '';
}

function getTurnstileSiteKey() {
  return process.env.CLOUDFLARE_TURNSTILE_SITE_KEY ||
         db.prepare("SELECT value FROM settings WHERE key='turnstile_site_key'").get()?.value ||
         '';
}

function isTurnstileEnabled() {
  const siteKey = getTurnstileSiteKey();
  return Boolean(siteKey);
}

function getTurnstileConfig() {
  const enabled = isTurnstileEnabled();
  const siteKey = getTurnstileSiteKey();
  return { enabled, siteKey: enabled ? siteKey : '' };
}

async function verifyTurnstileToken(token, clientIp) {
  if (process.env.FLOWRA_TEST_MODE === '1') {
    return { success: true, bypassed: true };
  }
  const secret = getTurnstileSecretKey();
  if (!secret) {
    // If not configured (e.g. dev environment), allow through gracefully
    return { success: true, bypassed: true };
  }

  if (!token || typeof token !== 'string' || !token.trim()) {
    return { success: false, error: 'Verifikasi captcha diperlukan.' };
  }

  try {
    const formData = new URLSearchParams();
    formData.append('secret', secret);
    formData.append('response', token.trim());

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Flowra-Studio/2.2.6'
      },
      body: formData.toString(),
      signal: controller.signal
    });
    clearTimeout(timeout);

    const outcome = await res.json();
    if (outcome.success) {
      return { success: true };
    }

    const errorCodes = Array.isArray(outcome['error-codes']) ? outcome['error-codes'].join(', ') : 'invalid-captcha';
    console.warn(`[Turnstile] Verification failed: ${errorCodes}`);
    return {
      success: false,
      error: 'Validasi captcha gagal. Silakan coba lagi.',
      errorCodes
    };
  } catch (err) {
    console.error('[Turnstile] Error communicating with Cloudflare:', err.message);
    // If Cloudflare endpoint timed out or network error in server, log error
    return {
      success: false,
      error: 'Gagal memverifikasi captcha karena gangguan koneksi. Silakan coba lagi.'
    };
  }
}

module.exports = {
  isTurnstileEnabled,
  getTurnstileConfig,
  verifyTurnstileToken
};
