/* Cardbit site: Holiday Mystery Box opening (Trevor, Dec 6-7 2026: "the design and animation need to surpass the
   current pack animation").
   Wraps window.CardbitOpening.mount. For a pack with style "box" it plays a short cinematic on the same GPU nebula
   stage and glass floor as the pack opening (window.CardbitStage), then hands the SAME stored cards to the normal
   reveal player:
     1. Arrival  - snow falls, the CLOSED box (its own art, not the product image; Trevor Dec 7) drops onto the glass
                   platform with a squash and a floor shockwave.
     2. Charge   - tap the box (or wait): three jolts. Each one makes the lid hop with light spilling out, sends a
                   ribbon glint across the box and raises the stage energy; the light warms toward the best item's tier.
     3. Pop      - the lid blasts off spinning, confetti and sparks burst out, god rays in the tier color.
     4. Rise     - the item climbs out of the box in a pillar of light, shaped by type (a card back, a card back in a
                   slab case, or a glowing sealed box; never the item itself), then a flash hands over to the reveal.
   It only ever plays the stored result it was given and never asks the server for anything, so Skip, replay and
   refresh can't change or add an award. Skip jumps straight to the reveal. Reduced motion: no cinematic.
   Every other pack plays exactly as before.
   Booster Mystery Box (Trevor, Dec 8 2026): a live 3D digital cube instead (cinematic3d below): light breaks through
   its seams, it bursts apart and dissolves, and the FIVE stored packs (their real product pictures, each glowing its
   tier color) are left floating before the normal 5-item reveal. Without WebGL it falls back to this 2D cinematic
   with pictures of the same cube (img/booster-box). */
