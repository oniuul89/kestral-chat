(function () {
  if (typeof window === 'undefined' || window.__kestrelExtensionGuardInstalled) {
    return;
  }
  window.__kestrelExtensionGuardInstalled = true;

  var EXTENSION_PREFIXES = [
    'chrome-extension://',
    'moz-extension://',
    'safari-extension://',
    'safari-web-extension://',
    'webkit-masked-url://',
  ];
  var GETTER_ONLY_FETCH_RE =
    /cannot set property fetch of #<window> which has only a getter/i;

  function hasExtensionProtocol(value) {
    if (!value) return false;
    var lower = String(value).toLowerCase();
    for (var i = 0; i < EXTENSION_PREFIXES.length; i++) {
      if (lower.indexOf(EXTENSION_PREFIXES[i]) !== -1) return true;
    }
    return false;
  }

  function startsWithExtensionProtocol(value) {
    if (!value) return false;
    var lower = String(value).toLowerCase();
    for (var i = 0; i < EXTENSION_PREFIXES.length; i++) {
      if (lower.indexOf(EXTENSION_PREFIXES[i]) === 0) return true;
    }
    return false;
  }

  function isExtensionError(filename, message, stack) {
    var origin = (window.location && window.location.origin) || '';
    var src = filename ? String(filename).trim() : '';
    var msg = message ? String(message).trim() : '';
    var stk = stack ? String(stack).trim() : '';

    if (src && startsWithExtensionProtocol(src)) {
      return true;
    }

    var stackFromApp = Boolean(origin && stk.indexOf(origin) !== -1);
    if (stk && hasExtensionProtocol(stk) && !stackFromApp) {
      return true;
    }

    if (
      GETTER_ONLY_FETCH_RE.test(msg) &&
      !stackFromApp &&
      (!src || !origin || src.indexOf(origin) !== 0)
    ) {
      return true;
    }

    return false;
  }

  window.addEventListener(
    'error',
    function (event) {
      var err = event && event.error;
      var stack = err && typeof err === 'object' && 'stack' in err ? String(err.stack || '') : '';
      var message = (event && event.message) || (err && err.message) || '';
      var filename = (event && event.filename) || '';
      if (isExtensionError(filename, message, stack)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true
  );

  window.addEventListener(
    'unhandledrejection',
    function (event) {
      var reason = event && event.reason;
      var message = '';
      var stack = '';
      if (reason && typeof reason === 'object') {
        if (typeof reason.message === 'string') message = reason.message;
        if (typeof reason.stack === 'string') stack = reason.stack;
      } else if (typeof reason === 'string') {
        message = reason;
      }
      if (isExtensionError('', message, stack)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true
  );
})();
