(function () {
  'use strict';

  // 1. Unregister any stale service workers
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      regs.forEach(function (r) { r.unregister(); });
    });
  }

  var BRAND = 'AKKarya';
  var RE = /vikunja/i;

  // 2. Intercept document.title setter
  var titleDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
  if (titleDesc && titleDesc.set) {
    Object.defineProperty(document, 'title', {
      get: function () { return titleDesc.get.call(document); },
      set: function (v) {
        titleDesc.set.call(document, String(v).replace(RE, BRAND));
      },
      configurable: true
    });
  }

  // 3. Replace Vikunja llama SVG logo in top-left nav with AKKarya brand
  function replaceNavLogo() {
    // Target: <a class="logo" ...> or any anchor in header containing an SVG
    var selectors = [
      'nav a.logo',
      'header a.logo',
      '.logo a',
      'a.logo',
      'nav .navbar-brand',
      'header .navbar-brand',
      '.navbar a[href="/"]',
      'nav a[href="/"]'
    ];
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (el && el.querySelector('svg')) {
        el.innerHTML =
          '<img src="/logo-akkarya.png" alt="AKKarya" style="height:28px;width:auto;vertical-align:middle;">' +
          '<span style="font-weight:700;font-size:16px;color:#0f172a;margin-left:8px;vertical-align:middle;">' + BRAND + '</span>';
        return true;
      }
    }
    return false;
  }

  // 4. Walk text nodes and attributes to replace "vikunja" text
  function walkNode(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      if (RE.test(node.nodeValue)) {
        node.nodeValue = node.nodeValue.replace(RE, BRAND);
      }
    } else if (node.nodeType === 1 && node.tagName !== 'SCRIPT' && node.tagName !== 'STYLE') {
      var attrs = ['alt', 'title', 'placeholder', 'aria-label', 'content'];
      for (var a = 0; a < attrs.length; a++) {
        var val = node.getAttribute && node.getAttribute(attrs[a]);
        if (val && RE.test(val)) {
          node.setAttribute(attrs[a], val.replace(RE, BRAND));
        }
      }
      for (var c = node.firstChild; c; c = c.nextSibling) {
        walkNode(c);
      }
    }
  }

  // 5. MutationObserver to catch Vue/React-rendered content
  var logoReplaced = false;
  var observer = new MutationObserver(function (mutations) {
    if (!logoReplaced) {
      logoReplaced = replaceNavLogo();
    }
    for (var m = 0; m < mutations.length; m++) {
      var added = mutations[m].addedNodes;
      for (var n = 0; n < added.length; n++) {
        walkNode(added[n]);
      }
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true
  });

  // 6. Run once on DOMContentLoaded
  document.addEventListener('DOMContentLoaded', function () {
    document.title = document.title;
    walkNode(document.body);
    replaceNavLogo();
    // Retry logo replacement a few times in case the app renders late
    var retries = 0;
    var interval = setInterval(function () {
      if (replaceNavLogo() || retries++ > 10) {
        clearInterval(interval);
        logoReplaced = true;
      }
    }, 400);
  });
})();
