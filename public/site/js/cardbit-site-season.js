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

   Fireworks (Dec 23 2026, Trevor: "a banner change to have fireworks instead of the snow"): the same canvas, loop and
   rules, with window.cardbitSeason.fx === "fireworks" (dates in season.server.ts). Rockets climb from the bottom edge
   and burst high in the banner; the sparks of one ring share a color and are stroked as one path, so a burst costs six
   strokes however many sparks it has. Lite phones get one burst at a time with fewer sparks. Reduced motion: three still bursts. */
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
  const FW = window.cardbitSeason.fx === 'fireworks';
  // Cardbit colors only: cyan, aqua, ice, violet, rose.
  const HUES = [['#5fe9ff', '#e6fcff'], ['#2fd6c8', '#d9fff9'], ['#dff6ff', '#ffffff'], ['#a48bff', '#efe9ff'], ['#ff7fc0', '#ffe6f3']];
  let shells = [], bursts = [], nextShell = 0, hue = 0;
  const glow = {};
  function glowOf(color) { // soft bloom, drawn once per color
    if (glow[color]) return glow[color];
    const c = document.createElement('canvas'); c.width = c.height = 128; const d = c.getContext('2d'), r = d.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, color); r.addColorStop(.25, color + '66'); r.addColorStop(1, color + '00'); d.fillStyle = r; d.fillRect(0, 0, 128, 128); return (glow[color] = c);
  }
  function launch(big) {
    const phone = W < 700, x = phone ? rand(W * .06, W * .94) : Math.random() < .3 ? rand(W * .03, W * .36) : rand(W * .4, W * .97);
    // Desktop: most bursts go off to the right of the headline.
    shells.push({ x, y: H + 6, x0: x, vx: rand(-14, 14), ty: H * (phone ? rand(.1, .34) : rand(.12, .42)), t: 0, d: rand(.75, 1.05), big, hue: hue = (hue + 1 + (Math.random() * (HUES.length - 1) | 0)) % HUES.length });
  }
  // Closed form with drag, so a spark's tail is just the same curve a moment earlier.
  const K = 2.6, reach = (t) => (1 - Math.exp(-K * t)) / K, fall = (t) => H * .05 * t * t;
  function ringOf(n, speed, even) {
    const s = [], o = Math.random() * 6.3;
    for (let i = 0; i < n; i++) { const a = o + (i / n) * Math.PI * 2 + rand(-.06, .06), v = speed * (even ? rand(.9, 1) : Math.sqrt(rand(.12, 1))); s.push(Math.cos(a) * v, Math.sin(a) * v); }
    return s;
  }
  function burst(x, y, big, h, age) {
    // A burst reaches about a third (small) or half (big) of the banner's height to each side.
    const k = lite() ? .6 : 1, v = K * H * (big ? .5 : .36), h2 = (h + 1 + (Math.random() * (HUES.length - 1) | 0)) % HUES.length;
    bursts.push({ x, y, t: age || 0, life: big ? 1.9 : 1.5, big, h, parts: [[h, ringOf(Math.round((big ? 72 : 52) * k), v, Math.random() < .35)], [h2, ringOf(Math.round((big ? 30 : 20) * k), v * .48, true)]] });
  }
  function sparks(c, b, s, tail) {
    const k1 = reach(b.t), k0 = reach(Math.max(0, b.t - tail)), g1 = fall(b.t), g0 = fall(Math.max(0, b.t - tail));
    c.beginPath();
    for (let i = 0; i < s.length; i += 2) { c.moveTo(b.x + s[i] * k0, b.y + s[i + 1] * k0 + g0); c.lineTo(b.x + s[i] * k1, b.y + s[i + 1] * k1 + g1); }
    c.stroke();
  }
  function fireworksInto(c, dt, t) {
    if (dt) {
      nextShell -= dt;
      if (nextShell <= 0 && shells.length + bursts.length < (lite() ? 2 : 5)) {
        const big = Math.random() < .35; launch(big);
        if (!lite() && Math.random() < .3) launch(false); // now and then a pair
        nextShell = lite() ? rand(.7, 1.3) : rand(.4, 1);
      }
      for (const s of shells) { s.t += dt; if (s.t >= s.d) { burst(s.x, s.ty, s.big, s.hue); s.done = 1; } }
      shells = shells.filter((s) => !s.done);
      for (const b of bursts) b.t += dt;
      bursts = bursts.filter((b) => b.t < b.life);
    }
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    for (const s of shells) {
      const p = s.t / s.d, e = 1 - (1 - p) * (1 - p), y = H + 6 + (s.ty - H - 6) * e, e0 = Math.max(0, p - .1), y0 = H + 6 + (s.ty - H - 6) * (1 - (1 - e0) * (1 - e0));
      s.x = s.x0 + s.vx * p;
      c.globalAlpha = .75 * (1 - p * .5); c.strokeStyle = HUES[s.hue][1]; c.lineWidth = 1.6; c.beginPath(); c.moveTo(s.x0 + s.vx * e0, y0); c.lineTo(s.x, y); c.stroke();
    }
    for (const b of bursts) {
      const p = b.t / b.life, a = p < .45 ? 1 : Math.pow(1 - (p - .45) / .55, 1.4), tail = .3 * (1 - p * .6);
      if (b.t < .55) { const s = H * (b.big ? 1.5 : 1.05) * (.55 + b.t), q = 1 - b.t / .55; c.globalAlpha = .7 * q * q; c.drawImage(glowOf(HUES[b.h][0]), b.x - s / 2, b.y - s / 2, s, s); }
      for (const [h, s] of b.parts) {
        const [col, core] = HUES[h];
        c.strokeStyle = col; c.globalAlpha = a * .32; c.lineWidth = b.big ? 5 : 4; sparks(c, b, s, tail * .7); // soft halo
        c.globalAlpha = a * .9; c.lineWidth = b.big ? 2 : 1.7; sparks(c, b, s, tail);
        c.globalAlpha = a * (p > .5 ? .5 + .5 * Math.sin(t * 38 + b.x + h) : 1); c.strokeStyle = core; c.lineWidth = b.big ? 3 : 2.4; sparks(c, b, s, .012); // bright heads that twinkle out
      }
    }
    c.restore();
  }
  function stillFireworks() { // reduced motion: three bursts, no movement
    shells = []; bursts = [];
    [[.16, .24, 1, 0], [.86, .2, 1, 3], [.58, .12, 0, 2]].forEach(([x, y, big, h]) => burst(W * x, H * y, !!big, h, .62));
  }
  const paint = (c, dt, t) => (FW ? fireworksInto(c, dt, t) : flakesInto(c, dt, t));
  function size() {
    if (!canvas) return;
    const r = canvas.getBoundingClientRect(); if (!r.width) return;
    dpr = Math.min(lite() ? 1 : 2, window.devicePixelRatio || 1);
    W = r.width; H = r.height; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    if (FW) return;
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
    if (!canvas || motion.matches || !slide || !slide.contains(canvas)) return false; // only the active slide snows
    if (!hosted && g) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); }
    hosted = performance.now();
    if (Math.abs(w - W) > 1 || Math.abs(h - H) > 1) { W = w; H = h; if (!FW) { makeDrift(); const n = count(); while (flakes.length < n) flakes.push(seed({}, false)); flakes.length = n; } }
    c.save(); paint(c, Math.min(.067, dt), t); c.restore();
    return true;
  }
  function draw(dt, t) {
    if (!g || !W) return;
    if (hosted && performance.now() - hosted < 300) return; // the banner is painting the snow
    if (hosted) { hosted = 0; size(); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (FW && !dt) stillFireworks();
    paint(g, dt, t);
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
  window.CardbitSeasonFx = { id: window.cardbitSeason.id, refresh: attach, paintInto };
})();
