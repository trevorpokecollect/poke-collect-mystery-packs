/* Holiday page hero (Dec 7 2026, Trevor: "animate the banner way better"). Latch, on the same articulated rig as the
   home banners (springs, IK arms, clamp claws, face states), catches today's gift, shakes it, sets it down, pulls the
   ribbon, and holds up what pops out (Cardbits, Sparks or a real card, in turn), then a "+10 Entries" tag rises.
   Rig parts are copied from public/site/assets/cardbit-hero-scenes.js so the home banners stay untouched.
   Mount: <div class="hd-stage" data-hero='{"rig":url,"box":url,...,"door":7,"entries":10}'>. Decorative only; it never
   grants anything. Pauses off screen and in hidden tabs; reduced motion draws one still frame. */
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, t) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
  const easeOut = t => 1 - Math.pow(1 - clamp(t), 3);
  const easeIO = k => (k = clamp(k)) < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  const backOut = t => { t = clamp(t); const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
  const rnd = (i, k = 1) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${clamp(a)})`; };
  const CY = '#45e3ec', GOLD = '#ffb65c', BLUE = '#4aa8ff';
  const cache = new Map();
  function image(url) {
    if (!url) return Promise.resolve(null);
    if (!cache.has(url)) cache.set(url, new Promise(res => { const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => res(null); im.src = url; }));
    return cache.get(url);
  }
  /* ---------- springs ---------- */
  class Spring {
    constructor(v, k = 170, z = .5) { this.v = v; this.t = v; this.vel = 0; this.k = k; this.z = z; }
    step(dt) { const c = 2 * this.z * Math.sqrt(this.k), n = Math.max(1, Math.ceil(dt * 240)), h = dt / n; for (let i = 0; i < n; i++) { this.vel += (-this.k * (this.v - this.t) - c * this.vel) * h; this.v += this.vel * h; } return this.v; }
    snap(v) { this.v = this.t = v; this.vel = 0; }
  }

  /* ---------- Latch rig (traced parts of cardbit-latch-rig-cut.webp) ---------- */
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
  let paths = null;
  const REST = [68, 380, 0, 0];
  const BASE = [112, 264], ELBOW = [86, 310], WRIST = [68, 380];
  const UPPER = Math.hypot(ELBOW[0] - BASE[0], ELBOW[1] - BASE[1]);
  const LOWER = Math.hypot(WRIST[0] - ELBOW[0], WRIST[1] - ELBOW[1]);
  const EYES = [[[173, 182], [240, 194], [240, 212], [173, 205]], [[282, 193], [352, 171], [352, 205], [282, 214]]];

  function face(g, f) {
    const grad = g.createLinearGradient(150, 0, 370, 0);
    grad.addColorStop(0, '#303237'); grad.addColorStop(1, '#25272b');
    g.save(); g.filter = 'blur(3px)'; g.fillStyle = grad; g.beginPath(); g.roundRect(158, 156, 208, 102, 22); g.fill(); g.restore();
    g.save(); g.translate((f.look || 0) * 12, (f.lookY || 0) * 8);
    g.fillStyle = '#f5faff'; g.strokeStyle = '#f5faff'; g.lineCap = 'round';
    const glow = f.glow || 0;
    if (glow) { g.shadowColor = f.glowColor || CY; g.shadowBlur = 14 * glow; }
    EYES.forEach((q, side) => {
      const cx = (q[0][0] + q[1][0]) / 2, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
      g.save();
      if (f.dizzy > .5) {
        g.lineWidth = 9; const r = 13, a = (f.spin || 0) * (side ? -1 : 1);
        g.translate(cx, cy); g.rotate(a);
        g.beginPath(); g.moveTo(-r, -r); g.lineTo(r, r); g.moveTo(r, -r); g.lineTo(-r, r); g.stroke();
      } else if (f.wow > .5) {
        g.beginPath(); g.ellipse(cx, cy, 20, 24 * Math.max(.1, f.open ?? 1), 0, 0, TAU); g.fill();
      } else if (f.happy > .5) {
        g.lineWidth = 11; g.beginPath(); g.moveTo(q[0][0] + 6, cy + 9); g.quadraticCurveTo(cx, cy - 18, q[1][0] - 6, cy + 9); g.stroke();
      } else {
        const sq = (f.open ?? 1) * (1 - (f.squint || 0) * .5);
        g.translate(cx, cy); g.scale(1, Math.max(.07, sq)); g.translate(-cx, -cy);
        g.beginPath(); q.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill();
      }
      g.restore();
    });
    g.shadowBlur = 0;
    const grin = f.grin || 0;
    if (f.wow > .5) { g.beginPath(); g.ellipse(287, 236, 10, 13, 0, 0, TAU); g.fill(); }
    else if (f.dizzy > .5) { g.lineWidth = 4.5; g.beginPath(); for (let i = 0; i <= 8; i++) g.lineTo(262 + i * 6, 236 + (i % 2 ? -4 : 4)); g.stroke(); }
    else if (grin > .05) { g.beginPath(); g.moveTo(256, 226); g.quadraticCurveTo(286, 226 + 32 * grin, 316, 222); g.quadraticCurveTo(286, 230 + 7 * grin, 256, 226); g.fill(); }
    else if (grin < -.05) { g.lineWidth = 4.5; g.beginPath(); g.moveTo(266, 240); g.quadraticCurveTo(288, 230, 308, 238); g.stroke(); }
    else { g.lineWidth = 4.5; g.beginPath(); g.moveTo(264, 241); g.quadraticCurveTo(290, 244, 310, 228); g.stroke(); }
    g.restore();
  }
  function solve(goal) {
    const dx = goal[0] - BASE[0], dy = goal[1] - BASE[1];
    const d = clamp(Math.hypot(dx, dy), Math.abs(UPPER - LOWER) + .2, UPPER + LOWER - .2);
    const dir = Math.atan2(dy, dx), angle = dir + Math.acos(clamp((UPPER * UPPER + d * d - LOWER * LOWER) / (2 * UPPER * d), -1, 1));
    const el = [BASE[0] + Math.cos(angle) * UPPER, BASE[1] + Math.sin(angle) * UPPER];
    const wr = [BASE[0] + Math.cos(dir) * d, BASE[1] + Math.sin(dir) * d];
    return { el, wr, ua: angle - Math.atan2(ELBOW[1] - BASE[1], ELBOW[0] - BASE[0]), la: Math.atan2(wr[1] - el[1], wr[0] - el[0]) - Math.atan2(WRIST[1] - ELBOW[1], WRIST[0] - ELBOW[0]), goal };
  }
  function drawRig(g, img, p) {
    paths ||= Object.fromEntries(Object.entries(traces).map(([k, v]) => [k, new Path2D(v)]));
    const s = p.h / 500, sq = p.squash || 1;
    g.save(); g.translate(p.x, p.floor); g.scale(s / Math.sqrt(sq), s * sq); g.translate(-260, -540);
    const part = k => { g.save(); g.clip(paths[k]); g.drawImage(img, 0, 0, 520, 576); g.restore(); };
    const mirrored = (side, fn) => { g.save(); if (side) { g.translate(520, 0); g.scale(-1, 1); } fn(); g.restore(); };
    const pivot = (x, y, a, fn) => { g.save(); g.translate(x, y); g.rotate(a); g.translate(-x, -y); fn(); g.restore(); };
    const tile = (k, rest, at, a) => { g.save(); g.translate(at[0], at[1]); g.rotate(a); g.translate(-rest[0], -rest[1]); part(k); g.restore(); };
    for (let side = 0; side < 2; side++) mirrored(side, () => {
      const lift = (side ? 1 : -1) * (p.step || 0);
      g.save(); g.translate(0, -Math.max(0, lift) * 16); pivot(179, 436, lift * .14, () => { part('leg'); part('shoe'); }); g.restore();
    });
    const arms = [solve(p.left || REST), solve(p.right || REST)];
    pivot(260, 430, p.lean || 0, () => {
      g.save(); g.translate(0, -(p.bob || 0));
      arms.forEach((a, side) => mirrored(side, () => tile('upper', BASE, BASE, a.ua)));
      part('shell');
      g.save(); g.translate(373, 100); g.rotate(p.tileRot || 0); g.translate(0, -(p.tileHop || 0)); g.translate(-373, -100); part('tile'); g.restore();
      // Santa hat (the same hat as the page's static Latch), riding the head so it follows lean, bob and squash.
      if (p.hat) { g.save(); g.translate(240, 42); g.rotate(-.1 + (p.tileRot || 0) * .25); g.translate(0, -(p.tileHop || 0) * .25); g.drawImage(p.hat, -95, -70, 190, 133); g.restore(); }
      face(g, p.face || {});
      arms.forEach((a, side) => mirrored(side, () => {
        g.fillStyle = '#2c323a'; g.beginPath(); g.arc(a.el[0], a.el[1], 12, 0, TAU); g.fill();
        const wa = a.goal[2] || 0, op = a.goal[3] || 0;
        const held = () => { g.save(); g.translate(a.wr[0], a.wr[1]); g.rotate(wa); g.translate(18, 52); g.rotate(-wa - (p.lean || 0) + (p.hold.tilt || 0)); p.hold.draw(g); g.restore(); };
        // A big held item (a pack) goes behind the forearm and claw; a small one (a Cardbit) goes in front of the forearm, behind the jaws.
        if (p.hold && p.hold.side === side && p.hold.behind) held();
        tile('lower', ELBOW, a.el, a.la);
        g.save(); g.translate(a.wr[0], a.wr[1]); g.rotate(wa); g.translate(-68, -380);
        g.fillStyle = '#24292c'; g.beginPath(); g.ellipse(68, 383, 28, 14, 0, 0, TAU); g.fill();
        // Held item sits in the jaw opening (about 86,430 in claw space) behind both jaws, so the pincers close over its edge.
        if (p.hold && p.hold.side === side && !p.hold.behind) { g.restore(); held(); g.save(); g.translate(a.wr[0], a.wr[1]); g.rotate(wa); g.translate(-68, -380); }
        pivot(68, 380, op, () => part('jawA')); pivot(72, 380, -op, () => part('jawB'));
        g.restore();
      }));
      g.restore();
    });
    g.restore();
  }
  // Rig point (520 space, unmirrored) to screen, honouring lean, bob and squash.
  function rigToScreen(p, rx, ry) {
    const s = p.h / 500, sq = p.squash || 1, a = p.lean || 0;
    let x = rx - 260, y = ry - 430 - (p.bob || 0);
    const c = Math.cos(a), si = Math.sin(a); const xr = x * c - y * si, yr = x * si + y * c; x = xr; y = yr + (430 - 540);
    return [p.x + x * s / Math.sqrt(sq), p.floor + y * s * sq];
  }

  /* A Latch performer: springs for arms, lean, squash, look, and a lagging antenna tile. */
  function Latch() {
    const sp = (v, k, z) => new Spring(v, k, z);
    const a = {
      sq: sp(1, 320, .28), lean: sp(0, 150, .42), tileY: sp(0, 420, .14), tileR: sp(0, 320, .13), look: sp(0, 140, .72), lookY: sp(0, 140, .72),
      arm: [0, 1].map(() => [sp(68, 160, .5), sp(380, 160, .5), sp(0, 160, .5), sp(0, 260, .55)]),
      lift: 0, step: 0, autoLook: true, face: { happy: 0, grin: .25, wow: 0, dizzy: 0, squint: 0, glow: 0 },
      _nb: 1.4, _bl: -9, _dbl: false, _sacc: 0, _pl: 0, _pvl: 0, _plean: 0, last: null, open: 1
    };
    a.arms = (L, R, k) => { [L, R].forEach((goal, s) => { if (!goal) return; a.arm[s].forEach((S, i) => { S.t = goal[i]; S.k = i === 3 ? 260 : (k || 160); }); }); };
    a.reset = () => { a.arm.forEach(arm => arm.forEach((S, i) => S.snap(REST[i]))); [a.sq].forEach(S => S.snap(1)); [a.lean, a.tileY, a.tileR, a.look, a.lookY].forEach(S => S.snap(0)); a.lift = 0; a._pl = 0; a._pvl = 0; a.step = 0; Object.assign(a.face, { happy: 0, grin: .25, wow: 0, dizzy: 0, squint: 0, glow: 0 }); a.autoLook = true; };
    a.update = (dt, T, h) => {
      if (T > a._nb) { a._bl = T; a._dbl = Math.random() < .22; a._nb = T + 2.2 + Math.random() * 3; }
      const bt = T - a._bl; let open = 1;
      if (bt >= 0 && bt < .13) open = Math.abs(bt - .065) / .065; else if (a._dbl && bt > .2 && bt < .33) open = Math.abs(bt - .265) / .065;
      a.open = Math.max(.06, open);
      if (a.autoLook && T > a._sacc) { a._sacc = T + 1.1 + Math.random() * 2.2; a.look.t = (Math.random() - .5) * .9; a.lookY.t = (Math.random() - .45) * .5; }
      // Take-off and landing feed squash and the antenna tile.
      const vl = (a.lift - a._pl) / Math.max(dt, 1e-3), al = (vl - a._pvl) / Math.max(dt, 1e-3);
      if (a._pl > 1 && a.lift <= .01) { a.sq.vel -= 2.6; a.tileY.vel -= 60; }
      else if (a._pl <= .01 && a.lift > 1) { a.sq.vel += 1.6; }
      a.tileY.vel -= clamp(al, -4000, 4000) * dt * (500 / Math.max(40, h || 200)) * .5;
      a._pl = a.lift; a._pvl = vl;
      const lv = (a.lean.v - a._plean) / Math.max(dt, 1e-3); a._plean = a.lean.v; a.tileR.vel -= clamp(lv, -12, 12) * dt * 30;
      [a.sq, a.lean, a.look, a.lookY, a.tileY, a.tileR, ...a.arm.flat()].forEach(S => S.step(dt));
      a.tileY.v = clamp(a.tileY.v, -26, 30); a.tileR.v = clamp(a.tileR.v, -.6, .6);
    };
    a.pose = (x, floor, h, T) => ({ x, floor: floor - a.lift, h, lean: a.lean.v, bob: 2.2 * Math.sin(T * 2.3), squash: a.sq.v * (1 + .012 * Math.sin(T * 2.3)), step: a.step,
      left: a.arm[0].map(S => S.v), right: a.arm[1].map(S => S.v), tileHop: a.tileY.v, tileRot: a.tileR.v,
      face: { ...a.face, open: a.open, look: a.look.v, lookY: a.lookY.v, spin: T * 9 } });
    let off = null;
    a.draw = (g, img, x, floor, h, T, o = {}) => {
      const p = a.pose(x, floor, h, T); a.last = p;
      if (!img) return p;
      const dpr = g.canvas._dpr || 1, ow = Math.ceil(h * 1.7), oh = Math.ceil(h * 1.55);
      off ||= document.createElement('canvas');
      if (off.width !== Math.ceil(ow * dpr) || off.height !== Math.ceil(oh * dpr)) { off.width = Math.ceil(ow * dpr); off.height = Math.ceil(oh * dpr); }
      const og = off.getContext('2d');
      og.setTransform(1, 0, 0, 1, 0, 0); og.clearRect(0, 0, off.width, off.height); og.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawRig(og, img, { ...p, x: ow / 2, floor: oh * .93, hold: o.hold, hat: o.hat });
      if (o.holo) {
        og.globalCompositeOperation = 'source-atop';
        const hg = og.createLinearGradient(0, 0, ow, oh);
        for (let j = 0; j <= 6; j++) hg.addColorStop(j / 6, `hsla(${(T * 140 + j * 60) % 360},95%,62%,${.5 * o.holo})`);
        og.fillStyle = hg; og.fillRect(0, 0, ow, oh); og.globalCompositeOperation = 'source-over';
      }
      if (o.flash) { og.globalCompositeOperation = 'source-atop'; og.fillStyle = `rgba(255,255,255,${o.flash})`; og.fillRect(0, 0, ow, oh); og.globalCompositeOperation = 'source-over'; }
      g.save();
      if (o.alpha != null) g.globalAlpha *= o.alpha;
      if (o.glow) { g.shadowColor = o.glow; g.shadowBlur = o.glowBlur || 22; }
      if (o.clipY != null) { g.beginPath(); g.rect(x - ow, o.clipY, ow * 2, oh * 2); g.clip(); }
      g.drawImage(off, p.x - ow / 2, p.floor - oh * .93, ow, oh);
      g.restore();
      return p;
    };
    a.hand = side => { const p = a.last; if (!p) return [0, 0]; const w = solve(side ? p.right : p.left).wr; const rx = side ? 520 - w[0] : w[0]; return rigToScreen(p, rx, w[1] + 46); };
    a.point = (rx, ry) => a.last ? rigToScreen(a.last, rx, ry) : [0, 0];
    return a;
  }
  const hop = (k, k0, d, h) => (k > k0 && k < k0 + d) ? h * 4 * ((k - k0) / d) * (1 - (k - k0) / d) : 0;

  /* ---------- particles ---------- */
  function Fx() {
    const P = [];
    const fx = {
      P,
      add(o) { if (P.length < 340) P.push(Object.assign({ k: 'spark', x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, s: 3, c: '#fff', gy: 0, drag: .94 }, o)); },
      burst(x, y, n, c, spd = 5, o = {}) { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = spd * (.25 + Math.random() * .75); fx.add(Object.assign({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, max: .5 + Math.random() * .7, s: 2 + Math.random() * 3, c: Math.random() < .3 ? '#fff' : c }, o)); } },
      wave(x, y, c, r1, w = 3, max = .8) { fx.add({ k: 'wave', x, y, c, r1, w, max }); },
      confetti(x, y, n, cols, spd = 8) { for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (Math.random() - .5) * 2.4, v = spd * (.4 + Math.random() * .8); fx.add({ k: 'conf', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gy: .22, drag: .985, max: 1.6 + Math.random(), s: 4 + Math.random() * 4, c: cols[i % cols.length], r: Math.random() * 6, vr: (Math.random() - .5) * .5 }); } },
      // Bits that burst out, then home in on a target (a point or a function returning one).
      home(x, y, n, cols, target, o = {}) { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = (o.spd || 4) * (.3 + Math.random() * .9); fx.add(Object.assign({ k: 'home', x: x + (Math.random() - .5) * (o.w || 0), y: y + (Math.random() - .5) * (o.h || 0), vx: Math.cos(a) * v, vy: Math.sin(a) * v, max: 4, out: (o.out || .22) + Math.random() * .15, s: 2 + Math.random() * 2.6, c: cols[i % cols.length], target, onArrive: o.onArrive }, o.extra || {})); } },
      step(dt) {
        const f = Math.min(3, dt * 60);
        for (let i = P.length - 1; i >= 0; i--) {
          const p = P[i]; p.life += dt;
          if (p.life >= p.max) { P.splice(i, 1); continue; }
          p.px = p.x; p.py = p.y;
          if (p.k === 'home') {
            if (p.life < p.out) { p.x += p.vx * f; p.y += p.vy * f; p.vx *= Math.pow(.9, f); p.vy *= Math.pow(.9, f); }
            else { const t = typeof p.target === 'function' ? p.target() : p.target; const dx = t[0] - p.x, dy = t[1] - p.y; p.vx = (p.vx + dx * .035 * f) * Math.pow(.8, f); p.vy = (p.vy + dy * .035 * f) * Math.pow(.8, f); p.x += p.vx * f; p.y += p.vy * f; if (Math.hypot(dx, dy) < 7) { p.onArrive?.(p); P.splice(i, 1); continue; } }
          } else if (p.k !== 'wave') { p.x += p.vx * f; p.y += p.vy * f; p.vx *= Math.pow(p.drag, f); p.vy = p.vy * Math.pow(p.drag, f) + p.gy * f; if (p.r != null) p.r += p.vr * f; }
        }
      },
      draw(g, gpu) {
        g.save(); const SG = gpu && window.CardbitStage?.glow;
        for (const p of P) {
          const a = 1 - p.life / p.max;
          if (p.k === 'conf') { g.globalCompositeOperation = 'source-over'; g.globalAlpha = clamp(a * 2); g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.scale(1, Math.abs(Math.cos(p.r * 1.7)) + .2); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); g.restore(); continue; }
          g.globalCompositeOperation = 'lighter';
          if (p.k === 'wave') { if (gpu) continue; const k = easeOut(p.life / p.max); g.globalAlpha = a; g.strokeStyle = p.c; g.lineWidth = p.w * a + .5; g.beginPath(); g.arc(p.x, p.y, 6 + (p.r1 - 6) * k, 0, TAU); g.stroke(); continue; }
          g.globalAlpha = p.k === 'home' ? .95 : a;
          if (p.px != null && p.k === 'home') { g.strokeStyle = p.c; g.lineWidth = p.s * .55; g.beginPath(); g.moveTo(p.px, p.py); g.lineTo(p.x, p.y); g.stroke(); }
          if (SG && p.k === 'spark') { const gs = p.s * 5; g.strokeStyle = p.c; g.lineWidth = p.s * .7; g.beginPath(); g.moveTo(p.x - p.vx * 2.5, p.y - p.vy * 2.5); g.lineTo(p.x, p.y); g.stroke(); g.drawImage(SG(p.c), p.x - gs / 2, p.y - gs / 2, gs, gs); continue; }
          g.fillStyle = p.c; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
        }
        g.restore();
      },
      // Live shockwaves in the shape CardbitStage.effects takes (GPU rings like the pack opening).
      waves() { const out = []; for (const p of P) if (p.k === 'wave') { const k = easeOut(p.life / p.max); out.push({ x: p.x, y: p.y, r: 6 + (p.r1 - 6) * k, a: 1 - p.life / p.max, c: p.c }); } return out; },
      clear() { P.length = 0; }
    };
    return fx;
  }

  function glow(g, x, y, r, color, a) { if (a <= 0 || r <= 0) return; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, hexA(color, a)); gr.addColorStop(1, hexA(color, 0)); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  function shadow(g, x, y, w, a = .5) { if (!(w > 0)) return; const r = g.createRadialGradient(x, y, 0, x, y, w); r.addColorStop(0, `rgba(0,0,0,${a})`); r.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.translate(x, y); g.scale(1, .2); g.translate(-x, -y); g.fillStyle = r; g.beginPath(); g.arc(x, y, w, 0, TAU); g.fill();
    /* SITE */ const c = g.createRadialGradient(x, y, 0, x, y, w * .55); c.addColorStop(0, `rgba(1,6,9,${Math.min(.85, a * 1.3)})`); c.addColorStop(.6, `rgba(1,6,9,${a * .45})`); c.addColorStop(1, 'rgba(1,6,9,0)'); g.fillStyle = c; g.beginPath(); g.arc(x, y, w * .55, 0, TAU); g.fill(); g.restore(); } // contact shadow: a tight dark core where the feet touch the floor (Trevor, Dec 1)
  function rays(g, x, y, len, a, color, T, n = 14) {
    if (a <= 0) return; g.save(); g.globalCompositeOperation = 'lighter'; g.translate(x, y); g.rotate(T * .25);
    for (let i = 0; i < n; i++) { g.rotate(TAU / n); const gr = g.createLinearGradient(0, 0, len, 0); gr.addColorStop(0, color === 'holo' ? `hsla(${(T * 120 + i * 26) % 360},95%,70%,${.38 * a})` : hexA(color, .38 * a)); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(len, -len * .06); g.lineTo(len, len * .06); g.fill(); }
    g.restore();
  }
  function sparkle(g, x, y, r, color, a = 1) {
    if (r <= 0 || a <= 0) return; g.save(); g.globalAlpha *= a; g.globalCompositeOperation = 'lighter'; g.translate(x, y); g.fillStyle = color;
    g.beginPath(); for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * .22 : r, an = i * Math.PI / 4; g.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } g.closePath(); g.fill(); g.restore();
  }

  function rrect(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

  /* ---------- the scene ---------- */
  const easeIn = t => (t = clamp(t)) * t;
  const GOLDS = ['#ffd27a', '#ffb65c', '#fff3c4'], CONF = ['#ff4d5e', '#ffd27a', '#2fd47f', '#38e6e1', '#ffffff', '#f0a637'];
  // Arm goals for side 0 (screen left); side 1 is mirrored by the rig. [wristX, wristY, clawAngle, jawOpen]
  const CATCH = [150, 300, -1.45, .5], HUG = [150, 312, -1.45, .12], DOWN = [150, 398, -1.6, .14], DOWN_OPEN = [150, 392, -1.6, .45];
  const EASY = [100, 368, -.4, .1], REACH = [196, 344, -1.5, .42], YANK = [70, 150, -1.3, .05], CHEER = [70, 150, -1.3, .4];
  const T_DROP = .35, T_CATCH = 1.1, T_SHAKE = 1.55, T_SHAKE_END = 2.95, T_SET = 3.6, T_REACH = 4.15, T_GRAB = 4.45, T_POP = 4.7,
    T_UP = 5.55, T_TAG = 6.3, T_AWAY = 7.35, T_WAVE = 7.75, T_BOXOUT = 8.3, CYCLE = 9.6;
  // Box art space is 320 x 320 (box-red.webp). Lid = (20,25)-(300,202); open base = (32,160)-(287,316).
  function holidayScene(art, opts) {
    const L = Latch(), fx = Fx();
    let lt = 0, cyc = 0, box = null, lid = null, popped = false, caught = false, released = false, tagged = false, away = false, puffed = false, lastHands = null;
    const reset = adv => { lt = 0; if (adv) cyc++; box = { x: 0, y: 0, vy: 0, rot: 0, held: false, open: false, alpha: 1, floor: false }; lid = null; popped = caught = released = tagged = away = puffed = false; fx.clear(); L.reset(); };
    reset();
    const lay = (W, H) => { const m = W < 440, lh = m ? clamp(H * .56, 84, 170) : clamp(H * .6, 84, 220); return { m, lh, lx: W * (m ? .5 : .47), floor: H - (m ? 18 : 24), bs: lh * .54 }; };
    function drawBox(g, cx, bottom, S, o) {
      const k = S / 320, x0 = cx - S / 2, y0 = bottom - 316 * k;
      g.save(); g.globalAlpha *= o.alpha ?? 1;
      if (o.rot) { g.translate(cx, bottom - S * .45); g.rotate(o.rot); g.translate(-cx, -(bottom - S * .45)); }
      if (o.open) {
        const gy = y0 + 172 * k;
        g.save(); g.globalCompositeOperation = 'lighter'; glow(g, cx, gy, S * (.7 + .1 * Math.sin(o.T * 6)), '#ffd27a', .55 * (o.light ?? 1)); g.restore();
        if (art.base) g.drawImage(art.base, x0 + 32 * k, y0 + 160 * k, 255 * k, 156 * k);
      } else if (art.box) g.drawImage(art.box, x0, y0, S, S);
      if (o.door) { // today's door number on a little gift tag
        g.save(); g.translate(x0 + 232 * k, y0 + 258 * k); g.rotate(-.14);
        const w = 80 * k, h = 54 * k; g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 6 * k; g.shadowOffsetY = 2 * k;
        g.fillStyle = '#fbf6ea'; rrect(g, -w / 2, -h / 2, w, h, 8 * k); g.fill(); g.shadowColor = 'transparent';
        g.fillStyle = '#c4162c'; g.font = `800 ${Math.round(40 * k)}px "Cardbit Outfit","Outfit",system-ui,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(o.door), 0, 1 * k);
        g.restore();
      }
      g.restore();
    }
    function reward(g, x, y, size, T, a = 1) {
      const kind = cyc % 3, im = kind === 0 ? art.bits : kind === 1 ? art.sparks : art.card;
      if (!im) return;
      const ar = (im.naturalHeight || im.height || 1) / (im.naturalWidth || im.width || 1), h = size * (kind === 2 ? 1.05 : 1), w = h / ar;
      g.save(); g.globalAlpha *= a; g.translate(x, y); g.rotate(Math.sin(T * 2.6) * .08); g.scale(.86 + .14 * Math.abs(Math.cos(T * 1.7)), 1);
      g.shadowColor = kind === 1 ? 'rgba(255,190,90,.9)' : 'rgba(120,240,255,.85)'; g.shadowBlur = size * .28;
      if (kind === 2) { g.fillStyle = '#fff'; rrect(g, -w / 2 - 2, -h / 2 - 2, w + 4, h + 4, w * .07); g.fill(); g.shadowColor = 'transparent'; }
      g.drawImage(im, -w / 2, -h / 2, w, h);
      g.restore();
    }
    function frame(g, W, H, dt, T) {
      lt += dt; if (lt >= CYCLE) reset(true);
      const t = lt, Ly = lay(W, H), S = Ly.bs, h = Ly.lh;
      let left = REST, right = REST, lean = 0, sqT = 1, armK = 170;
      const f = L.face; L.autoLook = false; f.happy = 0; f.wow = 0; f.grin = .3; f.squint = 0; f.glow = 0; L.lift = 0;
      // ---- pose by beat ----
      if (t < T_DROP + .25) { L.autoLook = true; }
      else if (t < T_CATCH) { left = right = CATCH; L.look.t = 0; L.lookY.t = -.9 + smooth(T_DROP, T_CATCH, t) * .9; f.wow = t > .8 ? 1 : 0; sqT = t > T_CATCH - .2 ? .94 : 1; }
      else if (t < T_SHAKE) { left = right = HUG; f.wow = t < T_CATCH + .25 ? 1 : 0; f.happy = t >= T_CATCH + .25 ? 1 : 0; f.grin = .8; L.lookY.t = .3; }
      else if (t < T_SHAKE_END) { const j = t > T_SHAKE + .3 && t < T_SHAKE_END - .2 ? Math.sin(T * 40) * 7 : 0; left = [64 + j, 250, -1.3, .1]; right = [196 + j, 300, -1.55, .1]; lean = .11; f.happy = 1; f.grin = 1; L.look.t = -.8; L.lookY.t = -.2; armK = 260; }
      else if (t < T_SET) { left = right = DOWN; L.look.t = 0; L.lookY.t = .8; f.grin = .4; }
      else if (t < T_REACH) { left = right = t < T_SET + .15 ? DOWN_OPEN : EASY; L.lookY.t = .7; f.squint = .55; f.grin = .6; sqT = .95; lean = -.03; }
      else if (t < T_POP) { left = t < T_GRAB ? REACH : [196, 344, -1.5, .04]; right = EASY; L.look.t = -.2; L.lookY.t = .7; f.squint = .4; f.grin = .7; sqT = t > T_GRAB ? .88 : .95; lean = .05; }
      else if (t < T_UP) { const k = t - T_POP; left = k < .3 ? YANK : CHEER; right = k < .15 ? EASY : CHEER; armK = k < .3 ? 300 : 190; f.wow = k < .45 ? 1 : 0; f.happy = k >= .45 ? 1 : 0; f.grin = 1; L.look.t = 0; L.lookY.t = -.6; lean = -.04; }
      else if (t < T_AWAY + .2) { const w = Math.sin(T * 11) * 12; left = [70, 150 + w, -1.3, .4]; right = [70, 150 - w, -1.3, .4]; f.happy = 1; f.grin = 1; f.glow = 1; f.glowColor = cyc % 3 === 1 ? '#ffd27a' : '#bdf6ff'; L.lookY.t = -.5;
        L.lift = hop(t, T_UP + .1, .42, h * .13) + hop(t, T_UP + .62, .42, h * .1); }
      else if (t < T_BOXOUT + .6) { const w = Math.sin(T * 9) * .35; left = REST; right = [80, 175, -1.2 + w, .3]; f.happy = 1; f.grin = .9; L.look.t = .3; L.lookY.t = -.1; }
      else { L.autoLook = true; }
      L.arms(left, right, armK); L.sq.t = sqT; L.lean.t = lean; L.update(dt, T, h);
      // ---- gift ----
      const hands = lastHands, mid = hands ? [(hands[0][0] + hands[1][0]) / 2, (hands[0][1] + hands[1][1]) / 2] : [Ly.lx, Ly.floor - h * .5];
      if (t >= T_DROP && t < T_CATCH) { const k = (t - T_DROP) / (T_CATCH - T_DROP); box.x = mid[0] + (1 - k) * h * .12 * Math.sin(T * 5); box.y = mix(-S * .2, mid[1] + S * .42, easeIn(k)); box.rot = (1 - k) * .35 * Math.sin(T * 7); }
      else if (t >= T_CATCH && t < T_SET) {
        if (!caught) { caught = true; L.sq.vel -= 1.6; L.tileY.vel -= 50; fx.burst(mid[0], mid[1] - S * .3, 14, '#ffffff', 3, { gy: .06 }); fx.burst(mid[0], mid[1], 6, '#ffd27a', 2.5); }
        box.x = mid[0]; box.y = Math.min(Ly.floor + 2, mid[1] + S * .42); box.rot = (t < T_CATCH + .3 ? Math.sin((t - T_CATCH) * 30) * .12 * (1 - (t - T_CATCH) / .3) : 0) + lean * .5;
        if (t > T_SHAKE + .3 && t < T_SHAKE_END - .2 && Math.random() < dt * 9) fx.add({ x: box.x + (Math.random() - .5) * S * .8, y: box.y - S * (.3 + Math.random() * .6), vx: (Math.random() - .5) * 1.2, vy: -1.2, max: .6, s: 2.5, c: GOLDS[Math.floor(Math.random() * 3)] });
      } else if (t >= T_SET) {
        if (!released) { released = true; box.vy = 0; }
        if (!box.floor) { box.vy += h * 9 * dt; box.y = Math.min(Ly.floor + 2, box.y + box.vy * dt); box.rot *= .8; if (box.y >= Ly.floor + 2) { box.floor = true; fx.burst(box.x, Ly.floor, 10, '#ffffff', 2.2, { gy: .05 }); L.tileY.vel -= 20; } }
      }
      if (t >= T_POP && !popped) {
        popped = true; box.open = true; const k = S / 320, x0 = box.x - S / 2, y0 = box.y - 316 * k;
        lid = { x: x0 + 160 * k, y: y0 + 113 * k, vx: -h * 1.15, vy: -h * 2.5, r: 0, vr: -5.5, t: 0 };
        L.sq.vel += 2; L.tileY.vel -= 70;
        const oy = y0 + 170 * k; fx.wave(box.x, oy, '#ffe3a0', S * 2.2, 4, .7); fx.burst(box.x, oy, 34, '#ffd27a', 6); fx.confetti(box.x, oy, Ly.m ? 22 : 36, CONF, 9);
      }
      if (lid) { lid.t += dt; lid.vy += h * 6 * dt; lid.x += lid.vx * dt; lid.y += lid.vy * dt; lid.r += lid.vr * dt; }
      if (t >= T_UP && t < T_UP + .05 && !puffed) { puffed = true; fx.confetti(Ly.lx, Ly.floor - h * 1.25, Ly.m ? 18 : 30, CONF, 7); }
      // reward: rises out of the box, then floats above his head
      const head = L.point(260, -130);
      let rw = null;
      if (popped && t < T_AWAY + .35) {
        const k = smooth(T_POP + .15, T_UP, t), oy = box.y - S * .5;
        const x = mix(box.x, head[0], easeIO(k)), y = mix(oy, head[1], easeOut(k)) - Math.sin(k * Math.PI) * h * .12 + (k >= 1 ? Math.sin(T * 3) * 3 : 0);
        const size = h * mix(.16, .42, easeOut(smooth(T_POP + .1, T_POP + .8, t))) * (1 - smooth(T_AWAY, T_AWAY + .35, t));
        rw = { x, y, size, a: smooth(T_POP + .05, T_POP + .3, t) };
      }
      if (t >= T_AWAY && !away) { away = true; const tp = tagPos(Ly); fx.home(head[0], head[1], Ly.m ? 18 : 30, ['#ffffff', ...GOLDS], tp, { spd: 3, out: .12 }); }
      if (t >= T_BOXOUT && !tagged) { tagged = true; fx.burst(box.x, box.y - S * .3, 18, '#ffffff', 3, { gy: .04 }); fx.burst(box.x, box.y - S * .3, 10, '#ffd27a', 3); }
      box.alpha = 1 - smooth(T_BOXOUT, T_BOXOUT + .35, t);
      fx.step(dt);

      // ---- draw ----
      if (rw && t > T_POP) { const ra = smooth(T_POP, T_POP + .3, t) * (1 - smooth(T_AWAY - .1, T_AWAY + .3, t)); rays(g, rw.x, rw.y, h * 1.1, ra, '#ffd27a', T, 16); g.save(); g.globalCompositeOperation = 'lighter'; glow(g, rw.x, rw.y, h * .55, '#ffe9b0', .45 * ra); g.restore(); }
      shadow(g, Ly.lx, Ly.floor, h * .42 * (1 - clamp(L.lift / h)), .38);
      L.draw(g, art.latch, Ly.lx, Ly.floor, h, T, { hat: art.hat, glow: f.glow ? 'rgba(255,225,150,.45)' : null, glowBlur: 18 });
      lastHands = [L.hand(0), L.hand(1)];
      if (t >= T_DROP && box.alpha > 0) {
        if (box.floor || released) shadow(g, box.x, Ly.floor, S * .5, .32 * box.alpha);
        drawBox(g, box.x, box.y, S, { open: box.open, rot: box.rot, alpha: box.alpha, door: opts.door, T, light: 1 - smooth(T_AWAY, T_BOXOUT, t) * .6 });
      }
      if (lid && lid.t < 1.6) { const k = S / 320; g.save(); g.globalAlpha = 1 - smooth(1, 1.6, lid.t); g.translate(lid.x, lid.y); g.rotate(lid.r); if (art.lid) g.drawImage(art.lid, -140 * k, -88 * k, 280 * k, 177 * k); g.restore(); }
      if (rw && rw.size > 1) reward(g, rw.x, rw.y, rw.size, T, rw.a);
      if (t > T_POP - .1 && t < T_POP + .25) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, box.x, box.y - S * .55, S * 2.4, '#fff1c8', .9 * (1 - Math.abs(t - T_POP - .05) / .2)); g.restore(); }
      fx.draw(g, false);
      if (t >= T_TAG && t < T_TAG + 2.4) entriesTag(g, Ly, t - T_TAG, T);
      for (let i = 0; i < 5; i++) { const ph = (T * .7 + i * .37) % 1; if (popped && t < T_AWAY + .3 && rw) sparkle(g, rw.x + Math.cos(i * 1.9 + T) * h * .3, rw.y + Math.sin(i * 2.3 + T) * h * .24, 5 + 4 * Math.sin(ph * Math.PI), '#fff6d8', Math.sin(ph * Math.PI)); }
    }
    const tagPos = Ly => [Ly.lx + Ly.lh * (Ly.m ? .62 : .78), Ly.floor - Ly.lh * 1.02];
    function entriesTag(g, Ly, k, T) {
      if (!opts.entries) return;
      const [x, y0] = tagPos(Ly), pop = backOut(clamp(k / .4)), a = 1 - smooth(1.9, 2.4, k), y = y0 - k * Ly.lh * .12;
      const fs = Math.round(clamp(Ly.lh * .13, 13, 22)), text = `+${opts.entries} Entries`;
      g.save(); g.globalAlpha = a; g.translate(x, y); g.scale(pop, pop);
      g.font = `800 ${fs}px "Cardbit Outfit","Outfit",system-ui,sans-serif`; const tw = g.measureText(text).width, ic = fs * 1.7, pw = tw + ic + fs * 1.2, ph = fs * 2.1;
      g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 12; g.shadowOffsetY = 3;
      const gr = g.createLinearGradient(0, -ph / 2, 0, ph / 2); gr.addColorStop(0, '#ffe08a'); gr.addColorStop(1, '#f0a637');
      g.fillStyle = gr; rrect(g, -pw / 2, -ph / 2, pw, ph, ph / 2); g.fill(); g.shadowColor = 'transparent';
      if (art.ticket) g.drawImage(art.ticket, -pw / 2 + fs * .35, -ic / 2, ic, ic);
      g.fillStyle = '#3a1d00'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, -pw / 2 + fs * .35 + ic + fs * .25, 1);
      g.restore();
    }
    return { frame, reset, stillAt: T_UP + .55 };
  }

  /* ---------- mounting ---------- */
  function svgImage(url, size) {
    return fetch(url).then(r => r.ok ? r.text() : null).then(t => t ? image('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(t.replace('<svg ', `<svg width="${size}" height="${size}" `))) : null).catch(() => null);
  }
  function mount(stage) {
    let cfg; try { cfg = JSON.parse(stage.getAttribute('data-hero') || '{}'); } catch { return; }
    const canvas = document.createElement('canvas'); canvas.className = 'hd-herofx'; canvas.setAttribute('aria-hidden', 'true'); stage.appendChild(canvas);
    const g = canvas.getContext('2d'); if (!g) return;
    const art = {}, rm = matchMedia('(prefers-reduced-motion: reduce)');
    const hatSvg = stage.querySelector('svg.hat');
    const hatUrl = hatSvg ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(hatSvg.outerHTML.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="140" ')) : null;
    const scene = holidayScene(art, { door: cfg.door || 0, entries: cfg.entries || 0 });
    let W = 0, H = 0, T = 0, raf = 0, last = 0, vis = true, ready = false;
    function size() { const r = canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); if (!r.width) return; W = r.width; H = r.height; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); canvas._dpr = dpr; if (ready && (rm.matches || !raf)) still(); }
    function draw(dt) { const dpr = canvas._dpr || 1; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.setTransform(dpr, 0, 0, dpr, 0, 0); try { scene.frame(g, W, H, dt, T); } catch (e) { console.warn('[holiday hero]', e); stop(); } }
    function still() { if (!W) return; scene.reset(); T = 0; const st = 1 / 30; while (T < scene.stillAt) { T += st; draw(st); } }
    function loop(now) { raf = 0; if (!vis || document.hidden || rm.matches) return; const dt = last ? Math.min(.05, (now - last) / 1000) : 1 / 60; last = now; T += dt; draw(dt); raf = requestAnimationFrame(loop); }
    function go() { if (ready && !raf && vis && !document.hidden && !rm.matches) { last = 0; raf = requestAnimationFrame(loop); } }
    function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
    Promise.all([
      image(cfg.rig).then(i => art.latch = i), image(cfg.box).then(i => art.box = i), image(cfg.lid).then(i => art.lid = i), image(cfg.base).then(i => art.base = i),
      image(cfg.bits).then(i => art.bits = i), image(cfg.card).then(i => art.card = i), image(cfg.ticket).then(i => art.ticket = i),
      svgImage(cfg.sparks, 128).then(i => art.sparks = i), image(hatUrl).then(i => art.hat = i)
    ]).then(() => (document.fonts?.ready || Promise.resolve())).then(() => {
      if (!art.latch || !art.box) { canvas.remove(); return; }
      ready = true; stage.classList.add('hd-live'); size();
      if (rm.matches) { still(); return; }
      scene.reset(); T = 0; go();
    });
    new ResizeObserver(size).observe(canvas);
    if ('IntersectionObserver' in window) new IntersectionObserver(e => { vis = e[0].isIntersecting; if (vis) go(); else stop(); }).observe(canvas);
    document.addEventListener('visibilitychange', () => document.hidden ? stop() : go());
    rm.addEventListener?.('change', () => { if (rm.matches) { stop(); still(); } else go(); });
  }
  const run = () => document.querySelectorAll('[data-hero]').forEach(mount);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true }); else run();
})();
