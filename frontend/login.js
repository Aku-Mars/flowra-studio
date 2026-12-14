// Flowra Studio - Auth & Login Client Controller
// ===== State & paths =====
let mode = 'login';
const BROWSER_LANG_ID = (navigator.language || navigator.userLanguage || 'en').startsWith('id');
let currentLanguage = localStorage.getItem('flowra_lang') || (BROWSER_LANG_ID ? 'id' : 'en');

// Base path untuk API & redirect (mendukung "/login" maupun "/login.html")
const basePath = (function () {
  const segments = window.location.pathname.split('/').filter(Boolean);
  const loginIndex = segments.findIndex(segment => segment === 'login' || segment === 'login.html');
  const baseSegments = loginIndex === -1 ? segments : segments.slice(0, loginIndex);
  return '/' + (baseSegments.length ? baseSegments.join('/') + '/' : '');
})();
const API = basePath + 'api/auth';

async function fetchWithTimeout(url, options, timeoutMs = 20000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) throw new Error(messages[currentLanguage].errGeneric);
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

// Fix link relatif brand-footer agar selalu ke landing (./ dari /flowra/login = /flowra/)
document.addEventListener('DOMContentLoaded', () => {
  const backLink = document.querySelector('.brand-footer a');
  if (backLink) backLink.setAttribute('href', basePath);
});

// ===== Auto-redirect jika sudah login =====
if (localStorage.getItem('flowra_session_token')) {
  window.location.replace(basePath + 'dashboard');
}

// ===== Bilingual messages =====
const messages = {
  en: {
    usernameMin: 'Username must be at least 3 characters.',
    passwordMin: 'Password must be at least 8 characters.',
    errGeneric: 'Something went wrong. Please try again.',
    regSuccess: 'Registration successful! Logging you in...',
    loginTitle: 'Welcome back',
    loginSub: 'Sign in to your Flowra account to continue.',
    registerTitle: 'Create your account',
    registerSub: 'Start automating your uploads in under a minute.',
    loginBtn: 'Login',
    registerBtn: 'Create Account',
    showPwd: 'Show password',
    hidePwd: 'Hide password',
    sendOtp: 'Send OTP',
    sendingOtp: 'Sending...',
    resendOtp: 'Resend ({s}s)',
    otpSent: '6-digit OTP sent to your email. Valid for 5 minutes.',
    otpRequired: 'Please enter the 6-digit OTP code sent to your email.',
    turnstileRequired: 'Please complete the captcha verification first.',
    invalidEmail: 'Please enter a valid email address first.'
  },
  id: {
    usernameMin: 'Username minimal 3 karakter.',
    passwordMin: 'Password minimal 8 karakter.',
    errGeneric: 'Terjadi kesalahan sistem. Silakan coba lagi.',
    regSuccess: 'Pendaftaran berhasil! Sedang masuk...',
    loginTitle: 'Selamat datang kembali',
    loginSub: 'Masuk ke akun Flowra Anda untuk melanjutkan.',
    registerTitle: 'Buat akun Anda',
    registerSub: 'Mulai otomatisasi upload Anda dalam sekejap.',
    loginBtn: 'Masuk',
    registerBtn: 'Buat Akun',
    showPwd: 'Tampilkan sandi',
    hidePwd: 'Sembunyikan sandi',
    sendOtp: 'Kirim OTP',
    sendingOtp: 'Mengirim...',
    resendOtp: 'Kirim Ulang ({s}d)',
    otpSent: 'Kode OTP 6-digit berhasil dikirim ke email. Berlaku 5 menit.',
    otpRequired: 'Silakan masukkan kode OTP 6-digit yang dikirim ke email.',
    turnstileRequired: 'Silakan selesaikan verifikasi captcha terlebih dahulu.',
    invalidEmail: 'Masukkan alamat email yang valid terlebih dahulu.'
  }
};

// ===== Cloudflare Turnstile =====
let turnstileWidgetId = null;
let turnstileSiteKey = null;
let turnstileEnabled = false;

