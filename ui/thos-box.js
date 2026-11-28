(function () {
  var h = location.hostname;
  var lok = /^(\d{1,3}\.){3}\d{1,3}$|^localhost$|^[^.]+$|\.local$/.test(h);
  window.__thosS = lok ? location.protocol + '//' + h + ':8099' : location.protocol + '//' + h + '/stats';
})();

/* thos-addrfilter: auf Adressen-Seiten bei Collector-Abfragen automatisch address= anhaengen */
(function () {
  var EP = /(:8099|\/stats)\/(total|workers|shares|work|best|rejected|chart5|sps|rates|miners)\.json/;
  function addr() {
    var m = (location.hash || '').match(/\/app\/([^\/?#]+)/);
    try { return m ? decodeURIComponent(m[1]) : ''; } catch (e) { return ''; }
  }
  function fix(u) {
    try {
      var s = String(u);
      if (!EP.test(s) || /[?&]address=/.test(s)) return u;
      var a = addr();
      if (!a) return u;
      return s + (s.indexOf('?') < 0 ? '?' : '&') + 'address=' + encodeURIComponent(a);
    } catch (e) { return u; }
  }
  var f0 = window.fetch;
  if (f0) window.fetch = function (u, o) { return f0.call(this, typeof u === 'string' ? fix(u) : u, o); };
  var xo = window.XMLHttpRequest && XMLHttpRequest.prototype.open;
  if (xo) XMLHttpRequest.prototype.open = function (m, u) { arguments[1] = fix(u); return xo.apply(this, arguments); };
})();

(function () {
  var POLL_MS = 3000;
  var CHART_MS = 30000;
  window.__thosPoll = function (obs, url) {
    var O = obs.constructor;
    var ms = /\/chart/.test(String(url)) ? CHART_MS : POLL_MS;
    return new O(function (sub) {
      var alive = true, timer = null, inner = null, last = null, got = false;
      function tick() {
        if (!alive) return;
        inner = obs.subscribe({
          next: function (v) {
            var j = null;
            try { j = JSON.stringify(v); } catch (e) {}
            if (!got || j === null || j !== last) {
              got = true;
              last = j;
              sub.next(v);
            }
          },
          error: function (e) {
            if (!got) { sub.error(e); return; }
            timer = setTimeout(tick, ms);
          },
          complete: function () { timer = setTimeout(tick, ms); }
        });
      }
      tick();
      return function () {
        alive = false;
        clearTimeout(timer);
        if (inner) inner.unsubscribe();
      };
    });
  };
})();

(function () {
  'use strict';

  var FAKTOR = 0.66;
  (function () {
    function css(w) {
      return '[class*="xl:col-3"]{width:' + (w * FAKTOR) + '% !important}';
    }
    var st = document.createElement('style');
    st.id = 'thos-style';
    st.textContent = css(100) + '@media (min-width:992px){' + css(50) +
      '}@media (min-width:1200px){' + css(25) + '}';
    document.head.appendChild(st);
  })();
  var API = window.__thosS + '/total.json';
  var data = null, t0 = 0, shown = 0, missing = 0;
  var BOXES = [
    { id: 'work', title: 'Worker-Arbeit (gesamt)', icon: 'pi-bolt', after: 'best' },
    { id: 'acc', title: 'Akzeptierte Shares', icon: 'pi-check-circle', after: 'work' }
  ];
  var NF = { minimumFractionDigits: 5, maximumFractionDigits: 5 };

  function load() {
    fetch(API, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && !d.error) { data = d; t0 = performance.now(); }
      })
      .catch(function () {});
  }

  var MODUS = 'difficulty';
  var NF2 = { minimumFractionDigits: 3, maximumFractionDigits: 3 };
  var UNITS = [[1e18, 'E'], [1e15, 'P'], [1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k']];

  function fmt(x) {
    for (var i = 0; i < UNITS.length; i++) {
      if (x >= UNITS[i][0]) {
        return (x / UNITS[i][0]).toLocaleString('de-DE', NF2) + ' ' + UNITS[i][1];
      }
    }
    return x.toLocaleString('de-DE', NF2);
  }

  function workText() {
    if (!data) return '...';
    var sec = (performance.now() - t0) / 1000;
    var v;
    if (MODUS === 'hashes') {
      v = data.hashes + data.rate * sec;
    } else {
      v = data.difficulty + data.rate / 4294967296 * sec;
    }
    if (v < shown) v = shown;
    shown = v;
    if (MODUS === 'hashes') {
      return (v / 1e12).toLocaleString('de-DE', NF2) + ' TH';
    }
    return fmt(v);
  }

  function accText() {
    if (!data) return '...';
    window.__thosAccTotal = Math.round(data.accepted);
    return window.__thosAccTotal.toLocaleString('de-DE');
  }

  function sinceText() {
    if (!data || !data.since) return '';
    return 'Seit ' + new Date(data.since).toLocaleString('de-DE');
  }

  function findSource() {
    var all = document.querySelectorAll('span');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      var t = el.textContent;
      if (el.childElementCount === 0 && /^\s*network\s*difficulty\s*$/i.test(t)) {
        var col = el.closest('[class*="xl:col-3"]');
        if (!col) col = el.closest('[class*="col-"]');
        if (col) return col;
      }
    }
    return null;
  }

  function makeBox(src, b) {
    var c = src.cloneNode(true);
    c.setAttribute('data-thos-box', b.id);
    var titleEl = null;
    c.querySelectorAll('span').forEach(function (n) {
      if (titleEl || n.childElementCount !== 0) return;
      if (/network\s*difficulty/i.test(n.textContent)) titleEl = n;
    });
    if (!titleEl) return null;
    titleEl.textContent = b.title;
    var val = titleEl.nextElementSibling;
    if (!val) {
      val = document.createElement('div');
      titleEl.parentNode.appendChild(val);
    }
    val.innerHTML = '';
    val.setAttribute('data-thos-val', '1');
    c.querySelectorAll('*').forEach(function (n) {
      if (n === titleEl || n === val || val.contains(n)) return;
      if (n.contains(titleEl) || n.contains(val)) return;
      if (n.childElementCount === 0 && n.textContent.trim() !== '') {
        n.textContent = '';
      }
    });
    var ic = c.querySelector('i[class*="pi-"]');
    if (ic) {
      var keep = ic.className.split(/\s+/).filter(function (x) {
        return !/^pi-/.test(x);
      });
      ic.className = keep.join(' ') + ' ' + b.icon;
    }
    return c;
  }

  function findBest() {
    var all = document.querySelectorAll('span');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (/^\s*your\s+best\s+difficulty\s*$/i.test(el.textContent)) {
        var col = el.closest('[class*="xl:col-3"]');
        if (!col) col = el.closest('[class*="col-"]');
        if (col && !col.hasAttribute('data-thos-box')) return col;
      }
    }
    return null;
  }

  function ensure() {
    var src = findSource();
    if (!src) return false;
    var parent = src.parentElement;
    var best = findBest();
    var last = src;
    for (var s = src.nextElementSibling; s; s = s.nextElementSibling) {
      var own = s.hasAttribute('data-thos-box');
      if (!own && s.className === src.className) last = s;
    }
    BOXES.forEach(function (b) {
      if (parent.querySelector('[data-thos-box="' + b.id + '"]')) return;
      var ex = makeBox(src, b);
      if (!ex) return;
      var after = last;
      if (b.after === 'best' && best && best.parentNode === parent) after = best;
      if (b.after === 'work') {
        var wb = parent.querySelector('[data-thos-box="work"]');
        if (wb) after = wb;
      }
      after.parentNode.insertBefore(ex, after.nextSibling);
      if (after === last) last = ex;
    });
    return true;
  }

  function fallback(show) {
    var f = document.getElementById('thos-fallback');
    if (!show) { if (f) f.remove(); return; }
    if (f) return;
    f = document.createElement('div');
    f.id = 'thos-fallback';
    f.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:1000;' +
      'padding:12px 16px;border-radius:10px;font-size:14px;line-height:1.5;' +
      'background:var(--surface-card,#fff);color:var(--text-color,#222);' +
      'box-shadow:0 2px 12px rgba(0,0,0,.3)';
    f.innerHTML =
      '<div style="opacity:.7">Worker-Arbeit (gesamt)</div>' +
      '<div data-fb="work" style="font-size:20px;font-weight:600"></div>' +
      '<div style="opacity:.7;margin-top:6px">Akzeptierte Shares</div>' +
      '<div data-fb="acc" style="font-size:20px;font-weight:600"></div>';
    document.body.appendChild(f);
  }

  function render() {
    var w = workText(), a = accText(), s = sinceText();
    var texts = { work: w, acc: a };
    BOXES.forEach(function (b) {
      var box = document.querySelector('[data-thos-box="' + b.id + '"]');
      if (!box) return;
      var el = box.querySelector('[data-thos-val]');
      box.querySelectorAll('p-skeleton,.p-skeleton').forEach(function (n) { n.remove(); });
      if (el && el.textContent !== texts[b.id]) el.textContent = texts[b.id];
      if (b.id === 'work') workSub(box);
      if (b.id === 'acc') accSub(box);
      box.title = (b.id === 'acc' && rjdata && rjdata.since) ? 'Abgelehnte Shares gezählt seit ' + new Date(rjdata.since).toLocaleString('de-DE') : s;
    });
    var f = document.getElementById('thos-fallback');
    if (f) {
      f.querySelector('[data-fb="work"]').textContent = w;
      f.querySelector('[data-fb="acc"]').textContent = a;
      f.title = s;
    }
  }

  function hideDonate() {
    var hs = document.querySelectorAll('h3');
    for (var i = 0; i < hs.length; i++) {
      if (/^\s*donate\s*$/i.test(hs[i].textContent)) {
        var row = hs[i].closest('.grid');
        if (!row) row = hs[i].closest('[class*="col-"]');
        if (row && row.style.display !== 'none') row.style.display = 'none';
      }
    }
  }

  new MutationObserver(function () { hideDonate(); })
    .observe(document.body, { childList: true, subtree: true });
  hideDonate();

  var WDAYS = 3;
  var WURL = window.__thosS + '/workers.json?days=' + WDAYS;
  var wdata = null;

  function loadWorkers() {
    fetch(WURL.replace(/days=\d+/, 'days=' + (/\/app\//.test(location.hash) ? 3 : 7)), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.points) { wdata = d; drawWorkers(); }
      })
      .catch(function () {});
  }

  function ensureWorkerCard() {
    if (!thosOk()) return null;
    var ch = document.querySelector('p-chart');
    if (!ch) return null;
    var base = ch.closest('.card');
    if (!base) return null;
    var card = document.getElementById('thos-workers');
    if (card && card.isConnected) return card;
    card = document.createElement('div');
    card.className = 'card';
    card.id = 'thos-workers';
    var anc = document.getElementById('thos-sps') || document.getElementById('thos-accepted') || document.getElementById('thos-best') || document.getElementById('thos-shares') || base;
    anc.parentNode.insertBefore(card, anc.nextSibling);
    return card;
  }

  function fmtAx(ms, tick) {
    if (/\/app\//.test(location.hash)) return fmtT(ms, tick >= 6 * 3600000);
    var d = new Date(ms);
    var dt = d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit' });
    if (tick >= 86400000) return dt;
    if (tick >= 6 * 3600000) return (d.getHours() === 0 && d.getMinutes() === 0) ? dt : fmtT(ms, false);
    return fmtT(ms, false);
  }

  function fmtT(ms, long) {
    var o = { hour: '2-digit', minute: '2-digit' };
    if (long) { o.day = '2-digit'; o.month = '2-digit'; }
    return new Date(ms).toLocaleString('de-DE', o);
  }

  function drawWorkers() {
    if (!wdata) return;
    var card = ensureWorkerCard();
    if (!card) return;
    var pts = wdata.points, step = wdata.step || 600000;
    var home = !/\/app\//.test(location.hash);
    var ck = window.__thosKey ? window.__thosKey() : (home ? 'home' : 'o');
    var sd = window.__thosSd, sp = (home && sd && sd.k === 'home' && sd.points && sd.points.length) ? sd.points : null;
    var w5 = window.__thosW5 && window.__thosW5.k === ck && window.__thosW5.w && window.__thosW5.w.length ? window.__thosW5 : null;
    var cs = getComputedStyle(card);
    var W = Math.floor(card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    if (!(W > 200)) W = 600;
    var last = pts.length ? pts[pts.length - 1] : null;
    var slast = sp ? sp[sp.length - 1] : null;
    var key = ck + '|' + W + ':' + pts.length + ':' + (last ? last[0] + ',' + last[1] : '') + ':' + (sp ? sp.length + ',' + slast[0] + ',' + slast[1] : '-') + ':' + (w5 ? w5.w.length + ',' + w5.w[w5.w.length - 1][1] + ',' + (w5.s.length ? w5.s[w5.s.length - 1][1] : '') : '-');
    if (card.getAttribute('data-key') === key) return;
    card.setAttribute('data-key', key);
    var GC = '#4ade80', PC = '#a78bfa';
    var title = '<h5 style="margin:0">Worker Count History</h5>';
    if (!last) { card.innerHTML = title + '<div>Noch keine Daten.</div>'; return; }
    var H = 260, L = sp ? 38 : 8, R = 38, T = 10, B = 28, i, t, g = '';
    function scale(arr) {
      var sm = 0, k, mx = 0;
      arr.forEach(function (p) { sm += p[1]; });
      var c = Math.round(sm / arr.length);
      arr.forEach(function (p) { if (Math.abs(p[1] - c) > mx) mx = Math.abs(p[1] - c); });
      var st = Math.max(1, Math.ceil(Math.max(2, mx * 1.4) * 2 / 5));
      var lo = c - Math.ceil(st * 2.5);
      if (lo < 0) lo = 0;
      return { st: st, lo: lo, ym: lo + st * 5 };
    }
    var sw = scale(pts), ss = sp ? scale(sp) : null;
    var t0 = pts[0][0], t1 = last[0] + step;
    var pw = W - L - R, ph = H - T - B;
    function X(v) { return L + (v - t0) / (t1 - t0) * pw; }
    function Yw(n) { return T + (1 - (n - sw.lo) / (sw.ym - sw.lo)) * ph; }
    function Ys(n) { return T + (1 - (n - ss.lo) / (ss.ym - ss.lo)) * ph; }
    function dense(arr) {
      var o = [], h = step / 2;
      for (var k = 0; k < arr.length; k++) {
        o.push([arr[k][0] + h, arr[k][1]]);
        if (k + 1 < arr.length) o.push([arr[k][0] + step, (arr[k][1] + arr[k + 1][1]) / 2]);
      }
      return o;
    }
    function path(arr, Y) {
      var d = '';
      for (var k = 0; k < arr.length; k++) d += (k ? 'L' : 'M') + X(arr[k][0]).toFixed(1) + ' ' + Y(arr[k][1]).toFixed(1);
      return d;
    }
    for (var n = 0; n <= 5; n++) {
      var gy = (T + (1 - n / 5) * ph).toFixed(1);
      g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" style="stroke:var(--surface-border)"/>' +
        '<text x="' + (W - R + 6) + '" y="' + (+gy + 4) + '" text-anchor="start" style="fill:' + GC + ';font-size:11px">' + (sw.lo + n * sw.st) + '</text>';
      if (sp) g += '<text x="' + (L - 6) + '" y="' + (+gy + 4) + '" text-anchor="end" style="fill:' + PC + ';font-size:11px">' + (ss.lo + n * ss.st) + '</text>';
    }
    var HR = 3600000, cands = [HR, 2 * HR, 3 * HR, 6 * HR, 12 * HR, 24 * HR];
    var tick = cands[cands.length - 1], maxTicks = Math.max(3, Math.floor(pw / 90));
    for (i = 0; i < cands.length; i++) {
      if ((t1 - t0) / cands[i] <= maxTicks) { tick = cands[i]; break; }
    }
    var off = -new Date(t0).getTimezoneOffset() * 60000;
    for (t = Math.ceil((t0 + off) / tick) * tick - off; t <= t1; t += tick) {
      var gx = X(t).toFixed(1);
      g += '<line x1="' + gx + '" x2="' + gx + '" y1="' + T + '" y2="' + (T + ph) + '" style="stroke:var(--surface-border);stroke-opacity:.5"/>' +
        '<text x="' + gx + '" y="' + (H - 8) + '" text-anchor="middle" style="fill:var(--text-color-secondary);font-size:11px">' + fmtAx(t, tick) + '</text>';
    }
    var base = T + ph, s = '';
    function series(arr, Y, col, gid) {
      var d = path(arr, Y), la = arr[arr.length - 1], fa = arr[0];
      var ar = d + 'L' + X(la[0]).toFixed(1) + ' ' + base + 'L' + X(fa[0]).toFixed(1) + ' ' + base + 'Z';
      /* thos-wfill */ return '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + col + '" stop-opacity=".16"/><stop offset="1" stop-color="' + col + '" stop-opacity="0"/></linearGradient></defs>' +
        '<path d="' + ar + '" fill="url(#' + gid + ')" stroke="none"/>' +
        '<path d="' + d + '" style="fill:none;stroke:' + col + ';stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round"/>' +
        '<circle cx="' + X(la[0]).toFixed(1) + '" cy="' + Y(la[1]).toFixed(1) + '" r="3.5" fill="' + col + '"/>';
    }
    function merged(old, real) {
      var d = dense(old);
      if (real && real.length) {
        var f = real[0][0];
        d = d.filter(function (p) { return p[0] < f; }).concat(real);
      }
      return d;
    }
    var mw = merged(pts, w5 && w5.w), ms = sp ? merged(sp, w5 && w5.s && w5.s.length ? w5.s : null) : null;
    function smooth(a) { /* thos-wmed */
      var o = [], m = [], k, j, sm, lo, hi, w;
      for (k = 0; k < a.length; k++) {
        lo = Math.max(0, k - 15); hi = Math.min(a.length - 1, k + 15); w = [];
        for (j = lo; j <= hi; j++) w.push(a[j][1]);
        w.sort(function (x, y) { return x - y; });
        m.push(w[w.length >> 1]);
      }
      for (k = 0; k < a.length; k++) {
        lo = Math.max(0, k - 3); hi = Math.min(a.length - 1, k + 3); sm = 0;
        for (j = lo; j <= hi; j++) sm += m[j];
        o.push([a[k][0], sm / (hi - lo + 1), a[k][1]]);
      }
      return o;
    }
    mw = smooth(mw); if (ms) ms = smooth(ms);
    if (ms) s += series(ms, Ys, PC, 'thosgs');
    s += series(mw, Yw, GC, 'thosgw');
    var rc = '<line id="thos-hl" x1="0" x2="0" y1="' + T + '" y2="' + (T + ph) + '" style="stroke:var(--text-color-secondary);stroke-dasharray:3 3;visibility:hidden"/>' +
      '<circle id="thos-hw" r="4.5" fill="' + GC + '" stroke="#000" stroke-opacity=".35" style="visibility:hidden"/>' +
      '<circle id="thos-hs" r="4.5" fill="' + PC + '" stroke="#000" stroke-opacity=".35" style="visibility:hidden"/>' +
      '<rect id="thos-hv" x="' + L + '" y="' + T + '" width="' + pw + '" height="' + ph + '" style="fill:#000;fill-opacity:0"/>';
    var svg = '<svg width="' + W + '" height="' + H + '" style="display:block;max-width:100%">' + g + s + rc + '</svg>';
    var now = (sp ? '<span style="color:' + PC + '">● ' + (w5 && w5.s.length ? w5.s[w5.s.length - 1][1] : slast[1]) + ' Sessions</span> <span style="color:var(--text-color-secondary)">|</span> ' : '') + '<span style="color:' + GC + '">● ' + (w5 ? w5.w[w5.w.length - 1][1] : last[1]) + ' Worker</span>';
    card.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:.75rem;flex-wrap:wrap;gap:.25rem">' + title +
      '<span style="font-size:13px;font-weight:600">Jetzt: ' + now + '</span></div>' + svg +
      '<div style="margin-top:.5rem;font-size:12px;color:var(--text-color-secondary)">' + (sp ? 'Links (lila): Sessions · Rechts (grün): Worker · ' : '') + (home ? '' : 'nur Miner dieser Adresse · ') + 'jede Minute ein neuer Punkt, letzte ' + (home ? 7 : 3) + ' Tage</div>';
    card.style.position = 'relative';
    var sv = card.querySelector('svg'), tip = document.createElement('div');
    tip.style.cssText = 'position:absolute;pointer-events:none;display:none;z-index:5;padding:6px 9px;border-radius:6px;font-size:12px;line-height:1.5;white-space:nowrap;background:var(--surface-card,#222);border:1px solid var(--surface-border);box-shadow:0 2px 8px rgba(0,0,0,.35);color:var(--text-color)';
    card.appendChild(tip);
    function near(arr, tt) {
      var lo = 0, hi = arr.length - 1;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (arr[mid][0] < tt) lo = mid; else hi = mid; }
      return Math.abs(arr[lo][0] - tt) <= Math.abs(arr[hi][0] - tt) ? arr[lo] : arr[hi];
    }
    function hide() {
      tip.style.display = 'none';
      ['thos-hl', 'thos-hw', 'thos-hs'].forEach(function (id) { var e = sv.querySelector('#' + id); if (e) e.style.visibility = 'hidden'; });
    }
    sv.addEventListener('mouseleave', hide);
    sv.addEventListener('mousemove', function (ev) {
      var r = sv.getBoundingClientRect(), cr = card.getBoundingClientRect();
      var x = (ev.clientX - r.left) * W / r.width;
      if (x < L || x > W - R) { hide(); return; }
      var tt = t0 + (x - L) / pw * (t1 - t0);
      var a = near(mw, tt), b = ms ? near(ms, tt) : null;
      var hl = sv.querySelector('#thos-hl'), hw = sv.querySelector('#thos-hw'), hs = sv.querySelector('#thos-hs');
      var px = X(a[0]).toFixed(1);
      hl.setAttribute('x1', px); hl.setAttribute('x2', px); hl.style.visibility = 'visible';
      hw.setAttribute('cx', px); hw.setAttribute('cy', Yw(a[1]).toFixed(1)); hw.style.visibility = 'visible';
      if (b) { hs.setAttribute('cx', X(b[0]).toFixed(1)); hs.setAttribute('cy', Ys(b[1]).toFixed(1)); hs.style.visibility = 'visible'; }
      tip.innerHTML = '<div style="color:var(--text-color-secondary)">' + fmtT(a[0], true) + '</div>' +
        (b ? '<div style="color:' + PC + '">● Sessions: <b>' + Math.round(b[2]) + '</b></div>' : '') +
        '<div style="color:' + GC + '">● Worker: <b>' + Math.round(a[2]) + '</b></div>';
      tip.style.display = 'block';
      var tx = ev.clientX - cr.left + 14;
      if (tx + tip.offsetWidth > cr.width - 4) tx = ev.clientX - cr.left - tip.offsetWidth - 14;
      tip.style.left = Math.max(4, tx) + 'px';
      tip.style.top = Math.max(4, ev.clientY - cr.top - tip.offsetHeight - 10) + 'px';
    });
  }
  window.__thosDW = drawWorkers;

  loadWorkers();
  setInterval(loadWorkers, 30000);
  setInterval(drawWorkers, 1000);

  var rafPending = false;
  new MutationObserver(function () {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(function () {
      rafPending = false;
      ensure();
      drawWorkers();
    });
  }).observe(document.body, { childList: true, subtree: true });

  function hideLogo() {
    var imgs = document.querySelectorAll('img[src*="logo"]');
    for (var i = 0; i < imgs.length; i++) {
      var im = imgs[i];
      if (im.closest('a')) continue;
      var el = im;
      var p = im.parentElement;
      if (p && p.children.length === 1 && !p.textContent.trim()) el = p;
      if (el.style.display !== 'none') el.style.display = 'none';
    }
  }

  new MutationObserver(function () { hideLogo(); })
    .observe(document.body, { childList: true, subtree: true });
  hideLogo();

  var SDAYS = 3;
  var SURL = window.__thosS + '/work.json?days=' + SDAYS;
  var sdata = null;

  function loadShares() {
    fetch(SURL.replace(/days=\d+/, 'days=' + (/\/app\//.test(location.hash) ? 3 : 7)), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.points) { sdata = d; drawShares(); }
      })
      .catch(function () {});
  }

  function ensureSharesCard() {
    if (!thosOk()) return null;
    var ch = document.querySelector('p-chart');
    if (!ch) return null;
    var base = ch.closest('.card');
    if (!base) return null;
    var card = document.getElementById('thos-shares');
    if (card && card.isConnected) return card;
    card = document.createElement('div');
    card.className = 'card';
    card.id = 'thos-shares';
    base.parentNode.insertBefore(card, base.nextSibling);
    return card;
  }

  function niceStep(raw) {
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var f = raw / mag;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
  }

  var rwpts = null;
  function drawShares() {
    if (!sdata) return;
    var card = ensureSharesCard();
    if (!card) return;
    var pts = sdata.points, step = sdata.step || 600000;
    var showRej = !/\/app\//.test(location.hash) && rwpts;
    var cs = getComputedStyle(card);
    var W = Math.floor(card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    if (!(W > 200)) W = 600;
    var last = pts.length ? pts[pts.length - 1] : null;
    var key = W + ':' + pts.length + ':' + (last ? last[0] + ',' + last[1] : '') + '|' + (showRej ? rwpts.length + ',' + (rwpts.length ? rwpts[rwpts.length - 1][0] + ',' + rwpts[rwpts.length - 1][1] : '') : '-');
    if (card.getAttribute('data-key') === key) return;
    card.setAttribute('data-key', key);
    var title = '<h5 style="margin:0">Worker-Arbeit pro 10 Minuten</h5>';
    if (!last) { card.innerHTML = title + '<div>Noch keine Daten.</div>'; return; }
    var H = 260, L = 64, R = showRej ? 64 : 12, T = 10, B = 28, i, t, g = '', sum = 0, max = 1;
    pts.forEach(function (p) { sum += p[1]; if (p[1] > max) max = p[1]; });
    var yst = niceStep(max / 5);
    var ymax = Math.ceil(max / yst) * yst;
    if (ymax <= max) ymax += yst;
    var un = { d: 1, s: '' };
    for (i = 0; i < UNITS.length; i++) {
      if (ymax >= UNITS[i][0]) { un = { d: UNITS[i][0], s: UNITS[i][1] }; break; }
    }
    var AXN = { minimumFractionDigits: 0, maximumFractionDigits: 3 };
    function AX(v) { return (v / un.d).toLocaleString('de-DE', AXN) + (un.s ? ' ' + un.s : ''); }
    var t0 = pts[0][0], t1 = last[0] + step;
    var pw = W - L - R, ph = H - T - B;
    function X(v) { return L + (v - t0) / (t1 - t0) * pw; }
    function Y(n) { return T + (1 - n / ymax) * ph; }
    var nst = Math.max(1, Math.round(ymax / yst)), kk = 0, rmx = 1, unr = { d: 1, s: '' }, yrmax = 1;
    if (showRej) {
      rwpts.forEach(function (p) { if (p[1] > rmx) rmx = p[1]; });
      yrmax = Math.max(niceStep(rmx / nst) * nst, rmx);
      for (i = 0; i < UNITS.length; i++) { if (yrmax >= UNITS[i][0]) { unr = { d: UNITS[i][0], s: UNITS[i][1] }; break; } }
    }
    function AXR(v) { return (v / unr.d).toLocaleString('de-DE', AXN) + (unr.s ? ' ' + unr.s : ''); }
    function Yr(n) { return T + (1 - Math.min(n, yrmax) / yrmax) * ph; }
    for (var v = 0; v <= ymax + yst * 0.001; v += yst) {
      var gy = Y(v).toFixed(1);
      g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" style="stroke:var(--surface-border)"/>' +
        (showRej
          ? '<text x="' + (W - R + 8) + '" y="' + (+gy + 4) + '" text-anchor="start" style="fill:var(--green-500,#22c55e);font-size:11px">' + AX(v) + '</text>' +
            '<text x="' + (L - 6) + '" y="' + (+gy + 4) + '" text-anchor="end" style="fill:#facc15;font-size:11px">' + AXR(kk++ * yrmax / nst) + '</text>'
          : '<text x="' + (L - 6) + '" y="' + (+gy + 4) + '" text-anchor="end" style="fill:var(--text-color-secondary);font-size:11px">' + AX(v) + '</text>');
    }
    var HR = 3600000, cands = [HR, 2 * HR, 3 * HR, 6 * HR, 12 * HR, 24 * HR];
    var tick = cands[cands.length - 1], maxTicks = Math.max(3, Math.floor(pw / 90));
    for (i = 0; i < cands.length; i++) {
      if ((t1 - t0) / cands[i] <= maxTicks) { tick = cands[i]; break; }
    }
    var off = -new Date(t0).getTimezoneOffset() * 60000;
    for (t = Math.ceil((t0 + off) / tick) * tick - off; t <= t1; t += tick) {
      var gx = X(t).toFixed(1);
      g += '<line x1="' + gx + '" x2="' + gx + '" y1="' + T + '" y2="' + (T + ph) + '" style="stroke:var(--surface-border);stroke-opacity:.5"/>' +
        '<text x="' + gx + '" y="' + (H - 8) + '" text-anchor="middle" style="fill:var(--text-color-secondary);font-size:11px">' + fmtAx(t, tick) + '</text>';
    }
    var rw = Math.max(1, pw * step / (t1 - t0));
    var bw = Math.max(0.8, rw - 0.6).toFixed(2), wbars = '';
    pts.forEach(function (p) {
      var x = X(p[0]).toFixed(1), y = Y(p[1]);
      wbars += '<g><title>' + fmtT(p[0], true) + ' - ' + fmt(p[1]) + '</title>' +
        '<rect x="' + x + '" y="' + T + '" width="' + rw.toFixed(2) + '" height="' + ph + '" style="fill:#000;fill-opacity:0"/>' +
        '<rect x="' + x + '" y="' + y.toFixed(1) + '" width="' + bw + '" height="' + (T + ph - y).toFixed(1) + '" style="fill:var(--green-500,#22c55e);fill-opacity:0.6"/></g>';
    });
    var rbars = '', lr = 0;
    if (showRej) {
      rwpts.forEach(function (p) {
        if (p[0] === last[0]) lr = p[1];
        if (!(p[1] > 0) || p[0] < t0 || p[0] >= t1) return;
        var rx = (X(p[0]) + rw / 2 - 1).toFixed(1), ry = Yr(p[1]);
        rbars += '<g><title>' + fmtT(p[0], true) + ' - abgelehnt: ' + fmt(p[1]) + '</title><rect x="' + rx + '" y="' + ry.toFixed(1) + '" width="2" height="' + (T + ph - ry).toFixed(1) + '" rx="1" style="fill:#facc15;fill-opacity:.4"/></g>';
      });
    }
    var svg = '<svg width="' + W + '" height="' + H + '" style="display:block;max-width:100%">' + g + wbars + rbars + (showRej ? '<text x="' + (L - 6) + '" y="' + (H - 8) + '" text-anchor="end" style="fill:#facc15;font-size:11px">abgelehnt</text>' + '<text x="' + (W - R + 8) + '" y="' + (H - 8) + '" text-anchor="start" style="fill:var(--green-500,#22c55e);font-size:11px">akzeptiert</text>' : '') + '</svg>';
    card.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:.75rem">' + title +
      '<span style="color:var(--text-color-secondary)">' + 'Letzter Slot: ' + fmt(last[1]) + ' - Schnitt: ' + fmt(sum / pts.length) + '</span></div>' + svg +
      '<div style="margin-top:.5rem;font-size:12px;color:var(--text-color-secondary)">Difficulty-Summe pro 10-Minuten-Slot, letzte ' + (/\/app\//.test(location.hash) ? 3 : 7) + ' Tage'  + '</div>';
  }

  loadShares();
  setInterval(loadShares, 30000);
  function loadRwp() {
    fetch(window.__thosS + '/rejected.json?days=7', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && Array.isArray(d.work_points)) { rwpts = d.work_points; drawShares(); } })
      .catch(function () {});
  }
  loadRwp();
  setInterval(loadRwp, 30000);
  setInterval(drawShares, 1000);

  var AURL = window.__thosS + '/shares.json?days=' + SDAYS;
  var adata = null;

  function loadAccepted() {
    fetch(AURL.replace(/days=\d+/, 'days=' + (/\/app\//.test(location.hash) ? 3 : 7)), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.points) { adata = d; drawAccepted(); }
      })
      .catch(function () {});
  }

  function ensureAcceptedCard() {
    if (!thosOk()) return null;
    var ch = document.querySelector('p-chart');
    if (!ch) return null;
    var base = ch.closest('.card');
    if (!base) return null;
    var card = document.getElementById('thos-accepted');
    if (card && card.isConnected) return card;
    card = document.createElement('div');
    card.className = 'card';
    card.id = 'thos-accepted';
    var anc = document.getElementById('thos-best') || document.getElementById('thos-shares') || base;
    anc.parentNode.insertBefore(card, anc.nextSibling);
    return card;
  }

  function drawAccepted() {
    if (!adata) return;
    var card = ensureAcceptedCard();
    if (!card) return;
    var pts = adata.points, step = adata.step || 600000;
    var cs = getComputedStyle(card);
    var W = Math.floor(card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    if (!(W > 200)) W = 600;
    var last = pts.length ? pts[pts.length - 1] : null;
    var key = W + ':' + pts.length + ':' + (last ? last[0] + ',' + last[1] : '') + ':' + rjKey();
    if (card.getAttribute('data-key') === key) return;
    card.setAttribute('data-key', key);
    var title = '<h5 style="margin:0">Accepted Shares</h5>';
    if (!last) { card.innerHTML = title + '<div>Noch keine Daten.</div>'; return; }
    var H = 260, L = 52, R = 8, T = 10, B = 28, i, t, g = '', total = 0, max = 1;
    pts.forEach(function (p) { total += p[1]; if (p[1] > max) max = p[1]; });
    var yst = niceStep(Math.max(1, max / 5));
    var ymax = Math.ceil(max / yst) * yst;
    if (ymax === max) ymax += yst;
    var t0 = pts[0][0], t1 = last[0] + step;
    var pw = W - L - R, ph = H - T - B;
    function X(v) { return L + (v - t0) / (t1 - t0) * pw; }
    function Y(n) { return T + (1 - n / ymax) * ph; }
    for (var v = 0; v <= ymax + 0.0001; v += yst) {
      var gy = Y(v).toFixed(1);
      g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" style="stroke:var(--surface-border)"/>' +
        '<text x="' + (L - 6) + '" y="' + (+gy + 4) + '" text-anchor="end" style="fill:var(--text-color-secondary);font-size:11px">' + v.toLocaleString('de-DE') + '</text>';
    }
    var HR = 3600000, cands = [HR, 2 * HR, 3 * HR, 6 * HR, 12 * HR, 24 * HR];
    var tick = cands[cands.length - 1], maxTicks = Math.max(3, Math.floor(pw / 90));
    for (i = 0; i < cands.length; i++) {
      if ((t1 - t0) / cands[i] <= maxTicks) { tick = cands[i]; break; }
    }
    var off = -new Date(t0).getTimezoneOffset() * 60000;
    for (t = Math.ceil((t0 + off) / tick) * tick - off; t <= t1; t += tick) {
      var gx = X(t).toFixed(1);
      g += '<line x1="' + gx + '" x2="' + gx + '" y1="' + T + '" y2="' + (T + ph) + '" style="stroke:var(--surface-border);stroke-opacity:.5"/>' +
        '<text x="' + gx + '" y="' + (H - 8) + '" text-anchor="middle" style="fill:var(--text-color-secondary);font-size:11px">' + fmtAx(t, tick) + '</text>';
    }
    var rw = Math.max(1, pw * step / (t1 - t0));
    var bw = Math.max(0.8, rw - 0.6).toFixed(2), bars = '';
    pts.forEach(function (p) {
      var x = X(p[0]).toFixed(1), y = Y(p[1]);
      bars += '<g><title>' + fmtT(p[0], true) + ' - ' + p[1] + ' Shares</title>' +
        '<rect x="' + x + '" y="' + T + '" width="' + rw.toFixed(2) + '" height="' + ph + '" style="fill:#000;fill-opacity:0"/>' +
        '<rect x="' + x + '" y="' + y.toFixed(1) + '" width="' + bw + '" height="' + (T + ph - y).toFixed(1) + '" style="fill:var(--green-500,#22c55e);fill-opacity:0.6"/></g>';
    });
    var rmap = {}, rbars = '';
    if (rjdata) rjdata.points.forEach(function (q) { rmap[q[0]] = q[1]; });
    pts.forEach(function (p) {
      var n = rmap[p[0]] || 0;
      if (n > 0) {
        var ry = Y(Math.min(n, ymax));
        rbars += '<rect x="' + X(p[0]).toFixed(1) + '" y="' + Math.min(ry, T + ph - 2).toFixed(1) + '" width="' + bw + '" height="' + Math.max(2, T + ph - ry).toFixed(1) + '" style="fill:var(--red-500,#ef4444)"><title>' + fmtT(p[0], true) + ' - ' + n + ' abgelehnt</title></rect>';
      }
    });
    var rsv = '';
    /* thos-ratio */ /* thos-ratio5 */
    if (rjdata) {
      var sbA = (typeof window.__thosAccTotal === 'number' ? window.__thosAccTotal : (rjdata.acc_since > 0 ? rjdata.acc_since : total)), sbS = (rjdata.stale_all !== undefined ? rjdata.stale_all : rjdata.stale_n), sbL = (rjdata.low_all !== undefined ? rjdata.low_all : rjdata.low_n), sbT = 0, sbK;
      if (sbS === undefined || sbL === undefined) {
        sbS = 0; sbL = 0; rjdata.points.forEach(function (q) { sbL += q[1]; });
        sbK = [['Accepted', sbA, 'var(--green-500,#22c55e)'], ['Rejected', sbL, '#ef4444']];
      } else {
        sbK = [['Accepted', sbA, 'var(--green-500,#22c55e)'], ['Stale', sbS, '#F7931A'], ['Low Difficulty', sbL, '#ef4444']];
      }
      sbK.forEach(function (k) { sbT += k[1]; });
      if (sbT > 0) {
        var sbP = function (n) { return (n / sbT * 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' %'; };
        var sbRows = '';
        sbK.forEach(function (k) {
          var sbTxt = k[0] + ' \u00b7 ' + sbP(k[1]) + ' (' + k[1].toLocaleString('de-DE') + ')';
          sbRows += '<div title="' + sbTxt + '" style="position:relative;height:22px;margin:8px 8px 0 52px;border:1px solid var(--surface-border);border-radius:5px;overflow:hidden">' +
            '<div style="height:100%;width:' + (k[1] / sbT * 100) + '%;min-width:' + (k[1] > 0 ? 3 : 0) + 'px;background:' + k[2] + (k[0] === 'Accepted' ? ';opacity:.6' : '') + '"></div>' +
            '<span style="position:absolute;left:8px;top:0;line-height:20px;font-size:12px;color:#fff;text-shadow:0 0 3px #000,0 0 3px #000;white-space:nowrap">' + sbTxt + '</span></div>';
        });
        rsv = '<div style="margin-top:1rem"><span style="font-size:13px;font-weight:600">Share Quality</span></div>' + sbRows;
      }
    }
    var svg = '<svg width="' + W + '" height="' + H + '" style="display:block;max-width:100%">' + g + bars + '</svg>';
    card.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:.75rem">' + title +
      '<span style="color:var(--text-color-secondary)">' + rjText(total) + '</span></div>' + svg + rsv +
      '<div style="margin-top:.5rem;font-size:12px;color:var(--text-color-secondary)">Akzeptierte Shares pro 10-Minuten-Slot, letzte ' + (/\/app\//.test(location.hash) ? 3 : 7) + ' Tage</div>';
  }

  loadAccepted();
  setInterval(loadAccepted, 30000);
  setInterval(drawAccepted, 1000);

  var SPSURL = window.__thosS + '/sps.json';
  var spdata = null;
  var SPSC = [['m5', '5 Minute', '#90ee90'], ['m15', '15 Minute', '#ffd633'], ['h1', '1 Hour', '#ff6b1a']];

  function loadSps() {
    var h0 = location.hash;
    fetch(SPSURL, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.m1 && location.hash === h0) { spdata = d; drawSps(); }
      })
      .catch(function () {});
  }

  function ensureSpsCard() {
    if (!thosOk()) return null;
    var ch = document.querySelector('p-chart');
    if (!ch) return null;
    var base = ch.closest('.card');
    if (!base) return null;
    var card = document.getElementById('thos-sps');
    if (card && card.isConnected) return card;
    card = document.createElement('div');
    card.className = 'card';
    card.id = 'thos-sps';
    var anc = document.getElementById('thos-accepted') || document.getElementById('thos-best') || document.getElementById('thos-shares') || base;
    anc.parentNode.insertBefore(card, anc.nextSibling);
    return card;
  }

  function spFmt(v) {
    return v === null ? "-" : v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  }

  function drawSps() {
    if (!spdata) return;
    var card = ensureSpsCard();
    if (!card) return;
    var n = spdata.m1.length, step = spdata.step || 60000, t0 = spdata.t0, t1 = t0 + (n - 1) * step;
    var cs = getComputedStyle(card);
    var W = Math.floor(card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    if (!(W > 200)) W = 600;
    var lastv = {}, key = W + ':' + n, i, t, max = 0;
    SPSC.forEach(function (s) {
      var a = spdata[s[0]], v = null, j;
      for (j = a.length - 1; j >= 0; j--) { if (a[j] !== null) { v = a[j]; break; } }
      lastv[s[0]] = v;
      key += ':' + v;
      for (j = 0; j < a.length; j++) { if (a[j] !== null && a[j] > max) max = a[j]; }
    });
    if (card.getAttribute('data-key') === key) return;
    card.setAttribute('data-key', key);
    var title = '<h5 style="margin:0">Shares pro Sekunde</h5>';
    if (!(max > 0)) { card.innerHTML = title + '<div>Noch keine Daten.</div>'; return; }
    var H = 260, L = 52, R = 8, T = 10, B = 28, g = "";
    var ee = Math.pow(10, Math.floor(Math.log10(max / 5))), ff = (max / 5) / ee;
    var yst = (ff <= 1 ? 1 : ff <= 2 ? 2 : ff <= 5 ? 5 : 10) * ee;
    var ymax = Math.ceil(max * 1.05 / yst) * yst;
    var pw = W - L - R, ph = H - T - B;
    function X(v) { return L + (v - t0) / (t1 - t0) * pw; }
    function Y(q) { return T + (1 - q / ymax) * ph; }
    for (i = 0; i * yst <= ymax + yst / 1000; i++) {
      var yv = i * yst, gy = Y(yv).toFixed(1);
      g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" style="stroke:var(--surface-border)"/>' +
        '<text x="' + (L - 6) + '" y="' + (+gy + 4) + '" text-anchor="end" style="fill:var(--text-color-secondary);font-size:11px">' + yv.toLocaleString('de-DE', { maximumFractionDigits: 2 }) + '</text>';
    }
    var HR = 3600000, cands = [HR, 2 * HR, 3 * HR, 6 * HR, 12 * HR, 24 * HR];
    var tick = cands[cands.length - 1], maxTicks = Math.max(3, Math.floor(pw / 90));
    for (i = 0; i < cands.length; i++) {
      if ((t1 - t0) / cands[i] <= maxTicks) { tick = cands[i]; break; }
    }
    var off = -new Date(t0).getTimezoneOffset() * 60000;
    for (t = Math.ceil((t0 + off) / tick) * tick - off; t <= t1; t += tick) {
      var gx = X(t).toFixed(1);
      g += '<line x1="' + gx + '" x2="' + gx + '" y1="' + T + '" y2="' + (T + ph) + '" style="stroke:var(--surface-border);stroke-opacity:.5"/>' +
        '<text x="' + gx + '" y="' + (H - 8) + '" text-anchor="middle" style="fill:var(--text-color-secondary);font-size:11px">' + fmtAx(t, tick) + '</text>';
    }
    var paths = "";
    SPSC.forEach(function (s) {
      var a = spdata[s[0]], d = "", pen = false, k;
      for (k = 0; k < n; k++) {
        if (a[k] === null) { pen = false; continue; }
        d += (pen ? 'L' : 'M') + X(t0 + k * step).toFixed(1) + ',' + Y(a[k]).toFixed(1);
        pen = true;
      }
      if (d) paths += '<path d="' + d + '" style="fill:none;stroke:' + s[2] + ';stroke-width:1.5;stroke-linejoin:round"/>';
    });
    var hov = "", hs = 10, hw = Math.max(1, pw * hs * step / (t1 - t0)).toFixed(2);
    for (i = 0; i < n; i += hs) {
      var tx = t0 + i * step, tip = fmtT(tx, true);
      SPSC.forEach(function (s) { tip += ' | ' + s[1] + ': ' + spFmt(spdata[s[0]][i]); });
      hov += '<g><title>' + tip + '</title><rect x="' + X(tx).toFixed(1) + '" y="' + T + '" width="' + hw + '" height="' + ph + '" style="fill:#000;fill-opacity:0"/></g>';
    }
    var svg = '<svg width="' + W + '" height="' + H + '" style="display:block;max-width:100%">' + g + paths + hov + '</svg>';
    var leg = SPSC.map(function (s) {
      return '<span style="color:' + s[2] + ';font-weight:600">' + s[1] + ': ' + spFmt(lastv[s[0]]) + '</span>';
    }).join(' &nbsp; ');
    card.innerHTML = '<div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:baseline;gap:8px;margin-bottom:.75rem">' + title +
      '<span style="font-size:14px;text-align:center">' + leg + '</span><span></span></div>' + svg +
      '<div style="margin-top:.5rem;font-size:12px;color:var(--text-color-secondary)">Akzeptierte Shares pro 5 Minuten, 15 Minuten und 1 Stunde, letzte ' + Math.round((t1 - t0) / 86400000) + ' Tage</div>';
  }

  var spHash = location.hash;
  function spCheck() {
    if (location.hash !== spHash) {
      spHash = location.hash;
      spdata = null;
      var c = document.getElementById('thos-sps');
      if (c) { c.removeAttribute('data-key'); c.innerHTML = ''; }
      loadSps();
    }
  }
  loadSps();
  setTimeout(loadSps, 3000);
  setInterval(loadSps, 30000);
  setInterval(function () { spCheck(); drawSps(); }, 500);
  var ovNet = null;
  function loadOv() {
    fetch('/api/network', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (n) { if (n && n.blocks) { ovNet = n; drawOv(); } })
      .catch(function () {});
  }

  function ensureOverview() {
    var rc = document.getElementById('thos-rates');
    if (!rc || !rc.isConnected) return null;
    var card = document.getElementById('thos-overview');
    if (card && card.isConnected) return card;
    card = document.createElement('div');
    card.className = 'card';
    card.id = 'thos-overview';
    var tile = 'background:transparent;border-radius:8px;padding:10px 12px';
    var tt = 'font-size:12px;color:var(--text-color-secondary)';
    var vv = 'font-size:18px;font-weight:600;margin-top:2px';
    var ss = 'font-size:12px;margin-top:4px;color:var(--text-color-secondary)';
    function tl(id, title) {
      return '<div data-ov-tile="' + id + '" style="' + tile + '"><div style="' + tt + '">' + title + '</div>' +
        '<div data-ov="' + id + '" style="' + vv + '">...</div><div data-ov-ex="' + id + '" style="font-size:12px;margin-top:4px;color:var(--green-500,#22c55e)"></div><div data-ov-sub="' + id + '" style="' + ss + '"></div></div>';
    }
    card.innerHTML = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px">' +
      tl('work', 'Worker-Arbeit (gesamt)') + tl('acc', 'Akzeptierte Shares') + tl('block', 'Block Height') + tl('tx', 'Transaktionen') + '</div>';
    rc.parentNode.insertBefore(card, rc.nextSibling);
    return card;
  }

  function setOv(card, id, v, sub, tip) {
    var a = card.querySelector('[data-ov="' + id + '"]');
    var b = card.querySelector('[data-ov-sub="' + id + '"]');
    var c = card.querySelector('[data-ov-tile="' + id + '"]');
    if (a && a.textContent !== v) a.textContent = v;
    if (id === 'acc') {
      if (a) a.style.color = '#22c55e';
      var m = /^Abgelehnt: (.*?) (\(.*\))$/.exec(sub || '');
      if (b && m) {
        var cs = a ? getComputedStyle(a) : null;
        var fs = cs ? cs.fontSize : '20px', fw = cs ? cs.fontWeight : '600';
        var lab = null;
        if (c) c.querySelectorAll('*').forEach(function (n) { if (!n.children.length && n.textContent.trim() === 'Akzeptierte Shares') lab = n; });
        var ls = lab ? getComputedStyle(lab) : null;
        var lst = ls ? ('color:' + ls.color + ';opacity:' + ls.opacity + ';font-size:' + ls.fontSize + ';font-weight:' + ls.fontWeight + ';') : 'opacity:.7;';
        var pv = parseFloat(String(m[2]).replace(/[^0-9,.]/g, '').replace(',', '.'));
        var pcol = isNaN(pv) ? '#fff' : (pv < 0.6 ? '#22c55e' : (pv < 1.5 ? '#eab308' : '#ef4444'));
        var key = sub + '|' + fs + '|' + fw + '|' + lst + '|' + pcol;
        if (b.getAttribute('data-k') !== key) {
          b.setAttribute('data-k', key);
          b.innerHTML = '<div style="margin-top:6px;' + lst + '">Abgelehnt</div>' +
            '' +
            '<div style="color:' + pcol + ';font-size:' + fs + ';font-weight:' + fw + ';line-height:1.2">' + m[2] + '</div>';
        }
      } else if (b && b.textContent !== sub) { b.textContent = sub; }
    } else if (b && b.textContent !== sub) b.textContent = sub;
    if (c && tip !== undefined && c.title !== tip) c.title = tip;
  }

  function drawOv() {
    var card = ensureOverview();
    if (!card) return;
    var w = workText();
    var wd = (typeof MODUS !== 'undefined' && MODUS === 'hashes') ? shown / 4294967296 : shown;
    var pct = (netDiff > 0 && wd > 0)
      ? (wd / netDiff * 100).toLocaleString('de-DE', { minimumFractionDigits: 6, maximumFractionDigits: 6 }) + ' % der Netzwerk-Difficulty'
      : "";
    setOv(card, 'work', w, pct, sinceText());
    var ew = card.querySelector('[data-ov-ex="work"]');
    var etw = exactText();
    if (ew && ew.textContent !== etw) ew.textContent = etw;
    setOv(card, 'acc', accText(), 'Abgelehnt: ' + rejBoxText(),
      (rjdata && rjdata.since) ? 'Abgelehnte Shares gezählt seit ' + new Date(rjdata.since).toLocaleString('de-DE') : sinceText());
    var bv = '...', bs = "", tv = '-', ts = "";
    if (ovNet) {
      var last = ovNet.blocks, next = (ovNet.next && ovNet.next.height) || (last + 1);
      var tx = ovNet.currentblocktx;
      if (tx == null && ovNet.next) tx = ovNet.next.txs != null ? ovNet.next.txs : ovNet.next.transactions;
      bv = next.toLocaleString('de-DE');
      bs = 'wird gerade gemint | letzter Block ' + last.toLocaleString('de-DE');
      if (tx != null && !isNaN(Number(tx))) { tv = Number(tx).toLocaleString('de-DE'); ts = 'im aktuellen Block'; }
    }
    setOv(card, 'block', bv, bs);
    setOv(card, 'tx', tv, ts);
  }

  loadOv();
  setInterval(loadOv, 10000);
  setInterval(drawOv, 1000);
  (function () {
    var oraf = false;
    new MutationObserver(function () {
      if (oraf) return;
      oraf = true;
      requestAnimationFrame(function () { oraf = false; drawOv(); });
    }).observe(document.body, { childList: true, subtree: true });
  })();
  var BURL = window.__thosS + '/best.json?days=' + SDAYS;
  var bdata = null, netDiff = 0;

  function loadBest() {
    fetch(BURL.replace(/days=\d+/, 'days=' + (/\/app\//.test(location.hash) ? 3 : 7)), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.points) { bdata = d; drawBest(); } })
      .catch(function () {});
    fetch('/api/network', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (n) { if (n && n.difficulty) { netDiff = n.difficulty; drawBest(); } })
      .catch(function () {});
  }

  function ensureBestCard() {
    if (!thosOk()) return null;
    var ch = document.querySelector('p-chart');
    if (!ch) return null;
    var base = ch.closest('.card');
    if (!base) return null;
    var card = document.getElementById('thos-best');
    if (card && card.isConnected) return card;
    card = document.createElement('div');
    card.className = 'card';
    card.id = 'thos-best';
    var anc = document.getElementById('thos-shares') || base;
    anc.parentNode.insertBefore(card, anc.nextSibling);
    return card;
  }

  function fmtLog(v) {
    for (var i = 0; i < UNITS.length; i++) {
      if (v >= UNITS[i][0]) {
        return (v / UNITS[i][0]).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' ' + UNITS[i][1];
      }
    }
    return v.toLocaleString('de-DE');
  }

  function drawBest() {
    if (!bdata) return;
    var card = ensureBestCard();
    if (!card) return;
    var pts = bdata.points, step = bdata.step || 600000;
    var cs = getComputedStyle(card);
    var W = Math.floor(card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    if (!(W > 200)) W = 600;
    var last = pts.length ? pts[pts.length - 1] : null;
    var key = W + ':' + pts.length + ':' + (last ? last[0] + ',' + last[1] : '') + ':' + netDiff;
    if (card.getAttribute('data-key') === key) return;
    card.setAttribute('data-key', key);
    var title = '<h5 style="margin:0">Beste Difficulty pro 10 Minuten</h5>';
    if (!last) {
      card.innerHTML = title + '<div style="margin-top:.5rem">Noch keine Daten. Die Aufzeichnung startet mit der Server-Erweiterung, sobald Shares eintreffen.</div>';
      return;
    }
    var H = 320, L = 64, R = 12, T = 34, B = 28, i, t, g = '', minv = Infinity, maxv = 0;
    pts.forEach(function (p) { if (p[1] < minv) minv = p[1]; if (p[1] > maxv) maxv = p[1]; });
    var top = maxv;
    var e0 = Math.floor(Math.log(Math.max(minv, 1)) / Math.LN10);
    var e1 = Math.ceil(Math.log(top) / Math.LN10);
    if (e1 - e0 < 2) e1 = e0 + 2;
    var t0 = pts[0][0], t1 = last[0] + step;
    var pw = W - L - R, ph = H - T - B;
    function X(v) { return L + (v - t0) / (t1 - t0) * pw; }
    function Y(n) { return T + (1 - (Math.log(Math.max(n, 1)) / Math.LN10 - e0) / (e1 - e0)) * ph; }
    var SETS = [[1], [1, 5], [1, 2, 5], [1, 1.5, 2, 3, 5, 7], [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8]];
    var perDec = ph / (e1 - e0), chosen = SETS[0];
    SETS.forEach(function (st) {
      var vals = [];
      for (var q = 0; q < st.length; q++) vals.push(Math.log(st[q]) / Math.LN10);
      vals.push(1);
      var gap = 99;
      for (var q2 = 1; q2 < vals.length; q2++) gap = Math.min(gap, (vals[q2] - vals[q2 - 1]) * perDec);
      if (gap >= 15) chosen = st;
    });
    for (var e = e0; e < e1; e++) {
      for (var m = 2; m < 10; m++) {
        var my = Y(m * Math.pow(10, e)).toFixed(1);
        g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + my + '" y2="' + my + '" style="stroke:var(--surface-border);stroke-opacity:.25"/>';
      }
    }
    for (var e2 = e0; e2 <= e1; e2++) {
      chosen.forEach(function (mm) {
        var val = mm * Math.pow(10, e2);
        if (val > Math.pow(10, e1) * 1.0001) return;
        var gy = Y(val).toFixed(1);
        g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" style="stroke:var(--surface-border)"/>' +
          '<text x="' + (L - 6) + '" y="' + (+gy + 4) + '" text-anchor="end" style="fill:var(--text-color-secondary);font-size:11px">' + fmtLog(val) + '</text>';
      });
    }
    var HR = 3600000, cands = [HR, 2 * HR, 3 * HR, 6 * HR, 12 * HR, 24 * HR];
    var tick = cands[cands.length - 1], maxTicks = Math.max(3, Math.floor(pw / 90));
    for (i = 0; i < cands.length; i++) {
      if ((t1 - t0) / cands[i] <= maxTicks) { tick = cands[i]; break; }
    }
    var off = -new Date(t0).getTimezoneOffset() * 60000;
    for (t = Math.ceil((t0 + off) / tick) * tick - off; t <= t1; t += tick) {
      var gx = X(t).toFixed(1);
      g += '<line x1="' + gx + '" x2="' + gx + '" y1="' + T + '" y2="' + (T + ph) + '" style="stroke:var(--surface-border);stroke-opacity:.5"/>' +
        '<text x="' + gx + '" y="' + (H - 8) + '" text-anchor="middle" style="fill:var(--text-color-secondary);font-size:11px">' + fmtAx(t, tick) + '</text>';
    }
    var dots = '';
    pts.forEach(function (p) {
      dots += '<circle cx="' + X(p[0] + step / 2).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="3.2" style="fill:#F7931A;fill-opacity:.75"><title>' + fmtT(p[0], true) + ' - ' + fmt(p[1]) + '</title></circle>';
    });
    var net = '';
    if (netDiff > 0) {
      var ny = 18;
      net = '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + ny + '" y2="' + ny + '" style="stroke:var(--green-500,#22c55e);stroke-width:1.5;stroke-dasharray:6 4"/>' +
        '<text x="' + (W - R) + '" y="' + (+ny - 5) + '" text-anchor="end" style="fill:var(--green-500,#22c55e);font-size:11px">Netzwerk: ' + fmt(netDiff) + ' (nicht maßstabsgetreu)</text>';
    }
    var svg = '<svg width="' + W + '" height="' + H + '" style="display:block;max-width:100%">' + g + net + dots + '</svg>';
    card.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:.75rem">' + title +
      '<span style="color:var(--text-color-secondary)">Bester Wert: ' + fmt(maxv) + '</span></div>' + svg +
      '<div style="margin-top:.5rem;font-size:12px;color:var(--text-color-secondary)">Bester Share pro 10-Minuten-Slot (logarithmische Achse), letzte ' + (/\/app\//.test(location.hash) ? 3 : 7) + ' Tage</div>';
  }

  loadBest();
  setInterval(loadBest, 30000);
  setInterval(drawBest, 1000);

  var LADDR = 'bc1DEINE_BITCOIN_ADRESSE';
  var liveRate = null;

  window.__thosAddrs = [LADDR];
  function loadAddrs() {
    fetch(window.__thosS + '/miners.json', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var set = {};
        set[LADDR] = 1;
        (d.miners || []).forEach(function (m) { if (m.addr) set[m.addr] = 1; });
        window.__thosAddrs = Object.keys(set);
      })
      .catch(function () {});
  }
  loadAddrs();
  setInterval(loadAddrs, 30000);

  function loadLive() {
    var addrs = window.__thosAddrs && window.__thosAddrs.length ? window.__thosAddrs : [LADDR];
    Promise.all(addrs.map(function (a) {
      return fetch('/api/client/' + a, { cache: 'no-store' }).then(function (r) { return r.json(); }).catch(function () { return null; });
    })).then(function (ds) {
      var now = Date.now(), sum = 0, n = 0, ok = false;
      ds.forEach(function (d) {
        if (!d) return;
        ok = true;
        (d.workers || []).forEach(function (w) {
          var t = Date.parse(w.lastSeen);
          if (t && now - t < 180000) { sum += +w.hashRate || 0; n++; }
        });
      });
      if (ok) { liveRate = { v: sum, n: n }; drawLive(); }
    });
  }

  function ensureLive() {
    if (document.querySelector('[data-thos-box="work"]')) return null;
    var ch = document.querySelector('p-chart');
    if (!ch) return null;
    var card = ch.closest('.card') || ch.parentElement;
    if (!card) return null;
    var el = document.getElementById('thos-live');
    if (el && el.isConnected) return el;
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
    el = document.createElement('div');
    el.id = 'thos-live';
    el.style.cssText = 'position:absolute;top:10px;right:16px;font-size:14px;line-height:1.3;pointer-events:none;color:var(--text-color)';
    card.appendChild(el);
    return el;
  }

  function fmtHs(v) {
    for (var i = 0; i < UNITS.length; i++) {
      if (v >= UNITS[i][0]) {
        return (v / UNITS[i][0]).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + UNITS[i][1] + 'H/s';
      }
    }
    return Math.round(v).toLocaleString('de-DE') + ' H/s';
  }

  function drawLive() {
    var el = ensureLive();
    if (!el) return;
    el.textContent = liveRate ? 'Aktuell: ' + fmtHs(liveRate.v) : '';
  }

  loadLive();
  setInterval(loadLive, 2000);
  setInterval(drawLive, 1000);

  var MADDR = 'bc1DEINE_BITCOIN_ADRESSE';
  var mlRate = null;

  function mlAddr() {
    var m = (location.pathname + location.hash).match(/(bc1[a-z0-9]{20,80}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})/);
    return m ? m[1] : MADDR;
  }

  function mlLoad() {
    fetch('/api/client/' + mlAddr(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var now = Date.now(), sum = 0;
        var sel = window.__thosWSel ? window.__thosWSel() : null;
        (d.workers || []).forEach(function (w) {
          if (sel && (sel.id ? w.sessionId !== sel.id : w.name !== sel.n)) return;
          var t = Date.parse(w.lastSeen);
          if (t && now - t < 180000) { sum += +w.hashRate || 0; }
        });
        mlRate = sum;
        mlBest = +d.bestDifficulty || 0;
        drawMinerHead();
      })
      .catch(function () {});
  }

  function mlFmt(v) {
    for (var i = 0; i < UNITS.length; i++) {
      if (v >= UNITS[i][0]) {
        return (v / UNITS[i][0]).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + UNITS[i][1] + 'H/s';
      }
    }
    return Math.round(v).toLocaleString('de-DE') + ' H/s';
  }

  function ensureMinerHead() {
    var isHome = location.pathname.replace(/\/+$/, '') === '';
    if (!isHome && !document.querySelector('[data-thos-box="work"]')) return null;
    var ch = document.querySelector('p-chart');
    if (!ch) return null;
    var card = ch.closest('.card') || (isHome ? ch.parentElement : null);
    if (!card) return null;
    var hh = document.getElementById('thos-minerhead');
    if (isHome) {
      [].forEach.call(card.children, function (c) {
        if (c !== hh && !c.querySelector('p-chart') && /uptime/i.test(c.textContent) && c.style.display !== 'none') c.style.display = 'none';
      });
    }
    var h = hh;
    if (h && h.isConnected) return h;
    h = document.createElement('div');
    h.id = 'thos-minerhead';
    h.style.cssText = 'display:grid;grid-template-columns:1fr auto 1fr;align-items:baseline;margin-bottom:.75rem';
    h.innerHTML = '<h5 style="margin:0">Hashrate</h5><span id="thos-uptime" style="font-size:13px;letter-spacing:.5px;color:#F7931A;font-weight:600"></span><span id="thos-live2" style="font-size:14px;justify-self:end"></span>';
    card.insertBefore(h, card.firstChild);
    return h;
  }

  var upStart = null;
  var upOk = Date.now();
  try { var cs = +localStorage.getItem('thos-upstart'); if (cs > 0) upStart = cs; } catch (e) {}
  function upLoad() {
    fetch('/api/info', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      var t = j && j.uptime ? new Date(j.uptime).getTime() : NaN;
      if (!isNaN(t)) { upOk = Date.now(); upStart = t; try { localStorage.setItem('thos-upstart', String(t)); } catch (e) {} }
    }).catch(function () {});
  }
  function upText() {
    if (upStart === null) return '';
    var sec = Math.max(0, Math.floor((Date.now() - upStart) / 1000));
    var dd = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), mm = Math.floor(sec % 3600 / 60);
    return 'Uptime ' + (dd ? dd + ' Tg ' : '') + hh + ' Std ' + mm + ' Min';
  }
  function upTime() {
    if (upStart === null) return '';
    var sec = Math.max(0, Math.floor((Date.now() - upStart) / 1000));
    var dd = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), mm = Math.floor(sec % 3600 / 60);
    var parts = [];
    if (dd) parts.push(dd + (dd === 1 ? ' Tag' : ' Tage'));
    if (dd || hh) parts.push(hh + (hh === 1 ? ' Stunde' : ' Stunden'));
    parts.push(mm + (mm === 1 ? ' Minute' : ' Minuten'));
    return parts.join(' ');
  }
  function setUp(el) {
    var tm = upTime();
    var off = (Date.now() - upOk > 35000);
    var h = off ? '<span style="color:#ef4444">Offline</span><span class="thos-dot" style="background:#ef4444;animation:none;box-shadow:0 0 8px 2px rgba(239,68,68,.8)"></span>'
      : (tm ? '<span>Pool Uptime</span><span class="thos-dot"></span><span>' + tm + '</span>' : '');
    if (el.getAttribute('data-k') === h) return;
    el.setAttribute('data-k', h);
    el.innerHTML = h;
    if (!document.getElementById('thos-online-css')) {
      var cs2 = document.createElement('style');
      cs2.id = 'thos-online-css';
      cs2.textContent = '.thos-dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:#22c55e;margin:0 9px 1px 9px;vertical-align:middle}';
      document.head.appendChild(cs2);
    }
  }
  upLoad();
  setInterval(upLoad, 10000);

  function drawMinerHead() {
    if (!ensureMinerHead()) return;
    var up = document.getElementById('thos-uptime');
    if (up) { setUp(up); if (upStart !== null) up.title = 'Pool l\u00e4uft seit ' + new Date(upStart).toLocaleString('de-DE'); }
    var el = document.getElementById('thos-live2');
    if (el) el.textContent = mlRate === null ? '' : 'Aktuell: ' + mlFmt(mlRate);
  }

  mlLoad();
  setInterval(mlLoad, 2000);
  setInterval(drawMinerHead, 1000);
  (function () {
    var raf = false;
    function quick() {
      if (!ensureMinerHead()) return;
      var up = document.getElementById('thos-uptime');
      if (up) setUp(up);
    }
    new MutationObserver(function () {
      if (raf) return;
      raf = true;
      requestAnimationFrame(function () { raf = false; quick(); });
    }).observe(document.body, { childList: true, subtree: true });
  })();

  (function () {
    var st = document.createElement('style');
    st.textContent = '#thos-live{display:none !important}';
    document.head.appendChild(st);
  })();

  function ensureHomeHead() {
    if (document.querySelector('[data-thos-box="work"]')) return null;
    var ch = document.querySelector('p-chart');
    if (!ch) return null;
    var card = ch.closest('.card') || ch.parentElement;
    if (!card) return null;
    var h = document.getElementById('thos-homehead');
    if (h && h.isConnected) return h;
    h = document.createElement('div');
    h.id = 'thos-homehead';
    h.style.cssText = 'display:flex;justify-content:space-between;align-items:baseline;margin-bottom:.75rem';
    h.innerHTML = '<h5 style="margin:0">Hashrate</h5><span id="thos-live3" style="font-size:14px"></span>';
    card.insertBefore(h, card.firstChild);
    return h;
  }

  function drawHomeHead() {
    if (!ensureHomeHead()) return;
    var el = document.getElementById('thos-live3');
    if (el) el.textContent = mlRate === null ? '' : 'Aktuell: ' + mlFmt(mlRate);
  }

  setInterval(drawHomeHead, 1000);

  var RURL = window.__thosS + '/rates.json';
  var rdata = null;

  function rtFmt(v) {
    for (var i = 0; i < UNITS.length; i++) {
      if (v >= UNITS[i][0]) {
        return (v / UNITS[i][0]).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + UNITS[i][1] + 'H/s';
      }
    }
    return Math.round(v).toLocaleString('de-DE') + ' H/s';
  }

  function rtSpan(s) {
    if (s >= 86400) return (s / 86400).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Tagen';
    if (s >= 3600) return (s / 3600).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Stunden';
    return Math.round(s / 60) + ' Minuten';
  }

  function rtU() { return (window.__thosRU && window.__thosRU()) || RURL; }
  var rtKey = '';
  function rtWatch() {
    var u = rtU();
    if (u !== rtKey) {
      rtKey = u;
      var c = null;
      try { c = JSON.parse(localStorage.getItem('thos-rt|' + u) || 'null'); } catch (e) {}
      rdata = (c && c.rates) ? c : null;
      rtLoad();
    }
    if (rdata) drawRates();
  }
  setInterval(rtWatch, 250);
  function rtLoad() {
    var uu = rtU();
    fetch(uu, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.rates && rtU() === uu) { rdata = d; try { localStorage.setItem('thos-rt|' + uu, JSON.stringify(d)); } catch (e) {} drawRates(); } })
      .catch(function () {});
  }

  function ensureRatesCard() {
    if (document.querySelector('[data-thos-box="work"]')) return null;
    var ch = document.querySelector('p-chart');
    if (!ch) return null;
    var base = ch.closest('.card') || ch.parentElement;
    if (!base) return null;
    var card = document.getElementById('thos-rates');
    if (card && card.isConnected) return card;
    card = document.createElement('div');
    card.className = 'card';
    card.id = 'thos-rates';
    base.parentNode.insertBefore(card, base);
    return card;
  }

  function drawRates() {
    var card = ensureRatesCard();
    if (!card) return;
    if (!rdata) {
      if (!card.firstChild) {
        var labs = ['10 Minuten', '1 Stunde', '6 Stunden', '1 Tag', '30 Tage'];
        card.innerHTML = '<h5 style="margin:0 0 .75rem">Durchschnittliche Hashrate</h5>' +
          '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px">' +
          labs.map(function (l) {
            return '<div style="background:transparent;border-radius:8px;padding:10px 12px">' +
              '<div style="font-size:12px;color:var(--text-color-secondary)">' + l + '</div>' +
              '<div style="font-size:18px;font-weight:600;margin-top:2px">-</div></div>';
          }).join('') + '</div>';
      }
      return;
    }
    var key = JSON.stringify(rdata.rates.map(function (r) {
      return [r.v === null ? null : Math.round(r.v / 1e9), Math.round(r.span / 60)];
    }));
    if (card.getAttribute('data-key') === key) return;
    card.setAttribute('data-key', key);
    var anyPart = false;
    var tiles = rdata.rates.map(function (r) {
      var part = r.v !== null && r.span < r.want * 0.98;
      if (part) anyPart = true;
      var hint = part ? 'Bisher nur Daten von ' + rtSpan(r.span) + '.' : '';
      return '<div title="' + hint + '" style="background:transparent;border-radius:8px;padding:10px 12px">' +
        '<div style="font-size:12px;color:var(--text-color-secondary)">' + r.label + '</div>' +
        '<div style="font-size:18px;font-weight:600;margin-top:2px">' + (r.v === null ? '-' : rtFmt(r.v)) + (part ? ' *' : '') + '</div></div>';
    });
    card.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:.75rem">' +
      '<h5 style="margin:0">Durchschnittliche Hashrate</h5>' +
      '<span style="font-size:12px;color:var(--text-color-secondary)">' + (anyPart ? '* bisher weniger Daten als der Zeitraum' : '') + '</span></div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px">' + tiles.join('') + '</div>';
  }

  rtLoad();
  setInterval(rtLoad, 10000);
  setInterval(drawRates, 1000);

  (function () {
    var st = document.createElement('style');
    st.id = 'thos-breit';
    st.textContent = 'app-splash .card{max-width:none !important;width:100% !important;box-sizing:border-box}';
    document.head.appendChild(st);
  })();

  function thosOk() {
    var ch = document.querySelector('p-chart');
    return !!(document.querySelector('[data-thos-box="work"]') || (ch && ch.closest('app-splash')));
  }

  function chartDays() {
    return document.querySelector('[data-thos-box="work"]') ? 3 : 7;
  }

  var lastDays = 0;
  setInterval(function () {
    var d = chartDays();
    if (d !== lastDays) {
      lastDays = d;
      loadWorkers();
      loadShares();
      loadAccepted();
      loadBest();
    }
  }, 1000);

  var rtRaf = false;
  new MutationObserver(function () {
    if (rtRaf) return;
    rtRaf = true;
    requestAnimationFrame(function () {
      rtRaf = false;
      drawRates();
      drawShares();
      drawAccepted();
      drawBest();
      drawWorkers();
    });
  }).observe(document.body, { childList: true, subtree: true });

  var LOGO_SVG = '<svg viewBox="100 40 640 200" role="img" aria-label="SoloMiningNode" style="display:block;margin:0 auto;width:min(100%,440px);height:auto">' +
    '<polygon points="200,50 286.6,100 286.6,200 200,250 113.4,200 113.4,100" fill="#F7931A"/>' +
    '<polygon points="200,66 272.7,108 272.7,192 200,234 127.3,192 127.3,108" fill="none" stroke="#FFFFFF" stroke-opacity="0.4" stroke-width="2"/>' +
    '<text x="200" y="170" text-anchor="middle" style="font-size:64px;font-weight:800;font-family:inherit;letter-spacing:1px;fill:#FFFFFF">SMN</text>' +
    '<text x="330" y="164" style="font-size:46px;font-weight:600;font-family:inherit;fill:var(--text-color,#222)">Solo<tspan style="fill:#F7931A">MiningNode</tspan></text>' +
    '<rect x="332" y="214" width="10" height="10" rx="2" fill="#F7931A"/>' +
    '<rect x="348" y="214" width="10" height="10" rx="2" fill="#F7931A" fill-opacity="0.8"/>' +
    '<rect x="364" y="214" width="10" height="10" rx="2" fill="#F7931A" fill-opacity="0.6"/>' +
    '<rect x="380" y="214" width="10" height="10" rx="2" fill="#F7931A" fill-opacity="0.4"/>' +
    '<rect x="396" y="214" width="10" height="10" rx="2" fill="#F7931A" fill-opacity="0.25"/>' +
    '</svg>';

  function brandTitle() {
    var hs = document.querySelectorAll('app-splash h1');
    for (var i = 0; i < hs.length; i++) {
      var h = hs[i];
      if (h.getAttribute('data-thos-logo')) continue;
      if (/^\s*(thos\s*pool|solominingnode)\s*$/i.test(h.textContent)) {
        h.setAttribute('data-thos-logo', '1');
        h.innerHTML = LOGO_SVG;
      }
    }
  }

  new MutationObserver(function () { brandTitle(); })
    .observe(document.body, { childList: true, subtree: true });
  brandTitle();
  setInterval(brandTitle, 1000);

  var CONN_HOST = 'stratum.solominingnode.de:2018';

  function thosCopy(text, btn) {
    var old = btn.textContent;
    var done = function () {
      btn.textContent = 'Kopiert';
      setTimeout(function () { btn.textContent = old; }, 1200);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, function () {});
      return;
    }
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    document.body.removeChild(ta);
  }

  function connRow(label, id, text) {
    return '<div style="display:grid;grid-template-columns:120px minmax(0,1fr) auto;gap:10px;align-items:center;margin:6px 0">' +
      '<span style="font-size:13px;color:var(--text-color-secondary)">' + label + '</span>' +
      '<code id="' + id + '" style="font-family:monospace;font-size:14px;background:rgba(128,128,128,.12);border-radius:6px;padding:6px 10px;word-break:break-all">' + text + '</code>' +
      '<button type="button" data-copy="' + id + '" style="border:1px solid var(--surface-border,rgba(128,128,128,.4));background:transparent;color:var(--text-color);border-radius:6px;padding:4px 10px;cursor:pointer;font-size:13px">Kopieren</button></div>';
  }

  function updateConn(root) {
    var inp = root.querySelector('input');
    var v = inp ? inp.value.trim() : '';
    var u = (v || '<Bitcoin-Adresse>') + '.<Workername>';
    var el = document.getElementById('thos-conn-user');
    if (el && el.textContent !== u) el.textContent = u;
  }

  function ensureConn() {
    var root = document.querySelector('app-splash');
    if (!root) return;
    var els = root.querySelectorAll('*'), a = null, b = null;
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      if (e.childElementCount !== 0 || e.closest('#thos-conn')) continue;
      var t = e.textContent.trim();
      if (!a && /^stratum\+tcp:\/\//.test(t)) a = e;
      else if (!b && /^username:/i.test(t)) b = e;
    }
    if (a) a.style.display = 'none';
    if (b) b.style.display = 'none';
    var box = document.getElementById('thos-conn');
    if (box && box.isConnected) { updateConn(root); return; }
    if (!a) return;
    box = document.createElement('div');
    box.id = 'thos-conn';
    box.style.cssText = 'border:1px solid var(--surface-border,rgba(128,128,128,.3));border-radius:10px;padding:12px 14px;margin:8px 0 16px;text-align:left';
    box.innerHTML = '<div style="font-size:13px;color:var(--text-color-secondary);margin-bottom:4px">Verbindung für deinen Miner</div>' +
      connRow('Server', 'thos-conn-url', 'stratum+tcp://' + CONN_HOST) +
      connRow('Benutzername', 'thos-conn-user', '&lt;Bitcoin-Adresse&gt;.&lt;Workername&gt;') +
      connRow('Passwort', 'thos-conn-pass', 'x') +
      '<div style="font-size:12px;color:var(--text-color-secondary);margin-top:6px">Den Namen deines Workers hängst du mit einem Punkt an die Adresse. Das Passwort ist beliebig.</div>';
    a.parentNode.insertBefore(box, a);
    box.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-copy]');
      if (!btn) return;
      var src = document.getElementById(btn.getAttribute('data-copy'));
      if (src) thosCopy(src.textContent, btn);
    });
    updateConn(root);
  }

  var connRaf = false;
  new MutationObserver(function () {
    if (connRaf) return;
    connRaf = true;
    requestAnimationFrame(function () { connRaf = false; ensureConn(); });
  }).observe(document.body, { childList: true, subtree: true });
  ensureConn();
  setInterval(ensureConn, 1000);

  function feesTile(big, small) {
    return '<div style="text-align:center;background:rgba(247,147,26,.10);border:1px solid rgba(247,147,26,.35);border-radius:12px;padding:14px 12px">' +
      '<div style="font-size:34px;font-weight:700;line-height:1.1;color:#F7931A">' + big + '</div>' +
      '<div style="font-size:15px;margin-top:4px;color:var(--text-color)">' + small + '</div></div>';
  }

  function minimalEl(root, re) {
    var best = null;
    root.querySelectorAll('*').forEach(function (e) {
      if (e.closest('#thos-fees') || e.closest('#thos-conn')) return;
      var t = e.textContent.replace(/\s+/g, ' ').trim();
      if (t.length > 80 || !re.test(t)) return;
      if (!best || best.contains(e)) best = e;
    });
    return best;
  }

  function ensureFees() {
    var root = document.querySelector('app-splash');
    if (!root) return;
    var a = minimalEl(root, /no\s*fees/i);
    var b = minimalEl(root, /no\s+second\s+best/i);
    if (a) a.style.display = 'none';
    if (b) b.style.display = 'none';
    var box = document.getElementById('thos-fees');
    if (box && box.isConnected) return;
    var ref = a || b;
    if (!ref) return;
    box = document.createElement('div');
    box.id = 'thos-fees';
    box.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin:12px 0';
    box.innerHTML = feesTile('0 %', 'Gebühren') + feesTile('100 %', 'Blockreward gehen an deine BTC Adresse');
    ref.parentNode.insertBefore(box, ref);
  }

  var feesRaf = false;
  new MutationObserver(function () {
    if (feesRaf) return;
    feesRaf = true;
    requestAnimationFrame(function () { feesRaf = false; ensureFees(); });
  }).observe(document.body, { childList: true, subtree: true });
  ensureFees();
  setInterval(ensureFees, 1000);

  function hideExtras() {
    document.querySelectorAll('a[href*="twitter.com"],a[href*="x.com/"],a[href*="github.com"],a[href*="t.me"],a[href*="telegram"],a[href*="discord"]').forEach(function (a) {
      if (a.closest('app-user-agent-link')) { if (a.style.display === 'none') a.style.display = ''; return; }
      if (a.style.display !== 'none') a.style.display = 'none';
      var p = a.parentElement;
      if (!p || p.children.length > 6 || p.style.display === 'none') return;
      var allLinks = Array.prototype.every.call(p.children, function (c) {
        return c.tagName === 'A' && c.style.display === 'none';
      });
      if (allLinks && p.textContent.trim() === '') p.style.display = 'none';
    });
    var root = document.querySelector('app-splash');
    if (!root) return;
    var best = null;
    root.querySelectorAll('*').forEach(function (e) {
      if (e.closest('#thos-fees,#thos-conn')) return;
      var t = e.textContent.replace(/\s+/g, ' ').trim();
      if (t.length > 80 || !/fully\s+open\s+source\s+solo\s+bitcoin\s+mining\s+pool/i.test(t)) return;
      if (!best || best.contains(e)) best = e;
    });
    if (best && best.style.display !== 'none') best.style.display = 'none';
  }

  var hideRaf = false;
  new MutationObserver(function () {
    if (hideRaf) return;
    hideRaf = true;
    requestAnimationFrame(function () { hideRaf = false; hideExtras(); });
  }).observe(document.body, { childList: true, subtree: true });
  hideExtras();
  setInterval(hideExtras, 1000);

  function ensureSince() {
    var root = document.querySelector('app-splash');
    if (!root) return;
    var card = root.querySelector('.card');
    if (!card) return;
    var h = root.querySelector('h1');
    if (h && h.closest('.card')) card = h.closest('.card');
    var el = document.getElementById('thos-since');
    if (el && el.isConnected) return;
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
    el = document.createElement('div');
    el.id = 'thos-since';
    el.textContent = 'since 11.2026';
    el.style.cssText = 'position:absolute;top:10px;right:16px;font-size:13px;letter-spacing:1.5px;color:#F7931A;font-weight:600;pointer-events:none';
    card.appendChild(el);
  }

  var sinceRaf = false;
  new MutationObserver(function () {
    if (sinceRaf) return;
    sinceRaf = true;
    requestAnimationFrame(function () { sinceRaf = false; ensureSince(); });
  }).observe(document.body, { childList: true, subtree: true });
  ensureSince();
  setInterval(ensureSince, 1000);


  var RJURL = window.__thosS + '/rejected.json?days=3';
  var rjdata = null;

  function rjDays() { return (typeof chartDays === 'function') ? chartDays() : 3; }

  function rjKey() { return rjdata ? rjdata.total + ',' + rjdata.points.length : ''; }

  function rejBoxText() {
    if (!rjdata) return '-';
    var rej = rjdata.total, acc = rjdata.acc_since || 0;
    var pct = (acc + rej) > 0 ? rej / (acc + rej) * 100 : 0;
    return rej.toLocaleString('de-DE') + ' (' + pct.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' %)';
  }

  function rjText(acc) {
    var n = (typeof window.__thosAccTotal === 'number') ? window.__thosAccTotal : acc;
    return 'Akzeptiert: ' + n.toLocaleString('de-DE') + ' | Abgelehnt: ' + rejBoxText();
  }

  function accSub(box) {
    var sub = box.querySelector('[data-thos-sub]');
    if (!sub) {
      sub = document.createElement('div');
      sub.setAttribute('data-thos-sub', '1');
      sub.style.cssText = 'font-size:13px;margin-top:6px;color:var(--text-color-secondary)';
      (box.querySelector('.card') || box).appendChild(sub);
    }
    var t = 'Abgelehnt: ' + rejBoxText();
    if (sub.textContent !== t) sub.textContent = t;
  }

  function loadRejected() {
    fetch(RJURL.replace(/days=\d+/, 'days=' + (/\/app\//.test(location.hash) ? 3 : 7)), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.points) { rjdata = d; drawAccepted(); } })
      .catch(function () {});
  }

  loadRejected();
  setInterval(loadRejected, 30000);

  var exLast = 0, exTxt = "";
  function exactText() {
    var n = Date.now();
    if (n - exLast >= 5000 || !exTxt) {
      exLast = n;
      exTxt = shown > 0 ? shown.toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : "";
    }
    return exTxt;
  }

  function workSub(box) {
    var sub = box.querySelector('[data-thos-sub]');
    if (!sub) {
      sub = document.createElement('div');
      sub.setAttribute('data-thos-sub', '1');
      sub.style.cssText = 'font-size:13px;margin-top:6px;color:var(--text-color-secondary)';
      (box.querySelector('.card') || box).appendChild(sub);
    }
    var ex = box.querySelector('[data-thos-exact]');
    if (!ex) {
      ex = document.createElement('div');
      ex.setAttribute('data-thos-exact', '1');
      ex.style.cssText = 'font-size:13px;margin-top:6px;color:var(--green-500,#22c55e)';
      sub.parentNode.insertBefore(ex, sub);
    }
    var etx = exactText();
    if (ex.textContent !== etx) ex.textContent = etx;
    var wd = (typeof MODUS !== 'undefined' && MODUS === 'hashes') ? shown / 4294967296 : shown;
    var t = (netDiff > 0 && wd > 0)
      ? (wd / netDiff * 100).toLocaleString('de-DE', { minimumFractionDigits: 6, maximumFractionDigits: 6 }) + ' % der Netzwerk-Difficulty'
      : '';
    if (sub.textContent !== t) sub.textContent = t;
  }

  var mlBest = 0;

  function ensureBestPct() {
    if (!document.querySelector('[data-thos-box="work"]')) return;
    var spans = document.querySelectorAll('span');
    var title = null;
    for (var i = 0; i < spans.length; i++) {
      if (/^\s*your\s+best\s+difficulty\s*$/i.test(spans[i].textContent)) { title = spans[i]; break; }
    }
    if (!title) return;
    var card = title.closest('.card') || title.closest('[class*="col-"]');
    if (!card) return;
    var el = card.querySelector('[data-thos-bestpct]');
    if (!el) {
      el = document.createElement('div');
      el.setAttribute('data-thos-bestpct', '1');
      el.style.cssText = 'font-size:13px;margin-top:6px;color:var(--text-color-secondary)';
      card.appendChild(el);
    }
    var t = (netDiff > 0 && mlBest > 0)
      ? (mlBest / netDiff * 100).toLocaleString('de-DE', { minimumFractionDigits: 4, maximumFractionDigits: 4 }) + ' % der Netzwerk-Difficulty'
      : '';
    if (el.textContent !== t) el.textContent = t;
  }

  setInterval(ensureBestPct, 1000);

  function pctNow() {
    if (!document.querySelector('[data-thos-box="work"]')) return;
    if (data) workText();
    render();
    ensureBestPct();
  }

  var pctRaf = false;
  new MutationObserver(function () {
    if (pctRaf) return;
    pctRaf = true;
    requestAnimationFrame(function () { pctRaf = false; pctNow(); });
  }).observe(document.body, { childList: true, subtree: true });

  var netNext = 0, netLast = 0;

  function nbFmt(orig, n) {
    var m = orig.match(/^\d{1,3}([.,' ])\d{3}/);
    var t = String(n);
    return m ? t.replace(/\B(?=(\d{3})+(?!\d))/g, m[1]) : t;
  }

  function loadBlocks() {
    fetch('/api/network', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (n) {
        if (!n || !n.blocks) return;
        netLast = n.blocks;
        netNext = (n.next && n.next.height) || (n.blocks + 1);
        ensureNextBlock();
      })
      .catch(function () {});
  }

  function ensureNextBlock() {
    if (!netNext) return;
    var spans = document.querySelectorAll('span');
    var title = null;
    for (var i = 0; i < spans.length; i++) {
      if (spans[i].childElementCount === 0 && /^\s*block\s*height\s*$/i.test(spans[i].textContent)) { title = spans[i]; break; }
    }
    if (!title) return;
    var val = title.nextElementSibling;
    if (!val || val.hasAttribute('data-thos-nextblock')) return;
    var box = val.parentNode;
    var mine = box.querySelector('[data-thos-nextblock]');
    var sub = box.querySelector('[data-thos-nextsub]');
    if (!mine) {
      mine = document.createElement('div');
      mine.setAttribute('data-thos-nextblock', '1');
      mine.className = val.className;
      box.insertBefore(mine, val.nextSibling);
      sub = document.createElement('div');
      sub.setAttribute('data-thos-nextsub', '1');
      sub.style.cssText = 'font-size:12px;margin-top:2px;color:var(--text-color-secondary)';
      box.insertBefore(sub, mine.nextSibling);
    }
    val.style.display = 'none';
    var t = nbFmt(val.textContent.trim(), netNext);
    if (mine.textContent !== t) mine.textContent = t;
    var u = 'wird gerade gemint | letzter Block ' + nbFmt(val.textContent.trim(), netLast);
    if (sub.textContent !== u) sub.textContent = u;
  }

  loadBlocks();
  setInterval(loadBlocks, 10000);
  setInterval(ensureNextBlock, 1000);
  new MutationObserver(function () { ensureNextBlock(); }).observe(document.body, { childList: true, subtree: true });

  function renameWeight() {
    var root = document.querySelector('.layout-main-container') || document.body;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = w.nextNode())) {
      if (/\bweight\b/i.test(n.nodeValue) && !(n.parentNode && n.parentNode.closest && n.parentNode.closest('#thos-diag2,#thos-badge'))) {
        n.nodeValue = n.nodeValue.replace(/\bweight\b/i, 'Transaktionen');
      }
    }
  }

  setInterval(renameWeight, 1000);
  renameWeight();
  var wRaf = false;
  new MutationObserver(function () {
    if (wRaf) return;
    wRaf = true;
    requestAnimationFrame(function () { wRaf = false; renameWeight(); });
  }).observe(document.body, { childList: true, subtree: true });

  var adjD = null;

  function loadAdj() {
    fetch('/api/network', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (n) {
        if (n && n.blocks && n.difficulty && n.networkhashps) { adjD = n; ensureAdj(); }
      })
      .catch(function () {});
  }

  function adjText() {
    var rem = 2016 - (adjD.blocks % 2016);
    var pct, secs;
    if (adjM) {
      rem = adjM.remainingBlocks;
      pct = adjM.difficultyChange;
      secs = Math.max(0, (adjM.estimatedRetargetDate - Date.now()) / 1000);
    } else {
      var implied = adjD.difficulty * 4294967296 / 600;
      var ratio = adjD.networkhashps / implied;
      pct = (ratio - 1) * 100;
      secs = rem * 600 / ratio;
    }
    var f1 = function (x) { return x.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); };
    var f2 = function (x) { return x.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    return 'Nächste Anpassung: ' + (pct >= 0 ? '+' : '-') + f2(Math.abs(pct)) + ' %\n' +
      'in ' + f2(secs / 86400) + ' Tagen (' + f1(secs / 3600) + ' Stunden) | noch ' + rem.toLocaleString('de-DE') + ' Blöcke';
  }

  function ensureAdj() {
    if (!adjD) return;
    var spans = document.querySelectorAll('span');
    var title = null;
    for (var i = 0; i < spans.length; i++) {
      if (spans[i].childElementCount === 0 && /^\s*network\s*hash\s*rate\s*$/i.test(spans[i].textContent)) { title = spans[i]; break; }
    }
    if (!title) return;
    var card = title.closest('.card') || title.closest('[class*="col-"]');
    if (!card) return;
    var val = title.nextElementSibling;
    var host = val ? val.parentNode : card;
    var el = card.querySelector('[data-thos-adj]');
    if (!el) {
      el = document.createElement('div');
      el.setAttribute('data-thos-adj', '1');
      el.title = 'Schätzung aus der Hashrate der letzten 120 Blöcke';
      el.style.cssText = 'font-size:12px;margin-top:6px;line-height:1.4;white-space:pre-line;color:var(--text-color-secondary)';
    }
    if (val ? el.previousElementSibling !== val : el.parentNode !== card) {
      if (val) host.insertBefore(el, val.nextSibling); else card.appendChild(el);
    }
    var t = adjText();
    if (el.textContent !== t) el.textContent = t;
    var hint = adjM ? 'Quelle: mempool.space (Berechnung über die ganze Periode)' : 'Schätzung aus der Hashrate der letzten 120 Blöcke';
    if (el.title !== hint) el.title = hint;
  }

  loadAdj();
  setInterval(loadAdj, 30000);
  setInterval(ensureAdj, 1000);
  var adjRaf = false;
  new MutationObserver(function () {
    if (adjRaf) return;
    adjRaf = true;
    requestAnimationFrame(function () { adjRaf = false; ensureAdj(); });
  }).observe(document.body, { childList: true, subtree: true });


  var adjM = null;

  function loadMempoolAdj() {
    fetch('https://mempool.space/api/v1/difficulty-adjustment', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && typeof d.difficultyChange === 'number' && d.estimatedRetargetDate) { adjM = d; ensureAdj(); }
      })
      .catch(function () {});
  }

  loadMempoolAdj();
  setInterval(loadMempoolAdj, 300000);

  load();
  setInterval(load, 30000);
  setInterval(function () {
    if (ensure()) { missing = 0; fallback(false); }
    else { missing++; if (missing > 6) fallback(true); }
  }, 1000);
  setInterval(render, 500);
})();

(function () {
  window.__thosUpTxt = function (iso, orig) {
    var t = Date.parse(iso);
    if (isNaN(t)) {
      try { t = +localStorage.getItem('thos-upstart'); } catch (e) { t = NaN; }
      if (!(t > 0)) return 'Uptime: ' + orig;
    } else {
      try { localStorage.setItem('thos-upstart', String(t)); } catch (e) {}
    }
    var sec = Math.max(0, Math.floor((Date.now() - t) / 1000));
    var dd = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), mm = Math.floor(sec % 3600 / 60);
    var parts = [];
    if (dd) parts.push(dd + (dd === 1 ? ' Tag' : ' Tage'));
    if (dd || hh) parts.push(hh + (hh === 1 ? ' Stunde' : ' Stunden'));
    parts.push(mm + (mm === 1 ? ' Minute' : ' Minuten'));
    return '\u200B' + parts.join(' ');
  };
  function paint() {
    var root = document.querySelector('app-splash');
    if (!root) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = w.nextNode())) {
      if (n.nodeValue.charCodeAt(0) === 8203 && n.parentElement) {
        var p = n.parentElement, st = p.style;
        st.color = '#F7931A'; st.fontWeight = '600'; st.letterSpacing = '.5px';
        if (!document.getElementById('thos-online-css')) {
          var cs = document.createElement('style');
          cs.id = 'thos-online-css';
          cs.textContent = '.thos-dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:#22c55e;margin:0 9px 1px 9px;vertical-align:middle}';
          document.head.appendChild(cs);
        }
        if (!p.querySelector('.thos-dot')) {
          var a = document.createElement('span'); a.className = 'thos-on'; a.textContent = 'Online';
          var d = document.createElement('span'); d.className = 'thos-dot';
          p.insertBefore(a, n); p.insertBefore(d, n);
        }
        p.style.setProperty('display', 'none', 'important');
        return;
      }
    }
  }
  setInterval(paint, 1000);
  var praf = false;
  new MutationObserver(function () {
    if (praf) return;
    praf = true;
    requestAnimationFrame(function () { praf = false; paint(); });
  }).observe(document.body, { childList: true, subtree: true });
  paint();
})();

(function () {
  window.__thosUpCell = function (start, orig) {
    var t = new Date(start).getTime();
    if (isNaN(t)) return orig;
    var sec = Math.max(0, Math.floor((Date.now() - t) / 1000));
    var dd = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), mm = Math.floor(sec % 3600 / 60);
    var pp = [];
    if (dd) pp.push(dd + (dd === 1 ? ' Tag' : ' Tage'));
    if (dd || hh) pp.push(hh + (hh === 1 ? ' Stunde' : ' Stunden'));
    pp.push(mm + (mm === 1 ? ' Minute' : ' Minuten'));
    return pp.join(' ');
  };
  var RE = /^(\d+ Tage? )?(\d+ Stunden? )?\d+ Minuten?$/;
  function paintCells() {
    var cells = document.querySelectorAll('td');
    for (var i = 0; i < cells.length; i++) {
      var td = cells[i];
      if (RE.test((td.textContent || '').trim())) {
        var st = td.style;
        if (st.color !== 'rgb(247, 147, 26)') { st.color = '#F7931A'; st.fontWeight = '600'; st.letterSpacing = '.5px'; }
      }
    }
  }
  setInterval(paintCells, 1000);
  var craf = false;
  new MutationObserver(function () {
    if (craf) return;
    craf = true;
    requestAnimationFrame(function () { craf = false; paintCells(); });
  }).observe(document.body, { childList: true, subtree: true });
  paintCells();
})();

