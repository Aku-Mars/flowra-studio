// Flowra Studio - Privacy & Terms Legal Page Controller (English Only)
document.addEventListener('DOMContentLoaded', () => {
  document.documentElement.lang = 'en';

  if (typeof AOS !== 'undefined') {
    AOS.init({ duration: 600, once: true, offset: 60 });
  }

  const menuBtn = document.getElementById('pageMenuBtn');
  const pageNav = document.getElementById('pageNav');
  if (menuBtn && pageNav) {
    menuBtn.addEventListener('click', () => {
      const open = pageNav.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', String(open));
      menuBtn.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    });
    pageNav.addEventListener('click', (e) => {
      if (e.target.closest('a')) {
        pageNav.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
        menuBtn.setAttribute('aria-label', 'Open navigation');
      }
    });
  }

  const tocLinks = document.querySelectorAll('.toc-list a');
  const sections = document.querySelectorAll('.card[id]');
  if (sections.length > 0) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          tocLinks.forEach(l => l.classList.remove('active'));
          const active = document.querySelectorAll(`.toc-list a[href="#${entry.target.id}"]`);
          active.forEach(l => l.classList.add('active'));
        }
      });
    }, { rootMargin: '-20% 0px -70% 0px' });
    sections.forEach(s => observer.observe(s));
  }
});
