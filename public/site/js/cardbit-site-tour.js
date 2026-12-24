/*
 * Cardbit standalone site: the new-collector tour (Trevor, Dec 23 2026: "It should walk someone through opening packs, demo
 * openings, shipping, the features of the website like the missions, spins, bitbots etc, and how their rewards will all unlock on
 * their first top up. It should explain how much they get once they top up including all bonuses"; "very well made, animated,
 * easy to understand with graphics").
 *
 * - Never part of the page: cardbit-site-unlocked.js loads this file and cardbit-site-tour.css when the tour opens.
 * - Data: GET /api/tour (app/site/promos/tour.server.ts). Its place is saved with POST /api/tour. Skip, Esc and finishing end it
 *   for good on every device; leaving halfway leaves a small "Continue Tour" button.
 * - The last step's totals come from the server, by the same rules that credit the payment.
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
  const pic = (src, cls, extra = '') => '<img class="' + cls + '" src="' + esc(src) + '" alt="" draggable="false"' + extra + '>';
  const bits = (px = 18) => '<img class="cbt-ico" alt="" width="' + px + '" height="' + px + '" src="' + esc(document.querySelector('.cb-wallet-link .cb-balance img')?.getAttribute('src') || '/site/assets/cardbit-bits-card-emblem.png') + '">';
  const usd = cents => '$' + (cents % 100 ? (cents / 100).toFixed(2) : cents / 100);

  let data = null, dlg = null, at = 0, preview = false, pillEl = null, pickedCents = 2500, swap = 0, countRaf = 0, opening = false;

  // ---- The seven steps ----------------------------------------------------------------------------
  // scene: background picture; art: what stands in it; body: text under the title; tryIt: a place to go and look.
  const cheapest = d => d.packs[0], dearest = d => d.packs[d.packs.length - 1];
  const spread = (d, n) => { const p = d.packs; if (p.length <= n) return p; return Array.from({ length: n }, (_, i) => p[Math.round(i * (p.length - 1) / (n - 1))]); };
  const STEPS = [
    {
      id: 'vault', scene: 'vault', kicker: 'Your Card',
      title: d => d.openedFree && d.card ? 'Your Card Is in My Vault' : 'Your Cards Live in My Vault',
      body: () => 'Every Card You Pull Waits for You Here. Keep It, Sell It Back for Cardbits, or Have It Shipped Home.',
      note: d => d.keepCard ? 'Any Top-Up Keeps Your Free Pack Card for Good.' : '',
      art: d => '<span class="cbt-halo"></span><span class="cbt-card cbt-rise">' + pic(d.card ? d.card.image : '/site/fast/card-back-en.webp', 'cbt-card-img') + '<i class="cbt-shine"></i></span>' +
        '<span class="cbt-tags"><b>Keep</b><b>Sell Back</b><b>Ship</b></span>',
    },
    {
      id: 'packs', scene: 'stage', kicker: 'Opening Packs',
      title: () => 'Pick a Pack and Rip It Open',
      body: d => '100 Cardbits = $1. ' + (cheapest(d) ? 'Packs Start at ' + fmt(cheapest(d).bits) + ' Cardbits, and ' : '') + (cheapest(d) ? 'Every Pack Shows Its Odds Before You Buy.' : 'Every Pack Shows Its Odds Before You Buy.'),
      art: d => {
        const p = spread(d, 3), one = (x, c) => x ? pic(x.art, 'cbt-pack ' + c) : '';
        return one(p[0], 'is-left') + one(p[2], 'is-right') + '<span class="cbt-burst"></span>' + pic('/site/fast/card-back-en.webp', 'cbt-pull') + one(p[1] || p[0], 'is-mid') + pic(LATCH + 'cheer.webp', 'cbt-latch is-right');
      },
    },
    {
      id: 'demo', scene: 'holo', kicker: 'Demo Openings',
      title: () => 'Try Any Pack for Free',
      body: () => 'A Demo Opening Plays the Whole Rip for 0 Cardbits, With the Same Cards and Odds as the Pack. You Just Don’t Keep Those Cards.',
      art: d => '<span class="cbt-holo">' + spread(d, 4).map((x, i) => pic(x.art, 'cbt-holo-pack', ' style="--i:' + i + '"')).join('') + '<i class="cbt-scan"></i></span><span class="cbt-free">' + bits(22) + '0</span>',
      tryIt: d => dearest(d) ? { label: 'Try a Demo Opening', href: '/demo/' + encodeURIComponent(dearest(d).id) } : null,
    },
    {
      id: 'missions', scene: 'reel', kicker: 'Missions and Daily Spins',
      title: () => 'Free Spins Every Day',
      body: () => 'Spin Once a Day for XP, Sparks or a Card. Missions Pay XP and Sparks as You Collect.',
      note: d => d.unlocked ? '' : 'Missions You Finish Now Pay Out After Your First Top-Up.',
      art: () => {
        const t = ['xp', 'sparks', 'card'], tile = k => '<span class="cbt-tile is-' + k + '">' + (k === 'card' ? pic('/site/fast/card-back-en.webp', '') : pic('/site/img/events/reward-' + k + '.webp', '')) + '</span>';
        return '<span class="cbt-reel"><span class="cbt-strip">' + Array.from({ length: 15 }, (_, i) => tile(t[i % 3])).join('') + '</span></span><span class="cbt-win"></span>' +
          '<span class="cbt-list">' + pic(IMG + 'list.webp', '') + '<i></i><i></i><i></i></span>' + pic('/site/assets/cardbit-spin-basic-happy.svg', 'cbt-spinner');
      },
      tryIt: () => ({ label: 'See Your Rewards', href: '/rewards' }),
    },
    {
      id: 'bitbots', scene: 'bots', kicker: 'BitBots',
      title: () => 'Pick Your BitBot',
      body: () => 'Your BitBot Is Your Face on Cardbit. Six Are Free Right Now, and New Ones Join as You Level Up.',
      art: () => [['blazebit-play', 'is-left'], ['mossbit-hype', 'is-right'], ['latch-hype', 'is-mid']].map(([f, c]) => pic('/site/img/idles/' + f + '.svg', 'cbt-bot ' + c)).join(''),
      tryIt: () => ({ label: 'Meet the BitBots', href: '/bitbots' }),
    },
    {
      id: 'ship', scene: 'ship', kicker: 'Shipping',
      title: () => 'Get Your Cards Shipped Home',
      body: d => 'Every Card Goes Out in a Sleeve and Top Loader for ' + fmt(d.ship.bits) + ' Cardbits a Shipment.' + (d.ship.freeAfterCents ? ' Once You’ve Spent ' + usd(d.ship.freeAfterCents) + ', Your First Shipment Is Free.' : ''),
      art: d => '<span class="cbt-drop">' + pic(d.card ? d.card.image : '/site/fast/card-back-en.webp', 'cbt-card-img') + '</span>' + pic(IMG + 'ship.webp', 'cbt-front') + pic(LATCH + 'share-present.webp', 'cbt-latch is-door'),
    },
    {
      id: 'unlock', scene: 'gate', kicker: 'Your First Top-Up', last: true,
      title: d => d.unlocked ? 'Everything Is Unlocked' : 'One Top-Up Unlocks Everything',
      body: d => d.unlocked ? 'You’ve Topped Up Already, So Every Feature and Reward Is Yours.' : '',
      art: () => '<span class="cbt-rays"></span>' + pic(IMG + 'stack.webp', 'cbt-stack') + '<span class="cbt-lockup">' + pic(IMG + 'lock.webp', 'is-shut') + pic(IMG + 'unlock.webp', 'is-open') + '</span>',
      extra: unlockHtml,
    },
  ];
  const LAST = STEPS.length - 1;

  // ---- Step 7: what the first top-up adds and opens -------------------------------------------------
  const quote = () => data.quotes.find(q => q.cents === pickedCents) || data.quotes[0];
  function linesHtml(q) {
    const rows = q.lines.map(l => '<li class="is-' + esc(l.key) + '"><span>' + esc(l.label) + '</span><b>' + (l.key === 'topup' ? '' : '+') + fmt(l.bits) + '</b></li>');
    if (data.freePack && q.cents >= data.freePack.minDollars * 100) rows.push('<li class="is-pack"><span>Free Pack</span><b>+1</b></li>');
    return rows.join('');
  }
  function unlockHtml(d) {
    if (d.unlocked || !d.quotes.length) return '';
    const r = d.rewards || {}, got = [r.xp && '+' + fmt(r.xp) + ' XP', r.sparks && '+' + fmt(r.sparks) + ' Sparks'].filter(Boolean).join(', ');
    const opens = [d.keepCard && 'Your Free Pack Card Stays Yours', r.count ? r.count + (r.count === 1 ? ' Reward' : ' Rewards') + ' You Earned' + (got ? ': ' + got : '') : 'Mission and Badge Rewards',
      d.chat ? 'Friend Messages' : 'Live Chat and Friend Messages', 'Card Trades', 'Spark Shop', 'Bonus Codes'].filter(Boolean);
    const ends = d.offer?.boost && d.offer.endsAt ? '<p class="cbt-ends">Double Cardbits Ends @ ' + esc(new Date(d.offer.endsAt).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })) + '</p>' : '';
    return '<div class="cbt-amts" role="group" aria-label="Pick a Top-Up">' + d.quotes.map(q => '<button type="button" data-cbt="amt" data-cents="' + q.cents + '" aria-pressed="' + (q.cents === pickedCents) + '">' + usd(q.cents) + '</button>').join('') + '</div>' +
      '<div class="cbt-get" aria-live="polite"><span>You Get</span><strong>' + bits(30) + '<span data-cbt-total>' + fmt(quote().total) + '</span></strong></div>' +
      '<ul class="cbt-lines">' + linesHtml(quote()) + '</ul>' + ends +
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
    pickedCents = cents;
    for (const b of dlg.querySelectorAll('[data-cbt="amt"]')) b.setAttribute('aria-pressed', String(Number(b.dataset.cents) === cents));
    dlg.querySelector('.cbt-lines').innerHTML = linesHtml(quote());
    dlg.querySelector('[data-cbt="buy"]').textContent = 'Top Up ' + usd(cents);
    countTo(quote().total, from);
  }

  // ---- Window ---------------------------------------------------------------------------------------
  function save(action) {
    if (preview) { ss.set(PREVIEW, action === 'skip' || action === 'done' || action === 'buy' ? 'end' : String(at + 1)); return; }
    fetch('/api/tour', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action, step: at }) }).catch(() => null);
  }
  function footHtml(s) {
    const back = at ? '<button type="button" class="cbt-btn is-back" data-cbt="back" aria-label="Back"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>' : '';
    if (s.last) return data.unlocked || !data.quotes.length
      ? back + '<button type="button" class="cbt-btn is-next" data-cbt="done">Start Collecting</button>'
      : back + '<button type="button" class="cbt-btn is-try" data-cbt="done">Not Now</button><button type="button" class="cbt-btn is-buy" data-cbt="buy">Top Up ' + usd(quote().cents) + '</button>';
    const t = s.tryIt && s.tryIt(data);
    return back + (t ? '<a class="cbt-btn is-try" data-cbt="try" href="' + esc(t.href) + '">' + esc(t.label) + '</a>' : '') + '<button type="button" class="cbt-btn is-next" data-cbt="next">' + (at ? 'Next' : 'Show Me') + '</button>';
  }
  function draw(dir) {
    const s = STEPS[at], note = s.note && s.note(data), body = s.body(data), still = reduced();
    clearTimeout(swap);
    dlg.dataset.step = s.id;
    dlg.querySelectorAll('.cbt-bars i').forEach((b, i) => b.classList.toggle('is-on', i <= at));
    dlg.querySelector('.cbt-n').textContent = (at + 1) + ' of ' + STEPS.length;
    const stage = dlg.querySelector('.cbt-stage'), old = stage.querySelector('.cbt-scene:not(.is-out)');
    const sc = document.createElement('div');
    sc.className = 'cbt-scene is-' + s.id; sc.style.setProperty('--dir', dir < 0 ? -1 : 1);
    sc.innerHTML = '<div class="cbt-frame">' + pic(IMG + s.scene + '.webp', 'cbt-bg') + s.art(data) + '</div>';
    stage.append(sc);
    if (old) { if (still) old.remove(); else { old.style.setProperty('--dir', dir < 0 ? -1 : 1); old.classList.add('is-out'); swap = setTimeout(() => stage.querySelectorAll('.is-out').forEach(x => x.remove()), 420); } }
    const copy = dlg.querySelector('.cbt-copy');
    copy.innerHTML = '<p class="cbt-k">' + esc(s.kicker) + '</p><h2 id="cbt-title" tabindex="-1">' + esc(s.title(data)) + '</h2>' + (body ? '<p class="cbt-d">' + esc(body) + '</p>' : '') + (note ? '<p class="cbt-note">' + esc(note) + '</p>' : '') + (s.extra ? s.extra(data) : '');
    copy.scrollTop = 0;
    dlg.querySelector('.cbt-foot').innerHTML = footHtml(s);
    if (s.last && !data.unlocked && data.quotes.length) countTo(quote().total, 0);
    const next = STEPS[at + 1];
    if (next) { const im = new Image(); im.src = IMG + next.scene + '.webp'; }
  }
  function go(n) {
    if (n < 0 || n > LAST || n === at) return;
    const dir = n - at; at = n; draw(dir); save('step');
    dlg.querySelector('#cbt-title')?.focus({ preventScroll: true });
  }
  function shut() { const d = dlg; dlg = null; cancelAnimationFrame(countRaf); clearTimeout(swap); if (d) { try { d.close(); } catch (e) { /* not modal */ } d.remove(); } }
  function end(action) { save(action); shut(); away(); }
  function onClick(e) {
    const t = e.target.closest('[data-cbt]');
    if (!t) return;
    const a = t.dataset.cbt;
    if (a === 'next') go(at + 1);
    else if (a === 'back') go(at - 1);
    else if (a === 'skip') end('skip');
    else if (a === 'done') end('done');
    else if (a === 'amt') pick(Number(t.dataset.cents));
    else if (a === 'try') { if (!preview) save('step'); else ss.set(PREVIEW, String(at + 1)); }
    else if (a === 'buy') {
      const cents = quote().cents;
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
    dlg.innerHTML = '<div class="cbt-top"><div class="cbt-bars" aria-hidden="true">' + STEPS.map(() => '<i></i>').join('') + '</div><span class="cbt-n"></span><button type="button" class="cbt-skip" data-cbt="skip">Skip Tour</button></div>' +
      '<div class="cbt-stage" aria-hidden="true"></div><div class="cbt-copy"></div><div class="cbt-foot"></div>';
    document.body.append(dlg);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('cancel', e => { e.preventDefault(); end('skip'); });
    dlg.addEventListener('keydown', e => { if (e.key === 'ArrowRight') go(at + 1); else if (e.key === 'ArrowLeft') go(at - 1); });
    swipe(dlg.querySelector('.cbt-stage'));
    draw(1);
    try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
    requestAnimationFrame(() => dlg?.classList.add('is-in'));
    dlg.querySelector('[data-cbt="next"],[data-cbt="buy"],[data-cbt="done"]')?.focus({ preventScroll: true });
  }

  // ---- Opening it, and the "Continue Tour" button ---------------------------------------------------
  async function load(o) {
    preview = !!o.preview;
    const r = await fetch('/api/tour' + (preview ? '?preview=1' : ''), { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).catch(() => null);
    if (!r || !r.ok) return false;
    data = await r.json();
    if (data.quotes.length && !data.quotes.some(q => q.cents === pickedCents)) pickedCents = data.quotes[0].cents;
    const kept = preview ? Number(ss.get(PREVIEW)) - 1 : data.ended ? 0 : data.step;
    at = kept > 0 && kept <= LAST ? kept : 0;
    return true;
  }
  /** Opens the tour where the collector left off (from the start once it has ended). */
  async function open(o = {}) {
    if (dlg || opening) return;
    opening = true;
    try {
      if (!(await load({ preview, ...o })) || document.querySelector('dialog[open]')) return;
      away(); render(); save('start');
    } finally { opening = false; }
  }
  function pill(o = {}) {
    preview = !!o.preview;
    if (dlg || pillEl) return;
    pillEl = document.createElement('div');
    pillEl.className = 'cbt-pill';
    pillEl.innerHTML = '<button type="button" data-cbt-pill="go">' + pic(LATCH + 'cheer.webp', '', ' width="34" height="36"') + '<span>Continue Tour</span></button><button type="button" data-cbt-pill="x" aria-label="End the Tour">×</button>';
    pillEl.addEventListener('click', async e => {
      const b = e.target.closest('[data-cbt-pill]');
      if (!b) return;
      if (b.dataset.cbtPill === 'go') return open();
      if (preview) ss.set(PREVIEW, 'end'); else fetch('/api/tour', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'skip' }) }).catch(() => null);
      away();
    });
    document.body.append(pillEl);
  }
  function away() { pillEl?.remove(); pillEl = null; }
  window.CardbitTour = { open, pill, away, busy: () => !!dlg || opening, _go: go };
})();