(function () {
  var HIDE = true;
  var UURL = window.__thosS + '/uptimes.json';
  var umap = {}, hidden = {};
  window.__thosUpChainV = 1;
  function load(o) {
    var mm = {}, hh = {};
    for (var sid in o) {
      var e = o[sid];
      mm[Math.floor(e.start / 1000)] = e.chain;
      if (e.hide) hh[sid] = 1;
    }
    umap = mm; hidden = hh;
  }
  try { var cc = localStorage.getItem('thos-upmap'); if (cc) load(JSON.parse(cc)); } catch (e) {}
  function fetchMap() {
    fetch(UURL, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (o) {
      if (o && !o.error) { load(o); try { localStorage.setItem('thos-upmap', JSON.stringify(o)); } catch (e) {} }
    }).catch(function () {});
  }
  fetchMap();
  setInterval(fetchMap, 5000);
  window.__thosUpCell = function (start, orig) {
    var t0 = new Date(start).getTime();
    if (isNaN(t0)) return orig;
    var t = umap[Math.floor(t0 / 1000)] || t0;
    var sec = Math.max(0, Math.floor((Date.now() - t) / 1000));
    var dd = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), mi = Math.floor(sec % 3600 / 60);
    var pp = [];
    if (dd) pp.push(dd + (dd === 1 ? ' Tag' : ' Tage'));
    if (dd || hh) pp.push(hh + (hh === 1 ? ' Stunde' : ' Stunden'));
    pp.push(mi + (mi === 1 ? ' Minute' : ' Minuten'));
    return pp.join(' ');
  };
  var RE = /^(\d+ Tage? )?(\d+ Stunden? )?\d+ Minuten?$/;
  function paintCells() {
    var cells = document.querySelectorAll('td');
    for (var i = 0; i < cells.length; i++) {
      var td = cells[i], txt = (td.textContent || '').trim();
      if (RE.test(txt)) {
        var wr = td.closest('tr'), wf = wr && wr.querySelector('td');
        if (wf && wf !== td && !wf.classList.contains('thos-wdot')) {
          wf.classList.add('thos-wdot');
          if (!document.getElementById('thos-wdot-css')) {
            var wc = document.createElement('style');
            wc.id = 'thos-wdot-css';
            wc.textContent = '.thos-wdot::before{content:"";display:inline-block;width:9px;height:9px;border-radius:50%;background:#22c55e;margin-right:8px;vertical-align:middle}';
            document.head.appendChild(wc);
          }
        }
        var st = td.style;
        if (st.color !== 'rgb(247, 147, 26)') { st.color = '#F7931A'; st.fontWeight = '600'; st.letterSpacing = '.5px'; }
      } else if (HIDE && /^[0-9a-f]{8}$/.test(txt) && hidden[txt]) {
        var tr = td.closest('tr');
        if (tr && tr.style.display !== 'none') tr.style.display = 'none';
      }
    }
  }
  setInterval(paintCells, 1000);
  var kraf = false;
  new MutationObserver(function () {
    if (kraf) return;
    kraf = true;
    requestAnimationFrame(function () { kraf = false; paintCells(); });
  }).observe(document.body, { childList: true, subtree: true });
  paintCells();
})();

