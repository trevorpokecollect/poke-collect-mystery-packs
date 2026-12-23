/* New Year Countdown banner (Trevor, Dec 23 2026: "make the countdown banner more animated ... optimized for mobile, and
   is light weight"). Latch pulls out today's rocket, plants it, snaps a spark onto the fuse, ducks, and cheers while it
   bursts in the sky behind the headline. One canvas for the whole banner. Fireworks are the filmed sprite sheets the home
   banner already uses, the rocket is the one on today's tile, so the banner itself only adds this file and the Latch rig.
   Rig traces are copied from cardbit-holiday-hero.js so the Holiday page stays untouched.
   Kept light: Latch's parts are cut out once at screen size (no clips or blurs per frame), glows are one small stamp,
   phones load two smaller sheets (the home banner's) and drop to 30 frames a second if drawing runs slow, and nothing runs off screen, in a hidden
   tab, or under the launch reveal. Reduced motion draws one still.
   Mount: <section class="ny-hero" data-ny-hero='{"rig":url,"rocket":url,"label":"3","sheets":[...],"finale":false}'>
   with a .ny-stage box inside that says where Latch stands. Decorative only; it never grants anything. */
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, t) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
  const backOut = t => { t = clamp(t); const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
  const hop = (t, t0, d, h) => (t > t0 && t < t0 + d) ? h * 4 * ((t - t0) / d) * (1 - (t - t0) / d) : 0;
  const image = url => new Promise(res => { if (!url) return res(null); const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => res(null); im.src = url; });
  const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };

  function Spring(v, k, z) { return { v, t: v, vel: 0, k, z, step(dt) { const c = 2 * this.z * Math.sqrt(this.k), n = Math.max(1, Math.ceil(dt * 120)), h = dt / n; for (let i = 0; i < n; i++) { this.vel += (-this.k * (this.v - this.t) - c * this.vel) * h; this.v += this.vel * h; } }, snap(x) { this.v = this.t = x; this.vel = 0; } }; }

  /* ---------- Latch rig (520 x 576 space, side 0 = screen left, side 1 mirrored) ---------- */
  const traces = {
    shell: 'M130 140 Q130 92 166 83 Q177 79 190 79 L331 67 Q338 67 338 77 L337 113 L381 112 Q394 112 394 126 L394 372 Q395 415 368 431 Q358 438 345 438 L179 438 Q149 437 139 416 Q129 402 129 379 Z',
    tile: 'M354 55 L392 54 Q395 56 395 62 L395 92 Q395 99 391 100 L356 100 Q352 100 352 96 L353 58 Z',
    leg: 'M155 431 L225 433 L206 506 L133 505 Q132 492 139 474 Z',
    shoe: 'M128 496 Q135 493 148 494 L191 495 Q199 495 204 501 L211 507 L216 532 L217 539 Q199 545 173 544 L107 542 Q106 540 107 528 L112 516 L116 502 Z',
    upper: 'M127 237 L111 237 Q103 238 98 245 L80 261 L79 273 L86 282 L75 301 L93 316 L109 303 L116 309 L129 302 Z',
    lower: 'M61 300 Q70 300 84 305 L104 317 Q108 324 108 338 L108 366 Q108 376 101 384 L87 389 L44 391 L30 389 Q26 383 28 372 L33 348 L45 322 Q51 308 61 300 Z',
    jawA: 'M49 380 Q57 376 70 376 L72 411 Q57 413 54 421 Q54 431 63 433 L77 438 L78 458 Q77 464 70 463 Q49 460 41 451 Q29 442 29 429 Q29 414 33 398 Q38 385 49 380 Z',
    jawB: 'M72 376 Q97 375 106 388 Q116 400 114 415 L113 427 Q111 433 101 432 L96 431 Q93 430 92 419 Q86 411 73 412 Z'
  };
  // Crop box of each part in rig space, so a cut part is no bigger than it has to be.
  const BOX = { shell: [126, 63, 272, 379], tile: [348, 50, 51, 54], leg: [130, 428, 98, 80], shoe: [102, 490, 118, 58], upper: [72, 233, 60, 86], lower: [22, 296, 90, 98], jawA: [25, 372, 57, 95], jawB: [68, 372, 52, 65] };
  const BASE = [112, 264], ELBOW = [86, 310], WRIST = [68, 380], REST = [68, 380, 0, 0];
  const UPPER = Math.hypot(ELBOW[0] - BASE[0], ELBOW[1] - BASE[1]), LOWER = Math.hypot(WRIST[0] - ELBOW[0], WRIST[1] - ELBOW[1]);
  const EYES = [[[173, 182], [240, 194], [240, 212], [173, 205]], [[282, 193], [352, 171], [352, 205], [282, 214]]];

  // Cut every part once, at the size it is drawn, plus a bright copy that the bursts light up.
  function cutRig(img, px) { // px = canvas pixels per rig unit
    const out = {};
    for (const k in BOX) {
      const [x, y, w, h] = BOX[k], c = sheet(w * px, h * px), g = c.getContext('2d');
      g.scale(px, px); g.translate(-x, -y);
      g.save(); g.clip(new Path2D(traces[k])); g.drawImage(img, 0, 0, 520, 576); g.restore();
      if (k === 'shell') { // cover the drawn-on face so the live one can move
        const gr = g.createLinearGradient(150, 0, 370, 0); gr.addColorStop(0, '#303237'); gr.addColorStop(1, '#25272b');
        g.filter = 'blur(3px)'; g.fillStyle = gr; g.beginPath(); g.roundRect(158, 156, 208, 102, 22); g.fill(); g.filter = 'none';
      }
      const lit = sheet(c.width, c.height), l = lit.getContext('2d');
      l.drawImage(c, 0, 0); l.globalCompositeOperation = 'source-atop'; l.fillStyle = '#d9fbff'; l.fillRect(0, 0, lit.width, lit.height);
      out[k] = { c, lit, x, y, w, h };
    }
    return out;
  }
  function solve(goal) {
    const dx = goal[0] - BASE[0], dy = goal[1] - BASE[1], d = clamp(Math.hypot(dx, dy), Math.abs(UPPER - LOWER) + .2, UPPER + LOWER - .2);
    const dir = Math.atan2(dy, dx), an = dir + Math.acos(clamp((UPPER * UPPER + d * d - LOWER * LOWER) / (2 * UPPER * d), -1, 1));
    const el = [BASE[0] + Math.cos(an) * UPPER, BASE[1] + Math.sin(an) * UPPER], wr = [BASE[0] + Math.cos(dir) * d, BASE[1] + Math.sin(dir) * d];
    return { el, wr, wa: goal[2], op: goal[3], ua: an - Math.atan2(ELBOW[1] - BASE[1], ELBOW[0] - BASE[0]), la: Math.atan2(wr[1] - el[1], wr[0] - el[0]) - Math.atan2(WRIST[1] - ELBOW[1], WRIST[0] - ELBOW[0]) };
  }
  function face(g, f) {
    g.save(); g.translate(f.look * 12, f.lookY * 8); g.fillStyle = g.strokeStyle = '#f5faff'; g.lineCap = 'round';
    for (const q of EYES) {
      const cx = (q[0][0] + q[1][0]) / 2, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
      g.beginPath();
      if (f.wow) { g.ellipse(cx, cy, 20, 24 * Math.max(.1, f.open), 0, 0, TAU); g.fill(); }
      else if (f.shut) { const s = q === EYES[0] ? 1 : -1; g.lineWidth = 10; g.moveTo(cx - 18 * s, cy - 15); g.lineTo(cx + 16 * s, cy); g.lineTo(cx - 18 * s, cy + 15); g.stroke(); }
      else if (f.happy) { g.lineWidth = 11; g.moveTo(q[0][0] + 6, cy + 9); g.quadraticCurveTo(cx, cy - 18, q[1][0] - 6, cy + 9); g.stroke(); }
      else { g.save(); g.translate(cx, cy); g.scale(1, Math.max(.07, f.open * (1 - f.squint * .5))); g.translate(-cx, -cy); q.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.restore(); g.fill(); }
    }
    g.beginPath();
    if (f.wow) { g.ellipse(287, 236, 10, 13, 0, 0, TAU); g.fill(); }
    else if (f.shut) { g.lineWidth = 4.5; g.moveTo(262, 238); g.lineTo(272, 232); g.lineTo(282, 240); g.lineTo(292, 232); g.lineTo(302, 239); g.stroke(); }
    else { const m = f.grin; g.moveTo(256, 226); g.quadraticCurveTo(286, 226 + 32 * m, 316, 222); g.quadraticCurveTo(286, 230 + 7 * m, 256, 226); g.fill(); }
    g.restore();
  }
  function drawLatch(g, rig, p, light, held) {
    const s = p.h / 500;
    g.save(); g.translate(p.x, p.floor - p.lift); g.scale(s / Math.sqrt(p.sq), s * p.sq); g.translate(-260, -540);
    const a0 = g.globalAlpha;
    const part = k => { const r = rig[k]; g.drawImage(r.c, r.x, r.y, r.w, r.h); if (light > .02) { g.globalAlpha = a0 * light; g.drawImage(r.lit, r.x, r.y, r.w, r.h); g.globalAlpha = a0; } };
    const mirrored = (side, fn) => { g.save(); if (side) { g.translate(520, 0); g.scale(-1, 1); } fn(); g.restore(); };
    const place = (k, from, at, a) => { g.save(); g.translate(at[0], at[1]); g.rotate(a); g.translate(-from[0], -from[1]); part(k); g.restore(); };
    for (let side = 0; side < 2; side++) mirrored(side, () => { part('leg'); part('shoe'); });
    g.translate(260, 430); g.rotate(p.lean); g.translate(-260, -430 - p.bob);
    p.arm.forEach((a, side) => mirrored(side, () => place('upper', BASE, BASE, a.ua)));
    part('shell');
    g.save(); g.translate(373, 100); g.rotate(p.tileR); g.translate(-373, -100 - p.tileY); part('tile'); g.restore();
    face(g, p.face);
    p.arm.forEach((a, side) => mirrored(side, () => {
      g.fillStyle = '#2c323a'; g.beginPath(); g.arc(a.el[0], a.el[1], 12, 0, TAU); g.fill();
      place('lower', ELBOW, a.el, a.la);
      const claw = fn => { g.save(); g.translate(a.wr[0], a.wr[1]); g.rotate(a.wa); g.translate(-68, -380); fn(); g.restore(); };
      claw(() => { g.fillStyle = '#24292c'; g.beginPath(); g.ellipse(68, 383, 28, 14, 0, 0, TAU); g.fill(); });
      if (held && side === 0) { const c = Math.cos(a.wa), n = Math.sin(a.wa); g.save(); g.translate(a.wr[0] + 18 * c - 52 * n, a.wr[1] + 18 * n + 52 * c); g.rotate(-p.lean); held(g, 1 / s); g.restore(); }
      claw(() => { place('jawA', [68, 380], [68, 380], a.op); place('jawB', [72, 380], [72, 380], -a.op); });
    }));
    g.restore();
  }
  // A rig point on screen, following lean, squash and hops.
  function toScreen(p, x, y) { const s = p.h / 500, c = Math.cos(p.lean), n = Math.sin(p.lean); x -= 260; y -= 430 + p.bob; return [p.x + (x * c - y * n) * s / Math.sqrt(p.sq), p.floor - p.lift + (x * n + y * c - 110) * s * p.sq]; }

  function Latch() {
    const sq = Spring(1, 320, .28), lean = Spring(0, 150, .42), tileY = Spring(0, 420, .14), tileR = Spring(0, 320, .13), look = Spring(0, 140, .72), lookY = Spring(0, 140, .72);
    const arm = [0, 1].map(() => [Spring(68, 160, .5), Spring(380, 160, .5), Spring(0, 160, .6), Spring(0, 260, .55)]);
    const all = [sq, lean, tileY, tileR, look, lookY, ...arm.flat()];
    const L = { sq, lean, look, lookY, tileY, tileR, lift: 0, last: null, face: { wow: 0, happy: 0, shut: 0, squint: 0, grin: .3 } };
    let nextBlink = 1.4, blink = -9, pl = 0, pLean = 0;
    L.reset = () => { arm.forEach(a => a.forEach((s, i) => s.snap(REST[i]))); sq.snap(1); [lean, tileY, tileR, look, lookY].forEach(s => s.snap(0)); L.lift = pl = pLean = 0; };
    L.arms = (l, r, k = 160) => [l, r].forEach((goal, i) => arm[i].forEach((s, j) => { s.t = goal[j]; if (j < 3) s.k = k; }));
    L.update = (dt, T) => {
      if (T > nextBlink) { blink = T; nextBlink = T + 2.2 + Math.random() * 2.6; }
      const b = T - blink; L.open = b >= 0 && b < .13 ? Math.max(.06, Math.abs(b - .065) / .065) : 1;
      if (pl > 1 && L.lift <= .01) { sq.vel -= 2.6; tileY.vel -= 60; } else if (pl <= .01 && L.lift > .01) sq.vel += 1.6;
      pl = L.lift;
      tileR.vel -= clamp((lean.v - pLean) / Math.max(dt, 1e-3), -12, 12) * dt * 30; pLean = lean.v;
      all.forEach(s => s.step(dt)); tileY.v = clamp(tileY.v, -26, 30); tileR.v = clamp(tileR.v, -.6, .6);
    };
    L.pose = (x, floor, h, T) => L.last = { x, floor, h, lift: L.lift, lean: lean.v, bob: 2.4 * Math.sin(T * 2.3), sq: sq.v * (1 + .012 * Math.sin(T * 2.3)), tileY: tileY.v, tileR: tileR.v,
      arm: arm.map(a => solve(a.map(s => s.v))), face: { ...L.face, open: L.open, look: look.v, lookY: lookY.v } };
    // The jaw opening, where things are held.
    L.claw = side => { const a = L.last.arm[side], c = Math.cos(a.wa), n = Math.sin(a.wa), x = a.wr[0] + 18 * c - 52 * n; return toScreen(L.last, side ? 520 - x : x, a.wr[1] + 18 * n + 52 * c); };
    return L;
  }

  /* ---------- light stamps ---------- */
  const stamps = {};
  function stamp(color) { // one 64px soft dot per colour, stretched to any size
    if (!stamps[color]) { const c = sheet(64, 64), g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32), rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)).join(','); r.addColorStop(0, `rgba(${rgb},1)`); r.addColorStop(.35, `rgba(${rgb},.38)`); r.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = r; g.fillRect(0, 0, 64, 64); stamps[color] = c; }
    return stamps[color];
  }
  const glow = (g, x, y, r, color, a) => { if (a > .01 && r > 0) { g.globalAlpha = clamp(a); g.drawImage(stamp(color), x - r, y - r, r * 2, r * 2); g.globalAlpha = 1; } };

  /* ---------- the scene ---------- */
  // Arm goals [wristX, wristY, clawAngle, jawOpen]
  const BEHIND = [118, 372, -.5, .3], SHOW = [2, 236, 1.45, .04], PLANT = [16, 352, 1.05, .04], LET_GO = [48, 330, .8, .5], AIM = [58, 352, .35, .55], SNAP = [44, 362, .55, -.06],
    COVER = [176, 236, -2.2, .1], CHEER = [44, 158, 2.5, .4], EASY = [84, 374, -.15, .1];
  const T_PULL = .35, T_SHOW = .75, T_PLANT = 1.65, T_DROP = 2.05, T_AIM = 2.4, T_SNAP = 2.85, T_LIT = 3.0, T_GO = 3.95, T_BOOM = 4.75, T_CALM = 7.2, CYCLE = 8.4;
  const LIFE = 2.8, FRAMES = 30;

  function scene(art, opts, lite) {
    const L = Latch(), P = [], B = [];
    let lt = 0, cyc = 0, done = {}, rocket = null, skyAt = .2, k = 0, light = 0, lay = null, rig = null, rk = null, rkKey = '';
    const once = (name, fn) => { if (!done[name]) { done[name] = 1; fn(); } };
    const add = o => { if (P.length < (lite ? 90 : 160)) P.push(Object.assign({ x: 0, y: 0, vx: 0, vy: 0, t: 0, max: .7, s: 3, c: '#ffd27a', gy: 0, drag: .95 }, o)); };
    const spray = (x, y, n, spd, o = {}) => { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = spd * (.3 + Math.random() * .7); add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, max: .35 + Math.random() * .5, s: 2 + Math.random() * 2.4, c: i % 3 ? '#ffd27a' : '#ffffff', ...o }); } };
    const puff = (x, y, vx, vy, s) => add({ smoke: 1, x, y, vx, vy, s, max: .8 + Math.random() * .7, drag: .93 });
    function layout(W, H, box, dpr) {
      const m = W < 640, h = clamp(m ? (box.h - 22) / 1.22 : box.h * .76, 90, 290), rh = h * .64;
      lay = { W, H, m, h, rh, rw: rh * 265 / 420, x: box.x + box.w * (m ? .63 : .66), floor: box.y + box.h - (m ? 20 : 26) };
      lay.rx = lay.x - h * .76; lay.boom = m ? [W * .3, H * .26] : [W * .52, H * .37];
      const key = [h, dpr].join();
      if (key !== rkKey && art.latch) {
        rkKey = key; rig = cutRig(art.latch, h / 500 * dpr);
        const c = sheet(lay.rw * dpr, rh * dpr), g = c.getContext('2d'); // today's rocket with its number, painted once
        if (art.rocket) { g.scale(c.width / 265, c.height / 420); g.drawImage(art.rocket, 0, 0, 265, 420); g.translate(134, 226); g.rotate(.06); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 8; g.font = `800 ${opts.label.length > 2 ? 50 : 92}px "Cardbit Outfit","Outfit",system-ui,sans-serif`; g.fillText(opts.label, 0, 4); }
        rk = c;
      }
    }
    const reset = next => { lt = 0; if (next) cyc++; done = {}; rocket = null; };
    // Rocket drawn with its stick tip (0.31, 0.97) on x,y, stood upright.
    const drawRocket = (g, x, y, scale, rot = 0) => { if (!rk || scale <= 0) return; g.save(); g.translate(x, y); g.rotate(rot - .07); g.drawImage(rk, -.31 * lay.rw * scale, -.97 * lay.rh * scale, lay.rw * scale, lay.rh * scale); g.restore(); };
    const boom = (x, y, s, i, a = 1) => { if (B.length < (lite ? 3 : 5)) B.push({ x, y, s, i, a, t: 0 }); };
    function drawBurst(g, b) {
      const im = art.sheets[b.i % (art.sheets.length || 1)]; if (!im) return;
      const f = Math.pow(Math.min(1, b.t / LIFE), 1 / 1.6) * (FRAMES - 1), n = Math.floor(f), q = f - n, w = im.naturalWidth / 6, h = im.naturalHeight / 5;
      for (const [i, a] of [[n, 1 - q], [n + 1, q]]) if (a > .03 && i < FRAMES) { g.globalAlpha = a * b.a; g.drawImage(im, (i % 6) * w, Math.floor(i / 6) * h, w, h, b.x - b.s / 2, b.y - b.s / 2, b.s, b.s); }
      g.globalAlpha = 1;
    }
    function frame(g, dt, T) {
      lt += dt; if (lt >= CYCLE) reset(true);
      const t = lt, { W, H, m, h, rh, x, floor, rx } = lay, f = L.face, big = Math.min(W, H);
      let l = EASY, r = EASY, lean = 0, sq = 1, kk = 160, held = 0;
      f.wow = f.happy = f.shut = f.squint = 0; f.grin = .35; L.lift = 0; L.look.t = Math.sin(T * .7) * .3; L.lookY.t = 0;
      // ---- pose by beat ----
      if (t < T_PULL) { l = BEHIND; lean = .05; L.look.t = -.5; L.lookY.t = .4; }
      else if (t < T_PLANT) { l = SHOW; r = t > T_SHOW ? [84, 330, .5, .2] : EASY; held = backOut((t - T_PULL) / .38); f.happy = t > T_SHOW ? 1 : 0; f.grin = 1; L.look.t = -.5; L.lookY.t = -.3; lean = -.03; L.lift = hop(t, T_SHOW + .1, .4, h * .06); }
      else if (t < T_DROP) { l = PLANT; held = 1; lean = -.13; L.look.t = -.9; L.lookY.t = .6; f.squint = .3; f.grin = .5; }
      else if (t < T_AIM) { l = LET_GO; lean = -.06; L.look.t = -.9; L.lookY.t = .7; f.grin = .6; }
      else if (t < T_SNAP) { l = AIM; lean = -.1; L.look.t = -.9; L.lookY.t = .9; f.squint = .6; f.grin = .9; sq = .96; }
      else if (t < T_LIT + .12) { l = SNAP; kk = 420; lean = -.12; L.look.t = -.9; L.lookY.t = .9; f.squint = .6; f.grin = 1; }
      else if (t < T_GO) { l = r = COVER; kk = 210; lean = .1; sq = .9; f.shut = 1; L.look.t = -.2; }
      else if (t < T_BOOM) { l = [60, 340, .5, .4]; r = [60, 340, .5, .4]; f.wow = 1; L.look.t = -.7; L.lookY.t = -1.3; lean = .07; }
      else if (t < T_CALM) { const w = Math.sin(T * 11) * 13; l = [44, 158 + w, 2.5, .4]; r = [44, 158 - w, 2.5, .4]; f.happy = t > T_BOOM + .35 ? 1 : 0; f.wow = f.happy ? 0 : 1; f.grin = 1; L.look.t = -.35; L.lookY.t = -.9; for (let i = 0; i < 4; i++) L.lift += hop(t, T_BOOM + .3 + i * .54, .44, h * (.13 - i * .016)); }
      else { r = [50, 180, 2.4 + Math.sin(T * 9) * .3, .3]; f.happy = 1; f.grin = .9; }
      L.arms(l, r, kk); L.sq.t = sq; L.lean.t = lean; L.update(dt, T);
      const p = L.pose(x, floor, h, T);

      // ---- rocket ----
      if (t >= T_PULL) once('pull', () => { const c = L.claw(0); spray(c[0], c[1] - rh * .4, 12, 3); });
      if (t >= T_DROP) once('drop', () => { const c = L.claw(0); rocket = { x: c[0], y: c[1] + rh * .1, vy: 0, down: false, rot: p.lean, sc: 1 }; });
      if (rocket && t < T_GO) {
        if (!rocket.down) { rocket.vy += h * 12 * dt; rocket.y += rocket.vy * dt; rocket.x = mix(rocket.x, rx, 1 - Math.pow(.0001, dt)); if (rocket.y >= floor + 3) { rocket.y = floor + 3; rocket.down = true; rocket.t0 = t; L.tileY.vel -= 25; for (let i = 0; i < 5; i++) puff(rx, floor, (i - 2) * 1.1, -.4, h * .07); } }
        else rocket.x = rx;
        rocket.rot = rocket.down ? Math.exp(-(t - rocket.t0) * 7) * Math.sin((t - rocket.t0) * 26) * .13 + (t > T_LIT ? Math.sin(T * 55) * .028 * smooth(T_LIT, T_GO, t) : 0) : rocket.rot * .9;
      }
      const fuse = rocket && [rocket.x + lay.rw * .47, rocket.y - rh * .1];
      if (t >= T_LIT) once('snap', () => { const c = L.claw(0); spray(c[0], c[1], 14, 4); if (fuse) for (let i = 0; i < 8; i++) add({ x: c[0], y: c[1], vx: (fuse[0] - c[0]) * .1 + Math.random() - .5, vy: (fuse[1] - c[1]) * .1 + Math.random() - .5, max: .3, drag: .98, s: 3.4 }); });
      if (fuse && t > T_LIT + .1 && t < T_GO) for (let i = 0; i < (lite ? 1 : 2); i++) { const a = Math.random() * TAU, u = smooth(T_LIT, T_GO, t); add({ x: mix(fuse[0], rocket.x + lay.rw * .22, u), y: fuse[1] - u * rh * .02, vx: Math.cos(a) * 2.4, vy: Math.sin(a) * 2.4 - .8, gy: .1, max: .3 + Math.random() * .2, s: 2.2, c: Math.random() < .4 ? '#ffffff' : '#ffb65c' }); }
      if (rocket && t >= T_GO) {
        once('go', () => { L.sq.vel -= 2; L.tileY.vel -= 60; for (let i = 0; i < (lite ? 12 : 18); i++) puff(rx, floor - 4, (Math.random() - .5) * 13, -Math.random() * 1.6, h * (.09 + Math.random() * .08)); spray(rx, floor - rh * .1, 14, 6); });
        const u = clamp((t - T_GO) / (T_BOOM - T_GO)), e = Math.pow(u, 1.7), px = rocket.x, py = rocket.y, tip = rh * .5;
        rocket.x = mix(rx, lay.boom[0], e * e) + Math.sin(u * 16) * 2 * u; rocket.y = mix(floor, lay.boom[1] + tip, e); rocket.sc = mix(1, .72, u);
        rocket.rot = mix(rocket.rot, clamp(Math.atan2(rocket.x - px, Math.max(1, py - rocket.y)), -.6, .6), Math.min(1, dt * 9)); rocket.fly = 1;
        if (u < 1) for (let i = 0; i < (lite ? 2 : 4); i++) { add({ x: rocket.x + (Math.random() - .5) * 6, y: rocket.y - rh * .1 + i * 5, vx: (Math.random() - .5) * 1.6, vy: 2 + Math.random() * 3, gy: .05, max: .35 + Math.random() * .4, s: 3.4, c: i % 2 ? '#ffd27a' : '#fff3c4' }); if (!i || !lite && i === 2) puff(rocket.x, rocket.y, (Math.random() - .5) * .8, .8, h * .045); }
        else once('boom', () => { const [bx, by] = lay.boom, s = big * (m ? 1.45 : 1.65); rocket = null; light = 1; boom(bx, by, s, cyc); spray(bx, by, lite ? 14 : 24, 7, { max: .7, s: 3 }); L.sq.vel += 1.5; skyAt = opts.finale ? .3 : .5; });
      }
      // ---- sky: small far bursts all the time, a volley after the big one ----
      skyAt -= dt;
      if (skyAt < 0 && art.sheets.length) {
        const volley = t > T_BOOM && t < T_CALM - .6, quiet = t > T_GO - 1.4 && t < T_BOOM; k++;
        if (!quiet) { const sx = (k * .382 + .12) % 1; boom(W * mix(.04, .96, sx), H * (.12 + Math.random() * (m ? .22 : .34)), big * (volley ? .85 + Math.random() * .35 : .6 + Math.random() * .25), cyc + k, volley ? .95 : .7); if (volley) light = Math.max(light, .55); }
        skyAt = volley ? (opts.finale ? .32 : lite ? .6 : .45) : 1.1 + Math.random() * .7;
      }
      light *= Math.pow(.13, dt);
      for (let i = B.length; i--;) if ((B[i].t += dt) >= LIFE) B.splice(i, 1);
      const u60 = Math.min(3, dt * 60);
      for (let i = P.length; i--;) { const q = P[i]; if ((q.t += dt) >= q.max) { P.splice(i, 1); continue; } const d = Math.pow(q.drag, u60); q.x += q.vx * u60; q.y += q.vy * u60; q.vx *= d; q.vy = q.vy * d + q.gy * u60; }

      // ---- draw, back to front ----
      g.globalCompositeOperation = 'lighter';
      glow(g, lay.boom[0], lay.boom[1], big * 1.1, '#5fb8ff', light * .3);
      B.forEach(b => drawBurst(g, b));
      g.globalCompositeOperation = 'source-over';
      g.save(); g.translate(x, floor); g.scale(1, .16); glow(g, 0, 0, h * 1.15, '#2fb9d0', .3 + light * .4); glow(g, 0, 0, h * .44 * (1 - L.lift / h), '#000407', .9); g.restore();
      for (const q of P) if (q.smoke) { const v = q.t / q.max; glow(g, q.x, q.y, q.s * (1 + v * 1.8), '#a9c4cf', (1 - v) * .3); }
      const lit = rocket && t > T_LIT + .1 && fuse, fly = rocket && rocket.fly;
      if (rocket) {
        if (!fly) { g.save(); g.translate(rocket.x, floor + 2); g.scale(1, .2); glow(g, 0, 0, rh * .3, '#000407', .85); g.restore(); }
        if (fly) { g.globalCompositeOperation = 'lighter'; glow(g, rocket.x, rocket.y, rh * .5, '#ffb65c', .85); glow(g, rocket.x, rocket.y, rh * .24, '#fff3c4', 1); g.globalCompositeOperation = 'source-over'; }
        drawRocket(g, rocket.x, rocket.y, rocket.sc, rocket.rot);
      }
      if (rig) drawLatch(g, rig, p, light * .3 + (fly ? .08 : 0), held > 0 && !rocket ? (c, un) => { c.save(); c.scale(un, un); drawRocket(c, 0, rh * .1, held, Math.sin(T * 5) * .03); c.restore(); } : null);
      g.globalCompositeOperation = 'lighter';
      if (lit && !fly) { const u = smooth(T_LIT, T_GO, t); glow(g, mix(fuse[0], rocket.x + lay.rw * .22, u), fuse[1], rh * (.16 + .04 * Math.sin(T * 40)), '#ffd27a', 1); }
      for (const q of P) if (!q.smoke) { const a = 1 - q.t / q.max; g.globalAlpha = a; g.strokeStyle = q.c; g.lineWidth = q.s * .6; g.beginPath(); g.moveTo(q.x - q.vx * 1.6, q.y - q.vy * 1.6); g.lineTo(q.x, q.y); g.stroke(); glow(g, q.x, q.y, q.s * 2.4, q.c, a); }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    return { frame, layout, reset(from = 0) { reset(false); lt = from; cyc = 0; P.length = B.length = 0; light = 0; L.reset(); }, stillAt: T_BOOM + .62 };
  }

  /* ---------- mounting ---------- */
  function mount(hero) {
    let cfg; try { cfg = JSON.parse(hero.getAttribute('data-ny-hero') || '{}'); } catch { return; }
    const canvas = hero.querySelector('.ny-sky'), stage = hero.querySelector('.ny-stage'), g = canvas && canvas.getContext('2d'); if (!g || !stage) return;
    const rm = matchMedia('(prefers-reduced-motion: reduce)'), lite = matchMedia('(max-width: 640px), (pointer: coarse)').matches;
    const art = { sheets: [] }, sc = scene(art, { label: String(cfg.label || ''), finale: !!cfg.finale }, lite);
    let T = 0, raf = 0, last = 0, vis = true, ready = false, W = 0, H = 0, dpr = 1, cost = 0, gap = 16, half = false;
    const busy = () => !vis || document.hidden || !!document.getElementById('ny-reveal');
    function size() {
      const r = hero.getBoundingClientRect(), s = stage.getBoundingClientRect(); if (!r.width) return;
      const d = Math.min(2, devicePixelRatio || 1); if (ready && r.width === W && r.height === H && d === dpr) return;
      W = r.width; H = r.height; dpr = d; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      sc.layout(W, H, { x: s.left - r.left, y: s.top - r.top, w: s.width, h: s.height }, dpr);
      if (ready && !raf) rm.matches ? still() : draw(0);
    }
    function draw(dt) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.setTransform(dpr, 0, 0, dpr, 0, 0); sc.frame(g, dt, T); }
    function still() { sc.reset(); T = 0; while (T < sc.stillAt) { T += 1 / 30; draw(1 / 30); } }
    function loop(now) {
      raf = 0; if (busy() || rm.matches) return;
      raf = requestAnimationFrame(loop);
      if (half && now - last < 30) return; // slow phone: every other frame
      const dt = last ? Math.min(.05, (now - last) / 1000) : 1 / 60, t0 = performance.now(); last = now; T += dt;
      try { draw(dt); } catch (e) { console.warn('[new year hero]', e); stop(); return; }
      cost = cost * .94 + (performance.now() - t0) * .06; if (dt < .05) gap = gap * .95 + dt * 50; if (T > 2 && (cost > 7 || gap > 23)) half = true;
    }
    function go() { if (ready && !raf && !busy() && !rm.matches) { last = 0; raf = requestAnimationFrame(loop); } }
    function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
    Promise.all([image(cfg.rig).then(i => art.latch = i), image(cfg.rocket).then(i => art.rocket = i), document.fonts?.load ? document.fonts.load('800 40px "Cardbit Outfit"').catch(() => 0) : 0]).then(() => {
      if (!art.latch) return;
      size(); ready = true; if (rm.matches) still(); else { sc.reset(.36); go(); }
      // The fireworks footage comes last, so it never competes with the page itself.
      const sheets = () => (cfg.sheets || []).slice(0, lite ? 2 : 4).forEach(u => image(lite ? u.replace('.webp', '-m.webp') : u).then(i => { if (i) { art.sheets.push(i); if (rm.matches) still(); } }));
      document.readyState === 'complete' ? sheets() : addEventListener('load', sheets, { once: true });
    });
    if ('ResizeObserver' in window) new ResizeObserver(size).observe(hero);
    if ('IntersectionObserver' in window) new IntersectionObserver(e => { vis = e[0].isIntersecting; vis ? go() : stop(); }).observe(hero);
    document.addEventListener('visibilitychange', () => document.hidden ? stop() : go());
    rm.addEventListener?.('change', () => { if (rm.matches) { stop(); still(); } else go(); });
  }
  const run = () => document.querySelectorAll('[data-ny-hero]').forEach(mount);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true }); else run();
})();