async function initTurnstile() {
  try {
    const res = await fetchWithTimeout(API + '/turnstile-config', {}, 5000);
    const data = await res.json();
    if (data.success && data.data && data.data.enabled && data.data.siteKey) {
      turnstileSiteKey = data.data.siteKey;
      turnstileEnabled = true;
      const el = document.getElementById('turnstileWidget');
      if (el) el.classList.add('active');
      renderTurnstile();
    }
  } catch (e) {
    // Dev bypass
  }
}

function renderTurnstile() {
  if (!turnstileEnabled || !turnstileSiteKey || !window.turnstile) return;
  const el = document.getElementById('turnstileWidget');
  if (!el) return;
  el.classList.add('active');
  if (turnstileWidgetId !== null) {
    try { window.turnstile.remove(turnstileWidgetId); } catch (_) {}
    turnstileWidgetId = null;
  }
  el.innerHTML = '';
  try {
    turnstileWidgetId = window.turnstile.render('#turnstileWidget', {
      sitekey: turnstileSiteKey,
      theme: 'dark',
      'expired-callback': () => {
        resetTurnstile();
      },
      'error-callback': () => {
        resetTurnstile();
      }
    });
  } catch (err) {
    console.warn('Turnstile render error:', err);
  }
}

function resetTurnstile() {
  if (!window.turnstile) return;
  try {
    if (turnstileWidgetId !== null) {
      window.turnstile.reset(turnstileWidgetId);
    } else {
      window.turnstile.reset();
    }
  } catch (_) {
    // If widget was unmounted or reset failed, re-render fresh
    if (turnstileEnabled && turnstileSiteKey) {
      renderTurnstile();
    }
  }
}

function getTurnstileToken() {
  if (!turnstileEnabled || turnstileWidgetId === null || !window.turnstile) return '';
  return window.turnstile.getResponse(turnstileWidgetId) || '';
}

// ===== Email OTP =====
let otpCooldownTimer = null;
let otpCooldownSeconds = 0;

function startOtpCooldown(seconds = 60) {
  otpCooldownSeconds = seconds;
  const sendOtpBtn = document.getElementById('sendOtpBtn');
  if (!sendOtpBtn) return;
  sendOtpBtn.disabled = true;
  if (otpCooldownTimer) clearInterval(otpCooldownTimer);

  const M = messages[currentLanguage];
  sendOtpBtn.textContent = M.resendOtp.replace('{s}', otpCooldownSeconds);

  otpCooldownTimer = setInterval(() => {
    otpCooldownSeconds--;
    if (otpCooldownSeconds <= 0) {
      clearInterval(otpCooldownTimer);
      otpCooldownTimer = null;
      sendOtpBtn.disabled = false;
      sendOtpBtn.textContent = messages[currentLanguage].sendOtp;
    } else {
      sendOtpBtn.textContent = messages[currentLanguage].resendOtp.replace('{s}', otpCooldownSeconds);
    }
  }, 1000);
}

async function handleSendOtp() {
  const email = document.getElementById('email').value.trim();
  const alertBox = document.getElementById('alertBox');
  const sendOtpBtn = document.getElementById('sendOtpBtn');
  const otpRow = document.getElementById('otpRow');
  const otpHintText = document.getElementById('otpHintText');
  const M = messages[currentLanguage];

  alertBox.className = 'alert-box';
  alertBox.textContent = '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    alertBox.className = 'alert-box show';
    alertBox.textContent = M.invalidEmail;
    document.getElementById('email').focus();
    return;
  }

  const turnstileToken = getTurnstileToken();
  if (turnstileEnabled && !turnstileToken) {
    alertBox.className = 'alert-box show';
    alertBox.textContent = M.turnstileRequired || (currentLanguage === 'id' ? 'Selesaikan verifikasi keamanan (CAPTCHA) terlebih dahulu.' : 'Please complete the security CAPTCHA verification first.');
    return;
  }

  sendOtpBtn.disabled = true;
  sendOtpBtn.textContent = M.sendingOtp;

  try {
    const payload = { email, type: 'register' };
    if (turnstileToken) payload.turnstile_token = turnstileToken;

    const res = await fetchWithTimeout(API + '/send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();

    // Reset widget so user gets a fresh token for registration submit
    resetTurnstile();

    if (!res.ok || !data.success) {
      throw new Error(data.error?.message || M.errGeneric);
    }

    otpRow.style.display = 'block';
    if (otpHintText) {
      otpHintText.textContent = data.message || M.otpSent;
    }

    alertBox.className = 'alert-box success show';
    alertBox.textContent = data.message || (currentLanguage === 'id' ? '✓ Kode OTP 6-digit telah dikirimkan ke email Anda.' : '✓ 6-digit OTP code sent to your email.');

    startOtpCooldown(60);
    document.getElementById('otpCode').focus();
  } catch (err) {
    resetTurnstile();
    alertBox.className = 'alert-box show';
    alertBox.textContent = err.message;
    sendOtpBtn.disabled = false;
    sendOtpBtn.textContent = M.sendOtp;
  }
}