(function () {
  function gray() {
    if (!document.querySelector('[data-thos-box="work"]')) return;
    var cs = document.querySelectorAll('p-chart');
    for (var i = 0; i < cs.length; i++) {
      var el = cs[i];
      if (el.dataset.thosGray) continue;
      el.dataset.thosGray = '1';
      var card = el.closest('.card');
      if (card) card.style.backgroundImage = 'linear-gradient(rgba(0,0,0,.30),rgba(0,0,0,.30))';
    }
  }
  setInterval(gray, 1000);
  var graf = false;
  new MutationObserver(function () {
    if (graf) return;
    graf = true;
    requestAnimationFrame(function () { graf = false; gray(); });
  }).observe(document.body, { childList: true, subtree: true });
  gray();
})();

(function () {
  if (document.getElementById('thos-cards')) return;
  var st = document.createElement('style');
  st.id = 'thos-cards';
  st.textContent = '.card{background-image:linear-gradient(rgba(0,0,0,.30),rgba(0,0,0,.30)) !important}';
  document.head.appendChild(st);
})();

(function () {
  if (document.getElementById('thos-tabellen')) return;
  var st = document.createElement('style');
  st.id = 'thos-tabellen';
  st.textContent =
    '.p-datatable,.p-datatable .p-datatable-wrapper,.p-datatable .p-datatable-header,' +
    '.p-datatable .p-datatable-thead>tr>th,.p-datatable .p-datatable-tbody>tr,' +
    '.p-datatable .p-datatable-tbody>tr>td,.p-datatable .p-datatable-tfoot>tr>td{background:transparent !important}' +
    '.p-datatable .p-datatable-tbody>tr:hover{background:rgba(128,128,128,.15) !important}';
  document.head.appendChild(st);
  function tabs() {
    var ts = document.querySelectorAll('p-table');
    for (var i = 0; i < ts.length; i++) {
      var t = ts[i];
      if (t.dataset.thosTab) continue;
      t.dataset.thosTab = '1';
      if (!t.closest('.card')) {
        t.style.display = 'block';
        t.style.backgroundImage = 'linear-gradient(rgba(0,0,0,.30),rgba(0,0,0,.30))';
        t.style.borderRadius = '6px';
      }
    }
  }
  setInterval(tabs, 1000);
  var traf = false;
  new MutationObserver(function () {
    if (traf) return;
    traf = true;
    requestAnimationFrame(function () { traf = false; tabs(); });
  }).observe(document.body, { childList: true, subtree: true });
  tabs();
})();

