// State and save logic for the OBS Studio settings card. It has no DOM access, so the tests can
// drive it directly; renderer.js draws `view()` and forwards the page's events.
//
// Rules this keeps: the switch's last click wins; a password is sent only when text was typed,
// and an empty field always means "keep the saved one" (removing is a separate action); a
// failed save returns every control to the saved values.
(function (root) {
  var MIN_PORT = 1024;
  var MAX_PORT = 65535;
  var DEFAULT_SAVED = { enabled: false, port: 4455, hasPassword: false };
  var SAVE_FAILED = 'TapBridge could not save the OBS settings';
  var TEST_FAILED = 'TapBridge could not test the connection to OBS';

  function parsePort(text) {
    var trimmed = String(text).trim();
    var port = /^\d{1,5}$/.test(trimmed) ? Number(trimmed) : NaN;
    return port >= MIN_PORT && port <= MAX_PORT ? port : null;
  }

  function create(options) {
    var api = options.api;
    var notify = options.onChange || function () {};
    var saved = DEFAULT_SAVED;
    // null means "not edited": the saved value is shown.
    var wantedEnabled = null;
    var portText = null;
    var password = null;
    var revealed = false;
    var status = null;
    var testing = false;
    var queue = Promise.resolve();

    function setStatus(text, failed) {
      status = text ? { text: text, failed: Boolean(failed) } : null;
    }

    function view() {
      var typed = password !== null;
      var action = null;
      if (typed) action = revealed ? 'hide' : 'show';
      else if (saved.hasPassword) action = 'remove';
      return {
        enabled: wantedEnabled === null ? saved.enabled : wantedEnabled,
        port: portText === null ? String(saved.port) : portText,
        password: typed ? password : '',
        revealed: typed && revealed,
        placeholder: saved.hasPassword ? 'A password is saved' : 'No password',
        action: action,
        status: status,
        testing: testing
      };
    }

    function receive(obs) {
      saved = obs && typeof obs === 'object' ? obs : DEFAULT_SAVED;
      notify();
    }

    /** Saves what is on screen. `removePassword` sends an explicit empty password. */
    function save(removePassword) {
      var run = async function () {
        var enabled = wantedEnabled === null ? saved.enabled : wantedEnabled;
        var text = portText === null ? String(saved.port) : portText;
        var sentPassword = removePassword ? '' : password;
        var port = parsePort(text);
        if (port === null) {
          portText = null;
          if (wantedEnabled === enabled) wantedEnabled = null;
          setStatus('Enter a port from ' + MIN_PORT + ' to ' + MAX_PORT + '.', true);
          notify();
          return false;
        }
        if (enabled === saved.enabled && port === saved.port && sentPassword === null) {
          portText = null;
          wantedEnabled = null;
          notify();
          return true;
        }
        var payload = { enabled: enabled, port: port };
        if (sentPassword !== null) payload.password = sentPassword;
        var res;
        try {
          res = await api.configureObs(payload);
        } catch {
          res = null;
        }
        // Anything changed while the save ran is kept and saved by its own event.
        if (wantedEnabled === enabled) wantedEnabled = null;
        if (portText === text) portText = null;
        if (sentPassword !== null && password === sentPassword) password = null;
        if (!res || !res.ok) {
          setStatus((res && res.error) || SAVE_FAILED, true);
          notify();
          return false;
        }
        saved = (res.data && res.data.obs) || saved;
        if (password === null) revealed = false;
        setStatus(removePassword ? 'OBS password removed.' : 'OBS settings saved.', false);
        notify();
        return true;
      };
      queue = queue.then(run, run);
      return queue;
    }

    return {
      view: view,
      receive: receive,
      whenIdle: function () {
        return queue;
      },
      setEnabled: function (value) {
        wantedEnabled = Boolean(value);
        setStatus('');
        notify();
        return save(false);
      },
      setPortText: function (text) {
        portText = String(text);
      },
      commitPort: function () {
        setStatus('');
        return save(false);
      },
      setPassword: function (text) {
        password = text === '' ? null : String(text);
        if (password === null) revealed = false;
      },
      /** Called when focus leaves the password field and its button, or on Enter. */
      commitPassword: function () {
        if (password === null) return Promise.resolve(true);
        setStatus('');
        return save(false);
      },
      toggleReveal: function () {
        if (password === null) return;
        revealed = !revealed;
        notify();
      },
      removePassword: function () {
        if (password !== null || !saved.hasPassword) return Promise.resolve(false);
        setStatus('');
        return save(true);
      },
      test: async function () {
        if (testing) return false;
        testing = true;
        setStatus('');
        notify();
        try {
          await queue;
          if (!(await save(false))) return false;
          var result;
          try {
            result = await api.testObs();
          } catch {
            result = null;
          }
          var message = result && typeof result.message === 'string' ? result.message : TEST_FAILED;
          setStatus(message, !(result && result.ok));
          return Boolean(result && result.ok);
        } finally {
          testing = false;
          notify();
        }
      }
    };
  }

  var api = { create: create, parsePort: parsePort };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ObsSettings = api;
})(typeof window !== 'undefined' ? window : globalThis);
