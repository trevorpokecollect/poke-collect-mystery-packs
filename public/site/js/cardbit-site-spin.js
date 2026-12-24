/* Cardbit Daily Spin v2 (Trevor, Dec 7 2026: "All of the spin animations are really low quality compared to other
   websites. The sound effect is bad, the card spin animation is bad, and the background effects").

   One full-screen canvas behind the spin window draws, every frame:
     1. the approved pack-opening sky: Nebula Vault + digital floor (cardbit-site-stage.js), tinted to the spin's theme
        and reacting to reel speed and the landing burst;
     2. the reel: prize tiles pre-rendered once at high resolution, laid on a curved track (centre tile big and lit,
        neighbours smaller, darker and lower), standing on the floor with a reflection, speed-matched motion smear;
     3. the landing: settle, hit-stop, flash, shockwaves, light rays, a light sweep over the prize, spark burst and a
        small camera shake (bigger for a card), then the prize stays lifted under a slow halo;
     4. themed ambience per spin (leaves, embers, snow, gold glitter, a dragon storm with lightning, prism sparkles).
   Sound is a designed kit (public/site/audio/spin/, source scripts/audio/cardbit-spin-sfx.py): clicker ticks that get
   louder as the reel slows, an air rush that follows speed, a riser timed to end on the landing, an impact and a
   prize sting. Only when Cardbit sound is on (same setting as pack openings).

   The reel is only a picture of the result the server stored (data.result): it never picks or changes a prize. View
   Spin, Skip, replay and refresh show the saved result without another award. Reduced motion: no spin or particles,
   the prize appears in place. Without WebGL2 the sky falls back to a themed gradient; the reel and effects still draw.
   Loaded on /rewards before cardbit-rewards.js; cardbit-rewards.js hands its spin window to window.CardbitSpin.modal(). */