(function () {
  var SURL = window.__thosS + '/uptimes.json';
  var sd = {};
  try { var cc = localStorage.getItem('thos-sdata'); if (cc) sd = JSON.parse(cc) || {}; } catch (e) {}
  function loadSd() {
    fetch(SURL, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (o) {
      if (o && !o.error) { sd = o; try { localStorage.setItem('thos-sdata', JSON.stringify(o)); } catch (e) {} }
    }).catch(function () {});
  }
  loadSd();
  setInterval(loadSd, 5000);
  window.__thosHr = function (hr, sid, start) {
    var d = sd[sid];
    if (d && d.hrb > 0 && !(hr >= d.hrb)) {
      var t0 = new Date(start).getTime();
      if (!isNaN(t0) && Date.now() - t0 < 600000) return d.hrb;
    }
    return hr;
  };
  window.__thosBest = function (b, sid) {
    var d = sd[sid];
    return d && d.best > b ? d.best : b;
  };
})();

(function () {
  var ADDR = 'bc1DEINE_BITCOIN_ADRESSE';
  var MURL = window.__thosS + '/hscores.json';
  var md = null;
  var U = [[1e18, 'E'], [1e15, 'P'], [1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k']];
  function num(v, suf) {
    for (var i = 0; i < U.length; i++) {
      if (v >= U[i][0]) return (v / U[i][0]).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + U[i][1] + suf;
    }
    return Math.round(v).toLocaleString('de-DE') + (suf ? ' ' + suf : "");
  }
  function esc(x) {
    return String(x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function up(ms) {
    var sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    var dd = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), mm = Math.floor(sec % 3600 / 60);
    return (dd ? dd + ' Tg ' : "") + hh + ' Std ' + mm + ' Min';
  }
  function ago(ms) {
    var sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    var dd = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), mm = Math.floor(sec % 3600 / 60);
    if (dd) return 'vor ' + dd + ' Tg ' + hh + ' Std';
    if (hh) return 'vor ' + hh + ' Std ' + mm + ' Min';
    return 'vor ' + mm + ' Min';
  }
  function hideOS2() {
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n, hits = [];
    while ((n = w.nextNode())) {
      if (n.nodeValue.indexOf('Open Source Software & Hardware') >= 0) hits.push(n);
    }
    hits.forEach(function (x) {
      var p = x.parentElement;
      if (p && p.style.display !== 'none') p.style.display = 'none';
    });
  }
  function loadM() {
    fetch(MURL, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && Array.isArray(j.miners)) { md = j.miners; nice(); } })
      .catch(function () {});
  }
  function nice() {
    var root = document.querySelector('app-splash');
    hideOS2();
    if (!root || !md) return;
    var hs = root.querySelectorAll('h4'), h = null, i;
    for (i = 0; i < hs.length; i++) {
      if (/^\s*High Scores\s*$/i.test(hs[i].textContent)) { h = hs[i]; break; }
    }
    if (!h) return;
    var card = h.closest('.card') || h.parentElement;
    var t = card.querySelector('p-table');
    var box = document.getElementById('thos-hs');
    if (!box || !box.isConnected) {
      box = document.createElement('div');
      box.id = 'thos-hs';
      if (t) t.parentNode.insertBefore(box, t.nextSibling); else card.appendChild(box);
    }
    if (t && t.style.display !== 'none') t.style.display = 'none';
    var key = JSON.stringify(md) + ':' + Math.floor(Date.now() / 60000);
    if (box.getAttribute('data-key') === key) return;
    box.setAttribute('data-key', key);
    var cnt = {}, seen = {};
    md.forEach(function (m) { cnt[m.ua] = (cnt[m.ua] || 0) + 1; });
    var order = md.slice().sort(function (a, b) { return a.start - b.start; });
    order.forEach(function (m) { seen[m.ua] = (seen[m.ua] || 0) + 1; m.label = m.ua; /* thos-nonum */ });
    var sec = 'color:var(--text-color-secondary)';
    var cols = ['#ffd633', '#cbd5e1', '#d97706'];
    var html = "";
    if (!md.length) html = '<div style="' + sec + '">Keine Miner online</div>';
    md.slice(0, 10).forEach(function (m, k) {
      var bg = k < 3 ? cols[k] : 'rgba(128,128,128,.3)';
      var fg = k < 3 ? '#1f2937' : 'var(--text-color)';
      var ap = "";
      html += '<div style="display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:12px;padding:10px 12px;border-bottom:1px solid var(--surface-border);margin-bottom:0' + (m.offline ? ';opacity:.55' : '') + '">' +
        '<div style="display:flex;align-items:center;gap:12px;min-width:0">' +
        '<div style="min-width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;background:' + bg + ';color:' + fg + '">' + (k + 1) + '</div>' +
        '<div style="min-width:0"><div style="font-weight:600;font-size:15px">' + esc(m.label) + '</div>' +
        '<div style="font-size:12px;' + sec + '">' + (m.offline ? 'offline | zuletzt ' + ago(m.last) : num(+m.hr || 0, 'H/s') + ' | Uptime ' + up(m.start)) + '</div></div></div>' +
        '<div style="text-align:center"><div style="font-weight:600;font-size:16px">' + num(+m.best || 0, "") + '</div>' +
        '<div style="font-size:12px;' + sec + '">Beste Difficulty</div></div>' +
        '<div style="text-align:right"><div style="font-weight:600;font-size:14px">' + (m.bt ? ap + ago(m.bt) : '-') + '</div>' +
        '<div style="font-size:12px;' + sec + '">Bester Share</div></div></div>';
    });
    box.innerHTML = html;
  }
  loadM();
  setInterval(loadM, 10000);
  setInterval(nice, 1000);
  var hraf = false;
  new MutationObserver(function () {
    if (hraf) return;
    hraf = true;
    requestAnimationFrame(function () { hraf = false; nice(); });
  }).observe(document.body, { childList: true, subtree: true });
})();

(function () {
  var devs = null;
  var U = [[1e18, 'E'], [1e15, 'P'], [1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k']];
  function num(v, suf) {
    for (var i = 0; i < U.length; i++) {
      if (v >= U[i][0]) return (v / U[i][0]).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + U[i][1] + suf;
    }
    return Math.round(v).toLocaleString('de-DE') + (suf ? ' ' + suf : "");
  }
  function esc(x) {
    return String(x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function loadDevs() {
    fetch('/api/info', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && Array.isArray(j.userAgents)) { devs = j.userAgents; nice(); } })
      .catch(function () {});
  }
  function hideOS() {
    var root = document.querySelector('app-splash');
    if (!root) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), n, hits = [];
    while ((n = w.nextNode())) {
      if (n.nodeValue.indexOf('Open Source Software & Hardware') >= 0) hits.push(n);
    }
    hits.forEach(function (x) {
      var p = x.parentElement;
      if (p && p.style.display !== 'none') p.style.display = 'none';
    });
  }
  function nice() {
    var root = document.querySelector('app-splash');
    if (!root || !devs) return;
    var tabs = root.querySelectorAll('p-table'), t = null, i;
    for (i = 0; i < tabs.length; i++) {
      if (/Currently Working/i.test(tabs[i].textContent)) { t = tabs[i]; break; }
    }
    if (!t) return;
    return;
    var box = document.getElementById('thos-devs');
    if (!box || !box.isConnected) {
      box = document.createElement('div');
      box.id = 'thos-devs';
      t.parentNode.insertBefore(box, t.nextSibling);
    }
    if (t.style.display !== 'none') t.style.display = 'none';
    var list = devs.slice().sort(function (a, b) { return (+b.totalHashRate || 0) - (+a.totalHashRate || 0); });
    var key = JSON.stringify(list);
    if (box.getAttribute('data-key') === key) return;
    box.setAttribute('data-key', key);
    var total = 0, cnt = 0;
    list.forEach(function (x) { total += +x.totalHashRate || 0; cnt += +x.count || 0; });
    var sec = 'color:var(--text-color-secondary)';
    var html = '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:.75rem;font-size:13px;' + sec + '">' +
      '<span>' + cnt + (cnt === 1 ? ' Gerät' : ' Geräte') + ' online</span><span>Gesamt ' + num(total, 'H/s') + '</span></div>';
    if (!list.length) html += '<div style="' + sec + '">Keine Geräte online</div>';
    list.forEach(function (x) {
      var hr = +x.totalHashRate || 0, share = total > 0 ? hr / total * 100 : 0;
      html += '<div style="padding:10px 12px;border-radius:8px;background:transparent;margin-bottom:8px">' +
        '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px">' +
        '<div><span style="font-weight:600;font-size:15px">' + esc(x.userAgent) + '</span> ' +
        '<span style="font-size:12px;padding:1px 8px;border-radius:10px;background:rgba(128,128,128,.25);color:var(--text-color);font-weight:600">' + (+x.count || 0) + ' online</span></div>' +
        '<div style="font-weight:600;font-size:15px">' + num(hr, 'H/s') + '</div></div>' +
        '<div style="height:6px;border-radius:3px;background:rgba(128,128,128,.2);margin-top:8px">' +
        '<div style="height:6px;border-radius:3px;width:' + Math.max(1, share).toFixed(1) + '%;background:var(--text-color)"></div></div>' +
        '<div style="display:flex;justify-content:space-between;font-size:12px;margin-top:4px;' + sec + '">' +
        '<span>Anteil ' + share.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %</span>' +
        '<span>Beste Difficulty ' + num(+x.bestDifficulty || 0, "") + '</span></div></div>';
    });
    box.innerHTML = html;
  }
  loadDevs();
  setInterval(loadDevs, 10000);
  setInterval(function () { hideOS(); nice(); }, 1000);
  var draf = false;
  new MutationObserver(function () {
    if (draf) return;
    draf = true;
    requestAnimationFrame(function () { draf = false; hideOS(); nice(); });
  }).observe(document.body, { childList: true, subtree: true });
  hideOS();
})();

(function () {
  if (document.getElementById('thos-plain')) return;
  var st = document.createElement('style');
  st.id = 'thos-plain';
  st.textContent = '[data-thos-plain] i{display:none !important}' +
    '[data-thos-plain] th,[data-thos-plain] th *,[data-thos-plain] td,[data-thos-plain] td *{color:var(--text-color) !important}';
  document.head.appendChild(st);
  function mark() {
    var root = document.querySelector('app-splash');
    if (!root) return;
    var tabs = root.querySelectorAll('p-table');
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      if (/Currently Working/i.test(t.textContent)) {
        if (!t.hasAttribute('data-thos-plain')) t.setAttribute('data-thos-plain', '1');
        if (t.style.display === 'none') t.style.display = "";
        var b = document.getElementById('thos-devs');
        if (b) b.remove();
      }
    }
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), n, hits = [];
    while ((n = w.nextNode())) {
      if (n.nodeValue.indexOf('Open Source Software & Hardware') >= 0) hits.push(n);
    }
    hits.forEach(function (x) {
      var p = x.parentElement;
      if (p && p.style.display !== 'none') p.style.display = 'none';
    });
  }
  setInterval(mark, 1000);
  var praf = false;
  new MutationObserver(function () {
    if (praf) return;
    praf = true;
    requestAnimationFrame(function () { praf = false; mark(); });
  }).observe(document.body, { childList: true, subtree: true });
  mark();
})();

(function () {
  var ADDR = 'bc1DEINE_BITCOIN_ADRESSE';
  var URLD = window.__thosS + '/miners.json';
  var mb = {};
  try { var cc = localStorage.getItem('thos-devbest'); if (cc) mb = JSON.parse(cc) || {}; } catch (e) {}
  function loadD() {
    fetch(URLD, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && Array.isArray(j.miners)) {
          var o = {};
          j.miners.forEach(function (x) { var cv = x.cur != null ? x.cur : x.best; if (!(o[x.ua] >= cv)) o[x.ua] = cv; });
          mb = o;
          try { localStorage.setItem('thos-devbest', JSON.stringify(o)); } catch (e) {}
        }
      })
      .catch(function () {});
  }
  loadD();
  setInterval(loadD, 10000);
  window.__thosDevBest = function (b, ua) {
    var v = mb[ua];
    return v > b ? v : b;
  };
})();

(function () {
  var lastIn = null, lastOut = null;
  function eff(w) {
    var f = window.__thosHr || function (a) { return a; };
    return +f(w.hashRate, w.sessionId, w.startTime) || 0;
  }
  window.__thosSortW = function (ws) {
    if (!Array.isArray(ws)) return ws;
    if (ws === lastIn) return lastOut;
    var tot = {};
    ws.forEach(function (w) { tot[w.name] = (tot[w.name] || 0) + eff(w); });
    var out = ws.slice().sort(function (a, b) {
      if (a.name !== b.name) return (tot[b.name] - tot[a.name]) || (a.name < b.name ? -1 : 1);
      return eff(b) - eff(a);
    });
    lastIn = ws;
    lastOut = out;
    return out;
  };
})();

