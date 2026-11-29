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

  // 6. Enhance /projects cards with project logo/icon & live task stats
  var statsCache = null;
  var statsFetching = false;

  function fetchTaskStats(cb) {
    if (statsCache) return cb(statsCache);
    if (statsFetching) return;
    var token = localStorage.getItem('token');
    if (!token) return;
    statsFetching = true;
    fetch('/api/v1/tasks/all?per_page=200', {
      headers: { Authorization: 'Bearer ' + token }
    })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (tasks) {
        var map = {};
        (Array.isArray(tasks) ? tasks : []).forEach(function (t) {
          var pid = t.project_id;
          if (!map[pid]) map[pid] = { open: 0, done: 0 };
          if (t.done) map[pid].done++;
          else map[pid].open++;
        });
        statsCache = map;
        statsFetching = false;
        cb(map);
      })
      .catch(function () { statsFetching = false; });
  }

  function enhanceProjectCards() {
    if (location.pathname !== '/projects' && location.pathname !== '/') return;
    var cards = document.querySelectorAll('.projects a[href^="/projects/"], .project-card, a[href^="/projects/"].card, a[href^="/projects/"]');
    if (!cards || cards.length === 0) return;

    fetchTaskStats(function (map) {
      cards.forEach(function (card) {
        if (card.dataset.akEnhanced) return;
        var href = card.getAttribute('href') || '';
        var m = href.match(/\/projects\/(\d+)/);
        if (!m) return;
        var pid = m[1];
        var titleText = (card.textContent || '').trim().toLowerCase();
        var icon = '📁';
        var accent = '#1967d2';
        if (titleText.indexOf('akstudio') !== -1) { icon = '🎨'; accent = '#1967d2'; }
        else if (titleText.indexOf('tim it') !== -1) { icon = '💻'; accent = '#0f766e'; }
        else if (titleText.indexOf('inbox') !== -1) { icon = '📥'; accent = '#64748b'; }

        card.style.borderTop = '4px solid ' + accent;
        card.style.position = 'relative';

        var s = map[pid] || { open: 0, done: 0 };
        var badge = document.createElement('div');
        badge.style.cssText = 'position:absolute;top:14px;right:14px;display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;';
        badge.innerHTML =
          '<span style="font-size:18px;line-height:1;">' + icon + '</span>' +
          '<span style="background:#eff6ff;color:#1d4ed8;padding:2px 8px;border-radius:999px;">' + s.open + ' aktif</span>' +
          (s.done > 0 ? '<span style="background:#ecfdf5;color:#047857;padding:2px 8px;border-radius:999px;">' + s.done + ' selesai</span>' : '');
        card.appendChild(badge);
        card.dataset.akEnhanced = '1';
      });
    });
  }

  // 7. Run once on DOMContentLoaded
  document.addEventListener('DOMContentLoaded', function () {
    document.title = document.title;
    walkNode(document.body);
    replaceNavLogo();
    enhanceProjectCards();
    // Retry logo replacement a few times in case the app renders late
    var retries = 0;
    var interval = setInterval(function () {
      enhanceProjectCards();
      if (replaceNavLogo() || retries++ > 10) {
        clearInterval(interval);
        logoReplaced = true;
      }
    }, 400);
  });
})();
