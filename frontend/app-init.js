// Flowra Studio - SPA Route Redirection Initializer
(function () {
  var base = window.location.pathname.replace(/app\.html.*$/, '');
  if (!base.endsWith('/')) base += '/';
  var match = (window.location.hash || '').match(/^#\/([a-z]*)$/);
  var route = match ? (match[1] || 'dashboard') : 'dashboard';
  if (window.location.pathname.indexOf('app.html') !== -1) window.location.replace(base + route);
})();