/* thos-blocks: Difficulty-Spalte bei Found Blocks */
(function () {
  var URL = window.__thosS + '/blocks.json';
  var map = {}, raf = false;
  var U = [[1e18, 'E'], [1e15, 'P'], [1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k']];
  function fmtD(x) {
    for (var i = 0; i < U.length; i++) {
      if (x >= U[i][0]) return (x / U[i][0]).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + U[i][1];
    }
    return x.toLocaleString('de-DE', { maximumFractionDigits: 2 });
  }
  function apply() {
    document.querySelectorAll('table').forEach(function (tb) {
      var hr = tb.querySelector('thead tr');
      if (!hr) return;
      var txt = [].map.call(hr.querySelectorAll('th:not([data-thos-bd])'), function (t) { return t.textContent.trim(); });
      if (txt[0] !== 'Height' || txt.indexOf('Worker') < 0 || txt.indexOf('Session') < 0) return;
      if (!hr.querySelector('th[data-thos-bd]')) {
        var th = document.createElement('th');
        th.setAttribute('data-thos-bd', '1');
        th.textContent = 'Difficulty';
        hr.appendChild(th);
      }
      tb.querySelectorAll('tbody tr').forEach(function (tr) {
        var first = tr.children[0];
        if (!first) return;
        var h = first.textContent.trim().replace(/[.,\s]/g, '');
        if (!/^\d+$/.test(h)) return;
        var td = tr.querySelector('td[data-thos-bd]');
        if (!td) {
          td = document.createElement('td');
          td.setAttribute('data-thos-bd', '1');
          tr.appendChild(td);
        }
        var v = map[h], t = '-', tt = '';
        if (v && v.d) {
          t = (v.approx ? '~' : '') + fmtD(v.d);
          tt = Math.round(v.d).toLocaleString('de-DE');
        }
        if (td.textContent !== t) td.textContent = t;
        if (td.title !== tt) td.title = tt;
      });
    });
  }
  function load() {
    fetch(URL, { cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.blocks) { map = d.blocks; apply(); } })
      .catch(function () {});
  }
  new MutationObserver(function () {
    if (raf) return;
    raf = true;
    requestAnimationFrame(function () { raf = false; apply(); });
  }).observe(document.body, { childList: true, subtree: true });
  load();
  setInterval(load, 30000);
})();

/* thos-menu: schmale Menueleiste */
(function () {
  if (document.getElementById('thos-menu')) return;
  var st = document.createElement('style');
  st.id = 'thos-menu';
  st.textContent =
    '@media (min-width: 992px){' +
    '.layout-wrapper.layout-static:not(.layout-static-inactive) .layout-sidebar{width:170px !important;height:auto !important;max-height:calc(100vh - 9rem);padding:.25rem .5rem !important}' +
    '.layout-wrapper.layout-static:not(.layout-static-inactive) .layout-main-container{margin-left:190px !important}' +
    '.layout-sidebar .layout-menu ul a{padding:.4rem .6rem !important;font-size:.9rem}' +
    '.layout-sidebar .layout-menu .layout-root-menuitem>.layout-menuitem-root-text{margin:.4rem 0 .2rem !important;font-size:.75rem}' +
    '}';
  document.head.appendChild(st);
})();

/* thos-startbreite: Startseite so breit wie die Miner-Seite */
(function () {
  if (document.getElementById('thos-startbreite')) return;
  var st = document.createElement('style');
  st.id = 'thos-startbreite';
  st.textContent =
    '@media (min-width: 992px){' +
    'app-splash .main{margin-left:auto !important;margin-right:auto !important;padding-left:0 !important;padding-right:0 !important;max-width:1000px !important;width:100%}' +
    '}';
  document.head.appendChild(st);
})();

/* thos-tagesbest: Tages-Best-Difficulty unter Your Best Difficulty */
(function () {
  var URL = window.__thosS + '/best.json?days=2';
  var pts = null;
  try { var cj = localStorage.getItem('thos-daybest'); if (cj) pts = JSON.parse(cj); } catch (e) {}
  var U = [[1e18, 'E'], [1e15, 'P'], [1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k']];
  function fmtB(x) {
    for (var i = 0; i < U.length; i++) {
      if (x >= U[i][0]) return (x / U[i][0]).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + U[i][1];
    }
    return x.toLocaleString('de-DE', { maximumFractionDigits: 2 });
  }
  function dayBest() {
    if (!pts) return null;
    var m = new Date();
    m.setHours(0, 0, 0, 0);
    var t0 = m.getTime(), best = null, bt = null;
    pts.forEach(function (p) {
      if (p[0] >= t0 && p[1] > 0 && (best === null || p[1] > best)) { best = p[1]; bt = p[0]; }
    });
    return best === null ? { v: null } : { v: best, t: bt };
  }
  function findRef() {
    var all = document.querySelectorAll('div,span');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.childElementCount !== 0 || !/der Netzwerk-Difficulty/.test(el.textContent)) continue;
      if (el.closest('[data-ov-tile]') || el.closest('[data-thos-day]')) continue;
      var col = el.closest('[class*="col-"]') || el.closest('.card');
      if (col && /Best Difficulty/i.test(col.textContent) && !/Worker-Arbeit/.test(col.textContent)) return el;
    }
    return null;
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function longColor(ref) {
    var col = ref.closest('[class*="col-"]') || ref.closest('.card');
    if (!col) return null;
    var all = col.querySelectorAll('span,div');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.childElementCount !== 0 || el.closest('[data-thos-day]')) continue;
      if (/^\s*\d{1,3}(,\d{3})+\.\d{3}\s*$/.test(el.textContent)) return getComputedStyle(el).color;
    }
    return null;
  }
  function apply() {
    var d0 = document.querySelector('[data-thos-day]');
    var ref = (d0 && d0.previousElementSibling) || findRef();
    if (!ref) return;
    var d = ref.parentNode.querySelector('[data-thos-day]');
    if (!d) {
      d = document.createElement('div');
      d.setAttribute('data-thos-day', '1');
      d.style.cssText = 'margin-top:6px';
      d.innerHTML = '<div data-l1 style="font-size:13px;color:var(--text-color-secondary)"></div><div data-l2 style="font-size:13px;margin-top:2px"></div>';
      ref.parentNode.insertBefore(d, ref.nextSibling);
    }
    var l1 = d.querySelector('[data-l1]'), l2 = d.querySelector('[data-l2]');
    var r = dayBest(), t1 = '', t2 = '', tt = '';
    if (r === null) t1 = 'Heute Best Diff: ...';
    else if (r.v === null) t1 = 'Heute Best Diff: -';
    else {
      var dt = new Date(r.t);
      t1 = 'Heute Best Diff: ' + fmtB(r.v) + ' (ca. ' + dt.getHours() + ':' + pad(dt.getMinutes()) + ')';
      t2 = r.v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
      tt = 'Bester Share seit 00:00 Uhr';
    }
    if (l1.textContent !== t1) l1.textContent = t1;
    if (l2.textContent !== t2) l2.textContent = t2;
    if (d.title !== tt) d.title = tt;
    var c = longColor(ref) || 'var(--green-500,#22c55e)';
    if (l2.style.color !== c) l2.style.color = c;
  }
  function load() {
    fetch(URL, { cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.points) { pts = j.points; try { localStorage.setItem('thos-daybest', JSON.stringify(j.points)); } catch (e) {} apply(); } })
      .catch(function () {});
  }
  load();
  setInterval(load, 60000);
  setInterval(apply, 2000);
  var rafD = false;
  new MutationObserver(function () {
    if (rafD) return;
    rafD = true;
    requestAnimationFrame(function () { rafD = false; apply(); });
  }).observe(document.body, { childList: true, subtree: true });
  apply();
})();

/* thos-worker: Daten und Arbeit pro Worker (Gruppen- und Sitzungsseite) */
(function () {
  var BASE = window.__thosS + '';
  var cache = {}, inflight = {};
  function qs(a, n, id) {
    return id ? 'session=' + encodeURIComponent(id) : 'client=' + encodeURIComponent(n) + '&address=' + encodeURIComponent(a);
  }
  function ck(a, n, id) { return a + '|' + n + '|' + (id || ''); }
  function loadChart(a, n, id) {
    var k = ck(a, n, id);
    if (inflight[k]) return inflight[k];
    inflight[k] = fetch(BASE + '/wchart.json?days=3&' + qs(a, n, id), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        inflight[k] = null;
        if (Array.isArray(d)) cache[k] = { t: Date.now(), d: d };
        return cache[k] ? cache[k].d : null;
      })
      .catch(function () { inflight[k] = null; return cache[k] ? cache[k].d : null; });
    return inflight[k];
  }
  window.__thosWP = function (a, n, id) { return loadChart(a, n, id); };
  window.__thosWC = function (a, n, id) {
    var c = cache[ck(a, n, id)];
    if (!c || Date.now() - c.t > 30000) loadChart(a, n, id);
    return c ? c.d : null;
  };

  var st = document.createElement('style');
  st.textContent = 'body[data-thos-wp] [data-thos-box], body[data-thos-wp] #thos-fallback, body[data-thos-wp] #thos-overview{display:none !important}';
  document.head.appendChild(st);

  var UN = [[1e18, 'E'], [1e15, 'P'], [1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k']];
  function fmtW(x) {
    for (var i = 0; i < UN.length; i++) {
      if (x >= UN[i][0]) return (x / UN[i][0]).toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' ' + UN[i][1];
    }
    return x.toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  }
  var wd = null, wdKey = '', wt0 = 0, shownW = 0, lastLoad = 0, lastKey = '', exTxt = '', lastEx = 0;

  function ctx() {
    var kind = 'session', el = document.querySelector('app-worker');
    if (!el) { kind = 'group'; el = document.querySelector('app-worker-group'); }
    if (!el) return null;
    var seg = ((location.hash || '').replace(/^#/, '') || location.pathname).split('?')[0].split('/').filter(Boolean);
    try {
      if (kind === 'session' && seg.length >= 3) return { el: el, a: seg[seg.length - 3], n: decodeURIComponent(seg[seg.length - 2]), id: seg[seg.length - 1] };
      if (kind === 'group' && seg.length >= 2) return { el: el, a: seg[seg.length - 2], n: decodeURIComponent(seg[seg.length - 1]), id: null };
    } catch (e) {}
    return null;
  }
  function loadW(c) {
    var k = ck(c.a, c.n, c.id);
    fetch(BASE + '/wwork.json?' + qs(c.a, c.n, c.id), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && !d.error) {
          if (wdKey !== k) { shownW = 0; exTxt = ''; }
          wd = d; wdKey = k; wt0 = performance.now();
        }
      })
      .catch(function () {});
  }
  function ensureBox(c) {
    var box = c.el.querySelector('[data-thos-wbox]');
    var tiles = [].filter.call(c.el.querySelectorAll('[class*="xl:col-3"]'), function (x) { return !x.hasAttribute('data-thos-wbox'); });
    var last = tiles.length ? tiles[tiles.length - 1] : null;
    if (box) {
      if (last && (box.previousElementSibling !== last || box.parentNode !== last.parentNode)) last.parentNode.insertBefore(box, last.nextSibling);
      return box;
    }
    var grid = last ? last.parentNode : c.el.querySelector('.grid');
    if (!grid) return null;
    box = document.createElement('div');
    box.className = 'col-12 lg:col-6 xl:col-3';
    box.setAttribute('data-thos-wbox', '1');
    box.innerHTML = '<div class="card mb-0"><div class="flex justify-content-between mb-3"><div>' +
      '<span class="block text-500 font-medium mb-3">Worker-Arbeit (gesamt)</span>' +
      '<div class="text-900 font-medium text-xl" data-wv>...</div>' +
      '<div data-wex style="font-size:12px;margin-top:4px;color:var(--green-500,#22c55e)"></div>' +
      '</div></div><span class="text-500" data-ws>&nbsp;</span></div>';
    if (last) last.parentNode.insertBefore(box, last.nextSibling); else grid.insertBefore(box, grid.firstChild);
    return box;
  }
  function tick() {
    var c = ctx();
    var has = document.body.hasAttribute('data-thos-wp');
    if (!c) { if (has) document.body.removeAttribute('data-thos-wp'); return; }
    if (!has) document.body.setAttribute('data-thos-wp', '1');
    var mh = document.getElementById('thos-minerhead'), hh = document.getElementById('thos-homehead');
    if (mh && mh.isConnected && hh) hh.remove();
    var k = ck(c.a, c.n, c.id);
    if (Date.now() - lastLoad > 5000 || lastKey !== k) { lastLoad = Date.now(); lastKey = k; loadW(c); }
    var box = ensureBox(c);
    if (!box) return;
    var v = box.querySelector('[data-wv]'), ex = box.querySelector('[data-wex]'), sb = box.querySelector('[data-ws]');
    var tv = '...', te = '', ts = '\u00a0';
    if (wd && wdKey === k) {
      var sec = (performance.now() - wt0) / 1000;
      var val = wd.difficulty + (wd.rate || 0) / 4294967296 * sec;
      if (val < shownW) val = shownW;
      shownW = val;
      tv = fmtW(val);
      if (!exTxt || Date.now() - lastEx > 5000) {
        exTxt = val.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
        lastEx = Date.now();
      }
      te = exTxt;
      ts = 'Akzeptiert: ' + Math.round(wd.accepted || 0).toLocaleString('de-DE');
    }
    if (v && v.textContent !== tv) v.textContent = tv;
    if (ex && ex.textContent !== te) ex.textContent = te;
    if (sb && sb.textContent !== ts) sb.textContent = ts;
  }
  window.__thosWSel = function () { var c = ctx(); return c ? { n: c.n, id: c.id } : null; };
  setInterval(tick, 100);
  tick();
})();

/* thos-dupe: doppelte Hashrate-Kopfzeile entfernen */
(function () {
  if (window.__thosDupe) return;
  window.__thosDupe = 1;
  function fix() {
    var m = document.querySelectorAll('#thos-minerhead');
    for (var i = 1; i < m.length; i++) m[i].remove();
    var h = document.querySelectorAll('#thos-homehead');
    if (m.length) { for (var j = 0; j < h.length; j++) h[j].remove(); }
    else { for (var k = 1; k < h.length; k++) h[k].remove(); }
    var u = document.querySelectorAll('#thos-uptime');
    for (var a = 1; a < u.length; a++) u[a].remove();
    var l = document.querySelectorAll('#thos-live2');
    for (var b = 1; b < l.length; b++) l[b].remove();
  }
  new MutationObserver(function () { fix(); }).observe(document.body, { childList: true, subtree: true });
  setInterval(fix, 500);
  fix();
})();


/* thos-wrates: Durchschnittliche Hashrate pro Miner auf Worker-Seiten */
(function () {
  window.__thosRU = function () {
    var p = (location.hash || '').split('?')[0].split('/').filter(Boolean);
    var i = p.indexOf('app');
    if (i < 0) return null;
    var r = p.slice(i + 1);
    if (r.length < 2) return null;
    var b = window.__thosS + '/wrates.json?';
    if (r.length >= 3) return b + 'session=' + encodeURIComponent(decodeURIComponent(r[2]));
    return b + 'client=' + encodeURIComponent(decodeURIComponent(r[1])) + '&address=' + encodeURIComponent(decodeURIComponent(r[0]));
  };
})();


/* thos-wbest: Best Difficulty + Uptime pro Miner ueber alle Verbindungen */
(function () {
  var BASE = window.__thosS + '';
  var cur = '', wb = null, last = 0;
  function sid() {
    var p = (location.hash || '').split('?')[0].split('/').filter(Boolean);
    var i = p.indexOf('app');
    if (i < 0) return '';
    var r = p.slice(i + 1);
    return r.length >= 3 ? decodeURIComponent(r[2]) : '';
  }
  function suf(v) {
    if (!(v >= 0)) return '0';
    var s = Math.max(0, Math.floor(Math.log10(v) / 3));
    return (v / Math.pow(1000, s)).toFixed(2) + ['', 'k', 'M', 'G', 'T', 'P', 'E', 'Z', 'Y'][s];
  }
  function ago(ms) {
    var m = ms / 60000;
    if (m < 60) return m.toFixed(1) + ' minutes';
    if (m < 1440) return (m / 60).toFixed(1) + ' hours';
    return (m / 1440).toFixed(1) + ' days';
  }
  function card(label) {
    var cs = document.querySelectorAll('.card');
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (c.closest('[data-thos-box],[data-thos-wbox]')) continue;
      var sp = c.querySelector('span.block');
      if (sp && sp.textContent.trim() === label) return c;
    }
    return null;
  }
  function setT(el, txt) { if (el && el.textContent !== txt) el.textContent = txt; }
  function apply() {
    if (!wb) return;
    var b = card('Best Difficulty');
    if (b && wb.best > 0) {
      var g = b.querySelector('.text-green-500'), big = b.querySelector('.text-xl');
      var shown = g ? parseFloat(g.textContent.replace(/,/g, '')) : 0;
      if (g && big && wb.best > (shown || 0)) {
        setT(big, suf(wb.best) + ' ');
        setT(g, wb.best.toLocaleString('en-US', { maximumFractionDigits: 3 }));
      }
    }
    var u = card('Uptime');
    if (u && wb.start > 0) {
      var st = wb.start < 1e12 ? wb.start * 1000 : wb.start;
      var big2 = u.querySelector('.text-xl'), sm = u.querySelector('span.text-500:not(.block)');
      setT(big2, ago(Date.now() - st));
      setT(sm, 'Since ' + new Date(st).toLocaleString('en-US', { year: '2-digit', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
    }
  }
  function load(id) {
    fetch(BASE + '/wwork.json?session=' + encodeURIComponent(id), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (sid() !== id) return;
        wb = { best: +d.best || 0, start: +d.start || 0 };
        try { localStorage.setItem('thos-wb|' + id, JSON.stringify(wb)); } catch (e) {}
        apply();
      }).catch(function () {});
  }
  function tick() {
    var id = sid();
    if (id !== cur) {
      cur = id; wb = null; last = 0;
      if (id) { try { wb = JSON.parse(localStorage.getItem('thos-wb|' + id) || 'null'); } catch (e) {} }
    }
    if (!id) return;
    if (Date.now() - last > 10000) { last = Date.now(); load(id); }
    apply();
  }
  setInterval(tick, 250);
})();

/* thos-nav: Startseiten-Zusatzfenster beim Wechsel auf Miner-Seite sofort ausblenden */
(function () {
  if (window.__thosNav) return;
  window.__thosNav = 1;
  var st = document.createElement('style');
  st.textContent = 'body[data-thos-nav] [data-thos-box],body[data-thos-nav] #thos-fallback,body[data-thos-nav] #thos-overview,body[data-thos-nav] #thos-homehead{display:none !important}';
  document.head.appendChild(st);
  var last = null, timer = null;
  function isW() {
    var p = (location.hash || '').split('?')[0].split('/').filter(Boolean);
    var i = p.indexOf('app');
    return i >= 0 && p.length - i - 1 >= 2;
  }
  function check() {
    var w = isW();
    if (w === last) return;
    last = w;
    clearTimeout(timer);
    if (w) {
      document.body.setAttribute('data-thos-nav', '1');
      timer = setTimeout(function () { document.body.removeAttribute('data-thos-nav'); }, 900);
    } else {
      document.body.removeAttribute('data-thos-nav');
    }
  }
  window.addEventListener('hashchange', check);
  window.addEventListener('popstate', check);
  document.addEventListener('click', function () { setTimeout(check, 0); }, true);
  setInterval(check, 40);
  check();
})();

/* thos-ovbest: Best Difficulty (alle Miner) als erste Spalte im Uebersichts-Kaestchen */
(function () {
  if (window.__thosOvBest) return;
  window.__thosOvBest = 1;
  var B = window.__thosS + '';
  var best = 0, net = 0;
  try {
    var c0 = JSON.parse(localStorage.getItem('thos-ovbest') || 'null');
    if (c0) { best = +c0.best || 0; net = +c0.net || 0; }
  } catch (e) {}
  function sfx(v) {
    if (!(v > 0)) return '0';
    var s = Math.max(0, Math.floor(Math.log10(v) / 3));
    return (v / Math.pow(1000, s)).toFixed(2) + ['', 'k', 'M', 'G', 'T', 'P', 'E', 'Z', 'Y'][s];
  }
  function load() {
    fetch(B + '/miners.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      var m = 0;
      (d.miners || []).forEach(function (x) { if (+x.best > m) m = +x.best; });
      if (m > best) best = m;
      save();
    }).catch(function () {});
    fetch(B + '/hscores.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      var m = 0;
      (d.miners || []).forEach(function (x) { if (+x.best > m) m = +x.best; });
      if (m > best) { best = m; save(); }
    }).catch(function () {});
    fetch('/api/network', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      if (d && +d.difficulty > 0) { net = +d.difficulty; save(); }
    }).catch(function () {});
  }
  function save() { try { localStorage.setItem('thos-ovbest', JSON.stringify({ best: best, net: net })); } catch (e) {} }
  function draw() {
    var card = document.getElementById('thos-overview');
    if (!card || !card.firstElementChild) return;
    var grid = card.firstElementChild;
    var nt = grid.querySelector('[data-ov-tile="net"]');
    if (!nt) {
      nt = document.createElement('div');
      nt.setAttribute('data-ov-tile', 'net');
      nt.style.cssText = 'background:transparent;border-radius:8px;padding:10px 12px';
      nt.innerHTML = '<div style="font-size:12px;color:var(--text-color-secondary)">Netzwerk-Difficulty</div>' +
        '<div data-ov="net" style="font-size:18px;font-weight:600;margin-top:2px">...</div>' +
        '<div data-ov-ex="net" style="font-size:12px;margin-top:4px;color:var(--green-500,#22c55e)"></div>' +
        '<div data-ov-sub="net" style="font-size:12px;margin-top:4px;color:var(--text-color-secondary)"></div>';
      grid.insertBefore(nt, grid.firstChild);
    } else if (grid.firstChild !== nt) {
      grid.insertBefore(nt, grid.firstChild);
    }
    var t = grid.querySelector('[data-ov-tile="best"]');
    if (!t) {
      t = document.createElement('div');
      t.setAttribute('data-ov-tile', 'best');
      t.style.cssText = 'background:transparent;border-radius:8px;padding:10px 12px';
      t.innerHTML = '<div style="font-size:12px;color:var(--text-color-secondary)">Best Difficulty</div>' +
        '<div data-ov="best" style="font-size:18px;font-weight:600;margin-top:2px">...</div>' +
        '<div data-ov-ex="best" style="font-size:12px;margin-top:4px;color:var(--green-500,#22c55e)"></div>' +
        '<div data-ov-sub="best" style="font-size:12px;margin-top:4px;color:var(--text-color-secondary)"></div>';
      grid.insertBefore(t, nt.nextSibling);
    } else if (nt.nextSibling !== t) {
      grid.insertBefore(t, nt.nextSibling);
    }
    var v = best > 0 ? sfx(best) : '...';
    var ex = best > 0 ? best.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : '';
    var sub = (best > 0 && net > 0)
      ? (best / net * 100).toLocaleString('de-DE', { minimumFractionDigits: 4, maximumFractionDigits: 4 }) + ' % der Netzwerk-Difficulty haben von allen minern'
      : (best > 0 ? 'von allen minern' : '');
    var a = t.querySelector('[data-ov="best"]'), b = t.querySelector('[data-ov-ex="best"]'), s = t.querySelector('[data-ov-sub="best"]');
    if (a.textContent !== v) a.textContent = v;
    if (b.textContent !== ex) b.textContent = ex;
    if (s.textContent !== sub) s.textContent = sub;
    var nv = nt.querySelector('[data-ov="net"]'), nx = nt.querySelector('[data-ov-ex="net"]'), ns = nt.querySelector('[data-ov-sub="net"]');
    var nvv = net > 0 ? sfx(net) : '...';
    var nxx = net > 0 ? Math.round(net).toLocaleString('en-US') : '';
    var nss = net > 0 ? 'aktuelle Difficulty des Bitcoin-Netzwerks' : '';
    if (nv.textContent !== nvv) nv.textContent = nvv;
    if (nx.textContent !== nxx) nx.textContent = nxx;
    if (ns.textContent !== nss) ns.textContent = nss;
  }
  setInterval(draw, 500);
  setInterval(load, 10000);
  load();
  draw();
})();

/* thos-sessinfo: Sessions (verbundene BTC-Adressen) und Worker unter der aktuellen Hashrate (Startseite und eine Adresse) */
(function () {
  var SHOWADDR = 'bc1DEINE_BITCOIN_ADRESSE';
  var URL = window.__thosS + '/miners.json';
  var key = null, ad = null, wk = null, shown = '', last = 0, vis = null, lastv = 0;
  function mode() {
    var h = location.hash || '';
    if (!/\/app\//.test(h)) return 'home';
    var m = h.match(/^#?\/app\/([^\/?#]+)\/?(\?.*)?$/);
    try { if (m) { var d = decodeURIComponent(m[1]); return d === SHOWADDR ? 'addr' : 'o:' + d; } } catch (e) {}
    return '';
  }
  function setKey(k) {
    if (k === key) return;
    key = k; ad = null; wk = null; shown = ''; last = 0;
    try { var c0 = JSON.parse(localStorage.getItem('thos-sessinfo|' + k) || 'null'); if (c0) { ad = c0.a; wk = c0.w; } } catch (e) {}
  }
  function load(k) {
    fetch(k === 'addr' ? URL + '?address=' : URL, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (mode() !== k || !j || !Array.isArray(j.miners)) return;
      var set = {};
      j.miners.forEach(function (m) { set[m.addr] = 1; });
      ad = Object.keys(set).length;
      wk = j.miners.length;
      try { localStorage.setItem('thos-sessinfo|' + k, JSON.stringify({ a: ad, w: wk })); } catch (e) {}
      draw(k);
    }).catch(function () {});
  }
  function draw(k) {
    var box = document.getElementById('thos-sess');
    var l2 = document.getElementById('thos-live2');
    if (!k || !l2 || ad === null) { if (box) box.remove(); shown = ''; return; }
    if (!box) {
      box = document.createElement('div');
      box.id = 'thos-sess';
      box.style.cssText = 'grid-column:3;justify-self:end;text-align:right;white-space:nowrap;font-size:13px;line-height:1.5;margin-top:2px;color:var(--text-color-secondary)';
    }
    if (box.parentNode !== l2.parentNode || box.previousElementSibling !== l2) l2.parentNode.insertBefore(box, l2.nextSibling);
    var t = '<span title="Verbundene Bitcoin-Adressen">Sessions: <b>' + ad + '</b></span> | <span title="Verbundene Miner">Worker: <b>' + wk + '</b></span>';
    if (vis && k === 'addr') t += '<br><span title="Verschiedene IP-Adressen, die die Seite besucht haben">Besuche: <b>' + Number(vis.h24).toLocaleString('de-DE') + '</b> (24 h) | <b>' + Number(vis.total).toLocaleString('de-DE') + '</b> gesamt</span>';
    if (t !== shown) { box.innerHTML = t; shown = t; }
  }
  function tick() {
    var k = mode();
    if (!k) {
      var b = document.getElementById('thos-sess');
      if (b) b.remove();
      key = null; shown = '';
      return;
    }
    setKey(k);
    if (Date.now() - last > 5000) { last = Date.now(); load(k); }
    if (Date.now() - lastv > 60000) {
      lastv = Date.now();
      fetch('/assets/visitors.json?x=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
        if (j && typeof j.h24 === 'number') { vis = j; draw(mode()); }
      }).catch(function () {});
    }
    draw(k);
  }
  setInterval(tick, 1000);
  tick();
})();

/* thos-visitor: zaehlt Besucher ueber eine zufaellige Kennung im Browser (kein Cookie, keine IP gespeichert) */
(function () {
  try {
    if (/[?&]nocount=1/.test(location.search)) localStorage.setItem('thos-own', '1');
    if (localStorage.getItem('thos-own') === '1') return;
    var id = localStorage.getItem('thos-vid');
    if (!id) {
      id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
      localStorage.setItem('thos-vid', id);
    }
    var ping = function () {
      fetch('/assets/visitors.json?vid=' + encodeURIComponent(id) + '&x=' + Date.now(), { cache: 'no-store' }).catch(function () {});
    };
    ping();
    setInterval(ping, 600000);
  } catch (e) {}
})();

