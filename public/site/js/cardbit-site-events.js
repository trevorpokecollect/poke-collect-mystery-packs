/*
 * Cardbit standalone site: event banner + Limited pack badges (F11, Trevor Nov 30 2026).
 * Data: /api/events (live and upcoming Double XP / Double Sparks events, Limited packs). Loaded with the app nav.
 * Styles: public/site/css/cardbit-site-events.css.
 */
(function () {
  'use strict';
  if (window.CardbitEvents) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let data = null, skew = 0;
  const now = () => Date.now() + skew;
  function left(iso) {
    const ms = Math.max(0, Date.parse(iso) - now());
    const d = Math.floor(ms / 86400000), h = Math.floor(ms % 86400000 / 3600000), m = Math.floor(ms % 3600000 / 60000);
    return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : Math.max(1, m) + 'm';
  }
  const when = iso => new Date(iso).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) + ' CT';
  const what = e => (e.kind === 'double_xp' ? (e.multiplier === 2 ? '2× XP' : e.multiplier + '× XP') : (e.multiplier === 2 ? '2× Sparks' : e.multiplier + '× Sparks')) + ' on Every Paid Pack';

  function banner() {
    const evs = (data?.events || []).filter(e => Date.parse(e.endsAt) > now());
    const live = evs.filter(e => Date.parse(e.startsAt) <= now());
    const soon = evs.filter(e => Date.parse(e.startsAt) > now() && Date.parse(e.startsAt) - now() < 48 * 3600000);
    const pick = live[0] || soon[0];
    let bar = document.querySelector('.cbe-bar');
    if (!pick || /^\/open(\/|$)/.test(location.pathname)) { bar?.remove(); return; }
    const head = document.querySelector('#cardbit-store .cb-header, .cb-header');
    if (!head) return;
    if (!bar) { bar = document.createElement('div'); bar.className = 'cbe-bar'; bar.setAttribute('role', 'status'); }
    if (bar.previousElementSibling !== head) head.after(bar);
    const isLive = live.includes(pick);
    const html = '<div class="cb-wrap cbe-inner"><span class="cbe-bolt" aria-hidden="true">⚡</span><strong>' + esc(pick.title) + '</strong><span>' + esc(what(pick)) + '</span>' +
      '<span class="cbe-time">' + (isLive ? 'Ends in ' + left(pick.endsAt) : 'Starts ' + esc(when(pick.startsAt))) + '</span>' +
      (isLive ? '<a href="/packs">Open Packs</a>' : '') + '</div>';
    if (bar.innerHTML !== html) bar.innerHTML = html;
  }

  function badges() {
    for (const p of data?.limited || []) {
      if (Date.parse(p.until) <= now()) continue;
      const text = esc(p.label) + ' · ' + left(p.until) + ' Left';
      const sel = 'a[href$="/packs/' + CSS.escape(p.id) + '"]';
      for (const a of document.querySelectorAll(sel)) {
        const tile = a.closest('.cb-pack-tile');
        if (!tile) continue;
        let b = tile.querySelector('.cbe-limited');
        if (!b) { b = document.createElement('span'); b.className = 'cbe-limited'; tile.prepend(b); }
        if (b.innerHTML !== text) b.innerHTML = text;
      }
      if (location.pathname.replace(/\/+$/, '') === '/packs/' + p.id) {
        const h1 = document.querySelector('.cb-detail-copy h1');
        if (h1) {
          let b = h1.parentElement.querySelector('.cbe-limited-chip');
          if (!b) { b = document.createElement('p'); b.className = 'cbe-limited-chip'; h1.after(b); }
          const t = '⏳ ' + esc(p.label) + ' Edition · Available for ' + left(p.until) + ' More';
          if (b.innerHTML !== t) b.innerHTML = t;
        }
      }
    }
  }

  async function load() {
    try {
      const r = await fetch('/api/events', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!r.ok) return;
      data = await r.json();
      if (data.now) skew = Date.parse(data.now) - Date.now();
      draw();
    } catch (e) { /* offline */ }
  }
  let queued = false;
  function draw() {
    if (queued || !data) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; banner(); badges(); });
  }
  function start() {
    load();
    setInterval(load, 5 * 60 * 1000);
    setInterval(draw, 30 * 1000);
    new MutationObserver(() => draw()).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  window.CardbitEvents = { reload: load };
})();
