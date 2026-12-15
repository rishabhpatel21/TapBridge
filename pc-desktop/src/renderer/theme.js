(function () {
  var STORAGE_KEY = 'tapbridge.theme';
  var root = document.documentElement;

  function readStoredTheme() {
    try {
      var value = window.localStorage.getItem(STORAGE_KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch (_error) {
      return null;
    }
  }

  function preferredTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }

  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    var button = document.getElementById('theme-toggle-btn');
    if (button) {
      button.textContent = theme === 'light' ? 'Switch to dark' : 'Switch to light';
      button.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
    }
  }

  applyTheme(readStoredTheme() || preferredTheme());

  document.addEventListener('DOMContentLoaded', function () {
    applyTheme(root.getAttribute('data-theme') || 'dark');
    var button = document.getElementById('theme-toggle-btn');
    if (!button) return;
    button.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      applyTheme(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch (_error) {
        /* storage unavailable: theme still applies for this session */
      }
    });
  });
})();
