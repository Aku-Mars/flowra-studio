// Flowra Studio - Clean URL redirect helper for login
(function () {
  if (window.location.pathname.indexOf('login.html') !== -1) {
    var clean = window.location.pathname.replace('login.html', 'login');
    window.location.replace(clean + window.location.search + window.location.hash);
  }
})();
