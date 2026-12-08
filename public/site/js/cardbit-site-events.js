/*
 * Cardbit standalone site: event banner + Limited pack badges (F11, Trevor Nov 30 2026) + stock chips (Dec 4 2026).
 * Data: /api/events (live and upcoming Double XP / Double Sparks events, Limited packs). Loaded with the app nav.
 * Styles: public/site/css/cardbit-site-events.css.
 */
(function () {
  'use strict';
  if (window.CardbitEvents) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let data = null, skew = 0, slide = true;
  const now = () => Date.now() + skew;
  function left(iso) {
    const ms = Math.max(0, Date.parse(iso) - now());
    const d = Math.floor(ms / 86400000), h = Math.floor(ms % 86400000 / 3600000), m = Math.floor(ms % 3600000 / 60000);
    return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : Math.max(1, m) + 'm';
  }
  const when = iso => new Date(iso).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) + ' CT';
  const PACKS = { cobalt: 'Mystery Pack', prism: 'Booster Pack', gold: 'Gold Pack', ember: 'Japanese Pack', amethyst: 'Wildcard Pack' };
  // Same wording as dealText() in app/site/engage/events.server.ts (12 Days of Cardbit deals, Dec 2026).
  function what(e) {
    const n = e.multiplier, on = e.packId && PACKS[e.packId] ? ' on ' + PACKS[e.packId] + 's' : ' on Every Paid Pack';
    switch (e.kind) {
      case 'double_xp': return (n === 2 ? '2×' : n + '×') + ' XP' + on;
      case 'double_sparks': return (n === 2 ? '2×' : n + '×') + ' Sparks' + on;
      case 'free_shipping': return 'Every Ship Request Ships Free';
      case 'spark_shop_off': return n + '% Off Everything in the Spark Shop';
      case 'bits_back': return n + '% Back in Bonus Cardbits' + on + ' (Up to ' + Number(e.capBits || 0).toLocaleString('en-US') + ')';
      case 'mega_entries': return '+' + n + ' Mega Giveaway Entries for Each Paid Pack';
      case 'spin_sparks': return '+' + n + ' Bonus Sparks With Every Daily Spin';
      case 'sellback_bonus': return n + '% Sell Back on Cards Worth Up to ' + Number(e.capBits || 0).toLocaleString('en-US') + ' Cardbits';
      default: return '';
    }
  }
  const dealLink = e => e.series ? ['/holiday', 'See All Deals'] : e.kind === 'free_shipping' ? ['/ship-together', 'Ship Cards'] : e.kind === 'spark_shop_off' ? ['/sparks', 'Spark Shop'] : e.kind === 'spin_sparks' ? ['/rewards', 'Spin Now'] : e.kind === 'sellback_bonus' ? ['/vault', 'Sell Back'] : ['/packs', 'Open Packs'];

  function banner() {
    // Sell Back Bonus is a targeted offer: holders get a bell notice instead of the public bar (Trevor, Dec 6 2026).
    const evs = (data?.events || []).filter(e => Date.parse(e.endsAt) > now() && e.kind !== 'sellback_bonus');
    const live = evs.filter(e => Date.parse(e.startsAt) <= now());
    const soon = evs.filter(e => Date.parse(e.startsAt) > now() && Date.parse(e.startsAt) - now() < 48 * 3600000);
    // A 12 Days deal that pairs with Double Sparks (Day 7, Day 10) shows its main deal, not the Sparks half.
    const pick = live.find(e => e.kind !== 'double_sparks') || live[0] || soon[0];
    let bar = document.querySelector('.cbe-bar');
    const hol = data?.holiday;
    if ((!pick && !hol) || /^\/(open|holiday)(\/|$)/.test(location.pathname)) { bar?.remove(); return; }
    const head = document.querySelector('#cardbit-store .cb-header, .cb-header');
    if (!head) return;
    if (!bar) { bar = document.createElement('div'); bar.className = 'cbe-bar' + (slide ? ' is-new' : ''); bar.setAttribute('role', 'status'); slide = false; }
    if (bar.previousElementSibling !== head) head.after(bar);
    const isLive = pick && live.includes(pick);
    let html;
    // Holiday bar (Dec 7 2026 redesign, Trevor: "hard to read"): one clean line on a deep red/green ribbon with
    // twinkling lights. Desktop: gift art · title · "Door 7 Is Open" · +10 Entries chip · button. Phones keep the
    // door line and the button only, so it stays one thin row. Gift art is ChatGPT-made (icon rule, Dec 6 2026).
    const gift = '<img class="cbe-gift" src="/site/img/holiday/v2/icon-gift.webp" alt="" width="34" height="34" decoding="async">';
    if (!isLive && hol) {
      // Holiday events (Dec 7-25): today's Advent door when no deal is live.
      const n = Number(hol.door), ent = Number(hol.entries) || 10;
      html = '<div class="cb-wrap cbe-inner">' + gift + '<strong class="cbe-t">Holiday Advent Calendar</strong>' +
        '<span class="cbe-door">Door ' + n + ' Is Open</span>' +
        (hol.mega && n < 25 ? '<span class="cbe-ent" data-short="+' + ent + ' Entries">+' + ent + ' Mega Giveaway Entries</span>' : '') +
        '<a class="cbe-go" href="/holiday#advent">Open<span class="cbe-x"> Door ' + n + '</span></a></div>';
    } else if (pick.series) {
      const [href, cta] = dealLink(pick);
      html = '<div class="cb-wrap cbe-inner">' + gift + '<strong class="cbe-t">' + esc(pick.title) + '</strong>' +
        '<span class="cbe-door">' + esc(what(pick)) + '</span>' +
        '<span class="cbe-time">' + (isLive ? 'Ends in ' + left(pick.endsAt) : 'Starts ' + esc(when(pick.startsAt))) + '</span>' +
        (isLive ? '<a class="cbe-go" href="' + href + '">' + cta + '</a>' : '') + '</div>';
    } else {
      const [href, cta] = dealLink(pick);
      html = '<div class="cb-wrap cbe-inner"><span class="cbe-bolt" aria-hidden="true">⚡</span><strong>' + esc(pick.title) + '</strong><span>' + esc(what(pick)) + '</span>' +
        '<span class="cbe-time">' + (isLive ? 'Ends in ' + left(pick.endsAt) : 'Starts ' + esc(when(pick.startsAt))) + '</span>' +
        (isLive ? '<a href="' + href + '">' + cta + '</a>' : '') + '</div>';
    }
    const cls = 'cbe-bar' + ((!isLive && hol) || pick?.series ? ' cbe-hol' : '') + (bar.classList.contains('is-new') ? ' is-new' : '');
    if (bar.className !== cls) bar.className = cls;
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
      try { localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), data })); } catch (e) { /* private mode */ }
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
      if (/^(Reshuffle|Pool Reset|Lent To|Borrowed From|Fresh Shuffle)/i.test(String(r.note || ''))) continue;
      added += Number(r.added) || 0;
      size = Math.max(size, Number(r.poolSize) || 0);
    }
    if (added >= 10 && added >= size * 0.1) return { cls: 'is-new', text: 'Just Restocked', html: '<span class="cbe-x">Just</span>Restocked' };
    return null;
  }
  // New Chases (Trevor, Dec 7 2026): for 24 hours after a published "Fresh Shuffle" version that brought at least one
  // card new to the pack into its Epic or Legendary tier, the pack art shows a small "New Chases" notification badge
  // (dot icon made in ChatGPT). Truthful from Restock History: addedTiers counts the tiers of the cards that came in.
  const NEW_CHASES_WINDOW = 86400000;
  function newChases(p) {
    for (const r of p.restocks || []) {
      if (!r || !r.at || now() - Date.parse(r.at) > NEW_CHASES_WINDOW || !/^Fresh Shuffle/i.test(String(r.note || ''))) continue;
      const t = r.addedTiers || {};
      if ((Number(t.Epic) || 0) + (Number(t.Legendary) || 0) > 0) return true;
    }
    return false;
  }
  function chaseBadges(p) {
    const on = newChases(p);
    for (const box of document.querySelectorAll('[data-edition-info="' + CSS.escape(p.id) + '"]')) {
      const art = box.closest('.cb-pack-tile')?.querySelector('.cb-pack-art');
      if (!art) continue;
      let b = art.querySelector('.cbs-newchases');
      if (!on) { b?.remove(); continue; }
      if (!b) {
        b = document.createElement('span');
        b.className = 'cbs-newchases';
        b.innerHTML = '<img alt="" width="16" height="16" src="/site/img/promos/new-chases.png">New Chases';
        art.append(b);
      }
    }
  }
  function stockChips() {
    const list = window.CardbitPackStock;
    if (!Array.isArray(list)) return;
    for (const p of list) {
      chaseBadges(p);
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
  // Layout-shift pass (Dec 5 2026): the banner sits under the header, so drawing it only after /api/events answered
  // pushed every page down a moment after it appeared. The last answer (up to 10 minutes old) draws it right away;
  // the fresh answer then updates it in place. The very first visit slides it in instead of jumping.
  const CACHE = 'cbEventsCache';
  function cached() {
    try { const c = JSON.parse(localStorage.getItem(CACHE) || 'null'); if (c && c.data && Date.now() - c.at < 600000) return c.data; } catch (e) { /* none */ }
    return null;
  }
  function start() {
    if (!data) { const c = cached(); if (c) { data = c; if (c.now) skew = Date.parse(c.now) - Date.now(); slide = false; draw(); } }
    load();
    setInterval(load, 5 * 60 * 1000);
    setInterval(draw, 30 * 1000);
    new MutationObserver(() => draw()).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  window.CardbitEvents = { reload: load };
})();
