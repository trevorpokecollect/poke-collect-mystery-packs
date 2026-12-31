/*
 * Cardbit standalone site: the new-collector tour (Trevor, Dec 23 2026: "It should walk someone through opening packs, demo
 * openings, shipping, the features of the website like the missions, spins, bitbots etc, and how their rewards will all unlock on
 * their first top up. It should explain how much they get once they top up including all bonuses"; "very well made, animated,
 * easy to understand with graphics").
 *
 * - Never part of the page: cardbit-site-unlocked.js loads this file and cardbit-site-tour.css when the tour opens.
 * - Data: GET /api/tour (app/site/promos/tour.server.ts). Its place is saved with POST /api/tour. After Skip, Esc or finishing
 *   it never opens by itself again. Leaving halfway leaves a small "Continue Tour" button; skipping it with the reward unearned
 *   leaves "Earn 500 Cardbits" there and a notice in the bell (Trevor, 7:30 PM the same day). × takes the button away for good.
 * - The last step's totals come from the server, by the same rules that credit the payment.
 * - It opens on the 500 Cardbits (Trevor, 7:39 PM the same day: "The text for earning 500 cardbits is easy to miss, so make that
 *   the center of attention"), and every button names the screen it opens. The sheet stands clear of the bottom of a phone.
 * - Five steps (Trevor, 7:00 PM the same day: "Condense the tour to fit all of this, we want people to actually do it and it not
 *   be too long. We could do a reward, but it only unlocks on a top up"). Reaching the last one earns the Tour Reward, which waits
 *   as Locked Cardbits until the first top-up.
 * - Words stand beside a picture on every step (Trevor, 7:44 PM the same day: "The text across the other slides probably needs
 *   some visuals"). The last step says what the money becomes, "Pay $25, Get $40 in Cardbits", not how many packs it covers.
 * - "Try a Demo Opening" goes to the demo page and back to the same step: a Back to Tour bar stands there the whole time, and
 *   leaving the demo any other way opens the tour again (cardbit-site-unlocked.js).
 * - "Not Now" on the last step shows one more screen, once: the One-Hour Bonus (+50% on the first top-up, hour-offer.server.ts;
 *   Trevor, 7:58 PM: "Yes I’m good with 50% for one hour"), or Double Cardbits with its own end when the account has that.
 * - Top Up tapped, then the Buy window closed without paying: the same screen, once (Trevor, Dec 25 2026). The Buy window says when
 *   that happens (cardbit:buy-closed); a refused checkout, or an account that has a limited-time bonus already, gets nothing.
 * - The packs step opens on Today's Top Chases: the biggest hit still in each pack, with the card's own Cardbits price and its
 *   pack (Trevor, Dec 25 2026: "I particularly like showing the top chases of the day", "show the cardbit prices of the cards not
 *   the pack"). The list is as fresh as the tour itself. With fewer than three it shows the pack picture it had before.
 * - The card step opens on Ship It Home with three big hits collectors photographed at home, and has a plain "Read Our Reviews" link
 *   (SITE_TOUR_PHOTOS; Trevor, Dec 26 2026: "With the mail day hits would be ideal", "let's just do the read our reviews link for
 *   now"). Dec 29 2026: Trustpilot's live rating takes the link's place (SITE_TP_RATING). Without data.ship.hits the step is as it was: Keep It first, and the photos come out of the box.
 * - Android's back goes one step back; Esc on a keyboard leaves the tour.
 * - One scene is in the page at a time. Everything that moves is transform or opacity; reduced motion gets still pictures.
 * Styles: prefix cbt-. Scenes: public/site/img/tour (made in ChatGPT, Cardbit project).
 */
