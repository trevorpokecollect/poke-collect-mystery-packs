/* Cardbit site: Rip Replays (Trevor, Dec 12 2026: "Let's do the replay share").
   1. window.CardbitReplay.link(openingId) -> {link} makes (once) the opening's public replay link, cardbit.com/r/<token>.
   2. window.CardbitReplay.video({edition, cards, by}) -> Promise<File> records a short 9:16 clip of the rip (pack, each card
      in reveal order, the best pull, a cardbit.com end card) on a canvas, with one of the opening songs, for Reels,
      TikTok and Stories. Made in the browser from the stored cards; nothing is uploaded. No card values (like the
      Share This Pull image).
   3. On the replay page (window.cardbitReplay) it runs the page: Watch the Rip plays the stored cards in the normal
      opening player in replay mode, then Share Link / Copy Link / Save Video, and Stop Sharing for the collector.
   A replay only plays cards that were already pulled. Nothing here asks the server to draw or award anything. */
(() => {
  'use strict';
  const me = document.currentScript;
  const MUSIC = String(me?.dataset.music || '').split(/[\s,]+/).filter(Boolean);
  const LOCKUP = me?.dataset.lockup || '/site/fast/brand-lockup.webp';
  const BG = '#101619', CY = '#00e6e1', TXT = '#f6faf9', MUTED = '#b6c4c5';
  const TIER = { Common: '#f4f7ff', Uncommon: '#62e987', Rare: '#538fff', Epic: '#b47aff', Legendary: '#ff9b3c', Mythic: '#ff2bd6' };
  const RANKS = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];
  const rankOf = t => Math.max(0, RANKS.findIndex(x => x.toLowerCase() === String(t || '').trim().toLowerCase()));
  const tierColor = t => TIER[RANKS[rankOf(t)]] || TIER.Common;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const easeOut = k => 1 - Math.pow(1 - clamp(k), 3);
  const easeIO = k => { k = clamp(k); return k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };
  const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

  // ---- links --------------------------------------------------------------------------------------------------------
  async function post(body) {
    const r = await fetch('/api/replay', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    const out = await r.json().catch(() => null);
    if (!r.ok || !out) throw Object.assign(new Error(out?.error || 'Replay Links Are Unavailable Right Now.'), { code: out?.code });
    return out;
  }
  const asked = new Map();
  let lastOffer; // the new-collector offer the server sent with the last link (for the video's ending)
  function link(openingId) {
    if (!openingId) return Promise.reject(new Error('Replay Links Are Unavailable for This Pack.'));
    if (!asked.has(openingId)) asked.set(openingId, post({ action: 'link', opening: String(openingId) }).then(out => {
      if (!out.ok) { asked.delete(openingId); throw Object.assign(new Error(WHY[out.reason] || 'Replay Links Are Unavailable for This Pack.'), { code: out.reason }); }
      if ('offer' in out) lastOffer = out.offer;
      return out;
    }, e => { asked.delete(openingId); throw e; }));
    return asked.get(openingId);
  }
  const WHY = {
    off: 'Replay Links Are Turned Off Right Now.', sealed: 'Open This Pack First, Then Share Its Replay.', reversed: 'This Pack Was Reversed, So It Has No Replay.',
    demo: 'Demo Packs Have No Replay Link.', no_cards: 'This Pack Has No Cards to Replay.', on_hold: 'Replay Links Are Paused While Your Account Is Under Review.', not_found: 'This Pack Isn’t Yours to Share.',
  };

  // ---- pictures -----------------------------------------------------------------------------------------------------
  // TCGplayer's CDN sends no CORS header; its pictures come through cardbit.com so the canvas can be recorded.
  const sameOrigin = src => /^https:\/\/(product-images|tcgplayer-cdn)\.tcgplayer\.com\//.test(src || '') ? '/api/card-image?u=' + encodeURIComponent(src) : src;
  function photo(src) {
    return new Promise(res => {
      if (!src) return res(null);
      const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
      const t = setTimeout(() => res(null), 9000);
      im.onload = () => { clearTimeout(t); res(im); }; im.onerror = () => { clearTimeout(t); res(null); };
      im.src = sameOrigin(src);
    });
  }
  const fontsReady = () => Promise.race([Promise.all(["800 60px 'Cardbit Outfit'", "700 30px 'Cardbit Atkinson'", "400 30px 'Cardbit Atkinson'"].map(f => document.fonts?.load?.(f) || null)).catch(() => null), new Promise(r => setTimeout(r, 2500))]);
  const H = "800 %px 'Cardbit Outfit', 'Cardbit Outfit Fallback', system-ui, sans-serif";
  const B = "700 %px 'Cardbit Atkinson', system-ui, sans-serif";
  const font = (f, px) => f.replace('%', String(Math.round(px)));

  // ---- video --------------------------------------------------------------------------------------------------------
  function pickType() {
    if (!window.MediaRecorder) return '';
    for (const t of ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'])
      try { if (MediaRecorder.isTypeSupported(t)) return t; } catch { /* old browser */ }
    return '';
  }
  const videoSupported = () => !!(pickType() && HTMLCanvasElement.prototype.captureStream);

  /** Draws the clip frame by frame and records it in real time. opts: {edition:{name,image,color}, cards, by, onProgress}. */
  async function video(opts) {
    const type = pickType();
    if (!type || !HTMLCanvasElement.prototype.captureStream) throw new Error('Video Saving Isn’t Supported in This Browser. Use Share Link Instead.');
    const W = 720, Hh = 1280;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
    const g = cv.getContext('2d');
    // Reveal order like the opening: lowest tier first, the best pull last.
    const cards = Array.from(opts.cards || []).map((c, i) => ({ ...c, rank: rankOf(c.tier), order: i })).sort((a, b) => a.rank - b.rank || (Number(a.priceBits) || 0) - (Number(b.priceBits) || 0) || a.order - b.order).slice(-10);
    if (!cards.length) throw new Error('This Pack Has No Cards to Show.');
    const ed = opts.edition || {};
    const hue = /^#[0-9a-f]{6}$/i.test(ed.color || '') ? ed.color : CY;
    opts.onProgress?.(0, 'Loading Pictures…');
    const [, pics, pack, lockup] = await Promise.all([fontsReady(), Promise.all(cards.map(c => photo(c.image))), photo(ed.image), photo(LOCKUP)]);

    // Timeline (seconds)
    const T_PACK = 1.7, T_OPEN = .5, PER = cards.length > 5 ? .75 : .95, T_HIT = 2.1, T_END = 2.2;
    const tCards = T_PACK + T_OPEN, tHit = tCards + PER * (cards.length - 1), tEnd = tHit + T_HIT, total = tEnd + T_END;
    const best = cards[cards.length - 1];
    const stars = Array.from({ length: 70 }, (_, i) => ({ x: (i * 97.3) % W, y: (i * 211.7) % Hh, r: .6 + (i % 5) * .35, p: i * .7 }));
    const burst = [];
    const spark = (x, y, color, nP, speed = 1) => { for (let i = 0; i < nP; i++) { const a = Math.random() * Math.PI * 2, v = (2 + Math.random() * 7) * speed; burst.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, life: 1, c: color, s: 2 + Math.random() * 4 }); } };
    let fired = new Set();

    function bg(t, glow) {
      g.fillStyle = BG; g.fillRect(0, 0, W, Hh);
      const r = g.createRadialGradient(W / 2, Hh * .45, 20, W / 2, Hh * .45, Hh * .75);
      r.addColorStop(0, hexA(glow || hue, .28)); r.addColorStop(.55, hexA(CY, .06)); r.addColorStop(1, 'rgba(16,22,25,0)');
      g.fillStyle = r; g.fillRect(0, 0, W, Hh);
      for (const s of stars) { g.globalAlpha = .25 + .35 * (0.5 + 0.5 * Math.sin(t * 2 + s.p)); g.fillStyle = TXT; g.beginPath(); g.arc(s.x, (s.y + t * 8) % Hh, s.r, 0, 7); g.fill(); }
      g.globalAlpha = 1;
      // floor line
      const fy = Hh * .79, fl = g.createLinearGradient(0, fy, 0, Hh);
      fl.addColorStop(0, hexA(CY, .16)); fl.addColorStop(1, 'rgba(0,230,225,0)');
      g.fillStyle = fl; g.fillRect(0, fy, W, Hh - fy);
      g.strokeStyle = hexA(CY, .45); g.lineWidth = 2; g.beginPath(); g.moveTo(W * .12, fy); g.lineTo(W * .88, fy); g.stroke();
    }
    function header(alpha = 1) {
      g.globalAlpha = alpha;
      if (lockup) { const w = 250, h = w * lockup.height / lockup.width; g.drawImage(lockup, (W - w) / 2, 70, w, h); }
      else { g.fillStyle = TXT; g.font = font(H, 48); g.textAlign = 'center'; g.fillText('cardbit', W / 2, 115); }
      g.fillStyle = CY; g.font = font(B, 24); g.textAlign = 'center'; g.fillText('RIP REPLAY', W / 2, 160 + (lockup ? 0 : 0));
      g.globalAlpha = 1;
    }
    function text(str, x, y, f, color, maxW) {
      g.font = f; g.fillStyle = color; g.textAlign = 'center';
      let s = String(str || '');
      if (maxW) while (s.length > 3 && g.measureText(s).width > maxW) s = s.slice(0, -2).trimEnd() + '…';
      if (maxW && s !== String(str || '') && !s.endsWith('…')) s += '…';
      g.fillText(s, x, y);
    }
    function cardAt(i, cx, cy, h, flip, glow) {
      const c = cards[i], im = pics[i], w = h * 5 / 7;
      const sx = Math.max(.02, Math.abs(Math.cos((1 - flip) * Math.PI / 2)));
      g.save(); g.translate(cx, cy); g.scale(sx, 1);
      if (glow > 0) { g.shadowColor = tierColor(c.tier); g.shadowBlur = 40 * glow; }
      g.fillStyle = '#0b1113'; roundRect(-w / 2, -h / 2, w, h, h * .045); g.fill();
      g.shadowBlur = 0;
      if (flip < .5 || !im) { // back
        g.fillStyle = hexA(hue, .9); roundRect(-w / 2 + 6, -h / 2 + 6, w - 12, h - 12, h * .04); g.fill();
        g.fillStyle = BG; g.font = font(H, h * .12); g.textAlign = 'center'; g.fillText('?', 0, h * .045);
      } else {
        const ar = im.width / im.height, fit = ar > w / h ? [w, w / ar] : [h * ar, h];
        g.save(); roundRect(-w / 2, -h / 2, w, h, h * .045); g.clip(); g.drawImage(im, -fit[0] / 2, -fit[1] / 2, fit[0], fit[1]); g.restore();
      }
      g.strokeStyle = tierColor(c.tier); g.lineWidth = Math.max(3, h * .012); roundRect(-w / 2, -h / 2, w, h, h * .045); g.stroke();
      g.restore();
    }
    function roundRect(x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
    function particles() {
      for (let i = burst.length - 1; i >= 0; i--) { const p = burst[i]; p.x += p.vx; p.y += p.vy; p.vy += .12; p.life -= .018; if (p.life <= 0) { burst.splice(i, 1); continue; } g.globalAlpha = p.life; g.fillStyle = p.c; g.fillRect(p.x, p.y, p.s, p.s); }
      g.globalAlpha = 1;
    }
    function tierLine(c, y, a) {
      g.globalAlpha = a;
      text(String(c.tier || '').toUpperCase(), W / 2, y, font(H, 46), tierColor(c.tier));
      text(c.name, W / 2, y + 50, font(B, 32), TXT, W - 90);
      const meta = [c.set, c.condition].filter(Boolean).join(' · ');
      if (meta) text(meta, W / 2, y + 88, font(B, 22), MUTED, W - 110);
      g.globalAlpha = 1;
    }
    function draw(t) {
      if (t < T_PACK) { // pack shakes in
        bg(t); header(easeOut(t / .5));
        const k = easeOut(t / .9), shake = t > .9 ? Math.sin(t * 60) * 6 * clamp((t - .9) / .8) : 0;
        const ph = 640, pw = pack ? ph * pack.width / pack.height : ph * .55;
        g.globalAlpha = k;
        if (pack) g.drawImage(pack, W / 2 - pw / 2 + shake, Hh * .47 - ph / 2 + (1 - k) * 120, pw, ph);
        else { g.fillStyle = hue; roundRect(W / 2 - pw / 2, Hh * .47 - ph / 2, pw, ph, 24); g.fill(); }
        g.globalAlpha = 1;
        text(ed.name || 'Cardbit Pack', W / 2, Hh * .86, font(H, 40), TXT, W - 80);
        if (opts.by) text('Opened by ' + opts.by, W / 2, Hh * .86 + 44, font(B, 26), MUTED, W - 80);
      } else if (t < tCards) { // tear: flash and burst
        const k = (t - T_PACK) / T_OPEN;
        bg(t); header();
        if (!fired.has('open')) { fired.add('open'); spark(W / 2, Hh * .47, CY, 70, 1.3); spark(W / 2, Hh * .47, hue, 40, 1); }
        const ph = 640 * (1 + k * .25), pw = pack ? ph * pack.width / pack.height : ph * .55;
        g.globalAlpha = 1 - k; if (pack) g.drawImage(pack, W / 2 - pw / 2, Hh * .47 - ph / 2, pw, ph); g.globalAlpha = 1;
        g.fillStyle = `rgba(255,255,255,${(1 - k) * .85})`; g.fillRect(0, 0, W, Hh);
        particles();
      } else if (t < tEnd) { // cards one by one, the best pull held
        const idx = Math.min(cards.length - 1, Math.floor((t - tCards) / PER)), local = t - tCards - idx * PER;
        const isBest = idx === cards.length - 1, c = cards[idx];
        bg(t, isBest ? tierColor(c.tier) : hue); header();
        // earlier pulls as a small row at the top
        const done = cards.slice(0, idx), rowH = 150, gap = 10, rowW = done.length * (rowH * 5 / 7 + gap) - gap;
        done.forEach((_, j) => cardAt(j, W / 2 - rowW / 2 + j * (rowH * 5 / 7 + gap) + rowH * 5 / 14, 300, rowH, 1, .3));
        const flipDur = isBest ? .7 : .38, flip = easeIO(local / flipDur);
        const h = isBest ? 700 + 30 * easeOut((local - flipDur) / 1.2) : 600;
        if (!fired.has('c' + idx) && local > flipDur * .5) { fired.add('c' + idx); spark(W / 2, Hh * .55, tierColor(c.tier), 18 + c.rank * 16, .7 + c.rank * .18); if (isBest && c.rank >= 3) spark(W / 2, Hh * .55, '#ffffff', 60, 1.6); }
        // tier rays for big pulls
        if (c.rank >= 3 && flip > .5) {
          g.save(); g.translate(W / 2, Hh * .55); g.rotate(t * .4); g.globalAlpha = .18 * clamp((flip - .5) * 2);
          for (let r = 0; r < 12; r++) { g.rotate(Math.PI / 6); g.fillStyle = tierColor(c.tier); g.beginPath(); g.moveTo(0, 0); g.lineTo(-40, -Hh); g.lineTo(40, -Hh); g.closePath(); g.fill(); }
          g.restore(); g.globalAlpha = 1;
        }
        cardAt(idx, W / 2, Hh * .55, h, flip, flip > .5 ? .5 + c.rank * .15 : 0);
        particles();
        if (flip >= 1) tierLine(c, Hh * .55 + h / 2 + 64 > Hh - 140 ? Hh - 150 : Hh * .55 + h / 2 + 64, clamp((local - flipDur) / .25));
      } else { // end card
        const k = easeOut((t - tEnd) / .6);
        bg(t, tierColor(best.tier)); header();
        const n = cards.length, h = n > 5 ? 220 : n > 1 ? 280 : 560, gap = 14, w = h * 5 / 7;
        const per = n > 5 ? 5 : n, rows = Math.ceil(n / per);
        for (let i = 0; i < n; i++) {
          const r = Math.floor(i / per), col = i % per, inRow = Math.min(per, n - r * per), rw = inRow * (w + gap) - gap;
          cardAt(i, W / 2 - rw / 2 + col * (w + gap) + w / 2, 260 + h / 2 + r * (h + gap) + (1 - k) * 40, h, 1, i === n - 1 ? .8 : .25);
        }
        const y = 260 + rows * (h + gap) + 70;
        g.globalAlpha = k;
        text('Real Pokémon Cards.', W / 2, y, font(H, 46), TXT);
        text('Opened Online. Shipped to Your Door.', W / 2, y + 50, font(B, 28), MUTED, W - 80);
        g.fillStyle = CY; roundRect(W / 2 - 210, y + 90, 420, 84, 42); g.fill();
        text('cardbit.com', W / 2, y + 146, font(H, 42), '#092022');
        g.globalAlpha = 1;
        particles();
      }
    }

    // Sound: one of the opening songs, faded out at the end. Silent if it can't load.
    let ac = null, dest = null, src = null;
    try {
      const url = MUSIC.length ? MUSIC[Math.floor(Math.random() * MUSIC.length)] : '';
      if (url && (window.AudioContext || window.webkitAudioContext)) {
        ac = new (window.AudioContext || window.webkitAudioContext)();
        const buf = await fetch(url).then(r => r.ok ? r.arrayBuffer() : Promise.reject()).then(b => ac.decodeAudioData(b));
        dest = ac.createMediaStreamDestination();
        const gain = ac.createGain(); gain.gain.value = .0001;
        src = ac.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(gain).connect(dest);
        const t0 = ac.currentTime + .05;
        gain.gain.setValueAtTime(.0001, t0); gain.gain.exponentialRampToValueAtTime(.85, t0 + .4); gain.gain.setValueAtTime(.85, t0 + total - 1.1); gain.gain.exponentialRampToValueAtTime(.0001, t0 + total);
        if (ac.state === 'suspended') await ac.resume().catch(() => {});
      }
    } catch { try { ac?.close(); } catch { /* */ } ac = null; dest = null; src = null; }

    const stream = cv.captureStream(60);
    if (dest) for (const tr of dest.stream.getAudioTracks()) stream.addTrack(tr);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 });
    const chunks = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise(res => { rec.onstop = res; });
    draw(0);
    rec.start(250); src?.start();
    const start = performance.now();
    await new Promise(res => {
      // setTimeout as well as rAF, so the recording keeps going if the tab is briefly hidden.
      let last = -1;
      const tick = () => {
        const t = (performance.now() - start) / 1000;
        if (t - last >= 1 / 70 || t >= total) { draw(Math.min(t, total)); last = t; }
        opts.onProgress?.(clamp(t / total), 'Making Your Video…');
        if (t >= total) return res();
        if (document.hidden) setTimeout(tick, 33); else requestAnimationFrame(tick);
      };
      tick();
    });
    rec.stop(); try { src?.stop(); } catch { /* */ }
    await stopped;
    try { stream.getTracks().forEach(tr => tr.stop()); ac?.close(); } catch { /* */ }
    const mime = type.split(';')[0], ext = mime === 'video/mp4' ? 'mp4' : 'webm';
    const name = 'cardbit-rip-' + String(ed.name || 'pack').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.' + ext;
    opts.onProgress?.(1, 'Video Ready.');
    return new File(chunks, name, { type: mime });
  }

  // ---- video from the real opening (Trevor, Dec 12 2026: "make it look as good as the normal rip") ----------------
  // Plays the stored cards in the real opening player (replay mode, plays itself, no taps) on a 9:16 stage, and films
  // it: the stage's own canvas (nebula, platform, pack, scan, printing, beams, sparks) plus the cards, card row and
  // readouts drawn where the player shows them, with the opening's own music and effects. Ends on the cardbit.com card.
  const liveSupported = () => !!(window.CardbitDecodeOpening?.mount && window.CardbitStage);
  function recorderUI() {
    const box = document.createElement('div');
    box.className = 'cbrp-rec'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Making Your Video');
    box.innerHTML = '<div class="cbrp-rec-card"><p class="cbrp-rec-kicker">Save Video</p><h2>Making Your Video</h2><div class="cbrp-rec-view"></div><p class="cbrp-rec-status" role="status">Getting Ready…</p><div class="cbrp-rec-bar"><i></i></div><button type="button" class="cb-ghost" data-rec-cancel>Cancel</button></div>';
    document.body.append(box);
    return box;
  }
  async function liveVideo(opts) {
    const type = pickType();
    if (!type || !HTMLCanvasElement.prototype.captureStream) throw new Error('Video Saving Isn’t Supported in This Browser. Use Share Link Instead.');
    const ed = opts.edition || {};
    const cards = Array.from(opts.cards || []).map((c, i) => ({ name: c.name, tier: c.tier, image: sameOrigin(c.image), set: c.set, number: c.number, condition: c.condition, kind: c.kind, sealedType: c.sealedType, copyId: 'rec-' + i, id: 'rec-' + i }));
    if (!cards.length) throw new Error('This Pack Has No Cards to Show.');
    const W = 720, Hh = 1280, SW = 405, SH = 720, k = W / SW;
    const out = document.createElement('canvas'); out.width = W; out.height = Hh;
    const g = out.getContext('2d');
    const ui = recorderUI(), view = ui.querySelector('.cbrp-rec-view'), status = ui.querySelector('.cbrp-rec-status'), bar = ui.querySelector('.cbrp-rec-bar i');
    view.append(out);
    const host = document.createElement('div'); host.className = 'cbrp-rec-host'; host.setAttribute('aria-hidden', 'true');
    document.body.append(host);
    let cancelled = false, player = null, rec = null, audioDest = null, endAt = 0, doneAt = 0;
    const say = m => { status.textContent = m; opts.onProgress?.(0, m); };
    const cleanup = () => { try { player?.destroy?.(); } catch { /* */ } host.remove(); ui.remove(); };
    const cancelP = new Promise(res => ui.querySelector('[data-rec-cancel]').addEventListener('click', () => { cancelled = true; res(); }, { once: true }));
    // Mount now, inside the tap, so phones let the opening's sound play.
    const tracks = [];
    const onAudio = (ac, node) => { try { audioDest = ac.createMediaStreamDestination(); node.connect(audioDest); tracks.length = 0; tracks.push(...audioDest.stream.getAudioTracks()); } catch { /* silent video */ } };
    let finished = false;
    const finishedP = new Promise(res => {
      player = window.CardbitDecodeOpening.mount(host, {
        edition: { name: ed.name, image: ed.image, color: ed.color }, cards, demo: false, sample: false,
        replay: { by: opts.by || 'A Cardbit Collector', when: '' },
        record: { onAudio, onDone: () => { finished = true; res(); }, tapMs: 300, holdMs: 1000, speed: 1.4 },
        finishLabel: 'Done', onFinish() {},
      });
    });
    const stage = host.querySelector('.cbd-stage'), cv = stage?.querySelector('canvas');
    if (!stage || !cv) { cleanup(); throw new Error('The Video Couldn’t Be Made. Use Share Link Instead.'); }
    const [, lockup, ...pics] = await Promise.all([fontsReady(), photo(LOCKUP), ...cards.map(c => photo(c.image))]);
    const sorted = cards.map((c, i) => ({ ...c, rank: rankOf(c.tier), order: i, pic: pics[i] })).sort((a, b) => a.rank - b.rank || a.order - b.order);
    const best = sorted[sorted.length - 1];

    // ---- drawing helpers (stage px -> video px) ----
    const sr = () => stage.getBoundingClientRect();
    const rel = (el, base) => { const r = el.getBoundingClientRect(); return { x: (r.left - base.left) * k, y: (r.top - base.top) * k, w: r.width * k, h: r.height * k }; };
    const opacityOf = el => { let o = 1; for (let n = el; n && n !== host; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden') return 0; o *= Number(cs.opacity); } return o; };
    const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    const glowOf = cs => { const m = /(rgba?\([^)]*\)|#[0-9a-f]{3,8})\s+\S+\s+\S+\s+([\d.]+)px/i.exec(cs.textShadow || '') || /(rgba?\([^)]*\)|#[0-9a-f]{3,8})/i.exec(cs.textShadow || ''); return m ? { c: m[1], b: Number(m[2] || 10) } : null; };
    function drawText(el, base, dot) {
      const txt = (el.textContent || '').trim(); if (!txt) return;
      const a = opacityOf(el); if (a <= .01) return;
      const cs = getComputedStyle(el), r = rel(el, base);
      g.save(); g.globalAlpha = a;
      g.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * k}px ${cs.fontFamily}`;
      try { g.letterSpacing = (parseFloat(cs.letterSpacing) || 0) * k + 'px'; } catch { /* old canvas */ }
      g.fillStyle = cs.color; g.textBaseline = 'middle';
      const sh = glowOf(cs); if (sh) { g.shadowColor = sh.c; g.shadowBlur = sh.b * k; }
      const align = cs.textAlign === 'center' || dot || el.matches('.cbd-banner') ? 'center' : 'left';
      g.textAlign = align;
      if (dot) { g.beginPath(); g.fillStyle = cs.color; g.arc(r.x + 3.5 * k, r.y + r.h / 2, 3.5 * k, 0, 7); g.fill(); g.fillStyle = cs.color; g.fillText(txt, r.x + r.w / 2 + 7 * k, r.y + r.h / 2); }
      else g.fillText(txt, align === 'center' ? r.x + r.w / 2 : r.x, r.y + r.h / 2);
      g.restore();
    }
    function drawImg(im, r, rad, color, glow) {
      if (!im || !im.naturalWidth) return;
      g.save();
      if (color && glow) { g.shadowColor = color; g.shadowBlur = glow; g.fillStyle = '#0b1113'; rr(r.x, r.y, r.w, r.h, rad); g.fill(); g.shadowBlur = 0; }
      rr(r.x, r.y, r.w, r.h, rad); g.clip();
      const ar = im.naturalWidth / im.naturalHeight, fit = ar > r.w / r.h ? [r.h * ar, r.h] : [r.w, r.w / ar];
      g.drawImage(im, r.x + (r.w - fit[0]) / 2, r.y + (r.h - fit[1]) / 2, fit[0], fit[1]);
      g.restore();
      if (color) { g.save(); g.strokeStyle = color; g.lineWidth = Math.max(2, r.w * .018); rr(r.x, r.y, r.w, r.h, rad); g.stroke(); g.restore(); }
    }
    function drawStage(bgOnly) {
      const base = sr();
      g.fillStyle = BG; g.fillRect(0, 0, W, Hh);
      if (cv.width) g.drawImage(cv, 0, 0, W, Hh);
      if (bgOnly) return; // the ending card shows every pull itself
      // card row
      for (const s of stage.querySelectorAll('.cbd-row .cbd-slot')) {
        const r = rel(s, base), cs = getComputedStyle(s), im = s.querySelector('img'), tcol = cs.getPropertyValue('--tc').trim();
        if (im) drawImg(im, r, r.w * .07, tcol || CY, 14 * k);
        else { g.save(); g.setLineDash([5 * k, 4 * k]); g.strokeStyle = 'rgba(69,227,236,.28)'; g.lineWidth = 1.2 * k; rr(r.x, r.y, r.w, r.h, r.w * .07); g.stroke(); g.restore(); }
      }
      // the revealed card(s)
      for (const n of stage.querySelectorAll('.cbd-card')) {
        const a = opacityOf(n); if (a <= .01) continue;
        const face = n.querySelector('.cbd-face img, .cbd-slab-front img, img'); const tcol = getComputedStyle(n).getPropertyValue('--tc').trim() || CY;
        const rank = Number((/\br(\d)\b/.exec(n.className) || [])[1] || 0);
        g.save(); g.globalAlpha = a;
        if (face) { const r = rel(face, base); drawImg(face, r, r.w * .045, tcol, (14 + rank * 12) * k); }
        const fl = n.querySelector('.cbd-flash'); if (fl) { const fa = opacityOf(fl); if (fa > .01) { const r = rel(fl, base); g.globalAlpha = a * fa; g.fillStyle = '#fff'; rr(r.x, r.y, r.w, r.h, r.w * .045); g.fill(); } }
        g.restore();
        for (const t of n.querySelectorAll('.cbd-pill, .cbd-tag b')) drawText(t, base);
      }
      const tl = stage.querySelector('.cbd-tier'); if (tl?.classList.contains('on')) for (const t of tl.querySelectorAll('small, span')) drawText(t, base);
      const ro = stage.querySelector('.cbd-readout'); if (ro) drawText(ro, base, true);
      const bn = stage.querySelector('.cbd-banner'); if (bn) drawText(bn, base);
      for (const f of stage.querySelectorAll('.cbd-mflash')) { const fa = opacityOf(f); if (fa > .01) { g.globalAlpha = fa; g.fillStyle = '#fff'; g.fillRect(0, 0, W, Hh); g.globalAlpha = 1; } }
    }
    // "Open Yours at cardbit.com" pill under the readout once the intro line is gone (hidden while a tier banner shows)
    function promoPill(t, base) {
      const a = clamp((t - 3.4) / .4); if (a <= 0) return;
      const bn = stage.querySelector('.cbd-banner'); const bnA = bn && bn.textContent.trim() ? opacityOf(bn) : 0;
      const k2 = a * clamp(1 - bnA * 3); if (k2 <= .01) return;
      g.save(); g.globalAlpha = k2; g.font = font(B, 21);
      const label = 'Open Yours at cardbit.com', tw = g.measureText(label).width, pw = tw + 44, ph = 40, x = W / 2 - pw / 2, y = 76;
      g.fillStyle = 'rgba(8,14,16,.72)'; rr(x, y, pw, ph, ph / 2); g.fill();
      g.strokeStyle = 'rgba(0,230,225,.75)'; g.lineWidth = 2; rr(x, y, pw, ph, ph / 2); g.stroke();
      g.fillStyle = TXT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Open Yours at ', W / 2 - g.measureText('cardbit.com').width / 2, y + ph / 2 + 1);
      g.fillStyle = CY; g.fillText('cardbit.com', W / 2 + g.measureText('Open Yours at ').width / 2, y + ph / 2 + 1);
      g.restore(); void base;
    }
    function brand(t) {
      // cardbit lockup, top left, the whole time
      if (lockup) { const w = 190, h = w * lockup.height / lockup.width; g.save(); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 12; g.drawImage(lockup, 30, 30, w, h); g.restore(); }
      // who opened it, low on screen for the first moments
      const a = t < 3.2 ? 1 : clamp(1 - (t - 3.2) / .5);
      if (a > 0) {
        g.save(); g.globalAlpha = a;
        const gr = g.createLinearGradient(0, Hh * .74, 0, Hh); gr.addColorStop(0, 'rgba(16,22,25,0)'); gr.addColorStop(.45, 'rgba(16,22,25,.82)'); gr.addColorStop(1, 'rgba(16,22,25,.92)');
        g.fillStyle = gr; g.fillRect(0, Hh * .74, W, Hh * .26);
        g.textAlign = 'center'; g.fillStyle = CY; g.font = font(B, 22); try { g.letterSpacing = '4px'; } catch { /* */ } g.fillText('RIP REPLAY', W / 2, Hh * .86); try { g.letterSpacing = '0px'; } catch { /* */ }
        g.fillStyle = TXT; g.font = font(H, 42); g.fillText(fit(ed.name || 'Cardbit Pack', W - 80), W / 2, Hh * .86 + 52);
        g.fillStyle = MUTED; g.font = font(B, 26); g.fillText(fit('Opened by ' + (opts.by || 'A Cardbit Collector'), W - 80), W / 2, Hh * .86 + 94);
        g.restore();
      }
    }
    function fit(str, maxW) { let s = String(str || ''); if (g.measureText(s).width <= maxW) return s; while (s.length > 3 && g.measureText(s + '…').width > maxW) s = s.slice(0, -1); return s.trimEnd() + '…'; }
    const burst = [];
    const spark = (x, y, color, nP, speed = 1) => { for (let i = 0; i < nP; i++) { const a = Math.random() * Math.PI * 2, v = (2 + Math.random() * 7) * speed; burst.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, life: 1, c: color, s: 2 + Math.random() * 4 }); } };
    let outroFired = false;
    function outro(t) {
      // the live stage keeps moving behind, dimmed, with every pull fanned out and the cardbit.com card
      const kk = easeOut(t / .6);
      g.fillStyle = `rgba(16,22,25,${.62 * kk})`; g.fillRect(0, 0, W, Hh);
      if (!outroFired) { outroFired = true; spark(W / 2, Hh * .38, tierColor(best.tier), 70, 1.3); spark(W / 2, Hh * .38, CY, 40, 1); }
      const n = sorted.length, per = n > 5 ? 5 : n, rows = Math.ceil(n / per), gap = 14, w = Math.min(n > 1 ? 236 : 400, (W - 60 - gap * (per - 1)) / per), h = w * 7 / 5;
      const top = Math.max(150, Hh * .40 - (rows * (h + gap)) / 2 - 60);
      sorted.forEach((c, i) => {
        const r = Math.floor(i / per), col = i % per, inRow = Math.min(per, n - r * per), rw = inRow * (w + gap) - gap;
        const x = W / 2 - rw / 2 + col * (w + gap), y = top + r * (h + gap) + (1 - easeOut((t - i * .06) / .5)) * 60;
        g.save(); g.globalAlpha = clamp((t - i * .06) / .35);
        if (c.pic) drawImg(c.pic, { x, y, w, h }, h * .045, tierColor(c.tier), (c === best ? 40 : 14));
        g.restore();
      });
      for (let i = burst.length - 1; i >= 0; i--) { const p = burst[i]; p.x += p.vx; p.y += p.vy; p.vy += .12; p.life -= .018; if (p.life <= 0) { burst.splice(i, 1); continue; } g.globalAlpha = p.life; g.fillStyle = p.c; g.fillRect(p.x, p.y, p.s, p.s); }
      g.globalAlpha = 1;
      const y = top + rows * (h + gap) + 70, ta = clamp((t - .35) / .5), offer = opts.offer && opts.offer.title ? opts.offer : null;
      g.save(); g.globalAlpha = ta; g.textAlign = 'center';
      if (best.rank >= 2) { g.fillStyle = tierColor(best.tier); g.font = font(H, 30); g.fillText(fit(String(best.tier).toUpperCase() + ' · ' + best.name, W - 80), W / 2, y - 18); }
      g.fillStyle = TXT; g.font = font(H, 48); g.fillText('Rip Real Pokémon Packs', W / 2, y + 44);
      g.fillStyle = MUTED; g.font = font(B, 27); g.fillText('Real Cards. Shipped to Your Door.', W / 2, y + 88);
      let py = y + 122;
      if (offer) {
        const oa = clamp((t - .9) / .5); g.globalAlpha = ta * oa;
        const bw = W - 120, bh = 118, bx = 60, by = py + (1 - easeOut(oa)) * 20;
        g.fillStyle = 'rgba(0,230,225,.10)'; rr(bx, by, bw, bh, 22); g.fill();
        g.strokeStyle = 'rgba(0,230,225,.8)'; g.lineWidth = 2.5; rr(bx, by, bw, bh, 22); g.stroke();
        g.fillStyle = CY; g.font = font(H, 38); g.fillText(fit(offer.title, bw - 40), W / 2, by + 50);
        g.fillStyle = TXT; g.font = font(B, 25); g.fillText(fit(offer.line, bw - 40), W / 2, by + 88);
        g.globalAlpha = ta; py = by + bh + 26;
      }
      g.fillStyle = CY; rr(W / 2 - 210, py, 420, 84, 42); g.fill();
      g.fillStyle = '#092022'; g.font = font(H, 42); g.fillText('cardbit.com', W / 2, py + 56);
      if (offer) { g.fillStyle = MUTED; g.font = font(B, 19); g.fillText('18+. US Only. Terms Apply.', W / 2, py + 120); }
      g.restore();
    }

    // ---- record ----
    say('Getting Ready…');
    // wait for the pack to be in the bay (and the sound to be built) before rolling
    const t0w = performance.now();
    while (!cancelled && performance.now() - t0w < 6000 && !(stage.querySelector('.cbd-readout')?.textContent || '').trim()) await new Promise(r => setTimeout(r, 50));
    if (cancelled) { cleanup(); throw Object.assign(new Error('Video Cancelled.'), { name: 'AbortError' }); }
    // 60 fps (Trevor, Dec 12 2026: the shared video must be a high frame rate); one frame per display refresh.
    const stream = out.captureStream(60);
    for (const tr of tracks) stream.addTrack(tr);
    rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 14_000_000, audioBitsPerSecond: 160_000 });
    const chunks = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise(res => { rec.onstop = res; });
    const est = 4 + sorted.length * 5.5;
    const OUTRO = 4.6; // long enough to read the offer
    rec.start(250);
    const start = performance.now();
    await Promise.race([cancelP, new Promise(res => {
      const tick = () => {
        if (cancelled) return res();
        const t = (performance.now() - start) / 1000;
        if (finished && !doneAt) doneAt = t;
        drawStage(doneAt && t - doneAt > .25); brand(t); if (!doneAt) promoPill(t);
        if (doneAt) { outro(t - doneAt); if (t - doneAt >= OUTRO) return res(); }
        if (t > 90) return res(); // never record forever
        const p = doneAt ? clamp(.9 + (t - doneAt) / OUTRO * .1) : clamp(t / est * .9, 0, .9);
        bar.style.transform = `scaleX(${p})`; status.textContent = 'Recording… ' + Math.round(p * 100) + '%'; opts.onProgress?.(p, 'Making Your Video…');
        requestAnimationFrame(tick);
      };
      tick();
    })]);
    void finishedP; void endAt;
    try { rec.stop(); } catch { /* */ }
    await stopped;
    try { stream.getTracks().forEach(tr => { if (tr.kind === 'video') tr.stop(); }); } catch { /* */ }
    cleanup();
    if (cancelled) throw Object.assign(new Error('Video Cancelled.'), { name: 'AbortError' });
    const mime = type.split(';')[0], ext = mime === 'video/mp4' ? 'mp4' : 'webm';
    const name = 'cardbit-rip-' + String(ed.name || 'pack').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.' + ext;
    opts.onProgress?.(1, 'Video Ready.');
    return new File(chunks, name, { type: mime });
  }
  function hexA(hex, a) { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); const v = m ? parseInt(m[1], 16) : 0x45e3ec; return `rgba(${v >> 16 & 255},${v >> 8 & 255},${v & 255},${a})`; }

  /** Share the file with the phone's share sheet, else download it. */
  async function deliver(file, title) {
    try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title }); return 'shared'; } }
    catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
    const url = URL.createObjectURL(file), a = document.createElement('a');
    a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'saved';
  }
  async function copy(text) { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } }

  const makeVideo = opts => { const o = { ...opts, offer: opts.offer !== undefined ? opts.offer : window.cardbitReplay?.offer !== undefined ? window.cardbitReplay.offer : lastOffer || null }; return liveSupported() ? liveVideo(o) : video(o); };
  window.CardbitReplay = { link, video: makeVideo, deliver, videoSupported, copy };

  // ---- the replay page ------------------------------------------------------------------------------------------------
  const R = window.cardbitReplay;
  if (!R) return;
  const $ = s => document.querySelector(s);
  const poster = $('[data-replay-poster]'), stage = $('[data-replay-stage]'), after = $('[data-replay-after]'), status = $('[data-replay-status]');
  const say = m => { if (status) status.textContent = m; };
  // The collector's own link keeps their invite code; anyone else re-sharing it shares the plain link.
  const shareUrl = () => { const u = new URL('/r/' + R.token, location.origin); try { const ref = new URL(location.href).searchParams.get('ref'); if (R.own && ref) u.searchParams.set('ref', ref); } catch { /* */ } return u.toString(); };
  const shareTitle = () => R.hit ? R.by + ' Pulled ' + R.hit.name + ' on Cardbit' : 'Watch This ' + R.edition.name + ' Rip on Cardbit';
  let player = null;
  function play() {
    if (!stage) return;
    stage.hidden = false; poster?.classList.add('is-playing');
    after.hidden = false;
    const cards = R.cards.map((c, i) => ({ ...c, copyId: 'replay-' + i, id: 'replay-' + i }));
    try {
      if (!window.CardbitOpening?.mount) throw new Error('player');
      player?.destroy?.();
      player = window.CardbitOpening.mount(stage, {
        edition: R.edition, cards, demo: false, sample: false, replay: { by: R.by, when: R.when },
        finishLabel: R.openLabel, onFinish: () => location.assign(R.open), onShare: () => shareLink(),
      });
      stage.scrollIntoView?.({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
    } catch {
      // No opening player (very old browser): show the pulls as a plain row.
      stage.innerHTML = '<div class="cb-wrap cbrp-spread"><h2>' + esc(R.by) + '’s ' + esc(R.edition.name) + ' Pulls</h2><ul>' + R.cards.map(c => '<li style="--tc:' + tierColor(c.tier) + '">' + (c.image ? '<img alt="" src="' + esc(c.image) + '">' : '') + '<b>' + esc(c.tier || '') + '</b><span>' + esc(c.name) + '</span></li>').join('') + '</ul></div>';
    }
  }
  function esc(v) { return String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]); }
  async function shareLink() {
    const url = shareUrl();
    try { if (navigator.share) { await navigator.share({ title: shareTitle(), text: shareTitle() + '!', url }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
    say(await copy(url) ? 'Link Copied.' : url);
  }
  $('[data-replay-play]')?.addEventListener('click', play);
  $('[data-replay-share]')?.addEventListener('click', shareLink);
  $('[data-replay-copy]')?.addEventListener('click', async () => say(await copy(shareUrl()) ? 'Link Copied.' : shareUrl()));
  const vbtn = $('[data-replay-video]');
  if (vbtn && !videoSupported()) vbtn.hidden = true;
  let making = false;
  vbtn?.addEventListener('click', async () => {
    if (making) return; making = true; vbtn.disabled = true;
    try {
      const file = await makeVideo({ edition: R.edition, cards: R.cards, by: R.by, onProgress: (k, m) => say(m + (k > 0 && k < 1 ? ' ' + Math.round(k * 100) + '%' : '')) });
      const how = await deliver(file, shareTitle());
      say(how === 'saved' ? 'Video Saved. Post It With Your Link: ' + shareUrl() : how === 'shared' ? 'Video Shared.' : 'Video Ready. Tap Save Video Again to Share It.');
    } catch (e) { say(e?.message || 'The Video Couldn’t Be Made. Use Share Link Instead.'); }
    finally { making = false; vbtn.disabled = false; }
  });
  const stop = $('[data-replay-stop]'), stopNote = $('[data-replay-stop-status]');
  stop?.addEventListener('click', async () => {
    stop.disabled = true;
    try { await post({ action: 'stop', token: R.token }); stopNote.textContent = 'Sharing Stopped. This Link No Longer Plays. Share It Again From the Pack’s Share Button.'; stop.hidden = true; }
    catch (e) { stopNote.textContent = e.message || 'Try Again.'; stop.disabled = false; }
  });
  // Straight into the rip when the link says so (?play=1), e.g. from the collector's own Watch button.
  try { if (new URL(location.href).searchParams.get('play') === '1') play(); } catch { /* */ }
})();
