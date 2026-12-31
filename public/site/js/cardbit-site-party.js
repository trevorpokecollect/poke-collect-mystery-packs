/* New Year's Eve Party Poppers (Trevor, Dec 29 2026: "Full New Year's Eve party"). Loaded only around the event
   (shell.server.ts partyTag, SITE_NYE). The server decides everything (app/site/promos/party-poppers.server.ts); this shows it:
   - the popper after a paid pack's cards (drops in, shakes, bursts; gold and bigger for a big prize), its results tile
     and the back-to-back summary;
   - "X found the 8 PM big prize!" on every open page;
   - the 10-second countdown, fireworks and the midnight Free Pack.
   Art made in ChatGPT (public/site/img/events, img/new-year). Reduced motion: no falling, shaking, confetti or fireworks. */
(() => {
  'use strict';
  const cfg = window.cardbitParty;
  if (!cfg || window.CardbitParty) return;
  const START = Date.parse(cfg.startsAt), END = Date.parse(cfg.endsAt), IMG = '/site/img/events/';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const img = (cls, src, alt) => { const n = el('img', cls); n.alt = alt || ''; n.decoding = 'async'; n.src = src; return n; };
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const ctx = () => window.CardbitStoreContext || null;
  // An opening on screen: nothing may cover it. A window that is open (checkout above all) is never covered either.
  const opening = () => !!document.querySelector('section.cbd, [data-cb-opening], .cb-opening, .cbd-stage, .cbd-root') || !!ctx()?.busy?.();
  const covered = () => opening() || !!document.querySelector('dialog[open], .cbny, .cbsg, .cbsk, .cbxm, [role="dialog"][aria-modal="true"]') || /^\/(checkout|sign-in|welcome)(\/|$)/.test(location.pathname);

  /* ---------- the clock: the server's, not the device's ---------- */
  let skew = cfg.now ? Date.parse(cfg.now) - Date.now() : 0, bestTrip = Infinity;
  const now = () => Date.now() + skew;

  /* ---------- confetti and fireworks ---------- */
  const COLORS = ['#ffd36b', '#00e5e0', '#a06bff', '#ffffff', '#ffb14a'];
  let sheets = null;
  function effects(host, kind, big) {
    if (calm()) return () => {};
    const c = el('canvas', 'cbny-fx'); c.setAttribute('aria-hidden', 'true'); host.append(c);
    const g = c.getContext('2d'); if (!g) return () => {};
    const W = host.clientWidth || innerWidth, H = host.clientHeight || innerHeight, r = Math.min(2, devicePixelRatio || 1);
    c.width = W * r; c.height = H * r; g.scale(r, r);
    const R = Math.random, bits = []; let bursts = [], last = performance.now(), next = 0, age = 0, raf = 0;
    const piece = (x, y, vx, vy) => bits.push({ x, y, vx, vy, w: 5 + R() * 7, h: 8 + R() * 10, r: R() * 6, s: (R() - .5) * 14, c: COLORS[bits.length % 5], f: R() * 6 });
    if (kind === 'confetti') for (let i = 0; i < (big ? 230 : 120); i++) {
      const a = -Math.PI / 4 + (R() - .5) * (big ? 2.4 : 1.7), v = (big ? 900 : 700) * (.35 + R() * .8);
      piece(W * .5, H * .55, Math.cos(a) * v, Math.sin(a) * v - 120);
    } else {
      for (let i = 0; i < 150; i++) piece(R() * W, -R() * H, 0, 60 + R() * 60);
      sheets = sheets || ['gold', 'cyan', 'violet'].map(n => { const m = new Image(); m.src = IMG + 'firework-' + n + '-m.webp'; return m; });
    }
    const loop = t => {
      if (!c.isConnected) return;
      const d = Math.min(.05, (t - last) / 1000); last = t; age += d;
      g.clearRect(0, 0, W, H);
      if (kind === 'fireworks') {
        next -= d;
        if (next <= 0 && bursts.length < 7) { bursts.push({ x: W * (.08 + R() * .84), y: H * (.1 + R() * .4), s: Math.min(W, H) * (.6 + R() * .6), t: 0, k: Math.floor(R() * 3) }); next = .22 + R() * .25; }
        g.globalCompositeOperation = 'lighter';
        for (const b of bursts) {
          b.t += d; const m = sheets[b.k]; if (!m.naturalWidth) continue;
          const fw = m.naturalWidth / 6, fh = m.naturalHeight / 5, f = Math.min(29, Math.floor(Math.pow(Math.min(1, b.t / 2.6), .625) * 29));
          g.drawImage(m, f % 6 * fw, Math.floor(f / 6) * fh, fw, fh, b.x - b.s / 2, b.y - b.s / 2, b.s, b.s);
        }
        bursts = bursts.filter(b => b.t < 2.6); g.globalCompositeOperation = 'source-over';
      }
      for (const b of bits) {
        if (kind === 'confetti') { b.vx *= 1 - 1.6 * d; b.vy = Math.min(170, b.vy * (1 - 1.1 * d) + 620 * d); } else if (b.y > H + 20) b.y = -20;
        b.x += b.vx * d + Math.sin(age * 2 + b.f) * 22 * d; b.y += b.vy * d; b.r += b.s * d;
        g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.scale(1, Math.abs(Math.cos(age * 5 + b.f)) * .8 + .2); g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); g.restore();
      }
      if (kind === 'confetti' && age > 7) { c.remove(); return; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); c.remove(); };
  }

  /* ---------- what one popper held ---------- */
  const line = p => p.kind === 'sparks' ? '+' + fmt(p.amount) + ' Bonus Sparks' : p.kind === 'free_pack' ? 'A Free Pack!'
    : p.kind === 'big' || p.kind === 'sealed' ? p.title || 'Sealed Booster Pack' : '+' + fmt(p.amount) + ' Bonus Cardbits';
  const where = p => p.preview ? 'Staff Preview. Nothing Was Given.' : p.kind === 'sparks' ? 'Added to Your Sparks' : p.kind === 'free_pack' ? 'You Have 7 Days to Open It'
    : p.kind === 'big' || p.kind === 'sealed' ? 'It’s in Your Vault' : 'Added to Your Balance';
  const plate = p => IMG + (p.kind === 'sparks' ? 'reward-sparks' : p.kind === 'free_pack' ? 'reward-free-pack' : p.kind === 'bits_big' ? 'reward-cardbits-big' : 'reward-cardbits') + '.webp';
  const pic = p => p.image || IMG + 'sealed-pack.webp';
  // Loaded while the popper still shakes, so the prize is there when it bursts (Dec 31 2026).
  const warm = src => { const m = new Image(); m.src = src; return m; };
  const reward = src => { const m = img('', src); m.width = 600; m.height = 800; return m; }; // the size keeps its place while it loads
  const RANK = ['sparks', 'bits', 'bits_big', 'free_pack', 'sealed', 'big'];

  /* ---------- the popper after the reveal ---------- */
  const queue = []; let playing = false;
  function play(p) { queue.push(p); if (!playing) { playing = true; setTimeout(nextPopper, 700); } }
  function nextPopper() {
    if (!queue.length) { playing = false; flushNews(); return; }
    // More than three waiting (a big multi-buy): the big prizes play on their own, everything else as one popper.
    let batch;
    if (queue.length > 3) { const rest = queue.splice(0), bigs = rest.filter(p => p.kind === 'big'); batch = rest.filter(p => p.kind !== 'big'); queue.push(...bigs); if (!batch.length) batch = [queue.shift()]; }
    else batch = [queue.shift()];
    const best = batch.reduce((a, b) => RANK.indexOf(b.kind) > RANK.indexOf(a.kind) ? b : a), big = best.kind === 'big', many = batch.length > 1, still = calm();
    const ov = el('div', 'cbny' + (big ? ' is-big' : '') + (still ? ' is-still' : ''));
    for (const p of batch) warm(p.kind === 'big' || p.kind === 'sealed' ? pic(p) : plate(p));
    const win = el('div', 'cbny-win'); win.setAttribute('role', 'status'); win.setAttribute('aria-live', 'polite');
    const pop = el('div', 'cbny-pop'); pop.setAttribute('aria-hidden', 'true'); pop.append(img('is-a', IMG + 'popper.webp'), img('is-b', IMG + 'popped.webp'));
    ov.append(pop, el('div', 'cbny-flash'), win); document.body.append(ov);
    const say = () => {
      win.append(el('p', 'cbny-k', big ? 'Big Prize Found' : many ? batch.length + ' Party Poppers' : 'Party Popper'));
      if (big) win.append(el('b', 'cbny-t', 'You Found It!'));
      if (many) {
        const list = el('ul', 'cbny-list');
        for (const t of totals(batch)) { const li = el('li'); li.append(img('', t.src), el('b', '', t.text)); list.append(li); }
        win.append(list);
      } else if (big || best.kind === 'sealed') win.append(img('cbny-prize', pic(best)), el('b', 'cbny-name', line(best)));
      else { const card = el('div', 'cbny-card'), q = el('div', 'cbny-plq'); q.append(el('b', '', best.kind === 'free_pack' ? 'Free Pack' : '+' + fmt(best.amount)), el('small', '', best.kind === 'free_pack' ? 'Random Pack' : best.kind === 'sparks' ? 'Bonus Sparks' : 'Bonus Cardbits')); card.append(reward(plate(best)), q); win.append(card); }
      win.append(el('p', 'cbny-s', many ? 'All of It Is Yours Already' : where(best)));
      ov.classList.add('is-hit');
    };
    const timers = []; let done = false;
    const onKey = e => { if (e.key === 'Escape' || e.key === 'Enter') close(); };
    const close = () => {
      if (done) return; done = true;
      timers.forEach(clearTimeout); document.removeEventListener('keydown', onKey);
      ov.classList.add('is-out'); setTimeout(() => { ov.remove(); nextPopper(); }, 280);
    };
    ov.addEventListener('click', close); document.addEventListener('keydown', onKey);
    const hold = big ? 9000 : many ? 5200 : best.kind === 'sealed' || best.kind === 'free_pack' ? 4200 : 2600;
    if (still) { say(); timers.push(setTimeout(close, hold + 600)); return; }
    timers.push(setTimeout(() => { effects(ov, 'confetti', big); say(); }, 1250), setTimeout(close, 1250 + hold));
  }
  // Several poppers as short lines: one total for Cardbits and Sparks, one line per prize.
  function totals(list) {
    const sum = f => list.filter(f).reduce((n, p) => n + (Number(p.amount) || 0), 0), out = [];
    for (const p of list) if (p.kind === 'big' || p.kind === 'sealed') out.push({ src: pic(p), text: line(p) });
    const free = list.filter(p => p.kind === 'free_pack').length, bits = sum(p => p.kind === 'bits' || p.kind === 'bits_big'), sparks = sum(p => p.kind === 'sparks');
    if (free) out.push({ src: IMG + 'reward-free-pack.webp', text: free > 1 ? free + ' Free Packs' : 'A Free Pack!' });
    if (bits) out.push({ src: IMG + 'reward-cardbits.webp', text: '+' + fmt(bits) + ' Bonus Cardbits' });
    if (sparks) out.push({ src: IMG + 'reward-sparks.webp', text: '+' + fmt(sparks) + ' Bonus Sparks' });
    return out;
  }

  /* ---------- results tile and the back-to-back summary ---------- */
  function node(p) {
    const free = p.kind === 'free_pack' && !p.preview, n = el(free ? 'button' : 'div', 'cbpr-stocking cbpr-popper is-' + p.kind);
    if (free) { n.type = 'button'; n.setAttribute('data-cbw-open', 'topup'); }
    const text = el('div'), small = p.kind === 'big' || p.kind === 'sealed' ? pic(p) : IMG + 'popped.webp';
    text.append(el('small', 'cbpr-stocking-kicker', p.kind === 'big' ? 'Big Prize Found' : 'Party Popper'), el('b', '', line(p)), el('small', '', free ? 'Tap to Open It. It Waits for 7 Days.' : where(p) + '.'));
    n.append(img('', small), text);
    return n;
  }
  // Poppers not shown yet, kept in this browser: a refresh in the middle, or Skip All, still shows each one once.
  const KEY = 'cbPopperNew';
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return mem; } };
  let mem = [];
  const save = ids => { mem = ids.slice(-200); try { if (mem.length) localStorage.setItem(KEY, JSON.stringify(mem)); else localStorage.removeItem(KEY); } catch { /* private mode: this page only */ } };
  const mine = new Set(); // titles this browser won: no "someone found it" for them
  const add = (id, p) => { if (!p) return; if (p.kind === 'big') mine.add(p.title); const ids = read(); if (!ids.includes(String(id))) save([...ids, String(id)]); };
  const take = id => { const ids = read(), had = ids.includes(String(id)); if (had) save(ids.filter(x => x !== String(id))); return had; };
  function summary(slot, openingIds) {
    const want = new Set(openingIds.map(String)); let won = [];
    try { won = (ctx()?.state?.()?.openings || []).filter(o => o && want.has(String(o.id)) && !o.sealed && !o.reversed && o.rewards?.popper); } catch { /* */ }
    if (!slot || !won.length) return;
    const box = el('div', 'cbny-sum'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Party Poppers');
    box.append(el('p', 'cbny-k', won.length > 1 ? won.length + ' Party Poppers' : 'Party Popper'));
    const list = el('ul', 'cbny-list');
    for (const t of totals(won.map(o => o.rewards.popper))) { const li = el('li'); li.append(img('', t.src), el('b', '', t.text)); list.append(li); }
    box.append(list); slot.replaceWith(box);
    for (const o of won) if (take(o.id)) play(o.rewards.popper);
  }

  /* ---------- "found it" news on every page ---------- */
  const seenKey = 'cbPartyFound';
  let known = null; const news = [];
  const hour = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', timeZone: 'America/Chicago' });
  function learn(party) {
    const found = party.prizes.filter(p => p.state === 'found');
    if (known === null) { // a page opened just now: only what was found in the last two minutes, once per browser tab
      let old = []; try { old = JSON.parse(sessionStorage.getItem(seenKey) || '[]'); } catch { /* */ }
      known = new Set(found.filter(p => old.includes(p.at) || now() - Date.parse(p.foundAt) > 120000).map(p => p.at));
    }
    for (const p of found) if (!known.has(p.at)) { known.add(p.at); if (!mine.has(p.title)) news.push({ p, more: after(party) }); }
    try { sessionStorage.setItem(seenKey, JSON.stringify([...known])); } catch { /* */ }
    flushNews();
  }
  const after = party => party.prizes.some(p => p.state === 'in') ? 'The next one is in now.' : (n => n ? 'The next one goes in at ' + hour(n.at) + ' CT.' : 'That was the last one.')(party.prizes.find(p => p.state === 'next'));
  let toast = null;
  function flushNews() {
    if (toast || !news.length || playing || covered()) return;
    const { p, more } = news.shift();
    toast = el('div', 'cbny-toast'); toast.setAttribute('role', 'status');
    const text = el('span'); text.append(el('b', '', p.by || 'A Collector'), ' found the ' + hour(p.at) + ' big prize! ' + more);
    const x = el('button', '', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close');
    if (p.image) toast.append(img('', p.image));
    toast.append(text, x); document.body.append(toast);
    const off = () => { if (!toast) return; toast.remove(); toast = null; setTimeout(flushNews, 600); };
    x.addEventListener('click', off); setTimeout(off, 9000);
  }
  async function poll() {
    const t0 = Date.now();
    try {
      const r = await fetch('/api/party', { headers: { Accept: 'application/json' } }); if (!r.ok) return;
      const b = await r.json(), trip = Date.now() - t0;
      if (b.now && trip <= bestTrip + 50) { bestTrip = Math.min(bestTrip, trip); skew = Date.parse(b.now) + trip / 2 - Date.now(); }
      if (b.party) learn(b.party);
    } catch { /* the next one */ }
  }

  /* ---------- midnight ---------- */
  const doneKey = 'cbMidnight:' + cfg.endsAt;
  const shownMidnight = () => { try { return !!localStorage.getItem(doneKey); } catch { return false; } };
  let count = null, partyOn = false;
  function countdown(left, pill) {
    if (!count) {
      warm(IMG + 'reward-free-pack.webp');
      count = el('div', 'cbny-count' + (pill ? ' is-pill' : '')); count.setAttribute('role', 'timer');
      count.append(el('p', 'cbny-k', 'Counting Down to 2027'), el('b', 'cbny-num', ''));
      count.addEventListener('click', () => count?.classList.add('is-pill'));
      document.body.append(count);
    }
    if (pill) count.classList.add('is-pill');
    const n = count.querySelector('.cbny-num'); if (n.textContent === String(left)) return;
    const k = n.cloneNode(); k.textContent = left; n.replaceWith(k);
  }
  async function claim() {
    // Spread over 2.5 seconds, so every open page doesn't ask in the same instant.
    await new Promise(r => setTimeout(r, 300 + Math.random() * 2500));
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch('/api/party', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        if (r.ok) { const { result } = await r.json(); if (result !== 'closed') return result; }
      } catch { /* again */ }
      await new Promise(r => setTimeout(r, 1500));
    }
    return null; // the server's own clock still gives it within a minute or two
  }
  async function openFree(btn) {
    btn.disabled = true; btn.textContent = 'Opening…';
    const c = ctx();
    if (!c || !window.CardbitMultiPack?.openFree) { location.href = '/packs?free-pack=1'; return true; }
    try { sessionStorage.removeItem('cbStoreSnap'); const s = await window.CardbitStore.state(); if (!s?.account?.topupSpin?.ready) throw 0; c.setState(s); }
    catch { location.href = '/packs?free-pack=1'; return true; }
    window.CardbitMultiPack.laterFree?.(); // it opens from this button, not a second time by itself
    return false;
  }
  function midnight(answer) {
    if (partyOn) return; partyOn = true;
    try { localStorage.setItem(doneKey, '1'); } catch { /* */ }
    const back = document.activeElement, ov = el('div', 'cbny cbny-mid' + (calm() ? ' is-still' : ''));
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Happy New Year');
    const sky = document.createElement('picture'), wide = document.createElement('source');
    wide.media = '(min-width:761px)'; wide.srcset = '/site/img/new-year/skyline-wide.webp'; sky.append(wide, img('cbny-sky', '/site/img/new-year/skyline-tall.webp'));
    const win = el('div', 'cbny-win'), gift = el('div', 'cbny-gift'), row = el('div', 'cbny-row'), x = el('button', 'cbny-x', '×');
    x.type = 'button'; x.setAttribute('aria-label', 'Close'); gift.setAttribute('aria-live', 'polite');
    const shop = el('a', 'cb-primary', 'Shop Packs'); shop.href = '/packs';
    win.append(el('b', 'cbny-t', 'Happy New Year!'), gift, row); row.append(shop); ov.append(sky, win, x); document.body.append(ov);
    const stop = effects(ov, 'fireworks');
    // A page opened just after midnight can show the site's own free pack window too: one offer is enough.
    const twice = setInterval(() => { if (document.querySelector('dialog.cbws[open]')) close(); }, 300);
    const close = () => { clearInterval(twice); if (!ov.isConnected) return; stop(); ov.remove(); document.removeEventListener('keydown', onKey); back?.focus?.(); flushNews(); };
    const onKey = e => {
      if (e.key === 'Escape') close();
      if (e.key !== 'Tab') return;
      const f = [...ov.querySelectorAll('a,button')], i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
    };
    document.addEventListener('keydown', onKey); x.addEventListener('click', close); shop.addEventListener('click', e => { if (location.pathname.replace(/\/$/, '') === '/packs') { e.preventDefault(); close(); } });
    x.focus({ preventScroll: true });
    answer.then(r => {
      if (r !== 'given' || !ov.isConnected) return;
      const card = el('div', 'cbny-card'), q = el('div', 'cbny-plq'); q.append(el('b', '', 'Free Pack'), el('small', '', 'From Cardbit')); card.append(reward(IMG + 'reward-free-pack.webp'), q);
      gift.append(card, el('p', 'cbny-s', 'Thanks for Partying With Us. This One Is On Us.'));
      const go = el('button', 'cb-primary', 'Open My Free Pack'), later = el('button', 'cb-secondary', 'Later'); go.type = later.type = 'button';
      go.addEventListener('click', async () => { if (await openFree(go)) return; close(); window.CardbitMultiPack.openFree(); });
      later.addEventListener('click', close); row.replaceChildren(go, later); go.focus({ preventScroll: true });
    });
  }
  function tick() {
    const left = END - now();
    if (left > 0 && left <= 10000) countdown(Math.ceil(left / 1000), covered());
    if (left > 0) return left <= 11000 ? 100 : 1000;
    count?.remove(); count = null;
    if (left < -300000 || shownMidnight() || partyOn) return 0;
    if (!tick.answer) tick.answer = claim();
    if (!covered()) { midnight(tick.answer); return 0; }
    return 500; // an opening or a checkout is on screen: the party waits for it, up to 5 minutes
  }
  const clock = () => { const wait = tick(); if (wait) setTimeout(clock, wait); };

  window.CardbitParty = Object.freeze({ add, take, play, node, summary });

  if (now() < END + 300000) {
    clock();
    const beat = () => {
      const t = now(); if (t > END + 60000) return;
      if (t > START - 60000 && !document.hidden) poll();
      setTimeout(beat, 25000 + Math.random() * 10000);
    };
    setTimeout(beat, 1500 + Math.random() * 2000);
    // Back from another tab: the device's timers slept, so read the server's clock again.
    document.addEventListener('visibilitychange', () => { if (!document.hidden && now() > START && now() < END) poll(); });
    window.addEventListener('cardbit:storefront-rendered', () => setTimeout(flushNews, 1500));
  }
})();
