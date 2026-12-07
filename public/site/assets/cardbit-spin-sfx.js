/* Cardbit Daily Spin sound (Trevor, Dec 7 2026: the old beeps sounded cheap next to the rest of the site).
   Everything is synthesised in Web Audio from noise and tuned partials, mixed through a compressor and a short
   generated reverb, so it needs no audio files and loads nothing. Each spin tier has its own key.
     start()        charge-up whoosh, low thump and a bright release as the reel lets go
     bed(v)         air rush under the reel; brightness and level follow reel speed (0..1)
     tick(v)        ratchet click as a tile passes the pointer: woody body + metal snap, slight pitch/pan variation
     tension(sec)   rising filtered swell over the slow final stretch
     land(big,rar)  impact + bell chord; card prizes add a pad swell and a longer tail; rarer cards ring longer
     flip()         swish as the won card spins round
     reveal(rar)    sparkle arpeggio and glitter when the card face shows
     coins(n)       coin clinks for a Sparks prize; xp() a short power-up for XP
   Sound plays only when Cardbit sound is on (the same setting as pack openings). Display only: never touches a prize.
   Exposes window.CardbitSpinSfx. */
(() => {
  'use strict';
  if (window.CardbitSpinSfx) return;
  const ROOTS = { basic: 523.25, bronze: 440, silver: 659.25, gold: 587.33, cobalt: 392, holo: 698.46 };
  const RANK = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, master: 4 };
  let ac = null, out = null, wet = null, noise = null, root = ROOTS.basic, bedNodes = null, tenNodes = null;

  function soundOn() {
    try { return (window.CardbitMedia?.soundChoice?.() || localStorage.getItem('cardbit.sound.v1')) !== 'off'; } catch { return true; }
  }
  function ctx() {
    if (!soundOn() || document.hidden) return null;
    try {
      if (ac && ac.state === 'closed') ac = null;
      if (!ac) {
        const Engine = window.AudioContext || window.webkitAudioContext; if (!Engine) return null;
        ac = new Engine();
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = .003; comp.release.value = .22;
        out = ac.createGain(); out.gain.value = .85; out.connect(comp); comp.connect(ac.destination);
        // Short stereo room: decaying filtered noise as the impulse response.
        const len = Math.floor(ac.sampleRate * 2.2), ir = ac.createBuffer(2, len, ac.sampleRate);
        for (let c = 0; c < 2; c++) {
          const d = ir.getChannelData(c); let lp = 0;
          for (let i = 0; i < len; i++) { const k = i / len; lp += ((Math.random() * 2 - 1) - lp) * (.55 - .4 * k); d[i] = lp * Math.pow(1 - k, 3.2) * (i < 90 ? i / 90 : 1); }
        }
        const verb = ac.createConvolver(); verb.buffer = ir;
        wet = ac.createGain(); wet.gain.value = .32; wet.connect(verb); verb.connect(out);
        noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
        const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      }
      if (ac.state !== 'running') ac.resume().catch(() => {}); // iPhone 'interrupted' audio after a lock or app switch
      return ac;
    } catch { return null; }
  }
  // A gain node routed dry + reverb send, optionally panned.
  function bus(send = .3, pan = 0) {
    const g = ac.createGain(), s = ac.createGain(); s.gain.value = send;
    let head = g;
    if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; g.connect(p); head = p; }
    head.connect(out); head.connect(s); s.connect(wet);
    return g;
  }
  function env(param, t, peak, a, d, curve = 'exp') {
    param.cancelScheduledValues(t); param.setValueAtTime(.0001, t);
    param.exponentialRampToValueAtTime(Math.max(.0002, peak), t + a);
    if (curve === 'exp') param.exponentialRampToValueAtTime(.0001, t + a + d); else param.linearRampToValueAtTime(0, t + a + d);
  }
  function noiseSrc(loop = false) { const s = ac.createBufferSource(); s.buffer = noise; s.loop = loop; if (!loop) s.playbackRate.value = .9 + Math.random() * .2; return s; }
  function tone(type, f, t, peak, a, d, dest, detune = 0) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune;
    env(g.gain, t, peak, a, d); o.connect(g).connect(dest); o.start(t); o.stop(t + a + d + .05); return o;
  }
  // Bell: inharmonic partials with faster decay on the upper ones.
  function bell(f, t, peak, d, dest) {
    [[1, 1, 1], [2.01, .42, .6], [2.76, .3, .45], [5.4, .16, .28], [8.93, .08, .16]].forEach(([m, v, dd]) => tone('sine', f * m, t, peak * v, .004, d * dd, dest));
  }

  const api = {
    get on() { return soundOn(); },
    theme(id) { root = ROOTS[id] || ROOTS.basic; },
    /** Wake the audio engine inside a user tap (iOS needs the first sound from a gesture). */
    prime() { ctx(); },
    start() {
      if (!ctx()) return; const t = ac.currentTime + .01, b = bus(.25);
      const n = noiseSrc(), bp = ac.createBiquadFilter(), g = ac.createGain(); bp.type = 'bandpass'; bp.Q.value = 1.2;
      bp.frequency.setValueAtTime(380, t); bp.frequency.exponentialRampToValueAtTime(4200, t + .42);
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.32, t + .3); g.gain.exponentialRampToValueAtTime(.0001, t + .62);
      n.connect(bp).connect(g).connect(b); n.start(t); n.stop(t + .7);
      const th = ac.createOscillator(), tg = ac.createGain(); th.type = 'sine';
      th.frequency.setValueAtTime(140, t + .28); th.frequency.exponentialRampToValueAtTime(42, t + .62);
      env(tg.gain, t + .28, .55, .006, .38); th.connect(tg).connect(out); th.start(t + .28); th.stop(t + .8);
      tone('triangle', root * 2, t + .3, .07, .005, .35, b); tone('sine', root * 3, t + .34, .05, .005, .3, b);
    },
    bed(v) {
      if (v <= 0) { if (bedNodes && ac) { const t = ac.currentTime; bedNodes.g.gain.setTargetAtTime(0, t, .12); const n = bedNodes; bedNodes = null; setTimeout(() => { try { n.src.stop(); n.drone.stop(); } catch { /* ignore */ } }, 900); } return; }
      if (!ctx()) return;
      if (!bedNodes) {
        const src = noiseSrc(true), lp = ac.createBiquadFilter(), g = ac.createGain(), drone = ac.createOscillator(), dg = ac.createGain();
        lp.type = 'lowpass'; lp.Q.value = .7; g.gain.value = 0; drone.type = 'sawtooth'; drone.frequency.value = root / 4; dg.gain.value = 0;
        const dl = ac.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 320;
        src.connect(lp).connect(g); drone.connect(dl).connect(dg).connect(g); g.connect(out);
        src.start(); drone.start(); bedNodes = { src, lp, g, drone, dg };
      }
      const t = ac.currentTime, k = Math.min(1, v);
      bedNodes.lp.frequency.setTargetAtTime(180 + k * k * 2600, t, .08);
      bedNodes.g.gain.setTargetAtTime(.02 + k * .11, t, .1);
      bedNodes.dg.gain.setTargetAtTime(.25 * k, t, .1);
    },
    tick(v = .5) {
      if (!ctx()) return; const t = ac.currentTime + .002, k = Math.max(0, Math.min(1, v));
      const slow = 1 - k, b = bus(.12 + slow * .1, (Math.random() - .5) * .3);
      // metal snap
      const n = noiseSrc(), hp = ac.createBiquadFilter(), bp = ac.createBiquadFilter(), g = ac.createGain();
      hp.type = 'highpass'; hp.frequency.value = 1800; bp.type = 'bandpass'; bp.Q.value = 6; bp.frequency.value = (2900 + Math.random() * 700) * (1 + k * .15);
      env(g.gain, t, .22 + slow * .2, .001, .028 + slow * .03); n.connect(hp).connect(bp).connect(g).connect(b); n.start(t); n.stop(t + .1);
      // woody body, deeper and louder as the reel slows (each tile matters more)
      tone('triangle', (900 + slow * 300) * (.96 + Math.random() * .08), t, .08 + slow * .12, .001, .035 + slow * .05, b);
      if (slow > .55) tone('sine', 180, t, .12 * slow, .002, .06, b);
    },
    tension(sec = 1.6) {
      if (!ctx()) return; api.endTension(); const t = ac.currentTime + .01, b = bus(.35);
      const lp = ac.createBiquadFilter(), g = ac.createGain(); lp.type = 'lowpass'; lp.Q.value = 5;
      lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(3200, t + sec);
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.09, t + sec);
      const os = [0, 7, -8].map((dt) => { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(root / 2, t); o.frequency.exponentialRampToValueAtTime(root, t + sec); o.detune.value = dt; o.connect(lp); o.start(t); return o; });
      const n = noiseSrc(true), nh = ac.createBiquadFilter(), ng = ac.createGain(); nh.type = 'bandpass'; nh.Q.value = 2;
      nh.frequency.setValueAtTime(600, t); nh.frequency.exponentialRampToValueAtTime(7000, t + sec); ng.gain.setValueAtTime(.0001, t); ng.gain.exponentialRampToValueAtTime(.06, t + sec);
      n.connect(nh).connect(ng).connect(b); n.start(t);
      lp.connect(g).connect(b);
      tenNodes = { os, n, g, ng };
    },
    endTension() {
      if (!tenNodes || !ac) return; const n = tenNodes; tenNodes = null; const t = ac.currentTime;
      // Hold the swell where it is (a plain cancel would drop the ramp that ends now and leave it silent), then fade.
      [n.g.gain, n.ng.gain].forEach((p) => { if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t); else { const v = p.value; p.cancelScheduledValues(t); p.setValueAtTime(v, t); } p.setTargetAtTime(0, t, .05); });
      setTimeout(() => { try { n.os.forEach((o) => o.stop()); n.n.stop(); } catch { /* ignore */ } }, 400);
    },
    land(big, rarity) {
      api.endTension(); api.bed(0);
      if (!ctx()) return; const t = ac.currentTime + .005, rank = RANK[String(rarity || '').toLowerCase()] ?? 2;
      // impact: sub drop + crack
      const s = ac.createOscillator(), sg = ac.createGain(); s.type = 'sine'; s.frequency.setValueAtTime(big ? 120 : 150, t); s.frequency.exponentialRampToValueAtTime(38, t + .45);
      env(sg.gain, t, big ? .8 : .5, .004, big ? .6 : .38); s.connect(sg).connect(out); s.start(t); s.stop(t + .9);
      const n = noiseSrc(), lp = ac.createBiquadFilter(), ng = ac.createGain(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(5200, t); lp.frequency.exponentialRampToValueAtTime(400, t + .25);
      env(ng.gain, t, big ? .5 : .32, .001, .22); n.connect(lp).connect(ng).connect(bus(.5)); n.start(t); n.stop(t + .4);
      // chord of bells
      const b = bus(.55), chord = big ? [1, 1.26, 1.5, 2, 2.52, 3] : [1, 1.26, 1.5, 2];
      chord.forEach((m, i) => bell(root * m, t + .03 + i * (big ? .055 : .045), big ? .085 : .07, big ? 2.6 + rank * .35 : 1.5, b));
      if (big) {
        // warm pad swell under the chord
        const pl = ac.createBiquadFilter(), pg = ac.createGain(); pl.type = 'lowpass'; pl.Q.value = 1.5;
        pl.frequency.setValueAtTime(500, t); pl.frequency.exponentialRampToValueAtTime(2600 + rank * 600, t + .5); pl.frequency.exponentialRampToValueAtTime(900, t + 3);
        pg.gain.setValueAtTime(.0001, t); pg.gain.exponentialRampToValueAtTime(.05 + rank * .008, t + .35); pg.gain.exponentialRampToValueAtTime(.0001, t + 3.2 + rank * .3);
        pl.connect(pg).connect(bus(.6));
        [1, 1.5, 2, 2.52].forEach((m) => [-9, 9].forEach((dt) => { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = root / 2 * m; o.detune.value = dt; o.connect(pl); o.start(t); o.stop(t + 3.8); }));
      }
    },
    flip() {
      if (!ctx()) return; const t = ac.currentTime + .005, b = bus(.3);
      const n = noiseSrc(), bp = ac.createBiquadFilter(), g = ac.createGain(); bp.type = 'bandpass'; bp.Q.value = 1.6;
      bp.frequency.setValueAtTime(700, t); bp.frequency.exponentialRampToValueAtTime(5000, t + .16); bp.frequency.exponentialRampToValueAtTime(900, t + .34);
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.2, t + .14); g.gain.exponentialRampToValueAtTime(.0001, t + .36);
      n.connect(bp).connect(g).connect(b); n.start(t); n.stop(t + .4);
    },
    reveal(rarity) {
      if (!ctx()) return; const t = ac.currentTime + .01, rank = RANK[String(rarity || '').toLowerCase()] ?? 2, b = bus(.6);
      const steps = [1, 1.125, 1.26, 1.5, 1.68, 2, 2.25, 2.52].slice(0, 5 + Math.min(3, rank));
      steps.forEach((m, i) => bell(root * 2 * m, t + i * .06, .05, 1.2 + rank * .2, b));
      for (let i = 0; i < 10 + rank * 5; i++) tone('sine', 3200 + Math.random() * 4200, t + .1 + Math.random() * (.7 + rank * .15), .018, .002, .25, bus(.7, (Math.random() - .5) * .8));
      if (rank >= 4) [1, 1.5, 2].forEach((m) => { const o = tone('sine', root * m, t + .2, .05, .4, 2.4, b); o.frequency.setValueAtTime(root * m, t + .2); });
    },
    coins(count = 6) {
      if (!ctx()) return; const t = ac.currentTime + .01;
      for (let i = 0; i < count; i++) {
        const at = t + i * .07 + Math.random() * .03, f = 2400 + Math.random() * 1400, b = bus(.35, (Math.random() - .5) * .7);
        [[1, .09], [2.2, .05], [3.8, .03], [5.1, .015]].forEach(([m, v]) => tone('sine', f * m, at, v, .001, .18 + Math.random() * .1, b));
      }
    },
    xp() {
      if (!ctx()) return; const t = ac.currentTime + .01, b = bus(.4);
      const o = ac.createOscillator(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
      o.type = 'square'; o.frequency.setValueAtTime(root / 2, t); o.frequency.exponentialRampToValueAtTime(root * 2, t + .45);
      lfo.frequency.value = 18; lg.gain.value = 30; lfo.connect(lg).connect(o.frequency);
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
      env(g.gain, t, .05, .02, .5); o.connect(lp).connect(g).connect(b); o.start(t); lfo.start(t); o.stop(t + .6); lfo.stop(t + .6);
      bell(root * 2, t + .45, .06, 1.2, b);
    },
    stopAll() { api.endTension(); api.bed(0); },
  };
  window.CardbitSpinSfx = api;
})();
