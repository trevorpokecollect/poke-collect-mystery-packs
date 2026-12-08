/* Cardbit site: Holiday Mystery Box opening (Trevor, Dec 6-7 2026: "the design and animation need to surpass the
   current pack animation").
   Wraps window.CardbitOpening.mount. For a pack with style "box" it plays a short cinematic on the same GPU nebula
   stage and glass floor as the pack opening (window.CardbitStage), then hands the SAME stored cards to the normal
   reveal player:
     1. Arrival  - snow falls, the box product art drops onto the glass platform with a squash and a floor shockwave.
     2. Charge   - tap the box (or wait): three jolts. Each one sends a ribbon glint across it, leaks light from under the
                   lid and raises the stage energy. The light warms from gold to the best item's tier color on the
                   third jolt, so a Legendary box feels different before it opens.
     3. Burst    - flash, the box surges toward the camera and dissolves into its own light, a pillar of tier-colored
                   light shoots up, gold confetti and snow burst out and the camera shakes; then the reveal takes over.
   It only ever plays the stored result it was given and never asks the server for anything, so Skip, replay and
   refresh can't change or add an award. Skip jumps straight to the reveal. Reduced motion: no cinematic.
   Every other pack plays exactly as before. */
(() => {
  'use strict';
  const base = window.CardbitOpening;
  if (!base?.mount) return;
  const TAU = Math.PI * 2;
  const TIERS = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];
  const FALLBACK = { Common: '#f4f7ff', Uncommon: '#62e987', Rare: '#538fff', Epic: '#b47aff', Legendary: '#ff9b3c' };
  const GOLD = '#ffd36b', RED = '#ff4d5e', CYAN = '#45e3ec';
  const tierColor = t => { const c = window.CardbitLatchScene?.tiers?.[t]?.color; return /^#[0-9a-f]{6}$/i.test(c || '') ? c : FALLBACK[t] || '#f4f7ff'; };
  const bestTier = cards => (cards || []).reduce((b, c) => TIERS.indexOf(c?.tier) > TIERS.indexOf(b) ? c.tier : b, 'Common');
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isBox = o => o?.edition?.style === 'box' && !o.sample;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = k => 1 - Math.pow(1 - k, 3);
  const easeIn = k => k * k * k;
  const backOut = k => { const s = 1.7; k -= 1; return k * k * ((s + 1) * k + s) + 1; };
  const hex = h => { const n = parseInt(String(h).slice(1), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const mix = (a, b, t) => { const A = hex(a), B = hex(b); return '#' + A.map((v, i) => Math.round(lerp(v, B[i], t)).toString(16).padStart(2, '0')).join(''); };
  const rgba = (h, a) => { const [r, g, b] = hex(h); return `rgba(${r},${g},${b},${a})`; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  // Where the lid meets the box in the product art (fraction of its height). The art is made to this line.
  const LID_LINE = Number(document.currentScript?.dataset.lid || .49);

  /* ---------- particles (snow, sparks, confetti, glints) ---------- */
  function Fx() {
    const P = [];
    const add = o => { if (P.length < 420) P.push(Object.assign({ k: 'spark', x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, s: 3, c: '#fff', gy: 0, drag: .96, r: 0, vr: 0 }, o)); };
    return {
      P,
      snow(W, H, n) { for (let i = 0; i < n; i++) add({ k: 'snow', x: Math.random() * W, y: -10 - Math.random() * H, vx: (Math.random() - .5) * .3, vy: .5 + Math.random() * 1.1, s: 1 + Math.random() * 2.6, max: 99, drag: 1, c: '#ffffff', ph: Math.random() * TAU }); },
      burst(x, y, n, cols, spd, o = {}) { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = spd * (.25 + Math.random() * .75); add(Object.assign({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, max: .6 + Math.random() * .7, s: 1.5 + Math.random() * 3, c: cols[i % cols.length], drag: .93, gy: .05 }, o)); } },
      confetti(x, y, n, cols, spd) { for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (Math.random() - .5) * 2.6, v = spd * (.35 + Math.random() * .85); add({ k: 'conf', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, max: 1.6 + Math.random() * 1.2, s: 4 + Math.random() * 5, c: cols[i % cols.length], drag: .975, gy: .16, r: Math.random() * TAU, vr: (Math.random() - .5) * .4 }); } },
      ring(x, y, c, r1, max = .7, w = 4) { add({ k: 'ring', x, y, c, r1, max, w }); },
      step(dt, W, H) {
        const f = Math.min(3, dt * 60);
        for (let i = P.length - 1; i >= 0; i--) {
          const p = P[i]; p.life += dt;
          if (p.k === 'snow') { p.ph += dt * 1.4; p.x += (p.vx + Math.sin(p.ph) * .35) * f; p.y += p.vy * f; if (p.y > H + 10) { p.y = -10; p.x = Math.random() * W; } continue; }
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
          else { g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(p.x, p.y, p.s * .6, 0, TAU); g.fill(); }
        }
        g.restore();
      },
    };
  }

  /* ---------- the box itself: the product art, or a drawn box until art loads ---------- */
  function drawnBox(w, h) {
    // Stand-in used only if the product picture can't load: lid + body, gold ribbon and bow.
    const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h);
    const g = c.getContext('2d'), lidY = h * LID_LINE, bw = w * .78, bx = (w - bw) / 2;
    const body = g.createLinearGradient(0, lidY, w, h); body.addColorStop(0, '#e8394c'); body.addColorStop(1, '#8e1424');
    g.fillStyle = body; g.beginPath(); g.roundRect(bx, lidY, bw, h * .44, 10); g.fill();
    const lid = g.createLinearGradient(0, lidY - h * .1, w, lidY); lid.addColorStop(0, '#ff5a6a'); lid.addColorStop(1, '#b81d30');
    g.fillStyle = lid; g.beginPath(); g.roundRect(bx - w * .04, lidY - h * .1, bw + w * .08, h * .11, 10); g.fill();
    const rib = g.createLinearGradient(w / 2 - 14, 0, w / 2 + 14, 0); rib.addColorStop(0, '#e6b650'); rib.addColorStop(.5, '#fff1c4'); rib.addColorStop(1, '#e6b650');
    g.fillStyle = rib; g.fillRect(w / 2 - w * .055, lidY - h * .1, w * .11, h * .54);
    g.strokeStyle = GOLD; g.lineWidth = w * .045; g.lineCap = 'round';
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(w / 2 + s * w * .12, lidY - h * .14, w * .12, h * .045, s * -.35, 0, TAU); g.stroke(); }
    return c;
  }

  function cinematic(host, options, done) {
    const glowTo = tierColor(bestTier(options.cards));
    const rank = TIERS.indexOf(bestTier(options.cards));
    const wrap = document.createElement('div');
    wrap.className = 'cb-gbx';
    wrap.setAttribute('role', 'button');
    wrap.setAttribute('tabindex', '0');
    wrap.setAttribute('aria-label', 'Open the ' + (options.edition?.name || 'Mystery Box') + '. Tap to shake it open.');
    wrap.innerHTML = '<canvas class="cb-gbx-cv" aria-hidden="true"></canvas>' +
      '<p class="cb-gbx-kicker">' + esc(options.edition?.name || 'Holiday Mystery Box') + '</p>' +
      '<p class="cb-gbx-hint" aria-live="polite">Tap The Box To Open It</p>' +
      '<button type="button" class="cb-gbx-skip">Skip</button>';
    host.appendChild(wrap);
    const cv = wrap.querySelector('canvas'), g = cv.getContext('2d'), hint = wrap.querySelector('.cb-gbx-hint');
    const fx = Fx(), st = {};
    let W = 0, H = 0, dpr = 1, raf = 0, last = 0, T = 0, over = false;
    let art = null, artReady = false, glintCv = null;
    const img = new Image(); img.decoding = 'async';
    img.onload = () => { art = img; artReady = true; };
    img.onerror = () => { artReady = true; };
    if (options.edition?.image) img.src = options.edition.image; else artReady = true;
    function size() {
      const r = wrap.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1);
      W = Math.max(280, r.width); H = Math.max(360, r.height);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    size();
    const ro = window.ResizeObserver ? new ResizeObserver(size) : null; ro?.observe(wrap);
    fx.snow(W, H, Math.round(W * H / 9000));

    // state machine
    const S = { phase: 'arrive', t: 0, hits: 0, jolt: 0, glint: -1, energy: 0, burst: 0, shake: 0, flash: 0, lidT: -1, warm: 0, next: 1.15 };
    const box = () => { const bh = Math.min(H * .74, W * 1.15), aspect = art ? art.naturalWidth / art.naturalHeight : .62; return { w: bh * aspect, h: bh }; };
    const platY = () => H * .86;
    let stand = null;

    function hit() {
      if (S.phase !== 'charge' || S.jolt > .35) return;
      S.hits++; S.jolt = 1; S.glint = 0; S.shake = .5 + S.hits * .25;
      S.warm = clamp(S.hits / 3); S.next = S.t + .5;
      const b = box(), cx = W / 2, top = platY() - b.h, lid = top + b.h * LID_LINE;
      const col = mix(GOLD, glowTo, S.warm);
      fx.burst(cx, lid, 14 + S.hits * 10, [col, GOLD, '#ffffff'], 3 + S.hits * 1.5, { gy: .02 });
      fx.ring(cx, platY(), rgba(col, .9), b.w * (.7 + S.hits * .25), .6);
      hint.textContent = S.hits >= 3 ? '' : S.hits === 2 ? 'One More!' : 'Again!';
      if (S.hits >= 3) { S.phase = 'burst'; S.t = 0; }
      try { navigator.vibrate?.(S.hits >= 3 ? [20, 40, 60] : 15); } catch {}
    }

    function frame(now) {
      raf = 0; if (over) return;
      const dt = last ? Math.min(.05, (now - last) / 1000) : 1 / 60; last = now; T += dt; S.t += dt;
      const cx = W / 2, py = platY(), b = box();
      // phase logic
      if (S.phase === 'arrive' && artReady && S.t > .95) { S.phase = 'charge'; S.t = 0; S.next = .85; fx.ring(cx, py, rgba(CYAN, .9), b.w * 1.1, .8, 5); fx.burst(cx, py, 26, ['#ffffff', CYAN], 4, { gy: -.02 }); S.shake = .5; }
      if (S.phase === 'charge' && S.t > S.next) hit(); // opens by itself if nobody taps
      if (S.phase === 'burst' && S.lidT < 0 && S.t > .32) {
        S.lidT = 0; S.flash = 1; S.shake = 1.4; S.burst = 1;
        const top = py - b.h, lid = top + b.h * LID_LINE;
        fx.burst(cx, lid, 90 + rank * 30, [glowTo, GOLD, '#ffffff', CYAN], 9 + rank * 1.5, { gy: .06 });
        fx.confetti(cx, lid, 70 + rank * 25, [GOLD, '#ffffff', RED, glowTo, '#3ee0a5'], 13);
        fx.ring(cx, py, rgba(glowTo, 1), Math.max(W, H) * .9, 1.1, 7);
        fx.ring(cx, py, rgba(GOLD, .9), Math.max(W, H) * .55, .8, 4);
        try { navigator.vibrate?.([40, 30, 80]); } catch {}
      }
      if (S.phase === 'burst' && S.lidT >= 0) { S.lidT += dt; if (S.lidT > 1.15) return finish(); }
      S.jolt = Math.max(0, S.jolt - dt * 3.2); S.shake = Math.max(0, S.shake - dt * 2.2); S.flash = Math.max(0, S.flash - dt * 1.6); S.burst = Math.max(0, S.burst - dt * .9);
      if (S.glint >= 0) { S.glint += dt * 1.9; if (S.glint > 1) S.glint = -1; }
      const targetE = S.phase === 'arrive' ? .2 : S.phase === 'charge' ? .3 + S.hits * .2 : 1;
      S.energy = lerp(S.energy, targetE, 1 - Math.pow(.02, dt));
      const col = mix(mix(RED, GOLD, .35), glowTo, S.warm);

      // camera shake
      const sk = S.shake * S.shake * 9, ox = (Math.random() - .5) * sk, oy = (Math.random() - .5) * sk;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      g.save(); g.translate(ox, oy);
      // background: the pack opening's GPU nebula + glass floor, tinted to the box's light
      let sky = false;
      if (window.CardbitStage?.backdrop) { try { sky = window.CardbitStage.backdrop(g, now, { Wd: W, Ht: H, cx, cy: py - b.h * .55, platY: py, ratio: .2, color: col, energy: S.energy, burst: S.burst, reduced: false, state: st, res: window.CardbitStage.lite ? 640 : 1000 }); } catch { sky = false; } }
      if (!sky) { const bg = g.createRadialGradient(cx, py - b.h * .5, 10, cx, py - b.h * .5, Math.max(W, H) * .8); bg.addColorStop(0, rgba(col, .35)); bg.addColorStop(.5, '#0d1a1d'); bg.addColorStop(1, '#070d0f'); g.fillStyle = bg; g.fillRect(-20, -20, W + 40, H + 40); }

      // god rays behind the box (warm, then tier colored; stronger for better tiers)
      const rayA = S.phase === 'arrive' ? .25 * clamp(S.t / .9) : S.phase === 'charge' ? .3 + S.hits * .18 : 1 - clamp((S.lidT - .6) / .5);
      if (rayA > 0) {
        g.save(); g.globalCompositeOperation = 'lighter'; g.translate(cx, py - b.h * LID_LINE * .9); g.rotate(T * .12);
        const n = 14 + rank * 2, R = Math.max(W, H);
        for (let i = 0; i < n; i++) { g.rotate(TAU / n); const gr = g.createLinearGradient(0, 0, R, 0); gr.addColorStop(0, rgba(col, .32 * rayA)); gr.addColorStop(1, rgba(col, 0)); g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(R, -R * .05); g.lineTo(R, R * .05); g.closePath(); g.fill(); }
        g.restore();
      }

      // the box: drop with squash, jolts, then the lid half flies off and the base sinks away
      const arriveK = S.phase === 'arrive' ? clamp(S.t / .7) : 1;
      const dropY = S.phase === 'arrive' ? lerp(-H * .9, 0, easeIn(arriveK)) : 0;
      const land = S.phase === 'arrive' ? (arriveK >= 1 ? clamp((S.t - .7) / .25) : 0) : 1;
      const squash = S.phase === 'arrive' && arriveK >= 1 ? Math.sin(land * Math.PI) * .12 : S.jolt * .06;
      const tilt = S.phase === 'charge' ? Math.sin(S.jolt * 9) * S.jolt * .09 * (S.hits % 2 ? 1 : -1) : 0;
      const breathe = S.phase === 'charge' ? Math.sin(T * 3) * .006 + S.hits * .004 * Math.sin(T * 40) : 0;
      const bw = b.w, bh = b.h, x0 = cx - bw / 2, y0 = py - bh + dropY;
      const src = art || (stand ||= drawnBox(bw, bh));
      const sw = art ? art.naturalWidth : src.width, sh = art ? art.naturalHeight : src.height;
      // contact shadow
      g.save(); g.globalAlpha = .55 * (S.lidT >= 0 ? 1 - clamp(S.lidT / .5) : clamp(1 - Math.abs(dropY) / H)); const sh0 = g.createRadialGradient(cx, py, 2, cx, py, bw * .6); sh0.addColorStop(0, 'rgba(0,0,0,.8)'); sh0.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sh0; g.beginPath(); g.ellipse(cx, py, bw * .6, bw * .12, 0, 0, TAU); g.fill(); g.restore();
      const lidK = S.lidT >= 0 ? clamp(S.lidT / .9) : 0;
      // On the burst the box surges toward the camera, over-exposes in the item's light and dissolves into it.
      const surge = lidK ? 1 + easeOut(lidK) * .28 : 1, fade = 1 - clamp((lidK - .3) / .45);
      g.save(); g.translate(cx, py + dropY); g.rotate(tilt); g.scale((1 + squash + breathe) * surge, (1 - squash + breathe) * surge); g.translate(-cx, -(py + dropY));
      g.globalAlpha = fade;
      g.drawImage(src, 0, 0, sw, sh, x0, y0, bw, bh);
      if (lidK > 0) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = fade * clamp(lidK * 3) * .8; g.drawImage(src, 0, 0, sw, sh, x0, y0, bw, bh); g.globalCompositeOperation = 'source-over'; }
      g.globalAlpha = 1;
      // light pouring out of the open gap (grows with each jolt)
      const seamY = y0 + bh * LID_LINE, leak = S.phase === 'charge' ? S.hits * .33 + S.jolt * .25 + .15 + Math.sin(T * 4) * .05 : S.lidT >= 0 ? 1.4 : .1;
      if (leak > 0) {
        g.save(); g.globalCompositeOperation = 'lighter';
        const lg = g.createRadialGradient(cx, seamY, 2, cx, seamY, bw * (.4 + leak * .6)); lg.addColorStop(0, rgba('#ffffff', .85 * clamp(leak))); lg.addColorStop(.25, rgba(col, .65 * clamp(leak))); lg.addColorStop(1, rgba(col, 0));
        g.fillStyle = lg; g.fillRect(cx - bw * 1.5, seamY - bw * 1.2, bw * 3, bw * 2.4); g.restore();
      }
      // ribbon glint sweep across the art
      if (S.glint >= 0 && lidK === 0) {
        // the glint only lights the box itself: masked by the art on a small offscreen canvas
        const gc = glintCv || (glintCv = document.createElement('canvas')), gw = Math.ceil(bw), gh = Math.ceil(bh);
        if (gc.width !== gw || gc.height !== gh) { gc.width = gw; gc.height = gh; }
        const q = gc.getContext('2d'); q.globalCompositeOperation = 'source-over'; q.clearRect(0, 0, gw, gh); q.drawImage(src, 0, 0, sw, sh, 0, 0, gw, gh);
        q.globalCompositeOperation = 'source-in';
        const gx = lerp(-bw * .6, bw * 1.4, S.glint), gg = q.createLinearGradient(gx - bw * .25, 0, gx + bw * .25, bh * .3);
        gg.addColorStop(0, 'rgba(255,255,255,0)'); gg.addColorStop(.5, 'rgba(255,246,214,.7)'); gg.addColorStop(1, 'rgba(255,255,255,0)');
        q.fillStyle = gg; q.fillRect(0, 0, gw, gh);
        g.save(); g.globalCompositeOperation = 'lighter'; g.drawImage(gc, x0, y0, bw, bh); g.restore();
      }
      g.restore();
      // pillar of light when it bursts
      if (S.lidT >= 0) {
        const pk = clamp(S.lidT / .25), pa = 1 - clamp((S.lidT - .55) / .55), pw = bw * (.25 + pk * .45 + rank * .05);
        g.save(); g.globalCompositeOperation = 'lighter';
        const pg = g.createLinearGradient(cx - pw, 0, cx + pw, 0); pg.addColorStop(0, rgba(glowTo, 0)); pg.addColorStop(.35, rgba(glowTo, .55 * pa)); pg.addColorStop(.5, rgba('#ffffff', .95 * pa)); pg.addColorStop(.65, rgba(glowTo, .55 * pa)); pg.addColorStop(1, rgba(glowTo, 0));
        g.fillStyle = pg; g.fillRect(cx - pw, -20, pw * 2, seamY + 20); g.restore();
      }
      fx.step(dt, W, H); fx.draw(g, !!sky);
      g.restore();
      // flash
      if (S.flash > 0) { g.save(); g.globalAlpha = S.flash * S.flash; g.fillStyle = mix('#ffffff', glowTo, .25); g.fillRect(0, 0, W, H); g.restore(); }
      // fade out into the reveal
      if (S.lidT > .8) { g.save(); g.globalAlpha = clamp((S.lidT - .8) / .35) * .85; g.fillStyle = '#0b1416'; g.fillRect(0, 0, W, H); g.restore(); }
      raf = requestAnimationFrame(frame);
    }
    function finish() { if (over) return; over = true; cancelAnimationFrame(raf); ro?.disconnect(); wrap.remove(); done(); }
    wrap.addEventListener('click', e => { if (e.target.closest('.cb-gbx-skip')) finish(); else hit(); });
    wrap.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hit(); } else if (e.key === 'Escape') finish(); });
    raf = requestAnimationFrame(frame);
    return { stop() { over = true; cancelAnimationFrame(raf); ro?.disconnect(); wrap.remove(); } };
  }

  function mount(host, options = {}) {
    if (!isBox(options) || still()) return base.mount(host, options);
    let inner = null, ended = false;
    const show = cinematic(host, options, () => { if (!ended) inner = base.mount(host, options); });
    return {
      destroy() { ended = true; show.stop(); inner?.destroy?.(); },
      get signal() { return inner?.signal; },
      abort() { inner?.abort?.(); },
    };
  }

  window.CardbitOpening = Object.freeze({ ...base, mount(host, options) { try { return mount(host, options); } catch (e) { console.error(e); return base.mount(host, options); } } });
})();