/* thos-donate: Donate-Karte mit eigener BTC-Adresse und QR-Code */
(function () {
  var ADDR = 'bc1DEINE_SPENDEN_ADRESSE';
  var QR = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 37 37\" shape-rendering=\"crispEdges\"><rect width=\"37\" height=\"37\" fill=\"#fff\"/><path d=\"M4 4h7v1h-7zM12 4h1v1h-1zM14 4h1v1h-1zM16 4h3v1h-3zM21 4h4v1h-4zM26 4h7v1h-7zM4 5h1v1h-1zM10 5h1v1h-1zM13 5h4v1h-4zM18 5h1v1h-1zM21 5h2v1h-2zM26 5h1v1h-1zM32 5h1v1h-1zM4 6h1v1h-1zM6 6h3v1h-3zM10 6h1v1h-1zM12 6h3v1h-3zM17 6h1v1h-1zM19 6h2v1h-2zM22 6h2v1h-2zM26 6h1v1h-1zM28 6h3v1h-3zM32 6h1v1h-1zM4 7h1v1h-1zM6 7h3v1h-3zM10 7h1v1h-1zM12 7h3v1h-3zM16 7h6v1h-6zM23 7h2v1h-2zM26 7h1v1h-1zM28 7h3v1h-3zM32 7h1v1h-1zM4 8h1v1h-1zM6 8h3v1h-3zM10 8h1v1h-1zM12 8h1v1h-1zM15 8h2v1h-2zM19 8h1v1h-1zM21 8h3v1h-3zM26 8h1v1h-1zM28 8h3v1h-3zM32 8h1v1h-1zM4 9h1v1h-1zM10 9h1v1h-1zM14 9h2v1h-2zM22 9h2v1h-2zM26 9h1v1h-1zM32 9h1v1h-1zM4 10h7v1h-7zM12 10h1v1h-1zM14 10h1v1h-1zM16 10h1v1h-1zM18 10h1v1h-1zM20 10h1v1h-1zM22 10h1v1h-1zM24 10h1v1h-1zM26 10h7v1h-7zM14 11h1v1h-1zM16 11h1v1h-1zM18 11h1v1h-1zM20 11h2v1h-2zM23 11h2v1h-2zM4 12h4v1h-4zM10 12h1v1h-1zM12 12h1v1h-1zM14 12h3v1h-3zM18 12h1v1h-1zM21 12h1v1h-1zM23 12h3v1h-3zM28 12h3v1h-3zM32 12h1v1h-1zM6 13h4v1h-4zM11 13h1v1h-1zM14 13h1v1h-1zM16 13h3v1h-3zM20 13h1v1h-1zM23 13h1v1h-1zM26 13h3v1h-3zM32 13h1v1h-1zM10 14h1v1h-1zM13 14h4v1h-4zM18 14h1v1h-1zM20 14h3v1h-3zM24 14h1v1h-1zM29 14h3v1h-3zM4 15h2v1h-2zM8 15h2v1h-2zM11 15h4v1h-4zM17 15h2v1h-2zM20 15h1v1h-1zM22 15h5v1h-5zM28 15h2v1h-2zM31 15h2v1h-2zM4 16h3v1h-3zM8 16h1v1h-1zM10 16h1v1h-1zM13 16h2v1h-2zM16 16h2v1h-2zM20 16h2v1h-2zM25 16h1v1h-1zM27 16h1v1h-1zM29 16h3v1h-3zM4 17h1v1h-1zM7 17h1v1h-1zM12 17h1v1h-1zM15 17h2v1h-2zM19 17h1v1h-1zM22 17h2v1h-2zM25 17h2v1h-2zM30 17h3v1h-3zM7 18h1v1h-1zM9 18h2v1h-2zM12 18h1v1h-1zM15 18h1v1h-1zM20 18h2v1h-2zM23 18h2v1h-2zM26 18h1v1h-1zM28 18h1v1h-1zM30 18h1v1h-1zM32 18h1v1h-1zM5 19h1v1h-1zM9 19h1v1h-1zM13 19h3v1h-3zM20 19h1v1h-1zM22 19h1v1h-1zM25 19h2v1h-2zM32 19h1v1h-1zM7 20h1v1h-1zM10 20h1v1h-1zM12 20h2v1h-2zM16 20h3v1h-3zM24 20h2v1h-2zM28 20h2v1h-2zM5 21h1v1h-1zM7 21h2v1h-2zM12 21h1v1h-1zM17 21h3v1h-3zM21 21h2v1h-2zM24 21h1v1h-1zM27 21h1v1h-1zM4 22h1v1h-1zM8 22h3v1h-3zM12 22h2v1h-2zM17 22h4v1h-4zM22 22h1v1h-1zM24 22h1v1h-1zM28 22h1v1h-1zM6 23h4v1h-4zM11 23h1v1h-1zM14 23h2v1h-2zM18 23h1v1h-1zM20 23h2v1h-2zM24 23h7v1h-7zM32 23h1v1h-1zM4 24h2v1h-2zM7 24h4v1h-4zM14 24h1v1h-1zM19 24h3v1h-3zM24 24h7v1h-7zM32 24h1v1h-1zM12 25h1v1h-1zM14 25h1v1h-1zM18 25h1v1h-1zM20 25h1v1h-1zM23 25h2v1h-2zM28 25h2v1h-2zM31 25h2v1h-2zM4 26h7v1h-7zM14 26h1v1h-1zM20 26h1v1h-1zM22 26h3v1h-3zM26 26h1v1h-1zM28 26h4v1h-4zM4 27h1v1h-1zM10 27h1v1h-1zM13 27h1v1h-1zM15 27h3v1h-3zM19 27h1v1h-1zM22 27h1v1h-1zM24 27h1v1h-1zM28 27h2v1h-2zM4 28h1v1h-1zM6 28h3v1h-3zM10 28h1v1h-1zM14 28h2v1h-2zM19 28h3v1h-3zM24 28h9v1h-9zM4 29h1v1h-1zM6 29h3v1h-3zM10 29h1v1h-1zM12 29h1v1h-1zM14 29h2v1h-2zM17 29h3v1h-3zM21 29h1v1h-1zM23 29h3v1h-3zM28 29h3v1h-3zM32 29h1v1h-1zM4 30h1v1h-1zM6 30h3v1h-3zM10 30h1v1h-1zM12 30h2v1h-2zM16 30h1v1h-1zM18 30h1v1h-1zM21 30h2v1h-2zM25 30h1v1h-1zM27 30h1v1h-1zM29 30h2v1h-2zM32 30h1v1h-1zM4 31h1v1h-1zM10 31h1v1h-1zM12 31h2v1h-2zM16 31h2v1h-2zM19 31h1v1h-1zM22 31h4v1h-4zM28 31h1v1h-1zM31 31h1v1h-1zM4 32h7v1h-7zM12 32h1v1h-1zM14 32h2v1h-2zM22 32h1v1h-1zM24 32h2v1h-2zM29 32h1v1h-1zM31 32h1v1h-1z\" fill=\"#000\"/></svg>";
  function copy(btn) {
    var done = function () { var o = btn.textContent; btn.textContent = 'Kopiert \u2713'; setTimeout(function () { btn.textContent = o; }, 1500); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(ADDR).then(done, function () {}); return; }
    } catch (e) {}
    var t = document.createElement('textarea');
    t.value = ADDR; document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    t.remove();
  }
  function fix() {
    var h = [].filter.call(document.querySelectorAll('h3'), function (n) { return n.textContent.trim() === 'Donate'; })[0];
    if (!h) return;
    var box = h.parentElement && h.parentElement.parentElement;
    if (!box || box.getAttribute('data-thos-donate')) return;
    box.setAttribute('data-thos-donate', '1');
    box.style.setProperty('display', 'block', 'important');
    box.innerHTML = '<div style="text-align:center;padding:.5rem 0">' +
      '<h3 style="margin:0 0 .25rem">Donate</h3>' +
      '<div style="margin:0 0 .5rem;font-weight:600">SoloMiningNode Germany</div>' +
      '<p style="margin:0 0 1rem;opacity:.8">Gef\u00e4llt dir das Projekt? Unterst\u00fctze es mit einer Spende.</p>' +
      '<div style="display:inline-block;width:180px;height:180px;border-radius:8px;overflow:hidden;background:#fff">' + QR + '</div>' +
      '<div style="margin-top:.75rem;font-family:monospace;font-size:13px;word-break:break-all">' + ADDR + '</div>' +
      '<button type="button" data-thos-copy="1" style="margin-top:.75rem;padding:.4rem 1rem;border-radius:6px;border:1px solid var(--surface-border,#555);background:transparent;color:inherit;cursor:pointer">Adresse kopieren</button>' +
      '</div>';
    var b = box.querySelector('[data-thos-copy]');
    if (b) b.addEventListener('click', function () { copy(b); });
  }
  setInterval(fix, 1000);
  fix();
})();

/* thos-donatebar: schmale Donate-Leiste am unteren Rand (haengt direkt am body) */
(function () {
  try {
    var ADDR = 'bc1DEINE_SPENDEN_ADRESSE';
    var bar = document.createElement('div');
    bar.id = 'thos-donatebar';
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:50;padding:.4rem .75rem;text-align:center;font-size:13px;line-height:1.4;' +
      'background:rgba(20,30,45,.96);border-top:1px solid rgba(255,255,255,.15);color:rgba(255,255,255,.87)';
    bar.innerHTML = '<b>Donate</b> \u00b7 SoloMiningNode Germany \u00b7 <span style="font-family:monospace;word-break:break-all;user-select:all">' + ADDR + '</span> <button type="button" data-thos-bcopy="1" style="margin-left:.5rem;padding:.15rem .7rem;border-radius:6px;border:1px solid rgba(255,255,255,.35);background:transparent;color:inherit;cursor:pointer;font-size:13px">Kopieren</button>';
    var cb = bar.querySelector('[data-thos-bcopy]');
    if (cb) cb.addEventListener('click', function () {
      var done = function () { var o = cb.textContent; cb.textContent = 'Kopiert \u2713'; setTimeout(function () { cb.textContent = o; }, 1500); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(ADDR).then(done, function () {}); return; }
      } catch (e) {}
      var t = document.createElement('textarea');
      t.value = ADDR; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); done(); } catch (e) {}
      t.remove();
    });
    function pad() { document.body.style.paddingBottom = bar.offsetHeight + 'px'; }
    function add() {
      if (!document.body || document.getElementById('thos-donatebar')) return;
      document.body.appendChild(bar);
      pad();
    }
    if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
    window.addEventListener('resize', pad);
    setInterval(add, 2000);
  } catch (e) {}
})();




/* thos-no14: blendet die Kachel 14 Tage in der Karte Durchschnittliche Hashrate aus */
(function () {
  function hide() {
    var card = document.getElementById('thos-rates');
    var roots = card ? [card] : [].filter.call(document.querySelectorAll('.card'), function (c) {
      var h = c.querySelector('h5');
      return h && h.textContent.indexOf('Durchschnittliche Hashrate') === 0;
    });
    roots.forEach(function (r) {
      [].forEach.call(r.querySelectorAll('div'), function (d) {
        if (d.children.length === 0 && /^14 Tage/.test(d.textContent.trim()) && d.parentElement && d.parentElement !== r) {
          d.parentElement.style.setProperty('display', 'none', 'important');
        }
      });
    });
  }
  setInterval(hide, 500);
  hide();
})();


/* thos-loginname: Ueberschrift ueber dem Adressfeld heisst Login Bitcoin Adresse */
(function () {
  function fix() {
    [].forEach.call(document.querySelectorAll('h4'), function (h) {
      var t = h.textContent.trim();
      if (h.children.length === 0 && (t === 'Login' || t === 'Bitcoin Adresse')) h.textContent = 'Login Bitcoin Adresse';
    });
  }
  setInterval(fix, 500);
  fix();
})();