(function () {
  'use strict';
  if (window.CardbitTour) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const ss = { get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  const IMG = '/site/img/tour/', LATCH = '/site/assets/cardbit-latch-';
  const PREVIEW = 'cbt-preview'; // staff preview: the place is kept on this device only
  const BACK = 'cbt-back'; // a demo was started from the tour: the page it left from
  const pic = (src, cls, extra = '') => '<img class="' + cls + '" src="' + esc(src) + '" alt="" draggable="false"' + extra + '>';
  // Collectors' own Mail Day photos: they come out of the box once the card has gone in.
  const mail = list => list?.length ? '<span class="cbt-mail">' + list.map((src, i) => '<span style="--i:' + i + '"><i>' + pic(src, '') + '</i></span>').join('') + '<b>Photos From Collectors</b></span>' : '';
  const bits = (px = 18) => '<img class="cbt-ico" alt="" width="' + px + '" height="' + px + '" src="' + esc(document.querySelector('.cb-wallet-link .cb-balance img')?.getAttribute('src') || '/site/assets/cardbit-bits-card-emblem.png') + '">';
  const usd = cents => '$' + (cents % 100 ? (cents / 100).toFixed(2) : cents / 100);

  let data = null, dlg = null, at = 0, preview = false, late = false, tick = 0, pillEl = null, pickedCents = 2500, chosen = false, swap = 0, turn = 0, countRaf = 0, opening = false, earnedNow = false, fan = 0;

  // ---- The opening screen and the five steps -----------------------------------------------------------------------------
  // body: text under the title; note: the boxed line; extra: what stands under them; tryIt: a place to go and look.
  const cheapest = d => d.packs[0], dearest = d => d.packs[d.packs.length - 1];
  const spread = (d, n) => { const p = d.packs; if (p.length <= n) return p; return Array.from({ length: n }, (_, i) => p[Math.round(i * (p.length - 1) / (n - 1))]); };
  const caps = s => String(s).replace(/(^|[\s-])([a-z])([\w’']*)/g, (m, a, b, c) => (a && /^(a|an|in|of|the|to)$/.test(b + c) ? m : a + b.toUpperCase() + c));
  // The Pokédex step: six numbers in a row, and the collector's own card goes in its own place.
  const SLOTS = { x: [20.25, 41.1, 61.95], y: [12.55, 49.85], w: 17.9 }; // % of the picture (img/tour/dex.webp)
  const slotAt = i => 'left:' + SLOTS.x[i % 3] + '%;top:' + SLOTS.y[i < 3 ? 0 : 1] + '%;width:' + SLOTS.w + '%';
  // Each step has one picture, or two that take turns (`views`: scene = background picture, art = what stands in it, ms = how long
  // it stays). The names over a two-picture step are buttons: tapping one shows it and stops the turns.
  // "rows" steps: each picture has a row under it with its own small picture, and the row lights up with it.
  const CARD = d => d.card ? d.card.image : '/site/fast/card-back-en.webp';
  // Rip, sell back, rip again, going round. The number is measured (tour.server.ts LOOP), never worked out from prices.
  const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M13 5l7 7-7 7"/></svg>';
  const loopText = d => d.loop ? 'Half of New Collectors Open ' + d.loop.packs + ' or More Packs on Their First ' + usd(d.loop.cents) + '.' : '';
  function loopArt(d) {
    const at = (c, src, t) => '<span class="cbt-stop is-' + c + '">' + pic(src, '') + '<b>' + t + '</b></span>';
    return '<svg class="cbt-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40"/><circle class="is-run" cx="50" cy="50" r="40" pathLength="100"/></svg>' +
      at('rip', cheapest(d)?.art || CARD(d), 'Rip') + at('card', CARD(d), 'Reveal') + at('sell', IMG + 'stack.webp', 'Sell Back') +
      (d.loop ? '<span class="cbt-count"><b>' + d.loop.packs + '+</b>Packs</span>' : '');
  }
  // Today's top chases: one big card in the middle and the others fanned out behind it, each taking its turn.
  const FAN = ':is(.cbt-chase, .cbt-hit)', FAN_MS = 1700, hasChases = d => d.chases?.length >= 3;
  const chaseCap = c => '<b><span>' + esc(c.name) + '</span>' + (c.price ? '<i>' + bits(17) + fmt(c.price) + '</i>' : '') + '</b><span>' + pic(c.art, '') + 'In the ' + esc(c.pack) + '</span>';
  const chaseArt = d => '<span class="cbt-spot"></span>' + d.chases.map((c, i) => '<span class="cbt-chase' + (c.slab ? ' is-slab' : '') + '" data-p="' + place(i, 0, d.chases.length) + '">' + pic(c.image, '') + (c.slab ? '' : '<i class="cbt-shine"></i>') + '</span>').join('') + '<span class="cbt-cap">' + chaseCap(d.chases[0]) + '</span>';
  // Where a card stands: 0 in the middle, 1 and 2 to its right, -1 and -2 to its left, 9 waiting behind.
  function place(i, front, n) { const k = (i - front + n) % n, at = k > n / 2 ? k - n : k; return Math.abs(at) > 2 ? 9 : at; }
  function turnFan() {
    clearInterval(fan);
    if (reduced() || !dlg?.querySelector('.cbt-scene:not(.is-out) ' + FAN)) return;
    let front = 0;
    fan = setInterval(() => {
      const sc = dlg?.querySelector('.cbt-scene:not(.is-out)'), cards = sc ? [...sc.querySelectorAll(FAN)] : [];
      if (!cards.length) { clearInterval(fan); return; }
      front = (front + 1) % cards.length;
      cards.forEach((c, i) => { c.dataset.p = place(i, front, cards.length); });
      const cap = sc.querySelector('.cbt-cap'), next = cap?.cloneNode(false); // a new element, so its little entrance plays again
      if (cap) { next.innerHTML = chaseCap(data.chases[front]); cap.replaceWith(next); }
    }, FAN_MS);
  }
  const RIP = {
    id: 'packs', scene: 'stage', ms: 4200, name: 'Rip a Pack', icon: d => cheapest(d)?.art || CARD(d), text: d => (cheapest(d) ? 'Packs Start at ' + fmt(cheapest(d).bits) + ' Cardbits (' + usd(cheapest(d).bits) + ') and Show Their Odds.' : 'Every Pack Shows Its Odds. 100 Cardbits = $1.'), art: d => {
      const p = spread(d, 3), one = (x, c) => x ? pic(x.art, 'cbt-pack ' + c) : '';
      return one(p[1], 'is-left') + one(p[2], 'is-right') + '<span class="cbt-burst"></span>' + pic('/site/fast/card-back-en.webp', 'cbt-pull') + one(p[0], 'is-mid') + pic(LATCH + 'cheer.webp', 'cbt-latch is-right');
    },
  };
  const CHASES = { ...RIP, id: 'chases', name: 'Today’s Top Chases', text: d => (cheapest(d) ? 'Packs From ' + fmt(cheapest(d).bits) + ' Cardbits (' + usd(cheapest(d).bits) + '). ' : '') + 'Every Pack Shows Its Odds.', pre: d => d.chases.map(c => c.image), art: chaseArt };
  // What to do with the card: keep it, sell it back or ship it. HITS is Ship It Home with collectors' big hits in it (ready()).
  const KEEP = { id: 'vault', scene: 'vault', ms: 3000, name: 'Keep It', icon: 'lock', text: d => d.keepCard ? 'Safe in My Vault. Any Top-Up Keeps Your Free Pack Card for Good.' : 'Safe in My Vault, With No Storage Fees.', art: d => '<span class="cbt-halo"></span><span class="cbt-card cbt-rise">' + pic(CARD(d), 'cbt-card-img') + '<i class="cbt-shine"></i></span>' };
  const SELL = { id: 'sell', scene: 'stage', ms: 3600, name: 'Sell It Back', icon: 'stack', text: () => 'Turn It Into Cardbits for Your Next Pack.', art: d => '<span class="cbt-burst"></span><span class="cbt-card cbt-trade">' + pic(CARD(d), 'cbt-card-img') + '</span>' + pic(IMG + 'stack.webp', 'cbt-gain') };
  const SHIP = { id: 'ship', scene: 'ship', ms: 4200, name: 'Ship It Home', icon: 'parcel', text: d => d.ship.freeAfterCents ? 'First Shipment Free Once You’ve Spent ' + usd(d.ship.freeAfterCents) + '. ' + d.ship.freeCards + '+ Cards Ship Free Too.' : d.ship.freeCards + '+ Cards Ship Free.', pre: d => d.ship.photos, art: d => '<span class="cbt-drop' + (d.ship.photos?.length ? ' is-once' : '') + '">' + pic(CARD(d), 'cbt-card-img') + '</span>' + pic(IMG + 'ship.webp', 'cbt-front') + mail(d.ship.photos) + pic(LATCH + 'share-present.webp', 'cbt-latch is-door') };
  const HITS = { ...SHIP, id: 'hits', pre: d => d.ship.hits, art: d => '<span class="cbt-spot"></span>' + d.ship.hits.map((src, i) => '<span class="cbt-hit" data-p="' + place(i, 0, d.ship.hits.length) + '"><i>' + pic(src, '') + '</i></span>').join('') + '<b class="cbt-from">Photos From Collectors</b>' };
  const STEPS = [
    {
      id: 'intro', start: true,
      kicker: d => d.rewardBits ? 'Finish This Quick Tour' : 'New Here?',
      title: d => d.rewardBits ? 'Earn ' + fmt(d.rewardBits) + ' Cardbits' : 'See How Cardbit Works',
      body: d => d.rewardBits ? 'We Save Them for You at the End and Add Them to Your First Top-Up.' : 'Five Short Steps, Under a Minute.',
      extra: d => '<ol class="cbt-path">' + [[CARD(d), 'Your Card'], [cheapest(d)?.art || CARD(d), 'Packs'], ['/site/img/nav/pokedex.webp', 'Missions'], ['/site/assets/cardbit-spin-basic-happy.svg', 'Spins'], [IMG + 'stack.webp', 'Rewards']].map(([src, t], i) => '<li style="--i:' + i + '"><span>' + pic(src, '') + '</span>' + t + '</li>').join('') + '</ol>',
      views: [{ id: 'intro', scene: 'gate', art: d => '<span class="cbt-rays"></span>' + pic(IMG + 'stack.webp', 'cbt-stack') + pic(LATCH + 'cheer.webp', 'cbt-latch is-right') + (d.rewardBits ? '<b class="cbt-big">+' + fmt(d.rewardBits) + '</b>' : '') }],
    },
    {
      // Keep, Sell Back and Ship each have their own picture; the row under it lights up with it, and tapping a row shows its picture.
      id: 'vault', kicker: 'Your Card', next: 'Your Card', rows: true,
      title: () => 'What to Do With Your Card',
      body: () => '',
      views: [KEEP, SELL, SHIP], // or HITS first (ready())
      // Trustpilot's live rating once this account may see it (cardbit-site-review.js draws it), else the plain link
      extra: d => d.ship.rating ? '<div class="cbt-rate" data-cb-rate="tour" data-bu="' + esc(d.ship.rating) + '"></div>' : d.ship.reviewsUrl ? '<a class="cbt-reviews" href="' + esc(d.ship.reviewsUrl) + '" target="_blank" rel="noopener" aria-label="Read Our Reviews (opens in a new tab)">Read Our Reviews</a>' : '',
    },
    {
      id: 'packs', kicker: 'Packs and Demos', next: d => hasChases(d) ? 'Today’s Top Chases' : 'Opening Packs', rows: true,
      title: d => hasChases(d) ? 'What You Could Pull Today' : 'How Opening Packs Works',
      body: () => '',
      views: [
        RIP, // or CHASES (ready())
        { id: 'loop', scene: 'stage', ms: 5400, name: 'Sell Back and Rip Again', icon: () => IMG + 'stack.webp', text: d => loopText(d) || 'Cards You Don’t Want Turn Into Cardbits for the Next Pack.', art: loopArt },
        { id: 'demo', scene: 'holo', ms: 4200, name: 'Try a Demo Opening', icon: d => dearest(d)?.art || CARD(d), text: () => 'Same Packs, Same Odds, Free to Try. You Don’t Keep Those Cards.', art: d => '<span class="cbt-holo">' + spread(d, 4).map((x, i) => pic(x.art, 'cbt-holo-pack', ' style="--i:' + i + '"')).join('') + '<i class="cbt-scan"></i></span><span class="cbt-free">' + bits(22) + '0</span>' },
      ],
      tryIt: d => dearest(d) ? { label: 'Try a Demo Opening', href: '/demo/' + encodeURIComponent(dearest(d).id) } : null,
    },
    {
      id: 'dex', kicker: 'Missions and Pokédex', next: 'Missions',
      title: () => 'How to Earn XP and Sparks',
      body: () => 'Every New Pokémon You Pull Fills Your Pokédex.',
      noteLast: true, note: d => d.unlocked ? '' : 'Daily and Weekly Missions Pay Out Right Away. These Pay Out After Your First Top-Up.',
      views: [{ id: 'dex', scene: 'dex', art: d => {
        const n = d.dex.card || 25, from = Math.min(Math.floor((n - 1) / 6) * 6 + 1, d.dex.size - 5), own = n - from;
        return Array.from({ length: 6 }, (_, i) => '<span class="cbt-slot" style="' + slotAt(i) + '">' + String(from + i).padStart(3, '0') + '</span>').join('') +
          '<span class="cbt-entry" style="' + slotAt(own) + ';--dx:' + (1 - own % 3) + ';--dy:' + (own < 3 ? 1 : -1) + '">' + pic(d.dex.card ? CARD(d) : '/site/fast/card-back-en.webp', 'cbt-card-img') + '<i class="cbt-shine"></i></span>' +
          '<span class="cbt-found"><b>' + fmt(d.dex.count) + '</b> of ' + fmt(d.dex.size) + '</span>' +
          '<span class="cbt-pay is-xp">' + pic('/site/img/events/reward-xp.webp', '') + '<b>+' + fmt(d.dex.missions[0]?.xp) + '</b></span><span class="cbt-pay is-sparks">' + pic('/site/img/events/reward-sparks.webp', '') + '<b>+' + fmt(d.dex.missions[0]?.sparks) + '</b></span>' + pic('/site/img/idles/dexplorer-hype.svg', 'cbt-guide');
      } }],
      extra: d => '<div class="cbt-uses"><span>' + pic('/site/img/events/reward-xp.webp', '') + '<span><b>XP</b>More Free Spins</span></span><span>' + pic('/site/img/events/reward-sparks.webp', '') + '<span><b>Sparks</b>Spark Shop Cards</span></span></div>' +
        '<ul class="cbt-goals">' + d.dex.missions.map((m, i) => '<li class="' + (m.done ? 'is-done' : '') + '" style="--i:' + i + '"><span class="cbt-badge">' + (m.art ? pic(m.art, '') : '') + '</span><span class="cbt-goal"><b>' + esc(m.title) + '</b><small>' + esc(m.done ? 'Done' : caps(m.detail)) + '</small></span><span class="cbt-earn">' +
        [m.xp && '+' + fmt(m.xp) + ' XP', m.sparks && '+' + fmt(m.sparks) + ' Sparks'].filter(Boolean).map(t => '<b>' + t + '</b>').join('') + '</span></li>').join('') + '</ul>',
    },
    {
      id: 'spins', kicker: 'Daily Spins and BitBots', next: 'Daily Spins', rows: true,
      title: () => 'A Free Spin Every Day',
      body: () => '',
      views: [
        { id: 'spins', name: 'Spin Every Day', icon: () => '/site/assets/cardbit-spin-basic-happy.svg', text: () => 'Win XP, Sparks or a Card. One Spin a Day, up to Six as You Level Up.', scene: 'reel', ms: 4800, art: () => {
          const t = ['xp', 'sparks', 'card'], tile = k => '<span class="cbt-tile is-' + k + '">' + (k === 'card' ? pic('/site/fast/card-back-en.webp', '') : pic('/site/img/events/reward-' + k + '.webp', '')) + '</span>';
          return '<span class="cbt-reel"><span class="cbt-strip">' + Array.from({ length: 15 }, (_, i) => tile(t[i % 3])).join('') + '</span></span><span class="cbt-win"></span>' + pic('/site/assets/cardbit-spin-basic-happy.svg', 'cbt-spinner');
        } },
        { id: 'bitbots', name: 'Pick Your BitBot', icon: () => '/site/img/idles/latch-hype.svg', text: () => 'It’s Your Face on Cardbit. Six Are Free Right Now.', scene: 'bots', ms: 3800, art: () => [['blazebit-play', 'is-left'], ['mossbit-hype', 'is-right'], ['latch-hype', 'is-mid']].map(([f, c]) => pic('/site/img/idles/' + f + '.svg', 'cbt-bot ' + c)).join('') },
      ],
    },
    {
      id: 'unlock', kicker: d => d.rewardBits && !d.unlocked ? 'You Earned ' + fmt(d.rewardBits) + ' Cardbits' : 'Your First Top-Up', next: 'Your Rewards', last: true,
      title: d => d.unlocked ? 'Everything Is Unlocked' : 'Top Up to Claim All Your Rewards',
      body: d => d.unlocked ? 'You’ve Topped Up Already, So Every Feature and Reward Is Yours.' : '',
      views: [{ id: 'unlock', scene: 'gate', art: () => '<span class="cbt-rays"></span>' + pic(IMG + 'stack.webp', 'cbt-stack') + '<span class="cbt-lockup">' + pic(IMG + 'lock.webp', 'is-shut') + pic(IMG + 'unlock.webp', 'is-open') + '</span><span class="cbt-opened" data-cbt-value>' + valueHtml() + '</span>' }],
      extra: unlockHtml,
    },
  ];
  // After "Not Now" on the last step, while a limited-time bonus runs. It is no step of its own: no number, no way back to it.
  const LATER = {
    id: 'later', last: true, kicker: 'Before You Go',
    title: d => d.offer.pct === 100 ? 'Double Cardbits on Your First Top-Up' : '+' + d.offer.pct + '% on Your First Top-Up',
    body: () => '',
    views: [{ id: 'later', scene: 'gate', art: d => '<span class="cbt-rays"></span>' + pic(IMG + 'stack.webp', 'cbt-stack') + pic(LATCH + 'cheer.webp', 'cbt-latch is-right') + '<b class="cbt-big">+' + fmt(d.offer.pct) + '%</b>' }],
    extra: d => '<div class="cbt-clock"><span>' + (d.offer.pct === 100 ? 'Offer Ends in' : 'Only for the Next Hour') + '</span><b role="timer" data-cbt-clock>' + clock() + '</b></div>' + sumHtml(d) +
      '<p class="cbt-fine">One Time, Up to ' + fmt(d.offer.capBits) + ' Extra. Replaces the +' + fmt(d.offer.basePct || 20) + '%.</p>',
  };
  const LAST = STEPS.length - 1; // the opening screen is 0, so a step's number is its place here

  // ---- The last step: what the first top-up adds and opens -------------------------------------------------
  const quote = () => data.quotes.find(q => q.cents === pickedCents) || data.quotes[0];
  function linesHtml(q) {
    const o = data.offer, ends = o?.boost && o.endsAt && !late ? '<small>Ends ' + esc(new Date(o.endsAt).toLocaleString('en-US', { ...(Date.parse(o.endsAt) - Date.now() > 12 * 36e5 ? { weekday: 'long' } : {}), hour: 'numeric', minute: '2-digit' })) + '</small>' : ''; // the clock says it there
    const rows = q.lines.map(l => '<li class="is-' + esc(l.key) + '"><span>' + esc(l.label) + (l.key === 'first' ? ends : '') + '</span><b>' + (l.key === 'topup' ? '' : '+') + fmt(l.bits) + '</b></li>');
    if (data.freePack && q.cents >= data.freePack.minDollars * 100) rows.push('<li class="is-pack"><span>Free Pack</span><b>+1</b></li>');
    return rows.join('');
  }
  // What the money becomes. 100 Cardbits = $1, so the total reads as dollars of Cardbits.
  function valueHtml() {
    if (data.unlocked || !data.quotes.length) return '';
    const q = quote();
    return '<span class="cbt-value"><span><small>Pay</small><b>' + usd(q.cents) + '</b></span>' + ARROW + '<span class="is-get"><small>Get</small><b>' + usd(q.total) + '</b><small>in Cardbits</small></span></span>';
  }
  const sumHtml = d => '<div class="cbt-amts" role="group" aria-label="Pick a Top-Up">' + d.quotes.map(q => '<button type="button" data-cbt="amt" data-cents="' + q.cents + '" aria-pressed="' + (q.cents === pickedCents) + '">' + usd(q.cents) + '</button>').join('') + '</div>' +
    (late ? '<div class="cbt-opened is-row" data-cbt-value>' + valueHtml() + '</div>' : '') +
    '<div class="cbt-get" aria-live="polite"><span>You Get</span><strong>' + bits(30) + '<span data-cbt-total>' + fmt(quote().total) + '</span></strong></div>' +
    '<ul class="cbt-lines">' + linesHtml(quote()) + '</ul>';
  // What is left of a limited-time bonus, by this device's clock against our end time.
  function clock() {
    const s = Math.max(0, Math.floor((Date.parse(data.offer?.endsAt) - Date.now()) / 1000)), two = n => String(n).padStart(2, '0'), h = Math.floor(s / 3600);
    return (h ? h + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60);
  }
  function unlockHtml(d) {
    if (d.unlocked || !d.quotes.length) return '';
    const r = d.rewards || {}, got = [r.xp && '+' + fmt(r.xp) + ' XP', r.sparks && '+' + fmt(r.sparks) + ' Sparks'].filter(Boolean).join(', ');
    const opens = [d.keepCard && 'Your Free Pack Card Stays Yours', r.count ? r.count + (r.count === 1 ? ' Reward' : ' Rewards') + (got ? ': ' + got : ' You Earned') : 'Mission and Badge Rewards',
      d.chat ? 'Friend Messages' : 'Live Chat and Friend Messages', 'Card Trades', 'Spark Shop', 'Bonus Codes'].filter(Boolean);
    return sumHtml(d) +
      '<div class="cbt-again"><span>' + pic(cheapest(d)?.art || CARD(d), 'is-pack') + ARROW + pic(CARD(d), 'is-card') + ARROW + pic(IMG + 'stack.webp', '') + '</span><p><b>Sell Back and Rip Again</b> ' + esc(loopText(d) || 'Cards You Don’t Want Turn Into Cardbits for the Next Pack.') + '</p></div>' +
      (d.guaranteeBits ? '<p class="cbt-safe"><b>First Pack Guarantee</b> If Your Cards Are Worth Less Than the Pack Price, We Add the Difference Back: Up to ' + fmt(d.guaranteeBits) + ' Bonus Cardbits.</p>' : '') +
      '<h3 class="cbt-h">It Also Unlocks</h3><ul class="cbt-opens">' + opens.map((t, i) => '<li style="--i:' + i + '"><span class="cbt-mini">' + pic(IMG + 'lock.webp', 'is-shut') + pic(IMG + 'unlock.webp', 'is-open') + '</span>' + esc(t) + '</li>').join('') + '</ul>';
  }
  function countTo(to, from) {
    const el = dlg?.querySelector('[data-cbt-total]');
    if (!el) return;
    cancelAnimationFrame(countRaf);
    if (reduced()) { el.textContent = fmt(to); return; }
    const t0 = performance.now(), ms = 900;
    const step = t => { const k = Math.min(1, Math.max(0, (t - t0) / ms)), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(Math.round(from + (to - from) * e)); if (k < 1 && el.isConnected) countRaf = requestAnimationFrame(step); };
    countRaf = requestAnimationFrame(step);
  }
  function pick(cents) {
    const from = quote().total;
    pickedCents = cents; chosen = true;
    for (const b of dlg.querySelectorAll('[data-cbt="amt"]')) b.setAttribute('aria-pressed', String(Number(b.dataset.cents) === cents));
    dlg.querySelector('.cbt-lines').innerHTML = linesHtml(quote());
    const v = dlg.querySelector('[data-cbt-value]');
    if (v) v.innerHTML = valueHtml();
    dlg.querySelector('[data-cbt="buy"]').innerHTML = buyHtml(cents);
    countTo(quote().total, from);
  }

  // ---- Window ---------------------------------------------------------------------------------------
  const buyHtml = cents => '<span>Top Up ' + usd(cents) + '</span><small>' + (late || data.startCents ? 'Get ' + usd(quote().total) + ' in Cardbits' : 'Claim All Your Rewards') + '</small>';
  function save(action) {
    if (preview) { ss.set(PREVIEW, action === 'skip' ? 'skip' : action === 'hide' || action === 'done' || action === 'buy' ? 'end' : String(at + 1)); return; }
    fetch('/api/tour', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action, step: at }) })
      .then(r => r.ok ? r.json() : null).then(r => { if (r?.granted > 0) { earnedNow = true; earned(r.granted); } if (action === 'skip') window.CardbitBell?.refresh?.(); }).catch(() => null);
  }
  // The Tour Reward was just added: the wallet's lock chip and the Buy window count it without a reload.
  function earned(n) {
    try {
      const a = window.CardbitStoreContext?.state?.()?.account;
      if (a?.firstTopup) for (const k of ['lockedBits', 'sellBackBits']) a.firstTopup[k] = (Number(a.firstTopup[k]) || 0) + n;
      if (a?.topupLock) a.topupLock.sellBackBits = (Number(a.topupLock.sellBackBits) || 0) + n;
    } catch (e) { /* the next page has it */ }
    window.dispatchEvent(new Event('cardbit:tour-reward'));
  }
  function footHtml(s) {
    const back = at && !late ? '<button type="button" class="cbt-btn is-back" data-cbt="back" aria-label="Back"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>' : '';
    if (s.last) return data.unlocked || !data.quotes.length
      ? back + '<button type="button" class="cbt-btn is-next" data-cbt="done">Start Collecting</button>'
      : back + '<button type="button" class="cbt-btn is-buy" data-cbt="buy">' + buyHtml(quote().cents) + '</button>';
    const t = s.tryIt && s.tryIt(data);
    return back + (t ? '<a class="cbt-btn is-try" data-cbt="try" href="' + esc(t.href) + '">' + esc(t.label) + '</a>' : '') + '<button type="button" class="cbt-btn is-next" data-cbt="next">' + (s.start ? 'Start the Tour' : 'Next: ' + esc(nextName(STEPS[at + 1]))) + '</button>';
  }
  const nextName = s => typeof s.next === 'function' ? s.next(data) : s.next;
  const rowsHtml = s => '<div class="cbt-rows">' + s.views.map((v, k) => '<button type="button" data-cbt="view" data-view="' + k + '"><span class="cbt-ri">' + pic(typeof v.icon === 'function' ? v.icon(data) : IMG + v.icon + '.webp', '') + '</span><span><b>' + esc(v.name) + '</b><small>' + esc(v.text(data)) + '</small></span></button>').join('') + '</div>';
  const step = () => late ? LATER : STEPS[at];
  // One picture on the stage. dir: which way it slides (0 = the other picture of the same step, which fades).
  function show(i, dir, auto) {
    const s = step(), v = s.views[i], still = reduced(), stage = dlg.querySelector('.cbt-stage');
    clearTimeout(swap); clearTimeout(turn); clearInterval(fan);
    stage.querySelectorAll('.is-out').forEach(x => x.remove());
    const old = stage.querySelector('.cbt-scene'), sc = document.createElement('div');
    sc.className = 'cbt-scene is-' + v.id + (dir ? '' : ' is-fade'); sc.style.setProperty('--dir', dir < 0 ? -1 : 1);
    sc.innerHTML = '<div class="cbt-frame" aria-hidden="true">' + pic(IMG + v.scene + '.webp', 'cbt-bg') + v.art(data) + '</div>';
    stage.prepend(sc);
    if (v.id === 'chases' || v.id === 'hits') turnFan();
    if (old) { if (still) old.remove(); else { old.style.setProperty('--dir', dir < 0 ? -1 : 1); old.classList.toggle('is-fade', !dir); old.classList.add('is-out'); swap = setTimeout(() => old.remove(), 420); } }
    const tabs = dlg.querySelector('.cbt-views');
    if (tabs.dataset.of !== s.id) { tabs.dataset.of = s.id; tabs.innerHTML = s.views.length < 2 || s.rows ? '' : s.views.map((x, k) => '<button type="button" data-cbt="view" data-view="' + k + '">' + esc(x.name) + '</button>').join(''); }
    dlg.querySelectorAll('.cbt-views button, .cbt-rows button').forEach(b => { const on = Number(b.dataset.view) === i; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('is-timed', on && !!auto && !still); b.style.setProperty('--ms', v.ms + 'ms'); });
    const next = s.views[i + 1] || STEPS[at + 1]?.views[0];
    if (next) for (const src of [IMG + next.scene + '.webp', ...(next.pre?.(data) || [])]) new Image().src = src;
    if (auto && !still && s.views.length > 1) turn = setTimeout(() => { if (dlg) show((i + 1) % s.views.length, 0, true); }, v.ms);
  }
  function draw(dir) {
    const s = step(), note = s.note && s.note(data), body = s.body(data);
    dlg.dataset.step = s.id;
    dlg.classList.toggle('has-chases', s.id === 'packs' && hasChases(data));
    dlg.classList.toggle('has-reviews', s.id === 'vault' && !!data.ship.reviewsUrl);
    dlg.querySelector('.cbt-top').classList.toggle('is-late', late);
    dlg.querySelectorAll('.cbt-bars i').forEach((b, i) => b.classList.toggle('is-on', i < at));
    dlg.querySelector('.cbt-n').textContent = at ? at + ' of ' + LAST : LAST + ' Steps';
    dlg.querySelector('.cbt-prize')?.classList.toggle('is-won', at === LAST);
    // The last step has everything already, so leaving it there is a finish, not a skip.
    const out = dlg.querySelector('.cbt-skip'), over = !!s.last; out.dataset.cbt = over ? 'leave' : 'skip'; out.textContent = !over ? 'Skip Tour' : late ? 'No Thanks' : data.unlocked || !data.quotes.length ? 'Close' : 'Not Now';
    const copy = dlg.querySelector('.cbt-copy'), kicker = typeof s.kicker === 'function' ? s.kicker(data) : s.kicker;
    const noteP = note ? '<p class="cbt-note">' + esc(note) + '</p>' : '', more = (s.rows ? rowsHtml(s) : '') + (s.extra ? s.extra(data) : '');
    copy.innerHTML = '<p class="cbt-k">' + esc(kicker) + '</p><h2 id="cbt-title" tabindex="-1">' + esc(s.title(data)) + '</h2>' + (body ? '<p class="cbt-d">' + esc(body) + '</p>' : '') + (s.noteLast ? more + noteP : noteP + more);
    copy.scrollTop = 0;
    show(0, dir || 1, true);
    dlg.querySelector('.cbt-foot').innerHTML = footHtml(s);
    if (s.last && !data.unlocked && data.quotes.length) { countTo(quote().total, 0); window.CardbitSiteAuth?.warm?.(); }
  }
  function go(n) {
    if (late || n < 0 || n > LAST || n === at) return;
    if (n === LAST) earnedNow = true; // skipping after going back from here never offers the reward again
    const dir = n - at; at = n; draw(dir); save('step');
    dlg.querySelector('#cbt-title')?.focus({ preventScroll: true });
  }
  function shut() { const d = dlg; dlg = null; late = false; clearInterval(tick); cancelAnimationFrame(countRaf); clearTimeout(swap); clearTimeout(turn); clearInterval(fan); if (d) { try { d.close(); } catch (e) { /* not modal */ } d.remove(); } }
  function end(action) {
    save(action); shut(); away();
    if (action === 'skip' && data.rewardBits && !data.unlocked && !data.earned && !earnedNow) pill({ preview, earn: true, bits: data.rewardBits });
  }
  // Leaving the last step. The first "Not Now" of an account that never paid gets one more screen when there is a limited-time
  // bonus for it; the server decides, and starts the hour. Nothing there, or no answer within 3 seconds: the tour just closes.
  let asking = false;
  async function leave() {
    if (late) { shut(); away(); return; }
    // Nothing to offer, or this account is already in its hour.
    if (data.unlocked || !data.quotes.length || (data.offer?.boost && data.offer.pct !== 100)) return end('done');
    if (asking) return;
    asking = true;
    dlg.classList.add('is-busy');
    const next = await askLater();
    asking = false;
    if (preview) ss.set(PREVIEW, 'end');
    if (!dlg) return;
    dlg.classList.remove('is-busy');
    if (!next) { shut(); away(); return; }
    showLater(next);
    dlg.querySelector('#cbt-title')?.focus({ preventScroll: true });
  }
  // The bonus to come back to, or null. Asking starts the hour, on the server.
  async function askLater() {
    try {
      const stop = AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined, head = { Accept: 'application/json' };
      const r = preview
        ? await fetch('/api/tour?preview=1&later=1', { credentials: 'same-origin', cache: 'no-store', headers: head, signal: stop })
        : await fetch('/api/tour', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { ...head, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'later', step: LAST }), signal: stop });
      const v = r.ok ? await r.json() : null, next = preview ? v : v?.tour;
      return next?.offer?.boost && next.quotes?.length && Date.parse(next.offer.endsAt) > Date.now() ? next : null;
    } catch (e) { return null; }
  }
  function showLater(next) {
    data = next; late = true;
    boosted(next.offer);
    if (dlg) draw(1); else { at = LAST; render(); }
    clearInterval(tick);
    tick = setInterval(() => {
      const el = dlg?.querySelector('[data-cbt-clock]');
      if (!el) return;
      if (Date.parse(data.offer.endsAt) <= Date.now()) { shut(); away(); return; }
      el.textContent = clock();
    }, 500);
  }
  // Top Up opened the Buy window. Closed without paying, on the same page and with nothing else open: the One-Hour Bonus, once.
  let watching = null;
  function unwatch() { if (watching) for (const t of ['cardbit:buy-closed', 'cardbit:topup-credited']) document.removeEventListener(t, watching); watching = null; }
  function watchBuy() {
    unwatch();
    if (late || data.unlocked || data.offer?.boost) return;
    const page = location.pathname;
    watching = e => {
      unwatch();
      if (e.type !== 'cardbit:buy-closed' || e.detail?.refused || location.pathname !== page) return;
      setTimeout(async () => { // after the window has let go of the page
        const free = () => !dlg && !document.querySelector('dialog[open]') && location.pathname === page;
        if (!free()) return;
        const next = await askLater();
        if (next && free()) showLater(next); else if (next) boosted(next.offer);
      }, 150);
    };
    for (const t of ['cardbit:buy-closed', 'cardbit:topup-credited']) document.addEventListener(t, watching);
  }
  // The Buy window and the bar at the top count the bonus, and its time, without a reload.
  function boosted(o) {
    try {
      const a = window.CardbitStoreContext?.state?.()?.account;
      if (a?.firstTopup) { Object.assign(a.firstTopup, { pct: o.pct, capBits: o.capBits, endsAt: o.endsAt, basePct: o.basePct || 20, boost: true, stacks: !!o.stacks }); delete a.firstTopup.twoPackBits; a.buy25 = true; }
    } catch (e) { /* the next page has it */ }
    if (preview) document.cookie = 'cb_offer=' + (o.pct === 100 ? 'firsthour.' : 'hour.') + Math.floor(Date.parse(o.endsAt) / 1000) + '; path=/; max-age=3600; samesite=lax; secure';
    window.dispatchEvent(new Event('cardbit:hour-offer'));
  }
  function onClick(e) {
    const t = e.target.closest('[data-cbt]');
    if (!t) return;
    const a = t.dataset.cbt;
    if (a === 'next') go(at + 1);
    else if (a === 'back') go(at - 1);
    else if (a === 'skip') end('skip');
    else if (a === 'leave') leave();
    else if (a === 'done') end('done');
    else if (a === 'view') show(Number(t.dataset.view), 0);
    else if (a === 'amt') pick(Number(t.dataset.cents));
    else if (a === 'try') { save('step'); ss.set(BACK, /^\/(open|demo|rip)/.test(location.pathname) ? '/' : location.pathname + location.search); } // started on a pack's results: going back there would play the pack again
    else if (a === 'buy') {
      const cents = quote().cents, acct = window.CardbitStoreContext?.state?.()?.account;
      if (cents === 2500 && acct) acct.buy25 = true; // the Buy window has a $25 button too, so the amount picked here is lit there
      watchBuy();
      end('buy');
      setTimeout(() => { if (window.CardbitSiteAuth?.buy) window.CardbitSiteAuth.buy(cents); else location.assign('/cardbits?cb_buy=' + cents); }, 60);
    }
  }
  function swipe(el) {
    let x = 0, y = 0, on = false;
    el.addEventListener('touchstart', e => { on = e.touches.length === 1; x = e.touches[0].clientX; y = e.touches[0].clientY; }, { passive: true });
    el.addEventListener('touchend', e => { if (!on) return; const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y; if (Math.abs(dx) > 48 && Math.abs(dx) > 1.6 * Math.abs(dy)) go(at + (dx < 0 ? 1 : -1)); }, { passive: true });
  }
  function render() {
    dlg = document.createElement('dialog');
    dlg.className = 'cbt' + (reduced() ? ' is-still' : '');
    dlg.setAttribute('aria-labelledby', 'cbt-title');
    dlg.innerHTML = '<div class="cbt-top"><div class="cbt-bars" aria-hidden="true">' + '<i></i>'.repeat(LAST) + '</div><span class="cbt-n"></span>' + (data.rewardBits ? '<span class="cbt-prize" role="img" aria-label="Finish for ' + fmt(data.rewardBits) + ' Bonus Cardbits">' + bits(16) + '<b>+' + fmt(data.rewardBits) + '</b></span>' : '') + '<button type="button" class="cbt-skip" data-cbt="skip">Skip Tour</button></div>' +
      '<div class="cbt-stage"><div class="cbt-views" role="group" aria-label="Pictures"></div></div><div class="cbt-copy"></div><div class="cbt-foot"></div>';
    document.body.append(dlg);
    dlg.addEventListener('click', onClick);
    // Esc on a keyboard leaves. Android's back sends the same event without a key, and goes one step back.
    let esc = false;
    const box = dlg;
    dlg.addEventListener('cancel', e => { if (e.target !== box) return; e.preventDefault(); if (at === LAST) leave(); else if (at && !esc) go(at - 1); else end('skip'); esc = false; });
    // Back twice without touching the screen: the browser closes the window without asking.
    dlg.addEventListener('close', e => { if (e.target !== box || dlg !== box) return; if (late) { shut(); away(); } else end(at === LAST ? 'done' : 'skip'); });
    dlg.addEventListener('keydown', e => { esc = e.key === 'Escape'; if (e.key === 'ArrowRight') go(at + 1); else if (e.key === 'ArrowLeft') go(at - 1); });
    swipe(dlg.querySelector('.cbt-stage'));
    draw(1);
    try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
    requestAnimationFrame(() => dlg?.classList.add('is-in'));
    dlg.querySelector('[data-cbt="next"],[data-cbt="buy"],[data-cbt="done"]')?.focus({ preventScroll: true });
  }

  // ---- Opening it, and its button ("Continue Tour", or "Earn 500 Cardbits" once skipped) ---------------------------------------------------
  async function load(o) {
    preview = !!o.preview;
    const r = await fetch('/api/tour' + (preview ? '?preview=1' : ''), { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).catch(() => null);
    if (!r || !r.ok) return false;
    data = await r.json();
    ready();
    if (!chosen) pickedCents = data.startCents || 2500;
    if (data.quotes.length && !data.quotes.some(q => q.cents === pickedCents)) pickedCents = data.quotes[0].cents;
    const kept = preview ? Number(ss.get(PREVIEW)) - 1 : data.ended ? 0 : data.step;
    at = kept > 0 && kept <= LAST ? kept : 0;
    return true;
  }
  // Today's top chases take the first place in the packs step; their pictures load behind the screens before it. Collectors' big hits
  // do the same in the card step.
  function ready() {
    const n = data.ship.hits?.length;
    STEPS.find(x => x.id === 'vault').views = n ? [{ ...HITS, ms: Math.max(3000, n * FAN_MS) }, KEEP, SELL] : [KEEP, SELL, SHIP];
    const s = STEPS.find(x => x.id === 'packs');
    s.views[0] = hasChases(data) ? { ...CHASES, ms: data.chases.length * FAN_MS } : RIP; // every card has its turn
  }
  function warmChases() {
    if (!hasChases(data) || at > 2) return;
    const load = list => list.forEach(c => { new Image().src = c.image; });
    load(data.chases.slice(0, 3)); setTimeout(() => load(data.chases.slice(3)), 1200);
  }
  /** Opens the tour where the collector left off (from the start once it has ended). */
  async function open(o = {}) {
    if (dlg || opening) return;
    opening = true;
    try {
      if (!(await load({ preview, ...o })) || document.querySelector('dialog[open]')) return;
      away(); render(); save('start'); warmChases();
    } finally { opening = false; }
  }
  async function pill(o = {}) {
    preview = !!o.preview;
    if (dlg || pillEl) return;
    let n = Number(o.bits) || 0;
    if (preview && !n && await load({ preview })) n = data.rewardBits || 0;
    if (dlg || pillEl || (o.earn && !n)) return;
    pillEl = document.createElement('div');
    pillEl.className = 'cbt-pill';
    pillEl.innerHTML = '<button type="button" data-cbt-pill="go">' + pic(LATCH + 'cheer.webp', '', ' width="34" height="36"') + '<span><b>' + (o.earn ? 'Earn ' + fmt(n) + ' Cardbits' : 'Continue Tour') + '</b>' + (n ? '<small>' + (o.earn ? 'Finish the Tour, Unlocks on Your First Top-Up' : 'Finish to Earn ' + fmt(n) + ' Cardbits') + '</small>' : '') + '</span></button><button type="button" data-cbt-pill="x" aria-label="Hide This">×</button>';
    pillEl.addEventListener('click', async e => {
      const b = e.target.closest('[data-cbt-pill]');
      if (!b) return;
      if (b.dataset.cbtPill === 'go') return open();
      if (preview) ss.set(PREVIEW, 'end'); else fetch('/api/tour', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'hide' }) }).catch(() => null);
      away();
    });
    document.body.append(pillEl);
  }
  function away() { pillEl?.remove(); pillEl = null; }

  // ---- A demo started from the tour ------------------------------------------------------------------------
  // The bar takes the menu's place at the bottom for the whole demo. It opens the tour at the step it was left on, at once, and
  // the page under it goes back to where the tour was.
  let barEl = null;
  function bar(o = {}) {
    preview = !!o.preview;
    if (barEl || dlg) return;
    barEl = document.createElement('div');
    barEl.className = 'cbt-return';
    barEl.innerHTML = '<button type="button"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Back to Tour</span></button>';
    barEl.firstChild.addEventListener('click', back);
    document.documentElement.classList.add('cbt-demo');
    document.body.append(barEl);
    load({ preview }).catch(() => null); // ready before it is needed
  }
  function unbar() { barEl?.remove(); barEl = null; document.documentElement.classList.remove('cbt-demo'); }
  async function back() {
    const from = ss.get(BACK) || '/';
    ss.set(BACK, '');
    unbar();
    const page = new URL(from, location.origin), store = window.CardbitStoreContext;
    // The store changes its own pages without loading them; any other page is loaded, and opens the tour itself (?tour=1).
    if (/^\/demo\//.test(location.pathname) && store?.go && page.pathname === '/') store.go('');
    else if (page.pathname !== location.pathname) { page.searchParams.set('tour', '1'); location.assign(page.href); return; }
    await open();
  }
  window.CardbitTour = { open, close: shut, pill, away, bar, unbar, back, busy: () => !!dlg || opening, _go: go };
})();
