/*
 * Cardbit standalone site: The Drop (Trevor, Dec 11 2026: a nightly one-hour event "that happens and wouldn't be able to
 * be missed. Like when you load the website, a card appears on screen and then hides into one of the packs, and then
 * that card will have a timer by it").
 *
 * - Every page with the site header asks GET /api/drop (one shared, cached server read) on load, every 30 s while the
 *   tab is visible, and right away when it comes back. The server answers tonight's Drop: the real card it put into the
 *   pack's pool (a published pool version), the pack, when it ends, the true 1-in-N chance per pack right now, and how
 *   it ended (found / got away). Nothing here awards or changes anything.
 * - Intro: the first time a browser sees a live Drop it plays once (card falls in, flips, then dives into the pack's
 *   wrapper; countdown + Open Pack). Skip / Escape / Keep Browsing close it. It waits while a pack opening is on screen.
 *   Reduced motion: no fall, flip, dive or sparkles; the same text and buttons show at once.
 * - While live: the pack's tile glows with a countdown and the card peeking out, the pack page shows a panel with the
 *   odds, and a small pill follows you around the site (its X hides it for this Drop).
 * - Ending: a banner for everyone on the site: FOUND (who pulled it) or It Got Away. Each shown once per browser, and only
 *   within 10 minutes of the ending (Trevor, Dec 18 2026); later visits and returning tabs see nothing.
 * - window.CardbitDrop.preview(data) draws a sample (staff/design preview); it never calls the server.
 * Styles: public/site/css/cardbit-site-drop.css (prefix cbdr-). Loaded with the app nav (shell.server.ts).
 */
