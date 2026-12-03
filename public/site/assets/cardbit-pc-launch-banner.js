/* Cardbit home hero scenes v2: Signal Decode visual language for the four homepage banners (approved Nov 25 2026).
   CardbitHeroScenes.mount(slide, kind, {asset, signal, root}) -> {start, stop, restart, seek, duration, load, ready}.
   Art loads on the first start(), so only the slide on screen (and the next one, preloaded by the carousel) downloads anything.
   Latch is driven by springs (overshoot, follow-through, secondary motion on his antenna tile) instead of fixed poses. */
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
  const TIER = [['Common', '#f4f7ff'], ['Uncommon', '#62e987'], ['Rare', '#538fff'], ['Epic', '#b47aff'], ['Legendary', '#ff9b3c']];
  const FONT = '"Cardbit Outfit","Outfit",system-ui,sans-serif', MONO = 'ui-monospace,"SFMono-Regular",Menlo,Consolas,monospace';
  const GLY = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&@';
  const scramble = (text, k, T) => { const n = Math.floor(clamp(k) * text.length); let s = text.slice(0, n); for (let i = n; i < text.length; i++) s += text[i] === ' ' ? ' ' : GLY[Math.floor(rnd(i, Math.floor(T * 24)) * GLY.length)]; return s; };

  /* ---------- images ---------- */
  const cache = new Map();
  function image(url) {
    if (!url) return Promise.resolve(null);
    if (!cache.has(url)) cache.set(url, new Promise(res => { const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => res(null); im.src = url; }));
    return cache.get(url);
  }
  const xrays = new Map();
  function xray(im) {
    if (!im) return null;
    if (xrays.has(im)) return xrays.get(im);
    let out = null;
    try {
      const w = 220, h = Math.round(w * im.height / im.width), c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0, w, h); const d = x.getImageData(0, 0, w, h), p = d.data;
      for (let i = 0; i < p.length; i += 4) { const e = Math.pow((p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11) / 255, 1.4); p[i] = 10 + e * 150; p[i + 1] = 40 + e * 215; p[i + 2] = 50 + e * 205; }
      x.putImageData(d, 0, 0); out = c;
    } catch { out = null; }
    xrays.set(im, out);
    return out;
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
      drawRig(og, img, { ...p, x: ow / 2, floor: oh * .93, hold: o.hold });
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

  /* ---------- shared decode drawing ---------- */
  function glow(g, x, y, r, color, a) { if (a <= 0 || r <= 0) return; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, hexA(color, a)); gr.addColorStop(1, hexA(color, 0)); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  function floorGrid(g, W, H, y, T, color = CY, cx = W / 2) {
    g.save(); g.beginPath(); g.rect(0, y, W, H - y); g.clip();
    const fg = g.createLinearGradient(0, y, 0, H); fg.addColorStop(0, hexA(color, 0)); fg.addColorStop(1, hexA(color, .06)); g.fillStyle = fg; g.fillRect(0, y, W, H - y);
    g.strokeStyle = hexA(color, .16); g.lineWidth = 1;
    for (let i = 0; i < 7; i++) { const k = (i + (T * .35) % 1) / 7, yy = y + Math.pow(k, 2.2) * (H - y); g.globalAlpha = .25 + k * .75; g.beginPath(); g.moveTo(0, yy); g.lineTo(W, yy); g.stroke(); }
    g.globalAlpha = 1; for (let i = -14; i <= 14; i++) { g.beginPath(); g.moveTo(cx + i * W * .025, y); g.lineTo(cx + i * W * .14, H); g.stroke(); }
    g.restore();
    const line = g.createLinearGradient(0, 0, W, 0); line.addColorStop(0, hexA(color, 0)); line.addColorStop(.6, hexA(color, .5)); line.addColorStop(1, hexA(color, .1));
    g.fillStyle = line; g.fillRect(0, y - 1, W, 1.5);
  }
  function dust(g, W, H, T, n, color = '#bff7fa') { g.save(); g.fillStyle = color; for (let i = 0; i < n; i++) { const z = .3 + rnd(i, 3) * .7, y = ((rnd(i, 2) - T * .02 * z) % 1 + 1) % 1; g.globalAlpha = .06 + .16 * z * (.6 + .4 * Math.sin(T + i)); g.fillRect(rnd(i) * W, y * H, 1.6 * z, 1.6 * z); } g.restore(); }
  function shadow(g, x, y, w, a = .5) { if (!(w > 0)) return; const r = g.createRadialGradient(x, y, 0, x, y, w); r.addColorStop(0, `rgba(0,0,0,${a})`); r.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.translate(x, y); g.scale(1, .2); g.translate(-x, -y); g.fillStyle = r; g.beginPath(); g.arc(x, y, w, 0, TAU); g.fill();
    /* SITE */ const c = g.createRadialGradient(x, y, 0, x, y, w * .55); c.addColorStop(0, `rgba(1,6,9,${Math.min(.85, a * 1.3)})`); c.addColorStop(.6, `rgba(1,6,9,${a * .45})`); c.addColorStop(1, 'rgba(1,6,9,0)'); g.fillStyle = c; g.beginPath(); g.arc(x, y, w * .55, 0, TAU); g.fill(); g.restore(); } // contact shadow: a tight dark core where the feet touch the floor (Trevor, Dec 1)
  function bay(g, x, y, rx, T, e, color = CY) {
    const ry = rx * .22;
    g.save(); g.globalCompositeOperation = 'lighter';
    const rg = g.createRadialGradient(x, y, 0, x, y, rx); rg.addColorStop(0, hexA(color, .12 + .2 * e)); rg.addColorStop(1, hexA(color, 0)); g.fillStyle = rg; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fill();
    g.strokeStyle = hexA(color, .35 + .45 * e); g.lineWidth = 1.6; g.beginPath(); g.ellipse(x, y, rx * .76, ry * .76, 0, 0, TAU); g.stroke();
    g.lineWidth = 2.6; for (let i = 0; i < 36; i++) { if (i % 3 === 0) continue; const a = i / 36 * TAU + T * .5 * (1 + e * 3); g.globalAlpha = .25 + .6 * e * (i % 2 ? 1 : .5); g.beginPath(); g.ellipse(x, y, rx * .95, ry * .95, 0, a, a + .08); g.stroke(); }
    g.restore();
  }
  function beamCone(g, x, y, rx, top, a, color = CY) {
    if (a <= 0) return; g.save(); g.globalCompositeOperation = 'lighter';
    const cg = g.createLinearGradient(0, y, 0, top); cg.addColorStop(0, hexA(color, .2 * a)); cg.addColorStop(1, hexA(color, 0));
    g.fillStyle = cg; g.beginPath(); g.moveTo(x - rx * .76, y); g.lineTo(x + rx * .76, y); g.lineTo(x + rx * .5, top); g.lineTo(x - rx * .5, top); g.closePath(); g.fill(); g.restore();
  }
  function packScan(g, im, xr, x, y, h, scan, beam, o = {}) {
    if (!im) return; const w = h * im.width / im.height;
    g.save(); g.translate(x, y); g.rotate(o.rot || 0); g.scale(o.scale ?? 1, o.scale ?? 1); g.globalAlpha *= o.alpha ?? 1;
    const top = -h / 2, sy = top + h * scan;
    if (o.glow) { g.shadowColor = o.glow; g.shadowBlur = 24; }
    if (scan < 1) { g.save(); g.beginPath(); g.rect(-w, sy, w * 2, h * 2); g.clip(); g.drawImage(im, -w / 2, top, w, h); g.restore(); }
    g.shadowBlur = 0;
    if (scan > 0) {
      g.save(); g.beginPath(); g.rect(-w, top - 4, w * 2, sy - top + 4); g.clip();
      if (xr) g.drawImage(xr, -w / 2, top, w, h); else { g.drawImage(im, -w / 2, top, w, h); g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(30,160,170,.55)'; g.fillRect(-w / 2, top, w, h); }
      g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(69,227,236,.08)'; for (let yy = top; yy < sy; yy += 3) g.fillRect(-w / 2, yy, w, 1);
      g.restore();
    }
    if (o.sheen != null && scan <= 0) { const sx = mix(-w * 1.2, w * 1.2, o.sheen); const sg = g.createLinearGradient(sx - w * .3, top, sx + w * .3, -top); sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(.5, 'rgba(255,255,255,.3)'); sg.addColorStop(1, 'rgba(255,255,255,0)'); g.globalCompositeOperation = 'source-atop'; g.fillStyle = sg; g.fillRect(-w / 2, top, w, h); g.globalCompositeOperation = 'source-over'; }
    if (beam && scan < 1) {
      g.globalCompositeOperation = 'lighter'; const bw = w * 1.6, bh = h * .14, N = 10;
      for (let j = 0; j < N; j++) { const al = Math.pow((j + 1) / N, 2.2) * .34, hg = g.createLinearGradient(-bw / 2, 0, bw / 2, 0); hg.addColorStop(0, 'rgba(69,227,236,0)'); hg.addColorStop(.22, `rgba(69,227,236,${al})`); hg.addColorStop(.78, `rgba(69,227,236,${al})`); hg.addColorStop(1, 'rgba(69,227,236,0)'); g.fillStyle = hg; g.fillRect(-bw / 2, sy - bh + bh * j / N, bw, bh / N + .5); }
      const lg = g.createLinearGradient(-bw / 2, 0, bw / 2, 0); lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(.15, 'rgba(255,255,255,.95)'); lg.addColorStop(.85, 'rgba(255,255,255,.95)'); lg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = lg; g.fillRect(-bw / 2, sy - 1.2, bw, 2.4);
    }
    g.restore();
  }
  function core(g, x, y, r, a, color, T) {
    if (a <= 0 || r <= 0) return; const rr = r * (1 + .07 * Math.sin(T * 9));
    g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a;
    const rg = g.createRadialGradient(x, y, 0, x, y, rr * 3.2); rg.addColorStop(0, '#fff'); rg.addColorStop(.12, hexA(color, .85)); rg.addColorStop(.4, hexA(color, .18)); rg.addColorStop(1, hexA(color, 0)); g.fillStyle = rg; g.beginPath(); g.arc(x, y, rr * 3.2, 0, TAU); g.fill();
    g.strokeStyle = hexA(color, .7); g.lineWidth = 1.4; for (let i = 0; i < 3; i++) { const an = T * 2 * (i % 2 ? -1 : 1) * (1 + i * .4) + i; g.beginPath(); g.ellipse(x, y, rr * (1.5 + i * .35), rr * (1.5 + i * .35) * .42, an, 0, TAU); g.stroke(); } // full orbit loops, like the opening
    g.restore();
  }
  /* Lock ring: segs segments. colorOf(k) gives a lit segment's colour; state {locked, flicker, final, shatter, seek} */
  function ring(g, x, y, R, a, T, s, segs = 5, colorOf = k => TIER[k][1]) {
    if (a <= 0) return; const lw = Math.max(4, R * .09);
    g.save(); g.globalAlpha = a; g.strokeStyle = 'rgba(69,227,236,.32)'; g.lineWidth = 1.2;
    const ticks = segs > 8 ? 0 : 60;
    for (let i = 0; i < ticks; i++) { const an = i / ticks * TAU + T * .15, l = i % 6 === 0 ? lw * .9 : lw * .4; g.beginPath(); g.moveTo(x + Math.cos(an) * (R + lw * 1.1), y + Math.sin(an) * (R + lw * 1.1)); g.lineTo(x + Math.cos(an) * (R + lw * 1.1 + l), y + Math.sin(an) * (R + lw * 1.1 + l)); g.stroke(); }
    const gap = segs > 8 ? .05 : .07;
    if (!s.shatter) { g.save(); g.globalAlpha = a * .8; g.strokeStyle = 'rgba(2,9,13,.85)'; g.lineWidth = lw * 3.2; g.beginPath(); g.arc(x, y, R, 0, TAU); g.stroke(); g.restore(); } // dark track: tier colours read on the nebula
    for (let k = 0; k < segs; k++) {
      const a0 = -Math.PI / 2 + k * (TAU / segs) + gap, a1 = a0 + TAU / segs - gap * 2; let col = s.off || '#15323a', gl = 0;
      if (s.final) { col = s.final; gl = 1; } else if (k < s.locked) { col = colorOf(k); gl = 1; } else if (k === s.flicker && Math.floor(T * 14) % 2) { col = s.flickerColor || colorOf(k); gl = .5; }
      const sh = s.shatter || 0, ox = Math.cos((a0 + a1) / 2) * sh * R * .8, oy = Math.sin((a0 + a1) / 2) * sh * R * .8;
      g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.arc(x + ox, y + oy, R, a0, a1); g.stroke();
      if (gl) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * .22 * gl * (1 - sh); g.lineWidth = lw * 1.9; g.beginPath(); g.arc(x + ox, y + oy, R, a0, a1); g.stroke(); g.restore(); }
    }
    if (s.seek != null) { g.globalCompositeOperation = 'lighter'; for (let i = 0; i < 8; i++) { g.globalAlpha = a * (1 - i / 8) * .85; g.strokeStyle = '#fff'; g.lineWidth = lw * .45; const an = s.seek - i * .05; g.beginPath(); g.arc(x, y, R - lw * .95, an - .05, an); g.stroke(); } }
    g.restore();
  }
  function rays(g, x, y, len, a, color, T, n = 14) {
    if (a <= 0) return; g.save(); g.globalCompositeOperation = 'lighter'; g.translate(x, y); g.rotate(T * .25);
    for (let i = 0; i < n; i++) { g.rotate(TAU / n); const gr = g.createLinearGradient(0, 0, len, 0); gr.addColorStop(0, color === 'holo' ? `hsla(${(T * 120 + i * 26) % 360},95%,70%,${.38 * a})` : hexA(color, .38 * a)); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(len, -len * .06); g.lineTo(len, len * .06); g.fill(); }
    g.restore();
  }
  function rrect(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
  /* A card: raster prints in from the top (line 0..1), tier glow, sheen, slight 3D turn (turn -1..1). */
  function cardFace(g, im, x, y, h, o = {}) {
    const w = h * 5 / 7, line = o.line ?? 1, turn = o.turn || 0;
    g.save(); g.translate(x, y); g.rotate(o.rot || 0); g.scale(Math.cos(turn * .5), 1); g.globalAlpha *= o.alpha ?? 1;
    const color = o.color || '#fff';
    if (o.glow && line >= 1) { g.save(); g.shadowColor = color; g.shadowBlur = h * .18 * o.glow; g.fillStyle = color; rrect(g, -w / 2, -h / 2, w, h, w * .05); g.fill(); g.restore(); }
    g.save(); rrect(g, -w / 2, -h / 2, w, h, w * .05); g.clip();
    g.fillStyle = 'rgba(69,227,236,.06)'; g.fillRect(-w / 2, -h / 2, w, h);
    if (line < 1) { g.strokeStyle = 'rgba(69,227,236,.18)'; g.lineWidth = 1; for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(-w / 2 + w * i / 8, -h / 2); g.lineTo(-w / 2 + w * i / 8, h / 2); g.stroke(); } for (let i = 1; i < 11; i++) { g.beginPath(); g.moveTo(-w / 2, -h / 2 + h * i / 11); g.lineTo(w / 2, -h / 2 + h * i / 11); g.stroke(); } }
    const ly = -h / 2 + h * line;
    if (im) { g.save(); g.beginPath(); g.rect(-w / 2, -h / 2, w, ly + h / 2); g.clip(); g.drawImage(im, -w / 2, -h / 2, w, h); g.restore(); }
    if (o.sheen != null && line >= 1) { const sx = mix(-w * 1.4, w * 1.4, o.sheen % 1); const sg = g.createLinearGradient(sx - w * .35, -h / 2, sx + w * .35, h / 2); sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(.42, 'rgba(255,120,240,.22)'); sg.addColorStop(.5, 'rgba(255,255,255,.55)'); sg.addColorStop(.58, 'rgba(90,240,255,.25)'); sg.addColorStop(1, 'rgba(255,255,255,0)'); g.globalCompositeOperation = 'overlay'; g.fillStyle = sg; g.fillRect(-w / 2, -h / 2, w, h); g.globalCompositeOperation = 'source-over'; }
    if (line < 1 && !o.gpuLaser) { g.globalCompositeOperation = 'lighter'; const bg = g.createLinearGradient(0, ly - h * .08, 0, ly + 2); bg.addColorStop(0, 'rgba(0,0,0,0)'); bg.addColorStop(1, hexA(color === 'holo' ? CY : color, .85)); g.fillStyle = bg; g.fillRect(-w / 2, ly - h * .08, w, h * .08 + 2); g.fillStyle = '#fff'; g.fillRect(-w / 2, ly - 1, w, 2); }
    if (o.flash) { g.globalCompositeOperation = 'lighter'; g.fillStyle = `rgba(255,255,255,${o.flash})`; g.fillRect(-w / 2, -h / 2, w, h); }
    g.restore();
    g.strokeStyle = line >= 1 ? color : hexA(CY, .6); g.lineWidth = line >= 1 ? 2 : 1.2; rrect(g, -w / 2, -h / 2, w, h, w * .05); g.stroke();
    g.restore();
  }
  function label(g, text, x, y, size, color, o = {}) {
    g.save(); g.font = (o.weight || 800) + ' ' + Math.round(size) + 'px ' + (o.mono ? MONO : FONT); g.textAlign = o.align || 'center'; g.textBaseline = 'middle';
    g.globalAlpha *= o.alpha ?? 1; if (o.glow !== false) { g.shadowColor = o.shadow || color; g.shadowBlur = o.blur ?? 12; } if (o.ls) g.letterSpacing = o.ls + 'px';
    g.fillStyle = color; g.fillText(text, x, y); g.restore();
  }

  /* ---------- Cardbits token: the Cardbit B emblem as a minted tile with a cyan edge ---------- */
  let backSprite = null;
  function tokenBack(emb) {
    if (backSprite || !emb) return backSprite;
    const w = 218, h = Math.round(w * emb.height / emb.width), c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    const bg = x.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#0b2a33'); bg.addColorStop(1, '#04141a');
    x.fillStyle = bg; x.beginPath(); x.roundRect(5, 5, w - 10, h - 10, w * .16); x.fill(); x.strokeStyle = CY; x.lineWidth = 8; x.stroke();
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = BLUE; x.shadowColor = BLUE; x.shadowBlur = 16; x.font = '800 56px ' + FONT; x.fillText('10,000', w / 2, h / 2 - 10);
    x.shadowBlur = 0; x.fillStyle = '#cdeef6'; x.font = '800 23px ' + FONT; x.fillText('CARDBITS', w / 2, h / 2 + 36);
    return backSprite = c;
  }
  function token(g, emb, x, y, h, spin, o = {}) {
    if (!emb || h < 1) return;
    const w = h * emb.width / emb.height, c = Math.cos(spin), s = Math.sin(spin), sx = Math.max(.04, Math.abs(c)), th = h * (o.th || .1) * Math.abs(s), d = c * s >= 0 ? 1 : -1, rr = w * .17;
    g.save(); g.translate(x, y); if (o.rot) g.rotate(o.rot); if (o.alpha != null) g.globalAlpha *= o.alpha;
    if (o.glow) { g.shadowColor = o.glow; g.shadowBlur = o.glowBlur || h * .35; }
    if (th > .4) { g.fillStyle = '#0d4c55'; g.beginPath(); g.roundRect(-d * th / 2 - w * sx / 2, -h / 2, w * sx, h, Math.min(rr, w * sx / 2)); g.fill(); g.fillRect(-th / 2, -h / 2 + rr * .5, th, h - rr); g.shadowBlur = 0; g.fillStyle = hexA(CY, .85); g.fillRect(-th / 2, -h / 2 + rr * .5, th, Math.max(1, h * .012)); }
    const back = c < 0 && o.back ? o.back : emb;
    g.drawImage(back, d * th / 2 - w * sx / 2, -h / 2, w * sx, h);
    g.shadowBlur = 0;
    if (o.glint) {
      g.save(); g.beginPath(); g.roundRect(d * th / 2 - w * sx / 2, -h / 2, w * sx, h, Math.min(rr, w * sx / 2)); g.clip(); g.globalCompositeOperation = 'lighter';
      const k = ((spin / Math.PI) % 2 + 2) % 2 / 2, gx = mix(-w * 1.4, w * 1.4, k);
      const gg = g.createLinearGradient(gx - w * .4, -h / 2, gx + w * .4, h / 2); gg.addColorStop(0, 'rgba(255,255,255,0)'); gg.addColorStop(.5, `rgba(200,245,255,${.5 * o.glint})`); gg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gg; g.fillRect(-w, -h, w * 2, h * 2); g.restore();
    }
    g.restore();
  }
  function flatToken(g, emb, x, y, h, a = 1) {
    if (!emb) return; const w = h * emb.width / emb.height, fh = h * .36, th = h * .09;
    g.save(); g.globalAlpha *= a; g.fillStyle = '#0d4c55'; g.beginPath(); g.roundRect(x - w / 2, y - fh / 2 + th, w, fh, w * .12); g.fill();
    g.drawImage(emb, x - w / 2, y - fh / 2, w, fh); g.restore();
  }
  function bitsLabel(g, emb, text, x, y, size, o = {}) {
    g.save(); g.font = '800 ' + Math.round(size) + 'px ' + FONT; const tw = g.measureText(text).width; g.restore();
    const ih = size * 1.05, iw = emb ? ih * emb.width / emb.height : 0, gap = size * .28, x0 = x - (iw + gap + tw) / 2;
    g.save(); g.globalAlpha *= o.alpha ?? 1; if (emb) g.drawImage(emb, x0, y - ih / 2, iw, ih); g.restore();
    label(g, text, x0 + iw + gap, y, size, BLUE, { align: 'left', alpha: o.alpha, shadow: BLUE, blur: 10 });
  }
  function sparkle(g, x, y, r, color, a = 1) {
    if (r <= 0 || a <= 0) return; g.save(); g.globalAlpha *= a; g.globalCompositeOperation = 'lighter'; g.translate(x, y); g.fillStyle = color;
    g.beginPath(); for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * .22 : r, an = i * Math.PI / 4; g.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } g.closePath(); g.fill(); g.restore();
  }


  /* ================= Poke-Collect launch banner: Charging Portal (Trevor, Dec 3 2026) =================
     Latch charges a pack portal for the Cardbit launch. The 24 ring segments are the last 24 hours (one lights per
     hour that has passed) and a white sweep runs once a minute. Energy streams from his claw into the core, glimpses of
     the five packs flicker inside, and each new minute he gives a big push that surges the portal. At launch the portal
     bursts open and the packs fly out. */
  const PACKS = ['mystery', 'booster', 'gold', 'japanese', 'wildcard'];
  const PACK_COLORS = { mystery: '#ae76ff', booster: '#55a9ff', gold: '#e7b251', japanese: '#ff6976', wildcard: '#cc74ff' };
  const SEGS = 24;

  function portalScene(art, opts) {
    const L = Latch(), fx = Fx();
    let st;
    function reset() { st = { charge: 0, surge: 0, surgeAt: -9, lastMin: null, lastSec: null, flash: 0, burstAt: -9, glimpse: 0, push: 0, live: false, fly: [] }; fx.clear(); L.reset(); }
    reset();
    function lay(W, H) {
      const m = W < 260;
      const lh = H * (m ? .74 : .76), floor = H * .95;
      const lx = W * (m ? .3 : .3), px = W * (m ? .74 : .72), py = H * .47, R = Math.min(H * .34, W * .2);
      return { m, lh, floor, lx, px, py, R };
    }
    function frame(g, W, H, dt, T) {
      const Ly = lay(W, H), now = opts.now(), start = opts.start, left = Math.max(0, start - now), live = now >= start;
      const sec = Math.floor(now / 1000), min = Math.floor(now / 60000);
      const hoursLeft = left / 36e5, lit = Math.max(0, Math.min(SEGS, SEGS - Math.ceil(hoursLeft)));
      const handNow = () => L.hand(1);

      // Each new minute: a big push and a portal surge. Each second: a small pulse.
      if (!live && st.lastMin !== null && min !== st.lastMin) { st.surgeAt = T; st.push = 1; }
      st.lastMin = min;
      if (!live && st.lastSec !== null && sec !== st.lastSec) { fx.wave(Ly.px, Ly.py, CY, Ly.R * 1.15, 1.6, .45); st.charge = Math.min(1, st.charge + .02); }
      st.lastSec = sec;
      if (live && !st.live) { st.live = true; st.burstAt = T; }
      if (!live) st.live = false;

      // ---- Latch's performance ----
      const cyc = T % 7, sk = T - st.surgeAt;
      let left_ = [68, 380, 0, 0], right_ = [-10, 292, -.25, .6], lean = -.05, sqT = 1;
      L.autoLook = false; L.face.happy = 0; L.face.wow = 0; L.face.glow = .7; L.face.glowColor = CY; L.face.squint = .35; L.face.grin = .35;
      L.look.t = .9; L.lookY.t = -.05; L.lift = 0;
      if (live) {
        const k = T - st.burstAt;
        L.face.happy = 1; L.face.grin = 1; L.face.glow = 1; L.face.squint = 0;
        L.lift = hop(k % 1.1, .05, .5, H * .08);
        const w = Math.sin(T * 11) * 14; left_ = [70, 150 + w, -1.3, .4]; right_ = [70, 150 - w, -1.3, .4]; L.look.t = .2;
      } else if (sk < 1.1) {
        // Big push: lean back, then thrust the claw at the portal.
        const p = sk < .28;
        right_ = p ? [40, 330, -.6, .2] : [-30, 286, -.15, .9]; left_ = p ? [96, 360, -.4, .1] : [40, 330, -.5, .3];
        lean = p ? .1 : -.16; sqT = p ? .92 : 1.03; L.face.squint = p ? .7 : 0; L.face.wow = p ? 0 : 1; L.face.glow = 1;
      } else if (cyc > 4.6 && cyc < 5.9) {
        // Breather: drop the arm, look at us, small hop.
        right_ = [100, 370, -.4, .1]; lean = .02; L.look.t = -.1; L.lookY.t = .05; L.face.happy = 1; L.face.grin = .8; L.face.glow = .2; L.face.squint = 0;
        L.lift = hop(cyc, 4.9, .42, H * .05);
      } else {
        // Channel: claw toward the portal, jaws trembling with the effort.
        right_ = [-10 + Math.sin(T * 23) * 2, 292 + Math.sin(T * 17) * 3, -.25, .55 + Math.sin(T * 31) * .08];
      }
      L.arms(left_, right_, sk < 1.1 && sk > .28 && sk < .45 ? 520 : 170); L.lean.t = lean; L.sq.t = sqT;
      if (sk < .02 && sk >= 0) { L.sq.vel -= 1.2; L.tileY.vel -= 50; }
      L.update(dt, T, Ly.lh);

      // ---- energy ----
      const channeling = !live && !(cyc > 4.6 && cyc < 5.9) && sk > .28;
      if (channeling && Math.random() < dt * (Ly.m ? 22 : 40)) {
        const h = L.last ? handNow() : [Ly.lx + Ly.lh * .4, Ly.floor - Ly.lh * .5];
        fx.home(h[0], h[1], 1, [CY, '#bff7fa', '#fff'], [Ly.px, Ly.py], { spd: 2.2, out: .05, onArrive: () => { st.charge = Math.min(1, st.charge + .004); } });
      }
      if (sk >= 0 && sk < .02 && !live) {
        fx.wave(Ly.px, Ly.py, '#fff', Ly.R * 2.2, 3, .8); fx.burst(Ly.px, Ly.py, Ly.m ? 16 : 30, CY, 5.5);
        const h = L.last ? handNow() : [Ly.px, Ly.py]; fx.home(h[0], h[1], Ly.m ? 14 : 26, [CY, '#fff', '#ffb65c'], [Ly.px, Ly.py], { spd: 5, out: .08 });
        st.flash = 1; st.glimpse = 1;
      }
      st.surge = Math.max(0, 1 - Math.max(0, sk) / 1.4);
      st.flash = Math.max(0, st.flash - dt * 2.4);
      st.charge = Math.max(.25, st.charge - dt * .01);
      fx.step(dt);

      // ---- draw: floor glow + portal ----
      const coreA = .55 + .35 * st.charge + .4 * st.surge;
      glow(g, Ly.px, Ly.py, Ly.R * 2.6, live ? '#ffb65c' : CY, .1 + .12 * st.surge + (live ? .15 : 0));
      bay(g, Ly.px, Ly.floor - H * .02, Ly.R * 1.15, T, .4 + .6 * st.surge);
      if (live) {
        const k = T - st.burstAt;
        rays(g, Ly.px, Ly.py, Math.max(W, H) * .9, Math.min(1, k * 3), 'holo', T, 16);
        core(g, Ly.px, Ly.py, Ly.R * .28, 1, '#ffb65c', T);
        ring(g, Ly.px, Ly.py, Ly.R, 1, T, { locked: SEGS, shatter: Math.min(1, k * 1.5) * .35 }, SEGS, () => '#ffb65c');
        // Packs fly out of the portal toward us, one after another.
        if (Math.random() < dt * 2.2) st.fly.push({ p: PACKS[Math.floor(Math.random() * 5)], t: 0, a: (Math.random() - .5) * 1.6, r: (Math.random() - .5) * 2 });
        st.fly = st.fly.filter(f => (f.t += dt) < 1.4);
        for (const f of st.fly) {
          const im = art.img('latch-pack-' + f.p + '.webp'); if (!im) continue; const e = easeOut(f.t / 1.4);
          const x = Ly.px + Math.sin(f.a) * e * W * .5, y = Ly.py - Math.cos(f.a) * e * H * .2 + e * e * H * .2, h = Ly.R * mix(.3, 1.6, e);
          packScan(g, im, null, x, y, h, 0, false, { rot: f.r * e, alpha: 1 - smooth(.7, 1, f.t / 1.4), glow: hexA(PACK_COLORS[f.p], .6) });
        }
        if (Math.random() < dt * 3) fx.confetti(Ly.px, Ly.py, 6, ['#ffb65c', CY, '#fff', '#4057f5', '#ff7ab6'], 6);
      } else {
        // Lens behind the ring so the segments read, then glimpses of the packs inside the core.
        const lg = g.createRadialGradient(Ly.px, Ly.py, 0, Ly.px, Ly.py, Ly.R * 1.1); lg.addColorStop(0, 'rgba(2,9,13,.7)'); lg.addColorStop(.85, 'rgba(2,9,13,.5)'); lg.addColorStop(1, 'rgba(2,9,13,0)');
        g.fillStyle = lg; g.beginPath(); g.arc(Ly.px, Ly.py, Ly.R * 1.1, 0, TAU); g.fill();
        // Swirl inside the portal.
        g.save(); g.beginPath(); g.arc(Ly.px, Ly.py, Ly.R * .86, 0, TAU); g.clip(); g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) { g.strokeStyle = hexA(i === 1 ? '#4057f5' : CY, .22 + .25 * st.surge); g.lineWidth = 2; g.beginPath(); for (let a = 0; a < TAU * 1.6; a += .12) { const rr = Ly.R * .86 * (1 - a / (TAU * 1.8)); const an = a + T * (1.4 + i * .5) + i * 2.1; g.lineTo(Ly.px + Math.cos(an) * rr, Ly.py + Math.sin(an) * rr * .96); } g.stroke(); }
        const pi = Math.floor(T / 1.1) % 5, pk = (T % 1.1) / 1.1, im = art.img('latch-pack-' + PACKS[pi] + '.webp');
        if (im) packScan(g, im, xray(im), Ly.px, Ly.py, Ly.R * 1.15, st.glimpse > .3 ? 0 : 1, false, { alpha: (.22 + .5 * st.glimpse) * Math.sin(pk * Math.PI), scale: .9 + .1 * pk, glow: hexA(PACK_COLORS[PACKS[pi]], .4) });
        g.restore();
        st.glimpse = Math.max(0, st.glimpse - dt * .9);
        core(g, Ly.px, Ly.py, Ly.R * (.1 + .07 * st.charge + .08 * st.surge), coreA, CY, T);
        const secK = (now % 60000) / 60000;
        ring(g, Ly.px, Ly.py, Ly.R, 1, T, { locked: lit, flicker: lit < SEGS ? lit : -1, flickerColor: '#ffb65c', seek: -Math.PI / 2 + secK * TAU }, SEGS, k => k >= SEGS - 3 ? '#ffb65c' : CY);
      }
      if (st.flash) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, Ly.px, Ly.py, Ly.R * 2, '#ffffff', st.flash * .5); g.restore(); }

      // ---- Latch ----
      shadow(g, Ly.lx, Ly.floor, Ly.lh * .42 * (1 - L.lift / H), .55);
      L.draw(g, art.latch, Ly.lx, Ly.floor, Ly.lh, T, { glow: live ? 'rgba(255,182,92,.5)' : (st.surge > .5 ? 'rgba(69,227,236,.45)' : null), glowBlur: 20 });
      // A thin energy tether from the claw to the portal while channelling.
      if (channeling && L.last) {
        const h = handNow(); g.save(); g.globalCompositeOperation = 'lighter';
        for (let j = 0; j < 2; j++) {
          g.strokeStyle = hexA(j ? '#fff' : CY, j ? .5 : .35 + .3 * st.surge); g.lineWidth = j ? 1 : 3; g.beginPath(); g.moveTo(h[0], h[1]);
          const n = 10; for (let i = 1; i <= n; i++) { const k = i / n, x = mix(h[0], Ly.px - Ly.R * .1, k), y = mix(h[1], Ly.py, k) + Math.sin(k * 9 + T * 30 + j) * (1 - Math.abs(k - .5) * 2) * 5; g.lineTo(x, y); }
          g.stroke();
        }
        glow(g, h[0], h[1], 14, CY, .8); g.restore();
      }
      fx.draw(g, false);
    }
    return { frame, reset };
  }

  /* ---------- mounting ---------- */
  function mountBanner(host, opts) {
    const canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true'); canvas.style.display = 'block'; canvas.style.width = '100%'; canvas.style.height = '100%'; host.appendChild(canvas);
    const g = canvas.getContext('2d');
    const base = opts.base || 'https://cardbit.com/site/assets/cardbit-';
    const imgs = {};
    const art = { latch: null, img(f) { if (!(f in imgs)) { imgs[f] = null; image(base + f).then(i => imgs[f] = i); } return imgs[f]; } };
    const scene = portalScene(art, opts);
    let W = 0, H = 0, raf = 0, last = 0, T = 0, running = false, ready = false, seen = true;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    function size() { const r = host.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1); if (!r.width) return; W = r.width; H = r.height; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); canvas._dpr = dpr; if (!running && ready) still(); }
    function draw(dt) { if (!ready || !W) return; const dpr = canvas._dpr || 1; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.setTransform(dpr, 0, 0, dpr, 0, 0); try { scene.frame(g, W, H, dt, T); } catch (e) { console.warn('[cardbit launch banner]', e); stop(); } }
    function frame(now) { raf = 0; if (!running) return; const dt = last ? Math.min(.05, (now - last) / 1000) : 1 / 60; last = now; T += dt; draw(dt); raf = requestAnimationFrame(frame); }
    function still() { scene.reset(); T = 0; const step = 1 / 15; while (T < 3.4) { T += step; draw(step); } }
    function start() { if (running || !ready) return; if (reduced) { still(); return; } running = true; last = 0; raf = requestAnimationFrame(frame); }
    function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
    function sync() { if (seen && !document.hidden) start(); else stop(); }
    Promise.all([image(base + 'latch-rig-cut.webp').then(i => art.latch = i), ...PACKS.map(p => image(base + 'latch-pack-' + p + '.webp').then(i => imgs['latch-pack-' + p + '.webp'] = i))])
      .then(() => { ready = true; size(); sync(); });
    new ResizeObserver(size).observe(host);
    document.addEventListener('visibilitychange', sync);
    if ('IntersectionObserver' in window) new IntersectionObserver(e => { seen = e[0].isIntersecting; sync(); }).observe(host);
    return { start, stop };
  }
  window.CardbitLaunchBanner = { mount: mountBanner, version: 1 };
})();
