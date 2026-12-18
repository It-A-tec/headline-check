// Shared by every page: staggered reveal, year, and the signed-in state of the nav.
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* reveal */
  var targets = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
  targets.forEach(function (el) {
    var d = el.getAttribute('data-rd');
    if (d) el.style.setProperty('--rd', d + 'ms');
  });
  if (reduce || !('IntersectionObserver' in window)) {
    targets.forEach(function (el) { el.classList.add('in'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { threshold: 0.18, rootMargin: '0px 0px -8% 0px' });
    targets.forEach(function (el) { io.observe(el); });
  }

  /* year */
  document.querySelectorAll('[data-year]').forEach(function (el) { el.textContent = new Date().getFullYear(); });

  /* api helper */
  window.HC = window.HC || {};
  window.HC.api = function (method, path, body, timeoutMs) {
    var opts = { method: method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = null;
    if (ctrl) { opts.signal = ctrl.signal; timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 20000); }
    return fetch(path, opts).then(function (res) {
      if (res.status === 204) return { ok: true, status: 204, data: null };
      return res.json().catch(function () { return null; }).then(function (data) {
        return { ok: res.ok, status: res.status, data: data };
      });
    }).catch(function (err) {
      var slow = err && err.name === 'AbortError';
      return { ok: false, status: 0, data: { detail: slow ? 'This is taking too long. Please try again.' : 'Could not reach the server. Check your connection and try again.' } };
    }).then(function (result) {
      if (timer) clearTimeout(timer);
      return result;
    });
  };
  window.HC.message = function (res) {
    var d = res && res.data && res.data.detail;
    return typeof d === 'string' && d ? d : 'Something went wrong. Please try again.';
  };

  /* nav state: one request decides which buttons show */
  window.HC.user = null;
  window.HC.ready = window.HC.api('GET', '/api/auth/me').then(function (res) {
    window.HC.user = res.ok && res.data ? res.data.user : null;
    var signedIn = !!window.HC.user;
    document.querySelectorAll('[data-when="signed-in"]').forEach(function (el) { el.hidden = !signedIn; });
    document.querySelectorAll('[data-when="signed-out"]').forEach(function (el) { el.hidden = signedIn; });
    return window.HC.user;
  });

  document.querySelectorAll('[data-action="logout"]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      btn.disabled = true;
      window.HC.api('POST', '/api/auth/logout').then(function () { window.location.href = '/'; });
    });
  });
})();
