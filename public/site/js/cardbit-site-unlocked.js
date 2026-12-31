/*
 * Cardbit standalone site: "Everything Unlocked" window after a collector's first top-up (Trevor, Dec 6 2026:
 * "a window after their first purchase showing them what all unlocks ... what features they get, and all the held
 * rewards that are now unlocked like sparks, XP, cardbits").
 *
 * - Data: GET /api/missions?first=1 (app/site/promos/unlocked-window.server.ts). Read-only.
 * - When it shows: right after the Buy window confirms the first payment (cardbit-site-auth.js asks takeOver() and
 *   skips its own "Cardbits Added" step), or on the next page load (Buy & Open, a payment that confirmed late, or a
 *   bank-redirect return). Never on a pack opening page or over another open window. Once per browser per top-up.
 * - Claim All uses the normal POST /api/missions claim for each reward, which pays once on the server.
 * - Reduced motion: no rays, pops or count-up.
 * Styles: public/site/css/cardbit-site-unlocked.css (prefix cbuw-). Loaded with the app nav on every site page.
 */
(function () {
  'use strict';
  if (window.CardbitUnlocked) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  const ss = { get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  const TOUR_V = document.currentScript?.dataset.tour || '';
  const SEEN = id => 'cbuw-seen:' + id, DONE = 'cbuw-done', PENDING = 'cbuw-pending';

  const ICON = {
    lockShut: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 7.6-1.7"/><circle cx="12" cy="16" r="1.4" fill="currentColor"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a7.5 7.5 0 0 1-11 6.6L4 20l1.4-4.4A7.5 7.5 0 1 1 20 12z"/></svg>',
    friends: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.6c2.3.2 4 1.7 4.5 4.4"/></svg>',
    trades: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h13l-3.5-3.5"/><path d="M20 16H7l3.5 3.5"/></svg>',
    sparks: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/></svg>',
    codes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9V6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5V9a3 3 0 0 0 0 6v2.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5V15a3 3 0 0 0 0-6z"/><path d="M14 5v14" stroke-dasharray="2 2.5"/></svg>',
    rewards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M16 5.5h3a3 3 0 0 1-3 3.5M8 5.5H5a3 3 0 0 0 3 3.5"/><path d="M12 13v3.5M8.5 20h7l-.8-3.5H9.3z"/></svg>',
  };

  // Cardbits emblem and Sparks icon beside every amount (Trevor, Dec 6 2026), the same images the header uses.
  const imgSrc = (sel, fallback) => document.querySelector(sel)?.getAttribute('src') || fallback;
  const BITS = (px = 16) => '<img class="cbuw-ico" alt="" width="' + px + '" height="' + px + '" src="' + esc(imgSrc('.cb-wallet-link .cb-balance img', '/site/assets/cardbit-bits-card-emblem.png')) + '">';
  const SPARK = (px = 16) => '<img class="cbuw-ico" alt="" width="' + px + '" height="' + px + '" src="' + esc(imgSrc('.cb-sparks-link img', '/site/assets/cardbit-sparks.svg')) + '">';
  const bitsAmt = (n, sign = '', px = 16) => '<span class="cbuw-amt">' + BITS(px) + sign + fmt(n) + '</span>';
  let tourOn = false, tourBits = 0, wasLocked = false, data = null, dlg = null, asking = null, held = null;

  function signedIn() {
    if (window.CardbitSiteSession && window.CardbitSiteSession.signedIn === false) return false;
    return document.documentElement.classList.contains('cb-member') || (() => { try { return !!localStorage.getItem('cbMember'); } catch (e) { return false; } })();
  }
  async function ask() {
    if (asking) return asking;
    asking = (async () => {
      try {
        const r = await fetch('/api/missions?first=1', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
        if (!r.ok) return null;
        const v = await r.json();
        if (v.locked) { wasLocked = true; held = v.held || null; paintChip(); } else if (held) { held = null; paintChip(); }
        if (v.done) ss.set(DONE, '1');
        tourOn = !!v.tourOn; tourBits = Number(v.tourBits) || 0;
        if (v.tour) tourSoon(v.tour); else if ('tour' in v) window.CardbitTour?.away();
        return v;
      } catch (e) { return null; } finally { setTimeout(() => { asking = null; }, 0); }
    })();
    return asking;
  }
  // The pack opening page and its results (/openings/<id>/reveal).
  const onOpening = () => /^\/open(ings)?(\/|$)/.test(location.pathname);
  const busyPage = () => onOpening() || [...document.querySelectorAll('dialog[open]')].some(d => d !== dlg);

  async function maybeShow(tries = 0) {
    const v = data && data.show ? data : await ask();
    if (!v || !v.show || ls.get(SEEN(v.id))) { if (v && v.show === false && wasLocked && tries < 8 && ss.get(PENDING)) setTimeout(() => maybeShow(tries + 1), 1500); return; }
    data = v;
    if (busyPage()) { ss.set(PENDING, '1'); if (tries < 120) setTimeout(() => maybeShow(tries + 1), 1500); return; }
    render(v);
  }

  // ---- Window -------------------------------------------------------------------------------------
  function linesHtml(v) {
    return v.lines.map(l => '<li class="cbuw-line is-' + esc(l.key) + '"><span>' + esc(l.label) + '</span><b>' + bitsAmt(l.bits, '+') + '</b></li>').join('');
  }
  function rewardsHtml(v) {
    const r = v.rewards;
    if (!r || !r.count) return '';
    const chips = [r.xp && '<span class="cbuw-chip is-xp">+' + fmt(r.xp) + ' XP</span>', r.sparks && '<span class="cbuw-chip is-sparks">' + SPARK(15) + '+' + fmt(r.sparks) + ' Sparks</span>',
      '<span class="cbuw-chip is-badge">' + r.count + (r.count === 1 ? ' Badge' : ' Badges') + '</span>', r.emotes && '<span class="cbuw-chip is-emote">' + r.emotes + (r.emotes === 1 ? ' Emote' : ' Emotes') + '</span>'].filter(Boolean).join('');
    const art = r.items.filter(i => i.art).slice(0, 5).map(i => '<img src="' + esc(i.art) + '" alt="" width="44" height="44" loading="lazy" title="' + esc(i.badge || i.title) + '">').join('');
    return '<section class="cbuw-card cbuw-rewards" aria-labelledby="cbuw-rw-h"><h3 id="cbuw-rw-h" class="cbuw-h">Rewards You Earned, Ready to Claim</h3>' +
      '<p class="cbuw-sub">Missions and Badges Kept Counting While They Were Held. Claim Them Now.</p>' +
      (art ? '<div class="cbuw-art">' + art + (r.count > 5 ? '<span class="cbuw-more">+' + (r.count - 5) + '</span>' : '') + '</div>' : '') +
      '<div class="cbuw-chips">' + chips + '</div>' +
      '<button type="button" class="cbuw-btn cbuw-claim" data-cbuw="claim">Claim All ' + r.count + (r.count === 1 ? ' Reward' : ' Rewards') + '</button><p class="cbuw-msg" role="status"></p></section>';
  }
  function featuresHtml(v) {
    return '<section class="cbuw-card" aria-labelledby="cbuw-ft-h"><h3 id="cbuw-ft-h" class="cbuw-h">Now Unlocked</h3><ul class="cbuw-feats">' +
      v.features.map(f => '<li>' + (f.href ? '<a class="cbuw-feat" href="' + esc(f.href) + '">' : '<span class="cbuw-feat">') +
        '<span class="cbuw-ic">' + (ICON[f.key] || ICON.lock) + '</span><span><b>' + esc(f.title) + '</b><small>' + esc(f.text) + '</small></span>' +
        (f.href ? '</a>' : '</span>') + '</li>').join('') + '</ul></section>';
  }
  function render(v) {
    ls.set(SEEN(v.id), '1');
    ss.set(PENDING, '');
    dlg?.remove();
    dlg = document.createElement('dialog');
    dlg.className = 'cbuw' + (reduced() ? ' is-still' : '');
    dlg.setAttribute('aria-labelledby', 'cbuw-title');
    dlg.innerHTML =
      '<button type="button" class="cbuw-x" data-cbuw="close" aria-label="Close">×</button>' +
      '<div class="cbuw-hero"><div class="cbuw-badge"><span class="cbuw-rays" aria-hidden="true"></span><span class="cbuw-ring" aria-hidden="true"></span><span class="cbuw-lock">' + ICON.lock + '</span></div>' +
      '<p class="cbuw-kicker">' + (v.kind === 'pass' ? 'Welcome to Pack Pass' : 'First Top-Up Complete') + '</p><h2 id="cbuw-title" class="cbuw-title">Everything Is Unlocked</h2>' +
      '<p class="cbuw-lede">Thanks for Your First Purchase. Here’s Everything That’s Yours Now.</p></div>' +
      (v.lines.length ? '<section class="cbuw-card cbuw-bits" aria-labelledby="cbuw-bits-h"><h3 id="cbuw-bits-h" class="cbuw-h">Cardbits Added</h3><ul class="cbuw-lines">' + linesHtml(v) + '</ul>' +
        '<div class="cbuw-total"><span>Total Added</span><b class="cbuw-amt">' + BITS(24) + '<span data-cbuw-count="' + v.total + '">+' + fmt(v.total) + '</span></b></div>' +
        '<p class="cbuw-bal">Your Balance Is Now <b class="cbuw-amt" data-cb-plain>' + BITS(15) + fmt(v.balance) + ' Cardbits</b></p></section>' : '') +
      rewardsHtml(v) + featuresHtml(v) +
      '<div class="cbuw-foot"><button type="button" class="cbuw-btn cbuw-go" data-cbuw="close">Keep Collecting</button>' +
      '<p class="cbuw-fine"><a href="/policies#first-topup-unlocks">What Your First Top-Up Unlocks</a></p></div>';
    document.body.append(dlg);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('close', () => { dlg?.remove(); dlg = null; });
    try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
    requestAnimationFrame(() => dlg?.classList.add('is-in'));
    dlg.querySelector(v.rewards?.count ? '.cbuw-claim' : '.cbuw-go')?.focus({ preventScroll: true }); dlg.scrollTop = 0;
    countUp();
  }
  function countUp() {
    const b = dlg?.querySelector('[data-cbuw-count]');
    if (!b || reduced()) return;
    const to = Number(b.dataset.cbuwCount), t0 = performance.now(), ms = 1100;
    const step = t => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); b.textContent = '+' + fmt(Math.round(to * e)); if (k < 1 && dlg) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  async function claimAll(btn) {
    const msg = dlg.querySelector('.cbuw-msg');
    btn.disabled = true; btn.textContent = 'Claiming…';
    let xp = 0, sparks = 0, n = 0, failed = 0;
    for (const id of data.rewards.ids) {
      try {
        const r = await fetch('/api/missions', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'claim', id }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.result) { n++; if (!j.result.already) { xp += j.result.xp || 0; sparks += j.result.sparks || 0; } } else failed++;
      } catch (e) { failed++; }
    }
    if (sparks) window.CardbitSparks?.sync();
    if (!dlg) return;
    const card = dlg.querySelector('.cbuw-rewards');
    card.classList.add('is-claimed');
    btn.textContent = failed ? 'Some Rewards Didn’t Claim' : 'All Claimed';
    msg.innerHTML = n ? 'Claimed ' + n + (n === 1 ? ' Reward' : ' Rewards') + (xp ? ': +' + fmt(xp) + ' XP' : '') + (sparks ? ', +' + fmt(sparks) + ' Sparks' : '') + '. Your Badges Are in Your <a href="/rewards">Badge Case</a>.' : '';
    if (failed) msg.innerHTML += (n ? ' ' : '') + 'Try the Rest on <a href="/rewards">Rewards</a>.';
    try { document.dispatchEvent(new CustomEvent('cardbit:missions-claimed')); window.CardbitUnlocks?.check?.('claim'); } catch (e) { /* optional */ }
  }
  function onClick(e) {
    const t = e.target.closest('[data-cbuw]');
    if (!t) { if (e.target === dlg) dlg.close(); return; }
    if (t.dataset.cbuw === 'close') dlg.close();
    else if (t.dataset.cbuw === 'claim' && !t.disabled) claimAll(t);
    else if (t.dataset.cbuw === 'buy') buy();
    else if (t.dataset.cbuw === 'tour') { dlg.close(); loadTour(() => window.CardbitTour.open()); }
  }

  // ---- Header wallet lock chip + "Waiting For You" panel (Trevor, Dec 6 2026: "Let's go with the header wallet") ----
  // Never-topped-up accounts: a lock count beside the header balance. Tapping it lists what the first top-up releases:
  // sign-up / Founding Cardbits, Locked Cardbits from Sell Back, and the Sparks and XP of rewards already earned.
  function chipLabel(h) { return h.bits > 0 ? BITS(17) + '<span>' + fmt(h.bits) + '</span>' : h.rewards.sparks ? SPARK(17) + '<span>' + fmt(h.rewards.sparks) + '</span>' : '<span>' + h.rewards.count + (h.rewards.count === 1 ? ' Reward' : ' Rewards') + '</span>'; }
  function chipAria(h) {
    return 'Waiting for Your First Top-Up: ' + [h.bits && fmt(h.bits) + ' Cardbits', h.rewards.sparks && fmt(h.rewards.sparks) + ' Sparks', h.rewards.xp && fmt(h.rewards.xp) + ' XP'].filter(Boolean).join(', ');
  }
  function paintChip() {
    const h = held, want = !!(h && wasLocked && (h.bits > 0 || h.rewards.count > 0));
    for (const w of document.querySelectorAll('.cb-wallet-link')) {
      let c = w.nextElementSibling?.classList?.contains('cbuw-chip-held') ? w.nextElementSibling : null;
      if (!want) { c?.remove(); continue; }
      if (!c) { c = document.createElement('button'); c.type = 'button'; c.className = 'cbuw-chip-held'; c.dataset.cbuwHeld = ''; w.after(c); }
      const html = ICON.lockShut + chipLabel(h);
      if (c.innerHTML !== html) c.innerHTML = html;
      c.setAttribute('aria-label', chipAria(h)); c.title = 'Waiting for Your First Top-Up';
    }
    document.documentElement.classList.toggle('cbuw-has-held', want);
  }
  // The storefront redraws its header; put the chip back when it does.
  let paintQueued = false;
  // A balance change (Sell Back, pack, reward) can change what's waiting, so ask again then.
  let lastBal = null;
  new MutationObserver(() => {
    if (!held || paintQueued) return;
    paintQueued = true;
    requestAnimationFrame(() => {
      paintQueued = false; paintChip();
      const bal = document.querySelector('[data-wallet-balance]')?.textContent || null;
      if (lastBal !== null && bal !== lastBal) reask();
      lastBal = bal;
    });
  })
    .observe(document.documentElement, { childList: true, subtree: true });
  function openHeld() {
    const h = held;
    if (!h) return;
    dlg?.remove();
    dlg = document.createElement('dialog');
    dlg.className = 'cbuw cbuw-held' + (reduced() ? ' is-still' : '');
    dlg.setAttribute('aria-labelledby', 'cbuw-title');
    const r = h.rewards;
    const chips = [r.xp && '<span class="cbuw-chip is-xp">+' + fmt(r.xp) + ' XP</span>', r.sparks && '<span class="cbuw-chip is-sparks">' + SPARK(15) + '+' + fmt(r.sparks) + ' Sparks</span>',
      r.count && '<span class="cbuw-chip is-badge">' + r.count + (r.count === 1 ? ' Badge' : ' Badges') + '</span>'].filter(Boolean).join('');
    const art = r.items.filter(i => i.art).map(i => '<img src="' + esc(i.art) + '" alt="" width="40" height="40" loading="lazy" title="' + esc(i.badge || i.title) + '">').join('');
    dlg.innerHTML =
      '<button type="button" class="cbuw-x" data-cbuw="close" aria-label="Close">×</button>' +
      '<div class="cbuw-hero"><div class="cbuw-badge is-shut"><span class="cbuw-ring" aria-hidden="true"></span><span class="cbuw-lock">' + ICON.lockShut + '</span></div>' +
      '<p class="cbuw-kicker">Waiting for You</p><h2 id="cbuw-title" class="cbuw-title">Unlocks With Your <span class="cbuw-nw">First Top-Up</span></h2>' +
      '<p class="cbuw-lede">You’ve Earned These Already. Any Top-Up Adds Them to Your Account.</p></div>' +
      (h.lines.length ? '<section class="cbuw-card cbuw-bits" aria-labelledby="cbuw-bits-h"><h3 id="cbuw-bits-h" class="cbuw-h">Cardbits Waiting</h3><ul class="cbuw-lines">' +
        h.lines.map(l => '<li class="cbuw-line is-' + esc(l.key) + '"><span>' + esc(l.label) + '</span><b>' + bitsAmt(l.bits) + '</b></li>').join('') + '</ul>' +
        '<div class="cbuw-total"><span>Total Waiting</span><b class="cbuw-amt">' + BITS(24) + fmt(h.bits) + '</b></div></section>' : '') +
      (r.count ? '<section class="cbuw-card" aria-labelledby="cbuw-rw-h"><h3 id="cbuw-rw-h" class="cbuw-h">Rewards Earned, Ready to Claim</h3>' +
        (art ? '<div class="cbuw-art">' + art + (r.count > r.items.length ? '<span class="cbuw-more">+' + (r.count - r.items.length) + '</span>' : '') + '</div>' : '') +
        '<div class="cbuw-chips">' + chips + '</div><p class="cbuw-sub">From ' + r.count + (r.count === 1 ? ' Mission or Badge' : ' Missions and Badges') + ' You’ve Finished.</p></section>' : '') +
      (h.bonusPct ? '<p class="cbuw-plus"><b>+' + h.bonusPct + '% Bonus Cardbits</b> on Your First Top-Up, Any Amount.</p>' : '') +
      '<p class="cbuw-also">Also Unlocks Live Chat, Friend Messages, Card Trades, the Spark Shop and Bonus Codes.</p>' +
      '<div class="cbuw-foot"><button type="button" class="cbuw-btn cbuw-claim" data-cbuw="buy">Top Up to Unlock</button>' +
      (tourOn ? '<button type="button" class="cbuw-tour" data-cbuw="tour">Take the Tour' + (tourBits ? ' and Earn ' + fmt(tourBits) + ' Cardbits' : '') + '</button>' : '') +
      '<p class="cbuw-fine">Daily Spins, Check-In and the Daily Giveaway’s Free Entry Stay Open Without Buying. <a href="/policies#first-topup-unlocks">Details</a></p></div>';
    document.body.append(dlg);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('close', () => { dlg?.remove(); dlg = null; });
    try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
    requestAnimationFrame(() => dlg?.classList.add('is-in'));
    dlg.querySelector('.cbuw-claim')?.focus({ preventScroll: true }); dlg.scrollTop = 0;
  }
  function buy() {
    dlg?.close();
    setTimeout(() => { if (window.CardbitSiteAuth?.buy) window.CardbitSiteAuth.buy(); else location.assign('/cardbits?cb_buy='); }, 60);
  }
  document.addEventListener('click', e => { if (e.target.closest?.('[data-cbuw-held]')) { e.preventDefault(); e.stopPropagation(); openHeld(); } }, true);
  // Sell Back and finished missions change what's waiting.
  let reaskT = 0;
  const reask = () => { if (!wasLocked) return; clearTimeout(reaskT); reaskT = setTimeout(() => { asking = null; ask(); }, 1200); };
  window.addEventListener('cardbit:opening-done', reask);
  window.addEventListener('cardbit:tour-reward', reask);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reask(); });

  // ---- Hooks ----------------------------------------------------------------------------------------
  // cardbit-site-auth.js calls this when a payment is credited. true = this window replaces "Cardbits Added".
  function takeOver() {
    if (!wasLocked) return false;
    held = null; paintChip();
    ss.set(PENDING, '1');
    data = null;
    setTimeout(() => maybeShow(), 150);
    return true;
  }
  document.addEventListener('cardbit:topup-credited', () => { if (wasLocked) { held = null; paintChip(); ss.set(PENDING, '1'); data = null; setTimeout(() => maybeShow(), 600); } });
  window.CardbitUnlocked = { takeOver, show: maybeShow, openHeld, _preview: h => { wasLocked = true; held = h; paintChip(); } };

  // ---- New-collector tour (Trevor, Dec 23 2026) ------------------------------------------------------
  // cardbit-site-tour.js and its styles load only here, when the tour opens or its button shows:
  //   - /api/missions?first=1 says so for an account that opened its free pack and never paid ("open" once, then "resume"
  //     for "Continue Tour", or "earn" for "Earn 500 Cardbits" once it was skipped);
  //   - /?tour=1 opens it for any account that has the tour;
  //   - a staff device with the /new-buyer-offers tour preview (cookie cb_offer=tour, or its one-hour offers) sees it as a new collector would.
  const tourPreview = () => /(?:^|;\s*)cb_offer=(?:tour|(?:first)?hour\.\d+)(?:;|$)/.test(document.cookie);
  // It never covers a pack opening or its results (the Top Up button is there): it opens on the page they go to next.
  const quietPage = () => !/^\/(demo|sign-in|checkout|cardbits|new-buyer-offers|staff)(\/|$)/.test(location.pathname) && !document.documentElement.classList.contains('cb-chat-open') && !busyPage();
  let tourLoading = null, tourWait = 0, tourLink = false;
  function loadTour(then) {
    if (window.CardbitTour) return then();
    tourLoading = tourLoading || new Promise((ok, no) => {
      const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = '/site/css/cardbit-site-tour.css?v=' + TOUR_V;
      const s = document.createElement('script'); s.src = '/site/js/cardbit-site-tour.js?v=' + TOUR_V;
      let left = 2; const one = () => { if (!--left) ok(); };
      c.onload = one; s.onload = one; c.onerror = s.onerror = no;
      document.head.append(c, s);
    });
    tourLoading.then(() => window.CardbitTour && then(), () => { tourLoading = null; });
  }
  function tourSoon(mode, wait) {
    if (tourLink && mode !== 'open') return; // opened from its link: the saved place doesn't turn it into a button
    clearTimeout(tourWait);
    let tries = 0;
    const go = () => {
      if (window.CardbitTour?.busy()) return;
      if (!quietPage()) { if (++tries < 400) tourWait = setTimeout(go, 1500); return; }
      loadTour(() => window.CardbitTour[mode === 'open' ? 'open' : 'pill']({ preview: tourPreview(), earn: mode === 'earn', bits: tourBits }));
    };
    tourWait = setTimeout(go, wait ?? (mode === 'open' ? 1200 : 400));
  }
  // The store changes pages without loading them again, and the first answer came before the free pack was opened. So ask once
  // more when somebody who never paid leaves an opening.
  let wasOpening = onOpening();
  // A demo started from the tour (sessionStorage cbt-back): its Back to Tour bar stands there for the whole demo. Leaving the demo
  // any other way opens the tour at the same step, except on the way to a pack or a top-up, which keeps "Continue Tour".
  const FROM_TOUR = 'cbt-back', onDemo = () => /^\/demo\//.test(location.pathname);
  function demoTour() {
    if (!ss.get(FROM_TOUR)) return false;
    if (onDemo()) { loadTour(() => { if (ss.get(FROM_TOUR) && onDemo()) window.CardbitTour.bar({ preview: tourPreview() }); }); return true; }
    ss.set(FROM_TOUR, ''); window.CardbitTour?.unbar();
    const buying = /^\/(packs|open|cardbits|checkout)(\/|$)/.test(location.pathname);
    tourLink = !buying; tourSoon(buying ? 'resume' : 'open', 250);
    return true;
  }
  // The free pack's results start it with their own button (cardbit-site-decode.js freeResults, Dec 24 2026), so it isn't only met after
  // leaving them. It still never opens by itself there, and leaving without a tap opens it on the next page as before.
  const tourOffer = {
    async offer() {
      if (tourPreview()) {
        if (ss.get('cbt-preview') === 'end') return null;
        const r = await fetch('/api/tour?preview=1', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).catch(() => null);
        return r && r.ok ? { mode: 'open', bits: Number((await r.json()).rewardBits) || 0 } : null;
      }
      const v = await ask();
      return v && v.tour ? { mode: v.tour, bits: tourBits } : null;
    },
    open() { clearTimeout(tourWait); loadTour(() => window.CardbitTour.open({ preview: tourPreview() })); },
  };
  window.CardbitUnlocked.tour = tourOffer;
  function moved() { if (demoTour()) return; const left = wasOpening && !onOpening(); wasOpening = onOpening(); if (left && tourOn && wasLocked) setTimeout(ask, 300); }
  for (const m of ['pushState', 'replaceState']) { const was = history[m]; history[m] = function () { const v = was.apply(this, arguments); try { moved(); } catch (e) { /* never break a page change */ } return v; }; }
  window.addEventListener('popstate', moved);
  function bootTour() {
    if (location.pathname === '/new-buyer-offers') ss.set('cbt-preview', '');
    if (!signedIn()) return;
    if (demoTour()) return;
    if (new URLSearchParams(location.search).get('tour') === '1') { tourLink = true; ss.set('cbt-preview', ''); return tourSoon('open'); }
    if (!tourPreview()) return;
    const at = ss.get('cbt-preview');
    if (at !== 'end') tourSoon(at === 'skip' ? 'earn' : at ? 'resume' : 'open');
  }

  function boot() {
    bootTour();
    if (!signedIn() || (ss.get(DONE) && !ss.get(PENDING))) return;
    maybeShow();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
