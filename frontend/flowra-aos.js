document.addEventListener('DOMContentLoaded', () => {
  if (!window.AOS || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  window.AOS.init({
    duration: 650,
    easing: 'ease-out-cubic',
    once: true,
    offset: 70,
    anchorPlacement: 'top-bottom'
  });
});
