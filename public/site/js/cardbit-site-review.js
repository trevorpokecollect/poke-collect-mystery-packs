/*
 * Cardbit standalone site: Trustpilot review prompt + footer link + (later) Trustpilot widget. Trevor, Dec 2 2026.
 *
 * - Signed-in collectors get one small, dismissible card at two outcome-neutral moments, the same for everyone:
 *   a shipment marked delivered (within 14 days), and their 30th paid pack opening. Each shows once, at most one
 *   ask every 90 days. The server decides (/api/review-ask); this file only draws it.
 * - Rules: no reward for reviewing, no "how was it?" step first, and the same wording for everyone. Warm and upbeat is fine
 *   (Trevor, Dec 5 2026); never ask for a positive or 5-star review, and never word it as "if you're happy".
 * - Footer: a "Review Us On Trustpilot" link for every visitor (Help & Trust column).
 * - Widget: a Trustpilot Micro Review Count in the footer only when the server sends widget (TRUSTPILOT_WIDGET=on).
 * - Rating (Dec 28 2026): Trustpilot's live rating in every [data-cb-rate] slot (free pack page, under Buy on a pack page) and
 *   above the footer, when the server sends rating (SITE_TP_RATING, app/site/engage/tp-rating.server.ts).
 * Styles: public/site/css/cardbit-site-review.css. Loaded with the app nav on every page that has the site header.
 */
