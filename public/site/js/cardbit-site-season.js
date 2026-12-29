/* Seasonal theme (Dec 5 2026, Trevor: "Snow-themed site"): gentle snowfall over the home page banners.
   Loaded only while the seasonal theme is on (window.cardbitSeason, app/site/core/season.server.ts); the staff
   Winter Theme switch turns it off. The Winter Scarf frame and winter emotes live in cardbit-site-pass.js and
   cardbit-site-emotes.js.

   - One small 2D canvas per banner slide, between the scene and the text (z-index 1), pointer-events none.
   - Draws only the active slide, only while the banner is on screen and the tab is visible.
   - Flakes are a pre-rendered soft dot drawn with drawImage (no shadowBlur), so Safari stays cheap.
   - Safari lite mode (?fx=lite, CardbitStage.lite): half the flakes, 1x canvas, and it draws on the same frames as the
     banner (CardbitStage.frameGate: 60 fps, or an even 30 when the phone can't keep up).
   - Reduced motion: a still dusting of snow, redrawn only when the slide changes.

   Fireworks (Dec 23 2026, Trevor: "a banner change to have fireworks instead of the snow", then "it also needs to be
   behind everything"): with window.cardbitSeason.fx === "fireworks" (dates in season.server.ts) there is no snow and no
   layer over the banner. The banner calls paintSky() after its own sky and before its packs and characters. The bursts
   are filmed footage made in ChatGPT, cut into sprite sheets (img/events/firework-*.webp) and added as light.
   Phones hold two sheets and at most two bursts; desktop four and four. Reduced motion: three still bursts. */
