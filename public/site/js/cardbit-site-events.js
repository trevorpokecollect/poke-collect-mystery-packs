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
  // Pause Bars (Trevor, Dec 17 2026, after the Dec 15 bar loop froze phones): a staff switch, no deploy, that hides
  // every event/promo bar and countdown. Read from /api/events and polled from /api/bars every 20 s (~30 s to reach a
  // page); the last answer is remembered so a reload doesn't flash the bars. Events keep running, only bars hide.
  let paused = false;
  try { paused = localStorage.getItem('cbBarsPaused') === '1'; } catch (e) { /* private mode */ }
  window.CardbitBarsPaused = paused;
  document.documentElement.classList.toggle('cb-bars-paused', paused);
  function setPaused(v) {
    v = v === true;
    window.CardbitBarsPaused = v;
    document.documentElement.classList.toggle('cb-bars-paused', v);
    try { if (v) localStorage.setItem('cbBarsPaused', '1'); else localStorage.removeItem('cbBarsPaused'); } catch (e) { /* private mode */ }
    if (v !== paused) { paused = v; draw(); }
  }
  async function pollBars() {
    if (document.hidden) return;
    try { const r = await fetch('/api/bars', { credentials: 'same-origin', headers: { Accept: 'application/json' } }); if (r.ok) setPaused((await r.json()).paused === true); } catch (e) { /* offline */ }
  }
  function left(iso) {
    const ms = Math.max(0, Date.parse(iso) - now());
    const d = Math.floor(ms / 86400000), h = Math.floor(ms % 86400000 / 3600000), m = Math.floor(ms % 3600000 / 60000);
    return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : Math.max(1, m) + 'm';
  }
  const when = iso => new Date(iso).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) + ' CT';
  const PACKS = { cobalt: 'Mystery Pack', prism: 'Booster Pack', gold: 'Gold Pack', ember: 'Japanese Pack', amethyst: 'Wildcard Pack', 'booster-box': 'Booster Mystery Box', 'madness-box': 'Monday Madness', 'friday-five': 'Friday Five Pack' };
  const onPack = id => PACKS[id] ? ' on ' + PACKS[id] + (/Box$/.test(PACKS[id]) ? 'es' : 's') : ' on Every Paid Pack';
  // Same wording as dealText() in app/site/engage/events.server.ts (12 Days of Cardbit deals, Dec 2026).
  function what(e) {
    const n = e.multiplier, on = e.packId ? onPack(e.packId) : ' on Every Paid Pack';
    switch (e.kind) {
      case 'double_xp': return (n === 2 ? '2×' : n + '×') + ' XP' + on;
      case 'double_sparks': return (n === 2 ? '2×' : n + '×') + ' Sparks' + (e.packId ? on : ' on Packs, Missions & Pokédex'); // Dec 16 2026: site-wide covers missions too
      case 'free_shipping': return 'One Free Ship Request for Collectors Who’ve Bought Cardbits';
      // Trevor, Dec 17 2026: phones cut this line to "20% Off Everything i...", which read as a site-wide sale. Lead with the shop.
      case 'spark_shop_off': return 'Spark Shop ' + n + '% Off';
      case 'bits_back': return n + '% Back in Bonus Cardbits' + on + ' (Up to ' + Number(e.capBits || 0).toLocaleString('en-US') + ')';
      case 'mega_entries': return '+' + n + ' Mega Giveaway Entries for Each Paid Pack';
      case 'spin_sparks': return '+' + n + ' Bonus Sparks With Every Daily Spin';
      case 'sellback_bonus': return n + '% Sell Back on Cards Worth Up to ' + Number(e.capBits || 0).toLocaleString('en-US') + ' Cardbits';
      // Top-Up Bonus (Trevor, Dec 15 2026): +N% Bonus Cardbits on every top-up while it runs.
      case 'topup_bonus': return '+' + n + '% Bonus Cardbits on Every Top-Up' + (e.capBits ? ' (Up to ' + Number(e.capBits).toLocaleString('en-US') + ')' : '');
      // Free Pack Spin (Trevor, Dec 16 2026): a $N+ top-up earns one free pack spin.
      case 'topup_spin': return 'Free Pack With Your First $' + n + '+ Top-Up'; // "Call it a free pack, not a free spin" (Trevor, Dec 19 2026)
      // Double Giveaway Entries (Dec 17 2026): shows only in its banner above the packs, never this bar.
      case 'giveaway_entries': return n + '× Daily Giveaway Entries on Cardbits You Buy';
      case 'pack_sale': return n + '% Off' + (PACKS[e.packId] ? ' the ' + PACKS[e.packId] : '');
      // Slab Invasion (Trevor, Dec 14 2026): graded slabs inside regular packs for the event.
      case 'slab_invasion': { const names = String(e.packId || '').split(',').map(id => ({ grail: 'Grail', gold: 'Gold', collector: 'Collector', cobalt: 'Mystery', prism: 'Booster', ember: 'Japanese', amethyst: 'Wildcard', bit: 'Bit' }[id.trim()])).filter(Boolean);
        if (names.length >= 5) return 'Graded Slabs Hidden In Every Pack';
        return 'Graded Slabs Inside ' + (names.length ? names.length > 1 ? names.slice(0, -1).join(', ') + ' & ' + names.at(-1) : names[0] : 'Select') + ' Packs'; }
      default: return '';
    }
  }
  const dealLink = e => e.series ? ['/holiday', 'See All Deals'] : e.kind === 'free_shipping' ? ['/ship-together', 'Ship Cards'] : e.kind === 'spark_shop_off' ? ['/sparks', 'Spark Shop'] : e.kind === 'spin_sparks' ? ['/rewards', 'Spin Now'] : e.kind === 'sellback_bonus' ? ['/vault', 'Sell Back'] : ['/packs', 'Open Packs'];

  function banner() {
    if (paused) { document.querySelector('.cbe-bar')?.remove(); reserve(0); return; }
    // Sell Back Bonus is a targeted offer: holders get a bell notice instead of the public bar (Trevor, Dec 6 2026).
    // Slab Invasion has its own bar above Shop Packs only (Trevor, Dec 14 2026 5:02 PM CT: "This is the only banner we need").
    const evs = (data?.events || []).filter(e => Date.parse(e.endsAt) > now() && !['sellback_bonus', 'slab_invasion', 'free_pack_chance', 'power_surge'].includes(e.kind));
    // Free Pack Chance (Dec 26 2026) too: events never take this bar.
    // Pack Sales show only in their own bar (below); a not-yet-live one isn't announced.
    const ownSale = e => e.kind === 'pack_sale' || (e.kind === 'double_xp' && e.packId);
    const live = evs.filter(e => Date.parse(e.startsAt) <= now());
    const soon = evs.filter(e => Date.parse(e.startsAt) > now() && Date.parse(e.startsAt) - now() < 48 * 3600000);
    // A 12 Days deal that pairs with Double Sparks (Day 7, Day 10) shows its main deal, not the Sparks half.
    // Pack Sale (Trevor, Dec 13 2026): a live sale takes the bar, ahead of the Advent bar and other deals, paired with
    // a Double XP on the same pack ("5% Off + 2× XP").
    // Only for a pack this visitor can see (store state), so a Staff Test pack's sale never shows to customers.
    const seen = Array.isArray(window.CardbitPackStock) ? new Set(window.CardbitPackStock.map(p => p.id)) : null;
    // Trevor, Dec 13 2026 6:05 PM CT: "Remove the top sale banner, makes it seem like everything is 5% off": a pack sale
    // no longer takes this bar (the sale shows on that pack's own banner, tile and page); the Advent bar shows as usual.
    const sale = null && live.find(e => e.kind === 'pack_sale' && seen?.has(e.packId));
    // Slab Invasion (Dec 14 2026): while it runs it takes the bar, ahead of the day's 12 Days deal.
    const invasion = null;
    // Top-Up Bonus (Dec 15 2026): a live one takes the bar, ahead of the Advent bar and the day's 12 Days deal.
    const topup = live.find(e => e.kind === 'topup_bonus');
    // Free Pack Spin (Dec 16 2026): a live one takes the bar next, with a Buy Cardbits button.
    const spinEv = live.find(e => e.kind === 'topup_spin');
    const hol = data?.holiday;
    // New Year Countdown (Dec 26-Jan 1): takes the Holiday bar's place, never both.
    const ny = !hol && data?.countdown;
    // Build-A-BitBot (Jan 2-28 2027): the same place, once the countdown is over.
    const bot = !hol && !ny && data?.buildBot;
    // Trevor, Dec 17 2026 10:41 AM CT (standing): events never replace existing banners. Top-Up Bonus and Free Pack Spin
    // show only in their larger banner above the packs, and while the Holiday Event runs its bar stays (only its own
    // 12 Days deals show in it).
    const own = e => ownSale(e) || e.kind === 'topup_bonus' || e.kind === 'topup_spin' || e.kind === 'giveaway_entries';
    // Trevor, Dec 21 2026: today's 12 Days deal moved to its own slim bar above the packs (storefront holidayBar), so the
    // ribbon keeps today's Advent door while the Holiday Event runs.
    const can = e => !own(e) && !hol && !ny && !bot && !e.series;
    const pick = sale || invasion || live.find(e => e.kind !== 'double_sparks' && can(e)) || live.find(can) || soon.find(can);
    let bar = document.querySelector('.cbe-bar');
    const skip = /^\/(open|holiday|new-year|build-a-bitbot)(\/|$)/.test(location.pathname);
    if ((!pick && !hol && !ny && !bot) || skip) { bar?.remove(); if (!skip) reserve(0); return; }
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
    if (topup && pick === topup) {
      const n = topup.multiplier;
      html = '<div class="cb-wrap cbe-inner"><strong class="cbe-t">+' + esc(n) + '%<span class="cbe-x"> Top-Up</span> Bonus</strong>' +
        '<span class="cbe-deal">On Every Top-Up<span class="cbe-x">' + esc(topup.capBits ? ', Up to ' + Number(topup.capBits).toLocaleString('en-US') : ' · No Cap') + '</span></span>' +
        '<span class="cbe-time">Ends in ' + left(topup.endsAt) + '</span>' +
        '<button type="button" class="cbe-go" data-cb-buy-cardbits="">Buy<span class="cbe-x"> Cardbits</span></button></div>';
    } else if (spinEv && pick === spinEv) {
      html = '<div class="cb-wrap cbe-inner"><strong class="cbe-t">Free Pack</strong>' +
        '<span class="cbe-deal">Top Up $' + esc(spinEv.multiplier) + '+<span class="cbe-x">, Get a Free Pack</span></span>' +
        '<span class="cbe-time">Ends in ' + left(spinEv.endsAt) + '</span>' +
        '<button type="button" class="cbe-go" data-cb-buy-cardbits="">Buy<span class="cbe-x"> Cardbits</span></button></div>';
    } else if (sale && pick === sale) {
      const xp = live.find(e => e.kind === 'double_xp' && e.packId === sale.packId);
      const deal = sale.multiplier + '% Off' + (xp ? ' + ' + (xp.multiplier === 2 ? '2×' : xp.multiplier + '×') + ' XP' : '');
      html = '<div class="cb-wrap cbe-inner"><strong class="cbe-t"><span class="cbe-x">' + esc(String(sale.title || '').replace(/ Sale$/i, '')) + ' </span>Sale</strong>' +
        '<span class="cbe-deal">' + esc(deal) + '</span><span class="cbe-time">Ends in ' + left(sale.endsAt) + '</span>' +
        '<a class="cbe-go" href="/packs/' + encodeURIComponent(sale.packId || '') + '">Shop<span class="cbe-x">' + (PACKS[sale.packId] && /Box$/.test(PACKS[sale.packId]) ? ' the Box' : ' Now') + '</span></a></div>';
    } else if (!isLive && hol) {
      // Holiday events (Dec 7-25): today's Advent door when no deal is live.
      const n = Number(hol.door), ent = Number(hol.entries) || 10;
      html = '<div class="cb-wrap cbe-inner">' + gift + '<strong class="cbe-t">Holiday Advent Calendar</strong>' +
        '<span class="cbe-door">Door ' + n + ' Is Open</span>' +
        (hol.mega && n < 25 ? '<span class="cbe-ent" data-short="+' + ent + ' Entries">+' + ent + ' Mega Giveaway Entries</span>' : '') +
        '<a class="cbe-go" href="/holiday#advent">Open<span class="cbe-x"> Door ' + n + '</span></a></div>';
    } else if (!pick && ny) {
      const n = Number(ny.left);
      html = '<div class="cb-wrap cbe-inner"><span class="cbe-rkt" aria-hidden="true"><i><img src="/site/img/new-year/' + (n ? 'rocket-cyan' : 'rocket-gold') + '-mini.webp" alt="" width="22" height="35" decoding="async"></i></span><strong class="cbe-t">New Year Countdown</strong>' +
        '<span class="cbe-door">' + (n ? n + (n === 1 ? ' Day' : ' Days') + ' to 2027' : 'Happy New Year') + '</span>' +
        '<a class="cbe-go" href="/new-year">Launch<span class="cbe-x"> Today\'s Rocket</span></a></div>';
    } else if (!pick && bot) {
      html = '<div class="cb-wrap cbe-inner"><img class="cbe-kit" src="/site/img/build-bot/kitbash.svg" alt="" width="34" height="35" decoding="async"><strong class="cbe-t">Build-A-BitBot</strong>' +
        '<span class="cbe-door">A New Part Every Day</span>' +
        '<a class="cbe-go" href="/build-a-bitbot">Add<span class="cbe-x"> Today\'s</span> Part</a></div>';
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
    const cls = 'cbe-bar' + ((topup && pick === topup) || (spinEv && pick === spinEv) ? ' cbe-sale cbe-topup' : sale && pick === sale ? ' cbe-sale' : (!isLive && hol) || pick?.series ? ' cbe-hol' : !pick && ny ? ' cbe-hol cbe-ny' : !pick && bot ? ' cbe-hol cbe-ny cbe-bot' : '') + (bar.classList.contains('is-new') ? ' is-new' : '');
    // Speed pass (Dec 14 2026): measure the bar only when it changed. This runs after every page change, and reading
    // offsetHeight each time forced a full page layout again and again while the home page loaded.
    let changed = false;
    if (bar.className !== cls) { bar.className = cls; changed = true; }
    // Compare with the markup we last wrote, never bar.innerHTML: the browser's copy can differ (data-x vs data-x=""), and
    // then every write fired the page MutationObserver below, which drew again, rewrote the bar, forever (Dec 15 2026,
    // Top-Up Bonus bar: the Buy button was replaced every frame, so taps on iPhone never landed anywhere on the page).
    if (bar.dataset.cbeHtml !== html || !bar.firstChild) { bar.innerHTML = html; bar.dataset.cbeHtml = html; changed = true; }
    if (changed || !bar.dataset.cbeMeasured) { bar.dataset.cbeMeasured = '1'; reserve(bar.offsetHeight); }
  }
  // Speed + layout pass (Dec 8 2026): this script runs after the page first draws, so the bar pushed every page down
  // ~44px a moment after it appeared (the 10-minute cache only helped right after the last visit). The page's early
  // script (APP_EARLY in shell.server.ts) now reserves the bar's height under the header from the first frame when the
  // last page on this layout showed a bar; this keeps that note current. "cbEbar" = { p: phone height, d: wider }.
  function reserve(h) {
    try {
      const k = matchMedia('(max-width: 640px)').matches ? 'p' : 'd', saved = JSON.parse(localStorage.getItem('cbEbar') || '{}');
      if (saved[k] !== h) { saved[k] = h; localStorage.setItem('cbEbar', JSON.stringify(saved)); }
    } catch (e) { /* private mode */ }
    const root = document.documentElement;
    if (h) root.style.setProperty('--cbe-h', h + 'px');
    else root.classList.remove('cbe-reserve');
  }

  function badges() {
    for (const p of data?.limited || []) {
      if (Date.parse(p.until) <= now()) continue;
      const text = esc(p.label) + ' · ' + left(p.until) + ' Left';
      const sel = 'a[href$="/packs/' + CSS.escape(p.id) + '"]';
      for (const a of document.querySelectorAll(sel)) {
        // Monday Madness banner (Dec 27 2026): "Mystery Box · 7h 20m Left" on its top line.
        const kicker = a.closest('.cb-feature-madness')?.querySelector('.cb-feature-kicker:not(.cb-sale-kicker)');
        if (kicker) { if (kicker.textContent !== p.label + ' · ' + left(p.until) + ' Left') kicker.textContent = p.label + ' · ' + left(p.until) + ' Left'; continue; }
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
          const t = p.id === 'madness-box' ? '⏳ Mondays Until Midnight CT · ' + left(p.until) + ' Left' : p.id === 'friday-five' ? '⏳ Fridays Until Midnight CT · ' + left(p.until) + ' Left' : '⏳ ' + esc(p.label) + (/\b(Edition|Only)$/i.test(p.label) ? '' : ' Edition') + ' · Available for ' + left(p.until) + ' More';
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
      setPaused(data.barsPaused === true);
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
    // Staff Test (Dec 8 2026): switched off for customers; only staff and test accounts see this pack.
    if (p.staffTest) return { cls: 'is-staff', text: 'Staff Test', html: 'Staff<span class="cbe-x"> Test</span>' };
    // Friday Five borrows its cards all day, so it always looks restocked; and its number of packs is never shown.
    if (p.id === 'friday-five') return null;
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
  // NEW badge on brand-new packs (Trevor, Dec 11 2026: "a small animated NEW icon on the pack"). /api/events lists them
  // in `fresh` until their end time. The badge art is ChatGPT-made (icon rule, Dec 6 2026); CSS only floats and shines it.
  const NEW_IMG = '/site/img/badges/new-v1.webp';
  const newBadge = tag => { const b = document.createElement(tag); b.className = 'cbe-new'; b.innerHTML = '<img src="' + NEW_IMG + '" alt="New" width="120" height="37" decoding="async">'; return b; };
  function newBadges() {
    const ids = new Set((data?.fresh || []).filter(f => Date.parse(f.until) > now()).map(f => f.id));
    for (const b of document.querySelectorAll('.cbe-new')) {
      const id = b.dataset.pack;
      if (!ids.has(id)) b.remove();
    }
    for (const id of ids) {
      for (const a of document.querySelectorAll('a[href$="/packs/' + CSS.escape(id) + '"]')) {
        const tile = a.closest('.cb-pack-tile');
        if (!tile || tile.querySelector('.cbe-new')) continue;
        const b = newBadge('span'); b.dataset.pack = id; (tile.querySelector('.cb-pack-art') || tile).append(b);
      }
      if (location.pathname.replace(/\/+$/, '') === '/packs/' + id) {
        const h1 = document.querySelector('.cb-detail-copy h1');
        if (h1 && !h1.querySelector('.cbe-new')) { const b = newBadge('span'); b.dataset.pack = id; b.classList.add('cbe-new-page'); h1.append(b); }
      }
    }
  }
  let queued = false;
  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; stockChips(); saleClocks(); if (data) { banner(); badges(); newBadges(); } });
  }
  // Pack Sale countdown chips drawn by the storefront (data-cb-sale-end, Dec 13 2026). The page re-reads the store when
  // the sale ends, so the normal price comes back; this keeps the "Left" time current in between.
  function saleClocks() {
    if (paused) return;
    for (const el of document.querySelectorAll('[data-cb-sale-end]')) {
      const t = Date.parse(el.dataset.cbSaleEnd) > now() ? left(el.dataset.cbSaleEnd) + ' Left' : 'Sale Ended';
      if (el.textContent !== t) el.textContent = t;
    }
  }
  // Slab Invasion bar countdown (Dec 14 2026): hours / minutes / seconds, every second.
  function countdowns() {
    if (paused) return;
    for (const el of document.querySelectorAll('[data-cb-countdown]')) {
      const ms = Math.max(0, Date.parse(el.dataset.cbCountdown) - now()), v = [Math.floor(ms / 3600000), Math.floor(ms % 3600000 / 60000), Math.floor(ms % 60000 / 1000)];
      el.querySelectorAll('b').forEach((b, i) => { const t = String(v[i] ?? 0).padStart(2, '0'); if (b.textContent !== t) b.textContent = t; });
      if (!ms) el.closest('.cbi-bar')?.classList.add('is-over');
    }
  }
  setInterval(countdowns, 1000);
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
    setInterval(pollBars, 20 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pollBars(); });
    setInterval(draw, 30 * 1000);
    new MutationObserver(() => draw()).observe(document.body, { childList: true, subtree: true });
    addEventListener('resize', () => { const b = document.querySelector('.cbe-bar'); if (b) delete b.dataset.cbeMeasured; draw(); }, { passive: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  window.CardbitEvents = { reload: load, now: () => now() }; // now: the server's time, for the storefront's own countdown
})();
