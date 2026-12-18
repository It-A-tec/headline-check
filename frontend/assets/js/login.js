// Log in / create account.
(function () {
  'use strict';

  var form = document.getElementById('auth-form');
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  var title = document.getElementById('auth-title');
  var lead = document.getElementById('auth-lead');
  var submit = document.getElementById('auth-submit');
  var password = document.getElementById('password');
  var help = document.getElementById('password-help');
  var errorBox = document.getElementById('auth-error');
  var mode = 'login';

  var COPY = {
    login: { title: 'Log in', lead: 'Pick up where you left off and see your past checks.', submit: 'Log in', help: '', autocomplete: 'current-password' },
    register: { title: 'Create your account', lead: 'Free. Your checks are saved to a history page only you can see.', submit: 'Create account', help: 'At least 8 characters.', autocomplete: 'new-password' }
  };

  function nextUrl() {
    var next = new URLSearchParams(window.location.search).get('next');
    // Only ever go to a page on this site.
    return next && /^\/(?!\/)[A-Za-z0-9\/_\-]*$/.test(next) ? next : '/';
  }

  function setMode(m, focus) {
    mode = m;
    tabs.forEach(function (t) {
      var on = t.getAttribute('data-mode') === m;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
    });
    var c = COPY[m];
    title.textContent = c.title;
    lead.textContent = c.lead;
    submit.querySelector('span').textContent = c.submit;
    help.textContent = c.help;
    help.hidden = !c.help;
    password.setAttribute('autocomplete', c.autocomplete);
    errorBox.hidden = true;
    if (focus) document.getElementById('email').focus();
  }

  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { setMode(t.getAttribute('data-mode'), false); });
    t.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      var n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      n.focus(); n.click();
    });
  });

  if (new URLSearchParams(window.location.search).get('mode') === 'register') setMode('register', false);
  else setMode('login', false);

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    errorBox.hidden = true;
    var email = document.getElementById('email').value.trim();
    var pw = password.value;
    if (!email) { fail('Enter your email address.'); return; }
    if (mode === 'register' && pw.length < 8) { fail('Password must be at least 8 characters.'); return; }
    if (!pw) { fail('Enter your password.'); return; }

    submit.disabled = true;
    var label = submit.querySelector('span');
    var before = label.textContent;
    label.textContent = mode === 'register' ? 'Creating account\u2026' : 'Logging in\u2026';
    window.HC.api('POST', mode === 'register' ? '/api/auth/register' : '/api/auth/login', { email: email, password: pw }).then(function (res) {
      if (res.ok) { window.location.href = nextUrl(); return; }
      submit.disabled = false;
      label.textContent = before;
      fail(window.HC.message(res));
    });
  });

  var guestBtn = document.getElementById('guest-btn');
  guestBtn.addEventListener('click', function () {
    errorBox.hidden = true;
    guestBtn.disabled = true;
    var label = guestBtn.querySelector('span');
    label.textContent = 'Setting up\u2026';
    window.HC.api('POST', '/api/auth/guest').then(function (res) {
      if (res.ok) { window.location.href = nextUrl(); return; }
      guestBtn.disabled = false;
      label.textContent = 'Continue as guest';
      fail(window.HC.message(res));
    });
  });

  function fail(msg) {
    errorBox.textContent = msg;
    errorBox.hidden = false;
  }

  // Already signed in? Nothing to do here.
  window.HC.ready.then(function (user) { if (user) window.location.replace(nextUrl()); });
})();