(() => {
  if (!window.cardbitSeason || window.CardbitSeasonFx) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  window.CardbitHeroStill = window.CardbitHeroStill || (() => {
      /* Still hero banners on touch phones (Trevor, Dec 16 2026: "I don't necessarily want to get rid of the animated hero
         banners, but we may need a still option"). Trevor 5:00 PM: the still banner "looks bad", so phones animate again;
           the still version (finished frame, no snowfall) is only a test switch now;
         ?hero=still (remembered in this browser) / ?hero=live. */
      let still = false;
      try { const q = new URLSearchParams(location.search).get('hero'); if (q === 'still') localStorage.setItem('cbHeroStill', '1'); else if (q === 'live') localStorage.removeItem('cbHeroStill'); localStorage.removeItem('cbHeroLive'); still = localStorage.getItem('cbHeroStill') === '1'; } catch (e) {}
      return () => still;
    })();
  const calm = () => motion.matches || window.CardbitHeroStill();
  const lite = () => !!(window.CardbitStage && window.CardbitStage.lite);
  const css = document.createElement('style');
  css.textContent = '.cbs-snow{position:absolute;inset:0;width:100%;height:100%;z-index:1;pointer-events:none;display:block}';
  document.head.append(css);

  // Soft flake sprite (white core, icy edge).
  const sprite = document.createElement('canvas'); sprite.width = sprite.height = 32;
  { const g = sprite.getContext('2d'); const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.45, 'rgba(244,251,255,.85)'); r.addColorStop(1, 'rgba(200,232,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 32, 32); }
  // Crystal sprite for the nearest flakes, so they read as snow and not as the nebula's stars.
  const crystal = document.createElement('canvas'); crystal.width = crystal.height = 48;
  { const g = crystal.getContext('2d'); g.translate(24, 24); g.strokeStyle = 'rgba(244,251,255,.95)'; g.lineCap = 'round';
    for (let i = 0; i < 6; i++) { g.rotate(Math.PI / 3); g.lineWidth = 3.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -19); g.stroke();
      g.lineWidth = 2.2; g.beginPath(); g.moveTo(-6, -13); g.lineTo(0, -8); g.lineTo(6, -13); g.stroke(); }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 3.5, 0, Math.PI * 2); g.fill(); }

  let flakes = [], W = 0, H = 0, dpr = 1, canvas = null, g = null, raf = 0, last = 0, visible = true, box = null;
  const rand = (a, b) => a + Math.random() * (b - a);
  function seed(f, top) {
    const z = Math.random(); // depth: 0 far, 1 near
    f.z = z; f.r = 1 + z * z * 3.6; f.vy = 14 + z * 46; f.cr = z > .86; f.rot = rand(0, 6.3); f.spin = rand(-.8, .8); f.sway = rand(6, 22) * (0.4 + z); f.ph = rand(0, Math.PI * 2); f.fq = rand(.3, .9);
    f.a = .35 + z * .6; f.x = rand(-20, W + 20); f.y = top ? rand(-H * .2, -4) : rand(0, H);
    return f;
  }
  function count() { const n = Math.min(200, Math.round((W * H) / 5200)); return lite() ? Math.round(n / 2) : n; }
  let drift = null;
  function makeDrift() {
    const h = Math.round(Math.min(26, H * .07) * dpr), w = Math.round(W * dpr);
    if (!h || !w) { drift = null; return; }
    drift = document.createElement('canvas'); drift.width = w; drift.height = h;
    const d = drift.getContext('2d'), grad = d.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(244,251,255,0)'); grad.addColorStop(.55, 'rgba(232,246,255,.38)'); grad.addColorStop(1, 'rgba(244,251,255,.6)');
    d.fillStyle = grad; d.beginPath(); d.moveTo(0, h);
    for (let x = 0; x <= w; x += 8 * dpr) d.lineTo(x, h * (.35 + .3 * Math.sin(x / (90 * dpr)) * Math.sin(x / (37 * dpr) + 1)));
    d.lineTo(w, h); d.closePath(); d.fill();
  }
  /* ---- Fireworks ---- */
  // Staff preview (Dec 23 2026): a device that opened the /new-year preview shows the fireworks early.
  const FW = window.cardbitSeason.fx === 'fireworks' || /(?:^|;\s*)cb_ny=[0-6]/.test(document.cookie);
  /* Each sheet is one filmed burst (its light is the alpha, so black is clear on the see-through phone canvas): COLS x ROWS frames, sampled closer together at the start (EASE) where the
     burst moves fastest. Two neighboring frames are blended, so 30 frames play smoothly at any frame rate. */
  const SHEETS = ['violet', 'gold', 'cyan', 'ice'], COLS = 6, ROWS = 5, FRAMES = COLS * ROWS, EASE = 1.6, LIFE = 2.8;
  const sheets = [];
  let bursts = [], loaded = 0, nextBurst = .2, turn = 0, side = 0, stillFor = null;
  // The footage (about 740 KB on desktop, 260 KB on phones) waits until the page itself has loaded, so a first visit gets
  // its packs and pictures first (Dec 29 2026). The banner's sky is dark until then.
  let mayLoad = document.readyState === 'complete';
  if (FW && !mayLoad) {
    const go = () => { if (mayLoad) return; mayLoad = true; if (calm()) loadSheets(); };
    window.addEventListener('load', go, { once: true });
    setTimeout(go, 6000); // a slow outside script can hold "load" back
  }
  function loadSheets() { // phones hold two smaller sheets (-m), desktop four
    if (!mayLoad) return;
    const n = lite() ? 2 : SHEETS.length;
    for (let i = sheets.length; i < n; i++) {
      const im = new Image(); im.decoding = 'async'; im.onload = () => { if (calm() && ++loaded === n) document.dispatchEvent(new Event('cardbit:sky')); }; im.src = `/site/img/events/firework-${SHEETS[i]}${lite() ? '-m' : ''}.webp?v=3`; sheets.push(im);
    }
  }
  const ready = (im) => im && im.complete && im.naturalWidth > 0;
  function addBurst(w, h, age) {
    const phone = w < 700, kind = turn++ % sheets.length;
    side = (side + 1) % 3; // left, right, middle: neighbors never pile up in one spot
    const lane = [rand(.04, .3), rand(.72, .97), rand(.36, .66)][side];
    bursts.push({ kind, x: w * lane, y: h * (phone ? rand(.24, .46) : rand(.2, .44)), s: h * (phone ? rand(.85, 1.2) : rand(.95, 1.35)), t: age || 0, flip: Math.random() < .5 ? -1 : 1, rot: rand(-.35, .35) });
  }
  function drawBurst(c, b) {
    const im = sheets[b.kind]; if (!ready(im)) return;
    const f = Math.pow(Math.min(1, b.t / LIFE), 1 / EASE) * (FRAMES - 1), i = Math.floor(f), k = f - i, fw = im.naturalWidth / COLS, fh = im.naturalHeight / ROWS;
    c.save(); c.translate(b.x, b.y); c.rotate(b.rot); c.scale(b.flip, 1);
    for (const [n, a] of [[i, 1 - k], [i + 1, k]]) {
      if (a < .02 || n >= FRAMES) continue;
      c.globalAlpha = a; c.drawImage(im, (n % COLS) * fw, Math.floor(n / COLS) * fh, fw, fh, -b.s / 2, -b.s / 2, b.s, b.s);
    }
    c.restore();
  }
  /* Called by the banner (cardbit-hero-scenes.js) after its sky and before its packs and characters, so the fireworks
     are behind everything. Only the active slide gets them. */
  function paintSky(c, slide, w, h, dt) {
    if (!FW || !slide || !slide.classList.contains('is-active')) return false;
    loadSheets();
    if (!sheets.length) return true; // the page is still loading
    if (calm()) { // reduced motion: the same three open bursts, never moving
      const key = `${Math.round(w)}x${Math.round(h)}`;
      if (stillFor !== key) { stillFor = key; bursts = [[.14, .3, 1, 0], [.88, .24, .9, 1], [.55, .16, .6, 2]].map(([x, y, s, kind]) => ({ kind: kind % sheets.length, x: w * x, y: h * y, s: h * s, t: .7, flip: 1, rot: 0 })); }
    } else {
      if (stillFor) { stillFor = null; bursts = []; }
      const step = Math.min(.067, dt || 0);
      nextBurst -= step;
      if (nextBurst <= 0 && bursts.length < (lite() ? 2 : 4) && sheets.some(ready)) { addBurst(w, h); nextBurst = lite() ? rand(1.1, 1.7) : rand(.55, 1.15); }
      for (const b of bursts) b.t += step;
      bursts = bursts.filter((b) => b.t < LIFE);
    }
    c.save(); c.globalCompositeOperation = 'lighter';
    for (const b of bursts) drawBurst(c, b);
    c.restore();
    return true;
  }
  function size() {
    if (!canvas) return;
    const r = canvas.getBoundingClientRect(); if (!r.width) return;
    dpr = Math.min(lite() ? 1 : 2, window.devicePixelRatio || 1);
    W = r.width; H = r.height; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    makeDrift(); const n = count();
    while (flakes.length < n) flakes.push(seed({}, false));
    flakes.length = n;
  }
  /* Phones (Dec 10 2026): in lite mode the banner paints the snow into its own canvas as the last step of each frame
     (paintInto), so the page doesn't upload and composite a second full-banner canvas every frame. While that happens
     this file's own snow canvas stays empty and its loop idles. */
  let hosted = 0;
  function flakesInto(c, dt, t) {
    for (const f of flakes) {
      if (dt) { f.y += f.vy * dt; f.x += Math.sin(t * f.fq + f.ph) * f.sway * dt; f.rot += f.spin * dt; if (f.y > H + 8) seed(f, true); }
      c.globalAlpha = f.a;
      if (f.cr) { const s = f.r * 4.2; c.save(); c.translate(f.x, f.y); c.rotate(f.rot); c.drawImage(crystal, -s / 2, -s / 2, s, s); c.restore(); }
      else { const s = f.r * 2.6; c.drawImage(sprite, f.x - s / 2, f.y - s / 2, s, s); }
    }
    c.globalAlpha = 1;
    if (drift) c.drawImage(drift, 0, H - drift.height / dpr, W, drift.height / dpr);
  }
  function paintInto(c, slide, w, h, dt, t) {
    if (FW || !canvas || motion.matches || !slide || !slide.contains(canvas)) return false; // only the active slide snows
    if (!hosted && g) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); }
    hosted = performance.now();
    if (Math.abs(w - W) > 1 || Math.abs(h - H) > 1) { W = w; H = h; makeDrift(); const n = count(); while (flakes.length < n) flakes.push(seed({}, false)); flakes.length = n; }
    c.save(); flakesInto(c, Math.min(.067, dt), t); c.restore();
    return true;
  }
  function draw(dt, t) {
    if (!g || !W) return;
    if (hosted && performance.now() - hosted < 300) return; // the banner is painting the snow
    if (hosted) { hosted = 0; size(); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    flakesInto(g, dt, t);
  }
  function frame(now) {
    raf = 0; if (!canvas || !visible || document.hidden || calm()) return;
    const gate = window.CardbitStage && window.CardbitStage.frameGate; // lite: same frames as the banner (cardbit-site-stage.js)
    if (gate && !gate(now)) { raf = requestAnimationFrame(frame); return; }
    // A window over the page (chat on phones/tablets, sign-in, free pack spin...) pauses the snow (Dec 14 2026 lag).
    if (window.CardbitPageCovered && window.CardbitPageCovered()) { last = now; raf = requestAnimationFrame(frame); return; }
    const dt = last ? Math.min(.05, (now - last) / 1000) : 1 / 60; last = now;
    draw(dt, now / 1000); raf = requestAnimationFrame(frame);
  }
  function run() {
    if (raf) cancelAnimationFrame(raf); raf = 0; last = 0;
    if (!canvas) return;
    if (calm()) { draw(0, 0); return; } // still dusting (reduced motion, or still banners on phones)
    if (visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  // Point the snow at the active slide's canvas (slides change by swipe, arrows or autoplay).
  function attach() {
    if (FW) return; // fireworks have no layer of their own: the banner paints them into its sky
    const slide = box && box.querySelector('.cbh-slide.is-active');
    if (!slide) return;
    let c = slide.querySelector(':scope > canvas.cbs-snow');
    if (!c) { c = document.createElement('canvas'); c.className = 'cbs-snow'; c.setAttribute('aria-hidden', 'true'); slide.insertBefore(c, slide.querySelector('.cbh-inner')); }
    if (c === canvas) return;
    if (canvas && g) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); }
    canvas = c; g = c.getContext('2d'); size(); run();
  }
  function watch(hero) {
    if (box === hero) return; box = hero;
    new MutationObserver(attach).observe(hero, { subtree: true, attributes: true, attributeFilter: ['class'] });
    new ResizeObserver(() => { size(); if (calm()) draw(0, 0); }).observe(hero);
    new IntersectionObserver((e) => { visible = e[0].isIntersecting; run(); }).observe(hero);
    attach();
  }
  function find() { if (box && box.isConnected) return; canvas = null; const t = document.querySelector('.cbh-track'); if (t) watch(t.parentElement || t); }
  new MutationObserver(find).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('visibilitychange', run);
  (motion.addEventListener ? motion.addEventListener('change', run) : motion.addListener(run));
  find();
  window.CardbitSeasonFx = { id: window.cardbitSeason.id, refresh: attach, paintInto, paintSky };
  if (FW && calm()) loadSheets(); // a still banner may already be drawn: it draws once more when the footage is in
})();