/* thos-ovfit: Kacheln Block Height + Transaktionen in der Uebersicht komplett ausblenden, uebrige gleichmaessig verteilen */
(function () {
  var OTHER = /Best Difficulty|Worker-Arbeit|Akzeptierte Shares|Netzwerk-Difficulty/;
  function leaf(re) {
    return [].filter.call(document.querySelectorAll('div,span,p,h3,h4,h5,small'), function (e) {
      return e.childElementCount === 0 && re.test(e.textContent) && !e.closest('#thos-core') && !e.closest('#thos-core2') && !e.closest('#thos-donatebar');
    })[0];
  }
  function childOf(lca, node) {
    var n = node;
    while (n && n.parentElement !== lca) n = n.parentElement;
    return n;
  }
  function hide(el) { if (el.style.getPropertyValue('display') !== 'none') el.style.setProperty('display', 'none', 'important'); }
  function fit() {
    var net = leaf(/^\s*Netzwerk-Difficulty\s*$/), bh = leaf(/^\s*Block Height\s*$/), tx = leaf(/^\s*Transaktionen\s*$/);
    if (!net) return;
    var lca = net.parentElement;
    while (lca && !(bh ? lca.contains(bh) : true)) lca = lca.parentElement;
    if (!lca || lca === document.body) return;
    [bh, tx].forEach(function (x) {
      if (!x || !lca.contains(x)) return;
      var t = childOf(lca, x);
      if (t && !OTHER.test(t.textContent)) hide(t);
    });
    var kids = [].filter.call(lca.children, function (c) { return c.style.getPropertyValue('display') !== 'none'; });
    if (kids.length < 3 || kids.length > 5 || lca.querySelector('h4,canvas,table') || lca.textContent.length > 1800) return;
    if (lca.style.display !== 'grid') lca.style.display = 'grid';
    var cols = 'repeat(' + kids.length + ',minmax(0,1fr))';
    if (lca.style.gridTemplateColumns !== cols) lca.style.gridTemplateColumns = cols;
    if (lca.style.gap !== '12px') lca.style.gap = '12px';
    kids.forEach(function (c) {
      if (c.style.width !== 'auto') { c.style.width = 'auto'; c.style.maxWidth = 'none'; c.style.flex = 'none'; c.style.minWidth = '0'; }
    });
  }
  try {
    new MutationObserver(function (recs) {
      for (var i = 0; i < recs.length; i++) {
        var r = recs[i];
        for (var k = 0; k < r.addedNodes.length; k++) {
          var a = r.addedNodes[k];
          if (a.closest && (a.closest('#thos-core') || a.closest('#thos-core2'))) continue;
          if (a.id === 'thos-core' || a.id === 'thos-core2') continue;
          var tx = a.textContent || '';
          if (tx.length < 20000 && /Block Height|Transaktionen/.test(tx)) { fit(); return; }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  } catch (e) {}
  setInterval(fit, 700);
  fit();
})();

/* thos-core: Kasten mit zwei Kacheln (Block Height | Transaktionen), Zahlen gruen, zwischen Login Bitcoin Adresse und Durchschnittliche Hashrate (nur Startseite) */
(function () {
  var pr = null, VER = '5';
  function home() { return !/\/app\//.test(location.hash || ''); }
  function nf(n) { return (typeof n === 'number') ? n.toLocaleString('de-DE') : '-'; }
  function load() {
    fetch('/assets/peers.json?x=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && typeof j.h === 'number') { pr = j; draw(); }
    }).catch(function () {});
  }
  function tile(lbl) {
    return '<div style="padding:10px 12px;min-width:0">' +
      '<div style="font-size:12px;color:var(--text-color-secondary)">' + lbl + '</div>' +
      '<div style="font-size:18px;font-weight:600;margin-top:2px;color:#22c55e">-</div>' +
      '<div style="font-size:12px;margin-top:4px;color:var(--text-color-secondary)"></div></div>';
  }
  function draw() {
    var all = document.querySelectorAll('#thos-core');
    for (var q = 1; q < all.length; q++) all[q].remove();
    var old = all[0];
    if (!home() || !pr) { if (old) old.remove(); return; }
    var h = [].filter.call(document.querySelectorAll('h4'), function (n) {
      return n.children.length === 0 && /^(Login( Bitcoin Adresse)?|Bitcoin Adresse)$/.test(n.textContent.trim());
    })[0];
    if (!h) return;
    var card = h.closest('.card');
    var row = card && card.parentElement;
    if (!row || !row.parentNode) return;
    var el = old;
    if (!el || (el.previousElementSibling !== row && (!el.previousElementSibling || el.previousElementSibling.id !== 'thos-core2')) || el.getAttribute('data-v') !== VER) {
      if (old) old.remove();
      el = document.createElement('div');
      el.id = 'thos-core';
      el.setAttribute('data-v', VER);
      el.className = row.className;
      el.innerHTML = '<div class="card" style="padding:6px 8px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">' +
        tile('Block Height') + tile('Transaktionen') + '</div>';
      row.parentNode.insertBefore(el, row.nextSibling);
    }
    var box = el.firstChild;
    var a = box.children[0].children, b = box.children[1].children;
    var set = function (n, t) { if (n.textContent !== t) n.textContent = t; };
    set(a[1], nf(pr.h));
    set(a[2], 'wird gerade gemint | letzter Block ' + nf(pr.last));
    set(b[1], nf(pr.tx));
    set(b[2], 'im aktuellen Block');
  }
  setInterval(load, 10000);
  setInterval(draw, 1000);
  load();
})();

/* thos-core2: Kasten Bitcoin Core (alles orange) direkt unter Login Bitcoin Adresse, ueber dem Block-Kasten (nur Startseite) */
(function () {
  var pr = null, VER = '1';
  function home() { return !/\/app\//.test(location.hash || ''); }
  function load() {
    fetch('/assets/peers.json?x=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && typeof j.c === 'number') { pr = j; draw(); }
    }).catch(function () {});
  }
  function draw() {
    var all = document.querySelectorAll('#thos-core2');
    for (var q = 1; q < all.length; q++) all[q].remove();
    var old = all[0];
    if (!home() || !pr) { if (old) old.remove(); return; }
    var h = [].filter.call(document.querySelectorAll('h4'), function (n) {
      return n.children.length === 0 && /^(Login( Bitcoin Adresse)?|Bitcoin Adresse)$/.test(n.textContent.trim());
    })[0];
    if (!h) return;
    var card = h.closest('.card');
    var row = card && card.parentElement;
    if (!row || !row.parentNode) return;
    var el = old;
    if (!el || el.previousElementSibling !== row || el.getAttribute('data-v') !== VER) {
      if (old) old.remove();
      el = document.createElement('div');
      el.id = 'thos-core2';
      el.setAttribute('data-v', VER);
      el.className = row.className;
      var o = function (x) { return '<div style="font-weight:' + x + ';color:#F7931A"></div>'; };
      el.innerHTML = '<div class="card" style="padding:12px 16px;line-height:1.5;font-size:14px;font-family:inherit">' + o(700) + o(300) + o(300) + '</div>';
      row.parentNode.insertBefore(el, row.nextSibling);
    }
    var L = el.firstChild.children;
    var set = function (n, t) { if (n.textContent !== t) n.textContent = t; };
    set(L[0], 'Bitcoin Core' + (pr.ver ? ' ' + pr.ver : ''));
    set(L[1], pr.c + ' Peers');
    set(L[2], pr['in'] + ' Incoming / ' + pr.out + ' Outgoing');
  }
  setInterval(load, 10000);
  setInterval(draw, 1000);
  load();
})();

/* thos-no14b: Kachel 14 Tage sofort (vor dem Zeichnen) ausblenden, wenn die Karte neu aufgebaut wird */
(function () {
  function hide() {
    var card = document.getElementById('thos-rates');
    var roots = card ? [card] : [].filter.call(document.querySelectorAll('.card'), function (c) {
      var h = c.querySelector('h5');
      return h && h.textContent.indexOf('Durchschnittliche Hashrate') === 0;
    });
    roots.forEach(function (r) {
      [].forEach.call(r.querySelectorAll('div'), function (d) {
        if (d.children.length === 0 && /^14 Tage/.test(d.textContent.trim()) && d.parentElement && d.parentElement !== r) {
          if (d.parentElement.style.getPropertyValue('display') !== 'none') d.parentElement.style.setProperty('display', 'none', 'important');
        }
      });
    });
  }
  try {
    new MutationObserver(function (recs) {
      for (var i = 0; i < recs.length; i++) {
        var r = recs[i];
        for (var k = 0; k < r.addedNodes.length; k++) {
          var a = r.addedNodes[k];
          var tx = a.textContent || '';
          if (tx.length < 20000 && /14 Tage/.test(tx)) { hide(); return; }
        }
        if (r.type === 'characterData' && /14 Tage/.test(r.target.nodeValue || '')) { hide(); return; }
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  } catch (e) {}
})();

/* thos-accsync: Zahl 'Akzeptiert' in der Chart-Zeile immer gleich der Kachel Akzeptierte Shares */
(function () {
  function sync() {
    var n = window.__thosAccTotal;
    if (typeof n !== 'number') return;
    var txt = n.toLocaleString('de-DE');
    [].forEach.call(document.querySelectorAll('div,span,p'), function (e) {
      if (e.childElementCount !== 0) return;
      var t = e.textContent;
      var m = /^Akzeptiert: ([\d.]+)( \| Abgelehnt:.*)$/.exec(t);
      if (m && m[1] !== txt) e.textContent = 'Akzeptiert: ' + txt + m[2];
    });
  }
  setInterval(sync, 1000);
  sync();
})();


/* thos-sysline: Zeile Server-Auslastung ganz rechts am Rand der Karte, direkt unter der Zeile Besuche (nur bei der eigenen Adresse) */
(function () {
  var sd = null;
  try { var c0 = JSON.parse(localStorage.getItem('thos-sysjson') || 'null'); if (c0 && typeof c0.t === 'number') sd = c0; } catch (e) {}
  function load() {
    fetch('/assets/sysload.json?x=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && typeof j.t === 'number') { sd = j; try { localStorage.setItem('thos-sysjson', JSON.stringify(j)); } catch (e) {} draw(); }
    }).catch(function () {});
  }
  function col(p, a, b) { return p < a ? '#22c55e' : (p < b ? '#eab308' : '#ef4444'); }
  function nf(n, d) { return n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function b(txt, c) { return '<b style="color:' + c + '">' + txt + '</b>'; }
  function draw() {
    var old = document.getElementById('thos-sysline');
    if (!sd) { if (old) old.remove(); return; }
    var sp = [].filter.call(document.querySelectorAll('span'), function (e) {
      return /^\s*Besuche:/.test(e.textContent) && e.querySelector('b') && !e.closest('#thos-sysline');
    })[0];
    if (!sp || !sp.parentElement) { if (old) old.remove(); return; }
    var box = sp.parentElement;
    var card = sp.closest('.card') || box.parentElement;
    if (!card) return;
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
    var parts = [];
    if (sd.cpu !== null) parts.push('CPU ' + b(nf(sd.cpu, 1) + ' %', col(sd.cpu, 60, 85)));
    if (sd.ram !== null) parts.push('RAM ' + b(nf(sd.ram, 1) + ' %', col(sd.ram, 70, 90)));
    if (sd.temp !== null) parts.push('Temperatur ' + b(nf(sd.temp, 0) + ' \u00B0C', col(sd.temp, 60, 75)));
    var html = 'Server: ' + parts.join(' | ');
    var el = old;
    if (!el || el.parentNode !== card) {
      if (old) old.remove();
      el = document.createElement('div');
      el.id = 'thos-sysline';
      el.style.cssText = 'position:absolute;white-space:nowrap;text-align:right';
      card.appendChild(el);
    }
    var cs = getComputedStyle(sp), cc = getComputedStyle(card);
    ['fontSize', 'fontFamily', 'lineHeight'].forEach(function (k) { if (el.style[k] !== cs[k]) el.style[k] = cs[k]; });
    var cr = card.getBoundingClientRect(), br = box.getBoundingClientRect();
    var top = Math.round(br.bottom - cr.top - (parseFloat(cc.borderTopWidth) || 0)) + 'px';
    if (el.style.top !== top) el.style.top = top;
    if (el.style.right !== cc.paddingRight) el.style.right = cc.paddingRight;
    if (el.getAttribute('data-h') !== html) { el.innerHTML = html; el.setAttribute('data-h', html); }
  }
  try {
    new MutationObserver(function (recs) {
      for (var i = 0; i < recs.length; i++) {
        var r = recs[i];
        for (var k = 0; k < r.addedNodes.length; k++) {
          var a = r.addedNodes[k];
          if (a.id === 'thos-sysline') continue;
          var tx = a.textContent || '';
          if (tx.length < 20000 && /Besuche:/.test(tx)) { draw(); return; }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  } catch (e) {}
  setInterval(load, 3000);
  setInterval(draw, 1000);
  load();
})();

/* thos-ssdline: SSD-Gesundheit und -Temperatur in der Server-Zeile */
(function () {
  var sd = null;
  try { var st = document.createElement('style'); st.textContent = '#thos-sysline{font-size:10px!important;line-height:1.45!important}'; (document.head || document.documentElement).appendChild(st); } catch (e) {}
  try { var c0 = JSON.parse(localStorage.getItem('thos-ssdjson') || 'null'); if (c0 && typeof c0.t === 'number') sd = c0; } catch (e) {}
  function load() {
    fetch('/assets/ssd.json?x=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && typeof j.t === 'number') { sd = j; try { localStorage.setItem('thos-ssdjson', JSON.stringify(j)); } catch (e) {} fix(); }
    }).catch(function () {});
  }
  function mk() {
    if (!sd || typeof sd.health !== 'number') return '';
    var hc = sd.health >= 80 ? '#22c55e' : (sd.health >= 50 ? '#eab308' : '#ef4444');
    var tc = sd.temp < 60 ? '#22c55e' : (sd.temp < 70 ? '#eab308' : '#ef4444');
    return '<span id="thos-ssdspan" data-t="' + sd.t + '"><br>SSD <b style="color:' + hc + '">' + sd.health + ' %</b> gesund | <b style="color:' + tc + '">' + sd.temp + ' °C</b></span>';
  }
  function pad() {
    var el = document.getElementById('thos-sysline');
    if (!el) return;
    var card = el.parentElement;
    if (!card) return;
    var need = el.offsetTop + el.offsetHeight + 8;
    var cur = card.clientHeight;
    if (need > cur) card.style.paddingBottom = ((parseFloat(getComputedStyle(card).paddingBottom) || 0) + (need - cur)) + 'px';
  }
  function fix() {
    var el = document.getElementById('thos-sysline');
    if (!el || !sd) return;
    var s = el.querySelector('#thos-ssdspan');
    if (s) { if (s.getAttribute('data-t') !== String(sd.t)) s.outerHTML = mk(); }
    else { var h = mk(); if (h) el.insertAdjacentHTML('beforeend', h); }
  }
  new MutationObserver(function () {
    var el = document.getElementById('thos-sysline');
    if (el && !el.querySelector('#thos-ssdspan')) fix();
  }).observe(document.body || document.documentElement, { childList: true, subtree: true });
  setInterval(load, 10000);
  setInterval(function () { fix(); pad(); }, 1000);
  load();
})();


/* thos-hwline: CPU-Takt, Netzwerk und Sensoren in der Server-Zeile */
(function () {
  var hd = null;
  try { var c0 = JSON.parse(localStorage.getItem('thos-hwjson') || 'null'); if (c0 && typeof c0.t === 'number') hd = c0; } catch (e) {}
  function load() {
    fetch('/assets/hw.json?x=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && typeof j.t === 'number') { hd = j; try { localStorage.setItem('thos-hwjson', JSON.stringify(j)); } catch (e) {} fix(); }
    }).catch(function () {});
  }
  function nf(n, d) { return n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function fmt(b) { return b >= 1e6 ? nf(b / 1e6, 1) + ' Mbit/s' : nf(Math.round(b / 1e3), 0) + ' kbit/s'; }
  function tc(c) { return c < 60 ? '#22c55e' : (c < 75 ? '#eab308' : '#ef4444'); }
  function nm(n) {
    if (/^acpitz/.test(n) || /^(nct|it8|asus|f718|w83)/.test(n)) return 'Mainboard';
    if (/^pch/.test(n)) return 'Chipsatz';
    if (/^(iwlwifi|mt79|ath|rtw|brcm)/.test(n)) return 'WLAN';
    if (/^(r8169|igc|igb|e1000|ixgbe|atlantic|tg3)/.test(n)) return 'LAN-Chip';
    return n;
  }
  function pingTxt() {
    if (!hd || !('ping' in hd)) return '';
    var p = hd.ping;
    if (typeof p !== 'number') return ' | Ping <b style="color:#ef4444">\u2013</b>';
    return ' | Ping <b style="color:' + (p < 30 ? '#22c55e' : (p < 80 ? '#eab308' : '#ef4444')) + '">' + nf(p, 0) + ' ms</b>';
  }
  function mk() {
    if (!hd || typeof hd.rx !== 'number') return '';
    var parts = [];
    (hd.temps || []).forEach(function (t) {
      var x = nm(t.n);
      if (x === 'WLAN' || x === 'Mainboard') return;
      parts.push(x + ' <b style="color:' + tc(t.c) + '">' + t.c + ' °C</b>');
    });
    var h = '<span id="thos-hwspan" data-t="' + hd.t + '"><br>Netz ↓ <b style="color:#22c55e">' + fmt(hd.rx) + '</b> | ↑ <b style="color:#22c55e">' + fmt(hd.tx) + '</b>' + pingTxt();
    if (parts.length) h += '<br>' + parts.join(' | ');
    return h + '</span>';
  }
  function short(el) {
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), n, list = [];
    while ((n = w.nextNode())) list.push(n);
    list.forEach(function (t) {
      var v = t.nodeValue, o = v;
      v = v.replace(/^\s*Server:\s*/, '').replace(/Temperatur\s/, 'Temp ');
      if (v !== o) t.nodeValue = v;
    });
  }
  function reorder(el) {
    var nodes = Array.prototype.slice.call(el.childNodes), ri = -1, ti = -1, k;
    for (k = 0; k < nodes.length; k++) {
      var n = nodes[k];
      if (n.nodeType === 3) {
        if (ri < 0 && /^\s*\|\s*RAM\s*$/.test(n.nodeValue)) ri = k;
        else if (ti < 0 && /\|\s*Temp(eratur)?\s*$/.test(n.nodeValue)) ti = k;
      }
    }
    if (ri < 0 || ti < 0) return;
    var rt = nodes[ri], rb = nodes[ri + 1], tb = nodes[ti + 1];
    if (!rb || rb.nodeName !== 'B' || !tb || tb.nodeName !== 'B') return;
    var after = tb.nextSibling;
    var br = document.createElement('br');
    rt.nodeValue = 'RAM ';
    el.insertBefore(br, after);
    el.insertBefore(rt, after);
    el.insertBefore(rb, after);
  }
  function fix() {
    var el = document.getElementById('thos-sysline');
    if (!el || !hd) return;
    short(el);
    reorder(el);
    var pre = el.querySelector('#thos-pre');
    var ptxt = typeof hd.mhz === 'number' ? '<b>' + nf(hd.mhz / 1000, 1) + ' GHz</b> | ' : '';
    if (ptxt) {
      if (pre) { if (pre.getAttribute('data-t') !== String(hd.t)) { pre.innerHTML = ptxt; pre.setAttribute('data-t', String(hd.t)); } }
      else { var sp0 = document.createElement('span'); sp0.id = 'thos-pre'; sp0.setAttribute('data-t', String(hd.t)); sp0.innerHTML = ptxt; el.insertBefore(sp0, el.firstChild); }
    } else if (pre) { pre.remove(); }
    var ssd = el.querySelector('#thos-ssdspan');
    var s = el.querySelector('#thos-hwspan');
    var h = mk();
    if (!h) return;
    if (s) { if (s.getAttribute('data-t') !== String(hd.t)) { s.outerHTML = h; s = el.querySelector('#thos-hwspan'); } }
    else { if (ssd) ssd.insertAdjacentHTML('afterend', h); else el.insertAdjacentHTML('beforeend', h); s = el.querySelector('#thos-hwspan'); }
    if (s && ssd && s.previousElementSibling !== ssd) ssd.insertAdjacentElement('afterend', s);
  }
  function pad2() {
    var el = document.getElementById('thos-sysline');
    if (!el) return;
    var card = el.parentElement;
    if (!card) return;
    var over = el.getBoundingClientRect().bottom - card.getBoundingClientRect().bottom;
    var m = Math.max(0, Math.ceil(over + 14));
    var cur = parseFloat(card.style.marginBottom) || 0;
    if (Math.abs(m - cur) >= 1) card.style.marginBottom = m + 'px';
  }
  new MutationObserver(function () {
    var el = document.getElementById('thos-sysline');
    if (el && (!el.querySelector('#thos-hwspan') || !el.querySelector('#thos-pre'))) fix();
  }).observe(document.body || document.documentElement, { childList: true, subtree: true });
  setInterval(load, 3000);
  setInterval(function () { fix(); pad2(); }, 1000);
  load();
})();


/* thos-hdrtight: Kopfkarte auf der Startseite niedriger (nur Abstände) */
(function () {
  try {
    var st = document.createElement('style');
    st.textContent = 'app-splash .col-12.text-center.title{margin-top:0!important;padding-top:0!important;padding-bottom:0!important}' +
      'app-splash .card.text-center{padding-top:8px!important;padding-bottom:8px!important}' +
      'app-splash div[style*="grid-template-columns:120px"]{margin:2px 0!important}' +
      'app-splash div[style*="grid-template-columns:120px"] code{padding:3px 8px!important}' +
      'app-splash div[style*="grid-template-columns:120px"] button{padding:2px 8px!important}';
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}
})();

/* thos-logintight: Karte Login Bitcoin Adresse niedriger (nur Abstaende) */
(function () {
  try {
    var st = document.createElement('style');
    st.textContent = 'app-splash .card[data-thos-login]{padding-top:10px!important;padding-bottom:10px!important}' +
      'app-splash .card[data-thos-login] h4{margin-bottom:6px!important}' +
      'app-splash .card[data-thos-login] .field{margin-bottom:0!important}';
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}
  function tag() {
    var i = document.querySelector('app-splash input');
    var c = i && i.closest('.card');
    if (c && !c.hasAttribute('data-thos-login')) c.setAttribute('data-thos-login', '1');
  }
  new MutationObserver(tag).observe(document.body || document.documentElement, { childList: true, subtree: true });
  setInterval(tag, 1000);
  tag();
})();

/* thos-feestight: orange Kaestchen (0 % Gebuehren / 100 % Blockreward) kleiner */
(function () {
  try {
    var st = document.createElement('style');
    st.textContent = '#thos-fees{zoom:.8;margin:6px 0!important}';
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}
})();

/* thos-mainnet: Mainnet-Badge hinter Bitcoin Core */
(function () {
  try {
    var st = document.createElement('style');
    st.textContent = '.thos-mainnet{display:inline-block;margin-left:8px;padding:1px 8px;border-radius:10px;font-size:11px;font-weight:800;letter-spacing:.05em;line-height:1.5;vertical-align:middle;color:#22c55e;background:rgba(34,197,94,.14);border:1px solid rgba(34,197,94,.45)}';
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}
  function add() {
    try {
      if (document.querySelector('.thos-mainnet')) return;
      var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n;
      while ((n = w.nextNode())) {
        if (/Bitcoin Core/.test(n.nodeValue) && n.parentNode && !/SCRIPT|STYLE/.test(n.parentNode.tagName)) {
          var s = document.createElement('span');
          s.className = 'thos-mainnet';
          s.textContent = 'MAINNET';
          s.title = 'Echtes Bitcoin-Hauptnetz – kein Testnet';
          n.parentNode.appendChild(s);
          return;
        }
      }
    } catch (e) {}
  }
  new MutationObserver(add).observe(document.body || document.documentElement, { childList: true, subtree: true });
  setInterval(add, 1500);
  add();
})();
/* /thos-mainnet */



/* thos-hrtiles: Kasten "Durchschnittliche Hashrate" als Kacheln */
(function () {
  var PER = ['10 Minuten', '1 Stunde', '6 Stunden', '1 Tag', '30 Tage'];
  var F = { '': 1, K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18 }, LAB = ['', 'K', 'M', 'G', 'T', 'P', 'E'];
  var diff = null, headEl = null, cache = null, rq = false;
  try { var c0 = JSON.parse(localStorage.getItem('thos-hrcache') || 'null'); if (c0) { cache = c0.d || null; diff = c0.f || null; } } catch (e) {}
  function saveC(d) { try { localStorage.setItem('thos-hrcache', JSON.stringify({ d: d, f: diff })); } catch (e) {} }
  try {
    var st = document.createElement('style');
    st.textContent =
      '#thos-hrbox .row2{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin-top:4px}' +
      '@media(max-width:700px){#thos-hrbox .row2{grid-template-columns:repeat(2,minmax(0,1fr))}}' +
      '#thos-hrbox .t{position:relative;background:transparent;border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:9px 11px;overflow:hidden;color:#e5e7eb}' +
      '#thos-hrbox .t .l{font-size:10px;letter-spacing:.07em;text-transform:uppercase;color:#94a3b8}' +
      '#thos-hrbox .t .v{font-size:19px;font-weight:800;color:#F7931A;margin-top:4px;line-height:1.1;white-space:nowrap}' +
      '#thos-hrbox .t .v small{font-size:10.5px;font-weight:600;color:#cbd5e1;margin-left:3px}' +
      '#thos-hrbox .t .v i{font-style:normal;font-size:12px;margin-left:6px}#thos-hrbox .t .v i.up{color:#4ade80}#thos-hrbox .t .v i.dn{color:#f87171}' +
      '#thos-hrbox .t .d{font-size:10.5px;margin-top:5px;color:#cbd5e1}#thos-hrbox .t .d b{color:#F7931A}' +
      '#thos-hrbox .t.hi{border-color:rgba(247,147,26,.6);box-shadow:0 0 14px rgba(247,147,26,.18)}' +
      '#thos-hrbox .t.hi:before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:#F7931A}' +
      '#thos-hrbox .ch{margin-top:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:transparent;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:13px 16px;gap:12px}' +
      '#thos-hrbox .ch .tt{flex:0 0 100%;font-size:14px;color:#cbd5e1;margin-right:4px}#thos-hrbox .ch .tt b{color:#F7931A}' +
      '#thos-hrbox .c{display:flex;gap:6px;align-items:baseline;background:transparent;border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:6px 14px;font-size:14px}' +
      '#thos-hrbox .c span{color:#94a3b8}#thos-hrbox .c b{color:#F7931A;font-weight:800;font-size:16px}';
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}
  function nf(n, d) { return Number(n).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function span(hs) {
    if (!diff || !hs) return '';
    var y = diff * 4294967296 / hs / 31557600;
    if (y >= 1) return nf(Math.round(y), 0) + ' ' + (Math.round(y) === 1 ? 'Jahr' : 'Jahren');
    var m = y * 12;
    return m >= 1 ? nf(Math.round(m), 0) + ' Monaten' : nf(Math.max(1, Math.round(y * 365)), 0) + ' Tagen';
  }
  function odds(hs, secs) {
    var p = 1 - Math.exp(-hs * secs / (diff * 4294967296));
    return p > 0 ? '1 : ' + nf(Math.max(1, Math.round(1 / p)), 0) : '–';
  }
  function loadDiff() {
    fetch('/api/network', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (n) {
      var d = n && Number(n.difficulty);
      if (d > 0) { diff = d; if (cache) saveC(cache); render(); }
    }).catch(function () {});
  }
  function findHead() {
    if (headEl && headEl.isConnected) return headEl;
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n;
    while ((n = w.nextNode())) {
      if (/Durchschnittliche Hashrate/.test(n.nodeValue) && n.parentNode && !/SCRIPT|STYLE/.test(n.parentNode.tagName) && !n.parentNode.closest('#thos-hrbox')) { headEl = n.parentNode; return headEl; }
    }
    return null;
  }
  function parse(card) {
    var tx = card.textContent.replace(/\s+/g, ' '), out = [], any = false;
    PER.forEach(function (p) {
      var m = new RegExp(p.replace(' ', '\\s') + '\\s*([\\d.]+(?:,\\d+)?)\\s*([KMGTPE]?)H\\/s\\s*(\\*)?').exec(tx);
      if (m) { any = true; out.push({ l: p, v: parseFloat(m[1].replace(/\./g, '').replace(',', '.')) * F[m[2]], star: !!m[3] }); }
      else out.push({ l: p, v: null, star: false });
    });
    return any ? out : null;
  }
  function render() {
    try {
      var head = findHead();
      if (!head) return;
      var card = head.closest('.card') || head.parentNode.parentNode;
      var data = parse(card);
      if (data) { var js = JSON.stringify(data); if (!cache || JSON.stringify(cache) !== js) { cache = data; saveC(data); } } else data = cache;
      if (!data) return;
      var hb = head.closest('h1,h2,h3,h4,h5,h6,.card-title,.card-header') || head;
      while (hb !== card && hb.parentNode !== card && getComputedStyle(hb).display.indexOf('inline') === 0) hb = hb.parentNode;
      while (hb !== card && hb.parentNode !== card && /flex|grid/.test(getComputedStyle(hb.parentNode).display)) hb = hb.parentNode;
      var box = document.getElementById('thos-hrbox');
      if (!box || !box.isConnected) { box = document.createElement('div'); box.id = 'thos-hrbox'; }
      if (box.previousSibling !== hb) hb.parentNode.insertBefore(box, hb.nextSibling);
      var node = hb;
      while (node && node !== card) {
        var sib = node.nextSibling;
        while (sib) {
          if (sib !== box && sib.nodeType === 1 && sib.style.display !== 'none') { sib.setAttribute('data-thos-hid', '1'); sib.style.display = 'none'; }
          sib = sib.nextSibling;
        }
        node = node.parentNode;
      }
      var vals = data.filter(function (d) { return d.v != null; }), mx = Math.max.apply(null, vals.map(function (d) { return d.v; }).concat(1));
      var ref = data[3].v, ui = 6;
      while (ui > 0 && mx < F[LAB[ui]]) ui--;
      var unit = LAB[ui] + 'H/s', div = F[LAB[ui]], star = false;
      var html = '<div class="row2">';
      data.forEach(function (d, i) {
        if (d.star) star = true;
        var arrow = '';
        if (d.v != null && ref && i !== 3) {
          var p = (d.v / ref - 1) * 100;
          if (Math.abs(p) >= 0.5) arrow = '<i class="' + (p > 0 ? 'up' : 'dn') + '">' + (p > 0 ? '▲' : '▼') + '</i>';
        }
        var sp = d.v != null ? span(d.v) : '';
        html += '<div class="t' + (i === 0 ? ' hi' : '') + '"' + (d.star ? ' title="bisher weniger Daten als der Zeitraum"' : '') + '><div class="l">' + d.l + '</div><div class="v">' + (d.v != null ? nf(d.v / div, 2) + '<small>' + unit + '</small>' + arrow : '–') + '</div></div>';
      });
      html += '</div>';
      if (diff && data[0].v) {
        html += '<div class="ch"><span class="tt">Chance auf einen Block bei <b>' + nf(data[0].v / div, 2) + ' ' + unit + '</b> (Ø 10 Minuten):</span>' +
          [['Tag', 86400], ['Woche', 604800], ['Monat', 2630000], ['Jahr', 31557600]].map(function (q) { return '<div class="c"><span>pro ' + q[0] + '</span><b>' + odds(data[0].v, q[1]) + '</b></div>'; }).join('') + '</div>';
      }
      if (box.getAttribute('data-h') !== html) { box.innerHTML = html; box.setAttribute('data-h', html); }
    } catch (e) {}
  }
  new MutationObserver(function () { if (!rq) { rq = true; requestAnimationFrame(function () { rq = false; render(); }); } }).observe(document.body || document.documentElement, { childList: true, subtree: true, characterData: true });
  setInterval(render, 1000);
  setInterval(loadDiff, 60000);
  loadDiff();
  render();
})();
/* /thos-hrtiles */

/* thos-bgrise: Hintergrund mit aufsteigenden Bitcoin-Zeichen und Sechsecken */
(function () {
  var cv = null, ctx = null, W = 0, H = 0, dpr = 1, items = [], last = 0, old = [];
  var still = false, seenOld = false, on = true;
  try { seenOld = localStorage.getItem('thos-bgseen') === '1'; } catch (e) {}
  function findOld() {
    var out = [], c = document.querySelectorAll('canvas'), i, el, cs, r;
    for (i = 0; i < c.length; i++) {
      el = c[i];
      if (el === cv || el.closest('#thos-blocks,#thos-hrbox,.chart,.card')) continue;
      cs = getComputedStyle(el); r = el.getBoundingClientRect();
      if ((cs.position === 'fixed' || cs.position === 'absolute') && r.width >= innerWidth * 0.8 && r.height >= innerHeight * 0.6) out.push(el);
    }
    var q = document.querySelectorAll('#tsparticles,[id*="particles" i],[class*="particles" i],app-particles,ngx-particles');
    for (i = 0; i < q.length; i++) if (!q[i].contains(cv) && out.indexOf(q[i]) < 0) out.push(q[i]);
    return out;
  }
  function make(i) {
    var s = 7 + Math.random() * 13;
    return { x: Math.random() * W, y: i === undefined ? H + 20 : Math.random() * H, s: s, v: 7 + Math.random() * 11, a: 0.1 + Math.random() * 0.26, ph: Math.random() * 6.28, sw: 8 + Math.random() * 18, kind: Math.random() < 0.5 ? 0 : 1, rot: Math.random() * 1.04 };
  }
  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = Math.max(18, Math.min(44, Math.round(W * H / 38000)));
    items = [];
    for (var i = 0; i < n; i++) items.push(make(i));
  }
  function hex(cx, cy, s, rot) {
    ctx.beginPath();
    for (var i = 0; i < 6; i++) { var a = Math.PI / 3 * i + Math.PI / 6 + rot; ctx.lineTo(cx + s * Math.cos(a), cy + s * Math.sin(a)); }
    ctx.closePath();
  }
  function draw(t) {
    var dt = Math.min(0.1, (t - last) / 1000 || 0.016); last = t;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#F7931A'; ctx.strokeStyle = '#F7931A'; ctx.lineWidth = 1.4;
    for (var i = 0; i < items.length; i++) {
      var p = items[i];
      if (!still) p.y -= p.v * dt;
      if (p.y < -30) { items[i] = p = make(); }
      var x = p.x + Math.sin(t / 3600 + p.ph) * p.sw;
      var fade = Math.min(1, (H - p.y) / 120, p.y / 120 + 0.3);
      ctx.globalAlpha = Math.max(0, p.a * Math.min(1, fade));
      if (p.kind) { ctx.font = 'bold ' + Math.round(p.s * 1.7) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('\u20BF', x, p.y); }
      else { hex(x, p.y, p.s, p.rot + t / 14000); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }
  function loop(t) {
    if (on && !document.hidden && (t - last) >= 30) draw(t);
    if (!still) requestAnimationFrame(loop);
  }
  function setup() {
    if (cv && cv.isConnected) return;
    cv = document.createElement('canvas');
    cv.id = 'thos-bgrise';
    cv.setAttribute('aria-hidden', 'true');
    cv.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:0;visibility:visible';
    ctx = cv.getContext('2d');
    var o = findOld();
    if (o.length) {
      var ref = o[0], z = getComputedStyle(ref).zIndex;
      cv.style.zIndex = (z && z !== 'auto') ? z : '0';
      ref.parentNode.insertBefore(cv, ref);
    } else {
      cv.style.zIndex = '-1';
      document.body.insertBefore(cv, document.body.firstChild);
    }
    size();
    if (still) draw(0);
    else requestAnimationFrame(loop);
  }
  function hideOld() {
    var o = findOld();
    for (var i = 0; i < o.length; i++) if (o[i].style.visibility !== 'hidden') { o[i].style.setProperty('visibility', 'hidden', 'important'); o[i].style.setProperty('pointer-events', 'none', 'important'); }
  }
  function enabled() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (/particle/i.test(k)) {
          var v = localStorage.getItem(k);
          if (/^(false|0|off)$/i.test(v)) return false;
          try { var j = JSON.parse(v); if (j === false || (j && (j.enabled === false || j.value === false || j.particles === false || j.show === false))) return false; } catch (e) {}
        }
      }
    } catch (e) {}
    if (findOld().length) { if (!seenOld) { seenOld = true; try { localStorage.setItem('thos-bgseen', '1'); } catch (e) {} } return true; }
    return !seenOld;
  }
  function place() {
    var o = findOld();
    if (!o.length || !cv || !cv.isConnected) return;
    var ref = o[0];
    if (cv.nextSibling !== ref || cv.parentNode !== ref.parentNode) {
      var z = getComputedStyle(ref).zIndex;
      cv.style.zIndex = (z && z !== 'auto') ? z : '0';
      ref.parentNode.insertBefore(cv, ref);
    }
  }
  function sync() {
    if (!cv) return;
    if (!cv.isConnected) setup();
    place();
    var e = enabled();
    if (e !== on) { on = e; cv.style.display = on ? 'block' : 'none'; if (on) last = 0; }
  }
  try { var es = document.createElement('style'); es.textContent = '#tsparticles,ngx-particles,[id*="particles" i]:not(#thos-bgrise),[class*="particles" i]{visibility:hidden!important}'; (document.head || document.documentElement).appendChild(es); } catch (e) {}
  function init() { setup(); hideOld(); sync(); }
  window.addEventListener('resize', function () { if (cv) size(); });
  new MutationObserver(function () { hideOld(); if (!cv || !cv.isConnected) setup(); }).observe(document.body || document.documentElement, { childList: true });
  setInterval(hideOld, 2000);
  setInterval(sync, 500);
  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init);
})();
/* /thos-bgrise */

/* thos-loginor: Login-Kasten - Adressfeld mit orangem Rahmen, Worker-Feld orange */
(function () {
  try {
    var st = document.createElement('style');
    st.textContent =
      '.thos-ord{border:1px solid #F7931A!important;box-shadow:0 0 0 2px rgba(247,147,26,.22)!important;border-radius:8px!important;outline:none}' +
      '.thos-ord:focus{box-shadow:0 0 0 3px rgba(247,147,26,.45)!important}' +
      '.thos-orb{background:#F7931A!important;border-color:#F7931A!important;color:#111!important;font-weight:700!important}' +
      '.thos-orb *{color:#111!important}' +
      '.thos-orb:hover{filter:brightness(1.1)}';
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}
  var rq = false;
  function run() {
    try {
      var cards = document.querySelectorAll('.card, .p-card, [class*="card"]');
      for (var i = 0; i < cards.length; i++) {
        var c = cards[i], tx = c.textContent || '';
        if (!/Login/i.test(tx) || !/(Bitcoin\s*Adresse|Bitcoin\s*Address)/i.test(tx) || tx.length > 600) continue;
        var ins = c.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden])');
        for (var j = 0; j < ins.length; j++) {
          var inp = ins[j], hint = ((inp.placeholder || '') + ' ' + (inp.name || '') + ' ' + (inp.id || '')).toLowerCase();
          if (inp.type === 'submit' || inp.type === 'button') { if (/worker/i.test(inp.value || '')) inp.classList.add('thos-orb'); continue; }
          if (!inp.classList.contains('thos-ord')) inp.classList.add('thos-ord');
        }
        var bs = c.querySelectorAll('button, a, .p-button, [role=button]');
        for (var k = 0; k < bs.length; k++) if (/worker/i.test(bs[k].textContent || '') && !bs[k].classList.contains('thos-orb')) bs[k].classList.add('thos-orb');
      }
    } catch (e) {}
  }
  function sched() { if (!rq) { rq = true; requestAnimationFrame(function () { rq = false; run(); }); } }
  new MutationObserver(sched).observe(document.body || document.documentElement, { childList: true, subtree: true });
  setInterval(run, 1500);
  run();
})();
/* /thos-loginor */

/* thos-sessline: Sessions-Verlauf (lila Linie) fuer Worker Count History */
(function () {
  var last = 0, kk = '';
  function mode() {
    var h = location.hash || '';
    if (!/\/app\//.test(h)) return 'home';
    var m = h.match(/\/app\/([^\/?#]+)/);
    try { return m ? 'a:' + decodeURIComponent(m[1]) : 'o'; } catch (e) { return 'o'; }
  }
  window.__thosKey = mode;
  function load(k) {
    var days = k === 'home' ? 7 : 3;
    if (k === 'home') {
      fetch(window.__thosS + '/sessions.json?days=' + days + '&address=', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
        if (mode() !== k || !j || !Array.isArray(j.points)) return;
        window.__thosSd = { k: k, points: j.points };
        if (window.__thosDW) try { window.__thosDW(); } catch (e) {}
      }).catch(function () {});
    } else window.__thosSd = null;
    fetch(window.__thosS + '/wc5.json?days=' + days + '&address=' + (k === 'home' ? '' : encodeURIComponent(k.slice(2))), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (mode() !== k || !j || !Array.isArray(j.w) || !Array.isArray(j.s)) return;
      window.__thosW5 = { k: k, w: j.w, s: j.s };
      if (window.__thosDW) try { window.__thosDW(); } catch (e) {}
    }).catch(function () {});
  }
  function tick() {
    var k = mode();
    if (k !== kk) { kk = k; last = 0; if (window.__thosSd && window.__thosSd.k !== k) window.__thosSd = null; if (window.__thosW5 && window.__thosW5.k !== k) window.__thosW5 = null; }
    if (k === 'o') return;
    if (Date.now() - last > 30000) { last = Date.now(); load(k); }
  }
  window.addEventListener('hashchange', tick);
  setInterval(tick, 2000);
  tick();
})();
/* /thos-sessline */

/* thos-reward: Block Reward (BTC) unter Block Height, Euro-Wert unter Transaktionen */
(function () {
  var fees = null, eur = null, lastKey = '', raf = false;
  try {
    var c = JSON.parse(localStorage.getItem('thosReward') || 'null');
    if (c && c.f >= 0) fees = c.f;
    if (c && c.e > 0) eur = c.e;
  } catch (e) {}
  function save() { try { localStorage.setItem('thosReward', JSON.stringify({ f: fees, e: eur })); } catch (e) {} }
  function getJ(url, ok) {
    fetch(url, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(ok).catch(function () {});
  }
  function loadFees() {
    getJ('https://mempool.space/api/v1/fees/mempool-blocks', function (m) {
      if (Array.isArray(m) && m[0] && m[0].totalFees != null) { fees = Number(m[0].totalFees) / 1e8; save(); render(); }
    });
  }
  function loadPrice() {
    getJ('https://mempool.space/api/v1/prices', function (p) {
      if (p && p.EUR > 0) { eur = Number(p.EUR); save(); render(); }
    });
  }
  function vis(e) { return e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; }
  function leaf(re) {
    var all = document.body.querySelectorAll('div,span,p,small,td,li'), i, e;
    for (i = 0; i < all.length; i++) {
      e = all[i];
      if (e.id === 'thos-reward' || e.id === 'thos-reward-eur' || e.closest('#thos-reward,#thos-reward-eur') || e.children.length) continue;
      if (re.test((e.textContent || '').trim()) && vis(e)) return e;
    }
    return null;
  }
  function place(id, a) {
    document.querySelectorAll('#' + id).forEach(function (x) { if (!a || x.previousSibling !== a) x.remove(); });
    if (!a) return null;
    var el = a.nextSibling;
    if (el && el.id === id) return el;
    el = document.createElement('div');
    el.id = id;
    el.style.cssText = 'margin-top:12px';
    a.parentNode.insertBefore(el, a.nextSibling);
    lastKey = '';
    return el;
  }
  function nf(v, d) { return v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function render() {
    if (/\/app\//.test(location.hash)) { document.querySelectorAll('#thos-reward,#thos-reward-eur').forEach(function (x) { x.remove(); }); lastKey = ''; return; }
    var lb = leaf(/letzter Block\s+[\d.]+/);
    var el = place('thos-reward', lb);
    var ex = place('thos-reward-eur', leaf(/^im aktuellen Block$/));
    var m = lb && /letzter Block\s+([\d.]+)/.exec(lb.textContent);
    var h = m ? parseInt(m[1].replace(/\./g, ''), 10) + 1 : NaN;
    if (!(h > 0)) return;
    var sub = 50 / Math.pow(2, Math.floor(h / 210000));
    var tot = sub + (fees || 0);
    var key = [h, fees, eur, !!el, !!ex].join('|');
    if (key === lastKey) return;
    lastKey = key;
    var tt = 'font-size:12px;color:var(--text-color-secondary)';
    var sm = 'font-size:12px;margin-top:4px;color:var(--text-color-secondary)';
    var tip = 'Schätzung: Subvention + aktuelle Gebühren im Block, der gerade gemint wird; Kurs von mempool.space';
    if (el) {
      el.innerHTML = '<div style="' + tt + '">Block Reward</div>' +
        '<div style="font-size:18px;font-weight:600;margin-top:2px;color:#F7931A">' + nf(tot, 4) + ' BTC</div>' +
        '<div style="' + sm + '">' + nf(sub, 3) + ' Subvention' + (fees != null ? ' + ' + nf(fees, 4) + ' Gebühren' : '') + '</div>';
      el.title = tip;
    }
    if (ex) {
      ex.innerHTML = '<div style="' + tt + '">Block Reward in Euro</div>' +
        '<div style="font-size:18px;font-weight:600;margin-top:2px">' + (eur ? '≈ ' + nf(tot * eur, 0) + ' €' : '...') + '</div>' +
        (eur ? '<div style="' + sm + '">1 BTC = ' + nf(eur, 0) + ' €</div>' : '');
      ex.title = tip;
    }
  }
  loadFees(); loadPrice();
  setInterval(loadFees, 10000);
  setInterval(loadPrice, 10000);
  setInterval(render, 1000);
  new MutationObserver(function () {
    if (raf) return;
    raf = true;
    requestAnimationFrame(function () { raf = false; render(); });
  }).observe(document.body, { childList: true, subtree: true });
})();
/* /thos-reward */

/* thos-btcchart: Live-Bitcoin-Chart (EUR, orange) rechts im Bitcoin-Core-Kasten */
(function () {
  var OR = '#F7931A', hist = null, live = null, usdR = parseFloat((function () { try { return localStorage.getItem('thosBtcUsd'); } catch (e) { return null; } })()) || null, lh = [], hovX = -1, raf = false, sig = '', box = null, lastCss = '';
  try { lh = JSON.parse(localStorage.getItem('thosBtcLive') || '[]').filter(function (p) { return p && p[0] > Date.now() - 864e5; }); } catch (e) { lh = []; }
  try {
    var hc = JSON.parse(localStorage.getItem('thosBtcHist') || 'null');
    if (hc && hc.length > 1 && Date.now() - hc[hc.length - 1][0] < 900000) hist = hc;
  } catch (e) {}
  function dayStart() { var d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function getJ(url, ok) {
    fetch(url, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(ok).catch(function () {});
  }
  function loadHist() {
    getJ('https://api.binance.com/api/v3/klines?symbol=BTCEUR&interval=5m&limit=288', function (k) {
      if (!Array.isArray(k) || k.length < 1) return;
      hist = k.map(function (r) { return [Number(r[6]), parseFloat(r[4])]; });
      try { localStorage.setItem('thosBtcHist', JSON.stringify(hist)); } catch (e) {}
      tick();
    });
  }
  function loadLive() {
    getJ('https://mempool.space/api/v1/prices', function (p) {
      if (!p || !(p.EUR > 0)) return;
      live = Number(p.EUR);
      if (p.USD > 0) { usdR = Number(p.USD) / live; try { localStorage.setItem('thosBtcUsd', String(usdR)); } catch (e) {} }
      var n = Date.now();
      if (!lh.length || n - lh[lh.length - 1][0] > 55000) {
        lh.push([n, live]);
        lh = lh.filter(function (q) { return q[0] > n - 864e5; });
        try { localStorage.setItem('thosBtcLive', JSON.stringify(lh)); } catch (e) {}
      }
      tick();
    });
  }
  function series() {
    var n = Date.now(), s = (hist && hist.length > 1) ? hist.slice() : lh.slice();
    s = s.filter(function (q) { return q[0] > n - 864e5; });
    if (live) s.push([n, live]);
    return s;
  }
  function vis(e) { return e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; }
  function leaf(re) {
    var all = document.body.querySelectorAll('div,span,p,small,td,li'), i, e;
    for (i = 0; i < all.length; i++) {
      e = all[i];
      if (e.children.length || (box && (e === box || box.contains(e)))) continue;
      if (re.test((e.textContent || '').trim()) && vis(e)) return e;
    }
    return null;
  }
  function layout() {
    if (/\/app\//.test(location.hash)) { if (box) { box.remove(); box = null; sig = ''; } return false; }
    var lb = leaf(/letzter Block\s+[\d.]+/), tx = leaf(/^im aktuellen Block$/);
    if (!lb) { if (box) box.style.display = 'none'; return false; }
    var card = lb.closest('.card') || lb.parentNode.parentNode.parentNode;
    var cont = lb.parentNode;
    while (cont && cont !== card && tx && !cont.contains(tx)) cont = cont.parentNode;
    if (!cont) cont = card;
    if (!box || box.parentNode !== card) {
      if (box && box.parentNode) box.parentNode.removeChild(box);
      box = document.createElement('div');
      box.id = 'thos-btc';
      box.addEventListener('mousemove', function (e) { hovX = e.clientX - box.getBoundingClientRect().left; schedule(); });
      box.addEventListener('mouseleave', function () { hovX = -1; schedule(); });
      card.appendChild(box);
      lastCss = '';
    }
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
    var rg = document.createRange();
    function textRight(root) {
      var m = 0;
      root.querySelectorAll('*').forEach(function (e) {
        if (e === box || box.contains(e) || e.children.length || !(e.textContent || '').trim()) return;
        rg.selectNodeContents(e);
        var b = rg.getBoundingClientRect();
        if (b.width && b.right > m) m = b.right;
      });
      return m;
    }
    var ta = lb, tb = tx;
    while (ta && ta.parentNode && ta.parentNode !== cont) ta = ta.parentNode;
    while (tb && tb.parentNode && tb.parentNode !== cont) tb = tb.parentNode;
    if (tx && ta && tb && ta !== tb && ta.parentNode === cont && tb.parentNode === cont) {
      tb.style.transform = '';
      var tbl = tb.getBoundingClientRect().left, sh = tbl - (textRight(ta) + 28);
      if (sh > 6 && tbl > ta.getBoundingClientRect().left + 60) tb.style.transform = 'translateX(-' + Math.round(sh) + 'px)';
    }
    var cr = card.getBoundingClientRect(), kr = cont.getBoundingClientRect(), mx = textRight(cont);
    var left = mx - cr.left + 20, width = cr.right - cr.left - left - 16;
    var css;
    if (width >= 180) {
      css = 'position:absolute;display:block;left:' + Math.round(left) + 'px;width:' + Math.round(width) + 'px;top:' + Math.round(kr.top - cr.top) + 'px;height:' + Math.max(130, Math.round(kr.height)) + 'px;';
    } else {
      css = 'position:static;display:block;width:auto;height:140px;margin-top:14px;';
    }
    css += 'overflow:hidden;user-select:none;';
    if (css !== lastCss) { box.style.cssText = css; lastCss = css; }
    return true;
  }
  function fmtP(v) { return v.toLocaleString('de-DE', { maximumFractionDigits: 0 }) + ' €'; }
  function fmtT(t) { return new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }
  function fmtD(t) { return new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
  function draw(s, w, h) {
    var GR = 'var(--text-color-secondary)';
    var lo = Infinity, hi = -Infinity, i;
    for (i = 0; i < s.length; i++) { if (s[i][1] < lo) lo = s[i][1]; if (s[i][1] > hi) hi = s[i][1]; }
    var pd = (hi - lo) * 0.1 || 1; lo -= pd; hi += pd;
    var t1 = Date.now(), t0 = t1 - 864e5, tl = s[s.length - 1][0], SH = h - 40, PT = 6, PB = 16;
    function X(t) { return (t - t0) / ((t1 - t0) || 1) * (w - 6) + 3; }
    function Y(v) { return PT + (1 - (v - lo) / (hi - lo)) * (SH - PT - PB); }
    var d = '', k;
    for (k = 0; k < s.length; k++) d += (k ? 'L' : 'M') + X(s[k][0]).toFixed(1) + ',' + Y(s[k][1]).toFixed(1);
    var area = d + 'L' + X(tl).toFixed(1) + ',' + (SH - PB) + 'L' + X(s[0][0]).toFixed(1) + ',' + (SH - PB) + 'Z';
    var hi_ = -1;
    if (hovX >= 0) {
      var bd = 1e9;
      for (k = 0; k < s.length; k++) { var dd = Math.abs(X(s[k][0]) - hovX); if (dd < bd) { bd = dd; hi_ = k; } }
    }
    var p = hi_ >= 0 ? s[hi_] : s[s.length - 1];
    var chg = (s[s.length - 1][1] - s[0][1]) / s[0][1] * 100;
    var cc = chg >= 0 ? '#22c55e' : '#ef4444';
    var usdTxt = usdR ? (p[1] * usdR).toLocaleString('de-DE', { maximumFractionDigits: 0 }) + ' $' : '';
    var head = '<div style="display:flex;justify-content:space-between;align-items:flex-start;height:36px;font-size:12px;color:' + GR + '">' +
      '<span>Bitcoin · 24 h' + (hi_ >= 0 ? ' · ' + fmtD(p[0]) : '') + '</span>' +
      '<span style="display:flex;gap:6px;align-items:baseline"><span style="text-align:left"><b style="font-size:15px;color:' + OR + '">' + fmtP(p[1]) + '</b><br><span style="font-size:13px;color:#cbd5e1">' + usdTxt + '</span></span>' +
      '<span style="color:' + cc + '">' + (chg >= 0 ? '+' : '') + chg.toLocaleString('de-DE', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + ' %</span></span></div>';
    var g = '<defs><linearGradient id="thosBtcG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + OR + '" stop-opacity=".30"/><stop offset="1" stop-color="' + OR + '" stop-opacity="0"/></linearGradient></defs>';
    g += '<path d="' + area + '" fill="url(#thosBtcG)"/><path d="' + d + '" fill="none" stroke="' + OR + '" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>';
    g += '<text x="4" y="' + (PT + 9) + '" font-size="10" fill="' + OR + '" opacity=".8">' + fmtP(hi - pd) + '</text>';
    g += '<text x="4" y="' + (SH - PB - 3) + '" font-size="10" fill="' + OR + '" opacity=".8">' + fmtP(lo + pd) + '</text>';
    g += '<text x="3" y="' + (SH - 2) + '" font-size="10" fill="#9a9aaa">vor 24 h</text>';
    g += '<text x="' + (w / 2) + '" y="' + (SH - 2) + '" font-size="10" text-anchor="middle" fill="#9a9aaa">vor 12 h</text>';
    g += '<text x="' + (w - 3) + '" y="' + (SH - 2) + '" font-size="10" text-anchor="end" fill="#9a9aaa">jetzt</text>';
    g += '<line x1="' + (w / 2) + '" x2="' + (w / 2) + '" y1="' + PT + '" y2="' + (SH - PB) + '" stroke="#9a9aaa" stroke-dasharray="2 4" opacity=".25"/>';
    if (hi_ >= 0) {
      g += '<line x1="' + X(p[0]).toFixed(1) + '" x2="' + X(p[0]).toFixed(1) + '" y1="' + PT + '" y2="' + (SH - PB) + '" stroke="#9a9aaa" stroke-dasharray="3 3" opacity=".6"/>';
      g += '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="4" fill="' + OR + '" stroke="#fff" stroke-width="1.5"/>';
    } else {
      g += '<circle cx="' + X(tl).toFixed(1) + '" cy="' + Y(s[s.length - 1][1]).toFixed(1) + '" r="3.5" fill="' + OR + '"/>';
    }
    box.innerHTML = head + '<svg width="' + w + '" height="' + SH + '" style="display:block">' + g + '</svg>';
  }
  function tick() {
    if (!layout()) return;
    var s = series(), w = box.clientWidth, h = box.clientHeight;
    var sg = [s.length, s.length ? s[s.length - 1][1] : 0, s.length ? Math.floor(s[s.length - 1][0] / 30000) : 0, dayStart(), w, h, Math.round(hovX)].join('|');
    if (sg === sig) return;
    sig = sg;
    if (s.length < 2 || w < 60) { box.innerHTML = '<div style="font-size:12px;color:var(--text-color-secondary)">Bitcoin-Chart lädt …</div>'; return; }
    draw(s, w, h);
  }
  function schedule() {
    if (raf) return;
    raf = true;
    requestAnimationFrame(function () { raf = false; tick(); });
  }
  loadHist(); loadLive();
  setInterval(loadHist, 60000);
  setInterval(loadLive, 10000);
  setInterval(tick, 1000);
  window.addEventListener('resize', schedule);
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
})();
/* /thos-btcchart */

/* thos-footer: SoloMiningNode Germany + Version + Hinweis auf Public Pool unten auf der Startseite */
(function () {
  var GH = 'https://github.com/benjamin-wilson/public-pool';
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-thos-gh]') : null;
    if (t) { window.open(GH, '_blank', 'noopener'); }
  });
  function render() {
    var ex = document.getElementById('thos-footer');
    if (/\/app\//.test(location.hash)) { if (ex) ex.remove(); return; }
    if (ex && ex.parentNode === document.body && ex === document.body.lastElementChild) return;
    if (ex) ex.remove();
    var el = document.createElement('div');
    el.id = 'thos-footer';
    el.style.cssText = 'text-align:center;padding:28px 16px 36px;color:var(--text-color-secondary)';
    el.innerHTML = '<div style="font-size:14px;font-weight:600">SoloMiningNode Germany</div>' +
      '<div style="font-size:12px;margin-top:4px">11.2026 \u00B7 Version: 1.0.14</div>' +
      '<div style="font-size:12px;margin-top:8px">Basiert auf <span data-thos-gh="1" style="cursor:pointer;text-decoration:underline">Public Pool \u00B7 GitHub</span></div>';
    document.body.appendChild(el);
  }
  setInterval(render, 1000);
  window.addEventListener('hashchange', render);
  render();
})();
/* /thos-footer */
/* thos-blockstrip: Blockreihe wie mempool.space (in Arbeit | bestaetigt, Pool darunter) */
(function () {
  var NP = 2, N = 15, OWNNAME = 'SoloMiningNode', slideW = 114;
  var blocks = [], nextInfo = null, net = null, ownH = {}, animTop = null, wsDelay = 2000, lastRest = 0, lastInfo = 0;
  try {
    var c0 = JSON.parse(localStorage.getItem('thos-blockstrip') || 'null');
    if (c0 && Array.isArray(c0.b)) { blocks = c0.b; nextInfo = Array.isArray(c0.n) ? c0.n : null; }
  } catch (e) {}
  try {
    var st = document.createElement('style');
    st.textContent =
      '@keyframes thosBIn{from{opacity:0}to{opacity:1}}' +
      '#thos-blocks .thos-strip{display:flex;align-items:flex-start;gap:10px}' +
      '#thos-blocks .thos-bcol{display:flex;flex-direction:column;align-items:center;width:var(--bw,104px);flex:0 0 var(--bw,104px)}' +
      '#thos-blocks .thos-conf{flex:1 1 auto;min-width:0;overflow:hidden;padding:18px 0 6px 0;margin-top:-18px}' +
      '#thos-blocks .thos-confin{display:flex;gap:10px;will-change:transform}' +
      '#thos-blocks .thos-lab{font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:var(--text-color-secondary);height:14px;margin-bottom:6px;white-space:nowrap}' +
      '#thos-blocks .thos-blk{box-sizing:border-box;width:var(--bw,104px);height:104px;border-radius:14px;padding:10px 6px;display:flex;flex-direction:column;align-items:center;text-align:center;position:relative;color:#e5e7eb;background:#1b2434;border:1px solid rgba(255,255,255,.08)}' +
      '#thos-blocks .fx{position:absolute;left:0;right:0;bottom:0;height:var(--p,40%);opacity:.34;pointer-events:none;overflow:hidden;border-radius:0 0 13px 13px;transition:height .6s ease}' +
      '#thos-blocks .fx i{position:absolute;left:0;right:0;top:0;bottom:0;background:linear-gradient(0deg,var(--c,#8a5410),#E08A1A);border-top:2px solid rgba(255,196,110,.75)}' +
      '#thos-blocks .tick{position:absolute;right:0;width:7px;height:1px;background:rgba(255,255,255,.35);z-index:1}' +
      '#thos-blocks .thos-blk>*:not(.fx):not(.tick):not(.tm):not(.thos-badge){position:relative;text-shadow:0 1px 3px rgba(0,0,0,.85)}' +
      '#thos-blocks .thos-blk .h{font-size:14px;font-weight:800;color:#F7931A;letter-spacing:.01em}' +
      '#thos-blocks .thos-blk .f{font-size:10.5px;font-weight:700;color:#4ade80;background:rgba(8,16,12,.7);border-radius:10px;padding:1px 7px;margin-top:5px}' +
      '#thos-blocks .thos-blk .sz{font-size:10.5px;color:#e2e8f0;margin-top:6px}' +
      '#thos-blocks .thos-blk .tx{font-size:10.5px;color:#cbd5e1;margin-top:1px}' +
      '#thos-blocks .thos-blk .tm{position:absolute;bottom:6px;font-size:10px;color:#f1f5f9}' +
      '#thos-blocks .thos-next{border:2px dashed #F7931A;background:rgba(247,147,26,.08);box-shadow:0 0 14px rgba(247,147,26,.2)}' +
      '#thos-blocks .thos-q .fx{display:none}' +
      '#thos-blocks .thos-q{border:2px dashed rgba(247,147,26,.45);box-shadow:none;background:rgba(247,147,26,.04)}' +
      '#thos-blocks .thos-q .tm{color:#94a3b8;font-weight:400}' +
      '#thos-blocks .thos-next .tm{color:#F7931A;font-weight:600}' +
      '#thos-blocks .own .thos-blk{background:#3a2406;border:2px solid #ffb85c;box-shadow:0 0 18px rgba(247,147,26,.5)}' +
      '#thos-blocks .own .thos-blk .fx{opacity:.6}' +
      '#thos-blocks .own .thos-blk .h,#thos-blocks .own .thos-blk .tx,#thos-blocks .own .thos-blk .sz{color:#fff}' +
      '#thos-blocks .thos-badge{position:absolute;top:-9px;right:2px;background:#F7931A;color:#111;font-size:9px;font-weight:800;border-radius:10px;padding:2px 6px;z-index:2}' +
      '#thos-blocks .thos-pool{margin-top:8px;font-size:11px;display:flex;align-items:center;gap:5px;white-space:nowrap;color:var(--text-color)}' +
      '#thos-blocks .own .thos-pool{color:#F7931A;font-weight:700}' +
      '#thos-blocks .thos-dot{width:18px;height:18px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:9px;font-weight:800;color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.25);object-fit:contain;background:#fff}' +
      '#thos-blocks .thos-sep{width:0;border-left:2px dotted #6b7280;align-self:stretch;margin-top:20px;flex:0 0 0}' +
      '#thos-blocks .thos-new{animation:thosBIn .6s ease}';
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}

  function home() { return !/\/app\//.test(location.hash || ''); }
  function nf(n, d) { return Number(n).toLocaleString('de-DE', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function save() { try { localStorage.setItem('thos-blockstrip', JSON.stringify({ b: blocks, n: nextInfo })); } catch (e) {} }
  function norm(b) {
    if (!b || typeof b.height !== 'number') return null;
    var ex = b.extras || {};
    return { h: b.height, t: b.timestamp, tx: b.tx_count, sz: b.size, w: b.weight, fee: (ex.medianFee != null ? ex.medianFee : null), pool: (ex.pool && ex.pool.name) || '', slug: (ex.pool && ex.pool.slug) || '' };
  }
  function merge(list) {
    var map = {};
    blocks.forEach(function (b) { map[b.h] = b; });
    list.forEach(function (b) { if (b) map[b.h] = b; });
    blocks = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.h - a.h; }).slice(0, N);
    save(); draw();
  }
  function isOwn(b) { return !!ownH[b.h] || /solominingnode/i.test(b.pool || ''); }
  function ago(t) {
    var s = Math.max(0, Math.floor(Date.now() / 1000 - t));
    if (s < 90) return 'gerade eben';
    var m = Math.floor(s / 60);
    if (m < 60) return 'vor ' + m + ' Min.';
    var h = Math.floor(m / 60);
    if (h < 48) return 'vor ' + h + ' Std.';
    return 'vor ' + Math.floor(h / 24) + ' Tg.';
  }
  function feeTxt(f) { return (f == null || isNaN(f)) ? '–' : '~ ' + nf(f, f < 10 ? 1 : 0); }
  function colFor(f) { f = f || 0; return f <= 2 ? '#8a5410' : (f <= 5 ? '#a8650f' : (f <= 10 ? '#c47810' : (f <= 20 ? '#dd8a12' : '#F7931A'))); }
  var HEX = '<svg width="12" height="12" viewBox="110 45 180 210"><polygon points="200,50 286.6,100 286.6,200 200,250 113.4,200 113.4,100" fill="#F7931A"/><polygon points="200,76 264,113 264,187 200,224 136,187 136,113" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="10"/></svg>';

  var maxTx = 1;
  function pct(t) { return Math.max(12, Math.min(100, Math.round(((t || 0) / maxTx) * 100))); }
  function fill(b) { return pct(b.tx); }
  function letter(n) {
    n = String(n || '?'); var h = 0, i;
    for (i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) % 360;
    var ch = (n.replace(/[^A-Za-z0-9]/g, '').charAt(0) || '?').toUpperCase();
    return '<span class="thos-dot" style="background:hsl(' + h + ',48%,40%)">' + esc(ch) + '</span>';
  }
  function dot(n, slug) {
    if (slug && /^[a-z0-9_-]+$/i.test(slug)) return '<img class="thos-dot thos-logo" data-n="' + esc(n) + '" alt="" src="https://mempool.space/resources/mining-pools/' + slug + '.svg">';
    return letter(n);
  }
  function logoFix(root) {
    var im = root.querySelectorAll('img.thos-logo');
    for (var i = 0; i < im.length; i++) (function (el) {
      el.addEventListener('error', function () { var d = document.createElement('div'); d.innerHTML = letter(el.getAttribute('data-n')); if (el.parentNode) el.parentNode.replaceChild(d.firstChild, el); });
    })(im[i]);
  }
  var FX = '<div class="fx"><i></i></div>';
  function confCol(b, first, isNew) {
    var own = isOwn(b);
    var pool = own ? HEX + OWNNAME : dot(b.pool, b.slug) + esc(!b.pool || /^unknown$/i.test(b.pool) ? 'Unbekannt' : b.pool);
    return '<div class="thos-bcol' + (own ? ' own' : '') + (isNew ? ' thos-new' : '') + '">' +
      '<div class="thos-lab">' + (first ? 'bestätigt' : '') + '</div>' +
      '<div class="thos-blk" style="--c:' + colFor(b.fee) + ';--p:' + fill(b) + '%" title="' + nf(b.tx || 0) + ' Transaktionen">' + (own ? '<span class="thos-badge">DEIN POOL</span>' : '') + FX + '<span class="tick" style="bottom:25%"></span><span class="tick" style="bottom:50%"></span><span class="tick" style="bottom:75%"></span>' +
      '<div class="h">' + nf(b.h) + '</div><div class="f">' + feeTxt(b.fee) + ' sat/vB</div>' +
      '<div class="sz">' + (b.sz ? nf(b.sz / 1e6, 2) + ' MB' : '') + '</div><div class="tx">' + (b.tx != null ? nf(b.tx) + ' Tx' : '') + '</div>' +
      '<div class="tm" data-ts="' + b.t + '">' + ago(b.t) + '</div></div>' +
      '<div class="thos-pool">' + pool + '</div></div>';
  }
  function nextCol(h, tx, idx) {
    var inf = nextInfo && nextInfo[idx] || {}, f = inf.fee, sz = inf.sz;
    if (tx == null && inf.tx != null) tx = inf.tx;
    var first = idx === 0;
    return '<div class="thos-bcol"><div class="thos-lab">' + (first ? 'in Arbeit' : (idx === NP - 1 ? 'Warteschlange' : '')) + '</div>' +
      '<div class="thos-blk thos-next' + (first ? '' : ' thos-q') + '" style="--p:' + pct(tx) + '%">' + FX + '<div class="h">' + (h ? nf(h) : '…') + '</div><div class="f">' + feeTxt(f) + ' sat/vB</div>' +
      '<div class="sz">' + (sz ? nf(sz / 1e6, 2) + ' MB' : '') + '</div><div class="tx">' + (tx != null ? nf(tx) + ' Tx' : '') + '</div>' +
      '<div class="tm">' + (first ? 'wird gemint …' : 'wartet …') + '</div></div><div class="thos-pool">&nbsp;</div></div>';
  }

  function nextData() {
    var top = blocks.length ? blocks[0].h : null, h = null, tx = null;
    if (net && net.blocks) {
      h = (net.next && net.next.height) || (net.blocks + 1);
      tx = net.currentblocktx;
      if (tx == null && net.next) tx = net.next.txs != null ? net.next.txs : net.next.transactions;
      if (tx != null && isNaN(Number(tx))) tx = null;
    } else if (top != null) { h = top + 1; }
    return { h: h, tx: tx };
  }

  function draw() {
    var wrap = document.getElementById('thos-blocks');
    if (!home()) { if (wrap) wrap.remove(); return; }
    var core = document.getElementById('thos-core');
    if (!core) return;
    var host = core.closest('.col-12') || core;
    if (!wrap || !wrap.isConnected) {
      wrap = document.createElement('div');
      wrap.id = 'thos-blocks';
      wrap.className = 'col-12';
      wrap.innerHTML = '<div class="card" style="padding:12px 16px"><h5 style="margin:0 0 .75rem">Blöcke</h5><div class="thos-body"></div></div>';
    }
    if (host.nextElementSibling !== wrap) host.parentNode.insertBefore(wrap, host.nextSibling);
    if (!blocks.length && !net) return;
    maxTx = Math.max.apply(null, blocks.map(function (b) { return b.tx || 0; }).concat(1));
    var nd = nextData();
    var key = blocks.map(function (b) { return b.h + '|' + (b.pool || '') + '|' + (isOwn(b) ? 1 : 0) + '|' + b.fee + '|' + b.tx; }).join(',') + '#' + nd.h + '|' + nd.tx + '|' + JSON.stringify(nextInfo);
    var body = wrap.querySelector('.thos-body');
    if (wrap.getAttribute('data-k') === key) { fit(body); return; }
    wrap.setAttribute('data-k', key);
    var top = blocks.length ? blocks[0].h : null;
    var animate = animTop !== null && top !== null && top > animTop;
    var pend = ''; for (var q = NP - 1; q >= 0; q--) pend += nextCol(nd.h != null ? nd.h + q : null, q === 0 ? nd.tx : null, q);
    body.innerHTML = '<div class="thos-strip">' + pend + '<div class="thos-sep"></div><div class="thos-conf"><div class="thos-confin">' +
      blocks.map(function (b, i) { return confCol(b, i === 0, animate && i === 0); }).join('') + '</div></div></div>';
    logoFix(body);
    fit(body);
    if (animate) {
      var inn = body.querySelector('.thos-confin');
      inn.style.transition = 'none';
      inn.style.transform = 'translateX(-' + slideW + 'px)';
      void inn.offsetWidth;
      inn.style.transition = 'transform .6s ease';
      inn.style.transform = 'translateX(0)';
    }
    if (top !== null) animTop = top;
  }
  function fit(body) {
    var strip = body.querySelector('.thos-strip'), inn = body.querySelector('.thos-confin');
    if (!strip || !inn) return;
    var W = strip.clientWidth, cols = inn.children, t = Math.max(NP + 1, Math.min(Math.floor((W + 10) / 114), NP + cols.length));
    var bw = Math.floor(((W - (t - 1) * 10 - 12) / t) * 10) / 10;
    strip.style.setProperty('--bw', bw + 'px');
    slideW = bw + 10;
    for (var i = 0; i < cols.length; i++) cols[i].style.display = i < t - NP ? '' : 'none';
  }
  window.addEventListener('resize', function () { var k = document.getElementById('thos-blocks'); if (k) { k.removeAttribute('data-k'); draw(); } });

  function setNext(m) { nextInfo = m.slice(0, NP).map(function (x) { return { fee: x.medianFee, sz: x.blockSize || x.blockVSize, tx: x.nTx }; }); save(); draw(); }
  function getJ(url, ok) {
    fetch(url, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(ok).catch(function () {});
  }
  function loadNet() {
    getJ('/api/network', function (n) {
      if (n && n.blocks) {
        net = n;
        if (blocks.length && n.blocks > blocks[0].h && Date.now() - lastRest > 1500) { loadRest(); loadInfo(); }
        draw();
      }
    });
  }
  function loadRest() {
    lastRest = Date.now();
    getJ('https://mempool.space/api/v1/blocks', function (l) { if (Array.isArray(l)) merge(l.map(norm)); });
  }
  function loadFees() {
    getJ('https://mempool.space/api/v1/fees/mempool-blocks', function (m) {
      if (Array.isArray(m) && m[0]) { setNext(m); }
    });
  }
  function loadInfo() {
    lastInfo = Date.now();
    getJ('/api/info', function (j) {
      var changed = false;
      ((j && j.blockData) || []).forEach(function (x) { if (x && typeof x.height === 'number' && !ownH[x.height]) { ownH[x.height] = 1; changed = true; } });
      if (changed) { var k = document.getElementById('thos-blocks'); if (k) k.removeAttribute('data-k'); draw(); }
    });
  }
  function connect() {
    var ws;
    try { ws = new WebSocket('wss://mempool.space/api/v1/ws'); } catch (e) { return; }
    ws.onopen = function () { wsDelay = 2000; try { ws.send(JSON.stringify({ action: 'want', data: ['blocks', 'mempool-blocks'] })); } catch (e) {} };
    ws.onmessage = function (ev) {
      var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
      if (d && Array.isArray(d.blocks)) merge(d.blocks.map(norm));
      if (d && d.block) { merge([norm(d.block)]); loadInfo(); }
      var mb = d && d['mempool-blocks'];
      if (Array.isArray(mb) && mb[0]) { setNext(mb); }
    };
    ws.onclose = function () { setTimeout(connect, wsDelay); wsDelay = Math.min(30000, wsDelay * 2); };
    ws.onerror = function () { try { ws.close(); } catch (e) {} };
  }

  new MutationObserver(function () {
    var w = document.getElementById('thos-blocks'), c = document.getElementById('thos-core');
    if (home() && c && (!w || !w.isConnected)) draw();
    else if (!home() && w) w.remove();
  }).observe(document.body || document.documentElement, { childList: true, subtree: true });

  setInterval(draw, 1000);
  setInterval(function () {
    var el = document.querySelectorAll('#thos-blocks [data-ts]');
    for (var i = 0; i < el.length; i++) { var t = ago(Number(el[i].getAttribute('data-ts'))); if (el[i].textContent !== t) el[i].textContent = t; }
  }, 20000);
  setInterval(loadNet, 3000);
  setInterval(loadRest, 10000);
  setInterval(loadFees, 10000);
  setInterval(function () { if (Date.now() - lastInfo > 60000) loadInfo(); }, 15000);
  loadNet(); loadRest(); loadFees(); loadInfo(); connect(); draw();
})();

/* thos-rejwork: Abgelehnte Arbeit (alle Miner, gelb) in der Kachel Worker-Arbeit */
(function () {
  if (window.__thosRejWork) return;
  window.__thosRejWork = 1;
  var rw = null, tw = 0;
  try { var c0 = JSON.parse(localStorage.getItem('thos-rejwork') || 'null'); if (c0 && +c0.v >= 0) rw = c0; } catch (e) {}
  var U = [[1e18, 'E'], [1e15, 'P'], [1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k']];
  function fmt(v) {
    for (var i = 0; i < U.length; i++) {
      if (v >= U[i][0]) return (v / U[i][0]).toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' ' + U[i][1];
    }
    return Math.round(v).toLocaleString('de-DE');
  }
  function load() {
    fetch(window.__thosS + '/total.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) { if (d && +d.difficulty > 0) tw = +d.difficulty; }).catch(function () {});
    fetch(window.__thosS + '/rejected.json?days=1', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.rej_work !== undefined && +d.rej_work >= 0) {
          rw = { v: +d.rej_work, est: +d.rej_work_est || 0 };
          try { localStorage.setItem('thos-rejwork', JSON.stringify(rw)); } catch (e) {}
        }
      })
      .catch(function () {});
  }
  function draw() {
    var card = document.getElementById('thos-overview');
    if (!card) return;
    var t = card.querySelector('[data-ov-tile="work"]');
    if (!t) return;
    var el = t.querySelector('[data-ov-rw]');
    if (!el) {
      el = document.createElement('div');
      el.setAttribute('data-ov-rw', '1');
      el.innerHTML = '<div data-rw-a style="font-size:12px;margin-top:8px;color:#22c55e"></div><div style="font-size:12px;margin-top:6px;color:var(--text-color-secondary)">Abgelehnte Arbeit</div><div data-rw-v style="font-size:18px;font-weight:600;line-height:1.2;color:#eab308">...</div><div data-rw-p style="font-size:12px;margin-top:2px;color:#eab308;opacity:.85"></div>';
      t.appendChild(el);
    }
    var v = el.querySelector('[data-rw-v]');
    var txt = rw ? fmt(rw.v) : '...';
    if (v.textContent !== txt) v.textContent = txt;
    var ae = el.querySelector('[data-rw-a]');
    if (ae) { var atx = (rw && tw > 0) ? (tw / (tw + rw.v) * 100).toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' % akzeptiert' : ''; if (ae.textContent !== atx) ae.textContent = atx; }
    var pe = el.querySelector('[data-rw-p]');
    if (pe) { var ptx = (rw && tw > 0) ? (rw.v / tw * 100).toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' % abgelehnt' : ''; if (pe.textContent !== ptx) pe.textContent = ptx; }
    var tip = rw && rw.est > 0 ? 'davon geschätzt (ältere Ablehnungen ohne gespeicherte Difficulty): ' + fmt(rw.est) : '';
    if (el.title !== tip) el.title = tip;
  }
  setInterval(draw, 500);
  setInterval(load, 10000);
  load();
})();
/* /thos-rejwork */

/* thos-nosub: Prozentzeile "der Netzwerk-Difficulty" in der Kachel Worker-Arbeit ausblenden */
(function () {
  if (document.getElementById('thos-nosub')) return;
  var st = document.createElement('style');
  st.id = 'thos-nosub';
  st.textContent = '[data-ov-tile="work"] [data-ov-sub="work"]{display:none !important}';
  document.head.appendChild(st);
})();
/* /thos-nosub */
