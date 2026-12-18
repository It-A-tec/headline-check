// Home page: the headline checker and the live model facts.
(function () {
  'use strict';

  var form = document.getElementById('check-form');
  var input = document.getElementById('headline');
  var button = document.getElementById('check-btn');
  var hint = document.getElementById('headline-hint');
  var errorBox = document.getElementById('check-error');
  var out = document.getElementById('verdict');
  var MAX = 300;

  var ICONS = {
    real: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    fake: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>'
  };

  function words(s) { return s.trim().split(/\s+/).filter(Boolean).length; }

  function updateHint() {
    var n = input.value.length;
    hint.textContent = n + ' / ' + MAX;
    hint.classList.toggle('is-over', n > MAX);
  }
  input.addEventListener('input', updateHint);
  input.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); form.requestSubmit(); }
  });
  updateHint();

  /* example headlines: fill the box and run the check in one click */
  Array.prototype.forEach.call(document.querySelectorAll('[data-example]'), function (chip) {
    chip.addEventListener('click', function () {
      if (button.disabled) return;
      input.value = chip.getAttribute('data-example');
      updateHint();
      form.requestSubmit();
    });
  });

  /* one-click guest account from the home page */
  var guest = document.getElementById('home-guest');
  if (guest) {
    guest.addEventListener('click', function () {
      guest.disabled = true;
      guest.textContent = 'Setting up\u2026';
      window.HC.api('POST', '/api/auth/guest').then(function (res) {
        if (res.ok) { window.location.reload(); return; }
        guest.disabled = false;
        guest.textContent = 'Continue as guest';
        showError(window.HC.message(res));
      });
    });
  }

  function showError(html) {
    errorBox.innerHTML = '';
    if (typeof html === 'string') errorBox.textContent = html;
    errorBox.hidden = false;
    out.hidden = true;
  }

  function renderVerdict(data) {
    var real = data.verdict === 'real';
    out.setAttribute('data-verdict', data.verdict);
    out.innerHTML = '';

    var icon = document.createElement('div');
    icon.className = 'verdict-icon';
    icon.innerHTML = ICONS[data.verdict];

    var text = document.createElement('div');
    text.className = 'verdict-text';
    var word = document.createElement('div');
    word.className = 'verdict-word';
    word.textContent = real ? 'Real' : 'Fake';
    var line = document.createElement('p');
    line.className = 'verdict-headline';
    line.textContent = '\u201C' + data.headline + '\u201D';
    text.appendChild(word);

    // How the answer was reached. A guess from writing style is labelled as a guess.
    var basis = data.basis === 'fact-check' || data.basis === 'web' || data.basis === 'writing' ? data.basis : 'writing';
    var chip = document.createElement('span');
    chip.className = 'verdict-chip is-' + basis;
    chip.textContent = { 'fact-check': 'Fact-checked', 'web': 'Checked on the web', 'writing': 'Based on writing style only' }[basis];
    text.appendChild(chip);
    text.appendChild(line);
    if (data.detail) {
      var why = document.createElement('p');
      why.className = 'verdict-basis';
      why.textContent = data.detail;
      if (data.source && /^https?:\/\//i.test(data.source.url)) {
        var link = document.createElement('a');
        link.href = data.source.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Read the source (' + data.source.name + ')';
        why.appendChild(document.createTextNode(' '));
        why.appendChild(link);
      }
      text.appendChild(why);
    }

    var save = document.createElement('p');
    save.className = 'verdict-save';
    if (data.saved) {
      save.appendChild(document.createTextNode('Saved to your '));
      var a = document.createElement('a'); a.href = '/history'; a.textContent = 'history';
      save.appendChild(a);
      save.appendChild(document.createTextNode('.'));
    } else {
      var l = document.createElement('a'); l.href = '/login'; l.textContent = 'Log in';
      save.appendChild(l);
      save.appendChild(document.createTextNode(' to keep a history of your checks.'));
    }
    text.appendChild(save);

    out.appendChild(icon);
    out.appendChild(text);
    out.hidden = false;
    out.classList.remove('pop');
    void out.offsetWidth; // restart the animation for back-to-back checks
    out.classList.add('pop');
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var value = input.value.replace(/\s+/g, ' ').trim();
    errorBox.hidden = true;

    if (words(value) < 3) { showError('Enter a full headline, at least 3 words.'); input.focus(); return; }
    if (value.length > MAX) { showError('Headlines can be at most ' + MAX + ' characters. Yours is ' + value.length + '.'); input.focus(); return; }

    button.disabled = true;
    button.querySelector('span').textContent = 'Checking\u2026';
    var slow = setTimeout(function () { button.querySelector('span').textContent = 'Checking sources\u2026'; }, 3500);
    window.HC.api('POST', '/api/check', { headline: value }, 75000).then(function (res) {
      clearTimeout(slow);
      button.disabled = false;
      button.querySelector('span').textContent = 'Check headline';
      if (res.ok && res.data && (res.data.verdict === 'fake' || res.data.verdict === 'real')) {
        renderVerdict(res.data);
      } else {
        showError(window.HC.message(res));
      }
    });
  });

  /* live facts about the model (numbers come from the last training run, never hardcoded) */
  window.HC.api('GET', '/api/model-info').then(function (res) {
    if (!res.ok || !res.data) return;
    var d = res.data;
    var set = function (id, text) { var el = document.getElementById(id); if (el) el.textContent = text; };
    set('stat-accuracy', Math.round(d.accuracy * 100) + '%');
    set('stat-total', d.headlines_total.toLocaleString('en-US'));
    set('stat-fake-recall', Math.round(d.fake_recall * 100) + '%');
    set('stat-real-recall', Math.round(d.real_recall * 100) + '%');
  });

  /* call to action follows sign-in state */
  window.HC.ready.then(function (user) {
    var cta = document.getElementById('cta-signed-in');
    var cta2 = document.getElementById('cta-signed-out');
    if (cta) cta.hidden = !user;
    if (cta2) cta2.hidden = !!user;
  });
})();