// ===== Language engine =====
function setLang(l) {
  currentLanguage = l;
  localStorage.setItem('flowra_lang', l);
  document.documentElement.lang = l;

  document.getElementById('langIdBtn').classList.toggle('active', l === 'id');
  document.getElementById('langEnBtn').classList.toggle('active', l === 'en');

  // Update semua elemen dengan data-en / data-id
  document.querySelectorAll('[data-en]').forEach(el => {
    const text = l === 'id' ? el.getAttribute('data-id') : el.getAttribute('data-en');
    if (text && text.indexOf('<') !== -1) {
      el.innerHTML = text;
    } else if (text) {
      el.textContent = text;
    }
  });

  // Update placeholder
  document.querySelectorAll('[data-ph-en]').forEach(el => {
    el.placeholder = l === 'id' ? el.getAttribute('data-ph-id') : el.getAttribute('data-ph-en');
  });

  // Update judul & subtitle sesuai mode
  const M = messages[l];
  document.getElementById('authTitle').textContent = mode === 'login' ? M.loginTitle : M.registerTitle;
  document.getElementById('authSubtitle').textContent = mode === 'login' ? M.loginSub : M.registerSub;
  document.querySelector('#submitBtn .btn-label').textContent = mode === 'login' ? M.loginBtn : M.registerBtn;
  const sendOtpBtn = document.getElementById('sendOtpBtn');
  if (sendOtpBtn && !otpCooldownTimer) {
    sendOtpBtn.textContent = M.sendOtp;
  }
}

// ===== Tab switcher =====
function switchTab(newMode) {
  mode = newMode;
  document.getElementById('loginTab').classList.toggle('active', mode === 'login');
  document.getElementById('registerTab').classList.toggle('active', mode === 'register');
  document.getElementById('emailGroup').style.display = mode === 'register' ? 'block' : 'none';

  const M = messages[currentLanguage];
  document.getElementById('authTitle').textContent = mode === 'login' ? M.loginTitle : M.registerTitle;
  document.getElementById('authSubtitle').textContent = mode === 'login' ? M.loginSub : M.registerSub;
  document.querySelector('#submitBtn .btn-label').textContent = mode === 'login' ? M.loginBtn : M.registerBtn;

  // Update autocomplete attribute password berdasarkan mode
  document.getElementById('password').setAttribute('autocomplete', mode === 'register' ? 'new-password' : 'current-password');

  document.getElementById('alertBox').classList.remove('show');

  if (mode === 'login') {
    document.getElementById('otpRow').style.display = 'none';
    document.getElementById('otpCode').value = '';
  }

  resetTurnstile();
}

// ===== Password visibility toggle =====
document.getElementById('pwdToggle').addEventListener('click', () => {
  const input = document.getElementById('password');
  const isPwd = input.type === 'password';
  input.type = isPwd ? 'text' : 'password';
  document.getElementById('pwdToggle').setAttribute('aria-label', isPwd ? messages[currentLanguage].hidePwd : messages[currentLanguage].showPwd);
});

