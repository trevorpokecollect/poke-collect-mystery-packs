/* New Year Countdown banner (Trevor, Dec 23 2026: "make the countdown banner more animated ... optimized for mobile, and
   is light weight"; then "the animations still need cleaning up"). Latch draws today's rocket from behind his back, hops
   over to plant it, lights the fuse, hops clear with his hands on his ears, and cheers while it bursts in the sky behind
   the headline. Every move is keyed and eased (KEYS below), springs only add the follow-through. One canvas for the whole banner. Fireworks are the filmed sprite sheets the home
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
  const hop = (t, t0, d, h) => (t > t0 && t < t0 + d) ? h * 4 * ((t - t0) / d) * (1 - (t - t0) / d) : 0;
  // Keyed track: [[time, value or [values], ease?], ...]. Ease of the move INTO that key: default in-out, 'o' out, 'i' in.
  const EASE = { o: u => 1 - Math.pow(1 - u, 3), i: u => u * u * u, io: u => u * u * u * (u * (6 * u - 15) + 10) };
  const track = keys => Object.assign(t => {
    let i = 1; while (i < keys.length - 1 && t > keys[i][0]) i++;
    const a = keys[i - 1], b = keys[i], e = EASE[b[2] || 'io'](clamp((t - a[0]) / (b[0] - a[0])));
    return Array.isArray(a[1]) ? a[1].map((v, j) => mix(v, b[1][j], e)) : mix(a[1], b[1], e);
  }, { keys });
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
  const BASE = [112, 264], ELBOW = [86, 310], WRIST = [68, 380];
  const UPPER = Math.hypot(ELBOW[0] - BASE[0], ELBOW[1] - BASE[1]), LOWER = Math.hypot(WRIST[0] - ELBOW[0], WRIST[1] - ELBOW[1]);
  const EYES = [[[173, 182], [240, 194], [240, 212], [173, 205]], [[282, 193], [352, 171], [352, 205], [282, 214]]];

  // Cut every part once, at the size it is drawn, plus the light a burst throws on the side facing the sky (screen left).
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
      const lg = l.createLinearGradient(0, 0, lit.width * (k === 'shell' ? .62 : 1), lit.height * .35); lg.addColorStop(0, 'rgba(206,214,255,1)'); lg.addColorStop(1, 'rgba(206,214,255,0)');
      l.drawImage(c, 0, 0); l.globalCompositeOperation = 'source-in'; l.fillStyle = lg; l.fillRect(0, 0, lit.width, lit.height);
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
    g.save(); g.translate(f.look * 12, f.lookY * 8); g.fillStyle = g.strokeStyle = '#f5faff'; g.lineCap = g.lineJoin = 'round';
    for (const q of EYES) {
      const s = q === EYES[0] ? 1 : -1, cx = (q[0][0] + q[1][0]) / 2, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
      g.save(); g.translate(cx, cy); g.scale(1, Math.max(.07, f.open)); g.translate(-cx, -cy); g.beginPath();
      if (f.mood === 'wow') { g.translate(cx, cy - 4); g.rotate(s * .07); g.roundRect(-21, -27, 42, 54, 20); g.fill(); }
      else if (f.mood === 'shut') { g.lineWidth = 10; g.moveTo(cx - 17 * s, cy - 14); g.lineTo(cx + 15 * s, cy); g.lineTo(cx - 17 * s, cy + 14); g.stroke(); }
      else if (f.mood === 'happy') { g.lineWidth = 11; g.moveTo(cx - 28, cy + 9); g.quadraticCurveTo(cx, cy - 20, cx + 28, cy + 9); g.stroke(); }
      else { q.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fill(); }
      g.restore();
    }
    g.beginPath();
    if (f.mood === 'wow') { g.ellipse(274, 243, 13, 15, 0, 0, TAU); g.fill(); }
    else if (f.mood === 'shut') { g.lineWidth = 5; g.moveTo(256, 238); g.lineTo(265, 232); g.lineTo(275, 240); g.lineTo(285, 232); g.lineTo(294, 238); g.stroke(); }
    else { const m = f.grin; g.moveTo(256, 226); g.quadraticCurveTo(286, 226 + 32 * m, 316, 222); g.quadraticCurveTo(286, 230 + 7 * m, 256, 226); g.fill(); }
    g.restore();
  }
  // held(g, unit) draws the rocket in the left claw. p.back: that arm (and the rocket) is still behind his back.
  function drawLatch(g, rig, p, light, held) {
    const s = p.h / 500, air = clamp(p.lift / p.h * 6);
    g.save(); g.translate(p.x, p.floor - p.lift); g.scale(s / Math.sqrt(p.sq), s * p.sq); g.translate(-260, -540);
    const a0 = g.globalAlpha;
    const part = (k, lit) => { const r = rig[k]; g.drawImage(r.c, r.x, r.y, r.w, r.h); if (lit && light > .02) { g.globalAlpha = a0 * light; g.drawImage(r.lit, r.x, r.y, r.w, r.h); g.globalAlpha = a0; } };
    const mirrored = (side, fn) => { g.save(); if (side) { g.translate(520, 0); g.scale(-1, 1); } fn(); g.restore(); };
    const place = (k, from, at, a, lit) => { g.save(); g.translate(at[0], at[1]); g.rotate(a); g.translate(-from[0], -from[1]); part(k, lit); g.restore(); };
    const body = fn => { g.save(); g.translate(260, 430 + p.dip); g.rotate(p.lean); g.translate(-260, -430 - p.bob); fn(); g.restore(); };
    const forearm = side => mirrored(side, () => {
      const a = p.arm[side], lit = !side;
      g.fillStyle = '#2c323a'; g.beginPath(); g.arc(a.el[0], a.el[1], 12, 0, TAU); g.fill();
      place('lower', ELBOW, a.el, a.la, lit);
      const claw = fn => { g.save(); g.translate(a.wr[0], a.wr[1]); g.rotate(a.wa); g.translate(-68, -380); fn(); g.restore(); };
      claw(() => { g.fillStyle = '#24292c'; g.beginPath(); g.ellipse(68, 383, 28, 14, 0, 0, TAU); g.fill(); });
      claw(() => { place('jawA', [68, 380], [68, 380], a.op, lit); place('jawB', [72, 380], [72, 380], -a.op, lit); });
      // The rocket goes over the whole hand (Trevor, Dec 23 2026: the hand "should be behind it to hold it").
      if (held && !side) { const c = Math.cos(a.wa), n = Math.sin(a.wa); g.save(); g.translate(a.wr[0] + 18 * c - 52 * n, a.wr[1] + 18 * n + 52 * c); g.rotate(-p.lean); held(g, 1 / s); g.restore(); }
    });
    // Knees: the legs shorten under the body as it crouches; the toes drop a little in the air.
    for (let side = 0; side < 2; side++) mirrored(side, () => {
      g.save(); g.translate(0, 506); g.scale(1, 1 - p.dip * .008); g.translate(0, -506); part('leg'); g.restore();
      place('shoe', [160, 500], [160, 500], -.16 * air);
    });
    body(() => { p.arm.forEach((a, side) => mirrored(side, () => place('upper', BASE, BASE, a.ua, !side))); if (p.back) forearm(0); });
    body(() => {
      part('shell', true);
      g.save(); g.translate(373, 100); g.rotate(p.tileR); g.translate(-373, -100 - p.tileY); part('tile'); g.restore();
      face(g, p.face); if (!p.back) forearm(0); forearm(1);
    });
    g.restore();
  }
  // A rig point on screen, following lean, crouch, squash and hops; and back.
  function toScreen(p, x, y) { const s = p.h / 500, c = Math.cos(p.lean), n = Math.sin(p.lean); x -= 260; y -= 430 + p.bob; return [p.x + (x * c - y * n) * s / Math.sqrt(p.sq), p.floor - p.lift + (x * n + y * c - 110 + p.dip) * s * p.sq]; }
  function toRig(p, x, y) { const s = p.h / 500, c = Math.cos(p.lean), n = Math.sin(p.lean), u = (x - p.x) / s * Math.sqrt(p.sq), v = (y - p.floor + p.lift) / s / p.sq + 110 - p.dip; return [260 + u * c + v * n, 430 + p.bob - u * n + v * c]; }

  function Latch() {
    const sq = Spring(1, 340, .34), tileY = Spring(0, 420, .16), tileR = Spring(0, 320, .15);
    const arm = [0, 1].map(() => [68, 380, 0, 0].map((v, i) => Spring(v, i === 2 ? 420 : 620, i === 2 ? .7 : .86)));
    const all = [sq, tileY, tileR, ...arm.flat()];
    const L = { sq, tileY, tileR, last: null, mood: 'sly' };
    let nextBlink = 1.4, blink = -9, pl = 0, pLean = 0, swap = -9, next = 'sly';
    L.reset = q => { arm.forEach((a, i) => a.forEach((s, j) => s.snap(i ? q.r[j] : q.l[j]))); sq.snap(1); tileY.snap(0); tileR.snap(0); pl = 0; pLean = q.lean; L.mood = next = q.mood; swap = -9; };
    // One step: q is the keyed pose for this moment.
    L.pose = (q, x, floor, h, dt, T) => {
      [q.l, q.r].forEach((goal, i) => arm[i].forEach((s, j) => s.t = goal[j]));
      if (pl > 1 && q.lift <= .01) { sq.vel -= 2.2; tileY.vel -= 70; } else if (pl <= .01 && q.lift > .01) sq.vel += 1.5;
      pl = q.lift; tileR.vel -= clamp((q.lean - pLean) / Math.max(dt, 1e-3), -8, 8) * dt * 26; pLean = q.lean;
      if (dt) all.forEach(s => s.step(dt)); tileY.v = clamp(tileY.v, -26, 30); tileR.v = clamp(tileR.v, -.5, .5);
      // A new expression always comes in behind a quick blink, so eyes never pop from one shape to another.
      if (q.mood !== next) { next = q.mood; swap = T; }
      if (T - swap >= .06) L.mood = next;
      if (T > nextBlink) { if (next === 'sly') blink = T; nextBlink = T + 2.2 + Math.random() * 2.6; }
      const b = T - blink, w = T - swap, lid = (t, a, z) => t < 0 || t > a + z ? 1 : t < a ? 1 - t / a : smooth(0, 1, (t - a) / z);
      return L.last = { x, floor, h, lift: q.lift, dip: q.dip, lean: q.lean, back: q.back, bob: 2.2 * Math.sin(T * 2.3), sq: sq.v, tileY: tileY.v, tileR: tileR.v,
        arm: arm.map(a => solve(a.map(s => s.v))), face: { mood: L.mood, grin: q.grin, look: q.look[0], lookY: q.look[1], open: Math.min(lid(b, .06, .1), lid(w, .06, .12)) } };
    };
    // Where the left claw holds things, on screen.
    L.claw = () => { const a = L.last.arm[0], c = Math.cos(a.wa), n = Math.sin(a.wa); return toScreen(L.last, a.wr[0] + 18 * c - 52 * n, a.wr[1] + 18 * n + 52 * c); };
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
  // Beats of one 9.4 second loop.
  const T_FRONT = 1.02, T_PLANT = 2.62, T_LIT = 3.42, T_GO = 4.72, T_BOOM = 5.92, T_BACK = 9.05, CYCLE = 9.4;
  const LIFE = 2.8, FRAMES = 30;
  // Where the small bursts go, across the banner: [quiet sky, after the big one]. Clear of Latch, and of the big one's middle.
  const SPOTS = { d: [[.12, .36, .56, .24, .46], [.09, .27, .63, .18]], m: [[.2, .72, .46, .9], [.86, .08, .66]] };
  // Rocket points in its own 420-tall picture, stood upright, measured from the tip of the stick.
  const TILT = -.125, GRIP = -56, FUSE = [[100, -52], [74, -35], [49, -38], [29, -56]];
  // Arm goals [wristX, wristY, clawAngle, jawOpen]. PLANT and LIGHT are worked out live, so the claw really meets the rocket.
  const REST = [70, 378, .02, .06], HIDE = [160, 330, -.9, 0], SWING = [66, 352, .35, 0], SHOW = [6, 240, 1.4, 0], EARS = [76, 192, -1.5, .12], UP = [46, 168, 2.5, .35], DROOP = [58, 350, .3, .25];
  const KEYS = {
    // Steps sideways, in body heights: over to the rocket, back out of its way, home again.
    dx: track([[0, 0], [1.95, 0], [2.3, -.27], [2.76, -.27], [3.02, -.15], [3.5, -.15], [3.86, .1], [8.05, .1], [8.4, 0]]),
    dip: track([[0, 0], [.35, 12], [.75, 0, 'o'], [1.12, 14], [1.24, 0, 'o'], [1.8, 0], [1.95, 18], [2.05, 0, 'o'], [2.28, 6], [2.6, 54], [2.74, 54], [2.86, 12, 'o'], [3, 12], [3.28, 46], [3.44, 46], [3.55, 4, 'o'], [3.84, 4], [4.05, 42, 'o'], [4.8, 42], [5.15, -3], [5.95, -3], [6.14, 34], [6.24, -4, 'o'], [6.68, -4], [6.8, 26, 'o'], [6.9, -4, 'o'], [7.3, -4], [7.42, 14, 'o'], [7.7, 0], [7.95, 0], [8.06, 14], [8.14, 0, 'o'], [8.4, 0], [8.5, 12, 'o'], [8.8, 0], [9.4, 0]]),
    lean: track([[0, .05], [.35, .08], [.85, -.05], [1.8, -.03], [2.25, -.08], [2.6, -.17], [2.74, -.17], [2.95, -.05], [3.28, -.16], [3.46, -.16], [3.7, .1], [4.05, .07], [4.8, .07], [5.3, .03], [5.95, -.02], [6.2, .02], [7.4, 0], [8.8, 0], [9.4, .05]]),
    l: track([[0, HIDE], [.4, HIDE], [.72, SWING, 'i'], [1.05, SHOW, 'o'], [1.9, SHOW], [2.55, null], [2.7, null], [2.92, null], [3.28, null], [3.36, null], [3.44, null, 'i'], [3.56, [56, 330, .9, .3], 'o'], [3.95, EARS], [4.86, EARS], [5.2, DROOP], [5.95, DROOP], [6.12, [62, 356, .2, .2]], [6.34, UP, 'o'], [7.75, UP], [8.3, REST], [8.95, REST], [9.1, [74, 378, 0, 0]], [9.4, HIDE]]),
    r: track([[0, REST], [.8, [80, 356, .3, .2]], [1.05, [56, 318, .8, .3], 'o'], [1.85, [60, 324, .7, .3]], [2.3, [48, 330, .8, .2]], [2.7, [60, 362, .3, .1]], [3.4, [60, 362, .3, .1]], [3.62, [44, 316, .95, .35], 'o'], [3.95, EARS], [4.86, EARS], [5.2, DROOP], [5.95, DROOP], [6.12, [62, 356, .2, .2]], [6.34, UP, 'o'], [7.85, UP], [8.35, REST], [9.4, REST]]),
    look: track([[0, [-.3, .2]], [.5, [-.5, .2]], [1.1, [0, 0]], [1.85, [0, 0]], [2.2, [-.8, .5]], [3.4, [-.9, .9]], [3.6, [-.8, .4]], [4.6, [0, 0]], [5, [-.8, -.3]], [5.8, [-1, -1.5]], [7.2, [-.7, -.9]], [8, [-.7, -.9]], [8.5, [0, 0]], [9, [0, 0]], [9.4, [-.3, .2]]]),
    grin: track([[0, .6], [.8, .6], [1.05, 1.3], [1.9, 1], [2.3, .5], [3.2, .6], [3.4, 1], [5.9, .8], [6.3, 1.7], [7.8, 1.5], [8.5, .8], [9.4, .6]])
  };
  const MOODS = [[0, 'sly'], [.98, 'happy'], [1.92, 'sly'], [3.5, 'wow'], [3.88, 'shut'], [4.92, 'wow'], [6.2, 'happy'], [8.55, 'sly']];
  // [start, seconds, height in body heights]
  const HOPS = [[1.24, .4, .06], [2, .3, .07], [2.77, .24, .04], [3.52, .32, .1], [6.22, .5, .17], [6.88, .44, .12], [8.12, .3, .05]];

  function scene(art, opts, lite) {
    const L = Latch(), P = [], B = [], trail = [];
    let lt = 0, cyc = 0, done = {}, rocket = null, swing = Spring(0, 90, .3), clawX = null, skyAt = .4, k = 0, light = 0, lay = null, rig = null, rk = null, fz = null, rkKey = '';
    const once = (name, fn) => { if (!done[name]) { done[name] = 1; fn(); } };
    const add = o => { if (P.length < (lite ? 80 : 150)) P.push(Object.assign({ x: 0, y: 0, vx: 0, vy: 0, t: 0, max: .7, s: 2, c: '#ffd27a', gy: 0, drag: .95 }, o)); };
    const spray = (x, y, n, spd, o = {}) => { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = spd * (.3 + Math.random() * .7); add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, max: .25 + Math.random() * .35, c: i % 3 ? '#ffd27a' : '#ffffff', ...o }); } };
    const puff = (x, y, vx, vy, s, a = .3) => add({ smoke: a, x, y, vx, vy, s, max: .8 + Math.random() * .7, drag: .93 });
    function layout(W, H, box, dpr) {
      const m = W < 640, h = clamp(Math.min(m ? (box.h - 22) / 1.22 : box.h * .76, box.w * (m ? .61 : .66)), 90, 290), rh = h * .64;
      lay = { W, H, m, h, rh, edge: H - .14 * Math.max(H, W / (box.x < W * .3 ? .8 : 2.65)), // edge: where the skyline art's floor starts (the art covers the banner, held to its bottom)
        u: rh / 420, x: box.x + box.w * (m ? .61 : .66), floor: box.y + box.h - (m ? 20 : 26) };
      lay.rx = lay.x - h * .76; lay.boom = m ? [W * .34, H * .25] : [W * .47, H * .35];
      const key = [h, dpr].join();
      if (key !== rkKey && art.latch) {
        rkKey = key; rig = cutRig(art.latch, h / 500 * dpr);
        // Today's rocket, painted once: the body with its number, and the fuse on its own so it can burn down.
        const paint = fuse => {
          const c = sheet(lay.u * 265 * dpr, rh * dpr), g = c.getContext('2d'); if (!art.rocket) return c;
          g.scale(c.width / 265, c.height / 420); g.drawImage(art.rocket, 0, 0, 265, 420);
          g.globalCompositeOperation = fuse ? 'destination-in' : 'destination-out'; g.beginPath(); [[139, 352], [152, 347], [180, 346], [206, 341], [240, 341], [240, 396], [139, 396]].forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.fill(); g.globalCompositeOperation = 'source-over';
          if (!fuse) { g.translate(134, 226); g.rotate(.06); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 8; g.font = `800 ${opts.label.length > 2 ? 50 : 92}px "Cardbit Outfit","Outfit",system-ui,sans-serif`; g.fillText(opts.label, 0, 4); }
          return c;
        };
        rk = paint(false); fz = paint(true);
      }
    }
    const reset = next => { lt = 0; if (next) cyc++; done = {}; rocket = null; trail.length = 0; };
    // The rocket with the tip of its stick on x,y. left: how much of the fuse is still there (1 to 0).
    function drawRocket(g, x, y, scale, rot, left) {
      if (!rk || scale <= 0) return;
      const u = lay.u * scale; g.save(); g.translate(x, y); g.rotate(rot + TILT);
      if (left > 0) { g.save(); if (left < 1) { g.beginPath(); g.rect(0, -80 * u, mix(36, 108, left) * u, 80 * u); g.clip(); } g.drawImage(fz, -112 * u, -404 * u, 265 * u, 420 * u); g.restore(); }
      g.drawImage(rk, -112 * u, -404 * u, 265 * u, 420 * u); g.restore();
    }
    const fuseAt = left => { const f = (1 - left) * (FUSE.length - 1), i = Math.min(FUSE.length - 2, Math.floor(f)), q = f - i; return [lay.rx + mix(FUSE[i][0], FUSE[i + 1][0], q) * lay.u, lay.floor + 3 + mix(FUSE[i][1], FUSE[i + 1][1], q) * lay.u]; };
    const boom = (x, y, s, i, a = 1) => { if (B.length < (lite ? 3 : 5)) B.push({ x, y, s, i, a, t: 0 }); };
    function drawBurst(g, b, k = 1) {
      const im = art.sheets[b.i % (art.sheets.length || 1)]; if (!im) return;
      const f = Math.pow(Math.min(1, b.t / LIFE), 1 / 1.6) * (FRAMES - 1), n = Math.floor(f), q = f - n, w = im.naturalWidth / 6, h = im.naturalHeight / 5;
      for (const [i, a] of [[n, 1 - q], [n + 1, q]]) if (a > .03 && i < FRAMES) { g.globalAlpha = a * b.a * k; g.drawImage(im, (i % 6) * w, Math.floor(i / 6) * h, w, h, b.x - b.s / 2, b.y - b.s / 2, b.s, b.s); }
      g.globalAlpha = 1;
    }
    // A wrist goal that puts the claw on a screen point.
    function reach(q, x, y, wa, op) { const p = toRig(q, x, y), c = Math.cos(wa), n = Math.sin(wa); return [p[0] - 18 * c + 52 * n, p[1] - 18 * n - 52 * c, wa, op]; }
    function pose(t, T) {
      const { h, rx, floor, u, x } = lay, q = { x: x + KEYS.dx(t) * h, floor, h, sq: 1, bob: 0, dip: KEYS.dip(t), lean: KEYS.lean(t), look: KEYS.look(t), grin: KEYS.grin(t), lift: 0, back: t < T_FRONT || t > T_BACK };
      for (const [a, d, z] of HOPS) q.lift += hop(t, a, d, z * h);
      for (const [a, m] of MOODS) if (t >= a) q.mood = m;
      const plant = op => reach(q, rx, floor + 3 + GRIP * u, .9, op), fuse = op => { const f = fuseAt(1); return reach(q, f[0] + 16 * u, f[1] - 46 * u, .3, op); };
      const lk = KEYS.l.keys; lk[5][1] = plant(0); lk[6][1] = plant(.5); lk[7][1] = reach(q, rx + 118 * u, floor - 78 * u, .35, .5); lk[8][1] = fuse(.5); lk[9][1] = fuse(.6); lk[10][1] = fuse(-.08);
      q.l = KEYS.l(t); q.r = KEYS.r(t);
      // Both hands sway together in the air once the big jumps are done.
      const wave = smooth(7.15, 7.4, t) * (1 - smooth(7.6, 7.95, t)) * Math.sin((t - 7.15) * 9) * 17; q.l[0] += wave; q.r[0] -= wave; q.lean += wave * .003;
      q.x += Math.sin(T * 47) * h * .0028 * smooth(3.95, 4.15, t) * (1 - smooth(4.8, 4.95, t)); // braced for it
      const breathe = Math.sin(T * 2.3) * 1.6; q.l[1] += breathe; q.r[1] += breathe;
      return q;
    }
    function frame(g, dt, T) {
      lt += dt; if (lt >= CYCLE) reset(true);
      const t = lt, { W, H, m, h, rh, u, floor, rx } = lay, big = Math.min(W, H), q = pose(t, T);
      if (clawX === null) L.reset(q);
      const p = L.pose(q, q.x, floor, h, dt, T), hand = L.claw();
      swing.t = clamp(-(hand[0] - (clawX ?? hand[0])) / Math.max(dt, 1e-3) / h * .05, -.22, .22); if (dt) swing.step(dt); clawX = hand[0];

      // ---- rocket: in his hand, planted, lit, away ----
      const holding = t < T_PLANT, left = 1 - clamp((t - T_LIT - .04) / (T_GO - T_LIT - .04));
      if (!holding) once('plant', () => { rocket = { x: hand[0], y: hand[1] - GRIP * u, x0: hand[0], y0: hand[1] - GRIP * u, rot: swing.v, r0: swing.v, sc: 1, t0: t }; for (let i = 0; i < 6; i++) puff(rx, floor, (i - 2.5) * 1, -.25, h * .06, .22); });
      if (rocket && t < T_GO) {
        const s = smooth(0, .1, t - rocket.t0), d = t - rocket.t0, shake = smooth(T_GO - .55, T_GO, t);
        rocket.x = mix(rocket.x0, rx, s) + Math.sin(T * 71) * shake * h * .004; rocket.y = mix(rocket.y0, floor + 3, s);
        rocket.rot = mix(rocket.r0, 0, s) + Math.exp(-d * 8) * Math.sin(d * 24) * .05 + Math.sin(T * 58) * .018 * shake;
      }
      if (t >= T_LIT) once('snap', () => { const f = fuseAt(1); spray(hand[0], hand[1], 5, 2.4); spray(f[0], f[1], 9, 3.2); });
      const tip = fuseAt(left), lit = rocket && t > T_LIT + .04 && t < T_GO;
      if (lit && Math.random() < dt * (lite ? 26 : 44)) { const a = -Math.random() * Math.PI * 1.1 + .2, v = 1.4 + Math.random() * 2; add({ x: tip[0], y: tip[1], vx: Math.cos(a) * v, vy: Math.sin(a) * v, gy: .09, max: .22 + Math.random() * .22, s: 1.6, c: Math.random() < .4 ? '#ffffff' : '#ffb65c' }); }
      if (lit && Math.random() < dt * 7) puff(tip[0], tip[1], .15, -.7, h * .025, .2);
      if (rocket && t >= T_GO) {
        once('go', () => { L.tileY.vel -= 50; for (let i = 0; i < (lite ? 10 : 16); i++) puff(rx, floor - 4, (Math.random() - .5) * 12, -Math.random() * 1.2, h * (.08 + Math.random() * .07)); });
        // Slow off the ground, then away into the distance: it shrinks as it climbs, so it reads as far off when it bursts.
        const v = clamp((t - T_GO) / (T_BOOM - T_GO)), e = Math.pow(v, 2.1), px = rocket.x, py = rocket.y, end = lay.boom;
        rocket.sc = 1 / (1 + 4.6 * Math.pow(v, 3.4)); const cy = floor - (floor - end[1]) * 1.02, i = 1 - e;
        rocket.x = i * i * rx + 2 * i * e * rx + e * e * end[0]; rocket.y = i * i * (floor + 3) + 2 * i * e * mix(floor, cy, .72) + e * e * (end[1] + rh * .5 * rocket.sc); rocket.fly = v;
        rocket.rot = mix(rocket.rot, clamp(Math.atan2(rocket.x - px, Math.max(.5, py - rocket.y)), -.55, .55) * smooth(.12, .4, v), Math.min(1, dt * 10));
        if (dt) trail.push([rocket.x, rocket.y - 34 * u * rocket.sc, rocket.sc, t]);
        if (v < 1) {
          if (Math.random() < dt * (lite ? 30 : 60) * (1 - v * .6)) add({ x: rocket.x, y: rocket.y, vx: (Math.random() - .5) * 2.2 * rocket.sc, vy: 1 + Math.random() * 2.2 * rocket.sc, gy: .05, max: .3 + Math.random() * .35, s: .8 + 1.5 * rocket.sc, c: Math.random() < .5 ? '#ffd27a' : '#fff3c4' });
          if (v < .75 && Math.random() < dt * 30) puff(rocket.x, rocket.y + rh * .04, (Math.random() - .5) * .8, .5, h * .05 * rocket.sc + 3, .2);
        } else once('boom', () => { rocket = null; light = 1; boom(end[0], end[1], big * (m ? 1.45 : 1.65), cyc); skyAt = opts.finale ? .35 : .7; });
      }
      while (trail.length && t - trail[0][3] > .7) trail.shift();
      // ---- sky: small far bursts, a volley after the big one. Never right behind Latch, where they read as hair ----
      skyAt -= dt;
      if (skyAt < 0 && art.sheets.length) {
        const volley = t > T_BOOM && t < 8, quiet = t > T_GO - 1.5 && t < T_BOOM; k++;
        // A free spot: not on top of a burst that is still opening.
        const spots = SPOTS[m ? 'm' : 'd'][volley ? 1 : 0], free = spots.map((_, i) => W * spots[(k + i) % spots.length]).find(sx => !B.some(b => b.t < 1.9 && Math.abs(b.x - sx) < W * (m ? .3 : .17)));
        if (!quiet && free) { boom(free, H * (.12 + Math.random() * (m ? .13 : .28)), big * (volley ? .8 + Math.random() * .3 : .5 + Math.random() * .22), volley ? cyc + 1 + k % Math.max(1, art.sheets.length - 1) : k, volley ? .95 : .65); if (volley) light = Math.max(light, .5); }
        skyAt = volley ? (opts.finale ? .34 : lite ? .65 : .5) : 1.5 + Math.random() * .8;
      }
      light *= Math.pow(.2, dt);
      for (let i = B.length; i--;) if ((B[i].t += dt) >= LIFE) B.splice(i, 1);
      const u60 = Math.min(3, dt * 60);
      for (let i = P.length; i--;) { const o = P[i]; if ((o.t += dt) >= o.max) { P.splice(i, 1); continue; } const d = Math.pow(o.drag, u60); o.x += o.vx * u60; o.y += o.vy * u60; o.vx *= d; o.vy = o.vy * d + o.gy * u60; }

      // ---- draw, back to front ----
      g.globalCompositeOperation = 'lighter';
      glow(g, lay.boom[0], lay.boom[1], big * 1.1, '#5f8fff', light * .26);
      B.forEach(b => drawBurst(g, b));
      if (B.length) { // the bursts again, flat on the skyline art's glossy terrace
        const e = lay.edge; g.save(); g.beginPath(); g.rect(0, e, W, H - e); g.clip(); g.translate(0, e); g.scale(1, -.2); g.translate(0, -e);
        B.forEach(b => drawBurst(g, b, .5)); g.restore();
      }
      g.globalCompositeOperation = 'source-over';
      const pool = (cx, r, c, a) => { g.save(); g.translate(cx, floor); g.scale(1, .16); glow(g, 0, 0, r, c, a); g.restore(); };
      pool(lay.x, h * 1.15, '#2fb9d0', .3 + light * .35); pool(q.x, h * .44 * (1 - q.lift / h), '#000407', .9);
      for (const o of P) if (o.smoke) { const v = o.t / o.max; glow(g, o.x, o.y, o.s * (1 + v * 1.8), '#a9c4cf', (1 - v) * o.smoke * Math.min(1, o.t * 14)); }
      if (trail.length > 1) { // one smooth tapering streak behind the rocket
        g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
        for (const [c, w, a] of [['#ff9a3d', .085, .3], ['#fff0c0', .032, .75]]) { g.strokeStyle = c; for (let i = 1; i < trail.length; i++) { const A = trail[i - 1], Z = trail[i], f = 1 - (t - Z[3]) / .7; g.globalAlpha = a * f * f; g.lineWidth = Math.max(.8, rh * w * Z[2] * (.35 + .65 * f)); g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(Z[0], Z[1]); g.stroke(); } }
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      }
      if (rocket) {
        const fly = rocket.fly, up = (floor - rocket.y) / h;
        pool(rx, rh * .28 * clamp(1 - up), '#000407', .85 * clamp(1 - up * 2));
        if (fly !== undefined) { // flame: three stretched dots, white hot in the middle
          const f = rocket.sc * smooth(0, .12, fly) * (.9 + .1 * Math.sin(T * 63) + .06 * Math.sin(T * 97)); g.save(); g.globalCompositeOperation = 'lighter'; g.translate(rocket.x, rocket.y); g.rotate(rocket.rot);
          for (const [w, l, y, c, a] of [[.34, .5, .04, '#ff8a2a', .75], [.17, .36, .02, '#ffd27a', .95], [.085, .24, -.02, '#ffffff', 1]]) { g.save(); g.translate(0, rh * y * f); g.scale(w, l); glow(g, 0, 0, rh * f, c, a); g.restore(); }
          g.restore();
          pool(rx, h * .7, '#ffb65c', .5 * clamp(1 - up * 1.4));
        }
        if (fly !== undefined) drawRocket(g, rocket.x, rocket.y, rocket.sc, rocket.rot, 0);
      }
      const near = rocket && rocket.fly !== undefined ? .35 * (1 - rocket.fly) : 0;
      if (rig) drawLatch(g, rig, p, Math.min(.6, light * .55 + near), holding && t > .3 ? (c, un) => { c.save(); c.scale(un, un); drawRocket(c, 0, -GRIP * u, 1, swing.v, 1); c.restore(); } : null);
      if (rocket && rocket.fly === undefined) drawRocket(g, rocket.x, rocket.y, 1, rocket.rot, left); // standing: in front of his arm, so the number always shows
      g.globalCompositeOperation = 'lighter';
      if (lit) { glow(g, tip[0], tip[1], rh * (.13 + .03 * Math.sin(T * 40)), '#ffb65c', .9); glow(g, tip[0], tip[1], rh * .05, '#ffffff', 1); }
      g.lineCap = 'round';
      for (const o of P) if (!o.smoke) { const a = 1 - o.t / o.max; g.globalAlpha = a; g.strokeStyle = o.c; g.lineWidth = o.s * (.4 + .6 * a); g.beginPath(); g.moveTo(o.x - o.vx * 1.8, o.y - o.vy * 1.8); g.lineTo(o.x + .01, o.y); g.stroke(); }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    return { frame, layout, reset(from = 0) { reset(false); lt = from; cyc = 0; P.length = B.length = 0; light = 0; clawX = null; swing.snap(0); }, stillAt: T_BOOM + .68 };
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
      size(); ready = true; if (rm.matches) still(); else { sc.reset(.3); go(); }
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