(() => {
  if (window.CardbitSpin) return;
  const VERSION = 'v1';
  const AUDIO_BASE = window.cardbitSpinAudioBase || '/site/audio/spin/';
  const LITE = window.CardbitStage ? !!window.CardbitStage.lite : /iPhone|iPad|iPod/.test(navigator.userAgent);
  const dprOf = () => Math.min(LITE ? 1.6 : 2, window.devicePixelRatio || 1);
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const easeOutCubic = u => 1 - Math.pow(1 - u, 3);
  const easeInOutCubic = u => (u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  const easeOutBack = (u, s = 1.9) => 1 + (s + 1) * Math.pow(u - 1, 3) + s * Math.pow(u - 1, 2);
  const hexRgb = h => { const n = parseInt(String(h).slice(1), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const rgba = (h, a) => { const [r, g, b] = hexRgb(h); return `rgba(${r},${g},${b},${a})`; };
  const mixHex = (h1, h2, k) => { const a = hexRgb(h1), b = hexRgb(h2); return '#' + a.map((v, i) => Math.round(lerp(v, b[i], k)).toString(16).padStart(2, '0')).join(''); };

  /* Each spin's look: a = main colour, b = highlight, mood = nebula tint, motes = ambient particles. */
  const THEMES = {
    basic: { a: '#4BE07A', b: '#D4FF6A', mood: '#27b36a', motes: 'leaf' },
    bronze: { a: '#FF7A3D', b: '#FFD27A', mood: '#ff5a24', motes: 'ember' },
    silver: { a: '#8FE3FF', b: '#E8FBFF', mood: '#4aa6ff', motes: 'snow' },
    gold: { a: '#FFC94D', b: '#FFF0B8', mood: '#ffad1f', motes: 'glitter' },
    cobalt: { a: '#FF4D6D', b: '#FF9A3D', mood: '#e01f3d', motes: 'storm' },
    holo: { a: '#B98CFF', b: '#6AF0FF', mood: '#8f5cff', motes: 'prism' },
  };
  const RARITY = { common: '#a9b8c2', uncommon: '#62e987', rare: '#538fff', epic: '#b47aff', legendary: '#ffb65c', master: '#ffb65c', mythic: '#ffb65c' };
  const rarityColor = r => RARITY[String(r || '').toLowerCase()] || RARITY.rare;
  const isBigRarity = r => /legendary|master|mythic|epic/i.test(String(r || ''));

  /* ---------------------------------------------------------------- sound ---------------------------------------- */
  const SOUNDS = ['tick', 'air', 'riser', 'land', 'win', 'win-card'];
  /* Spin loudness (Trevor, Dec 8 2026: "spin sounds are pretty loud"): output cut to .38 of the Dec 7 level (about 8 dB quieter)
     and it follows the opening Volume slider saved on this device (cardbit.volume.v1, 0-100, same curve as the opening). */
  const SPIN_BASE_GAIN = .38;
  function spinGain() {
    let v = 100;
    try { const raw = localStorage.getItem('cardbit.volume.v1'), n = Number(raw); if (raw !== null && raw !== '' && Number.isFinite(n)) v = Math.max(0, Math.min(100, n)); } catch {}
    return Math.max(.0001, SPIN_BASE_GAIN * Math.pow(v / 100, 1.7));
  }
  function makeAudio(isOn) {
    let ac = null, master = null, out = null, loading = null; const bufs = {};
    let air = null, riser = null, lastTick = 0;
    function ctx() {
      if (ac && ac.state === 'closed') { ac = null; loading = null; for (const k in bufs) delete bufs[k]; }
      if (!ac) {
        const E = window.AudioContext || window.webkitAudioContext; if (!E) return null;
        try {
          ac = new E();
          master = ac.createGain(); master.gain.value = .85;
          const comp = ac.createDynamicsCompressor();
          comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = .003; comp.release.value = .25;
          out = ac.createGain(); out.gain.value = spinGain(); // after the compressor, so the cut is the full amount
          master.connect(comp).connect(out).connect(ac.destination);
        } catch { ac = null; }
      }
      return ac;
    }
    /* iPhone Safari / the Cardbit app leave the context "interrupted" after a lock, call or app switch (Dec 6 2026):
       resume any state that isn't running, on every spin tap. */
    function wake() { const c = ctx(); if (c && out) out.gain.value = spinGain(); if (c && c.state !== 'running') c.resume().catch(() => {}); }
    function load() {
      const c = ctx(); if (!c) return Promise.resolve();
      if (!loading) loading = Promise.all(SOUNDS.map(n => fetch(AUDIO_BASE + n + '.mp3?v=' + VERSION)
        .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
        .then(ab => new Promise((res, rej) => c.decodeAudioData(ab, res, rej)))
        .then(b => { bufs[n] = b; }).catch(() => {})));
      return loading;
    }
    function play(name, o = {}) {
      if (!isOn()) return null;
      const c = ctx(), b = bufs[name]; if (!c || !b || c.state === 'closed') return null;
      const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = o.rate || 1;
      const g = c.createGain(); g.gain.value = o.gain ?? 1;
      s.connect(g);
      if (o.pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = o.pan; g.connect(p).connect(master); } else g.connect(master);
      try { s.start(c.currentTime + (o.at || 0), o.offset || 0); } catch { return null; }
      return { s, g };
    }
    return {
      wake, load,
      /* One clicker tick as a tile passes the pointer. speed 0..1: slow ticks are louder and a little lower. */
      tick(speed) {
        const now = performance.now(); if (now - lastTick < (speed > .6 ? 45 : 28)) return; lastTick = now;
        play('tick', { gain: .32 + (1 - speed) * .5, rate: .94 + Math.random() * .06 + (1 - speed) * .05 - speed * .02, pan: (Math.random() - .5) * .25 });
      },
      airStart() {
        if (air || !isOn()) return; const c = ctx(), b = bufs.air; if (!c || !b) return;
        const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.loopStart = .04; s.loopEnd = Math.max(.1, b.duration - .04);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300; f.Q.value = .7;
        const g = c.createGain(); g.gain.value = 0;
        s.connect(f).connect(g).connect(master); s.start(); air = { s, f, g };
      },
      airSpeed(v) {
        if (!air || !ac) return; const t = ac.currentTime;
        air.f.frequency.setTargetAtTime(260 + 5200 * Math.pow(v, 1.4), t, .06);
        air.g.gain.setTargetAtTime(.5 * Math.pow(v, 1.1), t, .08);
      },
      airStop(fade = .25) {
        if (!air || !ac) { air = null; return; } const a = air; air = null; const t = ac.currentTime;
        a.g.gain.cancelScheduledValues(t); a.g.gain.setValueAtTime(a.g.gain.value, t); a.g.gain.linearRampToValueAtTime(0, t + fade);
        try { a.s.stop(t + fade + .05); } catch {}
      },
      /* Riser that ends exactly `inSec` from now (joins part-way through if the landing is closer than its length). */
      riserEndIn(inSec) {
        this.riserStop(); const b = bufs.riser; if (!b) return;
        const len = b.duration - .06, offset = Math.max(0, len - inSec), at = Math.max(0, inSec - len);
        riser = play('riser', { gain: .55, at, offset });
      },
      riserStop() { if (riser && ac) { try { riser.g.gain.setTargetAtTime(0, ac.currentTime, .03); riser.s.stop(ac.currentTime + .15); } catch {} } riser = null; },
      land(big) { play('land', { gain: big ? 1 : .8 }); play(big ? 'win-card' : 'win', { gain: big ? .62 : .5, at: .05 }); },
      stopAll() { this.airStop(.15); this.riserStop(); },
    };
  }

  /* ---------------------------------------------------------------- sprites -------------------------------------- */
  const glowCache = new Map();
  function glow(color, size = 128) {
    const key = color + size; if (glowCache.has(key)) return glowCache.get(key);
    const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), r = size / 2;
    const gr = g.createRadialGradient(r, r, 0, r, r, r);
    gr.addColorStop(0, rgba('#ffffff', 1)); gr.addColorStop(.12, rgba(color, .95)); gr.addColorStop(.35, rgba(color, .35)); gr.addColorStop(1, rgba(color, 0));
    g.fillStyle = gr; g.fillRect(0, 0, size, size); glowCache.set(key, c); return c;
  }
  /* Soft god-ray fan (white, tinted when drawn with 'lighter' over a colour pass). */
  let raysSprite = null;
  function rays() {
    if (raysSprite) return raysSprite;
    const S = 768, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), r = S / 2;
    g.translate(r, r);
    const N = 18;
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2, w = (i % 3 === 0 ? .11 : .05) * (0.7 + ((i * 37) % 10) / 20);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
      gr.addColorStop(0, 'rgba(255,255,255,.85)'); gr.addColorStop(.25, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, a - w, a + w); g.closePath(); g.fill();
    }
    raysSprite = c; return c;
  }

  /* ---------------------------------------------------------------- prize tiles ---------------------------------- */
  const imgCache = new Map();
  function image(src, onload) {
    if (!src) return null;
    let im = imgCache.get(src);
    if (!im) { im = new Image(); im.decoding = 'async'; im.src = src; imgCache.set(src, im); }
    if (!im.complete && onload) im.addEventListener('load', onload, { once: true });
    return im;
  }
  function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  /** Draws one prize tile into its own canvas at k pixels per CSS px. */
  function paintTile(prize, TW, TH, k, font, sparksArt, onReady) {
    const c = document.createElement('canvas'); c.width = Math.round(TW * k); c.height = Math.round(TH * k);
    const g = c.getContext('2d'); g.scale(k, k);
    const card = prize.kind === 'card', sparks = prize.kind === 'sparks';
    const edge = card ? rarityColor(prize.rarity) : sparks ? '#FFB65C' : '#6f86ff';
    const R = Math.round(TW * .09);
    // body
    const body = g.createLinearGradient(0, 0, 0, TH);
    if (card) { body.addColorStop(0, mixHex('#1b2733', edge, .22)); body.addColorStop(1, mixHex('#0b1117', edge, .08)); }
    else if (sparks) { body.addColorStop(0, '#3b2a14'); body.addColorStop(.55, '#22180c'); body.addColorStop(1, '#130e08'); }
    else { body.addColorStop(0, '#1d2a66'); body.addColorStop(.55, '#141d47'); body.addColorStop(1, '#0c1230'); }
    g.save(); g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 14; g.shadowOffsetY = 6;
    roundRect(g, 1.5, 1.5, TW - 3, TH - 3, R); g.fillStyle = body; g.fill(); g.restore();
    // inner radial light
    const il = g.createRadialGradient(TW / 2, TH * .38, 0, TW / 2, TH * .38, TW * .8);
    il.addColorStop(0, rgba(edge, card ? .28 : .34)); il.addColorStop(1, rgba(edge, 0));
    g.save(); roundRect(g, 1.5, 1.5, TW - 3, TH - 3, R); g.clip(); g.fillStyle = il; g.fillRect(0, 0, TW, TH);
    // fine diagonal texture
    g.globalAlpha = .05; g.strokeStyle = '#fff'; g.lineWidth = 1;
    for (let x = -TH; x < TW; x += 7) { g.beginPath(); g.moveTo(x, TH); g.lineTo(x + TH, 0); g.stroke(); }
    g.restore();
    // metallic border
    const bd = g.createLinearGradient(0, 0, TW, TH);
    bd.addColorStop(0, mixHex(edge, '#ffffff', .55)); bd.addColorStop(.3, edge); bd.addColorStop(.55, mixHex(edge, '#000000', .35)); bd.addColorStop(.8, edge); bd.addColorStop(1, mixHex(edge, '#ffffff', .4));
    roundRect(g, 2, 2, TW - 4, TH - 4, R - .5); g.lineWidth = 2.5; g.strokeStyle = bd; g.stroke();
    roundRect(g, 5, 5, TW - 10, TH - 10, R - 3); g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,.07)'; g.stroke();
    const label = (text, y, size, color) => { g.font = `800 ${size}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(text, TW / 2, y); };
    let ready = true;
    if (card) {
      const pad = TW * .085, iw = TW - pad * 2, ih = Math.min(TH - pad - TH * .17, iw * 1.395), ix = pad, iy = pad;
      const im = image(prize.imageUrl, onReady);
      g.save(); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 10; g.shadowOffsetY = 4;
      roundRect(g, ix, iy, iw, ih, TW * .045); g.fillStyle = '#0a0f13'; g.fill(); g.restore();
      g.save(); roundRect(g, ix, iy, iw, ih, TW * .045); g.clip();
      if (im && im.complete && im.naturalWidth) {
        const s = Math.max(iw / im.naturalWidth, ih / im.naturalHeight) * .985; const dw = im.naturalWidth * s, dh = im.naturalHeight * s;
        g.imageSmoothingQuality = 'high'; g.drawImage(im, ix + (iw - dw) / 2, iy + (ih - dh) / 2, dw, dh);
      } else {
        ready = !prize.imageUrl || (im && im.complete); // broken or no picture: keep the placeholder
        const ph = g.createLinearGradient(ix, iy, ix + iw, iy + ih); ph.addColorStop(0, '#22324a'); ph.addColorStop(1, '#141c2b'); g.fillStyle = ph; g.fillRect(ix, iy, iw, ih);
        label('?', iy + ih / 2, TW * .3, 'rgba(255,255,255,.25)');
      }
      // holo glint across the card picture
      const gl = g.createLinearGradient(ix, iy, ix + iw, iy + ih); gl.addColorStop(0, 'rgba(255,255,255,0)'); gl.addColorStop(.42, 'rgba(255,255,255,0)'); gl.addColorStop(.5, 'rgba(255,255,255,.16)'); gl.addColorStop(.58, 'rgba(255,255,255,0)');
      g.fillStyle = gl; g.fillRect(ix, iy, iw, ih); g.restore();
      // rarity plate
      const name = String(prize.rarity || 'Card').toUpperCase(), py = TH - TH * .085, pw = TW * .74, phh = TH * .095;
      roundRect(g, (TW - pw) / 2, py - phh / 2, pw, phh, phh / 2); g.fillStyle = rgba(edge, .16); g.fill(); g.lineWidth = 1; g.strokeStyle = rgba(edge, .55); g.stroke();
      label(name, py + .5, Math.round(TW * .078), mixHex(edge, '#ffffff', .25));
    } else if (sparks) {
      const im = image(prize.art, onReady), sz = TW * .5;
      const halo = g.createRadialGradient(TW / 2, TH * .36, 0, TW / 2, TH * .36, sz * .9); halo.addColorStop(0, 'rgba(255,190,92,.45)'); halo.addColorStop(1, 'rgba(255,190,92,0)');
      g.fillStyle = halo; g.fillRect(0, 0, TW, TH);
      if (im && im.complete && im.naturalWidth) g.drawImage(im, (TW - sz) / 2, TH * .36 - sz / 2, sz, sz); else { ready = !prize.art || (im && im.complete); label('⚡', TH * .36, sz * .8, '#FFB65C'); }
      const amt = Number(prize.amount || 0).toLocaleString('en-US');
      const ag = g.createLinearGradient(0, TH * .6, 0, TH * .74); ag.addColorStop(0, '#FFE2A8'); ag.addColorStop(1, '#FFAA45');
      label(amt, TH * .67, Math.round(TW * (amt.length > 4 ? .2 : .25)), ag);
      label('SPARKS', TH * .84, Math.round(TW * .085), 'rgba(255,214,150,.78)');
    } else {
      const cx = TW / 2, cy = TH * .36, r = TW * .22;
      const halo = g.createRadialGradient(cx, cy, 0, cx, cy, r * 2.2); halo.addColorStop(0, 'rgba(110,140,255,.5)'); halo.addColorStop(1, 'rgba(110,140,255,0)'); g.fillStyle = halo; g.fillRect(0, 0, TW, TH);
      const orb = g.createRadialGradient(cx - r * .35, cy - r * .4, r * .1, cx, cy, r); orb.addColorStop(0, '#d6e4ff'); orb.addColorStop(.35, '#7d96ff'); orb.addColorStop(1, '#3048d8');
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = orb; g.fill(); g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,.55)'; g.stroke();
      label('XP', cy + 1, Math.round(r * .82), '#ffffff');
      const ag = g.createLinearGradient(0, TH * .6, 0, TH * .74); ag.addColorStop(0, '#e3eaff'); ag.addColorStop(1, '#94a9ff');
      label('+' + Number(prize.amount || 0).toLocaleString('en-US'), TH * .67, Math.round(TW * .24), ag);
      label('XP', TH * .84, Math.round(TW * .085), 'rgba(190,205,255,.78)');
    }
    // top gloss
    g.save(); roundRect(g, 2, 2, TW - 4, TH - 4, R); g.clip();
    const gs = g.createLinearGradient(0, 0, 0, TH * .45); gs.addColorStop(0, 'rgba(255,255,255,.13)'); gs.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gs; g.fillRect(0, 0, TW, TH * .45);
    g.restore();
    return { cv: c, ready };
  }

  /* ---------------------------------------------------------------- the stage ------------------------------------ */
  function makeStage(canvas, anchorEl, opts) {
    const g = canvas.getContext('2d');
    const S = {
      theme: THEMES.basic, themeId: 'basic', W: 0, H: 0, dpr: 1, TW: 160, TH: 228, P: 176,
      x: 0, v: 0, vmax: 3.4, mode: 'idle', pool: [], over: new Map(), seed: Math.random() * 1e4 | 0,
      tiles: new Map(), bg: {}, bgOk: true, burst: 0, energy: 0, lastIdx: null,
      t0: 0, last: 0, raf: 0, running: false, motes: [], parts: [], rings: [], bolt: null, flash: 0, flashColor: '#fff',
      shake: 0, win: null, hero: null, font: 'system-ui, sans-serif', reveal: 0, nextStorm: 0,
    };
    const fontFamily = () => { try { const h = anchorEl.closest('[data-rw-modal]')?.querySelector('h2'); return getComputedStyle(h || document.body).fontFamily || S.font; } catch { return S.font; } };
    function layout() {
      const W = window.innerWidth, H = window.innerHeight, d = dprOf();
      if (W !== S.W || H !== S.H || d !== S.dpr) {
        S.W = W; S.H = H; S.dpr = d; canvas.width = Math.round(W * d); canvas.height = Math.round(H * d);
        canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      }
      const a = anchorEl.getBoundingClientRect();
      // phones show about 3.5 prizes across; wider screens are limited by the reel's height
      let TH = Math.round(clamp(a.height * .8, 140, 250)), TW = Math.round(TH * .7);
      if (TW > W / 3.3) { TW = Math.round(W / 3.3); TH = Math.round(TW / .7); }
      if (TW !== S.TW || TH !== S.TH) { S.TW = TW; S.TH = TH; S.P = TW + Math.round(TW * .1); S.tiles.clear(); }
      S.cx = a.left + a.width / 2; S.cy = a.top + a.height / 2 + TH * .02; S.floorY = S.cy + TH / 2;
      return a;
    }
    function tileFor(prize) {
      const key = prize.kind === 'card' ? 'c|' + prize.imageUrl + '|' + prize.rarity : prize.kind + '|' + prize.amount;
      let t = S.tiles.get(key);
      if (!t || (!t.ready && t.retry < performance.now())) {
        const k = S.dpr * 1.45;
        const p = paintTile({ ...prize, art: opts.sparksArt }, S.TW, S.TH, k, S.font, opts.sparksArt, () => { const x = S.tiles.get(key); if (x) x.retry = 0; });
        t = { cv: p.cv, ready: p.ready, retry: performance.now() + 400, blur: null }; S.tiles.set(key, t);
      }
      return t;
    }
    /* Motion-blurred copy of a tile, made once: the tile averaged over a short horizontal sweep. At speed the reel
       crossfades to it, which reads as real motion blur instead of stacked copies. */
    function blurOf(t) {
      if (t.blur) return t.blur;
      const c = document.createElement('canvas'), pad = Math.round(t.cv.width * .22); c.width = t.cv.width + pad * 2; c.height = t.cv.height;
      const b = c.getContext('2d'), N = LITE ? 9 : 14; b.globalCompositeOperation = 'lighter'; b.globalAlpha = 1 / N;
      for (let i = 0; i < N; i++) b.drawImage(t.cv, pad + (i / (N - 1) - .5) * pad * 2, 0);
      t.blur = { cv: c, pad: pad / t.cv.width }; return t.blur;
    }
    const hash = i => { let h = (i * 374761393 + S.seed * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0); };
    const itemAt = i => S.over.get(i) || S.pool[hash(i) % S.pool.length];

    /* ---- ambient motes, per theme ---- */
    function seedMotes() {
      const n = LITE ? 34 : 60; S.motes = [];
      for (let i = 0; i < n; i++) S.motes.push(newMote(true));
    }
    function newMote(anywhere) {
      const T = S.theme.motes, W = S.W || 1200, H = S.H || 800, m = { x: Math.random() * W, y: anywhere ? Math.random() * H : 0, z: Math.random(), ph: Math.random() * 6.28, life: 0 };
      const near = m.z > .82;
      if (T === 'snow') { m.vx = (Math.random() - .5) * .012; m.vy = .018 + m.z * .04; if (!anywhere) m.y = -10; m.s = near ? 3 + Math.random() * 3 : 1 + m.z * 2.2; m.c = '#ffffff'; }
      else if (T === 'ember' || T === 'storm') { m.vx = (Math.random() - .5) * .02 + (T === 'storm' ? -.03 : 0); m.vy = -(.02 + m.z * .05); if (!anywhere) m.y = H + 10; m.s = near ? 2.6 + Math.random() * 2 : 1 + m.z * 1.6; m.c = Math.random() < .5 ? S.theme.a : S.theme.b; }
      else if (T === 'leaf') { m.vx = .01 + Math.random() * .02; m.vy = -(.008 + m.z * .02); if (!anywhere) m.y = H + 10; m.s = near ? 2.4 + Math.random() * 2 : 1 + m.z * 1.8; m.c = Math.random() < .6 ? S.theme.a : S.theme.b; }
      else if (T === 'glitter') { m.vx = (Math.random() - .5) * .006; m.vy = .006 + m.z * .012; if (!anywhere) m.y = -10; m.s = near ? 2.4 + Math.random() * 2 : 1 + m.z * 1.8; m.c = Math.random() < .5 ? S.theme.a : S.theme.b; m.tw = true; }
      else { m.vx = (Math.random() - .5) * .01; m.vy = -(.006 + m.z * .012); if (!anywhere) m.y = H + 10; m.s = near ? 2.4 + Math.random() * 2 : 1 + m.z * 1.6; m.hue = Math.random(); m.tw = true; }
      return m;
    }
    function drawMotes(dt, front, speed) {
      const T = S.theme.motes; g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < S.motes.length; i++) {
        const m = S.motes[i]; if ((m.z > .82) !== front) continue;
        const sp = 1 + speed * 5 * (.4 + m.z);
        m.x += (m.vx - speed * .25 * (.3 + m.z)) * dt * (T === 'snow' ? 1 : sp * .5 + .5); m.y += m.vy * dt * sp; m.ph += dt * .002;
        if (T === 'snow' || T === 'leaf') m.x += Math.sin(m.ph * 1.3) * .03 * dt * m.z;
        if (m.y < -20 || m.y > S.H + 20 || m.x < -40 || m.x > S.W + 40) { Object.assign(m, newMote(false)); if (m.x < 0 || m.x > S.W) m.x = Math.random() * S.W; continue; }
        let a = (.25 + m.z * .55) * (m.tw ? .45 + .55 * Math.pow(Math.max(0, Math.sin(m.ph * 3 + i)), 3) : (T === 'ember' || T === 'storm' ? .6 + .4 * Math.sin(m.ph * 9 + i) : 1));
        const col = T === 'prism' ? `hsl(${(m.hue * 360 + m.ph * 30) % 360},100%,72%)` : m.c;
        const sz = m.s * (front ? 7 : 5.5) * (1 + speed * .6);
        g.globalAlpha = clamp(a); const spr = glow(T === 'prism' ? '#ffffff' : col, 64);
        if (speed > .15 && T !== 'snow') { // motion streak with the reel
          g.globalAlpha = clamp(a * .5); g.drawImage(spr, m.x - sz / 2, m.y - sz / 4, sz * (1 + speed * 5), sz / 2);
        } else g.drawImage(spr, m.x - sz / 2, m.y - sz / 2, sz, sz);
        if (T === 'prism') { g.globalAlpha = clamp(a * .7); g.drawImage(glow(col, 64), m.x - sz / 2, m.y - sz / 2, sz, sz); }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    /* Dragon Spin storm: a forked bolt every few seconds lights the sky; one strikes the prize on landing. */
    function strike(toX, toY, big) {
      const pts = [[toX + (Math.random() - .5) * S.W * .5, -20]]; const n = 14;
      for (let i = 1; i <= n; i++) { const u = i / n; pts.push([lerp(pts[0][0], toX, u) + (Math.random() - .5) * 60 * (1 - u * .7), lerp(-20, toY, u)]); }
      const forks = []; for (let f = 0; f < 3; f++) { const at = 3 + (Math.random() * 7 | 0), p = pts[at], fk = [p]; let [x, y] = p; for (let i = 0; i < 5; i++) { x += (Math.random() - .3) * 50 * (f % 2 ? -1 : 1); y += 30 + Math.random() * 25; fk.push([x, y]); } forks.push(fk); }
      S.bolt = { pts, forks, t: 0, big }; S.flash = Math.max(S.flash, big ? .3 : .18); S.flashColor = mixHex(S.theme.b, '#ffffff', .6); S.burst = Math.max(S.burst, .6);
    }
    function drawBolt(dt) {
      const b = S.bolt; if (!b) return; b.t += dt; const life = b.big ? 520 : 380; if (b.t > life) { S.bolt = null; return; }
      const a = (1 - b.t / life) * (b.t % 90 < 45 || b.t > 160 ? 1 : .35);
      const line = (pts, w, col, al) => { g.globalAlpha = al; g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
      g.save(); g.globalCompositeOperation = 'lighter';
      line(b.pts, 16, S.theme.a, a * .18); line(b.pts, 6, S.theme.b, a * .45); line(b.pts, 2, '#ffffff', a);
      for (const f of b.forks) { line(f, 6, S.theme.a, a * .2); line(f, 1.4, '#ffeef2', a * .7); }
      g.restore(); g.globalAlpha = 1;
    }

    /* ---- particles + rings ---- */
    function burstParticles(x, y, big, colors) {
      const n = big ? (LITE ? 110 : 170) : (LITE ? 44 : 64);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = (big ? .35 : .22) + Math.random() * (big ? .85 : .5);
        S.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (big ? .25 : .15), life: 0, max: 700 + Math.random() * (big ? 1300 : 800), s: 1.4 + Math.random() * (big ? 3.4 : 2.4), c: colors[i % colors.length], spin: Math.random() < .3 });
      }
    }
    function drawParticles(dt) {
      if (!S.parts.length) return; g.globalCompositeOperation = 'lighter';
      for (let i = S.parts.length - 1; i >= 0; i--) {
        const p = S.parts[i]; p.life += dt; if (p.life > p.max) { S.parts.splice(i, 1); continue; }
        const drag = Math.pow(.9965, dt); p.vx *= drag; p.vy = p.vy * drag + .00055 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        const u = p.life / p.max, a = (1 - u) * (u < .05 ? u / .05 : 1), sz = p.s * 9 * (1 - u * .5);
        g.globalAlpha = a * .9; g.drawImage(glow(p.c, 64), p.x - sz / 2, p.y - sz / 2, sz, sz);
        const vl = Math.hypot(p.vx, p.vy); if (vl > .12) { g.globalAlpha = a * .5; g.strokeStyle = p.c; g.lineWidth = p.s * .7; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 28, p.y - p.vy * 28); g.stroke(); }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    function drawRings(dt) {
      if (!S.rings.length) return; g.save(); g.globalCompositeOperation = 'lighter';
      for (let i = S.rings.length - 1; i >= 0; i--) {
        const r = S.rings[i]; r.t += dt; const u = r.t / r.dur; if (u >= 1) { S.rings.splice(i, 1); continue; }
        if (r.t < 0) continue;
        const e = easeOutCubic(u), rad = lerp(r.r0, r.r1, e), a = (1 - u) * r.a;
        for (const [w, al, col] of [[r.w * 3.2, .12, r.c], [r.w * 1.3, .35, r.c], [r.w * .45, .9, '#ffffff']]) {
          g.globalAlpha = a * al; g.strokeStyle = col; g.lineWidth = Math.max(.5, w * (1 - u * .7));
          g.beginPath(); g.ellipse(r.x, r.y, rad, rad * r.squash, 0, 0, Math.PI * 2); g.stroke();
        }
      }
      g.restore();
    }

    /* ---- the reel ---- */
    let refl = null;
    function drawReel(now, dt, speed) {
      const { W, cx, cy, TW, TH, P } = S, half = W / 2 + TW;
      const heroK = S.hero ? S.hero.k : 0, heroT = S.hero ? S.hero.t : 0;
      const first = Math.floor((S.x - half) / P) - 1, last = Math.ceil((S.x + half) / P) + 1;
      const smear = clamp((speed - .1) / .55);
      // reflection strip (tiles flipped under the floor line, faded by one gradient pass)
      const rh = Math.round(TH * .55);
      if (!refl) refl = document.createElement('canvas');
      const rw = Math.round(W * S.dpr), rhp = Math.round(rh * S.dpr);
      if (refl.width !== rw || refl.height !== rhp) { refl.width = rw; refl.height = rhp; }
      const rg = refl.getContext('2d'); rg.setTransform(1, 0, 0, 1, 0, 0); rg.clearRect(0, 0, rw, rhp); rg.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
      const order = [];
      for (let i = first; i <= last; i++) {
        const sx = cx + i * P - S.x, d = (sx - cx) / (W * .5), ad = Math.abs(d);
        if (ad > 1.25) continue;
        order.push({ i, sx, d, ad });
      }
      order.sort((a, b) => b.ad - a.ad); // far tiles first, the centre tile on top
      for (const o of order) {
        const { i, sx, d, ad } = o, isWin = S.win && i === S.win.idx;
        let scale = 1 - .26 * Math.pow(Math.min(1, ad), 1.4), y = cy + Math.pow(Math.min(1, ad), 2) * TH * .1, alpha = 1 - clamp((ad - .78) / .42);
        let squash = Math.cos(Math.min(1, ad) * .85);
        const centre = clamp(1 - Math.abs(sx - cx) / (P * .75));
        if (S.mode === 'idle' || S.mode === 'spin') scale *= 1 + .07 * centre * (1 - speed);
        if (heroK > 0) {
          if (isWin) { const lift = easeOutBack(clamp(heroT / 520), 1.6); scale = lerp(scale, S.hero.big ? 1.12 : 1.08, clamp(lift)); squash = lerp(squash, 1, heroK); }
          else { alpha *= lerp(1, S.hero.replay ? 0 : .16, clamp(heroT / 420)); y += TH * .05 * clamp(heroT / 500); scale *= lerp(1, .93, clamp(heroT / 500)); }
        }
        if (alpha <= .01) continue;
        const te = tileFor(itemAt(i)), cv = te.cv, w = TW * scale * squash, h = TH * scale;
        const tx = sx - w / 2, ty = y - h / 2, dark = clamp(Math.pow(ad, 1.3) * .62 + (heroK > 0 && !isWin ? .2 * heroK : 0), 0, .8);
        // rarity/theme glow behind the centre tile and the winner
        if (centre > .02 || isWin) {
          const item = itemAt(i), col = item.kind === 'card' ? rarityColor(item.rarity) : S.theme.a;
          const gk = isWin && heroK > 0 ? .9 * heroK : centre * .45 * (1 - speed);
          if (gk > .01) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = gk; const gs = Math.max(w, h) * 2.1; g.drawImage(glow(col, 128), sx - gs / 2, y - gs / 2, gs, gs); g.globalCompositeOperation = 'source-over'; }
        }
        // motion blur: crossfade to the pre-blurred tile with speed
        if (smear > .02 && !isWin) {
          const bl = blurOf(te), bw = w * (1 + bl.pad * 2);
          g.globalAlpha = alpha * Math.min(1, smear * 1.4); g.drawImage(bl.cv, tx - w * bl.pad, ty, bw, h);
          if (smear < .7) { g.globalAlpha = alpha * (1 - smear / .7); g.drawImage(cv, tx, ty, w, h); }
        } else { g.globalAlpha = alpha; g.drawImage(cv, tx, ty, w, h); }
        if (dark > .01) { g.globalAlpha = alpha * dark; g.fillStyle = '#04070a'; roundRect(g, tx + 1, ty + 1, w - 2, h - 2, w * .09); g.fill(); }
        // reflection
        rg.globalAlpha = alpha * (1 - dark) * .55; rg.save(); rg.translate(0, (y + h / 2) - S.floorY); rg.scale(1, -1); rg.drawImage(cv, tx, -h, w, h); rg.restore();
        // winner light sweep
        if (isWin && heroK > 0 && heroT > 140 && heroT < 900) {
          const u = (heroT - 140) / 760, bx = tx - w * .6 + (w * 2.2) * easeInOutCubic(u);
          g.save(); roundRect(g, tx + 2, ty + 2, w - 4, h - 4, w * .09); g.clip(); g.globalCompositeOperation = 'lighter';
          const sw = g.createLinearGradient(bx - w * .35, ty, bx + w * .35, ty + h * .4); sw.addColorStop(0, 'rgba(255,255,255,0)'); sw.addColorStop(.5, 'rgba(255,255,255,.55)'); sw.addColorStop(1, 'rgba(255,255,255,0)');
          g.globalAlpha = 1 - u * .3; g.fillStyle = sw; g.fillRect(tx, ty, w, h); g.restore();
        }
        if (isWin && heroK > 0) { // bright rim on the prize
          const item = itemAt(i), col = item.kind === 'card' ? rarityColor(item.rarity) : S.theme.b;
          g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = .55 * heroK * (.75 + .25 * Math.sin(now * .004)); g.lineWidth = 3; g.strokeStyle = col; g.shadowColor = col; g.shadowBlur = 22;
          roundRect(g, tx + 1.5, ty + 1.5, w - 3, h - 3, w * .09); g.stroke(); g.restore();
        }
        g.globalAlpha = 1;
      }
      // floor reflection, fading with depth
      rg.setTransform(1, 0, 0, 1, 0, 0); rg.globalAlpha = 1; rg.globalCompositeOperation = 'destination-in';
      const fade = rg.createLinearGradient(0, 0, 0, rhp); fade.addColorStop(0, 'rgba(0,0,0,.5)'); fade.addColorStop(.6, 'rgba(0,0,0,.08)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
      rg.fillStyle = fade; rg.fillRect(0, 0, rw, rhp); rg.globalCompositeOperation = 'source-over';
      g.drawImage(refl, 0, S.floorY + 2, W, rh);
    }
    /* Pointer: a glowing gate at the centre with chevrons above and below; it flicks on every tick. */
    let flick = 0;
    function drawPointer(dt, speed) {
      const { cx, cy, TH } = S, top = cy - TH * .62, bot = cy + TH * .62, a = S.hero ? 1 - S.hero.k : 1;
      if (a <= .02) return;
      flick = Math.max(0, flick - dt / 140);
      g.save(); g.globalCompositeOperation = 'lighter';
      const tt = cy - TH * .5, tb = cy + TH * .5;
      for (const [y0, y1, up] of [[top, tt, 1], [tb, bot, 0]]) { const bm = g.createLinearGradient(0, y0, 0, y1); bm.addColorStop(up ? 0 : 1, rgba(S.theme.b, 0)); bm.addColorStop(up ? 1 : 0, rgba(S.theme.b, .8 * a)); g.fillStyle = bm; g.fillRect(cx - 1, y0, 2, y1 - y0); }
      if (speed > .05) { g.globalAlpha = speed * .35 * a; g.fillStyle = rgba(S.theme.b, 1); g.fillRect(cx - .75, tt, 1.5, TH); g.globalAlpha = speed * .22 * a; g.drawImage(glow(S.theme.a, 128), cx - 24, tt, 48, TH); }
      g.restore();
      const chev = (y, dir) => {
        g.save(); g.translate(cx, y); g.rotate(dir * flick * .28 * (dir > 0 ? 1 : -1)); g.globalAlpha = a;
        g.shadowColor = S.theme.a; g.shadowBlur = 16; g.fillStyle = mixHex(S.theme.b, '#ffffff', .35);
        g.beginPath(); g.moveTo(-11, -dir * 9); g.lineTo(11, -dir * 9); g.lineTo(0, dir * 8); g.closePath(); g.fill();
        g.restore();
      };
      chev(top - 6, 1); chev(bot + 6, -1);
    }

    /* ---- frame ---- */
    function frame(now) {
      if (!S.running) return;
      const dt = Math.min(48, now - (S.last || now)); S.last = now;
      const still = reducedMotion();
      layout(); step(now, dt, still);
      const speed = clamp(S.v / S.vmax);
      S.energy += (speed - S.energy) * (1 - Math.pow(.9, dt / 16));
      S.burst *= Math.pow(.955, dt / 16);
      g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
      // camera shake after the landing
      let sx = 0, sy = 0; if (S.shake > .05 && !still) { sx = (Math.random() - .5) * S.shake; sy = (Math.random() - .5) * S.shake; S.shake *= Math.pow(.86, dt / 16); }
      // 1. sky
      let skyOk = false;
      if (S.bgOk && window.CardbitStage?.backdrop) {
        try { skyOk = window.CardbitStage.backdrop(g, now, { Wd: S.W, Ht: S.H, cx: S.cx, cy: S.cy, platY: S.floorY + 2, ratio: .2, color: S.theme.mood, energy: Math.min(1, .25 + S.energy * .75 + S.burst * .5), burst: S.burst, reduced: still, state: S.bg, res: LITE ? 760 : 1100 }); } catch { skyOk = false; }
        if (!skyOk) S.bgOk = false;
      }
      if (!skyOk) {
        const bgc = g.createRadialGradient(S.cx, S.cy, 0, S.cx, S.cy, Math.max(S.W, S.H) * .75);
        bgc.addColorStop(0, rgba(S.theme.mood, .45)); bgc.addColorStop(.5, rgba(S.theme.mood, .12)); bgc.addColorStop(1, '#04070a');
        g.fillStyle = '#04070a'; g.fillRect(0, 0, S.W, S.H); g.fillStyle = bgc; g.fillRect(0, 0, S.W, S.H);
      }
      g.save(); g.translate(sx, sy);
      // dark band behind the reel so the prizes read crisply over the bright nebula
      const band = g.createLinearGradient(0, S.cy - S.TH, 0, S.cy + S.TH); band.addColorStop(0, 'rgba(3,6,9,0)'); band.addColorStop(.5, 'rgba(3,6,9,.42)'); band.addColorStop(1, 'rgba(3,6,9,0)');
      g.fillStyle = band; g.fillRect(-20, S.cy - S.TH, S.W + 40, S.TH * 2);
      if (!still) drawMotes(dt, false, speed);
      if (S.theme.motes === 'storm' && !still) { if (now > S.nextStorm && S.mode !== 'land') { S.nextStorm = now + 2600 + Math.random() * 3800; strike(Math.random() * S.W, S.H * (.35 + Math.random() * .2), false); } drawBolt(dt); }
      // hero halo behind the prize
      if (S.hero && S.hero.k > 0) {
        const hk = S.hero.k, rs = Math.max(S.W, S.H) * (S.hero.big ? .95 : .7), col = S.hero.color;
        g.save(); g.globalCompositeOperation = 'lighter'; g.translate(S.cx, S.cy); g.rotate(now * .00011);
        g.globalAlpha = hk * (S.hero.big ? .42 : .26); g.drawImage(rays(), -rs / 2, -rs / 2, rs, rs);
        g.rotate(-now * .00025); g.globalAlpha = hk * (S.hero.big ? .3 : .16);
        const rs2 = rs * .7; g.drawImage(rays(), -rs2 / 2, -rs2 / 2, rs2, rs2);
        g.restore();
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = hk * .55; const gs = S.TH * 3.2; g.drawImage(glow(col, 128), S.cx - gs / 2, S.cy - gs / 2, gs, gs); g.restore();
      }
      drawReel(now, dt, still ? 0 : speed);
      drawPointer(dt, speed);
      drawRings(dt);
      drawParticles(dt);
      if (S.bolt && S.bolt.big) drawBolt(0);
      if (!still) drawMotes(dt, true, speed);
      g.restore();
      // flash
      if (S.flash > .01) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = S.flash; g.fillStyle = S.flashColor; g.fillRect(0, 0, S.W, S.H); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; S.flash *= Math.pow(.86, dt / 16); }
      // side vignette: the reel fades into the scene at the screen edges
      const vg = g.createLinearGradient(0, 0, S.W, 0); vg.addColorStop(0, 'rgba(2,4,6,.55)'); vg.addColorStop(.12, 'rgba(2,4,6,0)'); vg.addColorStop(.88, 'rgba(2,4,6,0)'); vg.addColorStop(1, 'rgba(2,4,6,.55)');
      g.fillStyle = vg; g.fillRect(0, 0, S.W, S.H);
      S.raf = requestAnimationFrame(frame);
    }

    /* ---- motion ---- */
    function crossing(speed) {
      const idx = Math.floor((S.x + S.P / 2) / S.P);
      if (S.lastIdx != null && idx !== S.lastIdx) { opts.onTick?.(speed); flick = 1; }
      S.lastIdx = idx;
    }
    function step(now, dt, still) {
      if (S.mode === 'idle') { S.v += (0.022 - S.v) * .05; if (!still) S.x += S.v * dt; return; }
      if (S.mode === 'spin') {
        const k = clamp((now - S.t0) / 420); S.v = lerp(S.v0 || 0, S.vmax, easeOutCubic(k)); S.x += S.v * dt;
        crossing(clamp(S.v / S.vmax)); opts.onSpeed?.(clamp(S.v / S.vmax)); return;
      }
      if (S.mode === 'decel') {
        const u = clamp((now - S.t0) / S.T), p = S.pw;
        S.x = S.dx0 + S.D * (1 - Math.pow(1 - u, p)); S.v = S.D * p * Math.pow(1 - u, p - 1) / S.T;
        crossing(clamp(S.v / S.vmax)); opts.onSpeed?.(clamp(S.v / S.vmax));
        if (u >= 1) { S.mode = 'settle'; S.t0 = now; S.sx0 = S.x; S.v = 0; opts.onSpeed?.(0); }
        return;
      }
      if (S.mode === 'settle') {
        const u = clamp((now - S.t0) / 380); S.x = lerp(S.sx0, S.win.idx * S.P, easeInOutCubic(u)); crossing(0);
        if (u >= 1) { S.mode = 'stop'; S.t0 = now; }
        return;
      }
      if (S.mode === 'stop') { if (now - S.t0 >= 70) impact(now); return; } // hit-stop: a beat of stillness before the hit
      if (S.mode === 'land') { if (S.hero) { S.hero.t += dt; S.hero.k = clamp(S.hero.k + dt / 260); } }
    }
    function impact(now, quiet) {
      S.mode = 'land'; S.v = 0; S.x = S.win.idx * S.P;
      const prize = S.win.prize, big = prize.kind === 'card', col = big ? rarityColor(prize.rarity) : S.theme.a;
      S.hero = { t: 0, k: 0, big, color: col, replay: !!quiet };
      if (quiet) { S.hero.t = 2000; S.hero.k = 1; return; }
      const still = reducedMotion();
      opts.onImpact?.(prize, big);
      if (still) { S.hero.t = 2000; S.hero.k = 1; return; }
      S.flash = big ? .34 : .2; S.flashColor = mixHex(col, '#ffffff', .55); S.burst = 1; S.shake = big ? 14 : 6;
      const y = S.cy;
      S.rings.push({ x: S.cx, y, r0: S.TW * .45, r1: Math.max(S.W, S.H) * .65, w: 5, a: 1, c: col, t: 0, dur: 900, squash: 1 });
      S.rings.push({ x: S.cx, y: S.floorY, r0: S.TW * .4, r1: S.W * .55, w: 3, a: .8, c: S.theme.b, t: -60, dur: 1100, squash: .2 });
      if (big) S.rings.push({ x: S.cx, y, r0: S.TW * .3, r1: Math.max(S.W, S.H) * .45, w: 3, a: .9, c: S.theme.b, t: -140, dur: 1000, squash: 1 });
      burstParticles(S.cx, y, big || isBigRarity(prize.rarity), big ? [col, S.theme.b, '#ffffff', S.theme.a] : [S.theme.a, S.theme.b, '#ffffff']);
      if (S.theme.motes === 'storm') strike(S.cx, y - S.TH * .4, true);
    }

    return {
      theme(id) { S.themeId = THEMES[id] ? id : 'basic'; S.theme = THEMES[S.themeId]; S.bg = {}; seedMotes(); S.nextStorm = performance.now() + 1500; },
      setPool(pool) { S.pool = pool && pool.length ? pool : [{ kind: 'xp', amount: 25 }]; S.over.clear(); S.win = null; S.hero = null; S.parts = []; S.rings = []; S.mode = 'idle'; S.v = 0; S.x = Math.random() * 1e5 | 0; S.lastIdx = null; },
      start() { if (S.running) return; S.font = fontFamily(); S.running = true; S.last = 0; layout(); if (!S.motes.length) seedMotes(); S.raf = requestAnimationFrame(frame); },
      stop() { S.running = false; cancelAnimationFrame(S.raf); },
      /** Full speed while the server rolls. */
      launch() { const now = performance.now(); layout(); S.vmax = (S.P / 176) * (LITE ? 3 : 3.4); S.v0 = S.v; S.mode = 'spin'; S.t0 = now; S.hero = null; S.win = null; S.over.clear(); S.lastIdx = null; },
      /** Lands on the stored prize: returns the ms until the hit, so sound can be timed. near: a card to show next to a near miss. */
      land(prize, near) {
        const now = performance.now(), v0 = Math.max(S.v, .4), Ttarget = LITE ? 5000 : 5600, p = 3.1;
        const D0 = v0 * Ttarget / p, P = S.P;
        const idx = Math.round((S.x + D0) / P), j = (Math.random() - .5) * .66 * P;
        const xStop = idx * P + j, D = xStop - S.x;
        S.over.set(idx, prize);
        if (near && prize.kind !== 'card') S.over.set(idx + (j > 0 ? 1 : -1), near);
        S.win = { idx, prize };
        if (reducedMotion()) { S.x = idx * P; S.mode = 'stop'; S.t0 = now - 70; impact(now); return 0; }
        S.mode = 'decel'; S.t0 = now; S.dx0 = S.x; S.D = D; S.pw = p; S.T = p * D / v0;
        return S.T + 380 + 70;
      },
      /** Skip: jump straight to the landing. */
      skip() { if (!S.win || S.mode === 'land') return false; const now = performance.now(); S.x = S.win.idx * S.P; S.mode = 'stop'; S.t0 = now - 70; S.v = 0; opts.onSpeed?.(0); impact(now); return true; },
      /** Saved result (View Spin, replay): the prize alone, already lifted, no effects or sound. */
      showSaved(prize) { S.over.clear(); S.mode = 'stop'; S.x = 0; const idx = 0; S.over.set(idx, prize); S.win = { idx, prize }; impact(performance.now(), true); },
      abort() { S.mode = 'idle'; S.win = null; S.hero = null; S.v = Math.min(S.v, .5); opts.onSpeed?.(0); },
      get mode() { return S.mode; },
    };
  }

  /* ---------------------------------------------------------------- the spin window ------------------------------ */
  /** cardbit-rewards.js passes its helpers; this runs open, spin, land, result and close for the Daily Spin window. */
  function modal(c) {
    const { root, $ } = c;
    const modalEl = $('[data-rw-modal]'), wrap = $('[data-rw-reel-wrap]'), sky = $('[data-rw-sky]');
    const go = $('[data-rw-go]'), skip = $('[data-rw-skip]'), done = $('[data-rw-done]'), vault = $('[data-rw-vault]');
    const reveal = $('[data-rw-reveal]'), mstatus = $('[data-rw-modal-status]'), hero = $('[data-rw-hero]');
    const THEME_IDS = Object.keys(THEMES);
    vault.href = root.dataset.vault || '#';
    // The old WebGL sky (cardbit-spin-fx.js) is not loaded with v2; this canvas becomes the 2D stage.
    const canvas = document.createElement('canvas'); canvas.className = 'cbr-spin-sky cbs2-stage'; canvas.setAttribute('aria-hidden', 'true');
    if (sky) sky.replaceWith(canvas); else modalEl.prepend(canvas);
    modalEl.classList.add('cbs2', 'has-sky');
    const soundOn = () => { try { return (window.CardbitMedia?.soundChoice?.() || localStorage.getItem('cardbit.sound.v1')) !== 'off'; } catch { return true; } };
    const audio = makeAudio(soundOn);
    let tier = null, lastFocus = null, spinning = false, revealTimer = 0, onLanded = null;
    const stage = makeStage(canvas, wrap, {
      sparksArt: root.dataset.sparksArt,
      onTick: s => audio.tick(s),
      onSpeed: s => audio.airSpeed(s),
      onImpact: (prize, big) => {
        audio.stopAll(); audio.land(big);
        if (onLanded) { const f = onLanded; onLanded = null; clearTimeout(revealTimer); revealTimer = setTimeout(f, reducedMotion() ? 0 : big ? 1500 : 1000); }
        hero.classList.remove('is-cheer'); void hero.offsetWidth; hero.classList.add('is-cheer');
        try { navigator.vibrate?.(big ? [18, 40, 28] : 14); } catch {}
      },
    });

    function showResult(prize, replay) {
      const st = c.state();
      reveal.hidden = false;
      reveal.classList.toggle('is-card', prize.kind === 'card');
      $('[data-rw-reveal-tile]').replaceChildren();
      $('[data-rw-reveal-name]').textContent = c.prizeName(prize);
      $('[data-rw-reveal-note]').textContent = (prize.kind === 'card' ? 'It’s in Your Vault. Ship It or Keep It.' : replay ? 'You Already Spun This One Today.' : 'Added to Your Account.') +
        (!replay && st?.lastSpinStreak?.sparks ? ' Plus ' + c.fmt(st.lastSpinStreak.sparks) + ' Bonus Sparks for a ' + st.lastSpinStreak.days + '-Day Spin Streak!' : '');
      go.hidden = true; skip.hidden = true; done.hidden = false; vault.hidden = prize.kind !== 'card';
      done.focus({ preventScroll: true });
    }
    function open(id) {
      const st = c.state();
      tier = ((st && st.spins) || c.START.spins).find(t => t.id === id); if (!tier) return;
      lastFocus = document.activeElement;
      $('[data-rw-modal-title]').textContent = tier.name;
      $('[data-rw-modal-kicker]').textContent = tier.result ? "Today's Spin" : 'Free Daily Spin';
      THEME_IDS.forEach(k => modalEl.classList.toggle('is-theme-' + k, k === tier.id));
      hero.src = c.spinArt[tier.id] || ''; hero.hidden = !c.spinArt[tier.id]; hero.classList.remove('is-cheer');
      reveal.hidden = true; wrap.hidden = false; mstatus.textContent = '';
      go.hidden = !!tier.result; go.disabled = false; go.textContent = 'Spin'; skip.hidden = true; done.hidden = !tier.result; vault.hidden = true;
      modalEl.hidden = false; document.documentElement.classList.add('cbr-lock-scroll');
      c.oddsList(tier);
      stage.theme(tier.id); stage.setPool(c.shuffle(c.pool(tier).slice()));
      if (tier.result) { const p = c.resultPrize(tier.result); stage.showSaved(p); showResult(p, true); }
      stage.start();
      if (!tier.result) { go.focus({ preventScroll: true }); if (soundOn()) audio.load(); }
    }
    function close() {
      if (spinning || c.busy()) return;
      clearTimeout(revealTimer);
      modalEl.hidden = true; document.documentElement.classList.remove('cbr-lock-scroll');
      stage.stop(); audio.stopAll();
      if (lastFocus) lastFocus.focus({ preventScroll: true });
    }
    // The theme's own close handlers also run; they bail while busy and only hide the window.
    $('[data-rw-close]').addEventListener('click', close);
    done.addEventListener('click', close);
    modalEl.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    modalEl.addEventListener('click', e => { if (e.target === modalEl) close(); });

    go.addEventListener('click', async () => {
      if (!tier || tier.result || spinning || c.busy()) return;
      spinning = true; c.busy(true); modalEl.classList.add('is-spinning'); // is-spinning: no reward toasts until it lands (cardbit-site-unlocks.js)
      go.disabled = true; go.textContent = 'Spinning…'; mstatus.textContent = '';
      audio.wake(); const loaded = soundOn() ? audio.load() : Promise.resolve();
      stage.launch(); loaded.then(() => { if (spinning) audio.airStart(); });
      go.hidden = true; skip.hidden = false;
      let data;
      try { data = await c.call({ action: 'spin', tier: tier.id }); }
      catch (e) {
        stage.abort(); audio.stopAll(); spinning = false; c.busy(false); modalEl.classList.remove('is-spinning');
        skip.hidden = true; go.hidden = false; go.disabled = false; go.textContent = 'Spin';
        mstatus.textContent = c.friendly(e, "Spins Aren't Available Right Now. Please Try Again Later."); return;
      }
      const prize = c.resultPrize(data.result);
      const near = c.pool(tier).find(p => p.kind === 'card');
      const finish = () => {
        c.render(data);
        const st = c.state(); if (st) st.lastSpinStreak = data.result && data.result.spinStreak;
        tier = ((data.spins || []).find(t => t.id === tier.id)) || tier;
        showResult(prize, !!data.result.replay); spinning = false; c.busy(false); modalEl.classList.remove('is-spinning');
        if (!data.result.replay) { try { window.dispatchEvent(new CustomEvent('cardbit:spin-done')); } catch {} setTimeout(() => window.CardbitMissions?.refresh?.(), 2200); }
      };
      // the stage calls onImpact when the reel hits (or on Skip); the caption and buttons follow a beat later
      onLanded = finish;
      const ms = stage.land(prize, near);
      if (ms > 2700) audio.riserEndIn(ms / 1000);
      skip.onclick = () => { skip.hidden = true; stage.skip(); };
    });
    return { open, close };
  }

  window.CardbitSpin = { modal, makeStage, makeAudio, themes: THEMES, version: VERSION };
})();