// ===== Submit handler =====
async function handleSubmit(e) {
  e.preventDefault();
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value.trim();
  const email = document.getElementById('email').value.trim();
  const otpCode = document.getElementById('otpCode').value.trim();
  const alertBox = document.getElementById('alertBox');
  const submitBtn = document.getElementById('submitBtn');
  const M = messages[currentLanguage];

  alertBox.classList.remove('show');

  // Validasi panjang input saat register
  if (mode === 'register') {
    if (username.length < 3) {
      alertBox.textContent = M.usernameMin;
      alertBox.classList.add('show');
      return;
    }
    if (password.length < 8) {
      alertBox.textContent = M.passwordMin;
      alertBox.classList.add('show');
      return;
    }
    if (email && !otpCode) {
      alertBox.textContent = M.otpRequired;
      alertBox.classList.add('show');
      document.getElementById('otpCode').focus();
      return;
    }
  }

  const turnstileToken = getTurnstileToken();
  if (turnstileEnabled && !turnstileToken) {
    alertBox.textContent = M.turnstileRequired;
    alertBox.classList.add('show');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.classList.add('loading');

  try {
    const endpoint = mode === 'login' ? '/login' : '/register';
    const payload = mode === 'login'
      ? { username, password }
      : { username, password, email: email || undefined, otp_code: otpCode || undefined };

    if (turnstileToken) payload.turnstile_token = turnstileToken;

    const res = await fetchWithTimeout(API + endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();

    if (!res.ok || !data.success) {
      throw new Error(data.error?.message || M.errGeneric);
    }

    if (mode === 'register') {
      // Simpan session token langsung dari respon pendaftaran
      if (data.data?.token) {
        localStorage.setItem('flowra_session_token', data.data.token);
        if (data.data.user) {
          localStorage.setItem('flowra_user', JSON.stringify(data.data.user));
        }
      }
      alertBox.className = 'alert-box success show';
      alertBox.textContent = currentLanguage === 'id'
        ? '✓ Pendaftaran berhasil! Mengalihkan ke dashboard...'
        : '✓ Registration successful! Redirecting to dashboard...';

      setTimeout(() => {
        window.location.href = basePath + 'dashboard';
      }, 800);
      return;
    } else {
      // Simpan session token saat login
      localStorage.setItem('flowra_session_token', data.data.token);
      if (data.data.user) {
        localStorage.setItem('flowra_user', JSON.stringify(data.data.user));
      }
      alertBox.className = 'alert-box success show';
      alertBox.textContent = currentLanguage === 'id'
        ? '✓ Login berhasil! Selamat datang kembali...'
        : '✓ Login successful! Redirecting to dashboard...';

      setTimeout(() => {
        window.location.href = basePath + 'dashboard';
      }, 600);
      return;
    }
  } catch (err) {
    alertBox.className = 'alert-box show';
    alertBox.textContent = err.message;
  } finally {
    submitBtn.disabled = false;
    submitBtn.classList.remove('loading');
    resetTurnstile();
  }
}

// ===== Init =====
document.addEventListener('DOMContentLoaded', () => {
  setLang(currentLanguage);
  document.getElementById('langIdBtn').addEventListener('click', () => setLang('id'));
  document.getElementById('langEnBtn').addEventListener('click', () => setLang('en'));
  document.getElementById('loginTab').addEventListener('click', () => switchTab('login'));
  document.getElementById('registerTab').addEventListener('click', () => switchTab('register'));
  document.getElementById('authForm').addEventListener('submit', handleSubmit);
  document.getElementById('sendOtpBtn').addEventListener('click', handleSendOtp);

  // Auto-switch ke tab Register jika URL memiliki ?register=1
  const params = new URLSearchParams(window.location.search);
  if (params.get('register') === '1') {
    switchTab('register');
  }

  // Inisialisasi Cloudflare Turnstile
  initTurnstile();
  const checkTurnstileInterval = setInterval(() => {
    if (window.turnstile && turnstileEnabled && turnstileWidgetId === null) {
      renderTurnstile();
      clearInterval(checkTurnstileInterval);
    }
  }, 500);
  setTimeout(() => clearInterval(checkTurnstileInterval), 10000);

  // Fokus otomatis ke username
  document.getElementById('username').focus();
});