(function () {
  'use strict';
  if (window.CardbitDrop) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const safeImg = u => (typeof u === 'string' && /^(https:\/\/|\/(?!\/))/.test(u) ? u : '');
  const safeSlug = s => (typeof s === 'string' && /^[a-z0-9-]{1,60}$/i.test(s) ? s : '');
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  // Trevor, Dec 11 2026: the card's Cardbits value must be shown clearly everywhere the card is.
  const val = (c, cls) => c && c.valueBits ? '<span class="' + cls + '">' + fmt(c.valueBits) + ' Cardbits</span>' : '';
  const POLL_MS = 30000;
  const END_FRESH_MS = 10 * 60_000; // found / got-away banners only within 10 minutes of the ending
  const fresh = d => now() - Date.parse(d.endedAt || d.endsAt) < END_FRESH_MS;
  const SEEN = 'cardbit.drop.seen'; // { intro:[ids], end:[ids], hide:[ids] }
  const store = () => { try { return JSON.parse(localStorage.getItem(SEEN)) || {}; } catch (e) { return {}; } };
  const has = (k, id) => (store()[k] || []).includes(id);
  const mark = (k, id) => { try { const s = store(); s[k] = [id, ...(s[k] || []).filter(x => x !== id)].slice(0, 10); localStorage.setItem(SEEN, JSON.stringify(s)); } catch (e) { /* private mode */ } };
  const opening = () => !!document.querySelector('.cb-gbx') || (!!document.querySelector('.cbd') && !document.querySelector('.cbd-summary.on'));
  let data = null, skew = 0, preview = false, stage = null, tick = 0;
  const shown = new Set(); // this page view
  const now = () => Date.now() + skew;
  const left = d => Math.max(0, Date.parse(d.endsAt) - now());
  const clock = ms => { const s = Math.ceil(ms / 1000), m = Math.floor(s / 60); return m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') : String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const live = d => d && d.state === 'live' && left(d) > 0;
  const packUrl = d => '/packs/' + safeSlug(d.pack.slug || d.pack.id);
  const onPackPage = d => location.pathname.replace(/\/+$/, '') === packUrl(d);
  const sparks = n => '<span class="cbdr-sparks" aria-hidden="true">' + Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + (i % 2 ? .2 : 0), r = 90 + (i % 3) * 55;
    return '<b style="--x:' + Math.round(Math.cos(a) * r) + 'px;--y:' + Math.round(Math.sin(a) * r) + 'px;animation-delay:' + (i % 4) * 40 + 'ms"></b>';
  }).join('') + '</span>';

  // ---------- intro ----------
  function intro(d) {
    if (stage) return;
    const card = d.card, img = safeImg(card.image), pack = d.pack;
    const el = document.createElement('div');
    el.className = 'cbdr-stage';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Grail Escape: ' + card.name + ' is hiding in the ' + pack.title);
    el.innerHTML =
      '<div class="cbdr-rays" aria-hidden="true"></div><div class="cbdr-beam" aria-hidden="true"></div>' +
      '<button type="button" class="cbdr-skip">Skip</button>' +
      '<div class="cbdr-inner">' +
        '<p class="cbdr-kicker">A Grail Broke Out</p>' +
        '<h2 class="cbdr-title">Grail Escape</h2>' +
        '<div class="cbdr-cardwrap"><span class="cbdr-ring" aria-hidden="true"></span>' + sparks(14) +
          '<div class="cbdr-src" aria-hidden="true"><img src="/site/fast/pack-grail.webp" alt=""></div>' +
          '<div class="cbdr-card"><div class="cbdr-face">' + (img ? '<img src="' + esc(img) + '" alt="' + esc(card.name) + '" decoding="async">' : '') + '<i aria-hidden="true"></i>' + val(card, 'cbdr-cardval') + '</div>' +
          '<div class="cbdr-back" aria-hidden="true"><img src="/site/fast/card-back-' + (card.language === 'Japanese' ? 'ja-modern' : 'en') + '.webp" alt=""></div></div></div>' +
        '<div class="cbdr-meta"><p class="cbdr-name">' + esc(card.name) + '</p>' +
          (card.set ? '<p class="cbdr-set">' + esc(card.set) + (card.condition ? ' · ' + esc(card.condition) : '') + '</p>' : '') +
          (card.valueBits ? '<p class="cbdr-worth">' + fmt(card.valueBits) + ' Cardbits</p>' : '') + '</div>' +
      '</div>' +
      '<div class="cbdr-endcol">' +
        '<h2 class="cbdr-fade">It\'s Hiding in the <span>' + esc(pack.title) + '</span></h2>' +
        (card.valueBits ? '<p class="cbdr-fade cbdr-endval">' + val(card, 'cbdr-worth') + '</p>' : '') +
        '<p class="cbdr-fade">One hour to pull it. Every ' + esc(pack.title) + ' opened has a real shot.</p>' +
        '<div class="cbdr-slot"><span class="cbdr-glow" aria-hidden="true"></span><div class="cbdr-pack" aria-hidden="true">' + (safeImg(pack.art) ? '<img src="' + esc(pack.art) + '" alt="">' : '') + '</div></div>' +
        '<p class="cbdr-clock cbdr-fade low" aria-live="off"><small>Ends In</small><span data-cbdr-clock>' + clock(left(d)) + '</span></p>' +
        '<div class="cbdr-actions cbdr-fade low"><a class="cbdr-btn cbdr-go" href="' + esc(packUrl(d)) + '">Open ' + esc(pack.title) + '</a><button type="button" class="cbdr-btn cbdr-ghost" data-cbdr-close>Keep Browsing</button></div>' +
      '</div>';
    document.body.append(el);
    document.documentElement.classList.add('cbdr-on');
    stage = el;
    const at = [];
    const later = (ms, fn) => at.push(setTimeout(fn, ms));
    // Where the card ends up: slid into the top of the pack wrapper, about half of it still showing above the crimp.
    const aim = () => {
      const slot = el.querySelector('.cbdr-slot').getBoundingClientRect(), wrap = el.querySelector('.cbdr-cardwrap').getBoundingClientRect();
      if (!wrap.width) return;
      const ds = (slot.width * .7) / wrap.width, ch = wrap.height * ds;
      const c = el.querySelector('.cbdr-card');
      c.style.setProperty('--ds', ds.toFixed(3));
      c.style.setProperty('--dx', Math.round(slot.left + slot.width / 2 - (wrap.left + wrap.width / 2)) + 'px');
      c.style.setProperty('--dy', Math.round(slot.top + ch * .02 - (wrap.top + wrap.height / 2)) + 'px');
    };
    const toEnd = () => { at.forEach(clearTimeout); aim(); el.classList.add('in', 't1', 't2', 'show', 'dive', 'gulp', 'end'); el.querySelector('.cbdr-go')?.focus({ preventScroll: true }); };
    const close = () => {
      if (!el.isConnected) return;
      at.forEach(clearTimeout); document.removeEventListener('keydown', onKey);
      el.classList.add('out');
      setTimeout(() => { el.remove(); stage = null; document.documentElement.classList.remove('cbdr-on'); draw(); }, reduced() ? 0 : 480);
    };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    el.querySelector('.cbdr-skip').addEventListener('click', toEnd);
    el.querySelector('[data-cbdr-close]').addEventListener('click', close);
    el.querySelector('.cbdr-go').addEventListener('click', () => { if (onPackPage(d)) close(); });
    el.querySelector('.cbdr-skip').focus({ preventScroll: true });
    addEventListener('resize', () => { if (el.classList.contains('dive')) aim(); });
    if (reduced()) { requestAnimationFrame(toEnd); return; }
    // Grail Escape (Trevor, Dec 11 2026): the Grail Pack wrapper rises and rumbles, the card bursts out of its top
    // (the wrapper is only the story: the card itself comes from Card Shop stock), then it jumps into tonight's pack.
    requestAnimationFrame(() => el.classList.add('in', 'src'));
    later(250, () => el.classList.add('t1'));
    later(700, () => el.classList.add('shake'));
    later(1650, () => { el.classList.add('burst', 'beam', 'impact', 'lit'); el.classList.remove('shake'); });
    later(2550, () => { el.classList.add('show'); el.classList.remove('burst'); });
    later(2700, () => el.classList.add('t2'));
    later(5300, () => { aim(); el.classList.add('dive'); });
    later(6750, () => el.classList.add('gulp', 'end'));
  }

  // ---------- live state on the page ----------
  function tiles(d) {
    const on = live(d);
    for (const t of document.querySelectorAll('.cb-pack-tile.cbdr-tile')) {
      if (on && t.dataset.cbdrPack === d.pack.id) continue;
      t.classList.remove('cbdr-tile', 'cbdr-ready'); t.querySelectorAll('.cbdr-peek,.cbdr-peekval,.cbdr-tag,.cbdr-strip').forEach(x => x.remove()); delete t.dataset.cbdrPack;
    }
    if (!on) return;
    for (const a of document.querySelectorAll('.cb-pack-tile a.cb-pack-art[href]')) {
      const href = (a.getAttribute('href') || '').split('?')[0].replace(/^https?:\/\/[^/]+/, '').replace(/\/+$/, '');
      if (href !== packUrl(d)) continue;
      const t = a.closest('.cb-pack-tile');
      if (!t.classList.contains('cbdr-tile')) {
        t.classList.add('cbdr-tile'); t.dataset.cbdrPack = d.pack.id;
        // The peeking card waits for the pack art, so it never shows in the art's place while the page loads (Dec 12 2026).
        const art = [...a.querySelectorAll('img')].find(i => !i.closest('.cbdr-peek'));
        const ready = () => t.classList.add('cbdr-ready');
        if (!art || (art.complete && art.naturalWidth)) ready(); else { art.addEventListener('load', ready, { once: true }); art.addEventListener('error', ready, { once: true }); }
        const peek = document.createElement('span'); peek.className = 'cbdr-peek';
        peek.innerHTML = safeImg(d.card.image) ? '<img src="' + esc(d.card.image) + '" alt="" decoding="async">' : '';
        const pv = val(d.card, 'cbdr-peekval'); if (pv) a.insertAdjacentHTML('beforeend', pv);
        (a.querySelector('.cb-niche') || a).append(peek);
        const tag = document.createElement('span'); tag.className = 'cbdr-tag';
        tag.innerHTML = '<span class="cbdr-dot" aria-hidden="true"></span>Grail Escape <b data-cbdr-clock></b>';
        a.append(tag);
        // Phones (Shop Packs rows, <=600px): one strip across the bottom of the row instead of the tag and peek.
        const strip = document.createElement('a');
        strip.className = 'cbdr-strip'; strip.href = packUrl(d);
        strip.setAttribute('aria-label', 'Grail Escape: ' + d.card.name + ' is in this pack');
        strip.innerHTML = (safeImg(d.card.image) ? '<span class="cbdr-strip-card"><img src="' + esc(d.card.image) + '" alt="" decoding="async"></span>' : '') +
          '<span class="cbdr-strip-t"><span class="cbdr-strip-k"><span class="cbdr-dot" aria-hidden="true"></span>Grail Escape</span>' +
          '<span class="cbdr-strip-n">' + esc(d.card.name) + '</span></span>' + val(d.card, 'cbdr-strip-v') +
          '<b data-cbdr-clock></b>';
        t.append(strip);
      }
    }
  }
  // Pack page (Trevor, Dec 11 2026: "take up much less space and show the percentage odds like the other cards"):
  // one more tile at the front of Tier Pull Odds, same shape as the tier tiles: the card, its true chance per pack
  // as a percentage (1 card in a pool of N = 100/N %), and the countdown.
  const pct = n => { const v = 100 / n; return v < 0.01 ? '<0.01%' : (v >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.?0+$/, '') + '%'; };
  function panel(d) {
    const olds = document.querySelectorAll('.cbdr-odds, .cbdr-oddrow');
    if (!live(d) || !onPackPage(d)) { olds.forEach(e => e.remove()); return; }
    const box = document.querySelector('.cb-tier-odds'), grid = box && box.querySelector('.cb-odds-grid');
    if (!grid) return;
    const tile = grid.querySelector(':scope > .cbdr-odds'), row = box.querySelector(':scope > .cbdr-oddrow');
    if (tile && grid.firstElementChild === tile && row) return;
    olds.forEach(e => e.remove());
    const n = d.odds && d.odds.oneIn, chance = n ? pct(n) : '';
    const card = safeImg(d.card.image) ? '<span class="cbdr-odds-card" aria-hidden="true"><img src="' + esc(d.card.image) + '" alt="" decoding="async"></span>' : '';
    const label = 'Grail Escape: ' + d.card.name + (chance ? ', ' + chance + ' chance per pack' : '') + ', leaves the pack when the timer ends';
    // Wider screens: one more tile at the front of the tier tiles.
    const el = document.createElement('span');
    el.className = 'cb-odds-link cbdr-odds'; el.title = 'Grail Escape'; el.setAttribute('role', 'note'); el.setAttribute('aria-label', label);
    el.innerHTML = card + '<strong>' + chance + '</strong>' +
      '<span class="cg-tier-label"><span class="cg-tier-full">Grail Escape</span><abbr class="cg-tier-short" title="Grail Escape">Grail</abbr></span>' +
      val(d.card, 'cbdr-odds-v') + '<b class="cbdr-odds-clock" data-cbdr-clock></b>';
    grid.prepend(el);
    // Phones (the six tier tiles already fill the row): one slim row of the same style above them.
    const r = document.createElement('p');
    r.className = 'cbdr-oddrow'; r.setAttribute('role', 'note'); r.setAttribute('aria-label', label);
    r.innerHTML = card + '<span class="cbdr-oddrow-k">Grail Escape</span><span class="cbdr-oddrow-n">' + esc(d.card.name) + '</span>' + val(d.card, 'cbdr-oddrow-v') +
      '<strong>' + chance + '</strong><b data-cbdr-clock></b>';
    const after = box.querySelector(':scope > h2');
    after ? after.after(r) : box.prepend(r);
  }
  function pill(d) {
    let el = document.querySelector('.cbdr-pill');
    if (!live(d) || has('hide', d.id) || onPackPage(d) || stage) { if (el) el.remove(); return; }
    if (el) return;
    el = document.createElement('a');
    el.className = 'cbdr-pill'; el.href = packUrl(d);
    el.setAttribute('aria-label', 'Grail Escape: the card is in the ' + d.pack.title + '. Open it.');
    el.innerHTML = (safeImg(d.card.image) ? '<span class="cbdr-pill-card"><img src="' + esc(d.card.image) + '" alt="" decoding="async"></span>' : '') +
      '<span><p class="cbdr-pill-k">Grail Escape</p><p class="cbdr-pill-t">' + (d.card.valueBits ? fmt(d.card.valueBits) + ' Cardbits · ' : '') + 'In the ' + esc(d.pack.title) + ' · <b data-cbdr-clock></b></p></span>' +
      '<button type="button" class="cbdr-pill-x" aria-label="Hide">&times;</button>';
    el.querySelector('.cbdr-pill-x').addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); mark('hide', d.id); el.remove(); });
    document.body.append(el);
    requestAnimationFrame(() => el.classList.add('in'));
  }
  function clocks(d) {
    if (!live(d)) return;
    const t = clock(left(d));
    for (const c of document.querySelectorAll('[data-cbdr-clock]')) if (c.textContent !== t) c.textContent = t;
    if (left(d) <= 0) load();
  }

  // ---------- ending ----------
  // It Got Away (Trevor, Dec 12 2026: "the card didn't come out of collector, it stayed, which defeats the purpose"):
  // a short full-screen moment for everyone who saw the escape: the pack shakes, the card bursts back out of it and flies
  // off, then "It Got Away". Closes itself after a few seconds (tap anywhere or Esc closes it sooner).
  function gone(d) {
    if (stage) return;
    const card = d.card, img = safeImg(card.image), pack = d.pack;
    const el = document.createElement('div');
    el.className = 'cbdr-stage cbdr-gone';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Grail Escape: ' + card.name + ' got away');
    el.innerHTML =
      '<div class="cbdr-rays" aria-hidden="true"></div>' +
      '<div class="cbdr-inner">' +
        '<p class="cbdr-kicker">Time\'s Up</p>' +
        '<div class="cbdr-gone-box" aria-hidden="true">' + sparks(14) +
          (img ? '<div class="cbdr-gone-card"><img src="' + esc(img) + '" alt="" decoding="async"></div>' : '') +
          '<div class="cbdr-gone-pack">' + (safeImg(pack.art) ? '<img src="' + esc(pack.art) + '" alt="">' : '') + '</div></div>' +
        '<div class="cbdr-gone-msg"><h2>It Got Away!</h2>' +
          '<p class="cbdr-name">Nobody caught ' + esc(card.name) + '</p>' +
          (card.valueBits ? '<p>' + val(card, 'cbdr-worth') + '</p>' : '') +
          '<p>It escaped the ' + esc(pack.title) + '. Next Grail Escape ' + esc(d.next || 'tomorrow at 9 PM CT') + '.</p>' +
          '<div class="cbdr-actions"><button type="button" class="cbdr-btn cbdr-ghost" data-cbdr-close>Keep Browsing</button></div></div>' +
      '</div>';
    document.body.append(el);
    document.documentElement.classList.add('cbdr-on');
    stage = el;
    const at = [];
    const later = (ms, fn) => at.push(setTimeout(fn, ms));
    const close = () => {
      if (!el.isConnected) return;
      at.forEach(clearTimeout); document.removeEventListener('keydown', onKey);
      el.classList.add('out');
      setTimeout(() => { el.remove(); stage = null; document.documentElement.classList.remove('cbdr-on'); draw(); }, reduced() ? 0 : 480);
    };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    el.addEventListener('click', close);
    el.querySelector('[data-cbdr-close]').focus({ preventScroll: true });
    if (reduced()) { el.classList.add('in', 't1', 'gone', 'msg'); later(6000, close); return; }
    requestAnimationFrame(() => el.classList.add('in', 't1'));
    later(500, () => el.classList.add('shake'));
    later(1500, () => { el.classList.remove('shake'); el.classList.add('fly', 'lit'); });
    later(2600, () => el.classList.add('gone', 'msg'));
    later(8500, close);
  }

  function result(d) {
    if (document.querySelector('.cbdr-toast')) return;
    const found = d.state === 'found', img = safeImg(d.card.image);
    const el = document.createElement('aside');
    el.className = 'cbdr-toast' + (found ? '' : ' miss');
    el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    el.innerHTML = (img ? '<div class="cbdr-toast-card"><img src="' + esc(img) + '" alt="" decoding="async"></div>' : '<div></div>') +
      '<div><p class="cbdr-toast-k">' + (found ? 'FOUND!' : 'It Got Away') + '</p>' +
      '<p class="cbdr-toast-n">' + (found ? esc(d.foundBy || 'A collector') + ' caught the Grail' : 'Nobody caught ' + esc(d.card.name)) + '</p>' +
      '<p class="cbdr-toast-s">' + (found ? esc(d.card.name) + (d.card.valueBits ? ', worth ' + fmt(d.card.valueBits) + ' Cardbits,' : '') + ' from the ' + esc(d.pack.title) + '. ' : (d.card.valueBits ? 'Worth ' + fmt(d.card.valueBits) + ' Cardbits. ' : '') + 'It left the ' + esc(d.pack.title) + '. ') + 'Next Grail Escape ' + esc(d.next || 'tomorrow at 9 PM CT') + '.</p></div>' +
      '<button type="button" class="cbdr-toast-x" aria-label="Close">&times;</button>' + (found && !reduced() ? sparks(12) : '');
    document.body.append(el);
    requestAnimationFrame(() => el.classList.add('in'));
    let timer = 0;
    const close = () => { clearTimeout(timer); el.classList.remove('in'); setTimeout(() => el.remove(), reduced() ? 0 : 450); };
    const arm = () => { clearTimeout(timer); timer = setTimeout(close, 12000); };
    el.querySelector('.cbdr-toast-x').addEventListener('click', close);
    el.addEventListener('mouseenter', () => clearTimeout(timer)); el.addEventListener('mouseleave', arm);
    arm();
  }

  function draw() {
    const d = data && data.drop;
    if (!d || !d.card || !d.pack) { tiles({}); panel({}); pill({}); return; }
    tiles(d); panel(d); pill(d); clocks(d);
    if (stage) return;
    if (live(d) && !shown.has('i' + d.id) && (preview || !has('intro', d.id))) {
      if (opening() || document.hidden) return; // retried on the next tick
      shown.add('i' + d.id); if (!preview) mark('intro', d.id);
      intro(d);
    } else if ((d.state === 'found' || d.state === 'escaped') && !shown.has('e' + d.id) && (preview || !has('end', d.id))) {
      if (opening() || document.hidden) return;
      shown.add('e' + d.id); if (!preview) mark('end', d.id);
      // Trevor, Dec 18 2026: the ending is news only right after it happens. Someone who opens (or comes back to) the site
      // more than END_FRESH_MS after it was found / got away sees no banner at all.
      if (!preview && !fresh(d)) return;
      // Got away: the full-screen exit for anyone who saw the escape (this visit or earlier).
      if (d.state === 'escaped' && (preview || has('intro', d.id) || shown.has('i' + d.id))) gone(d); else result(d);
    }
  }


  // ---------- Spotlight Mythic (Trevor, Dec 13 2026: "We can put a timer by the umbreon while it's there") ----------
  // /api/drop's `spotlight` is a card that sits in one pack for a set time. Every link to that card on the page (pack page
  // Top Chase bar, Top Chases lists, home chase reel) gets a small countdown pill until it leaves or is pulled.
  const spotText = el => { let t = (el.getAttribute('href') || '') + ' ' + (el.getAttribute('data-cb-route') || ''); try { t = decodeURIComponent(t); } catch (e) { /* keep raw */ } return t.toLowerCase().replace(/-/g, ' '); };
  function spot() {
    const list = data ? (Array.isArray(data.spotlights) ? data.spotlights : (data.spotlight ? [data.spotlight] : [])) : [];
    hunt(list.filter(sp => sp && sp.state === 'live' && Date.parse(sp.endsAt) - now() > 0));
    const live = list.filter(sp => sp && sp.state === 'live' && Date.parse(sp.endsAt) - now() > 0 && !sp.chase && sp.card && sp.card.number && String(sp.card.number).includes('/'));
    if (!live.length) { document.querySelectorAll('.cbsp-pill').forEach(p => p.remove()); document.querySelectorAll('.cbsp-on').forEach(a => a.classList.remove('cbsp-on')); return; }
    const match = live.map(sp => ({
      sp,
      num: String(sp.card.number).toLowerCase().split('/').map(x => x.replace(/[^a-z0-9]/g, '')),
      word: String(sp.card.name).toLowerCase().split(/\s+/)[0],
      set: String(sp.card.set || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 3),
    }));
    document.querySelectorAll('a[href*="/card/"], a[data-cb-route*="chase/"]').forEach(a => {
      if (a.closest('.cbdr-stage, .cbdr-toast, .cbd')) return;
      const t = spotText(a);
      const m = match.find(({ num, word, set }) => num.length === 2 && new RegExp('(^|[^0-9])0*' + num[0] + '[ /]0*' + num[1] + '([^0-9]|$)').test(t) && (t.includes(word) || set.some(w => t.includes(w))));
      let pill = a.querySelector(':scope > .cbsp-pill');
      if (!m) { if (pill) pill.remove(); a.classList.remove('cbsp-on'); return; }
      const sp = m.sp, txt = clock(Date.parse(sp.endsAt) - now());
      a.classList.add('cbsp-on');
      if (!pill) { pill = document.createElement('span'); pill.className = 'cbsp-pill'; pill.innerHTML = '<b>' + esc(sp.label || 'Limited Time') + '</b><span data-cbsp-clock></span>'; a.append(pill); pill.setAttribute('aria-label', (sp.label || 'Limited Time') + ': leaves the pack in ' + txt); }
      const c = pill.querySelector('[data-cbsp-clock]');
      if (c && c.textContent !== txt) c.textContent = txt;
    });
  }

  // ---------- Box Hunt (Trevor, Dec 15 2026: "pull entire booster boxes as a big legendary or mythic hit") ----------
  // Spotlights whose item is a whole sealed box, grouped by pack: a glowing "Box Hunt" line with how many boxes are still
  // inside and the time left, on the pack's banner and desktop tile (art tag) and on its pack page (above the odds).
  const isBox = sp => sp && sp.card && sp.card.kind === 'sealed' && /\bbox\b/i.test(sp.card.sealedType || sp.card.name || '');
  // Pack Chase (Trevor, Dec 18 2026: "a base set booster pack chase in the Booster Mystery Box ... 2 hour window"): the same
  // line for one sealed booster PACK, titled with the event's own label ("Base Set Chase"), no count.
  const isChase = sp => sp && sp.card && sp.card.kind === 'sealed' && !isBox(sp);
  // Trevor, Dec 21 2026: no bar. The timer sits on the chase card itself in the pack's Top Chases (Home, Packs), and the
  // pack page shows just the chase's picture with "Limited Chase Event" and the timer by the title.
  const slugOf = a => (a.getAttribute('href') || '').split('?')[0].replace(/^https?:\/\/[^/]+/, '').replace(/\/+$/, '');
  function chaseLink(sp, slug) {
    const start = String(sp.card.name) + ' · ' + String(sp.card.set || ''), end = ' ' + fmt(sp.card.valueBits) + ' Cardbits';
    const out = [];
    const hosts = [...document.querySelectorAll('.cb-feature-box[data-edition-info="' + slug + '"]')];
    document.querySelectorAll('.cb-pack-tile').forEach(t => { const a = t.querySelector('a.cb-pack-art[href]'); if (a && slugOf(a) === '/packs/' + slug) hosts.push(t); });
    for (const h of hosts) {
      const same = [...h.querySelectorAll('a.cb-chase-link')].filter(a => (a.getAttribute('aria-label') || '').startsWith(start));
      const a = same.find(x => x.getAttribute('aria-label').endsWith(end)) || same[0];
      out.push({ host: h, link: a || null });
    }
    return out;
  }
  function chases(list) {
    const keep = new Set();
    for (const sp of list) {
      const slug = safeSlug(sp.packSlug); if (!slug) continue;
      const txt = clock(Date.parse(sp.endsAt) - now()), id = String(sp.id || slug);
      const put = (host, sel, cls, html, where) => {
        let el = host.querySelector(sel);
        if (el && el.dataset.id !== id) { el.remove(); el = null; }
        if (!el) { el = document.createElement('span'); el.className = cls; el.dataset.id = id; el.setAttribute('role', 'note'); el.innerHTML = html; where(el); }
        keep.add(el);
        el.setAttribute('aria-label', 'Limited Chase Event: ' + sp.card.name + ', ends in ' + txt);
        const c = el.querySelector('[data-cbsp-ev-clock]'); if (c.textContent !== txt) c.textContent = txt;
      };
      for (const { host, link } of chaseLink(sp, slug)) {
        // The chase isn't one of the cards shown for this pack: the timer goes on the pack art instead.
        const on = link ? (link.querySelector('.cb-mini-scan') || link) : host.querySelector('a.cb-pack-art .cb-niche') || host.querySelector('a.cb-pack-art');
        if (on) put(on, ':scope > .cbsp-ontile', 'cbsp-ontile', '<span data-cbsp-ev-clock></span>', el => on.append(el));
      }
      if (location.pathname.replace(/\/+$/, '') === '/packs/' + slug) {
        const title = document.querySelector('.cb-detail-copy > h1'), img = safeImg(sp.card.image);
        if (title) put(title.parentElement, ':scope > .cbsp-ev', 'cbsp-ev', (img ? '<img src="' + esc(img) + '" alt="" decoding="async">' : '') + '<span class="cbsp-ev-t"><b>Limited Chase Event</b><span data-cbsp-ev-clock></span></span>', el => title.after(el));
      }
    }
    document.querySelectorAll('.cbsp-ontile, .cbsp-ev').forEach(el => { if (!keep.has(el)) el.remove(); });
  }
  function hunt(all) {
    chases(all.filter(sp => sp.chase && sp.card));
    const list = all.filter(sp => !sp.chase);
    const by = new Map();
    for (const sp of list) if (isBox(sp) || isChase(sp)) { const k = safeSlug(sp.packSlug); if (k) (by.get(k) || by.set(k, []).get(k)).push(sp); }
    document.querySelectorAll('[data-cbsp-hunt]').forEach(el => { if (!by.has(el.getAttribute('data-cbsp-hunt'))) el.remove(); });
    for (const [slug, sps] of by) {
      const ends = Math.max(...sps.map(sp => Date.parse(sp.endsAt))), txt = clock(ends - now()), n = sps.length;
      const chase = sps.every(isChase), title = chase ? String(sps[0].label || 'Pack Chase') : 'Box Hunt';
      // The printing matters on a chase (Trevor, Dec 21 2026: the 1st Edition Team Rocket pack), so 1st Edition stays in the name.
      const full = String(sps[0].card.name || ''), item = (/\[1st Edition\]/i.test(full) ? '1st Edition ' : '') + full.replace(/\s*\[[^\]]*\]\s*/g, ' ').trim();
      const what = chase ? item + ' Inside' : n + ' Booster Box' + (n === 1 ? '' : 'es') + ' Inside';
      const label = title + ': ' + what + ', ends in ' + txt;
      const put = (host, cls, where, html) => {
        if (!host) return;
        let el = host.querySelector(':scope > .' + cls + '[data-cbsp-hunt="' + slug + '"]');
        if (!el) { el = document.createElement(cls === 'cbsp-hunt-tag' ? 'span' : 'p'); el.className = cls; el.setAttribute('data-cbsp-hunt', slug); el.setAttribute('role', 'note'); host[where](el); }
        if (el.dataset.n !== n + title) { el.dataset.n = n + title; el.innerHTML = html; }
        el.setAttribute('aria-label', label);
        const c = el.querySelector('[data-cbsp-hunt-clock]'); if (c && c.textContent !== txt) c.textContent = txt;
      };
      const line = '<span class="cbsp-hunt-dot" aria-hidden="true"></span><b>' + esc(title) + '</b>' + (chase ? '' : '<span class="cbsp-hunt-n"><span class="cbsp-hunt-long">' + esc(what) + '</span><span class="cbsp-hunt-short" aria-hidden="true">' + n + (n === 1 ? ' Box' : ' Boxes') + '</span></span>') + '<span class="cbsp-hunt-clock" data-cbsp-hunt-clock></span>';
      const sub = chase ? 'A factory sealed ' + item + ' can take one of the five spots until the timer ends or it is pulled.' : 'A whole factory sealed booster box can take one of the five spots until the timer ends.';
      // Featured banner (Home + Packs) and the pack page header copy.
      document.querySelectorAll('.cb-feature-box[data-edition-info="' + slug + '"] .cb-feature-copy').forEach(h => put(h, 'cbsp-hunt', 'prepend', line));
      if (location.pathname.replace(/\/+$/, '') === '/packs/' + slug) {
        const box = document.querySelector('.cb-tier-odds');
        if (box) put(box, 'cbsp-hunt', 'prepend', line + '<span class="cbsp-hunt-sub">' + esc(sub) + '</span>');
      }
      // Pack tiles (desktop rows): a tag on the art.
      document.querySelectorAll('.cb-pack-tile a.cb-pack-art[href]').forEach(a => {
        const href = (a.getAttribute('href') || '').split('?')[0].replace(/^https?:\/\/[^/]+/, '').replace(/\/+$/, '');
        if (href === '/packs/' + slug) put(a.querySelector('.cb-niche') || a, 'cbsp-hunt-tag', 'append', '<b>' + (chase ? 'Chase' : 'Box Hunt') + '</b><span data-cbsp-hunt-clock></span>');
      });
    }
  }

  let lastLoad = 0;
  // At 0:00 the server moves the card out within a second or two: check every 3 s until it has, so the ending plays on time.
  const ending = d => d && d.state === 'live' && left(d) === 0 && now() - Date.parse(d.endsAt) < 3 * 60_000;
  async function load() {
    if (preview || document.hidden) return;
    lastLoad = Date.now();
    try {
      const r = await fetch('/api/drop', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!r.ok) return;
      const j = await r.json();
      if (j.now) skew = Date.parse(j.now) - Date.now();
      data = j; draw(); spot();
    } catch (e) { /* next time */ }
  }

  function start() {
    // Nothing is drawn until this file's stylesheet has loaded, so no picture can ever show unstyled (full size) on a reload.
    const css = [...document.querySelectorAll('link[rel="stylesheet"]')].find(l => /cardbit-site-drop\.css/.test(l.href));
    if (css && !css.sheet) { let go = false; const run = () => { if (!go) { go = true; start2(); } }; css.addEventListener('load', run, { once: true }); css.addEventListener('error', run, { once: true }); setTimeout(run, 8000); return; }
    start2();
  }
  function start2() {
    load();
    setInterval(load, POLL_MS);
    tick = setInterval(() => {
      if (!data) return;
      clocks(data.drop || {}); if (!stage) draw(); spot();
      if (ending(data.drop) && Date.now() - lastLoad > 3000) load();
    }, 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
    let q = false;
    new MutationObserver(() => { if (q || !data) return; q = true; requestAnimationFrame(() => { q = false; const d = data.drop; if (d && d.card) { tiles(d); panel(d); } spot(); }); }).observe(document.body, { childList: true, subtree: true });
  }

  window.CardbitDrop = Object.freeze({
    reload: load,
    /** Tonight's timed chases as last read (every 30 s): the Chase Frenzy bar marks a pulled one from this. */
    spotlights() { return data && Array.isArray(data.spotlights) ? data.spotlights : []; },
    /** Draw sample data (design preview). state: 'live' | 'found' | 'escaped'. Replays the intro (or ending) each call. */
    previewSpotlight(sp) { preview = true; data = { ...(data || {}), spotlight: sp, spotlights: Array.isArray(sp) ? sp : [sp] }; spot(); },
    preview(d) { preview = true; shown.clear(); data = { drop: d }; document.querySelector('.cbdr-toast')?.remove(); draw(); },
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
