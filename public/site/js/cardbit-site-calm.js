/* Cardbit: hold animated BitBot idles still while a pack opens (speed pass, Dec 4 2026).
   Each animated idle icon (public/site/img/idles/*.svg) repaints on the main thread every frame, and the pack opening
   (cardbit-site-decode.js, root section.cbd) lowers its own graphics quality when the page is busy. While an opening is
   on the page, idle icons outside it (header, phone bar, chat, Live Pulls) show their still picture from
   window.CardbitRewardIcons, and switch back to the chosen idle when the opening closes. Nothing else changes. */
(() => {
  if (window.CardbitCalm) return;
  const IDLE = /\/site\/img\/idles\/([a-z0-9-]+)-(?:aura|play|hype)\.svg/;
  let paused = false, timer = 0;
  const still = id => (window.CardbitRewardIcons && window.CardbitRewardIcons[id]) || null;
  const hold = () => {
    document.querySelectorAll('img[src*="/site/img/idles/"]').forEach(im => {
      if (im.closest('.cbd')) return;
      const src = im.getAttribute('src') || '', m = IDLE.exec(src), s = m && still(m[1]);
      if (!s) return;
      im.dataset.cbIdleSrc = src; im.dataset.cbStill = s; im.setAttribute('src', s);
    });
  };
  const release = () => {
    document.querySelectorAll('img[data-cb-idle-src]').forEach(im => {
      // Only put the idle back if nothing else changed the picture meanwhile.
      if (im.getAttribute('src') === im.dataset.cbStill) im.setAttribute('src', im.dataset.cbIdleSrc);
      delete im.dataset.cbIdleSrc; delete im.dataset.cbStill;
    });
  };
  const check = () => {
    timer = 0;
    const on = !!document.querySelector('section.cbd');
    if (on) hold(); else if (paused) release();
    paused = on;
  };
  const soon = () => { if (!timer) timer = setTimeout(check, 200); };
  const start = () => new MutationObserver(soon).observe(document.body, { childList: true, subtree: true });
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
  /* Off-screen CSS animations wait (Dec 9 2026, Trevor: "mobile site still lags"). Safari kept running every looping CSS
     animation on the home page even far below the screen (Live Pulls sheens and glows, the giveaway prize glow, the
     Pull of the Week rays), and several of them repaint (background-position, filter, box-shadow), so the whole page
     was repainted and re-composited every frame while the banner played. Measured in the iOS Simulator. Now a page
     section, or the event bar, that is more than 150px off screen pauses its CSS animations, and they carry on from
     the same spot when it scrolls back. The pack opening (section.cbd) is never touched. */
  const OFF = 'cb-anim-off';
  if ('IntersectionObserver' in window) {
    const st = document.createElement('style');
    st.textContent = '.' + OFF + ',.' + OFF + ' *,.' + OFF + '::before,.' + OFF + '::after,.' + OFF + ' *::before,.' + OFF + ' *::after{animation-play-state:paused!important}';
    document.head.appendChild(st);
    const seen = new WeakSet();
    const io = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle(OFF, !e.isIntersecting)), { rootMargin: '150px 0px' });
    const scan = () => { document.querySelectorAll('#cardbit-store section, .cbe-bar').forEach(el => { if (seen.has(el) || el.matches('.cbd') || el.closest('.cbd')) return; seen.add(el); io.observe(el); }); };
    let st2 = 0; const soonScan = () => { if (!st2) st2 = setTimeout(() => { st2 = 0; scan(); }, 300); };
    const go = () => { scan(); new MutationObserver(soonScan).observe(document.body, { childList: true, subtree: true }); };
    if (document.body) go(); else document.addEventListener('DOMContentLoaded', go, { once: true });
  }
  /* Hold still while scrolling (Dec 16 2026, Trevor, iPhone: "scrolling through the website feels like low FPS ... not as
     smooth as the Mac"). iOS Simulator, live site: home ~22 fps and /packs ~19 fps while scrolling, a plain page 60 fps.
     The on-screen looping effects (Mythic foil sweeps and glows, giveaway prize float, live dot, event bar shimmer) and
     the canvases kept repainting every frame under the finger. On touch screens, while the page is moving, html gets
     cb-scrolling: CSS animations outside a pack opening pause where they are, canvases slow to ~15 fps
     (cardbit-site-stage.js frameGate), and everything carries on ~200 ms after the scroll stops. Mouse/trackpad unchanged. */
  try {
    if (window.matchMedia && matchMedia('(pointer: coarse)').matches) {
      const html = document.documentElement, SC = 'cb-scrolling';
      /* Trevor 5:23 PM: CSS animations freezing mid-scroll "looks bad and unintentional", so everything that moves (prize
         float, Live Pulls ping, sparkles, hero) keeps running. Only the expensive light passes change while the page moves:
         the shine/foil sweeps fade out over 0.3 s and fade back in after the scroll, and the glowing frames hold their glow
         (no pulsing) until it stops. iPhone Simulator: those layers were most of the scroll cost (Composite ~22 s/min). */
      const sweeps = [
        '#cardbit-store .cb-tier-glow[style*="ff2bd6" i] .cb-mini-scan::before',
        '#cardbit-store .cbx-lp li.cbx-r5:not(.cbx-new) .cb-mini-scan::before',
        '#cardbit-store .cbx-bht-item.cbx-r5 .cbx-bht-pic::before',
        '#cardbit-store :is(.cbx-lp .cb-mini-scan,.cbx-bht-pic).cbg-on::after',
        '#cardbit-store .cbx-hit-card::after',
        '#cardbit-store .cb-odds-grid .cb-odds-link[title="Mythic"]::after',
        '#cardbit-store .cbh-invasion::before',
        '#cardbit-store .cbi-bar::after',
        '#cardbit-store .cb-pack-tile .cb-shelf-wrapper i::after',
      ];
      const glows = [
        '#cardbit-store .cb-tier-glow[style*="ff2bd6" i] .cb-mini-scan',
        '#cardbit-store .cbx-lp li.cbx-r5 .cb-feed-card',
        '#cardbit-store .cbx-badge.is-mythic',
        '#cardbit-store .cb-odds-grid .cb-odds-link[title="Mythic"]',
        '#cardbit-store .cb-topchase-art .cb-scan-face',
      ];
      const on = sel => sel.map(x => 'html.' + SC + ' ' + x).join(',');
      const st3 = document.createElement('style');
      st3.textContent = sweeps.join(',') + '{transition:opacity .3s ease}' +
        on(sweeps) + '{opacity:0!important;animation-play-state:paused!important}' +
        on(glows) + '{animation-play-state:paused!important}';
      document.head.appendChild(st3);
      let t3 = 0;
      const end = () => { t3 = 0; html.classList.remove(SC); };
      addEventListener('scroll', () => { if (!t3) html.classList.add(SC); else clearTimeout(t3); t3 = setTimeout(end, 200); }, { passive: true });
    }
  } catch (e) { /* no matchMedia: unchanged */ }
  /* Frame counter for checking a real phone (Dec 10 2026): open any page with ?fpsdebug=1 (?fpsdebug=0 hides it again;
     remembered for this tab). Shows the page's frame rate over the last second, the slowest frame, and the banner's
     phone pace (60 or 30). Nothing is sent anywhere. */
  try {
    const q = new URLSearchParams(location.search).get('fpsdebug');
    if (q === '1') sessionStorage.setItem('cbFps', '1'); else if (q === '0') sessionStorage.removeItem('cbFps');
    if (sessionStorage.getItem('cbFps') === '1') {
      const box = document.createElement('div');
      box.setAttribute('aria-hidden', 'true');
      box.style.cssText = 'position:fixed;left:6px;bottom:calc(env(safe-area-inset-bottom) + 90px);z-index:2147483647;font:600 11px/1.3 ui-monospace,Menlo,monospace;color:#fff;background:#000c;padding:4px 6px;border-radius:6px;pointer-events:none;white-space:pre';
      const add = () => document.body.appendChild(box); if (document.body) add(); else document.addEventListener('DOMContentLoaded', add, { once: true });
      let n = 0, worst = 0, prev = 0, t0 = performance.now();
      const tick = now => { if (prev) { worst = Math.max(worst, now - prev); n++; } prev = now;
        if (now - t0 >= 1000) { const S = window.CardbitStage; box.textContent = Math.round(n * 1000 / (now - t0)) + ' fps  slowest ' + Math.round(worst) + ' ms\n' + (S ? (S.lite ? 'phone mode' : 'full mode') + (S.lite && S.pace ? '  banner ' + S.pace.rate : '') : ''); n = 0; worst = 0; t0 = now; }
        requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }
  } catch (e) { /* storage blocked: no counter */ }
  window.CardbitCalm = { check };
})();
