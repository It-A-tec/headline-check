// History page: list, delete one, clear all, load more.
(function () {
  'use strict';

  var PAGE = 20;
  var list = document.getElementById('history-list');
  var status = document.getElementById('history-status');
  var empty = document.getElementById('history-empty');
  var more = document.getElementById('history-more');
  var moreBtn = document.getElementById('more-btn');
  var clearBtn = document.getElementById('clear-btn');
  var count = document.getElementById('history-count');
  var errorBox = document.getElementById('history-error');
  var total = 0, loaded = 0;

  var TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';

  function when(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  function row(item) {
    var li = document.createElement('li');
    li.className = 'history-item';
    li.setAttribute('data-id', item.id);

    var badge = document.createElement('span');
    badge.className = 'badge';
    badge.setAttribute('data-verdict', item.verdict);
    badge.textContent = item.verdict === 'real' ? 'Real' : 'Fake';

    var body = document.createElement('div');
    body.className = 'history-body';
    var h = document.createElement('p');
    h.className = 'history-headline';
    h.textContent = item.headline; // text only, never HTML
    var t = document.createElement('p');
    t.className = 'history-time';
    t.textContent = when(item.created_at);
    body.appendChild(h); body.appendChild(t);

    var del = document.createElement('button');
    del.className = 'icon-btn';
    del.type = 'button';
    del.setAttribute('aria-label', 'Delete this check');
    del.innerHTML = TRASH;
    del.addEventListener('click', function () { removeOne(item.id, li, del); });

    li.appendChild(badge); li.appendChild(body); li.appendChild(del);
    return li;
  }

  function render() {
    count.textContent = total === 1 ? '1 check' : total + ' checks';
    status.hidden = true;
    empty.hidden = total !== 0;
    clearBtn.hidden = total === 0;
    list.hidden = total === 0;
    more.hidden = loaded >= total;
  }

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.hidden = false;
  }

  function load() {
    moreBtn.disabled = true;
    window.HC.api('GET', '/api/history?limit=' + PAGE + '&offset=' + loaded).then(function (res) {
      moreBtn.disabled = false;
      if (res.status === 401) { window.location.replace('/login?next=/history'); return; }
      if (!res.ok) { status.hidden = false; status.textContent = window.HC.message(res); return; }
      errorBox.hidden = true;
      total = res.data.total;
      res.data.items.forEach(function (item) { list.appendChild(row(item)); });
      loaded += res.data.items.length;
      render();
    });
  }

  function removeOne(id, li, btn) {
    btn.disabled = true;
    window.HC.api('DELETE', '/api/history/' + id).then(function (res) {
      if (res.ok || res.status === 404) {
        li.remove();
        total = Math.max(0, total - 1);
        loaded = Math.max(0, loaded - 1);
        render();
        if (loaded === 0 && total > 0) load();
      } else {
        btn.disabled = false;
        showError(window.HC.message(res));
      }
    });
  }

  clearBtn.addEventListener('click', function () {
    if (!window.confirm('Delete all ' + total + ' checks from your history? This cannot be undone.')) return;
    clearBtn.disabled = true;
    window.HC.api('DELETE', '/api/history').then(function (res) {
      clearBtn.disabled = false;
      if (!res.ok) { showError(window.HC.message(res)); return; }
      list.innerHTML = '';
      total = 0; loaded = 0;
      render();
    });
  });
  moreBtn.addEventListener('click', load);

  window.HC.ready.then(function (user) {
    if (!user) { window.location.replace('/login?next=/history'); return; }
    document.getElementById('guest-note').hidden = !/@guest\.invalid$/.test(user.email);
    load();
  });
})();