(function () {
  'use strict';
  if (window.CardbitReview) return;
  window.CardbitReview = true;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STAR = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>';
  let data = null, card = null, busy = false;
  const used = new Set(); // asks already shown on this page

  function post(key, action) {
    return fetch('/api/review-ask', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, action }) }).catch(() => null);
  }

  // ---- Trustpilot widgets (TrustBox) ----------------------------------------------------------------
  // The script loads once, only when a widget is about to be seen. `fail` runs when it can't load or draws nothing in 8 seconds.
  function tpWidget(o) {
    const w = document.createElement('div');
    w.className = 'trustpilot-widget ' + o.cls;
    w.dataset.locale = 'en-US';
    w.dataset.templateId = o.template;
    w.dataset.businessunitId = o.unit;
    w.dataset.styleHeight = o.height;
    w.dataset.styleWidth = o.width || '100%';
    w.dataset.theme = 'dark';
    w.innerHTML = '<a href="' + esc((data && data.profileUrl) || TP_PROFILE) + '" target="_blank" rel="noopener">Trustpilot</a>';
    return w;
  }
  function tpLoad(w, fail) {
    let over = false;
    const no = () => { if (!over && w.isConnected && !w.querySelector('iframe')) { over = true; if (fail) fail(); } };
    const go = () => { if (window.Trustpilot) window.Trustpilot.loadFromElement(w, true); };
    if (fail) setTimeout(no, 8000);
    if (window.Trustpilot) return go();
    let s = document.querySelector('script[data-cbrv-tp]');
    if (s && s.dataset.failed) return no();
    if (!s) {
      s = document.createElement('script');
      s.src = 'https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js'; s.async = true; s.dataset.cbrvTp = '1';
      s.addEventListener('error', () => { s.dataset.failed = '1'; });
      document.head.append(s);
    }
    s.addEventListener('load', go);
    s.addEventListener('error', no);
  }
  const TP_PROFILE = 'https://www.trustpilot.com/review/cardbit.com';
  const TP_LOGO = '/site/assets/trustpilot-logo-white.svg';
  const tpLink = () => '<a class="cbrv-strip-tplink" href="' + esc((data && data.profileUrl) || TP_PROFILE) + '" target="_blank" rel="noopener" aria-label="Read Cardbit reviews on Trustpilot (opens in a new tab)">' +
    '<span>Read Our Reviews On</span><img src="' + TP_LOGO + '" alt="Trustpilot" width="84" height="21"></a>';

  // ---- live rating slots (Dec 28 2026) ---------------------------------------------------------------
  // Micro Combo (stars + review count) needs about 430px for one line; narrower, it takes two lines, and Micro Star (stars only) fits one.
  const RATE = { combo: '5419b6ffb0d04a076446a9af', star: '5419b732fbfb950b10de65e5' };
  function rateSpec(spot, width) {
    if (spot !== 'star' && width >= 440) return { t: RATE.combo, w: 440, h: 20 };
    if (spot === 'foot') return { t: RATE.combo, w: Math.min(width, 343), h: 44 };
    return { t: RATE.star, w: Math.min(width, 290), h: 24 };
  }
  const rateUnit = box => box.dataset.bu || (data && data.rating && data.rating.businessUnitId) || '';
  function rate(box, again) {
    const width = box.clientWidth, unit = rateUnit(box);
    if (!width || !unit) return;
    const o = rateSpec(box.dataset.cbRate, width), key = o.t + o.w;
    if (!again && box.dataset.rated === key) return;
    box.dataset.rated = key;
    const w = tpWidget({ cls: 'cbrv-rating', template: o.t, unit, height: o.h + 'px', width: o.w + 'px' });
    w.style.cssText = 'width:' + o.w + 'px;height:' + o.h + 'px';
    box.replaceChildren(w);
    tpLoad(w, () => { if (box.contains(w)) box.innerHTML = tpLink(); });
  }
  const rateWatch = 'IntersectionObserver' in window
    ? new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { rateWatch.unobserve(x.target); rate(x.target); } }), { rootMargin: '400px 0px' }) : null;
  function rates() {
    if (data && data.rating) document.documentElement.classList.add('cb-tp-rate');
    document.querySelectorAll('[data-cb-rate]:not([data-seen])').forEach(box => {
      if (!rateUnit(box)) return;
      box.dataset.seen = '1';
      if (rateWatch && box.getBoundingClientRect().top > innerHeight + 400) rateWatch.observe(box); else rate(box);
    });
  }
  let rateTurn = 0; // a turned phone or a resized window can need the other size
  addEventListener('resize', () => { clearTimeout(rateTurn); rateTurn = setTimeout(() => document.querySelectorAll('[data-rated]').forEach(b => rate(b)), 250); });

  // ---- footer link + widget ------------------------------------------------------------------------
  function footer() {
    if (!data) return;
    const col = [...document.querySelectorAll('.cb-footer .cb-foot-col')].find(c => /Help/.test(c.querySelector('.cb-foot-h')?.textContent || ''));
    if (col && !col.querySelector('.cbrv-foot')) {
      const a = document.createElement('a');
      a.className = 'cbrv-foot'; a.href = data.reviewUrl; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = 'Review Us On Trustpilot';
      a.setAttribute('aria-label', 'Review Us On Trustpilot (opens in a new tab)');
      col.append(a);
    }
    const end = document.querySelector('.cb-footer .cb-foot-end');
    if (data.widget && end && !end.querySelector('.cbrv-widget')) {
      const w = tpWidget({ cls: 'cbrv-widget', template: '5419b6a8b0d04a076446a9ad', unit: data.widget.businessUnitId, height: '24px' }); // Micro Review Count
      end.prepend(w);
      tpLoad(w);
    }
  }

  // ---- strip above the footer: Mail Day photos + Trustpilot (Dec 17 2026) ---------------------------
  // Server decides who sees it (data.strip; staff preview first). Nothing loads until the footer is near the screen.
  // Looks like the home page's Big Chases bar: one framed bar that rolls slowly, pauses on hover/focus/Pause, and swipes.
  let stripEl = null, stripWatch = null;
  function stripTp(box) {
    if (data.rating) { box.dataset.cbRate = 'foot'; box.dataset.seen = '1'; rate(box); return; }
    const wd = data.strip && data.strip.widget;
    if (!wd || box.childElementCount) return;
    if (!wd.templateId) { box.innerHTML = tpLink(); return; } // no rating: only the official logo + a link
    const w = tpWidget({ cls: 'cbrv-strip-widget', template: wd.templateId, unit: wd.businessUnitId, height: wd.height });
    box.append(w);
    tpLoad(w);
  }
  function hitTile(h, copy) {
    return '<li class="cbrv-hit"' + (copy ? ' aria-hidden="true"' : '') + '><a href="/hits"' + (copy ? ' tabindex="-1"' : '') +
      ' aria-label="' + esc(h.who + ': ' + h.cards + '. See all shipped hits') + '">' +
      '<span class="cbrv-hit-ph"><img src="' + esc(h.img) + '"' + (h.img2x ? ' srcset="' + esc(h.img) + ' 240w, ' + esc(h.img2x) + ' 480w" sizes="92px"' : '') + ' width="240" height="240" alt="' + (copy ? '' : esc(h.alt)) + '" loading="lazy" decoding="async"></span>' +
      '<span class="cbrv-hit-copy"><b>' + esc(h.who) + '</b><small>' + esc(h.cards) + '</small></span></a></li>';
  }
  async function stripFill(el) {
    stripTp(el.querySelector('.cbrv-strip-tp'));
    if (/^\/hits(\/|$)/.test(location.pathname)) return; // the Hits page already shows every photo
    let hits = [];
    try {
      const r = await fetch('/api/hits-strip', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (r.ok) hits = (await r.json()).hits || [];
    } catch (e) { /* offline: Trustpilot part only */ }
    if (!hits.length) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const track = el.querySelector('.cbrv-strip-track');
    // Rolling: the list twice, so the roll loops without a jump (the copy is hidden from screen readers and tabbing).
    track.innerHTML = hits.map(h => hitTile(h, false)).join('') + (reduce ? '' : hits.map(h => hitTile(h, true)).join(''));
    el.classList.toggle('is-still', reduce);
    el.querySelector('.cbrv-strip-bar').hidden = false;
    if (!reduce) stripRoll(el, Math.max(30, hits.length * 7));
  }
  // Swipe + slow roll (Dec 19 2026, Trevor: "I want to be able to swipe left and right on the mail day carousel").
  // The row is a native sideways scroller, so a finger, trackpad or Shift+wheel moves it the way the phone expects; a mouse
  // can drag it too. The roll nudges scrollLeft one set-width every `secs` seconds and loops by jumping back one set (the
  // copy makes that invisible). It holds while a finger, mouse drag, hover, keyboard focus or Pause is on it, waits a moment
  // after a swipe's glide ends, then carries on from wherever the swipe left it. Runs only while the bar is on screen.
  function stripRoll(el, secs) {
    const view = el.querySelector('.cbrv-strip-view'), bar = el.querySelector('.cbrv-strip-bar');
    if (!view || view._cbrvRoll) return;
    view._cbrvRoll = true;
    let pos = 0, last = 0, raf = 0, onScreen = false, touching = false, hover = false, held = 0, mine = -1, grab = null, dragged = 0;
    const half = () => view.scrollWidth / 2;
    const hold = (ms) => { held = Math.max(held, performance.now() + ms); };
    // Keep the row inside [m, m + h) so there is always room to swipe back as well as forward (m = up to a screen width).
    const margin = () => Math.max(0, Math.min(view.clientWidth, half() - view.clientWidth));
    const wrapNow = () => { // only while nothing is moving it, so a jump never cuts into a swipe's glide
      const h = half(), m = margin();
      if (h <= view.clientWidth) return;
      let x = view.scrollLeft;
      if (x >= h + m) x -= h; else if (x < m) x += h;
      if (x !== view.scrollLeft) { mine = x; view.scrollLeft = x; }
      pos = view.scrollLeft;
    };
    const tick = (now) => {
      raf = 0;
      if (!onScreen || document.hidden || !view.isConnected) { last = 0; return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      const free = !touching && !grab && !hover && !el.classList.contains('is-paused') && !bar.contains(document.activeElement) && now >= held;
      if (free) {
        const h = half();
        if (h > view.clientWidth) {
          pos += (h / secs) * dt;
          const m = margin();
          if (pos >= h + m) pos -= h; else if (pos < m) pos += h;
          mine = Math.round(pos);
          view.scrollLeft = pos;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    const run = () => { if (!raf && onScreen && !document.hidden) raf = requestAnimationFrame(tick); };
    // Any scroll the roll did not make is the visitor's: hold the roll and pick up from there.
    let settle = 0;
    view.addEventListener('scroll', () => {
      if (mine >= 0 && Math.abs(view.scrollLeft - mine) <= 1.5) { mine = -1; return; }
      mine = -1;
      hold(2500);
      clearTimeout(settle);
      settle = setTimeout(() => { if (!touching && !grab) wrapNow(); }, 180);
    }, { passive: true });
    view.addEventListener('touchstart', () => { touching = true; hold(2500); }, { passive: true });
    const lift = () => { touching = false; hold(2500); };
    view.addEventListener('touchend', lift, { passive: true });
    view.addEventListener('touchcancel', lift, { passive: true });
    view.addEventListener('wheel', () => hold(2500), { passive: true });
    if (matchMedia('(hover: hover)').matches) {
      bar.addEventListener('mouseenter', () => { hover = true; });
      bar.addEventListener('mouseleave', () => { hover = false; hold(600); });
    }
    // Mouse drag (desktop). A drag of more than a few pixels does not open the photo it started on.
    view.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      grab = { x: e.clientX, left: view.scrollLeft, id: e.pointerId, moved: false };
    });
    view.addEventListener('pointermove', (e) => {
      if (!grab || e.pointerId !== grab.id) return;
      const dx = e.clientX - grab.x;
      if (!grab.moved && Math.abs(dx) < 5) return;
      if (!grab.moved) { grab.moved = true; view.classList.add('is-grab'); try { view.setPointerCapture(e.pointerId); } catch (_) {} }
      view.scrollLeft = grab.left - dx;
    });
    const drop = (e) => {
      if (!grab || e.pointerId !== grab.id) return;
      if (grab.moved) dragged = performance.now();
      grab = null; view.classList.remove('is-grab'); hold(1500);
      wrapNow();
    };
    view.addEventListener('pointerup', drop);
    view.addEventListener('pointercancel', drop);
    view.addEventListener('click', (e) => { if (performance.now() - dragged < 300) { e.preventDefault(); e.stopPropagation(); } }, true);
    view.addEventListener('dragstart', (e) => e.preventDefault());
    pos = margin(); mine = Math.round(pos); view.scrollLeft = pos;
    document.addEventListener('visibilitychange', run);
    if ('IntersectionObserver' in window) new IntersectionObserver((es) => { onScreen = es.some((x) => x.isIntersecting); run(); }).observe(view);
    else { onScreen = true; run(); }
  }
  function strip() {
    if (!data || !data.strip) return;
    const foot = document.querySelector('.cb-footer');
    if (!foot) return;
    // Visitors who never bought see it above the packs on the home page (Dec 23 2026, SITE_HITS_FIRST); everywhere else, and
    // for everyone else, it stays above the footer.
    const packs = data.strip.top && location.pathname === '/' ? document.getElementById('cb-pack-counter') : null;
    const spot = packs || foot;
    // Moving a widget reloads it, so a rating that was already drawn is drawn again in its new place.
    const place = () => {
      stripEl.classList.toggle('is-top', !!packs); spot.before(stripEl);
      const tp = stripEl.querySelector('.cbrv-strip-tp[data-cb-rate]');
      if (tp) rate(tp, true);
    };
    // With the photos above the packs, the rating still sits above the footer.
    let low = document.querySelector('.cbrv-rate-foot');
    if (!packs || !data.rating) { if (low) low.remove(); }
    else if (!low) {
      low = document.createElement('div');
      low.className = 'cbrv-strip cbrv-rate-foot';
      low.innerHTML = '<div class="cb-wrap cbrv-strip-in"><div class="cbrv-strip-tp" data-cb-rate="foot"></div></div>';
      foot.before(low);
    }
    if (stripEl && stripEl.isConnected) { if (stripEl.nextElementSibling !== spot) place(); return; }
    if (!stripEl) {
      const el = document.createElement('section');
      el.className = 'cbrv-strip';
      el.setAttribute('aria-labelledby', 'cbrv-strip-h');
      el.innerHTML = '<div class="cb-wrap cbrv-strip-in">' +
        '<div class="cbrv-strip-bar" hidden><div class="cbrv-strip-head"><h2 id="cbrv-strip-h"><span class="cbrv-strip-dot" aria-hidden="true"></span>Mail Day Hits</h2>' +
        '<p>Collector Photos</p>' +
        '<div class="cbrv-strip-acts"><a href="/hits">See All</a><button type="button" class="cbrv-strip-pause" aria-pressed="false">Pause</button></div></div>' +
        '<div class="cbrv-strip-view"><ul class="cbrv-strip-track" aria-label="Shipped hits from collectors, newest first"></ul></div></div>' +
        '<div class="cbrv-strip-tp"></div></div>';
      el.addEventListener('click', e => {
        const b = e.target.closest('.cbrv-strip-pause');
        if (!b) return;
        const on = !el.classList.contains('is-paused');
        el.classList.toggle('is-paused', on);
        b.setAttribute('aria-pressed', String(on));
        b.textContent = on ? 'Play' : 'Pause';
      });
      stripEl = el;
    }
    place();
    if (stripWatch) return;
    const start = () => { if (stripWatch && stripWatch.disconnect) stripWatch.disconnect(); stripWatch = true; stripFill(stripEl); };
    if (!('IntersectionObserver' in window)) return start();
    stripWatch = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) start(); }, { rootMargin: '900px 0px' });
    stripWatch.observe(stripEl);
  }

  // ---- the ask -------------------------------------------------------------------------------------
  function copy(ask) {
    if (ask.reason === 'delivered')
      return { h: 'Your Cards Arrived!', p: "We'd love to hear how it went. A quick review on Trustpilot helps other collectors find Cardbit and means a lot to our small team." };
    return { h: ask.packs + ' Packs Opened!', p: 'Thanks for ripping ' + ask.packs + " packs with us! We'd love to hear about your Cardbit experience. A quick review on Trustpilot helps other collectors find us." };
  }
  function opening() {
    // Never cover a pack opening; wait for the results to settle.
    return /^\/open(\/|$)/.test(location.pathname);
  }
  function close(action) {
    if (!card) return;
    const key = card.dataset.key;
    card.remove(); card = null;
    if (action) post(key, action);
  }
  function show(ask) {
    if (card || !ask || used.has(ask.key) || opening()) return;
    used.add(ask.key);
    const c = copy(ask);
    card = document.createElement('div');
    card.className = 'cbrv-card'; card.dataset.key = ask.key;
    card.setAttribute('role', 'region'); card.setAttribute('aria-label', 'Review Cardbit');
    // Official Trustpilot logo + five official empty (0-star) stars, all one link to the review page. Empty on purpose:
    // filled 5 stars would read as our rating (Trustpilot brand rules: no static star-rating images, ratings must be accurate).
    const stars = '<a class="cbrv-tp" href="' + esc(ask.reviewUrl) + '" target="_blank" rel="noopener" data-cbrv-go aria-label="Rate Cardbit on Trustpilot (opens in a new tab)">' +
      '<img class="cbrv-tp-logo" src="/site/assets/trustpilot-logo-white.svg" alt="Trustpilot" width="92" height="23">' +
      '<span class="cbrv-tp-stars" aria-hidden="true">' + '<img src="/site/assets/email/tp-star-empty.png" alt="" width="24" height="24">'.repeat(5) + '</span></a>';
    card.innerHTML = '<span class="cbrv-star">' + STAR + '</span><div class="cbrv-text"><strong>' + esc(c.h) + '</strong><span>' + esc(c.p) + '</span>' + stars +
      '<div class="cbrv-actions"><a class="cbrv-btn" href="' + esc(ask.reviewUrl) + '" target="_blank" rel="noopener" data-cbrv-go>Write A Review</a>' +
      '<button type="button" class="cbrv-later" data-cbrv-later>Not Now</button></div></div>' +
      '<button type="button" class="cbrv-x" data-cbrv-later aria-label="Dismiss">×</button>';
    card.addEventListener('click', e => {
      if (e.target.closest('[data-cbrv-go]')) setTimeout(() => close('clicked'), 0);
      else if (e.target.closest('[data-cbrv-later]')) close('dismissed');
    });
    card.addEventListener('keydown', e => { if (e.key === 'Escape') close('dismissed'); });
    document.body.append(card);
    post(ask.key, 'shown'); // shown once uses it up, even if they just leave the page
  }

  async function load() {
    if (busy) return;
    busy = true;
    rates(); // the free pack page carries its own slot, so it doesn't wait for the answer below
    try {
      const r = await fetch('/api/review-ask', { credentials: 'same-origin', cache: 'no-store' });
      if (r.ok) data = await r.json();
    } catch (e) { /* offline */ }
    busy = false;
    if (!data) return;
    footer();
    strip();
    rates();
    if (data.ask) setTimeout(() => show(data.ask), 2500);
  }

  // The storefront routes without page loads: a waiting ask shows once they leave the opening page.
  setInterval(() => { if (data && data.ask) show(data.ask); }, 4000);

  // After a pack opening the 30th-pack ask may be due: check again once reveals stop for a while.
  let revealTimer = 0;
  document.addEventListener('cardbit:card-revealed', () => {
    clearTimeout(revealTimer);
    revealTimer = setTimeout(load, 12000);
  });
  // The footer is drawn by the storefront after load; add the link when it appears.
  let queued = false;
  new MutationObserver(() => {
    if (!data || queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; footer(); strip(); rates(); });
  }).observe(document.body || document.documentElement, { childList: true, subtree: true });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load); else load();
})();