(() => {
  'use strict';
  const base = window.CardbitOpening;
  if (!base?.mount) return;
  const TAU = Math.PI * 2;
  const TIERS = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];
  const FALLBACK = { Common: '#f4f7ff', Uncommon: '#62e987', Rare: '#538fff', Epic: '#b47aff', Legendary: '#ff9b3c', Mythic: '#ff2bd6' };
  const GOLD = '#ffd36b', RED = '#ff4d5e', CYAN = '#45e3ec';
  const tierColor = t => { const c = window.CardbitLatchScene?.tiers?.[t]?.color; return /^#[0-9a-f]{6}$/i.test(c || '') ? c : FALLBACK[t] || '#f4f7ff'; };
  const bestTier = cards => (cards || []).reduce((b, c) => TIERS.indexOf(c?.tier) > TIERS.indexOf(b) ? c.tier : b, 'Common');
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Demo Openings say so on the box too, like every other opening (Dec 10 2026 nightly check: the box demo had no label).
  const demoTag = o => (o?.sample === true || o?.demo === true) ? '<p class="cb-gbx-demo">Demo — No Purchase.</p>' : '';
  const isBox = o => o?.edition?.style === 'box'; // Demo Opening too (Trevor, Dec 8 2026: the demo showed the card animation)
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = k => 1 - Math.pow(1 - k, 3);
  const easeIn = k => k * k * k;
  const backOut = k => { const s = 1.7; k -= 1; return k * k * ((s + 1) * k + s) + 1; };
  const hex = h => { const n = parseInt(String(h).slice(1), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const mix = (a, b, t) => { const A = hex(a), B = hex(b); return '#' + A.map((v, i) => Math.round(lerp(v, B[i], t)).toString(16).padStart(2, '0')).join(''); };
  const rgba = (h, a) => { const [r, g, b] = hex(h); return `rgba(${r},${g},${b},${a})`; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

  /* ---------- particles (snow, sparks, confetti, glints) ---------- */
  function Fx() {
    const P = [];
    const add = o => { if (P.length < 420) P.push(Object.assign({ k: 'spark', x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, s: 3, c: '#fff', gy: 0, drag: .96, r: 0, vr: 0 }, o)); };
    return {
      P,
      motes(W, H, n, cols) { for (let i = 0; i < n; i++) add({ k: 'snow', mote: true, x: Math.random() * W, y: Math.random() * H, vx: 0, vy: -(.25 + Math.random() * .6), s: .8 + Math.random() * 1.8, max: 99, drag: 1, c: cols[i % cols.length], ph: Math.random() * TAU }); },
      snow(W, H, n) { for (let i = 0; i < n; i++) add({ k: 'snow', x: Math.random() * W, y: -10 - Math.random() * H, vx: (Math.random() - .5) * .3, vy: .5 + Math.random() * 1.1, s: 1 + Math.random() * 2.6, max: 99, drag: 1, c: '#ffffff', ph: Math.random() * TAU }); },
      burst(x, y, n, cols, spd, o = {}) { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = spd * (.25 + Math.random() * .75); add(Object.assign({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, max: .6 + Math.random() * .7, s: 1.5 + Math.random() * 3, c: cols[i % cols.length], drag: .93, gy: .05 }, o)); } },
      confetti(x, y, n, cols, spd) { for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (Math.random() - .5) * 2.6, v = spd * (.35 + Math.random() * .85); add({ k: 'conf', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, max: 1.6 + Math.random() * 1.2, s: 4 + Math.random() * 5, c: cols[i % cols.length], drag: .975, gy: .16, r: Math.random() * TAU, vr: (Math.random() - .5) * .4 }); } },
      ring(x, y, c, r1, max = .7, w = 4) { add({ k: 'ring', x, y, c, r1, max, w }); },
      step(dt, W, H) {
        const f = Math.min(3, dt * 60);
        for (let i = P.length - 1; i >= 0; i--) {
          const p = P[i]; p.life += dt;
          if (p.k === 'snow') { p.ph += dt * 1.4; p.x += (p.vx + Math.sin(p.ph) * .35) * f; p.y += p.vy * f; if (p.y > H + 10) { p.y = -10; p.x = Math.random() * W; } else if (p.y < -10) { p.y = H + 10; p.x = Math.random() * W; } continue; }
          if (p.life >= p.max) { P.splice(i, 1); continue; }
          if (p.k === 'ring') continue;
          p.x += p.vx * f; p.y += p.vy * f; p.vx *= Math.pow(p.drag, f); p.vy = p.vy * Math.pow(p.drag, f) + p.gy * f; p.r += p.vr * f;
        }
      },
      draw(g, gpu) {
        const SG = gpu && window.CardbitStage?.glow;
        g.save();
        for (const p of P) {
          const a = p.k === 'snow' ? .75 : 1 - p.life / p.max;
          if (p.k === 'conf') {
            g.globalCompositeOperation = 'source-over'; g.globalAlpha = clamp(a * 2.2);
            g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.scale(1, Math.abs(Math.cos(p.r * 1.7)) + .15);
            g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); g.restore(); continue;
          }
          g.globalCompositeOperation = 'lighter';
          if (p.k === 'ring') { const k = easeOut(p.life / p.max); g.globalAlpha = a; g.strokeStyle = p.c; g.lineWidth = p.w * a + .5; g.beginPath(); g.ellipse(p.x, p.y, 8 + (p.r1 - 8) * k, (8 + (p.r1 - 8) * k) * .26, 0, 0, TAU); g.stroke(); continue; }
          g.globalAlpha = a;
          if (SG) { const gs = p.s * (p.k === 'snow' ? 3 : 5); g.drawImage(SG(p.c), p.x - gs / 2, p.y - gs / 2, gs, gs); }
          if (p.k !== 'snow') { g.strokeStyle = p.c; g.lineWidth = p.s * .6; g.beginPath(); g.moveTo(p.x - p.vx * 2, p.y - p.vy * 2); g.lineTo(p.x, p.y); g.stroke(); }
          else { g.fillStyle = p.mote ? rgba(p.c, .5 + .4 * Math.sin(p.ph * 2) ** 2) : 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(p.x, p.y, p.s * .6, 0, TAU); g.fill(); }
        }
        g.restore();
      },
    };
  }
  /* ---------- the box pieces: a closed box, its lid and its open base, drawn to the same angle and scale ---------- */
  // Pixel geometry of the art (public/site/img/holiday/mystery-box): the closed box is 482x528; the base shares its
  // bottom edge, the lid shares its top edge. Bump the -vN in the file names when the art changes (cache).
  const siteRoot = (() => { try { return new URL('../', document.currentScript?.src || location.href).pathname; } catch { return '/site/'; } })();
  // Per-box look. Each box's art folder holds box-closed/lid/base-vN.webp drawn to its own ART sizes.
  const THEMES = {
    'holiday-box': { dir: 'img/holiday/mystery-box/', v: 1, art: { closed: [482, 528], lid: [485, 231], base: [478, 431] }, air: 'snow', a: RED, b: GOLD, conf: [GOLD, '#ffffff', RED, '#3ee0a5'], kicker: 'Holiday Mystery Box' },
    'booster-box': { three: true, dir: 'img/booster-box/', v: 5, mouth: .001, art: { closed: [600, 626], lid: [600, 8], base: [600, 625] }, air: 'motes', a: '#1f9fb0', b: CYAN, conf: [CYAN, '#ffffff', '#9af7ff', '#62e987'], kicker: 'Booster Mystery Box' },
    // Monday Madness (Trevor, Dec 27 2026: "one pack that shares every card, slab, and booster pack... We should probably make it
    // a box"): the same digital cube in violet with lime sparks. `light` colors the cube's edges, seams and lamps.
    'madness-box': { three: true, dir: 'img/madness-box/', v: 2, face: 2, mouth: .001, art: { closed: [600, 626], lid: [600, 8], base: [600, 625] }, air: 'motes', a: '#6d28d9', b: '#b16cff', conf: ['#b16cff', '#ffffff', '#a6ff2e', '#d9b8ff'], kicker: 'Monday Madness', words: ['MONDAY', 'MADNESS'],
      main: '#a855ff', pale: '#d9b8ff', spark: '#a6ff2e',
      light: { main: '#a24dff', edge: '#e2c2ff', core: '#f1e2ff', grid: '#ecd9ff', ambient: 0x8a72b8, fill: 0xcfb0ff, rim: 0xa24dff, lamp: 0xd3a8ff, room: 0x1c0f33, panels: [0xdcbcff, 0xb48cff] } },
  };
  const themeFor = o => THEMES[o?.edition?.id] || THEMES['holiday-box'];
  let ART = THEMES['holiday-box'].art;
  function keyWhite(im) {
    const w = im.naturalWidth, h = im.naturalHeight; if (!w || !h) return im;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const q = c.getContext('2d'); q.drawImage(im, 0, 0);
    const d = q.getImageData(0, 0, w, h), p = d.data, seen = new Uint8Array(w * h), st = [];
    const white = i => p[i * 4 + 3] > 0 && Math.min(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]) > 236;
    for (let x = 0; x < w; x++) st.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) st.push(y * w, y * w + w - 1);
    let n = 0;
    while (st.length) {
      const i = st.pop(); if (seen[i] || !white(i)) continue; seen[i] = 1; p[i * 4 + 3] = 0; n++;
      const x = i % w; if (x > 0) st.push(i - 1); if (x < w - 1) st.push(i + 1); if (i >= w) st.push(i - w); if (i < w * (h - 1)) st.push(i + w);
    }
    if (!n) return im;
    q.putImageData(d, 0, 0); return c;
  }
  // An item's picture as it should stand in the row: a slab's render is already cut out, a card gets its own rounded corners
  // (never the white key, which would eat a pale border), a booster pack is trimmed to its wrapper.
  function shapeOf(c, im) {
    if (c?.kind === 'slab' || c?.grader) return im;
    if (c?.kind !== 'sealed') {
      const w = im.naturalWidth, h = im.naturalHeight, ar = w / h;
      if (c?.kind === 'card' && ar > .66 && ar < .78) {
        const o = document.createElement('canvas'); o.width = w; o.height = h; const q = o.getContext('2d');
        q.beginPath(); if (q.roundRect) q.roundRect(0, 0, w, h, w * .046); else q.rect(0, 0, w, h); q.clip(); q.drawImage(im, 0, 0); return o;
      }
    }
    if (window.CardbitSealed?.isBox?.(im)) return im; // a whole box, already cut out: the white key would eat its white artwork
    return window.CardbitSealed?.frame(im, 'trim') || keyWhite(im);
  }
  function loadPieces(theme) {
    const out = { ready: 0, failed: false };
    for (const k of Object.keys(theme.art)) {
      const im = new Image(); im.decoding = 'async';
      im.onload = () => { out[k] = im; out.ready++; };
      im.onerror = () => { out.failed = true; out.ready++; };
      im.src = siteRoot + theme.dir + 'box-' + k + '-v' + theme.v + '.webp';
    }
    return out;
  }
  function drawnBox(w, h, theme) {
    // Stand-in used only if the box art can't load: lid + body, ribbon and bow in the box's colors.
    const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h);
    const g = c.getContext('2d'), lidY = h * .42, bw = w * .9, bx = (w - bw) / 2, holiday = theme.air === 'snow';
    const body = g.createLinearGradient(0, lidY, w, h); body.addColorStop(0, holiday ? '#e8394c' : '#12333a'); body.addColorStop(1, holiday ? '#8e1424' : '#071416');
    g.fillStyle = body; g.beginPath(); g.roundRect(bx, lidY, bw, h - lidY, 8); g.fill();
    const lid = g.createLinearGradient(0, lidY - h * .12, w, lidY); lid.addColorStop(0, holiday ? '#ff5a6a' : '#1d4a52'); lid.addColorStop(1, holiday ? '#b81d30' : '#0c2226');
    g.fillStyle = lid; g.beginPath(); g.roundRect(0, lidY - h * .12, w, h * .14, 8); g.fill();
    g.fillStyle = theme.b; g.fillRect(w / 2 - w * .06, lidY - h * .12, w * .12, h);
    if (!holiday) return c;
    g.strokeStyle = GOLD; g.lineWidth = w * .05; g.lineCap = 'round';
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(w / 2 + s * w * .14, lidY - h * .2, w * .14, h * .06, s * -.35, 0, TAU); g.stroke(); }
    return c;
  }

  // What rises out of the box: a glowing silhouette shaped like the item type (it never shows the item itself,
  // so the reveal stays the reveal).
  function itemShape(g, kind, w, h) {
    g.beginPath();
    if (kind === 'booster') {
      // a booster pack: tall foil with crimped (zig-zag) top and bottom seals
      const x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2, n = 9, d = h * .025;
      g.moveTo(x0, y0 + d);
      for (let i = 1; i <= n; i++) g.lineTo(x0 + (w * i) / n, y0 + (i % 2 ? 0 : d));
      g.lineTo(x1, y1 - d);
      for (let i = n - 1; i >= 0; i--) g.lineTo(x0 + (w * i) / n, y1 - ((n - i) % 2 ? 0 : d));
      g.closePath(); return;
    }
    if (kind === 'sealed') { g.roundRect(-w * .62, -h * .42, w * 1.24, h * .84, w * .06); return; }
    if (kind === 'slab') { g.roundRect(-w * .5, -h * .58, w, h * 1.16, w * .08); return; }
    g.roundRect(-w * .5, -h * .5, w, h, w * .07);
  }

  function cinematic(host, options, done) {
    const theme = themeFor(options); ART = theme.art;
    const best = bestTier(options.cards), glowTo = tierColor(best), rank = TIERS.indexOf(best);
    const lead = (options.cards || []).find(c => c?.tier === best) || options.cards?.[0] || {};
    const kind = lead.kind === 'slab' || lead.kind === 'sealed' ? lead.kind : 'card';
    // Several items (Booster Mystery Box): each rises as a booster-pack silhouette in its own tier glow.
    const many = (options.cards || []).length > 1 ? options.cards.slice(0, 8) : null;
    // Real product pictures of the stored packs (Trevor, Dec 8 2026: real Pokémon packs, never stand-ins); a pack
    // whose picture hasn't loaded rises as a glowing silhouette instead.
    // Each pack's own product picture. Store photos usually sit on a white background, so once loaded the white that
    // touches the edges is keyed out (when the picture's host allows reading pixels; otherwise it is drawn as is).
    const pics = many ? many.map(c => {
      let u = String(c?.image || ''); if (!/^(https?:|\/)/.test(u)) return null;
      // TCGplayer sends no CORS header: read its pictures through cardbit.com's copy (one download, no console error).
      if (/^https:\/\/(product-images|tcgplayer-cdn)\.tcgplayer\.com\//.test(u)) u = '/api/card-image?u=' + encodeURIComponent(u);
      const im = new Image(); im.decoding = 'async'; im.crossOrigin = 'anonymous';
      const slot = { img: im };
      im.onload = () => { try { slot.img = window.CardbitSealed?.isBox?.(im) ? im : keyWhite(im); } catch {} };
      im.onerror = () => { if (im.hasAttribute('crossorigin')) { im.removeAttribute('crossorigin'); im.src = u; } };
      im.src = u; return slot;
    }) : [];
    const RED = theme.a, GOLD = theme.b;
    const wrap = document.createElement('div');
    wrap.className = 'cb-gbx' + (theme.air === 'snow' ? '' : ' cb-gbx--cool'); if (theme.pale) wrap.style.setProperty('--gbx', theme.pale);
    wrap.setAttribute('role', 'button');
    wrap.setAttribute('tabindex', '0');
    wrap.setAttribute('aria-label', 'Open the ' + (options.edition?.name || 'Mystery Box') + '. Tap to shake it open.');
    wrap.innerHTML = '<canvas class="cb-gbx-cv" aria-hidden="true"></canvas>' +
      '<p class="cb-gbx-kicker">' + esc(options.edition?.name || theme.kicker) + '</p>' + demoTag(options) +
      '<p class="cb-gbx-hint" aria-live="polite">Tap The Box To Open It</p>' +
      '<button type="button" class="cb-gbx-skip">Skip</button>';
    host.appendChild(wrap);
    const cv = wrap.querySelector('canvas'), g = cv.getContext('2d'), hint = wrap.querySelector('.cb-gbx-hint');
    const fx = Fx(), st = {}, A = loadPieces(theme);
    const back = new Image(); back.decoding = 'async'; back.src = siteRoot + 'fast/card-back-en.webp';
    let W = 0, H = 0, dpr = 1, raf = 0, last = 0, T = 0, over = false, stand = null;
    function size() {
      const r = wrap.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1);
      W = Math.max(280, r.width); H = Math.max(360, r.height);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    size();
    const ro = window.ResizeObserver ? new ResizeObserver(size) : null; ro?.observe(wrap);
    if (theme.air === 'snow') fx.snow(W, H, Math.round(W * H / 9000)); else fx.motes(W, H, Math.round(W * H / 14000), [CYAN, '#9af7ff', '#ffffff']);

    // Phases: arrive -> charge (3 jolts, the lid hops and light spills out) -> pop (lid blasts off) -> rise (the item
    // climbs out of the box in a column of light) -> flash into the reveal.
    const S = { phase: 'arrive', t: 0, hits: 0, jolt: 0, hop: 0, energy: 0, burst: 0, shake: 0, flash: 0, warm: 0, next: 1, popT: -1, glint: -1 };
    const platY = () => H * .84;
    const scale = () => Math.min(Math.min(H * .5, W * .62) / ART.closed[1], W * .86 / ART.closed[0]); // px per art pixel (tall or wide boxes)
    const ready = () => A.ready >= 3;
    const pieces = () => !A.failed && A.closed && A.lid && A.base;
    // lid flight
    const L = { x: 0, y: 0, r: 0, vx: 0, vy: 0, vr: 0, s: 1 };

    function hit() {
      if (S.phase !== 'charge' || S.jolt > .35) return;
      S.hits++; S.jolt = 1; S.hop = 1; S.glint = 0; S.shake = .45 + S.hits * .25;
      S.warm = clamp(S.hits / 3); S.next = S.t + .55;
      const k = scale(), cx = W / 2, seam = platY() - ART.base[1] * k;
      const col = mix(GOLD, glowTo, S.warm);
      fx.burst(cx, seam, 12 + S.hits * 10, [col, GOLD, '#ffffff'], 3 + S.hits * 1.4, { gy: .03 });
      fx.ring(cx, platY(), rgba(col, .9), ART.closed[0] * k * (.8 + S.hits * .25), .6);
      hint.textContent = S.hits >= 3 ? '' : S.hits === 2 ? 'One More!' : 'Again!';
      if (S.hits >= 3) { S.phase = 'pop'; S.t = 0; }
      try { navigator.vibrate?.(S.hits >= 3 ? [20, 40, 60] : 15); } catch {}
    }

    function frame(now) {
      raf = 0; if (over) return;
      const dt = last ? Math.min(.05, (now - last) / 1000) : 1 / 60; last = now; T += dt; S.t += dt;
      const k = scale(), cx = W / 2, py = platY();
      const cw = ART.closed[0] * k, ch = ART.closed[1] * k, top = py - ch;
      const bw = ART.base[0] * k, bh = ART.base[1] * k, seam = py - bh;
      const lw = ART.lid[0] * k, lh = ART.lid[1] * k;

      // phase logic
      if (S.phase === 'arrive' && ready() && S.t > .95) { S.phase = 'charge'; S.t = 0; S.next = .9; fx.ring(cx, py, rgba(CYAN, .9), cw * 1.2, .8, 5); fx.burst(cx, py, 26, ['#ffffff', CYAN], 4, { gy: -.02 }); S.shake = .5; }
      if (S.phase === 'charge' && S.t > S.next) hit(); // opens by itself if nobody taps
      if (S.phase === 'pop' && S.popT < 0 && S.t > .28) {
        // the lid blasts off: up, spinning, toward the camera
        S.popT = 0; S.flash = .7; S.shake = 1.3; S.burst = 1;
        Object.assign(L, { x: 0, y: 0, r: 0, vx: (Math.random() < .5 ? -1 : 1) * (2.2 + Math.random()), vy: -15 - rank, vr: (Math.random() < .5 ? -1 : 1) * (.09 + Math.random() * .05), s: 1 });
        fx.burst(cx, seam, 80 + rank * 30, [glowTo, GOLD, '#ffffff', CYAN], 9 + rank * 1.5, { gy: .06 });
        fx.confetti(cx, seam, 60 + rank * 25, [...theme.conf, glowTo], 12);
        fx.ring(cx, py, rgba(glowTo, 1), Math.max(W, H) * .8, 1, 7);
        try { navigator.vibrate?.([40, 30, 80]); } catch {}
      }
      if (S.popT >= 0) {
        S.popT += dt;
        const f = Math.min(3, dt * 60);
        L.x += L.vx * f; L.y += L.vy * f; L.vy += .16 * f; L.r += L.vr * f; L.s += dt * .7;
        if (S.phase === 'pop' && S.popT > .35) { S.phase = 'rise'; S.t = 0; }
      }
      if (S.phase === 'rise' && S.t > (many ? 1.7 : 1.25) && !S.flash) { S.flash = 1; S.phase = 'out'; S.t = 0; fx.burst(cx, seam - bh * .9, 70, ['#ffffff', glowTo, GOLD], 11, { gy: .02 }); }
      if (S.phase === 'out' && S.t > .4) return finish();
      S.jolt = Math.max(0, S.jolt - dt * 3); S.hop = Math.max(0, S.hop - dt * 2.1); S.shake = Math.max(0, S.shake - dt * 2.2);
      S.flash = Math.max(0, S.flash - dt * (S.phase === 'out' ? .9 : 1.8)); S.burst = Math.max(0, S.burst - dt * .8);
      if (S.glint >= 0) { S.glint += dt * 1.9; if (S.glint > 1) S.glint = -1; }
      const targetE = S.phase === 'arrive' ? .2 : S.phase === 'charge' ? .3 + S.hits * .18 : 1;
      S.energy = lerp(S.energy, targetE, 1 - Math.pow(.02, dt));
      const open = S.phase === 'rise' || S.phase === 'out' || S.popT >= 0;
      const col = open ? glowTo : mix(mix(RED, GOLD, .4), glowTo, S.warm * .7);

      // camera shake
      const sk = S.shake * S.shake * 9, ox = (Math.random() - .5) * sk, oy = (Math.random() - .5) * sk;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      g.save(); g.translate(ox, oy);
      let sky = false;
      if (window.CardbitStage?.backdrop) { try { sky = window.CardbitStage.backdrop(g, now, { Wd: W, Ht: H, cx, cy: py - ch * .55, platY: py, ratio: .2, color: col, energy: S.energy, burst: S.burst, reduced: false, state: st, res: window.CardbitStage.lite ? 640 : 1000 }); } catch { sky = false; } }
      if (!sky) { const bg = g.createRadialGradient(cx, py - ch * .5, 10, cx, py - ch * .5, Math.max(W, H) * .8); bg.addColorStop(0, rgba(col, .35)); bg.addColorStop(.5, '#0d1a1d'); bg.addColorStop(1, '#070d0f'); g.fillStyle = bg; g.fillRect(-20, -20, W + 40, H + 40); }

      // god rays once the box is open (or faintly while it charges)
      const rayA = open ? (S.phase === 'out' ? 1 - S.t / .4 : 1) : S.phase === 'charge' ? S.hits * .12 : 0;
      if (rayA > 0) {
        g.save(); g.globalCompositeOperation = 'lighter'; g.translate(cx, seam - bh * .2); g.rotate(T * .15);
        const n = 14 + rank * 2, R = Math.max(W, H);
        for (let i = 0; i < n; i++) { g.rotate(TAU / n); const gr = g.createLinearGradient(0, 0, R, 0); gr.addColorStop(0, rgba(col, .3 * rayA)); gr.addColorStop(1, rgba(col, 0)); g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(R, -R * .05); g.lineTo(R, R * .05); g.closePath(); g.fill(); }
        g.restore();
      }

      // drop + squash + jolt tilt
      const arriveK = S.phase === 'arrive' ? clamp(S.t / .7) : 1;
      const dropY = S.phase === 'arrive' ? lerp(-H, 0, easeIn(arriveK)) : 0;
      const land = S.phase === 'arrive' && arriveK >= 1 ? clamp((S.t - .7) / .25) : 0;
      const squash = S.phase === 'arrive' ? Math.sin(land * Math.PI) * .12 : S.jolt * .07 - (S.phase === 'pop' && S.popT < 0 ? clamp(S.t / .28) * .1 : 0);
      const tilt = S.phase === 'charge' ? Math.sin(S.jolt * 10) * S.jolt * .1 * (S.hits % 2 ? 1 : -1) : 0;
      const rumble = S.phase === 'pop' && S.popT < 0 ? (Math.random() - .5) * 6 : S.phase === 'charge' ? Math.sin(T * 45) * S.hits * .5 : 0;

      // contact shadow
      g.save(); g.globalAlpha = .55 * clamp(1 - Math.abs(dropY) / H); const sh0 = g.createRadialGradient(cx, py, 2, cx, py, cw * .62); sh0.addColorStop(0, 'rgba(0,0,0,.85)'); sh0.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sh0; g.beginPath(); g.ellipse(cx, py, cw * .62, cw * .12, 0, 0, TAU); g.fill(); g.restore();

      g.save(); g.translate(cx + rumble, py + dropY); g.rotate(tilt); g.scale(1 + squash, 1 - squash); g.translate(-cx, -py);
      const hopY = S.phase === 'charge' ? -Math.sin(S.hop * Math.PI) * lh * (.22 + S.hits * .08) : 0;
      const usePieces = pieces() && (open || hopY < -1);
      if (usePieces) {
        // light column from inside the box (behind the item, in front of the back wall)
        const glowK = open ? 1 : clamp(-hopY / (lh * .25));
        const lg = g.createRadialGradient(cx, seam + bh * .05, 2, cx, seam + bh * .05, bw * (.45 + glowK * .5)); lg.addColorStop(0, rgba('#ffffff', .9 * glowK)); lg.addColorStop(.3, rgba(col, .7 * glowK)); lg.addColorStop(1, rgba(col, 0));
        // the light spills up out of the opening; the box's front face stays solid (only the opening is lit)
        g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = lg; g.fillRect(cx - bw * 1.2, seam - bw, bw * 2.4, bw * 1.6); g.restore();
        g.drawImage(A.base, cx - bw / 2, seam, bw, bh);
        g.save(); g.beginPath(); g.rect(cx - bw / 2, seam, bw, bh * (theme.mouth || .45)); g.clip(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = .75;
        g.fillStyle = lg; g.fillRect(cx - bw * 1.2, seam - bw, bw * 2.4, bw * 1.6); g.restore();
        if (!open) g.drawImage(A.lid, cx - lw / 2, top + hopY, lw, lh);
      } else {
        const src = pieces() ? A.closed : (stand ||= drawnBox(cw, ch, theme));
        g.drawImage(src, cx - cw / 2, top, cw, ch);
        // light leaking through the seam while it charges
        if (S.phase === 'charge' && S.hits) {
          g.save(); g.globalCompositeOperation = 'lighter'; const a = clamp(S.hits * .25 + Math.sin(T * 5) * .05);
          const lg = g.createRadialGradient(cx, top + lh * .95, 2, cx, top + lh * .95, cw * .7); lg.addColorStop(0, rgba('#ffffff', .5 * a)); lg.addColorStop(.3, rgba(col, .45 * a)); lg.addColorStop(1, rgba(col, 0));
          g.fillStyle = lg; g.fillRect(cx - cw, top, cw * 2, lh * 2); g.restore();
        }
        // ribbon glint, masked by the art
        if (S.glint >= 0 && pieces()) {
          const gc = st.glint || (st.glint = document.createElement('canvas')), gw = Math.ceil(cw), gh = Math.ceil(ch);
          if (gc.width !== gw || gc.height !== gh) { gc.width = gw; gc.height = gh; }
          const q = gc.getContext('2d'); q.globalCompositeOperation = 'source-over'; q.clearRect(0, 0, gw, gh); q.drawImage(A.closed, 0, 0, gw, gh);
          q.globalCompositeOperation = 'source-in';
          const gx = lerp(-cw * .6, cw * 1.4, S.glint), gg = q.createLinearGradient(gx - cw * .25, 0, gx + cw * .25, ch * .3);
          gg.addColorStop(0, 'rgba(255,255,255,0)'); gg.addColorStop(.5, theme.air === 'snow' ? 'rgba(255,246,214,.75)' : 'rgba(214,252,255,.75)'); gg.addColorStop(1, 'rgba(255,255,255,0)');
          q.fillStyle = gg; q.fillRect(0, 0, gw, gh);
          g.save(); g.globalCompositeOperation = 'lighter'; g.drawImage(gc, cx - cw / 2, top); g.restore();
        }
      }
      g.restore();

      // several items: booster-pack silhouettes fan up out of the box, one after another, each in its tier glow
      if (many && (S.phase === 'rise' || S.phase === 'out')) {
        const n = many.length, pw = bw * (.45 + rank * .04);
        g.save(); g.globalCompositeOperation = 'lighter';
        const pg = g.createLinearGradient(cx - pw, 0, cx + pw, 0); pg.addColorStop(0, rgba(glowTo, 0)); pg.addColorStop(.35, rgba(glowTo, .35)); pg.addColorStop(.5, rgba('#ffffff', .5)); pg.addColorStop(.65, rgba(glowTo, .35)); pg.addColorStop(1, rgba(glowTo, 0));
        g.fillStyle = pg; g.fillRect(cx - pw, -20, pw * 2, seam + bh * .1 + 20); g.restore();
        const iw = Math.min(bw * .26, W / (n + 1.2), Math.max(20, seam - bh * .05 - H * .06) / 1.05 / 1.62), ih = iw * 1.62, spread = Math.min(bw * .34, W * .8 / Math.max(1, n - 1));
        g.save(); g.beginPath(); g.rect(0, -H, W, seam + bh * .1 + H); g.clip();
        // draw outside-in so the middle pack sits in front
        const order = many.map((_, i) => i).sort((a, b) => Math.abs(b - (n - 1) / 2) - Math.abs(a - (n - 1) / 2));
        for (const i of order) {
          const c = many[i], tc = tierColor(c?.tier), off = i - (n - 1) / 2;
          const rk = S.phase === 'out' ? 1 : easeOut(clamp((S.t - Math.abs(off) * .12) / 1.05));
          if (rk <= 0) continue;
          const x = cx + off * spread * rk, y = seam + bh * .25 - rk * (bh * .3 + ih * .55) + Math.abs(off) * ih * .09 * rk;
          g.save(); g.translate(x, y); g.rotate(off * .16 * rk); g.scale(Math.max(.1, Math.abs(Math.cos((1 - rk) * TAU))), 1);
          g.shadowColor = tc; g.shadowBlur = 30 + TIERS.indexOf(c?.tier) * 8;
          const pic = pics[i]?.img, picW = pic?.naturalWidth || pic?.width || 0, picH = pic?.naturalHeight || pic?.height || 0;
          if (pic && (pic.complete !== false) && picW) {
            // the pack's own product picture, fitted inside the pack outline (contain), glowing its tier color
            const s = Math.min(iw / picW, ih / picH), pw2 = picW * s, ph2 = picH * s;
            g.drawImage(pic, -pw2 / 2, -ph2 / 2, pw2, ph2); g.shadowBlur = 0;
            g.globalCompositeOperation = 'lighter'; const sx = lerp(-iw, iw, (T * .8 + i * .17) % 1.4), sg = g.createLinearGradient(sx - iw * .3, 0, sx + iw * .3, ih * .2);
            sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(.5, rgba('#ffffff', .3)); sg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = sg; g.fillRect(-pw2 / 2, -ph2 / 2, pw2, ph2);
          } else {
            const ig = g.createLinearGradient(0, -ih / 2, 0, ih / 2); ig.addColorStop(0, mix(tc, '#ffffff', .55)); ig.addColorStop(1, mix(tc, '#0b2a30', .4));
            g.fillStyle = ig; itemShape(g, 'booster', iw, ih); g.fill(); g.shadowBlur = 0;
            g.lineWidth = 2.5; g.strokeStyle = rgba('#ffffff', .9); g.stroke();
            g.fillStyle = rgba('#ffffff', .28); g.fillRect(-iw / 2, -ih * .06, iw, ih * .12);
          }
          g.restore();
        }
        g.restore();
        if (Math.random() < .6) fx.burst(cx + (Math.random() - .5) * pw, seam, 2, [glowTo, '#ffffff', GOLD], 3, { gy: -.12, drag: .97 });
      }
      // the item rising out of the box in a column of light
      if (!many && (S.phase === 'rise' || S.phase === 'out')) {
        const rk = S.phase === 'out' ? 1 : easeOut(clamp(S.t / 1.1));
        const iw = bw * (kind === 'sealed' ? .5 : .4) * (1 + rk * .2), ih = iw * 1.4;
        const iy = seam + bh * .25 - rk * (bh * .25 + ih * .62);
        const spin = Math.cos((1 - rk) * TAU * 1.5);
        // pillar
        const pw = bw * (.3 + rk * .25 + rank * .04);
        g.save(); g.globalCompositeOperation = 'lighter';
        const pg = g.createLinearGradient(cx - pw, 0, cx + pw, 0); pg.addColorStop(0, rgba(glowTo, 0)); pg.addColorStop(.35, rgba(glowTo, .4)); pg.addColorStop(.5, rgba('#ffffff', .6)); pg.addColorStop(.65, rgba(glowTo, .4)); pg.addColorStop(1, rgba(glowTo, 0));
        g.fillStyle = pg; g.fillRect(cx - pw, -20, pw * 2, seam + bh * .1 + 20); g.restore();
        // the item: a card back (alone, or inside a slab case) or a glowing sealed box, clipped so it starts inside
        g.save();
        g.beginPath(); g.rect(0, -H, W, seam + bh * .1 + H); g.clip();
        g.translate(cx, iy); g.scale(Math.max(.08, Math.abs(spin)), 1);
        g.shadowColor = glowTo; g.shadowBlur = 45;
        if (kind === 'sealed') {
          const ig = g.createLinearGradient(0, -ih / 2, 0, ih / 2); ig.addColorStop(0, mix(glowTo, '#ffffff', .55)); ig.addColorStop(1, mix(glowTo, '#2a1640', .35));
          g.fillStyle = ig; itemShape(g, kind, iw, ih); g.fill(); g.shadowBlur = 0;
          g.lineWidth = 3; g.strokeStyle = '#ffffff'; g.stroke();
          g.fillStyle = rgba('#ffffff', .35); g.fillRect(-iw * .62, -ih * .08, iw * 1.24, ih * .16);
        } else {
          const cwid = kind === 'slab' ? iw * .8 : iw, chei = cwid * 1.4, cy0 = kind === 'slab' ? ih * .08 : 0;
          if (kind === 'slab') {
            g.fillStyle = rgba('#dff6ff', .28); itemShape(g, 'slab', iw, ih); g.fill(); g.shadowBlur = 0;
            g.lineWidth = 3; g.strokeStyle = rgba('#ffffff', .95); g.stroke();
            g.fillStyle = mix(glowTo, '#ffffff', .25); g.beginPath(); g.roundRect(-iw * .42, -ih * .54, iw * .84, ih * .17, 6); g.fill();
          }
          g.save(); g.beginPath(); g.roundRect(-cwid / 2, cy0 - chei / 2, cwid, chei, cwid * .06); g.clip();
          if (back.complete && back.naturalWidth) g.drawImage(back, -cwid / 2, cy0 - chei / 2, cwid, chei);
          else { g.fillStyle = '#2b4fd8'; g.fillRect(-cwid / 2, cy0 - chei / 2, cwid, chei); }
          // inner shine sweep
          g.globalCompositeOperation = 'lighter'; const sx = lerp(-cwid, cwid, (T * .9) % 1.4), sg = g.createLinearGradient(sx - cwid * .3, 0, sx + cwid * .3, chei * .2);
          sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(.5, rgba('#ffffff', .45)); sg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = sg; g.fillRect(-cwid / 2, cy0 - chei / 2, cwid, chei);
          g.restore();
          g.shadowBlur = 0; g.lineWidth = 2.5; g.strokeStyle = rgba(mix('#ffffff', glowTo, .3), .95); g.beginPath(); g.roundRect(-cwid / 2, cy0 - chei / 2, cwid, chei, cwid * .06); g.stroke();
        }
        g.restore();
        if (Math.random() < .6) fx.burst(cx + (Math.random() - .5) * pw, seam, 2, [glowTo, '#ffffff', GOLD], 3, { gy: -.12, drag: .97 });
      }

      // the flying lid (in front of everything)
      if (S.popT >= 0 && pieces() && S.popT < .95) {
        g.save(); g.translate(cx + L.x, top + lh / 2 + L.y); g.rotate(L.r); g.scale(L.s, L.s);
        g.globalAlpha = 1 - clamp((S.popT - .55) / .4); g.drawImage(A.lid, -lw / 2, -lh / 2, lw, lh); g.restore();
      }
      fx.step(dt, W, H); fx.draw(g, !!sky);
      g.restore();
      if (S.flash > 0) { g.save(); g.globalAlpha = Math.min(1, S.flash * S.flash * (S.phase === 'out' ? 1.2 : 1)); g.fillStyle = mix('#ffffff', glowTo, .2); g.fillRect(0, 0, W, H); g.restore(); }
      raf = requestAnimationFrame(frame);
    }
    function finish() { if (over) return; over = true; cancelAnimationFrame(raf); ro?.disconnect(); wrap.remove(); done(); }
    wrap.addEventListener('click', e => { if (e.target.closest('.cb-gbx-skip')) finish(); else hit(); });
    wrap.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hit(); } else if (e.key === 'Escape') finish(); });
    raf = requestAnimationFrame(frame);
    return { stop() { over = true; cancelAnimationFrame(raf); ro?.disconnect(); wrap.remove(); } };
  }

  /* ---------- Booster Mystery Box: live 3D digital cube (Trevor, Dec 8 2026) ----------
     "let's not even go with a lid. Let's have it like a digital box, and the reveal should be light shining through
     the sides and then exploding and dematerializing the box, revealing the 5 packs". A sealed three.js cube
     (js/cardbit-site-box3d.js, loaded only for this box) drops onto the platform; each tap cracks it further, with
     light pouring through the seams between its tiles; on the third the tiles burst outward, spin and dissolve into
     light, and the five stored packs (their real product pictures) fan out where the cube was, then the normal
     5-item reveal plays. If WebGL or the script isn't available, the 2D cinematic plays instead. */
  let box3dLoad = null;
  function loadBox3D() {
    if (window.CardbitBox3D) return Promise.resolve(window.CardbitBox3D);
    return box3dLoad ||= new Promise((ok, no) => {
      const sc = document.createElement('script');
      sc.src = document.querySelector('script[data-box3d]')?.dataset.box3d || siteRoot + 'js/cardbit-site-box3d.js';
      sc.async = true; sc.onload = () => window.CardbitBox3D ? ok(window.CardbitBox3D) : no(new Error('box3d'));
      sc.onerror = () => { box3dLoad = null; no(new Error('box3d')); }; document.head.appendChild(sc);
    });
  }

  /* The cube's front and side pictures. When one can't load, the cube script draws a Booster box, whatever box it is (Trevor,
     Dec 28 2026, a Booster cube in a Monday Madness opening on his phone). So a box with its own look gets a second try,
     then a front drawn here in its own colors with its own name. */
  const loads = src => new Promise(ok => { const im = new Image(); im.decoding = 'async'; im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });
  async function faceUrl(theme, side, lockupUrl) {
    const url = siteRoot + theme.dir + 'face-' + side + '-v' + (theme.face || 1) + '.webp';
    if (!theme.words || await loads(url)) return url;
    const again = url + '?again=1'; if (await loads(again)) return again;
    return drawnFace(theme, side, lockupUrl);
  }
  async function drawnFace(theme, side, lockupUrl) {
    const c = document.createElement('canvas'), n = 1024; c.width = c.height = n; const q = c.getContext('2d');
    const bg = q.createRadialGradient(n / 2, n * .45, 60, n / 2, n / 2, n * .75); bg.addColorStop(0, '#2a1152'); bg.addColorStop(1, '#0b0618');
    q.fillStyle = bg; q.fillRect(0, 0, n, n); q.strokeStyle = theme.b; q.lineWidth = 14; q.strokeRect(34, 34, n - 68, n - 68);
    if (side !== 'front') return c.toDataURL('image/png');
    const logo = await loads(lockupUrl); if (logo) { const w = 620, h = w * logo.naturalHeight / logo.naturalWidth; q.drawImage(logo, (n - w) / 2, 240 - h / 2, w, h); }
    const line = (text, y, size, fill, bar) => {
      q.save(); q.translate(n / 2, y); q.transform(1, 0, -.18, 1, 0, 0); q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = '800 ' + size + 'px "Cardbit Outfit","Outfit",system-ui,sans-serif';
      const w = q.measureText(text).width, k = Math.min(1, 860 / w); q.scale(k, k);
      if (bar) { q.fillStyle = bar; q.fillRect(-w / 2 - 34, -size * .52, w + 68, size * 1.04); }
      q.fillStyle = fill; q.fillText(text, 0, size * .05); q.restore();
    };
    line(theme.words[0], 520, 130, '#0b0618', theme.spark); line(theme.words[1], 690, 200, '#ffffff');
    return c.toDataURL('image/png');
  }

  function cinematic3d(host, options, done) {
    const theme = themeFor(options), MAIN = theme.main || CYAN, PALE = theme.pale || '#9af7ff', SPARK = theme.spark || MAIN; // the box's own light
    const best = bestTier(options.cards), glowTo = tierColor(best), rank = TIERS.indexOf(best);
    const items = (options.cards || []).slice(0, 8);
    const wrap = document.createElement('div');
    wrap.className = 'cb-gbx cb-gbx--cool';
    if (theme.main) wrap.style.setProperty('--gbx', PALE);
    wrap.setAttribute('role', 'button'); wrap.setAttribute('tabindex', '0');
    wrap.setAttribute('aria-label', 'Open the ' + (options.edition?.name || 'Mystery Box') + '. Tap to break it open.');
    wrap.innerHTML = '<canvas class="cb-gbx-cv" aria-hidden="true"></canvas>' +
      '<p class="cb-gbx-kicker">' + esc(options.edition?.name || theme.kicker) + '</p>' + demoTag(options) +
      '<p class="cb-gbx-hint" aria-live="polite">Tap The Box To Open It</p>' +
      '<button type="button" class="cb-gbx-skip">Skip</button>';
    host.appendChild(wrap);
    const cv = wrap.querySelector('canvas'), g = cv.getContext('2d'), hint = wrap.querySelector('.cb-gbx-hint');
    const fx = Fx(), st = { own: true }, ripples = [];
    const FL = .29; // floor perspective = the box camera's 17° downward view (sin 17°), shared by the grid, rings, shadow and light pool
    let beamC = null;
    const beam = () => { // white beam sprite: gaussian across, fading in from the top
      if (beamC) return beamC;
      const c = document.createElement('canvas'); c.width = 64; c.height = 128; const bg = c.getContext('2d');
      const hg = bg.createLinearGradient(0, 0, 64, 0); for (let i = 0; i <= 10; i++) { const x = i / 10, a = Math.exp(-Math.pow((x - .5) / .2, 2) * 2); hg.addColorStop(x, `rgba(225,252,255,${(a * .55).toFixed(3)})`); }
      bg.fillStyle = hg; bg.fillRect(0, 0, 64, 128);
      bg.globalCompositeOperation = 'destination-in'; const vg = bg.createLinearGradient(0, 0, 0, 128); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(.6, 'rgba(0,0,0,.45)'); vg.addColorStop(.97, 'rgba(0,0,0,1)'); vg.addColorStop(1, 'rgba(0,0,0,0)');
      bg.fillStyle = vg; bg.fillRect(0, 0, 64, 128); return (beamC = c);
    };
    let W = 0, H = 0, dpr = 1, raf = 0, last = 0, T = 0, over = false, B = null, failed = false;
    const lite = !!window.CardbitStage?.lite;
    // iPhone/Safari (lite): the 3D canvas is shown as its own layer instead of being copied into the 2D canvas every
    // frame. Safari's copy of the see-through glow left coloured speckles around the packs (Trevor, Dec 9 2026). The
    // tier names and the white flash then go on a third canvas on top.
    let top = null, tg = null, tdpr = 1, topDirty = false;
    const platY = () => H * .8;
    const place = () => ({ x: W / 2, y: platY(), size: Math.min(H * .42, W * .5) });
    function size() {
      // Lite (iPhone): the full-screen 2D stage under the cube only holds soft light (sky, glows, sparks), so it renders at
      // 1.25x instead of 2x; the label/flash canvas on top stays at 1.5x for crisp tier names (Dec 9 2026: the 2x stage
      // was ~1.1M pixels redrawn every frame).
      const r = wrap.getBoundingClientRect(); dpr = Math.min(lite ? 1.25 : 2, devicePixelRatio || 1); tdpr = Math.min(1.5, devicePixelRatio || 1);
      W = Math.max(280, r.width); H = Math.max(360, r.height);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (top) { top.width = Math.round(W * tdpr); top.height = Math.round(H * tdpr); topDirty = true; }
      B?.setSize(W, H, lite ? Math.min(dpr, 1.5) : dpr, place()); // sharper than before on phones (was 1x), capped at 1.5x there so it doesn't lag (Dec 9 2026)
    }
    size();
    const ro = window.ResizeObserver ? new ResizeObserver(size) : null; ro?.observe(wrap);
    // No drifting motes here (Trevor, Dec 9 2026: "random particles in the back").
    // Opening music (Trevor, Dec 9 2026: "there's no music on the opening"): one of the opening songs plays from the
    // first frame of the box until the results, with the same Sound setting as every pack opening.
    const song = (() => { try { return window.CardbitOpeningMusic?.start() || null; } catch { return null; } })();
    const sfx = song?.sfx || null, sfxDo = f => { try { if (sfx) f(sfx); } catch {} };

    // the cube (async); falls back to the 2D cinematic if it can't start within a few seconds
    const lockupUrl = window.cardbitAssets?.['cardbit-brand-lockup.webp'] || siteRoot + 'assets/cardbit-brand-lockup.webp';
    const giveUp = setTimeout(() => { if (!B) fallback(); }, 6000);
    Promise.all([loadBox3D(), faceUrl(theme, 'front', lockupUrl), faceUrl(theme, 'side', lockupUrl)]).then(([M, frontUrl, sideUrl]) => M.create({ lockupUrl, lite, light: theme.light, frontUrl, sideUrl })).then(b => {
      if (over || failed) { b.dispose(); return; }
      clearTimeout(giveUp); B = b;
      if (lite) {
        B.canvas.className = 'cb-gbx-cv'; B.canvas.setAttribute('aria-hidden', 'true'); B.canvas.style.pointerEvents = 'none'; cv.after(B.canvas);
        top = document.createElement('canvas'); top.className = 'cb-gbx-cv'; top.setAttribute('aria-hidden', 'true'); top.style.pointerEvents = 'none';
        B.canvas.after(top); tg = top.getContext('2d');
      }
      size();
      B.setPacks(items.map(c => ({ img: null, color: tierColor(c?.tier) })));
      items.forEach((c, i) => {
        let u = String(c?.image || ''); if (!/^(https?:|\/)/.test(u)) return;
        // TCGplayer pictures have no CORS: read them through the site's image proxy so the pack can be trimmed and
        // used as a WebGL texture (Dec 9 2026: a tainted picture left the five packs blank), then trim it to the pack.
        if (/^https:\/\/(product-images|tcgplayer-cdn)\.tcgplayer\.com\//.test(u)) u = '/api/card-image?u=' + encodeURIComponent(u.replace(/\/fit-in\/\d+x\d+\//, '/fit-in/1000x1000/'));
        const im = new Image(); im.decoding = 'async'; im.crossOrigin = 'anonymous';
        im.onload = () => { let src = im; try { src = shapeOf(c, im); } catch {} try { B?.setPackImg(i, src); } catch {} };
        im.onerror = () => { if (im.hasAttribute('crossorigin')) { im.removeAttribute('crossorigin'); im.src = u; } };
        im.src = u;
      });
    }).catch(() => fallback());
    function fallback() {
      if (over || failed || B) return; failed = true; clearTimeout(giveUp);
      cancelAnimationFrame(raf); ro?.disconnect(); song?.stop(); wrap.remove();
      inner2d = cinematic(host, options, done);
    }
    let inner2d = null;

    const S = { phase: 'arrive', t: 0, hits: 0, jolt: 0, crack: 0, crackTo: 0, burst: 0, reveal: 0, energy: .2, shake: 0, flash: 0, next: 1, spinV: 0, spin: 0 };
    function hit() {
      if (S.phase !== 'charge' || S.jolt > .35) return;
      S.hits++; S.jolt = 1; S.shake = .45 + S.hits * .3; S.next = S.t + .6;
      S.crackTo = [0, .28, .55, 1][S.hits] ?? 1; S.spinV += (S.hits % 2 ? 1 : -1) * .9;
      const c = B?.project(0, .5, 0) || { x: W / 2, y: platY() - H * .2 };
      fx.burst(c.x, c.y, 16 + S.hits * 14, [SPARK, '#ffffff', mix(MAIN, glowTo, S.hits / 3)], 3 + S.hits * 1.6, { gy: .02 });
      ripples.push(0);
      sfxDo(s => { s.whoosh(); s.lock(Math.min(4, S.hits - 1)); });
      hint.textContent = S.hits >= 3 ? '' : S.hits === 2 ? 'One More!' : 'Again!';
      if (S.hits >= 3) { S.phase = 'crack'; S.t = 0; }
      try { navigator.vibrate?.(S.hits >= 3 ? [20, 40, 60] : 15); } catch {}
    }

    function frame(now) {
      raf = 0; if (over || failed) return;
      const dt = last ? Math.min(.05, (now - last) / 1000) : 1 / 60; last = now; T += dt; S.t += dt;
      const ready = !!B;
      // phases: arrive (drop) -> charge (3 taps, seams light up) -> crack (light floods out) -> burst (tiles fly and
      // dissolve, packs fan out) -> hold -> out (flash into the reveal)
      if (S.phase === 'arrive' && ready && S.t > 1.45) { S.phase = 'charge'; S.t = 0; S.next = 1.1; }
      if (S.phase === 'charge' && S.t > S.next) hit(); // opens by itself if nobody taps
      if (S.phase === 'crack' && S.t > .45) {
        S.phase = 'burst'; S.t = 0; S.flash = .85; S.shake = 1.4;
        const c = B?.project(0, .5, 0) || { x: W / 2, y: platY() - H * .2 };
        fx.burst(c.x, c.y, 110 + rank * 30, [glowTo, SPARK, '#ffffff', PALE], 10 + rank * 1.5, { gy: .03 });
        fx.confetti(c.x, c.y, 26 + rank * 8, [SPARK, '#ffffff', PALE], 12);
        sfxDo(s => { s.implode(); s.stinger(Math.min(4, rank)); });
        ripples.push(0, -.1, -.22); // pulses race across the floor (flat on the floor plane)
        try { navigator.vibrate?.([40, 30, 80]); } catch {}
      }
      if (S.phase === 'burst' && S.t > 3.4) { S.phase = 'out'; S.t = 0; S.flash = 1; } // the packs hold in view before the results
      if (S.phase === 'out' && S.t > .45) return finish();
      if (S.phase === 'crack') S.crackTo = 1;
      S.crack = lerp(S.crack, S.crackTo, 1 - Math.pow(.0005, dt));
      if (S.phase === 'burst' || S.phase === 'out') { S.burst = clamp(S.burst + dt / 1.1); S.reveal = clamp((S.phase === 'out' ? 1 : (S.t - .25) / 1.3)); }
      S.jolt = Math.max(0, S.jolt - dt * 3); S.shake = Math.max(0, S.shake - dt * 2.2);
      S.flash = Math.max(0, S.flash - dt * (S.phase === 'out' ? .9 : 1.6));
      S.spinV *= Math.pow(.05, dt); S.spin += S.spinV * dt;
      const targetE = S.phase === 'arrive' ? .2 : S.phase === 'charge' ? .3 + S.hits * .2 : 1;
      S.energy = lerp(S.energy, targetE, 1 - Math.pow(.02, dt));
      const col = mix(MAIN, glowTo, clamp(S.crack) * .3); // stays the box's own color and white; the best tier only tints it

      const sk = S.shake * S.shake * 9, ox = (Math.random() - .5) * sk, oy = (Math.random() - .5) * sk;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      g.save(); g.translate(ox, oy);
      const cyc = platY() - place().size * .55;
      let sky = false;
      if (window.CardbitStage?.backdrop) { try { sky = window.CardbitStage.backdrop(g, now, { Wd: W, Ht: H, cx: W / 2, cy: cyc, platY: platY(), ratio: FL, color: col, energy: S.energy, burst: S.burst > 0 && S.burst < 1 ? 1 - S.burst : 0, reduced: false, state: st, res: lite ? 640 : 1000, layer: lite ? cv : null }); } catch { sky = false; } } // lite: the sky shows straight from the GPU behind this canvas (own state, so the home banner never pulls it away) instead of a copy every 2nd frame
      if (!sky) { const bg = g.createRadialGradient(W / 2, cyc, 10, W / 2, cyc, Math.max(W, H) * .8); bg.addColorStop(0, rgba(col, .35)); bg.addColorStop(.5, '#0d1a1d'); bg.addColorStop(1, '#070d0f'); g.fillStyle = bg; g.fillRect(-20, -20, W + 40, H + 40); }

      // reveal light (replaces the spinning rays): a soft white bloom behind the cube and a column of light rising
      // from the floor through it, both fading once the packs are out
      const lightA = S.phase === 'out' ? (1 - S.t / .45) * .4 : clamp(S.crack * 1.3 - .15) * (1 - clamp((S.burst - .35) / .65) * .6);
      if (lightA > 0) {
        g.save(); g.globalCompositeOperation = 'lighter';
        const R = Math.max(W, H) * .55, bl = g.createRadialGradient(W / 2, cyc, 4, W / 2, cyc, R);
        bl.addColorStop(0, rgba('#ffffff', .45 * lightA)); bl.addColorStop(.25, rgba(col, .22 * lightA)); bl.addColorStop(1, rgba(col, 0));
        g.fillStyle = bl; g.fillRect(0, 0, W, H);
        // the column: a soft beam, brightest at the floor, fading out toward the top
        const cw = place().size * (.85 + S.burst * .4);
        g.globalAlpha = lightA; g.drawImage(beam(), W / 2 - cw, 0, cw * 2, platY() + place().size * .08); g.globalAlpha = 1;
        g.restore();
      }
      // floats down from the sky and hovers above the floor (never touches it): it glides in fast, eases to a stop at
      // hover height with a slow settling turn, then bobs gently; a soft light pulse ripples across the floor when it
      // arrives
      const sz = place().size, FALL = 1.05, HOV = .3;
      let hgt = HOV, tumble = 0;
      if (S.phase === 'arrive' && S.t < FALL) { const k = S.t / FALL, e = 1 - Math.pow(1 - k, 3); hgt = HOV + (platY() / sz + 1.4) * (1 - e); tumble = (1 - e) * 1.1; }
      const settle = S.phase === 'arrive' && S.t >= FALL ? clamp((S.t - FALL) / .5) : 1;
      const bobT = S.phase === 'arrive' ? Math.max(0, S.t - FALL) : T;
      if (S.phase !== 'arrive' || S.t >= FALL) hgt = HOV + Math.sin(bobT * 1.6) * .035 * settle * (1 - S.burst);
      const dropY = -hgt * sz;
      if (S.phase === 'arrive' && S.t >= FALL * .9 && !S.landed) {
        S.landed = true; ripples.push(0, -.25);
        fx.burst(W / 2, platY() - HOV * sz * .5, 20, ['#ffffff', MAIN, PALE], 2.5, { gy: -.01, drag: .97 });
      }
      const squash = S.jolt * .06;
      const tilt = S.phase === 'charge' ? Math.sin(S.jolt * 10) * S.jolt * .08 * (S.hits % 2 ? 1 : -1) : 0;
      const idle = tumble + Math.sin(T * .7) * .12;
      const near = clamp(1 - (hgt - HOV) * 1.2) / (1 + Math.max(0, hgt - HOV) * .5); // shadow + light pool firm up as it comes down
      // light pool the box throws on the floor + landing ripples
      { const e = clamp(S.energy + S.crack * .5) * (1 - S.burst), pr = sz * 1.3;
        g.save(); g.globalCompositeOperation = 'lighter'; g.translate(W / 2, platY()); g.scale(1, FL * 1.6);
        const lp = g.createRadialGradient(0, 0, 2, 0, 0, pr); lp.addColorStop(0, rgba(col, (.1 + e * .4) * near)); lp.addColorStop(1, rgba(col, 0));
        g.fillStyle = lp; g.beginPath(); g.arc(0, 0, pr, 0, TAU); g.fill(); g.restore();
        for (let i = ripples.length - 1; i >= 0; i--) {
          ripples[i] += dt; const rt = ripples[i]; if (rt > 1.1) { ripples.splice(i, 1); continue; } if (rt < 0) continue;
          const r = sz * (.6 + rt * 2.6), a = (1 - rt / 1.1) * .75;
          g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = rgba(MAIN, a); g.lineWidth = 3 * (1 - rt / 1.1) + 1; g.shadowColor = MAIN; g.shadowBlur = 14;
          g.beginPath(); g.ellipse(W / 2, platY(), r, r * FL, 0, 0, TAU); g.stroke(); g.restore();
        }
      }
      // contact shadow: grows and darkens as the box comes down, fades as it dissolves
      { const pw = sz * .9 * (.6 + .4 * near);
        g.save(); g.globalAlpha = .42 * near * near * (1 - S.burst); // soft: it hovers
        const sh0 = g.createRadialGradient(W / 2, platY(), 2, W / 2, platY(), pw); sh0.addColorStop(0, 'rgba(0,0,0,.9)'); sh0.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sh0; g.beginPath(); g.ellipse(W / 2, platY(), pw, pw * FL, 0, 0, TAU); g.fill(); g.restore(); }
      if (B) {
        try {
          B.render({ drop: dropY, squash, tilt, spin: idle + S.spin, crack: S.crack, burst: S.burst, energy: S.energy, color: mix(MAIN, glowTo, .3), reveal: S.reveal, time: T });
          if (B.reflection) g.drawImage(B.reflection, 0, 0, W, H);
          if (B.packInfo) packBlooms(B.packInfo());
          if (top) B.canvas.style.transform = sk ? `translate(${ox.toFixed(1)}px,${oy.toFixed(1)}px)` : '';
          else g.drawImage(B.canvas, 0, 0, W, H);
        } catch (e) { console.error(e); B = null; failed = false; return fallback(); }
        // light flooding out of the seams
        if (S.crack > .02 && S.burst < 1) {
          const c = B.project(0, .5, 0), a = clamp(S.crack) * (1 - S.burst);
          g.save(); g.globalCompositeOperation = 'lighter';
          const lg = g.createRadialGradient(c.x, c.y, 2, c.x, c.y, place().size * (1 + S.crack));
          lg.addColorStop(0, rgba('#ffffff', .55 * a)); lg.addColorStop(.35, rgba(col, .4 * a)); lg.addColorStop(1, rgba(col, 0));
          g.fillStyle = lg; g.fillRect(0, 0, W, H); g.restore();
          if (Math.random() < S.crack * .8) fx.burst(c.x + (Math.random() - .5) * place().size, c.y + (Math.random() - .5) * place().size, 2, [col, '#ffffff'], 2.5, { gy: -.05, drag: .97 });
        }
        // the dissolving tiles shed light particles
        if (S.burst > 0 && S.burst < .45 && Math.random() < .6) { const c = B.project(0, .5, 0); fx.burst(c.x, c.y, 4, [MAIN, '#ffffff'], 8, { gy: 0, drag: .95 }); }
      }
      fx.step(dt, W, H); fx.draw(g, !!sky);
      g.restore();
      const og = tg || g; // labels + flash sit on top of the packs
      const labels = B?.packInfo ? B.packInfo() : null, onTop = S.flash > 0 || !!labels?.some(p => p && p.k >= .55);
      if (tg && (topDirty || onTop)) { tg.setTransform(tdpr, 0, 0, tdpr, 0, 0); tg.clearRect(0, 0, W, H); topDirty = onTop; } // the top canvas is only touched while it shows something
      if (labels) { og.save(); og.translate(ox, oy); tierLabels(og, labels); og.restore(); }
      if (S.flash > 0) { const g = og; g.save(); g.globalAlpha = Math.min(1, S.flash * S.flash * (S.phase === 'out' ? 1.2 : 1)); g.fillStyle = mix('#ffffff', MAIN, .15); g.fillRect(0, 0, W, H); g.restore(); }
      raf = requestAnimationFrame(frame);
    }
    // the tier name under each pack, in its tier colour on a dark pill (Trevor, Dec 9 2026: not clear which tier they are)
    // the soft tier-coloured bloom behind each pack (2D, under the 3D packs)
    function packBlooms(info) {
      g.save(); g.globalCompositeOperation = 'lighter';
      info.forEach((p, i) => {
        if (!p || p.k <= 0) return;
        const t = items[i]?.tier; if (!t) return;
        const col = tierColor(t), cy = (p.y + p.top) / 2, ph = Math.max(10, p.y - p.top), rx = Math.max(p.w * 1.25, ph * .62), ry = ph * .85;
        const a = p.k * p.pulse * (t === 'Common' ? .4 : .7);
        g.save(); g.translate(p.x, cy); g.scale(rx, ry);
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        gr.addColorStop(0, rgba(col, a)); gr.addColorStop(.45, rgba(col, a * .45)); gr.addColorStop(1, rgba(col, 0));
        g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill(); g.restore();
      });
      g.restore();
    }
    function tierLabels(g, info) {
      const fs = Math.round(clamp(Math.min(W, H) * .034, 11, 17));
      g.save(); g.font = '800 ' + fs + 'px Outfit, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      info.forEach((p, i) => {
        if (!p || p.k < .55) return;
        const t = items[i]?.tier; if (!t) return;
        const label = String(t).toUpperCase(), col = tierColor(t), a = clamp((p.k - .55) / .45);
        const tw = g.measureText(label).width, pw = tw + fs * 1.3, ph = fs * 1.75, x = p.x, y = p.y + ph * .5 + fs * .55;
        g.globalAlpha = a;
        g.shadowColor = col; g.shadowBlur = fs * .9;
        g.fillStyle = 'rgba(6,14,17,.86)'; g.beginPath(); if (g.roundRect) g.roundRect(x - pw / 2, y - ph / 2, pw, ph, ph / 2); else g.rect(x - pw / 2, y - ph / 2, pw, ph); g.fill();
        g.shadowBlur = 0; g.lineWidth = 1.5; g.strokeStyle = rgba(col, .9); g.stroke();
        g.fillStyle = mix(col, '#ffffff', .3); g.fillText(label, x, y + fs * .04); // lifted toward white so Rare/Epic read on the dark pill
      });
      g.restore();
    }
    function finish() { if (over) return; over = true; clearTimeout(giveUp); cancelAnimationFrame(raf); ro?.disconnect(); B?.dispose(); song?.stop(); wrap.remove(); done(); }
    wrap.addEventListener('click', e => { if (e.target.closest('.cb-gbx-skip')) finish(); else hit(); });
    wrap.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hit(); } else if (e.key === 'Escape') finish(); });
    raf = requestAnimationFrame(frame);
    return { stop() { over = true; clearTimeout(giveUp); cancelAnimationFrame(raf); ro?.disconnect(); B?.dispose(); song?.stop(); wrap.remove(); inner2d?.stop(); } };
  }

  function mount(host, options = {}) {
    if (!isBox(options) || still()) return base.mount(host, options);
    let inner = null, ended = false;
    const play = themeFor(options).three ? cinematic3d : cinematic;
    const show = play(host, options, () => { if (!ended) inner = base.mount(host, options); });
    return {
      destroy() { ended = true; show.stop(); inner?.destroy?.(); },
      get signal() { return inner?.signal; },
      abort() { inner?.abort?.(); },
    };
  }

  window.CardbitOpening = Object.freeze({ ...base, mount(host, options) { try { return mount(host, options); } catch (e) { console.error(e); return base.mount(host, options); } } });
})();
