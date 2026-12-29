/*
 * Cardbit standalone site: site-wide Mythic announcement (Trevor, Dec 11 2026: "Let's make sure this is a bigger event.
 * It needs to glow pink, be animated, and create a small announcement for everyone on the website when a mythic is hit").
 *
 * - Every page with the site header asks GET /api/recent?mythic=1 (one shared, cached server read) on load and every
 *   30 seconds while the tab is visible. The server answers only the newest REAL Mythic pull of the last 30 minutes:
 *   revealed, paid, not a Demo Opening, not reversed, not a test account. So the site never announces a pull that
 *   didn't happen, and nothing here awards or changes anything.
 * - Each pull is announced once per browser (localStorage), and only while it is under 10 minutes old.
 * - It waits while a pack opening is on screen (so it never covers or spoils anyone's reveal, the puller's included).
 * - A small neon pink card slides in with the card picture, "Mythic Pull!", the card and pack, and a See It button
 *   (the pack page). It closes by itself after 12 s (hover/focus pauses), or with the X / Escape.
 * - Reduced motion: no slide, glow pulse or sparkles; the card still shows.
 * Styles: public/site/css/cardbit-site-mythic-alert.css (prefix cbmy-). Loaded with the app nav (shell.server.ts).
 */
(function () {
  'use strict';
  if (window.CardbitMythicAlert) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const KEY = 'cardbit.mythicSeen', POLL_MS = 30000, MAX_AGE_MS = 10 * 60 * 1000, SHOW_MS = 12000;
  const safeImg = u => (typeof u === 'string' && /^(https:\/\/|\/(?!\/))/.test(u) ? u : '');
  const safeId = s => (typeof s === 'string' && /^[a-z0-9-]{1,60}$/i.test(s) ? s : '');
  const seen = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
  const markSeen = id => { try { localStorage.setItem(KEY, JSON.stringify([id, ...seen().filter(x => x !== id)].slice(0, 20))); } catch (e) { /* private mode */ } };
  // A pack opening (card decode or box cinematic) is playing: wait. The results screen doesn't count.
  // ripping() (cardbit-site-unlocks.js) adds the moment of the buy, and the results between packs of a back-to-back run.
  const opening = () => !!window.CardbitUnlocks?.ripping?.() || !!document.querySelector('.cb-gbx') || (!!document.querySelector('.cbd') && !document.querySelector('.cbd-summary.on'));
  let pending = null, shown = false, timer = 0;

  async function check() {
    if (document.hidden) return;
    try {
      const r = await fetch('/api/recent?mythic=1', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!r.ok) return;
      const m = (await r.json()).mythic;
      if (!m || !m.id || seen().includes(m.id)) return;
      const age = Date.now() - new Date(m.at).getTime();
      if (!(age >= -60000 && age < MAX_AGE_MS)) return;
      pending = m; tryShow();
    } catch (e) { /* next time */ }
  }
  function tryShow() {
    if (!pending || shown) return;
    if (opening() || document.hidden) { setTimeout(tryShow, 3000); return; }
    const m = pending; pending = null; markSeen(m.id); show(m);
  }

  function show(m) {
    shown = true;
    const img = safeImg(m.image), pack = safeId(m.packId);
    const where = [m.packName ? (/(pack|box)$/i.test(m.packName) ? 'from a ' : 'from ') + m.packName : '', m.set ? m.set + (m.number ? ' #' + m.number : '') : ''].filter(Boolean);
    const el = document.createElement('aside');
    el.className = 'cbmy' + (reduced() ? ' cbmy-still' : '');
    el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    el.innerHTML =
      '<div class="cbmy-glow" aria-hidden="true"></div>' +
      (img ? '<div class="cbmy-card"><img src="' + esc(img) + '" alt="" width="64" height="89" decoding="async"><i aria-hidden="true"></i></div>' : '') +
      '<div class="cbmy-body"><p class="cbmy-k"><img class="cbmy-gem" src="/site/img/tiers/mythic-v1.webp" alt="" width="18" height="18">Mythic Pull!</p>' +
      '<p class="cbmy-n">' + esc(m.name) + '</p>' +
      '<p class="cbmy-s">A collector just pulled it' + (where.length ? ' ' + esc(where[0]) : '') + '</p>' +
      (pack ? '<a class="cbmy-go" href="/packs/' + esc(pack) + '">See the Pack</a>' : '') + '</div>' +
      '<button type="button" class="cbmy-x" aria-label="Close">&times;</button>' +
      (reduced() ? '' : '<span class="cbmy-sparks" aria-hidden="true">' + '<b></b>'.repeat(10) + '</span>');
    document.body.append(el);
    requestAnimationFrame(() => el.classList.add('in'));
    const close = () => { if (!el.isConnected) return; clearTimeout(timer); el.classList.remove('in'); el.classList.add('out'); setTimeout(() => { el.remove(); shown = false; tryShow(); }, reduced() ? 0 : 450); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    const arm = () => { clearTimeout(timer); timer = setTimeout(close, SHOW_MS); };
    el.querySelector('.cbmy-x').addEventListener('click', close);
    el.addEventListener('mouseenter', () => clearTimeout(timer)); el.addEventListener('mouseleave', arm);
    el.addEventListener('focusin', () => clearTimeout(timer)); el.addEventListener('focusout', arm);
    document.addEventListener('keydown', onKey);
    arm();
  }

  window.CardbitMythicAlert = Object.freeze({ check, _show: show });
  const start = () => { check(); setInterval(check, POLL_MS); document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
