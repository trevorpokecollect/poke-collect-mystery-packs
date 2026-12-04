/*
 * Cardbit standalone site: event banner + Limited pack badges (F11, Trevor Nov 30 2026) + stock chips (Dec 4 2026).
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
        // The countdown sits in the chip row under the pack's title (Dec 4 2026): as a corner badge on the pack art it
        // covered the title on phones. Tiles without a title row keep the corner badge.
        const row = tile.querySelector('.cb-edition-name');
        let b = tile.querySelector('.cbe-limited');
        if (row) {
          if (b && b.parentElement !== row) { b.remove(); b = null; }
          if (!b) { b = document.createElement('span'); b.className = 'cbe-limited cbe-limited-inrow'; row.querySelector('.cbs-stockchip') ? row.querySelector('.cbs-stockchip').before(b) : row.append(b); }
        } else if (!b) { b = document.createElement('span'); b.className = 'cbe-limited'; tile.prepend(b); }
        // In the row the label and "Left" sit in spans so phones can show just "⏳ 14d 8h" on the pack art.
        const t = row ? '⏳&nbsp;<span class="cbe-x">' + esc(p.label) + '&nbsp;·&nbsp;</span>' + left(p.until).replace(' ', '&nbsp;') + '<span class="cbe-x">&nbsp;Left</span>' : text;
        if (b.innerHTML !== t) b.innerHTML = t;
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
  // Stock chips (Trevor, Dec 4 2026): "Only N Left" when few packs remain, else "Just Restocked" after a restock.
  // Truthful from the live store state: remaining = packs that can still be filled (the draw's own count).
  // Restocks (staff Publish Restock and the automatic buyback / Auto-Fill restocks) count when, within the last hour,
  // they added at least 10 cards and 10% of the pool. Trevor (Dec 4 2026): automatic restocks run all day, so the tag
  // stays up 1 hour at most. Reshuffles, pool resets and prize-pool loans are not restocks.
  const LOW_STOCK = 25, RESTOCK_WINDOW = 3600000;
  function stockLabel(p) {
    const left = Number(p.remaining);
    if (!Number.isFinite(left) || left <= 0) return null;
    if (left <= LOW_STOCK) return { cls: 'is-low', text: 'Only ' + left.toLocaleString('en-US') + ' Left' };
    let added = 0, size = 0;
    for (const r of p.restocks || []) {
      if (!r || r.starting || !r.at || now() - Date.parse(r.at) > RESTOCK_WINDOW) continue;
      if (/^(Reshuffle|Pool Reset|Lent To|Borrowed From)/i.test(String(r.note || ''))) continue;
      added += Number(r.added) || 0;
      size = Math.max(size, Number(r.poolSize) || 0);
    }
    if (added >= 10 && added >= size * 0.1) return { cls: 'is-new', text: 'Just Restocked', html: '<span class="cbe-x">Just</span>Restocked' };
    return null;
  }
  function stockChips() {
    const list = window.CardbitPackStock;
    if (!Array.isArray(list)) return;
    for (const p of list) {
      const label = stockLabel(p);
      const html = label ? (label.html || esc(label.text)) : '';
      for (const box of document.querySelectorAll('[data-edition-info="' + CSS.escape(p.id) + '"] .cb-edition-name')) {
        let chip = box.querySelector('.cbs-stockchip');
        if (!label) { chip?.remove(); continue; }
        if (!chip) { chip = document.createElement('span'); box.append(chip); }
        const cls = 'cbs-stockchip ' + label.cls;
        if (chip.className !== cls) chip.className = cls;
        if (chip.innerHTML !== html) chip.innerHTML = html;
      }
      if (location.pathname.replace(/\/+$/, '') === '/packs/' + p.id) {
        const h1 = document.querySelector('.cb-detail-copy h1');
        let chip = h1?.parentElement.querySelector('.cbs-stockchip');
        if (!label || !h1) { chip?.remove(); continue; }
        if (!chip) { chip = document.createElement('p'); h1.after(chip); }
        const cls = 'cbs-stockchip cbs-stockchip-page ' + label.cls;
        if (chip.className !== cls) chip.className = cls;
        if (chip.innerHTML !== html) chip.innerHTML = html;
      }
    }
  }
  let queued = false;
  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; stockChips(); if (data) { banner(); badges(); } });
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
