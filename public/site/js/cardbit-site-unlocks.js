/*
 * Cardbit standalone site: reward unlock toasts (Trevor, Dec 4 2026: "notification animations at the end of a pack rip
 * or whenever a mission, badge, pokedex mission, or something along those lines is completed").
 *
 * - After a real pack rip (not a Demo Opening), a Daily Spin, a mission claim, or on page load (at most once a minute),
 *   the script asks GET /api/missions?unlocks=1 what is ready, and compares it with what this browser showed last.
 * - New things become animated toasts, one at a time: Level Up (with what the level unlocks), Mission Complete /
 *   Achievement Unlocked / Daily or Weekly Mission Complete (badge art + Claim button), and New Pokédex Entry.
 * - The first check on a browser is a silent baseline so a returning collector isn't flooded.
 * - A toast never names a card before its pack is opened: checks wait while cards are still hidden (see ripping, unopened).
 * - Nothing here awards anything: Claim uses the normal POST /api/missions claim, which pays once on the server.
 * - Reduced motion: no rays, bursts or count-ups; toasts still appear. Hovering or focusing a toast pauses its timer.
 * Styles: public/site/css/cardbit-site-unlocks.css (prefix cbu-). Loaded with the app nav on every site page.
 */
(function () {
  'use strict';
  if (window.CardbitUnlocks) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
  const ss = { get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  const SHOW_MS = 8000, PAGE_GAP_MS = 60 * 1000, SIGNED_OUT_MS = 5 * 60 * 1000;
  const KIND = {
    mission: { kicker: 'Mission Complete', tone: 'cobalt' },
    achievement: { kicker: 'Achievement Unlocked', tone: 'gold' },
    daily: { kicker: 'Daily Mission Complete', tone: 'cyan' },
    weekly: { kicker: 'Weekly Mission Complete', tone: 'cyan' },
    level: { kicker: 'Level Rewards Claimed', tone: 'cobalt' },
  };

  // ---- Checking ----------------------------------------------------------------------------------
  let checking = null, again = false, waiting = 0;
  // First visit (Dec 24 2026, first-visit.ts): the free pack's opening, its results and the tour are left clear. New things are only looked for once
  // both are closed, so nothing is marked as shown before it can be seen.
  const holding = () => ripping() || (document.documentElement.dataset.fv === '1' && !!document.querySelector('.cbd-first, dialog.cbt[open]'));
  // No spoilers (Dec 24 2026: a New Pokédex Entry toast named the pull as its pack was starting to open). A pull is saved when the
  // pack is bought, so a check that lands between the buy and the reveal already knows the card. Two guards:
  // 1. ripping(): this page still has cards to show. A buy on its way, an opening before its results, a back-to-back run with
  //    packs to go (its first results are up while the rest are already saved), a Free Pack window or a Daily Spin.
  //    The Mythic alert and the big pulls in chat wait for it too.
  const HIDDEN_CARDS = '.cb-gbx, .cbd-more, [data-theater]:empty, [data-rip]:empty, .cbm-wait[role="status"], dialog.cbws[open], .is-spinning';
  const OPENING_PAGE = /^\/(openings\/[^/]+\/reveal|rip\/)/;
  function ripping() {
    if (window.CardbitRevealRewards?.buying?.() || document.querySelector(HIDDEN_CARDS)) return true;
    if (document.querySelector('.cbd') && !document.querySelector('.cbd-summary.on')) return true;
    return OPENING_PAGE.test(location.pathname) && !!document.querySelector('.cb-loading');
  }
  // 2. unopened(): the server lists the packs bought in the last 15 minutes. One this browser hasn't shown yet (open in another
  //    tab or on another device, refreshed, or left halfway) holds the check until its results show or the 15 minutes are up.
  //    cardbit-site-store.js keeps the list of shown packs. Returns how long to wait, 0 for not at all.
  function unopened(v) {
    const shown = new Set(ls.get('cbu-shown') || []);
    return Math.max(0, ...(v && v.opened || []).filter(o => !shown.has(o.id)).map(o => Number(o.holdMs) || 0));
  }
  // Nothing is marked as seen while a check waits, so everything it would have shown still comes later.
  function later(reason, ms) { clearTimeout(waiting); waiting = setTimeout(() => check(reason), ms); }
  function signedOut() {
    if (window.CardbitSiteSession && window.CardbitSiteSession.signedIn === false) return true;
    return Date.now() - Number(ss.get('cbu-out') || 0) < SIGNED_OUT_MS;
  }
  async function check(reason) {
    if (signedOut()) return;
    if (holding()) { later(reason, 2000); return; }
    if (checking) { again = true; return checking; }
    checking = (async () => {
      let v;
      try {
        const r = await fetch('/api/missions?unlocks=1', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
        if (r.status === 401) { ss.set('cbu-out', String(Date.now())); return; }
        if (!r.ok) return;
        v = await r.json();
        if (v && v.signedIn === false) { ss.set('cbu-out', String(Date.now())); return; }
      } catch (e) { return; }
      ss.set('cbu-at', String(Date.now()));
      const wait = holding() ? 2000 : unopened(v);
      if (wait) { later(reason, wait); return; }
      clearTimeout(waiting);
      diff(v, reason);
    })();
    try { await checking; } finally { checking = null; if (again) { again = false; check(reason); } }
  }

  function diff(v, reason) {
    if (!v || !v.key) return;
    const k = 'cbu:' + v.key;
    const last = ls.get(k);
    const readyKeys = (v.ready || []).map(m => m.key);
    const newest = (v.dex && v.dex.recent || []).reduce((a, e) => Math.max(a, Date.parse(e.at) || 0), 0);
    const next = { ready: readyKeys, level: v.level || 0, dexAt: Math.max(newest, last ? last.dexAt || 0 : 0), dexCount: v.dex ? v.dex.count : 0 };
    ls.set(k, next);
    if (!last) return; // first visit on this browser: silent baseline
    if (v.level && last.level && v.level > last.level) {
      const unlocks = [];
      for (let lv = last.level + 1; lv <= v.level; lv++) for (const u of (v.levelUnlocks && v.levelUnlocks[lv]) || []) unlocks.push(u);
      push({ type: 'level', from: last.level, to: v.level, rank: v.rank, unlocks });
    }
    const fresh = (v.dex && v.dex.recent || []).filter(e => (Date.parse(e.at) || 0) > (last.dexAt || 0));
    const added = Math.max(fresh.length, (v.dex ? v.dex.count : 0) - (last.dexCount || 0));
    if (fresh.length && added > 0) push({ type: 'dex', entries: fresh, added, count: v.dex.count, size: v.dex.size });
    const seen = new Set(last.ready || []);
    const newReady = (v.ready || []).filter(m => !seen.has(m.key));
    // Several at once (a big rip can finish many): the best three get their own toast, the rest one summary.
    const order = { achievement: 0, mission: 1, weekly: 2, daily: 3 };
    newReady.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || (b.sparks - a.sparks) || (b.xp - a.xp));
    newReady.slice(0, 3).forEach(m => push({ type: 'ready', m }));
    if (newReady.length > 3) push({ type: 'more', n: newReady.length - 3, list: newReady.slice(3) });
  }

  // ---- Queue & toasts ----------------------------------------------------------------------------
  const queue = [];
  let host = null, live = null, current = null;
  function ensureHost() {
    if (host && host.isConnected) return host;
    host = document.createElement('div'); host.className = 'cbu-host'; host.setAttribute('aria-label', 'Reward Notifications');
    live = document.createElement('div'); live.className = 'cbu-sr'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
    document.body.append(host, live);
    return host;
  }
  function push(t) { queue.push(t); if (!current) next(); }
  function next() {
    current = null;
    if (!queue.length) return;
    if (holding()) { current = { type: 'wait' }; setTimeout(next, 1500); return; } // the next pack is opening: keep it clear
    const t = queue.shift();
    current = t;
    if (t.type === 'claimed') showClaimed(t.r); else show(t);
  }

  const chip = (cls, txt) => '<span class="cbu-chip ' + cls + '">' + txt + '</span>';
  function rewardChips(m) {
    return (m.xp ? chip('is-xp', '+' + fmt(m.xp) + ' XP') : '') + (m.sparks ? chip('is-sparks', '+' + fmt(m.sparks) + ' Sparks') : '') + (m.emote ? chip('is-emote', m.emote + ' Emote') : '');
  }
  function artHtml(t) {
    if (t.type === 'ready') {
      const m = t.m;
      return m.art ? '<img class="cbu-art-img" src="' + esc(m.art) + '" alt="" width="96" height="96" decoding="async">'
        : '<span class="cbu-glyph" aria-hidden="true">' + (m.kind === 'weekly' ? '7' : '✓') + '</span>';
    }
    if (t.type === 'level') return '<span class="cbu-lvl"><small>Level</small><b data-cbu-count="' + t.to + '">' + (reduced() ? t.to : t.from) + '</b></span>';
    if (t.type === 'dex') {
      const pics = t.entries.filter(e => e.image).slice(0, 3);
      return pics.length ? '<span class="cbu-fan n' + pics.length + '">' + pics.map(e => '<img src="' + esc(e.image) + '" alt="" decoding="async">').join('') + '</span>'
        : '<span class="cbu-glyph is-dex" aria-hidden="true">◉</span>';
    }
    return '<span class="cbu-glyph" aria-hidden="true">+' + t.n + '</span>';
  }
  function bodyHtml(t) {
    if (t.type === 'ready') {
      const m = t.m, k = KIND[m.kind] || KIND.mission;
      return '<p class="cbu-kicker">' + k.kicker + '</p><h3 class="cbu-title">' + esc(m.title) + '</h3>' +
        (m.badge ? '<p class="cbu-sub">Badge: ' + esc(m.badge) + '</p>' : '') + '<p class="cbu-chips">' + rewardChips(m) + '</p>' +
        (window.CardbitTopupLock?.locked() && m.kind !== 'daily' && m.kind !== 'weekly' ? '<p class="cbu-sub">Earned! Your Reward Unlocks With Your First Top-Up.</p>' : '') +
        '<div class="cbu-acts">' + (window.CardbitTopupLock?.locked() && m.kind !== 'daily' && m.kind !== 'weekly' ? '<button type="button" class="cbu-btn cbu-primary" data-cb-buy-cardbits>Buy Cardbits</button>' : '<button type="button" class="cbu-btn cbu-primary" data-cbu-claim>Claim</button>') + '<a class="cbu-btn" href="/rewards#' + (m.kind === 'achievement' ? 'achievements' : 'missions') + '">View</a></div>';
    }
    if (t.type === 'level') {
      const list = t.unlocks.slice(0, 4);
      return '<p class="cbu-kicker">Level Up</p><h3 class="cbu-title">You Reached Level ' + t.to + '</h3>' + (t.rank ? '<p class="cbu-sub">' + esc(t.rank) + ' Rank</p>' : '') +
        (list.length ? '<ul class="cbu-unlocks">' + list.map(u => '<li>' + esc(u) + '</li>').join('') + (t.unlocks.length > 4 ? '<li>+' + (t.unlocks.length - 4) + ' More</li>' : '') + '</ul>' : '') +
        (t.to > 50 ? '<div class="cbu-acts"><a class="cbu-btn cbu-primary" href="/rewards#level-rewards">Claim Level Rewards</a></div>' : '<div class="cbu-acts"><a class="cbu-btn" href="/rewards">See Rewards</a></div>');
    }
    if (t.type === 'dex') {
      const one = t.added === 1 && t.entries[0];
      const names = t.entries.slice(0, 3).map(e => esc(e.name)).join(', ') + (t.added > 3 ? ' and ' + (t.added - 3) + ' More' : '');
      return '<p class="cbu-kicker">' + (one ? 'New Pokédex Entry' : fmt(t.added) + ' New Pokédex Entries') + '</p>' +
        '<h3 class="cbu-title">' + (one ? esc(one.name) + ' <span class="cbu-num">#' + String(one.dex).padStart(3, '0') + '</span>' : names) + '</h3>' +
        '<p class="cbu-sub">' + fmt(t.count) + ' of ' + fmt(t.size) + ' Registered</p>' +
        '<div class="cbu-acts"><a class="cbu-btn" href="/pokedex">Open My Pokédex</a></div>';
    }
    return '<p class="cbu-kicker">More Rewards Ready</p><h3 class="cbu-title">' + t.n + ' More to Claim</h3><p class="cbu-sub">' + t.list.slice(0, 3).map(m => esc(m.title)).join(', ') + (t.n > 3 ? '…' : '') + '</p>' +
      '<div class="cbu-acts"><a class="cbu-btn cbu-primary" href="/rewards#missions">Claim on Rewards</a></div>';
  }
  function tone(t) {
    if (t.type === 'ready') return (KIND[t.m.kind] || KIND.mission).tone;
    return t.type === 'level' ? 'gold' : t.type === 'dex' ? 'red' : 'cobalt';
  }
  function speech(t) {
    if (t.type === 'ready') return (KIND[t.m.kind] || KIND.mission).kicker + ': ' + t.m.title + '. Ready to claim.';
    if (t.type === 'level') return 'Level up. You reached level ' + t.to + '.';
    if (t.type === 'dex') return t.added + ' new Pokédex ' + (t.added === 1 ? 'entry' : 'entries') + '.';
    return t.n + ' more rewards ready to claim.';
  }

  function show(t) {
    ensureHost();
    const el = document.createElement('section');
    el.className = 'cbu-toast is-' + t.type + ' tone-' + tone(t) + (reduced() ? ' is-still' : '');
    el.setAttribute('aria-label', speech(t));
    el.innerHTML = '<div class="cbu-art"><span class="cbu-rays" aria-hidden="true"></span><span class="cbu-ring" aria-hidden="true"></span>' + artHtml(t) + '</div>' +
      '<div class="cbu-body">' + bodyHtml(t) + '</div><button type="button" class="cbu-x" aria-label="Dismiss">×</button><span class="cbu-shine" aria-hidden="true"></span><span class="cbu-timer" aria-hidden="true"><i></i></span>';
    host.append(el);
    live.textContent = speech(t);
    let left = SHOW_MS, started = 0, timer = 0, paused = false, closed = false;
    const bar = el.querySelector('.cbu-timer i');
    const run = () => { if (closed || paused) return; started = performance.now(); bar.style.transition = 'transform ' + left + 'ms linear'; bar.style.transform = 'scaleX(0)'; timer = setTimeout(close, left); };
    const pause = () => { if (paused || closed) return; paused = true; clearTimeout(timer); left = Math.max(1200, left - (performance.now() - started)); const s = getComputedStyle(bar).transform; bar.style.transition = 'none'; bar.style.transform = s; };
    const resume = () => { if (!paused) return; paused = false; run(); };
    function close() {
      if (closed) return; closed = true; clearTimeout(timer);
      el.classList.add('is-out');
      setTimeout(() => { el.remove(); next(); }, reduced() ? 0 : 320);
    }
    el.addEventListener('mouseenter', pause); el.addEventListener('mouseleave', resume);
    el.addEventListener('focusin', pause); el.addEventListener('focusout', e => { if (!el.contains(e.relatedTarget)) resume(); });
    el.querySelector('.cbu-x').addEventListener('click', close);
    el.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    const claimBtn = el.querySelector('[data-cbu-claim]');
    if (claimBtn) claimBtn.addEventListener('click', () => claimFrom(t.m, el, claimBtn, { pause, resume, close }));
    requestAnimationFrame(() => {
      el.classList.add('is-in');
      if (!reduced()) {
        setTimeout(() => burst(el.querySelector('.cbu-art'), tone(t)), 260);
        const n = el.querySelector('[data-cbu-count]');
        if (n) countUp(n, t.from, t.to);
      }
      bar.style.transform = 'scaleX(1)';
      setTimeout(run, 30);
    });
  }

  async function claimFrom(m, el, btn, ctl) {
    ctl.pause();
    btn.disabled = true; btn.textContent = 'Claiming…';
    let j = null, ok = false;
    try {
      const r = await fetch('/api/missions', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'claim', id: m.id }) });
      j = await r.json().catch(() => ({})); ok = r.ok;
    } catch (e) { ok = false; }
    if (ok) window.CardbitSparks?.sync();
    if (!el.isConnected) return;
    if (!ok) { btn.disabled = false; btn.textContent = 'Try Again'; const s = el.querySelector('.cbu-sub') || el.querySelector('.cbu-title'); s.insertAdjacentHTML('afterend', '<p class="cbu-err">' + esc((j && j.error) || 'Something Went Wrong.') + '</p>'); ctl.resume(); return; }
    const res = (j && j.result) || {};
    // Keep the seen list in step so this claim isn't toasted again.
    window.dispatchEvent(new CustomEvent('cardbit:missions-changed', { detail: { id: m.id, source: 'toast' } }));
    window.CardbitBell?.refresh?.();
    celebrateIn(el, { title: res.badge ? 'Badge Earned!' : 'Claimed!', badge: res.badge || null, xp: res.xp, sparks: res.sparks, emote: m.emote });
    ctl.resume();
  }

  // Turns a toast (or a fresh one) into the "earned" state: big pop, rewards counting up, burst.
  function celebrateIn(el, r) {
    el.classList.add('is-claimed');
    const body = el.querySelector('.cbu-body');
    body.innerHTML = '<p class="cbu-kicker">' + esc(r.kicker || 'Reward Claimed') + '</p><h3 class="cbu-title">' + esc(r.title) + '</h3>' + (r.badge ? '<p class="cbu-sub">' + esc(r.badge) + ' is in your Badge Case</p>' : '') +
      '<p class="cbu-chips">' + rewardChips(r) + '</p>' + (r.badge ? '<div class="cbu-acts"><a class="cbu-btn" href="/rewards#badges">Badge Case</a></div>' : '');
    if (live) live.textContent = r.title + (r.xp ? ', plus ' + r.xp + ' XP' : '') + (r.sparks ? ', plus ' + r.sparks + ' Sparks' : '');
    if (!reduced()) { const a = el.querySelector('.cbu-art'); a.classList.remove('pop'); void a.offsetWidth; a.classList.add('pop'); burst(a, 'gold', 30); chime(); }
  }

  /** Mission page claims call this so the same celebration plays there. */
  function celebrate(r) {
    if (!r) return;
    push({ type: 'claimed', r });
  }
  // A "claimed" item uses the ready layout, then switches straight to the earned state.
  function showClaimed(r) {
    show({ type: 'ready', m: { kind: r.kind || 'mission', title: r.title, badge: r.badge, art: r.art, xp: r.xp, sparks: r.sparks, emote: r.emote } });
    celebrateIn(host.lastElementChild, { kicker: (KIND[r.kind] || KIND.mission).kicker, title: r.badge ? 'Badge Earned!' : r.kind === 'level' ? r.title : 'Claimed!', badge: r.badge, xp: r.xp, sparks: r.sparks, emote: r.emote });
  }

  // ---- Effects -----------------------------------------------------------------------------------
  const TONES = { cobalt: ['#4057F5', '#9fb0ff', '#ffffff'], gold: ['#FFB65C', '#ffe2a8', '#ffffff'], cyan: ['#45e3ec', '#b6f7fb', '#ffffff'], red: ['#ff6b6b', '#ffd0d0', '#ffffff'] };
  function burst(anchor, t, n) {
    if (!anchor || reduced()) return;
    const cols = TONES[t] || TONES.cobalt;
    const wrap = document.createElement('span'); wrap.className = 'cbu-burst'; wrap.setAttribute('aria-hidden', 'true');
    const count = n || 22;
    for (let i = 0; i < count; i++) {
      const p = document.createElement('i');
      const a = (i / count) * Math.PI * 2 + Math.random() * .4, d = 34 + Math.random() * 46;
      p.style.setProperty('--x', (Math.cos(a) * d).toFixed(1) + 'px'); p.style.setProperty('--y', (Math.sin(a) * d).toFixed(1) + 'px');
      p.style.setProperty('--c', cols[i % cols.length]); p.style.setProperty('--s', (3 + Math.random() * 4).toFixed(1) + 'px');
      p.style.animationDelay = (Math.random() * 80).toFixed(0) + 'ms';
      if (i % 4 === 0) p.className = 'is-star';
      wrap.append(p);
    }
    anchor.append(wrap);
    setTimeout(() => wrap.remove(), 1100);
  }
  function countUp(n, from, to) {
    const t0 = performance.now(), dur = 900;
    const step = now => { const k = Math.min(1, (now - t0) / dur); n.textContent = String(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)))); if (k < 1 && n.isConnected) requestAnimationFrame(step); else n.classList.add('pop'); };
    setTimeout(() => requestAnimationFrame(step), 350);
  }
  // A soft two-note chime, only when the collector has site sound on.
  let ac = null;
  function chime() {
    try {
      if ((window.CardbitMedia?.soundChoice?.() || localStorage.getItem('cardbit.sound.v1')) !== 'on') return;
      if (ac && ac.state === 'closed') ac = null;
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state !== 'running') ac.resume().catch(() => {}); // iPhone "interrupted" after a lock or app switch (Dec 6 2026)
      [659.25, 987.77].forEach((f, i) => {
        const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .09;
        o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.06, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .5);
        o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .55);
      });
    } catch (e) { /* no audio */ }
  }

  // ---- Triggers ----------------------------------------------------------------------------------
  // End of a real pack rip (decode results, or the multi-pack summary): wait for the results to land first.
  let ripTimer = 0;
  window.addEventListener('cardbit:opening-done', () => { clearTimeout(ripTimer); ripTimer = setTimeout(() => check('rip'), 1800); });
  window.addEventListener('cardbit:spin-done', () => setTimeout(() => check('spin'), 1500));
  // A claim elsewhere (the Rewards page, another toast): refresh the seen list without toasting what's left.
  window.addEventListener('cardbit:missions-changed', () => setTimeout(() => check('claim'), 400));
  function onLoad() {
    const at = Number(ss.get('cbu-at') || 0);
    if (Date.now() - at > PAGE_GAP_MS) setTimeout(() => check('page'), 2500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onLoad, { once: true }); else onLoad();

  window.CardbitUnlocks = Object.freeze({ check, celebrate, ripping, _demo: t => push(t) });
})();
