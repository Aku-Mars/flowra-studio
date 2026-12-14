// Flowra Studio - Landing Page Client Controller
window.__flowraBase = (function () {
  var p = window.location.pathname;
  var i = p.lastIndexOf('/');
  return p.substring(0, i + 1);
})();

// ===== Bilingual i18n untuk Landing Page =====
const BROWSER_LANG_ID = (navigator.language || navigator.userLanguage || 'en').startsWith('id');
let activeLang = localStorage.getItem('flowra_lang') || (BROWSER_LANG_ID ? 'id' : 'en');

function applyLanguage(lang) {
  activeLang = lang;
  localStorage.setItem('flowra_lang', lang);
  document.documentElement.lang = lang;

  const btn = document.getElementById('langSwitcher');
  if (btn) {
    btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:4px;"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg><span>${lang === 'id' ? 'ID' : 'EN'}</span>`;
  }

  const premiumCard = document.getElementById('premiumCard');
  if (premiumCard) {
    premiumCard.setAttribute('data-pop', lang === 'id' ? 'POPULER' : 'POPULAR');
  }

  document.querySelectorAll('[data-id]').forEach(el => {
    const textID = el.getAttribute('data-id');
    const textEN = el.getAttribute('data-en');
    const v = lang === 'id' ? textID : textEN;
    if (!v) return;
    if (v.indexOf('<') !== -1) el.innerHTML = v;
    else el.textContent = v;
  });

  updateAuthButton();
}

function toggleLanguage() {
  applyLanguage(activeLang === 'id' ? 'en' : 'id');
}

function updateAuthButton() {
  const btn = document.getElementById('navAuthBtn');
  if (!btn) return;
  const isLoggedIn = !!localStorage.getItem('flowra_session_token');
  if (isLoggedIn) {
    btn.textContent = activeLang === 'id' ? 'Dashboard' : 'Dashboard';
    btn.setAttribute('href', window.__flowraBase + 'dashboard');
  } else {
    btn.textContent = activeLang === 'id' ? 'Masuk' : 'Login';
    btn.setAttribute('href', window.__flowraBase + 'login');
  }
}

function toggleFaq(btn) {
  const item = btn.parentElement;
  const answer = btn.nextElementSibling;
  const isOpen = item.classList.contains('open');

  document.querySelectorAll('.faq-item.open').forEach(other => {
    if (other !== item) {
      other.classList.remove('open');
      other.querySelector('.faq-a').style.maxHeight = '0px';
      other.querySelector('.faq-q').setAttribute('aria-expanded', 'false');
    }
  });

  if (isOpen) {
    item.classList.remove('open');
    answer.style.maxHeight = '0px';
    btn.setAttribute('aria-expanded', 'false');
  } else {
    item.classList.add('open');
    answer.style.maxHeight = answer.scrollHeight + 'px';
    btn.setAttribute('aria-expanded', 'true');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  applyLanguage(activeLang);
  document.getElementById('langSwitcher')?.addEventListener('click', toggleLanguage);
  document.querySelectorAll('.faq-q').forEach(button => button.addEventListener('click', () => toggleFaq(button)));
  const landingMenuBtn = document.getElementById('landingMenuBtn');
  const landingNav = document.getElementById('landingNav');
  if (landingMenuBtn && landingNav) {
    landingMenuBtn.addEventListener('click', () => {
      const open = landingNav.classList.toggle('open');
      landingMenuBtn.setAttribute('aria-expanded', String(open));
      landingMenuBtn.setAttribute('aria-label', open ? 'Tutup navigasi' : 'Buka navigasi');
    });
    landingNav.addEventListener('click', (event) => {
      if (event.target.closest('a')) {
        landingNav.classList.remove('open');
        landingMenuBtn.setAttribute('aria-expanded', 'false');
        landingMenuBtn.setAttribute('aria-label', 'Buka navigasi');
      }
    });
  }
});
