/* Cardbit site: Signal Decode opening (design approved by Trevor, Nov 25 2026).
   Replaces the presentation of window.CardbitOpening.mount (tierFor and the other helpers are kept) on the site. Same contract:
     mount(host, {edition:{id,name,image,color}, cards:[{name,tier,image,copyId}], sample, demo,
                  finishLabel, onFinish, onShare, onInspect, onSpread, sequence}) -> {destroy}
   sequence {index, total, onSkipAll} (multi-pack back-to-back, Trevor Nov 30 2026): "Pack 2 of 5" kicker and a Skip All
   button on the stage and on the results; the caller's finishLabel/onFinish is the "Next Pack (3 of 5)" step.
   It only plays the stored result it is given. Replay, skip and refresh never ask the server for
   anything, so they can't change or add an award. Rewards come from onSpread (the site's own
   CardbitRevealRewards node), so XP and Sparks shown here are the server's numbers.
   Turn off with <html data-cb-decode="off"> (shell sets it from SITE_DECODE=off). */
(() => {
  'use strict';
  const original = window.CardbitOpening?.mount;
  if (!original || document.documentElement.dataset.cbDecode === 'off') return;

  const TIERS = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];
  const FALLBACK = { Common: '#f4f7ff', Uncommon: '#62e987', Rare: '#538fff', Epic: '#b47aff', Legendary: '#ff9b3c', Mythic: '#ff2bd6' };
  const CY = '#45e3ec';
  const tc = t => { const c = window.CardbitLatchScene?.tiers?.[t]?.color; return /^#[0-9a-f]{6}$/i.test(c || '') ? c : FALLBACK[t] || '#f4f7ff'; };
  // Mythic (Dec 9 2026): above Legendary. It reveals with Legendary's effects (rank 4) plus its own Mythic surge on top.
  const isMythic = t => /^mythic$/i.test(String(t || '').trim());
  const rankOf = t => isMythic(t) ? 4 : TIERS.findIndex(x => x.toLowerCase() === String(t || '').trim().toLowerCase());
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeIO = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  const easeOut = k => 1 - Math.pow(1 - k, 3);
  // Cardbit value per card: the same buyback number the pool pages show (never retail).
  const BITS_ICON = document.currentScript?.dataset.bits || '';
  // Opening music: twelve original 8-bit songs written for Cardbit (six Nov 27, six more Dec 4 2026), each a seamless loop.
  // data-music lists them (space separated); every opening picks one at random, never the same song twice
  // in a row. Only the picked file loads, and only when sound is on; the built-in chiptune plays if it can't load.
  const MUSIC_URLS = String(document.currentScript?.dataset.music || '').split(/[\s,]+/).filter(Boolean);
  const musicBufs = new Map(); // url -> Promise<AudioBuffer> | false (failed)
  // A decoded song is raw audio (about 11 MB each, 131 MB for all 12), so only the last two stay in memory; keeping
  // every song made phones lag and then drop the music after many openings (Dec 4 2026). A failed load is retried
  // after a minute instead of silencing that song for the rest of the visit.
  const MUSIC_KEEP = 2;
  function keepMusic(url, value) {
    musicBufs.delete(url); musicBufs.set(url, value);
    if (value === false) { setTimeout(() => { if (musicBufs.get(url) === false) musicBufs.delete(url); }, 60000); return value; }
    for (const k of [...musicBufs.keys()]) { if ([...musicBufs.values()].filter(v => v !== false).length <= MUSIC_KEEP) break; if (k !== url && musicBufs.get(k) !== false) musicBufs.delete(k); }
    return value;
  }
  // Card pictures and x-ray scans are cached for quick replays, capped so a long session doesn't keep every picture.
  function capCache(map, max) { while (map.size > max) map.delete(map.keys().next().value); }
  // "holo-hunt.mp3?v=s1" -> slug "holo-hunt", title "Holo Hunt". Full versions download from /pass/soundtrack/<slug>
  // (Pack Pass members; everyone else lands on the Pack Pass page).
  const songSlug = url => (String(url).split('?')[0].split('/').pop() || '').replace(/\.mp3$/, '').replace(/[^a-z0-9-]/g, '');
  const songTitle = slug => slug.split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  function pickMusic() {
    if (!MUSIC_URLS.length) return '';
    let last = -1; try { last = Number(sessionStorage.getItem('cardbit.music.last') ?? -1); } catch {}
    let i = Math.floor(Math.random() * MUSIC_URLS.length);
    if (MUSIC_URLS.length > 1 && i === last) i = (i + 1 + Math.floor(Math.random() * (MUSIC_URLS.length - 1))) % MUSIC_URLS.length;
    try { sessionStorage.setItem('cardbit.music.last', String(i)); } catch {}
    return MUSIC_URLS[i];
  }
  // Card Shop price (Dec 5 2026, Trevor): the reveal and results show what the card sells for in the Card Shop; the Sell buttons show the Sell Back offer.
  const bitsOf = c => { const p = Number(c?.priceBits); if (Number.isSafeInteger(p) && p > 0) return p; const v = Number(c?.buybackBits); return Number.isSafeInteger(v) && v > 0 ? v : 0; };
  const fmtBits = n => Math.round(n).toLocaleString('en-US');
  // Results show the card name without the repeated card number ("Mega Golurk ex - 047/103" -> "Mega Golurk ex").
  const shortName = c => { const name = String(c.name || 'Card'), num = String(c.number || '').split('/')[0].trim(); if (!num) return name; const safe = num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return name.replace(new RegExp('\\s+[-\u2013]\\s+#?' + safe + '(?:/[A-Za-z0-9-]+)?(?=\\s*(?:\\(|$))'), '').trim() || name; };
  const COND = { 'near mint': 'NM', 'lightly played': 'LP', 'moderately played': 'MP', 'heavily played': 'HP', 'damaged': 'DMG' };
  const condTag = c => { const k = String(c.condition || '').trim(); const s = COND[k.toLowerCase()]; return s ? '<em class="cbd-cond" title="' + esc(k) + '">' + s + '</em>' : ''; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hexA = (hex, a) => { const n = parseInt(String(hex).slice(1), 16) || 0; return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${clamp(a)})`; };
  const safeUrl = v => { if (!v) return ''; try { const u = new URL(String(v || ''), location.href); return /^(https?|blob):$/.test(u.protocol) || /^data:image\//.test(String(v)) ? u.href : ''; } catch { return ''; } };
  const GLY = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&@';
  // Graded slabs (Slab Pack, Dec 8 2026): a slab holder is narrower than a card (about 0.6 wide per 1 tall).
  const SLAB_AR = .6;
  const isSlab = c => c && c.kind === 'slab';
  // Phone-light slab reveal (Trevor, Dec 14 2026: "you can tell when you get a slab in a pack because it stutters before
  // the reveal"): on phones the 3D turntable video (download + video decoder + WebGL canvas) is skipped. The slab's own
  // render stills (front + back) spin in CSS 3D instead, which the phone draws on the GPU with nothing to load or decode.
  const SLAB_LITE = (() => { try { return matchMedia('(max-width: 760px)').matches || /iP(hone|od)/.test(navigator.userAgent); } catch { return false; } })();
  const slabAlpha = c => (!SLAB_LITE && isSlab(c) && window.CardbitAlphaVideo?.ok() && safeUrl(c.spin?.alpha)) || '';
  const slabLabel = c => [c.name, [c.grader, c.grade].filter(Boolean).join(' ')].filter(Boolean).join(' · ');

  /* ---------- Sound: one shared graph, made live (no audio files) ---------- */
  // Openings play with sound unless the customer turned it off (Trevor, Nov 25 2026). Audio still waits for their tap.
  const soundPref = () => { try { return (window.CardbitMedia?.soundChoice?.() || localStorage.getItem('cardbit.sound.v1')) !== 'off'; } catch { return true; } };
  const saveSound = on => { try { if (window.CardbitMedia?.setSound) window.CardbitMedia.setSound(on); else localStorage.setItem('cardbit.sound.v1', on ? 'on' : 'off'); } catch {} };
  // Opening volume (Trevor, Dec 4 2026): a slider beside Sound, 0-100 in steps of 5, saved on this device (localStorage).
  // It scales the music and the reveal effects together; 100 is the original loudness. Dragging to 0 turns Sound off,
  // and dragging up from 0 turns it back on.
  const VOL_KEY = 'cardbit.volume.v1';
  const volPref = () => { try { const raw = localStorage.getItem(VOL_KEY), v = Number(raw); return raw !== null && raw !== '' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 100; } catch { return 100; } };
  const saveVol = v => { try { localStorage.setItem(VOL_KEY, String(v)); } catch {} };
  const volGain = v => .8 * Math.pow(Math.max(0, Math.min(100, v)) / 100, 1.7); // ear-friendly curve: half way sounds about half as loud
  let volNow = volPref();
  function setVolume(v) { volNow = v; if (!ac || !master) return; const t = ac.currentTime; master.gain.cancelScheduledValues(t); master.gain.setTargetAtTime(Math.max(.0001, volGain(v)), t, .04); }
  let ac = null, master, verb, noiseBuf;
  // Rip Replay video (Dec 12 2026): the Save Video recorder listens to the opening's own sound (music + effects).
  let outNode = null, audioTap = null;
  function audio(on) {
    if (!on) return null;
    try {
      if (ac && ac.state === 'closed') ac = null;
      if (!ac) {
        ac = new (window.AudioContext || window.webkitAudioContext)(); ad('new engine ' + ac.state + (navigator.userActivation ? ' tap=' + navigator.userActivation.isActive : ''));
        master = ac.createGain(); master.gain.value = Math.max(.0001, volGain(volNow));
        const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
        master.connect(comp).connect(ac.destination); outNode = comp;
        if (audioTap) try { audioTap(ac, comp); } catch { /* recorder gone */ }
        const len = ac.sampleRate * 2.4, ir = ac.createBuffer(2, len, ac.sampleRate);
        for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
        verb = ac.createConvolver(); verb.buffer = ir; const vg = ac.createGain(); vg.gain.value = .38; verb.connect(vg).connect(master);
        noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      }
      wake();
      return ac;
    } catch { return null; }
  }
  // iPhone/iPad Safari (and the Cardbit app) put the audio in an "interrupted" state, not "suspended", when the
  // screen locks, the app or tab is left, a call or notification comes in, or a payment sheet opens. Only waking
  // "suspended" left every later opening silent for the rest of the visit (music stopped after a couple of packs,
  // Dec 6 2026). Wake it from any state but running, again on the next tap if the browser refused, and rebuild the
  // sound graph if the browser closed it.
  function wake() {
    if (!ac) return;
    if (ac.state === 'closed') { ac = null; return; }
    if (ac.state !== 'running') { ad('wake from ' + ac.state); try { const p = ac.resume(); if (p && p.catch) p.catch(() => {}); } catch {} }
  }
  // Fresh sound for every opening (Trevor, Dec 9 2026: on iPhone the music played on the first opening and then went
  // quiet for every opening after it, again). iPhone Safari can leave a long-lived AudioContext "running" but silent
  // after the page plays or pauses other media, an interruption or a long idle, and no resume() brings it back. Each
  // opening that plays a song now closes the old context (when no song is playing) and builds a new one on its first
  // sound. Decoded songs (AudioBuffers) are kept and reused by the new context.
  let liveMusic = 0;
  // Sound check for support (Dec 9 2026): open any page with ?audiodebug once and a small panel shows what the opening
  // sound is doing (state of the sound engine, song loading, playing). Remembered for the visit; ?audiodebug=0 hides it.
  const AD = (() => { try { const q = new URLSearchParams(location.search).get('audiodebug'); if (q !== null) sessionStorage.setItem('cardbit.audiodebug', q === '0' ? '' : '1'); return !!sessionStorage.getItem('cardbit.audiodebug'); } catch { return false; } })();
  const adLog = [];
  const ad = msg => { if (!AD) return; adLog.push(new Date().toTimeString().slice(0, 8) + ' ' + msg); if (adLog.length > 14) adLog.shift(); };
  if (AD) {
    const box = document.createElement('pre');
    box.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:2147483647;max-width:96vw;margin:0;padding:6px 8px;font:10px/1.35 ui-monospace,monospace;color:#bff;background:rgba(0,0,0,.82);border:1px solid #2aa;border-radius:6px;pointer-events:none;white-space:pre-wrap';
    const paint = () => { if (!box.isConnected && document.body) document.body.append(box); box.textContent = 'SOUND CHECK  pref ' + (soundPref() ? 'on' : 'off') + '  vol ' + volNow + '  session ' + (navigator.audioSession?.type || '-') + '\nengine ' + (ac ? ac.state + ' t=' + ac.currentTime.toFixed(1) : 'none') + '  songs playing ' + liveMusic + '\n' + adLog.join('\n'); };
    setInterval(paint, 500);
  }
  function renewAudio() {
    if (!ac || liveMusic > 0) return;
    ad('renew engine (old ' + ac.state + ')');
    const old = ac; ac = null; master = verb = null;
    try { const p = old.close(); if (p && p.catch) p.catch(() => {}); } catch {}
  }
  const wakeOnTap = () => { if (ac && ac.state === 'closed') ac = null; else wake(); };
  for (const e of ['pointerdown', 'touchend', 'keydown']) addEventListener(e, wakeOnTap, { capture: true, passive: true });
  addEventListener('pageshow', wakeOnTap);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wakeOnTap(); });
  const bgm = playing => { try { window.dispatchEvent(new CustomEvent('cardbit:opening-music', { detail: { playing } })); } catch {} };
  function makeSfx(isOn, MUSIC_URL = '', onMusic = () => {}) {
    const A = () => audio(isOn());
    const out = (node, wet = 0) => { node.connect(master); if (wet && verb) { const s = ac.createGain(); s.gain.value = wet; node.connect(s).connect(verb); } };
    const env = (gn, t, a, peak, d) => { gn.gain.setValueAtTime(.0001, t); gn.gain.exponentialRampToValueAtTime(peak, t + a); gn.gain.exponentialRampToValueAtTime(.0001, t + a + d); };
    function tone(f, dur, { type = 'sine', peak = .2, at = 0, glide, wet = 0, attack = .008 } = {}) { const c = A(); if (!c) return; const t = c.currentTime + at, o = c.createOscillator(), gn = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + dur); env(gn, t, attack, peak, dur); o.connect(gn); out(gn, wet); o.start(t); o.stop(t + dur + attack + .05); }
    function noise(dur, f1, f2, { peak = .3, type = 'bandpass', q = 1, at = 0, wet = 0, attack = .006 } = {}) { const c = A(); if (!c) return; const t = c.currentTime + at, s = c.createBufferSource(); s.buffer = noiseBuf; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f1, t); f.frequency.exponentialRampToValueAtTime(f2, t + dur); const gn = c.createGain(); env(gn, t, attack, peak, dur); s.connect(f).connect(gn); out(gn, wet); s.start(t, Math.random() * .5); s.stop(t + dur + attack + .05); }
    /* 8-bit music loop: an original 4-bar tune in A minor (Am F C G) at 140 BPM, made live with
       square, triangle and noise voices. Low in the mix so the reveal sounds sit on top. */
    const MEL = [76,-1,-1,79,-1,81,-1,79,76,-1,74,-1,72,-1,74,-1, 72,-1,-1,72,-1,74,-1,76,77,-1,76,-1,74,-1,72,-1,
                 72,-1,-1,76,-1,79,-1,84,83,-1,79,-1,76,-1,79,-1, 79,-1,81,-1,83,-1,86,-1,83,-1,81,-1,79,-1,-1,-1];
    const BASS = [45, 41, 48, 43], MINOR = [true, false, false, false];
    const hz = m => 440 * Math.pow(2, (m - 69) / 12);
    let music = null, wanted = false;
    function voice(c, bus, type, f, t, dur, peak) { const o = c.createOscillator(), gn = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); gn.gain.setValueAtTime(peak, t); gn.gain.exponentialRampToValueAtTime(.0001, t + dur); o.connect(gn).connect(bus); o.start(t); o.stop(t + dur + .02); return o; }
    function hit(c, bus, t, dur, peak, freq, type = 'highpass') { const sN = c.createBufferSource(); sN.buffer = noiseBuf; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; const gn = c.createGain(); gn.gain.setValueAtTime(peak, t); gn.gain.exponentialRampToValueAtTime(.0001, t + dur); sN.connect(f).connect(gn).connect(bus); sN.start(t, Math.random() * .5); sN.stop(t + dur + .02); }
    let musicPos = 0;
    function startMusic() {
      const c = A(); ad('music on: ' + (c ? 'engine ' + c.state : 'no engine (sound off?)') + (music ? ' already playing' : ''));
      if (!c || music) return;
      if (MUSIC_URL && musicBufs.get(MUSIC_URL) !== false) return startTrack(c);
      startSynth(c);
    }
    function startTrack(c) {
      let src = null, t0 = 0, stopped = false;
      const bus = c.createGain(); bus.gain.setValueAtTime(.0001, c.currentTime); bus.connect(master);
      liveMusic++;
      const me = music = { stop() { if (!stopped) liveMusic = Math.max(0, liveMusic - 1); stopped = true; const t = c.currentTime; if (src) musicPos = (musicPos + t - t0) % src.buffer.duration; bus.gain.cancelScheduledValues(t); bus.gain.setValueAtTime(Math.max(.0001, bus.gain.value), t); bus.gain.exponentialRampToValueAtTime(.0001, t + .5); setTimeout(() => { try { src?.stop(); bus.disconnect(); } catch {} }, 700); } };
      // A load that never finishes (stalled phone connection) counts as failed after 20 seconds, so the built-in tune
      // plays and the song is tried again later instead of that song staying silent for the rest of the visit.
      (musicBufs.get(MUSIC_URL) || keepMusic(MUSIC_URL, Promise.race([
        fetch(MUSIC_URL).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => new Promise((ok, no) => c.decodeAudioData(b, ok, no))),
        new Promise((_, no) => setTimeout(() => no(new Error('music timeout')), 20000))
      ])))
        .then(buf => {
          keepMusic(MUSIC_URL, Promise.resolve(buf));
          if (stopped || music !== me) return;
          src = c.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(bus);
          t0 = c.currentTime; src.start(t0, musicPos % buf.duration); ad('song start ' + songSlug(MUSIC_URL) + ' engine ' + c.state);
          bus.gain.exponentialRampToValueAtTime(.32, t0 + 1);
        })
        .catch(e => { ad('song FAILED ' + songSlug(MUSIC_URL) + ' ' + (e && e.message || e)); keepMusic(MUSIC_URL, false); onMusic(false); if (!stopped && music === me) { stopped = true; liveMusic = Math.max(0, liveMusic - 1); music = null; startSynth(c); } });
    }
    function startSynth(c) {
      const bus = c.createGain(), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
      bus.gain.setValueAtTime(.0001, c.currentTime); bus.gain.exponentialRampToValueAtTime(.055, c.currentTime + .8);
      bus.connect(lp).connect(master);
      const STEP = 60 / 140 / 4; let step = 0, next = c.currentTime + .08;
      const tick = () => {
        while (next < c.currentTime + .15) {
          const bar = Math.floor(step / 16) % 4, i = step % 16, root = BASS[bar], t = next;
          const tones = MINOR[bar] ? [0, 3, 7, 12] : [0, 4, 7, 12];
          voice(c, bus, 'square', hz(root + 24 + tones[i % 4]), t, STEP * .9, .18);                       // arpeggio
          if (i % 2 === 0) voice(c, bus, 'triangle', hz(root + (i % 4 ? 12 : 0)), t, STEP * 1.8, .9);     // bass
          const m = MEL[step % 64]; if (m > 0) voice(c, bus, 'square', hz(m), t, STEP * 1.7, .32);          // lead
          if (i % 8 === 0) { const k = c.createOscillator(), kg = c.createGain(); k.type = 'triangle'; k.frequency.setValueAtTime(150, t); k.frequency.exponentialRampToValueAtTime(40, t + .12); kg.gain.setValueAtTime(1.2, t); kg.gain.exponentialRampToValueAtTime(.0001, t + .14); k.connect(kg).connect(bus); k.start(t); k.stop(t + .16); }
          if (i % 8 === 4) hit(c, bus, t, .12, .5, 1800, 'bandpass');                                       // snare
          if (i % 2 === 1) hit(c, bus, t, .03, .25, 7000);                                                  // hat
          step++; next += STEP;
        }
      };
      tick(); const iv = setInterval(tick, 25); let synthOn = true; liveMusic++;
      music = { stop() { if (synthOn) { synthOn = false; liveMusic = Math.max(0, liveMusic - 1); } clearInterval(iv); const t = c.currentTime; bus.gain.cancelScheduledValues(t); bus.gain.setValueAtTime(Math.max(.0001, bus.gain.value), t); bus.gain.exponentialRampToValueAtTime(.0001, t + .6); setTimeout(() => { try { bus.disconnect(); } catch {} }, 900); } };
    }
    return {
      // Site game music (cardbit-site-music.js) steps aside while the opening's own song plays (Dec 4 2026).
      musicOn() { wanted = true; startMusic(); bgm(!!music); },
      musicOff() { wanted = false; if (music) { music.stop(); music = null; } bgm(false); },
      musicPause() { if (music) { music.stop(); music = null; } bgm(false); },
      get musicWanted() { return wanted; },
      tick(i = 0) { tone(900 + i * 120, .05, { type: 'square', peak: .05 }); },
      coin(i = 0) { tone(1500 + i * 50, .05, { type: 'triangle', peak: .06 }); tone(2250 + i * 50, .05, { peak: .04, at: .03 }); },
      charge() { tone(110, .9, { type: 'sawtooth', peak: .05, glide: 440, attack: .2 }); noise(.9, 200, 1800, { peak: .08, attack: .3 }); },
      scan(d) { noise(d, 500, 5200, { peak: .16, q: 3, attack: .05 }); for (let i = 0; i < d / .07; i++) if (Math.random() < .55) tone(2200 + Math.random() * 3200, .02, { type: 'square', peak: .035, at: i * .07 }); },
      detect() { tone(1320, .08, { type: 'triangle', peak: .1, wet: .4 }); tone(1760, .12, { type: 'triangle', peak: .1, at: .08, wet: .4 }); },
      implode() { noise(.7, 6000, 300, { peak: .4, q: .7, attack: .6 }); tone(70, .5, { peak: .55, at: .62, glide: 32, wet: .25 }); noise(.12, 300, 120, { peak: .3, type: 'lowpass', at: .62 }); },
      search(d) { tone(300, d, { type: 'sawtooth', peak: .03, glide: 900, attack: .05 }); noise(d, 800, 2400, { peak: .05, q: 6 }); },
      lock(k) { const n = [392, 494, 587, 740, 988][k]; noise(.02, 4000, 3000, { peak: .35, type: 'highpass' }); tone(n, .35, { type: 'triangle', peak: .16, wet: .5 }); tone(n * 2, .18, { peak: .05, at: .01, wet: .5 }); if (k >= 3) tone(n / 4, .5, { type: 'sawtooth', peak: .06, wet: .3 }); },
      miss() { tone(116, .22, { type: 'sawtooth', peak: .09 }); tone(123, .22, { type: 'sawtooth', peak: .09 }); noise(.22, 900, 400, { peak: .08, q: 2 }); },
      print(d, r) { noise(d, 1200, 3600, { peak: .07, q: 4, attack: .04 }); const steps = Math.floor(d / .06); for (let i = 0; i < steps; i++) tone(400 * Math.pow(2, (i % 12) / 12 + r * .1), .03, { type: 'square', peak: .025, at: i * .06 }); },
      glitch() { noise(.09, 5000, 800, { peak: .22, q: .5 }); tone(60, .08, { type: 'square', peak: .08 }); },
      stinger(r) { const base = [523, 587, 659, 698, 784][r], chord = [[0, 7], [0, 4, 7], [0, 4, 7, 11], [0, 3, 7, 10, 14], [0, 4, 7, 11, 14, 19]][r]; chord.forEach((s, i) => tone(base * Math.pow(2, s / 12), .7 + r * .3, { type: r >= 3 ? 'sawtooth' : 'triangle', peak: r >= 3 ? .05 : .09, at: i * .035, wet: .55, attack: .01 }));
        if (r >= 2) noise(.6 + r * .2, 9000, 3000, { peak: .06, type: 'highpass', wet: .6 });
        if (r >= 3) { tone(85, 1.1, { peak: .6, glide: 30, wet: .2 }); noise(.25, 400, 90, { peak: .4, type: 'lowpass' }); }
        if (r === 4) { [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone(1046 * Math.pow(2, s / 12), .22, { type: 'triangle', peak: .05, at: .35 + i * .06, wet: .7 })); tone(130.8, 2.6, { type: 'sawtooth', peak: .04, attack: .4, wet: .6 }); tone(196, 2.6, { type: 'sawtooth', peak: .03, attack: .4, wet: .6 }); } },
      beat(b = 0) { tone(55 + b * 8, .32, { peak: .5, glide: 38, wet: .2 }); tone(220 * Math.pow(2, b / 12), .25, { type: 'sawtooth', peak: .03, attack: .02, wet: .5 }); },
      // Mythic stinger (Dec 10 2026): on top of the Legendary one, a rising high run and a long bright pad.
      mythic() { [0, 3, 7, 10, 12, 15, 19, 22, 24].forEach((s, i) => tone(1174 * Math.pow(2, s / 12), .26, { type: 'triangle', peak: .045, at: .9 + i * .05, wet: .75 })); tone(146.8, 3.4, { type: 'sawtooth', peak: .035, attack: .6, wet: .7 }); tone(220, 3.4, { type: 'sawtooth', peak: .03, attack: .6, wet: .7 }); noise(1.6, 12000, 5000, { peak: .05, type: 'highpass', at: .3, wet: .7 }); },
      whoosh() { noise(.3, 400, 3000, { peak: .18, q: .8 }); },
      spark(i) { tone(1800 + i * 90, .06, { peak: .06, wet: .3 }); }
    };
  }

  const upright = im => (window.CardbitUpright?.image ? window.CardbitUpright.image(im) : im);
  // A sealed booster pack's picture is framed like everywhere else (cardbit-site-sealed.js): white cleared, pack trimmed
  // and centered in a card-shaped frame. Read through cardbit.com's copy so the canvas can be read; else as-is.
  const sealedCache = new Map();
  function sealedFrame(c) {
    if (c.kind !== 'sealed' || !c.image || !window.CardbitSealed) return Promise.resolve(null);
    if (!sealedCache.has(c.image)) { capCache(sealedCache, 20); sealedCache.set(c.image, new Promise(res => {
      const i = new Image(); i.crossOrigin = 'anonymous'; i.decoding = 'async';
      i.onload = () => { try { res(window.CardbitSealed.frame(i)); } catch { res(null); } };
      i.onerror = () => res(null);
      i.src = /^https:\/\/(product-images|tcgplayer-cdn)\.tcgplayer\.com\//.test(c.image) ? '/api/card-image?u=' + encodeURIComponent(c.image) : c.image;
    })); }
    return sealedCache.get(c.image);
  }
  const imgCache = new Map();
  function loadImg(src) {
    if (!src) return Promise.resolve(null);
    if (imgCache.has(src)) { const hit = imgCache.get(src); imgCache.delete(src); imgCache.set(src, hit); return hit; }
    capCache(imgCache, 40);
    if (!imgCache.has(src)) imgCache.set(src, new Promise(res => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }));
    return imgCache.get(src);
  }
  const xrayCache = new Map();
  function xray(im, src) {
    if (!im) return null;
    if (xrayCache.has(src)) return xrayCache.get(src);
    let out = null;
    try {
      const w = 320, h = Math.round(w * im.height / im.width), c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0, w, h); const d = x.getImageData(0, 0, w, h), p = d.data;
      for (let i = 0; i < p.length; i += 4) { const e = Math.pow((p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11) / 255, 1.4); p[i] = 10 + e * 150; p[i + 1] = 40 + e * 215; p[i + 2] = 50 + e * 205; }
      x.putImageData(d, 0, 0); out = c;
    } catch { out = null; } // cross-origin wrapper: scan without the x-ray tint
    capCache(xrayCache, 8); xrayCache.set(src, out);
    return out;
  }

  function mount(host, options = {}) {
    const edition = options.edition || {};
    const sample = options.sample === true || options.demo === true;
    // Rip Replay (Trevor, Dec 12 2026): someone's saved opening played again from its stored cards, on cardbit.com/r/...
    // Nothing here is theirs to sell or earn: no Sell Back, rewards, buy buttons, reactions or unlock toasts.
    const replay = !sample && options.replay && typeof options.replay === 'object' ? options.replay : null;
    const quiet = sample || !!replay;
    // Save Video (Rip Replays, Dec 12 2026): the replay plays by itself (no taps) so the recorder can film the real
    // opening. Only with replay mode, which never awards, sells or spends anything.
    const rec = replay && options.record && typeof options.record === 'object' ? options.record : null;
    if (rec && typeof rec.onAudio === 'function') { audioTap = rec.onAudio; }
    // a little quicker than a hand-tapped opening, so a five-card pack fits a short social clip
    const REC_SPEED = rec ? clamp(Number(rec.speed) || 1, 1, 2) : 1;
    const cards = Array.from(options.cards || [], c => ({ ...c, rank: Math.max(0, rankOf(c.tier)), mythic: isMythic(c.tier), image: safeUrl(c.image) }))
      .map((c, i) => ({ ...c, order: i })).sort((a, b) => a.rank - b.rank || a.order - b.order);
    if (!cards.length) return original(host, options);
    const packColor = /^#[0-9a-f]{6}$/i.test(edition.color || '') ? edition.color : '#55a9ff';
    // GPU stage graphics (cardbit-site-stage.js): nebula background, floor-camera platform and shader reveal effects.
    // Each turns itself off for this opening if WebGL2 fails, and the 2D drawing below takes over.
    const SX = window.CardbitStage || null; let gpuBg = !!SX, gpuFx = !!SX;
    const packSrc = safeUrl(edition.image);
    // Mystery Boxes (style "box"): the box cinematic already did the opening, so the reveal starts without the
    // hold-to-open step. The Booster Mystery Box (Dec 8 2026) counts PACKS, other boxes ITEMS, packs CARDS.
    const boxed = edition.style === 'box';
    if (!boxed) { renewAudio(); audio(rec ? true : soundPref()); } // a box already got fresh sound when its cinematic started (CardbitOpeningMusic); built now, inside the tap, so iPhone lets it play
    const UNIT = cards.every(c => c.kind === 'sealed' && /booster|^\s*pack\s*$/i.test(c.sealedType || '') && !/\b(box|display|bundle|case|tin|blister|collection|elite)\b/i.test(c.sealedType || '')) ? 'PACK' : cards.some(c => c.kind === 'sealed' || c.kind === 'slab') ? 'ITEM' : 'CARD';
    const Unit = UNIT[0] + UNIT.slice(1).toLowerCase();
    const name = String(edition.name || 'Cardbit Pack');
    const seq = !quiet && options.sequence && Number(options.sequence.total) > 1 ? options.sequence : null;
    const seqMore = seq && typeof seq.onSkipAll === 'function' && Number(seq.index) < Number(seq.total);
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const S = { sound: rec ? true : soundPref(), reduced: rec ? false : mq.matches, destroyed: false };
    const MUSIC = pickMusic();
    let npEl = null;
    // Song banner (Trevor, Nov 27): on the whole animation, paid and demo, from the first frame until the results.
    // Hidden only if the song file can't load (the built-in tune plays then) and on the results screen.
    const sfx = makeSfx(() => S.sound && !S.destroyed, MUSIC, ok => { if (!ok && npEl) npEl.remove(); });
    // iPhone has no navigator.vibrate; inside the Cardbit app the same beats play as native haptics (Dec 5 2026).
    const appHaptic = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.cardbit;
    const vib = p => {
      if (S.reduced) return;
      try { navigator.vibrate && navigator.vibrate(p); } catch {}
      if (appHaptic) try {
        const ms = Array.isArray(p) ? 999 : Number(p) || 0;
        appHaptic.postMessage({ type: 'haptic', tier: ms >= 100 ? 'legendary' : ms >= 60 ? 'epic' : ms >= 25 ? 'rare' : 'common' });
      } catch {}
    };
    const events = new AbortController(), on = (t, e, f, o) => t.addEventListener(e, f, { signal: events.signal, ...(o || {}) });
    // Slab turntables (Trevor, Dec 9 2026: "a big lag right on the slab reveal where the card disappears completely
    // and then the rotating animation stutters"): each pulled slab's stacked-alpha video is downloaded whole at the
    // start of the opening, so by the reveal it plays from memory (no streaming stalls, smooth whip). Until it is
    // ready the reveal shows the render's poster still in the same spot, so the slab never vanishes.
    const slabFiles = new Map();
    const slabFile = u => {
      if (!u) return null;
      let e = slabFiles.get(u);
      if (!e) {
        e = { blob: '' };
        e.p = fetch(u, { credentials: 'same-origin' }).then(r => r.ok ? r.blob() : null)
          .then(b => { if (b && b.size && !S.destroyed) e.blob = URL.createObjectURL(b); return e.blob; }).catch(() => '');
        slabFiles.set(u, e);
      }
      return e;
    };
    if (!S.reduced) for (const c of cards) if (isSlab(c)) slabFile(slabAlpha(c));
    // Warm start (Trevor, Dec 9 2026: "the first couple of demo opens on the slab pack still lag and freeze a bit on the
    // reveal"): the first reveal of a page paid for everything at once (a new WebGL canvas, the video decoder starting,
    // the first frame upload, the poster decoding). Now, once a slab's file is in memory, its reveal video + canvas are
    // built off screen during the opening and its first frame is drawn there; the reveal just moves them into the card.
    // The poster still is decoded up front too.
    // Dec 14 2026 (Trevor: "pushing the button though did stutter some"): building the warm video + WebGL canvas landed
    // right on the tap / charge animation. It now waits for the quiet "DETECTED" beat after the scan (the reveal is
    // still seconds away), so the tap stays smooth. Skip and other paths fall back to the poster-then-video reveal.
    let calmGo = null; const calm = new Promise(r => { calmGo = r; });
    const slabWarm = new Map();
    const warmBox = document.createElement('div');
    warmBox.className = 'cbd-warm';
    warmBox.setAttribute('aria-hidden', 'true');
    document.body.append(warmBox);
    if (!S.reduced) for (const c of cards) {
      if (!isSlab(c)) continue;
      const stills = SLAB_LITE ? [safeUrl(c.image)] : [safeUrl(c.spin?.poster)];
      for (const still of stills) if (still) { const im = new Image(); im.decoding = 'async'; im.src = still; if (im.decode) im.decode().catch(() => {}); }
      const u = slabAlpha(c), e = u && slabFile(u);
      if (!e || slabWarm.has(u)) continue;
      slabWarm.set(u, null);
      Promise.all([e.p, calm]).then(([b]) => {
        if (!b || S.destroyed || slabWarm.get(u)) return;
        const v = document.createElement('video');
        v.className = 'cbd-slab-vid'; v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
        v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
        v.dataset.alpha = ''; v.dataset.src = u; v.dataset.alphaOn = '1';
        const holder = document.createElement('div');
        warmBox.append(holder); holder.append(v);
        const cv = window.CardbitAlphaVideo.attach(v);
        if (!cv) { holder.remove(); return; }
        // decode the first frame now (iPhone only fetches data for a paused video once asked to show a frame)
        v.addEventListener('loadedmetadata', () => { try { v.currentTime = 0.001; } catch {} }, { once: true });
        v.src = b; v.load();
        slabWarm.set(u, { v, cv });
      });
    }

    host.replaceChildren();
    const root = document.createElement('section');
    // The free Welcome Pack (Dec 24 2026, first-visit.ts): reward pop-ups wait until this opening is left (cardbit-site-unlocks.js).
    const free = document.documentElement.dataset.fv === '1' && !replay && !!(options.freeCard || options.firstBuy);
    // cbd-more: packs still to open after this one, so nothing on the page may name their cards yet (cardbit-site-unlocks.js ripping).
    root.className = 'cbd' + (seq ? ' cbd-seq' : '') + (seqMore ? ' cbd-more' : '') + (free ? ' cbd-first' : '');
    root.setAttribute('aria-label', name + (sample ? ' Demo Opening' : replay ? ' Rip Replay' : ' Opening'));
    // Layout (Trevor, Nov 29): the stage comes first so the animation is on screen without scrolling.
    // Sound and Skip sit on the stage; the title, Reduce Motion, song banner and demo note go below it.
    const SPK = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path class="cbd-wave" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="cbd-mute" d="M16.5 9.5l5 5m0-5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    root.innerHTML =
      '<div class="cbd-stage" tabindex="0" aria-label="Opening stage. Press Enter or Space to continue."><canvas aria-hidden="true"></canvas>' +
      '<div class="cbd-ctl"><div class="cbd-snd"><button type="button" class="cbd-btn cbd-mini" data-cbd="sound" aria-pressed="false">' + SPK + '<span></span></button><input type="range" class="cbd-vol" data-cbd="volume" min="0" max="100" step="5" aria-label="Opening Volume"></div><button type="button" class="cbd-btn cbd-mini" data-cbd="skip">Skip</button>' + (seqMore ? '<button type="button" class="cbd-btn cbd-mini" data-cbd="skipall">Skip All</button>' : '') + '</div>' +
      '<div class="cbd-readout" aria-hidden="true"></div><div class="cbd-tier" aria-hidden="true"><small>Signal Lock</small><span></span></div>' +
      '<div class="cbd-banner" aria-hidden="true"></div><div class="cbd-row" aria-hidden="true"></div><div class="cbd-hint" aria-live="polite"></div>' +
      '</div>' +
      '<div class="cbd-top"><div><p class="cbd-kicker">' + (sample ? 'Demo Opening <span class="cbd-demo">Demo — No Purchase.</span>' : replay ? 'Rip Replay <span class="cbd-replay-by">Opened by ' + esc(String(replay.by || 'a Cardbit Collector')) + (replay.when ? ' · ' + esc(String(replay.when)) : '') + '</span>' : seq ? 'Pack ' + Number(seq.index) + ' of ' + Number(seq.total) : 'Pack Opening') + '</p><h1 class="cbd-title">' + esc(name) + '</h1></div>' +
      '<div class="cbd-tools"><button type="button" class="cbd-btn" data-cbd="motion" aria-pressed="false">Reduce Motion</button></div></div>' +
      (songSlug(MUSIC) ? '<p class="cbd-np"><span class="cbd-np-now"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 18.5a3 3 0 1 1-2-2.83V5l12-2v12.5a3 3 0 1 1-2-2.83V7.1L9 8.6z" fill="currentColor"/></svg><span class="cbd-np-lab">Now Playing</span> <b>' + esc(songTitle(songSlug(MUSIC))) + '</b></span><a class="cbd-np-dl" href="/pass/soundtrack/' + songSlug(MUSIC) + '">Download Full Version with Pack Pass</a></p>' : '') +
      (sample ? '<p class="cbd-note">A Demo Opening spends zero Cardbits and awards no physical card.</p>' : replay ? '<p class="cbd-note">A Replay Plays the Cards This Pack Already Gave. Watching It Never Changes or Adds a Card.</p>' : '');
    host.append(root);
    const stage = root.querySelector('.cbd-stage'), cv = stage.querySelector('canvas'), g = cv.getContext('2d');
    const ro = stage.querySelector('.cbd-readout'), tierlab = stage.querySelector('.cbd-tier'), tierTxt = tierlab.querySelector('span');
    const banner = stage.querySelector('.cbd-banner'), rowEl = stage.querySelector('.cbd-row'), hint = stage.querySelector('.cbd-hint');
    npEl = root.querySelector('.cbd-np');
    if (MUSIC_URLS.length && musicBufs.get(MUSIC) === false) npEl?.remove();
    const soundBtn = root.querySelector('[data-cbd=sound]'), motionBtn = root.querySelector('[data-cbd=motion]'), skipBtn = root.querySelector('[data-cbd=skip]');
    const syncButtons = () => { soundBtn.querySelector('span').textContent = S.sound ? 'Sound On' : 'Sound Off'; soundBtn.classList.toggle('is-off', !S.sound); soundBtn.setAttribute('aria-label', S.sound ? 'Sound On' : 'Sound Off'); soundBtn.setAttribute('aria-pressed', S.sound); motionBtn.setAttribute('aria-pressed', S.reduced); root.classList.toggle('cbd-calm', S.reduced); const lab = root.querySelector('.cbd-np-lab'); if (lab) lab.textContent = S.sound ? 'Now Playing' : 'Opening Song'; };
    const volEl = root.querySelector('[data-cbd=volume]');
    S.vol = rec ? 100 : volPref(); volEl.value = String(S.vol); setVolume(S.vol);
    if (rec && audioTap && ac && outNode) try { audioTap(ac, outNode); } catch { /* */ }
    const paintVol = () => { volEl.style.setProperty('--cbd-v', S.vol + '%'); volEl.classList.toggle('is-off', !S.sound); volEl.setAttribute('aria-valuetext', S.sound ? S.vol + '%' : 'Sound Off'); };
    const soundOn = () => { S.sound = true; saveSound(true); syncButtons(); audio(true); if (sfx.musicWanted && !done) sfx.musicOn(); };
    syncButtons(); paintVol();
    on(soundBtn, 'click', () => {
      if (!S.sound && S.vol === 0) { S.vol = 50; saveVol(50); volEl.value = '50'; setVolume(50); }
      S.sound = !S.sound; saveSound(S.sound); syncButtons(); paintVol(); if (S.sound) { audio(true); sfx.tick(3); if (sfx.musicWanted && !done) sfx.musicOn(); } else sfx.musicPause();
    });
    on(volEl, 'input', () => {
      S.vol = Math.max(0, Math.min(100, Math.round(Number(volEl.value) || 0))); saveVol(S.vol); setVolume(S.vol);
      if (S.vol === 0 && S.sound) { S.sound = false; saveSound(false); syncButtons(); sfx.musicPause(); }
      else if (S.vol > 0 && !S.sound) soundOn();
      paintVol();
    });
    on(volEl, 'change', () => { if (S.sound && S.vol > 0) sfx.tick(1); }); // a short blip at the new level
    on(motionBtn, 'click', () => { S.reduced = !S.reduced; syncButtons(); });
    on(skipBtn, 'click', () => finish(true));
    const skipAllBtn = root.querySelector('[data-cbd=skipall]');
    if (skipAllBtn) on(skipAllBtn, 'click', () => seq.onSkipAll());

    /* ---------- world + renderer ---------- */
    let Wd = 0, Ht = 0;
    const L = {};
    const W = { pack: null, packAlpha: 0, scan: 0, scanOn: false, platform: 0, dim: 0, beams: 0, beamColor: '#fff', shake: 0,
      core: { a: 0, r: 0, color: CY }, ring: { a: 0, scale: 1, locked: 0, seek: -Math.PI / 2, seekOn: false, flicker: -1, final: null, shatter: 0 },
      raster: null, bits: [], flies: [], sparks: [], waves: [], dust: [] };
    // Pack Pass opening style (own openings only; looks only). Empty for guests and non-members.
    const style = { sleeve: null, sleeveIm: null, reveal: null };
    W.fx = null;
    const sleeveSlots = () => { if (!style.sleeve) return; rowEl.querySelectorAll('.cbd-slot:not(.filled)').forEach(n => { n.classList.add('sleeved'); n.style.backgroundImage = 'url("' + style.sleeve.replace(/"/g, '') + '")'; }); };
    fetch('/api/pass/style', { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(r => (r.ok ? r.json() : null)).then(d => {
      if (!d || S.destroyed) return;
      if (d.reveal && /^[a-z]+$/.test(d.reveal.element || '') && Array.isArray(d.reveal.colors)) style.reveal = { element: d.reveal.element, colors: d.reveal.colors.filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 3) };
      const url = safeUrl(d.sleeve), u = url ? new URL(url) : null; if (u && u.origin === location.origin && u.pathname.startsWith('/site/img/pass/sleeves/')) { style.sleeve = url; loadImg(url).then(im => { style.sleeveIm = im; }); sleeveSlots(); }
    }).catch(() => {});
    for (let i = 0; i < 46; i++) W.dust.push({ x: Math.random(), y: Math.random(), z: .3 + Math.random() * .7, p: Math.random() * 6 });
    function layout() { const narrow = Wd < 560; L.cx = Wd / 2; L.cy = Ht * (narrow ? .42 : .44); L.ph = Math.min(Ht * .52, Wd * .62 * 1520 / 842); L.pw = L.ph * 842 / 1520; L.ch = Math.min(Ht * (narrow ? .42 : .5), Wd * .62 * 7 / 5); L.cw = L.ch * 5 / 7; fitCard(); L.R = Math.min(L.ch * .4, Wd * .34); L.floor = Ht * .73; }
    // Keep the card, its tier/Cardbits/name tag and the hint pill from overlapping on short stages.
    function fitCard() {
      const hintTop = Ht - (Ht * .11 + 24) - 42, tagH = Ht * .014 + 62, top = 50;
      const maxBottom = hintTop - tagH - 6;
      if (L.cy + L.ch / 2 <= maxBottom) return;
      L.ch = Math.max(120, Math.min(L.ch, maxBottom - top)); L.cw = L.ch * 5 / 7;
      L.cy = Math.min(L.cy, maxBottom - L.ch / 2);
    }
    function resize() { const r = stage.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1); Wd = r.width; Ht = r.height; cv.width = Math.round(Wd * dpr); cv.height = Math.round(Ht * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0); layout(); const card = stage.querySelector('.cbd-card'); if (card) place(card); }
    const rrect = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    function drawBg(t) {
      if (gpuBg) { if (SX.background(g, t, { Wd, Ht, L, W, S, packColor, layer: cv })) return; gpuBg = false; }
      g.fillStyle = '#040b0d'; g.fillRect(0, 0, Wd, Ht);
      const rg = g.createRadialGradient(L.cx, L.cy, 0, L.cx, L.cy, Math.max(Wd, Ht) * .7); rg.addColorStop(0, hexA(packColor, .14 + W.platform * .08)); rg.addColorStop(.45, 'rgba(8,30,36,.5)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(0, 0, Wd, Ht);
      const hz = L.floor; g.save(); g.beginPath(); g.rect(0, hz, Wd, Ht - hz); g.clip();
      const fg = g.createLinearGradient(0, hz, 0, Ht); fg.addColorStop(0, 'rgba(69,227,236,0)'); fg.addColorStop(1, 'rgba(69,227,236,.05)'); g.fillStyle = fg; g.fillRect(0, hz, Wd, Ht - hz);
      g.strokeStyle = 'rgba(69,227,236,.13)'; g.lineWidth = 1; const off = S.reduced ? 0 : (t * .00025) % 1;
      for (let i = 0; i < 14; i++) { const k = (i + off) / 14, y = hz + Math.pow(k, 2.2) * (Ht - hz); g.globalAlpha = .25 + k * .75; g.beginPath(); g.moveTo(0, y); g.lineTo(Wd, y); g.stroke(); }
      g.globalAlpha = 1; for (let i = -12; i <= 12; i++) { g.beginPath(); g.moveTo(L.cx + i * Wd * .02, hz); g.lineTo(L.cx + i * Wd * .16, Ht); g.stroke(); }
      g.restore();
      g.fillStyle = '#bff7fa'; for (const d of W.dust) { const y = ((d.y - (S.reduced ? 0 : t * .00002 * d.z)) % 1 + 1) % 1; g.globalAlpha = .08 + .18 * d.z * (.6 + .4 * Math.sin(t * .001 + d.p)); g.fillRect(d.x * Wd, y * Ht, 1.6 * d.z, 1.6 * d.z); } g.globalAlpha = 1;
    }
    function drawPlatform(t) {
      if (gpuBg && SX.platform(g, t, { L, W, S, Wd, Ht, hexA, CY })) return;
      const e = W.platform, y = L.cy + L.ph * .53, rx = Math.min(Wd * .42, L.ph * .62), ry = rx * .2;
      g.save(); g.globalCompositeOperation = 'lighter';
      const rg = g.createRadialGradient(L.cx, y, 0, L.cx, y, rx); rg.addColorStop(0, hexA(CY, .10 + .18 * e)); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.beginPath(); g.ellipse(L.cx, y, rx, ry, 0, 0, 7); g.fill();
      g.strokeStyle = hexA(CY, .35 + .4 * e); g.lineWidth = 2; g.beginPath(); g.ellipse(L.cx, y, rx * .78, ry * .78, 0, 0, 7); g.stroke();
      g.lineWidth = 3; for (let i = 0; i < 36; i++) { if (i % 3 === 0) continue; const a = i / 36 * Math.PI * 2 + (S.reduced ? 0 : t * .0004 * (1 + e * 3)); g.globalAlpha = .25 + .6 * e * (i % 2 ? 1 : .5); g.beginPath(); g.ellipse(L.cx, y, rx * .95, ry * .95, 0, a, a + .08); g.stroke(); }
      g.globalAlpha = 1;
      if (e > 0) { const cg = g.createLinearGradient(0, y, 0, y - L.ph * 1.1); cg.addColorStop(0, hexA(CY, .16 * e)); cg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = cg; g.beginPath(); g.moveTo(L.cx - rx * .78, y); g.lineTo(L.cx + rx * .78, y); g.lineTo(L.cx + rx * .5, y - L.ph * 1.1); g.lineTo(L.cx - rx * .5, y - L.ph * 1.1); g.fill(); }
      g.restore();
    }
    function drawPack(t) {
      if (!W.pack?.im || W.packAlpha <= 0) return;
      const bob = S.reduced ? 0 : Math.sin(t / 900) * Ht * .006, x = L.cx - L.pw / 2, y = L.cy - L.ph / 2 + bob; W.pack.box = { x, y };
      g.save(); g.globalAlpha = W.packAlpha; const sy = y + L.ph * W.scan;
      if (W.scan < 1) { g.save(); g.beginPath(); g.rect(x - 40, sy, L.pw + 80, L.ph + 40); g.clip(); g.drawImage(W.pack.im, x, y, L.pw, L.ph); g.restore(); }
      if (W.scan > 0) { g.save(); g.beginPath(); g.rect(x - 40, y - 40, L.pw + 80, sy - y + 40); g.clip(); if (W.pack.xr) g.drawImage(W.pack.xr, x, y, L.pw, L.ph); else { g.drawImage(W.pack.im, x, y, L.pw, L.ph); g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(30,160,170,.55)'; g.fillRect(x, y, L.pw, L.ph); } g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(69,227,236,.08)'; for (let yy = y; yy < sy; yy += 3) g.fillRect(x, yy, L.pw, 1); g.restore(); }
      if (W.scanOn && W.scan < 1 && !gpuFx) {
        g.globalCompositeOperation = 'lighter'; const bw = L.pw * 1.5, bx = L.cx - bw / 2, bh = L.ph * .13, N = 12;
        for (let j = 0; j < N; j++) { const a = Math.pow((j + 1) / N, 2.2) * .34, hg = g.createLinearGradient(bx, 0, bx + bw, 0); hg.addColorStop(0, 'rgba(69,227,236,0)'); hg.addColorStop(.22, `rgba(69,227,236,${a})`); hg.addColorStop(.78, `rgba(69,227,236,${a})`); hg.addColorStop(1, 'rgba(69,227,236,0)'); g.fillStyle = hg; g.fillRect(bx, sy - bh + bh * j / N, bw, bh / N + .5); }
        const lg = g.createLinearGradient(bx, 0, bx + bw, 0); lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(.15, 'rgba(255,255,255,.95)'); lg.addColorStop(.85, 'rgba(255,255,255,.95)'); lg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = lg; g.fillRect(bx, sy - 1.5, bw, 3);
      }
      g.restore();
    }
    function drawCore(t) {
      const c = W.core; if (c.a <= 0 || gpuFx) return; const r = c.r * (1 + .06 * Math.sin(t / 110));
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = c.a;
      const rg = g.createRadialGradient(L.cx, L.cy, 0, L.cx, L.cy, r * 3.2); rg.addColorStop(0, '#fff'); rg.addColorStop(.12, hexA(c.color, .95)); rg.addColorStop(.4, hexA(c.color, .25)); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.beginPath(); g.arc(L.cx, L.cy, r * 3.2, 0, 7); g.fill();
      g.strokeStyle = hexA(c.color, .7); g.lineWidth = 1.5; for (let i = 0; i < 3; i++) { const a = t * .002 * (i % 2 ? -1 : 1) * (1 + i * .4) + i; g.beginPath(); g.ellipse(L.cx, L.cy, r * (1.5 + i * .35), r * (1.5 + i * .35) * .42, a, 0, Math.PI * 2); g.stroke(); } // full loops, like the GPU version
      g.restore();
    }
    function drawRing(t) {
      const R0 = W.ring; if (R0.a <= 0 || gpuFx) return; const R = L.R * R0.scale, lw = Math.max(6, R * .085);
      g.save(); g.globalAlpha = R0.a; g.strokeStyle = 'rgba(69,227,236,.35)'; g.lineWidth = 1.5;
      for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2 + t * .00015, l = i % 6 === 0 ? lw * .9 : lw * .4; g.beginPath(); g.moveTo(L.cx + Math.cos(a) * (R + lw * 1.1), L.cy + Math.sin(a) * (R + lw * 1.1)); g.lineTo(L.cx + Math.cos(a) * (R + lw * 1.1 + l), L.cy + Math.sin(a) * (R + lw * 1.1 + l)); g.stroke(); }
      for (let k = 0; k < 5; k++) {
        const a0 = -Math.PI / 2 + k * (Math.PI * 2 / 5) + .07, a1 = a0 + Math.PI * 2 / 5 - .14; let col = '#15323a', glow = 0;
        if (R0.final) { col = R0.final; glow = 1; } else if (k < R0.locked) { col = tc(TIERS[k]); glow = 1; } else if (k === R0.flicker && Math.floor(t / 70) % 2) { col = tc(TIERS[k]); glow = .5; }
        const ox = Math.cos((a0 + a1) / 2) * R0.shatter * R * .8, oy = Math.sin((a0 + a1) / 2) * R0.shatter * R * .8;
        g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.arc(L.cx + ox, L.cy + oy, R, a0, a1); g.stroke();
        if (glow) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = R0.a * .35 * glow; g.lineWidth = lw * 2.6; g.beginPath(); g.arc(L.cx + ox, L.cy + oy, R, a0, a1); g.stroke(); g.restore(); }
      }
      if (R0.seekOn) { g.globalCompositeOperation = 'lighter'; for (let i = 0; i < 8; i++) { g.globalAlpha = R0.a * (1 - i / 8) * .9; g.strokeStyle = '#fff'; g.lineWidth = lw * .5; const a = R0.seek - i * .05; g.beginPath(); g.arc(L.cx, L.cy, R - lw * .95, a - .05, a); g.stroke(); } }
      g.restore();
    }
    function drawRaster() {
      const r = W.raster; if (!r) return; const w = W.slab ? L.ch * SLAB_AR : L.cw, x = L.cx - w / 2, y = L.cy - L.ch / 2, h = L.ch, ly = y + h * r.line;
      g.save(); rrect(x, y, w, h, w * .046); g.clip();
      g.fillStyle = 'rgba(69,227,236,.05)'; g.fillRect(x, y, w, h); g.strokeStyle = 'rgba(69,227,236,.16)'; g.lineWidth = 1;
      for (let i = 1; i < 10; i++) { g.beginPath(); g.moveTo(x + w * i / 10, y); g.lineTo(x + w * i / 10, y + h); g.stroke(); }
      for (let i = 1; i < 14; i++) { g.beginPath(); g.moveTo(x, y + h * i / 14); g.lineTo(x + w, y + h * i / 14); g.stroke(); }
      if (style.sleeveIm && r.line < 1) { g.save(); g.beginPath(); g.rect(x, ly, w, y + h - ly); g.clip(); g.drawImage(style.sleeveIm, x, y, w, h); g.restore(); }
      if (r.im) { g.save(); g.beginPath(); g.rect(x, y, w, ly - y); g.clip();
        if (r.glitch > 0) { for (let s = 0; s < 6; s++) { const off = (Math.random() - .5) * w * .08; g.drawImage(r.im, 0, r.im.height * s / 6, r.im.width, r.im.height / 6, x + off, y + h * s / 6, w, h / 6); } } else g.drawImage(r.im, x, y, w, h);
        g.restore(); }
      if (!gpuFx) { g.globalCompositeOperation = 'lighter'; const bg = g.createLinearGradient(0, ly - h * .07, 0, ly + 2); bg.addColorStop(0, 'rgba(0,0,0,0)'); bg.addColorStop(1, hexA(r.color, .85)); g.fillStyle = bg; g.fillRect(x, ly - h * .07, w, h * .07 + 2); g.fillStyle = '#fff'; g.fillRect(x, ly - 1, w, 2); } // GPU print laser draws this line otherwise
      g.restore(); g.save(); g.strokeStyle = hexA(CY, .6); g.lineWidth = 1.5; rrect(x, y, w, h, w * .046); g.stroke(); g.restore();
    }
    function drawBeams(t) {
      if (W.beams <= 0 || gpuFx) return; g.save(); g.globalCompositeOperation = 'lighter'; g.translate(L.cx, L.cy); g.rotate(t * .00025); const len = Math.max(Wd, Ht) * 1.1;
      for (let i = 0; i < 14; i++) { g.rotate(Math.PI * 2 / 14); const gr = g.createLinearGradient(0, 0, len, 0); gr.addColorStop(0, hexA(W.beamColor, .4 * W.beams)); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(len, -len * .06); g.lineTo(len, len * .06); g.fill(); }
      g.restore();
    }
    function drawParticles() {
      g.save(); g.globalCompositeOperation = 'lighter';
      for (let i = W.bits.length - 1; i >= 0; i--) { const b = W.bits[i]; b.life++; const px = b.x, py = b.y;
        if (b.life < b.out) { b.x += b.vx; b.y += b.vy; b.vx *= .9; b.vy *= .9; }
        else { const dx = L.cx - b.x, dy = L.cy - b.y; b.vx = (b.vx + dx * .03) * .8; b.vy = (b.vy + dy * .03) * .8; b.x += b.vx; b.y += b.vy; if (Math.hypot(dx, dy) < Math.max(8, W.core.r * .8)) { W.bits.splice(i, 1); W.core.r = Math.min(L.R * .22, W.core.r + .35); continue; } }
        g.globalAlpha = .9; g.strokeStyle = b.c; g.lineWidth = b.s * .6; g.beginPath(); g.moveTo(px, py); g.lineTo(b.x, b.y); g.stroke(); g.fillStyle = b.c; g.fillRect(b.x - b.s / 2, b.y - b.s / 2, b.s, b.s); }
      for (let i = W.flies.length - 1; i >= 0; i--) { const p = W.flies[i]; p.life++; if (p.life < p.delay) continue; const k = clamp((p.life - p.delay) / p.dur), e = easeIO(k); const x = lerp(p.sx, p.tx, e) + Math.sin(k * Math.PI) * p.curve, y = lerp(p.sy, p.ty, e); g.globalAlpha = k >= 1 ? Math.max(0, 1 - (p.life - p.delay - p.dur) / 8) : 1; g.fillStyle = p.c; g.fillRect(x - p.s / 2, y - p.s / 2, p.s, p.s); if (p.life > p.delay + p.dur + 8) W.flies.splice(i, 1); }
      for (let i = W.sparks.length - 1; i >= 0; i--) { const p = W.sparks[i]; p.life++; p.x += p.vx; p.y += p.vy; p.vx *= .96; p.vy = p.vy * .96 + p.gy; const a = 1 - p.life / p.max; if (a <= 0) { W.sparks.splice(i, 1); continue; } g.globalAlpha = a; if (gpuFx) { const gs = p.s * 5; g.strokeStyle = p.c; g.lineWidth = p.s * .7; g.beginPath(); g.moveTo(p.x - p.vx * 2.5, p.y - p.vy * 2.5); g.lineTo(p.x, p.y); g.stroke(); g.drawImage(SX.glow(p.c), p.x - gs / 2, p.y - gs / 2, gs, gs); } else { g.fillStyle = p.c; g.fillRect(p.x, p.y, p.s, p.s); } }
      const now = performance.now(), wf = gpuFx ? Math.min(4, (now - (W.wt || now)) / 16.67) : 1; W.wt = now; // GPU waves age by time, not frames
      for (let i = W.waves.length - 1; i >= 0; i--) { const r = W.waves[i]; r.r += ((r.max - r.r) * .07 + 2) * wf; r.a -= .022 * wf; if (r.a <= 0) { W.waves.splice(i, 1); continue; } if (gpuFx) continue; g.globalAlpha = r.a; g.strokeStyle = r.c; g.lineWidth = 3 * r.a + 1; g.beginPath(); g.arc(r.x, r.y, r.r, 0, 7); g.stroke(); }
      g.restore();
    }

    /* ---------- Pack Pass reveal effect in the member's BitBot's element (engine: CardbitPass.revealFx in
       public/site/js/cardbit-site-pass.js, shared with the My Opening Style preview). Bolder from Nov 30:
       flash, shockwaves, aura and a stream off the card that grow with rarity. Off under reduced motion. ---------- */
    const fxL = () => ({ cx: L.cx, cy: L.cy, cw: W.slab ? L.ch * SLAB_AR : L.cw, ch: L.ch, w: Wd, h: Ht });
    function revealBurst(rk) {
      const rv = style.reveal; if (!rv || S.reduced || !window.CardbitPass || !CardbitPass.revealFx) return;
      if (!W.fx) W.fx = CardbitPass.revealFx();
      W.fx.burst(rv, rk, fxL()); W.shake = Math.max(W.shake, W.fx.shake);
    }
    function drawFx() {
      if (W.fx) W.fx.step(g, fxL(), true);
      if (!gpuFx) return;
      const R0 = W.ring, now = performance.now(), segs = [];
      for (let k = 0; k < 5; k++) { let c = '#15323a', gl = 0; if (R0.final) { c = R0.final; gl = 1; } else if (k < R0.locked) { c = tc(TIERS[k]); gl = 1; } else if (k === R0.flicker && Math.floor(now / 70) % 2) { c = tc(TIERS[k]); gl = .5; } segs.push({ c, g: gl }); } // same segment colours as drawRing
      if (!SX.effects(g, now, { Wd, Ht, L, W, S, segs, layer: cv })) gpuFx = false;
    }
    let visible = true, running = false;
    function frame(now) {
      if (S.destroyed) { running = false; return; }
      g.save();
      if (W.shake > 0 && !S.reduced) { g.translate((Math.random() - .5) * W.shake, (Math.random() - .5) * W.shake); W.shake *= .88; if (W.shake < .3) W.shake = 0; }
      drawBg(now); drawPlatform(now);
      if (W.dim > 0) { g.fillStyle = `rgba(0,0,0,${W.dim * (gpuBg ? .45 : .65)})`; g.fillRect(-20, -20, Wd + 40, Ht + 40); } // the nebula is already dark: dim less so the reveal stays colourful
      drawBeams(now); drawPack(now); drawCore(now); drawRing(now); drawRaster(); drawParticles(); drawFx();
      g.restore();
      if (visible && !document.hidden) requestAnimationFrame(frame); else running = false;
    }
    const startLoop = () => { if (!running && !S.destroyed) { running = true; requestAnimationFrame(frame); } };
    const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible) startLoop(); }); io.observe(stage);
    on(document, 'visibilitychange', () => { if (!document.hidden) { startLoop(); if (sfx.musicWanted && !done) sfx.musicOn(); } else sfx.musicPause(); });
    const rs = new ResizeObserver(resize); rs.observe(stage); resize(); startLoop();

    /* ---------- keep the stage on screen (Trevor, Nov 29) ---------- */
    // Size the stage to the space under the site header so the whole animation shows on load; on short
    // screens it fills the window instead and the page scrolls to it. Fixed bars (phone tab bar, dock) are left clear.
    const bottomBars = () => { let h = 0; document.querySelectorAll('.cb-tabbar,.cb-dockbar').forEach(n => { const r = n.getBoundingClientRect(); if (r.height && getComputedStyle(n).display !== 'none') h = Math.max(h, innerHeight - r.top); }); return Math.max(0, Math.min(h, innerHeight / 3)); };
    const stageTop = () => stage.getBoundingClientRect().top + scrollY;
    let fitW = -1;
    function fitStage(force) {
      if (S.destroyed || !root.isConnected) return;
      if (!force && innerWidth === fitW) return; // phone address bars change the height while scrolling; ignore those
      fitW = innerWidth;
      const avail = innerHeight - bottomBars() - 12, below = avail - stageTop();
      const h = below >= 440 ? below : avail - 12;
      root.style.setProperty('--cbd-h', Math.round(Math.max(360, Math.min(760, h))) + 'px');
    }
    function stageInView() {
      if (S.destroyed || !root.isConnected) return;
      const r = stage.getBoundingClientRect(), bottom = innerHeight - bottomBars();
      if (r.top >= 0 && r.bottom <= bottom + 2) return;
      window.scrollTo({ top: Math.max(0, stageTop() - 8), behavior: S.reduced ? 'auto' : 'smooth' });
    }
    fitStage(true);
    on(window, 'resize', () => fitStage(false));
    on(window, 'orientationchange', () => setTimeout(() => fitStage(true), 250));
    // After the storefront's own scroll-to-top for the new page.
    requestAnimationFrame(() => requestAnimationFrame(() => { fitStage(true); stageInView(); }));
    // The phone tab bar can arrive a moment later; refit once it has (before the pack is opened).
    let touched = false; on(document, 'pointerdown', () => { touched = true; }, { once: true }); on(document, 'keydown', () => { touched = true; }, { once: true });
    setTimeout(() => { if (!touched) { fitStage(true); stageInView(); } }, 900);

    const sparks = (x, y, c, n, spd = 1, gy = .06) => { if (S.reduced) return; for (let i = 0; i < n && W.sparks.length < 240; i++) { const a = Math.random() * Math.PI * 2, v = (1 + Math.random() * 5) * spd; W.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gy, life: 0, max: 30 + Math.random() * 45, s: 2 + Math.random() * 3, c: Math.random() < .3 ? '#fff' : c }); } };
    const wave = (x, y, c, max) => { if (!S.reduced) W.waves.push({ x, y, r: 8, max: max || Math.max(Wd, Ht) * .6, c, a: 1 }); };

    /* ---------- run control ---------- */
    let RUN = 0, tapRes = null, holdAction = null, done = false;
    const ABORT = Symbol('abort');
    // A skipped or replaced run rejects its pending waits with ABORT. Some tweens run in the background without an await,
    // so mark every one handled here (awaiting callers still see the rejection): no "Uncaught (in promise) Symbol(abort)".
    const handled = p => { p.catch(() => {}); return p; };
    function ctxNew() {
      const id = ++RUN;
      return {
        alive: () => id === RUN && !S.destroyed,
        wait(ms) { if (rec) ms /= REC_SPEED; return handled(new Promise((res, rej) => setTimeout(() => id === RUN && !S.destroyed ? res() : rej(ABORT), ms))); },
        tap() { if (rec) return this.wait(rec.tapMs || 420); return handled(new Promise((res, rej) => { tapRes = () => { tapRes = null; id === RUN && !S.destroyed ? res() : rej(ABORT); }; })); },
        tween(obj, key, to, ms, ease = easeIO) { const from = obj[key]; if (S.reduced) ms = Math.min(ms, 120); if (rec) ms /= REC_SPEED; return handled(new Promise((res, rej) => { const t0 = performance.now(); const f = now => { if (id !== RUN || S.destroyed) return rej(ABORT); const k = clamp((now - t0) / ms); obj[key] = from + (to - from) * ease(k); if (k < 1) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); })); }
      };
    }
    // Taps count anywhere on the page (not just the stage, which can sit partly off screen), except on
    // controls, links, form fields, the header and the chat. Only while the opening is mostly in view.
    // Never a [class*=...] match here: an open chat puts "cb-chat-open" on <html>, which matched every tap on the
    // page, so "Tap for Next Card / Results" did nothing while chat was open (Trevor, Dec 1 2026).
    const IGNORE = '.cbd-snd,button,a,input,textarea,select,label,summary,[role=button],[contenteditable],header,nav,dialog,.cb-chat,.cb-chat-btn,.cb-chat-rail,.cb-help,.cb-launch,.cbb-panel';
    const inView = () => { if (!root.isConnected) return false; const r = stage.getBoundingClientRect(); const vis = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0); return vis > Math.min(r.height, innerHeight) * .35; };
    const pageTap = e => !S.destroyed && !e.target.closest?.(IGNORE) && (stage.contains(e.target) || inView());
    on(document, 'click', e => { if (tapRes && e.button === 0 && pageTap(e)) tapRes(); });
    on(stage, 'keydown', e => { if (e.key !== 'Enter' && e.key !== ' ') return; if (e.target !== stage) return; e.preventDefault(); if (holdAction) holdAction(); else tapRes?.(); });
    // Card tilt on hover / finger drag (Dec 4 2026, Trevor: "very laggy, moves the card too much"). The old handler set the
    // transform on every pointer event against a .15 s CSS transition and skipped events while that transition ran
    // (getAnimations() counts transitions), so it updated in jumps; the angle also grew without limit as the pointer moved
    // away from the card across the stage. Now: one smoothed update per frame, at most 6 deg / 4.5 deg, eases back on leave.
    const TILT = { n: null, x: 0, y: 0, tx: 0, ty: 0, raf: 0 };
    const tiltBusy = n => n.getAnimations().some(a => !(window.CSSTransition && a instanceof CSSTransition)); // fly-in / fly-to-summary
    const tiltTick = () => {
      TILT.raf = 0; const n = TILT.n;
      if (!n || !n.isConnected || S.destroyed || tiltBusy(n)) { TILT.x = TILT.y = 0; return; }
      TILT.x += (TILT.tx - TILT.x) * .16; TILT.y += (TILT.ty - TILT.y) * .16;
      n.style.transform = `rotateY(${(TILT.x * 6).toFixed(2)}deg) rotateX(${(-TILT.y * 4.5).toFixed(2)}deg)`;
      const sh = n.querySelector('.cbd-sheen'); if (sh) sh.style.backgroundPosition = `${(50 + TILT.x * 60).toFixed(1)}% 0`;
      if (Math.abs(TILT.tx - TILT.x) + Math.abs(TILT.ty - TILT.y) > .003) TILT.raf = requestAnimationFrame(tiltTick);
    };
    const tiltTo = (n, x, y) => { if (TILT.n !== n) { TILT.n = n; TILT.x = TILT.y = 0; n.style.transition = 'none'; } TILT.tx = x; TILT.ty = y; if (!TILT.raf) TILT.raf = requestAnimationFrame(tiltTick); };
    on(stage, 'pointermove', e => { if (S.reduced) return; const n = stage.querySelector('.cbd-card'); if (!n || tiltBusy(n)) return; const r = n.getBoundingClientRect(); tiltTo(n, clamp((e.clientX - r.left - r.width / 2) / (r.width * .6), -1, 1), clamp((e.clientY - r.top - r.height / 2) / (r.height * .6), -1, 1)); });
    on(stage, 'pointerleave', () => { if (TILT.n) tiltTo(TILT.n, 0, 0); });
    const setHint = h => { hint.innerHTML = h || ''; };
    const center = node => { const s = stage.getBoundingClientRect(), r = node.getBoundingClientRect(); return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2, w: r.width, h: r.height }; };
    function scramble(node, text, ms = 420) { if (S.reduced) { node.textContent = text; return; } const t0 = performance.now(); const f = now => { if (S.destroyed) return; const k = clamp((now - t0) / ms), n = Math.floor(k * text.length); let s = text.slice(0, n); for (let i = n; i < text.length; i++) s += text[i] === ' ' ? ' ' : GLY[Math.floor(Math.random() * GLY.length)]; node.textContent = s; if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }
    const readout = t => scramble(ro, t, 300);
    function place(n) { const w = n.classList.contains('is-slab') ? L.ch * SLAB_AR : L.cw; n.style.left = (L.cx - w / 2) + 'px'; n.style.top = (L.cy - L.ch / 2) + 'px'; n.style.width = w + 'px'; n.style.height = L.ch + 'px'; if (w !== L.cw) { n.style.setProperty('--sw', w + 'px'); n.style.setProperty('--sh', L.ch + 'px'); n.style.setProperty('--sd', Math.max(4, L.ch * .056) + 'px'); } }

    /* ---------- phases ---------- */
    async function bay(ctx) {
      const im = await loadImg(packSrc);
      if (!ctx.alive()) throw ABORT;
      W.pack = { im, xr: xray(im, packSrc) };
      ctx.tween(W, 'packAlpha', 1, 500, easeOut);
      readout(boxed ? (sample ? 'DEMO BOX OPENED' : 'BOX OPENED') : sample ? 'DEMO PACK IN BAY' : 'PACK IN BAY');
      if (boxed) { audio(S.sound); sfx.musicOn(); await ctx.tween(W, 'platform', 1, 600); return; }
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'cbd-hold';
      btn.innerHTML = '<i></i><span>Tap or Hold to Open</span>';
      stage.append(btn);
      setHint('');
      await new Promise((res, rej) => {
        // Tap or hold anywhere on the stage. A tap opens right away (the meter races to full);
        // a drag of more than a few pixels, or the browser taking the touch for a scroll, cancels.
        let t0 = 0, held = false, last = -1, af = 0, sx = 0, sy = 0, pid = null, fast = false, closed = false;
        const fill = btn.querySelector('i'), HOLD = S.reduced ? 300 : 700, MOVE = 12;
        const finish = () => { held = false; closed = true; holdAction = null; vib(25); res(); };
        const step = now => { if (!held) return; if (!ctx.alive()) return rej(ABORT); const k = clamp((now - t0) / (fast ? 220 : HOLD)); fill.style.transform = `scaleX(${k})`; W.platform = k * .6; const tk = Math.floor(k * 7); if (tk !== last) { last = tk; sfx.tick(tk); } if (k >= 1) { finish(); return; } af = requestAnimationFrame(step); };
        const begin = () => { if (held || closed || !ctx.alive()) return; audio(S.sound); held = true; fast = false; last = -1; t0 = performance.now(); af = requestAnimationFrame(step); };
        const stop = () => { if (!held) return; held = false; pid = null; cancelAnimationFrame(af); fill.style.transform = 'scaleX(0)'; W.platform = 0; };
        const tapFinish = () => { if (!held) return; const k = clamp((performance.now() - t0) / HOLD); fast = true; t0 = performance.now() - k * 220; };
        on(document, 'pointerdown', e => { if (e.button > 0 || closed) return; if (e.target !== btn && !btn.contains(e.target) && !pageTap(e)) return; pid = e.pointerId; sx = e.clientX; sy = e.clientY; if (btn.contains(e.target)) e.preventDefault(); begin(); });
        on(window, 'pointermove', e => { if (held && e.pointerId === pid && Math.hypot(e.clientX - sx, e.clientY - sy) > MOVE) stop(); });
        on(window, 'pointerup', e => { if (held && e.pointerId === pid) { pid = null; tapFinish(); } });
        on(window, 'pointercancel', e => { if (e.pointerId === pid) stop(); }); on(window, 'scroll', stop, { passive: true }); // page scroll only, not chat/feeds scrolling themselves
        on(btn, 'keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); begin(); tapFinish(); } });
        // Keyboard on the stage, or assistive tech clicking the button, opens without holding.
        holdAction = () => { holdAction = null; closed = true; sfx.musicOn(); res(); };
        if (rec) { btn.style.visibility = 'hidden'; setTimeout(() => { if (!closed && holdAction) holdAction(); }, rec.holdMs || 1100); }
        on(btn, 'click', e => { if (e.detail === 0 && !closed) { holdAction = null; closed = true; sfx.musicOn(); res(); } });
      });
      btn.remove();
      sfx.musicOn(); sfx.charge(); readout(sample ? 'CHARGING · DEMO' : 'CHARGING');
      // Cardbits stream from the wallet into the bay (a demo spends none, so nothing flies).
      const wallet = document.querySelector('.cb-wallet-link .cb-balance');
      if (!quiet && wallet && !S.reduced) { const s = stage.getBoundingClientRect(), r = wallet.getBoundingClientRect(); const fx = clamp(r.left - s.left + r.width / 2, 0, Wd), fy = Math.max(-40, r.top - s.top + r.height / 2); for (let i = 0; i < 44; i++) W.flies.push({ sx: fx + (Math.random() - .5) * 30, sy: fy, tx: L.cx + (Math.random() - .5) * L.pw * .7, ty: L.cy + (Math.random() - .5) * L.ph * .6, dur: 34 + Math.random() * 12, delay: i * 1.1, curve: (Math.random() - .5) * 140, s: 3 + Math.random() * 3, c: i % 4 ? CY : '#fff', life: 0 }); for (let i = 0; i < 8; i++) setTimeout(() => sfx.coin(i), i * 90); }
      await ctx.tween(W, 'platform', 1, 900);
    }
    async function scanAndCompress(ctx) {
      const n = cards.length;
      readout('SCANNING'); W.scanOn = true; sfx.scan(1.15);
      let shown = 0; const counter = setInterval(() => { const c = Math.min(n, Math.floor(W.scan * n + .2)); if (c > shown) { shown = c; ro.textContent = `SCANNING · ${c} ${UNIT}${c > 1 ? 'S' : ''} FOUND`; sfx.tick(c * 2); } }, 40);
      try { await ctx.tween(W, 'scan', 1, 1150, k => k); } finally { clearInterval(counter); }
      W.scanOn = false; sfx.detect(); readout(`${n} ${UNIT}${n > 1 ? 'S' : ''} DETECTED`); calmGo(); await ctx.wait(420);
      readout('COMPRESSING'); sfx.implode();
      const box = W.pack.box || { x: L.cx - L.pw / 2, y: L.cy - L.ph / 2 };
      if (W.pack.im && !S.reduced) {
        let px = null; const cols = 20, rows = Math.round(cols * 1520 / 842);
        try { const sc = document.createElement('canvas'); sc.width = cols; sc.height = rows; const sg = sc.getContext('2d'); sg.drawImage(W.pack.im, 0, 0, cols, rows); px = sg.getImageData(0, 0, cols, rows).data; } catch { px = null; }
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
          const k = (y * cols + x) * 4; if (px && px[k + 3] < 80) continue;
          const bx = box.x + (x + .5) * L.pw / cols, by = box.y + (y + .5) * L.ph / rows, dx = bx - L.cx, dy = by - L.cy;
          const col = px ? (Math.random() < .5 ? `rgb(${px[k]},${px[k + 1]},${px[k + 2]})` : `rgb(${80 + px[k] * .3},${200 + px[k + 1] * .2},210)`) : (Math.random() < .3 ? '#fff' : CY);
          W.bits.push({ x: bx, y: by, vx: dx * .025 + (Math.random() - .5) * 3, vy: dy * .025 + (Math.random() - .5) * 3, out: 6 + Math.random() * 10, life: 0, s: L.pw / cols * .55, c: col });
        }
      }
      W.core.a = 1; W.core.r = 4; W.core.color = CY; W.packAlpha = 0;
      await ctx.wait(S.reduced ? 150 : 620); W.shake = 10; vib(30); wave(L.cx, L.cy, CY, L.R * 2.4); sparks(L.cx, L.cy, CY, 30, 1.2, 0);
      await ctx.wait(S.reduced ? 100 : 500); W.bits.length = 0; if (W.core.r < L.R * .12) W.core.r = L.R * .14;
    }
    async function signal(ctx, c, i) {
      const R = W.ring, rk = c.rank, n = cards.length;
      readout(n > 1 ? `DECODING ${UNIT} ${i + 1} / ${n}` : 'DECODING');
      Object.assign(R, { a: 0, scale: .6, locked: 0, final: null, flicker: -1, shatter: 0, seekOn: true, seek: -Math.PI / 2 });
      ctx.tween(R, 'a', 1, 300, easeOut); ctx.tween(R, 'scale', 1, 500, easeOut);
      tierlab.style.top = (L.cy + L.R + Math.max(18, L.R * .16)) + 'px'; tierlab.style.setProperty('--tc', '#8fa9ae'); tierTxt.textContent = '······'; tierlab.classList.add('on');
      if (!S.reduced) { sfx.search(.55); await ctx.tween(R, 'seek', R.seek + Math.PI * 3, 620, easeOut); }
      const segA = k => -Math.PI / 2 + k * (Math.PI * 2 / 5) + Math.PI / 5;
      for (let k = 0; k <= rk; k++) {
        let target = segA(k); while (target < R.seek) target += Math.PI * 2; if (target - R.seek > Math.PI * 1.2) target -= Math.PI * 2;
        await ctx.tween(R, 'seek', Math.max(target, R.seek), k < 2 ? 220 : 300 + k * 110, easeIO);
        R.locked = k + 1; const col = tc(TIERS[k]); W.core.color = col; sfx.lock(k); vib(12 + k * 10);
        tierlab.style.setProperty('--tc', col); scramble(tierTxt, TIERS[k].toUpperCase(), 220);
        sparks(L.cx + Math.cos(R.seek) * L.R, L.cy + Math.sin(R.seek) * L.R, col, 8 + k * 6, .8, 0);
        if (k >= 2) W.core.r *= 1.1;
        if (k >= 3) { ctx.tween(W, 'dim', 1, 400); wave(L.cx, L.cy, col, L.R * 2); W.shake = 4 + k * 2; }
        await ctx.wait(k >= 2 ? 240 : 120);
      }
      if (rk >= 1 && rk < 4 && !S.reduced) {
        let target = segA(rk + 1); while (target < R.seek) target += Math.PI * 2;
        await ctx.tween(R, 'seek', target - .22, 700, easeOut); R.flicker = rk + 1; await ctx.wait(480); R.flicker = -1; sfx.miss(); vib(8); ro.textContent = 'SIGNAL CAPPED';
        await ctx.tween(R, 'seek', target - .7, 260, easeOut);
      }
      if (isSlab(c) && !S.reduced) { // Graded slab tease (Trevor, Dec 14 2026: "a special effect in the animation when you pull a slab")
        const pc = '#eafcff';
        // Glitch build-up (Trevor, Dec 17 2026: the slab reveal "should seem to glitch out more, to build anticipation and
        // reveal that it is a graded slab"): the signal breaks up in faster and faster hits (stage jitter, colour flips,
        // corrupted readout), cuts to black for a beat, then the slab is named. Canvas + transform/opacity only.
        stage.classList.add('cbd-glitching'); ctx.tween(W, 'dim', 1, 260);
        const bad = ['SIGNAL UNSTABLE', 'UNKNOWN OBJECT', 'ERR // CASE DETECTED', 'SIGNAL CORRUPTED', 'RE-SCANNING'];
        const gaps = [300, 240, 190, 150, 115, 90, 70, 60];
        for (let b = 0; b < gaps.length; b++) {
          if (b % 2 === 0) readout(bad[(b / 2) % bad.length]);
          tierlab.style.setProperty('--tc', b % 2 ? '#ff4fd8' : pc); scramble(tierTxt, '#?%·#@!'.slice(0, 4 + (b % 4)), 120);
          W.core.color = b % 3 === 0 ? '#ffffff' : b % 3 === 1 ? '#ff4fd8' : CY; R.flicker = b % 2 ? Math.min(4, rk + 1) : -1;
          stage.classList.toggle('cbd-glitch-hit', true); sfx.glitch(); vib(10 + b * 4); W.shake = 3 + b;
          if (b % 3 === 2) sparks(L.cx, L.cy, b % 2 ? '#ff4fd8' : pc, 8 + b * 2, .7, 0);
          await ctx.wait(Math.round(gaps[b] * .45)); stage.classList.remove('cbd-glitch-hit'); await ctx.wait(Math.round(gaps[b] * .55));
        }
        R.flicker = -1; stage.classList.remove('cbd-glitching'); stage.classList.add('cbd-blackout'); W.core.color = '#ffffff'; ro.textContent = ''; tierTxt.textContent = '';
        await ctx.wait(380); stage.classList.remove('cbd-blackout');
        readout('GRADED SLAB DETECTED'); stage.classList.add('cbd-slabfx');
        tierlab.style.setProperty('--tc', pc); scramble(tierTxt, 'GRADED SLAB', 300);
        for (let b = 0; b < 3; b++) { const bc = b % 2 ? CY : pc; W.core.color = bc; wave(L.cx, L.cy, bc, L.R * (1.5 + b * .5)); sparks(L.cx, L.cy, pc, 16 + b * 14, .8 + b * .3, 0); sfx.lock(Math.min(4, 2 + b)); vib(18 + b * 12); W.shake = 3 + b * 3; await ctx.wait(440 - b * 80); }
        stage.classList.remove('cbd-slabfx'); const tcol = tc(TIERS[Math.min(rk, 4)]); W.core.color = tcol; tierlab.style.setProperty('--tc', tcol); tierTxt.textContent = TIERS[Math.min(rk, 4)].toUpperCase();
      }
      if (c.mythic) { // Mythic surge: the Legendary lock breaks open into the Mythic color
        // Overload tease (Trevor, Dec 10 2026: "we didn't update the animation for cards to have another tier"): after the
        // Legendary lock the ring overloads. The stage goes dark and pink heartbeats build before it breaks through.
        if (!S.reduced) {
          const mc0 = tc('Mythic'); readout('SIGNAL OVERLOAD'); ctx.tween(W, 'dim', 1, 300); stage.classList.add('cbd-overload');
          for (let b = 0; b < 3; b++) { R.flicker = -1; W.core.color = b % 2 ? tc('Legendary') : mc0; wave(L.cx, L.cy, mc0, L.R * (1.4 + b * .5)); sparks(L.cx, L.cy, mc0, 10 + b * 10, .7 + b * .2, 0); sfx.beat(b); vib(20 + b * 15); W.shake = 3 + b * 3; await ctx.wait(520 - b * 110); }
          stage.classList.remove('cbd-overload', 'cbd-slabfx');
        }
        await ctx.wait(S.reduced ? 80 : 160); const mc = tc('Mythic'); W.core.color = mc; R.locked = 5; R.final = mc;
        tierlab.style.setProperty('--tc', mc); scramble(tierTxt, 'MYTHIC', 320); sfx.lock(4); vib([30, 30, 60, 30, 90]);
        if (!S.reduced) { wave(L.cx, L.cy, mc, L.R * 2.6); sparks(L.cx, L.cy, mc, 60, 1.4, 0); W.shake = 20; await ctx.wait(380); wave(L.cx, L.cy, '#fff', L.R * 3); sparks(L.cx, L.cy, mc, 50, 1.8, 0); await ctx.wait(320); }
      }
      R.seekOn = false; R.final = tc(c.tier || 'Common');
      if (rk === 4) { readout(c.mythic ? 'MYTHIC SIGNAL' : 'LEGENDARY SIGNAL'); W.beamColor = R.final; ctx.tween(W, 'beams', 1, 500); W.shake = 16; vib([40, 30, 80]); wave(L.cx, L.cy, '#fff'); await ctx.wait(300); await ctx.tween(R, 'shatter', 1.4, 600, easeOut); R.a = 0; }
      else { await ctx.wait(260); await ctx.tween(R, 'scale', .15, 320, k => k * k); R.a = 0; }
      W.core.r *= 1.6; await ctx.wait(80); W.core.a = 0; wave(L.cx, L.cy, '#fff', L.ch); tierlab.classList.remove('on');
    }
    function bitsChip(cls) { return '<span class="' + cls + '">' + (BITS_ICON ? '<img alt="Cardbits" src="' + esc(BITS_ICON) + '">' : '<small>Cardbits</small>') + '<em>0</em></span>'; }
    // Animated count-up with coin ticks; ends with a tier-colored pop.
    function countUp(node, from, to, ms, rank = 0, quiet = false) {
      const em = node.querySelector('em') || node;
      if (S.reduced || ms <= 0) { em.textContent = fmtBits(to); node.classList.add('pop'); return Promise.resolve(); }
      node.classList.remove('pop'); node.classList.add('counting');
      return new Promise(res => {
        const t0 = performance.now(); let lastTick = 0, i = 0;
        const f = now => {
          if (S.destroyed || !node.isConnected) return res();
          const k = clamp((now - t0) / ms); em.textContent = fmtBits(lerp(from, to, easeOut(k)));
          if (!quiet && now - lastTick > 75 && k < 1) { lastTick = now; sfx.coin(Math.min(12, i++)); }
          if (k < 1) requestAnimationFrame(f);
          else { node.classList.remove('counting'); void node.offsetWidth; node.classList.add('pop'); if (!quiet) sfx.tick(rank); res(); }
        };
        requestAnimationFrame(f);
      });
    }
    function cardNode(c, flash) {
      const n = document.createElement('div'), slab = isSlab(c);
      n.className = 'cbd-card r' + c.rank + (slab ? ' is-slab' : c.kind === 'sealed' ? ' is-sealed' : ''); n.style.setProperty('--tc', tc(c.tier || 'Common'));
      n.innerHTML = (slab ? slabFace(c) : '<div class="cbd-face">' + (c.image ? '<img alt="' + esc(c.name) + '" src="' + esc(c.image) + '">' : '<span class="cbd-noimg">' + esc(c.name) + '</span>') + '<i class="cbd-sheen"></i></div>') + (flash ? '<div class="cbd-flash"></div>' : '') +
        '<div class="cbd-tag"><span class="cbd-tagrow"><span class="cbd-pill"></span>' + (bitsOf(c) ? bitsChip('cbd-bits') : '') + '</span><b></b></div>';
      place(n); stage.append(n); if (slab) slabSpin(n); return n;
    }
    // Slab Pack (Trevor, Dec 8 2026): a pulled graded slab spins in 3D. With a rendered 360° turntable (the Blender
    // video from the slab render queue) the video plays, masked into the stage; until one exists, or if it can't play,
    // a live 3D slab built from the slab's own front and back photos spins instead. Both first whip around
    // (1.5 turns, slowing down) and then keep turning slowly like a turntable. Reduce Motion shows the front, still.
    // Looks only: the slab, its tier and its value are the stored result passed in.
    function slabFace(c) {
      if (SLAB_LITE) { // phones (Trevor, Dec 17 2026: "it needs to just be the image of the slab for the reveal"): the render's
        // front still, no spin and no video; the slab's own photo only when there is no render
        const f = safeUrl(c.image) || safeUrl(c.photos?.[0]);
        return '<div class="cbd-face cbd-slab is-lite is-still">' + (f ? '<img class="cbd-slab-still" alt="' + esc(slabLabel(c)) + '" src="' + esc(f) + '" decoding="sync">' : '<span class="cbd-noimg">' + esc(c.name) + '</span>') + '</div>';
      }
      const front = safeUrl(c.photos?.[0]) || c.image, back = safeUrl(c.photos?.[1]) || front;
      // Free-floating (Dec 8 2026): the transparent WebM where the browser plays VP9 alpha (not Safari), else the MP4.
      // Dec 8 2026 later: the stacked-alpha MP4 drawn through WebGL (cardbit-site-alphavid.js) is transparent in every
      // browser incl. iPhone and lighter to decode; the WebM / dark MP4 are the fallbacks.
      const alpha = slabAlpha(c), still = safeUrl(c.spin?.poster);
      const vid = alpha || (alphaVideo() && safeUrl(c.spin?.webm)) || safeUrl(c.spin?.video), poster = alpha ? '' : still;
      // alpha: src only once the prefetched file is in memory (slabSpin sets it); the poster still covers the wait
      const ready = alpha ? slabFiles.get(alpha)?.blob || '' : vid;
      const side = (cls, src, alt) => '<div class="cbd-slab-side ' + cls + '">' + (src ? '<img alt="' + esc(alt) + '" src="' + esc(src) + '">' : '<span class="cbd-noimg">' + esc(c.name) + '</span>') + '</div>';
      return '<div class="cbd-face cbd-slab">' +
        (vid && !S.reduced ? (alpha && still ? '<img class="cbd-slab-poster" alt="" aria-hidden="true" src="' + esc(still) + '">' : '') +
          '<video class="cbd-slab-vid" muted playsinline loop preload="auto" aria-hidden="true"' + (alpha ? ' data-alpha data-src="' + esc(alpha) + '"' : '') + (poster ? ' poster="' + esc(poster) + '"' : '') + (ready ? ' src="' + esc(ready) + '"' : '') + '></video>' : '') +
        '<div class="cbd-slab3d">' + side('cbd-slab-front', front, slabLabel(c)) + side('cbd-slab-back', back, '') +
        '<i class="cbd-slab-edge"></i><i class="cbd-slab-edge cbd-slab-edge-r"></i><i class="cbd-slab-edge cbd-slab-edge-t"></i><i class="cbd-slab-edge cbd-slab-edge-b"></i><i class="cbd-sheen"></i></div></div>';
    }
    function alphaVideo() {
      const ua = navigator.userAgent;
      if (/^((?!chrome|android|crios|fxios|edg).)*safari/i.test(ua) || /iP(hone|ad|od)/.test(ua)) return false;
      try { return !!document.createElement('video').canPlayType('video/webm; codecs="vp9"'); } catch { return false; }
    }
    function slabSpin(n) {
      if (S.reduced) { n.classList.add('slab-still'); return; }
      const v = n.querySelector('video.cbd-slab-vid');
      let cur = v; // the video playing (the warmed one once swapped in)
      // Hover (Trevor, Dec 8 2026): the slab quickly turns back to its front and holds there until the pointer leaves.
      let held = false;
      on(n, 'pointerenter', () => { held = true; if (cur && n.classList.contains('vid-on')) spinToFront(cur, () => held); else n.classList.add('slab-front'); });
      on(n, 'pointerleave', () => { held = false; n.classList.remove('slab-front'); if (cur && n.classList.contains('vid-on')) { cur.loop = true; try { cur.playbackRate = 1; } catch {} const p = cur.play(); if (p && p.catch) p.catch(() => {}); } });
      if (!v) return;
      // The render shows from the first frame (its poster is the render's front), so the photo slab never flashes first.
      n.classList.add('vid-on');
      // warmed off screen during the opening: swap it in (same canvas, decoder already running, first frame drawn)
      const warm = v.dataset.src ? slabWarm.get(v.dataset.src) : null;
      if (warm && !warm.used && warm.v.readyState >= 2) {
        warm.used = true;
        const face = v.parentElement, holder = warm.v.parentElement;
        v.dataset.alphaOn = '1'; v.replaceWith(warm.v); warm.v.after(warm.cv); holder?.remove();
        face?.classList.add('is-alpha-live');
        cur = warm.v;
        return slabSpinVideo(n, warm.v, () => held);
      }
      return slabSpinVideo(n, v, () => held);
    }
    function slabSpinVideo(n, v, isHeld) {
      const fail = () => { n.classList.remove('vid-on'); v.remove(); n.querySelector('.cbd-slab-poster')?.remove(); };
      // The video whips round too: it starts fast and slows to normal speed. Only from memory (a blob): speeding up a
      // video that is still streaming made it stall and stutter (Dec 9 2026), so a streamed one just plays at 1x.
      on(v, 'playing', () => {
        if (isHeld() || !/^blob:/.test(v.currentSrc || v.src)) return;
        // 3x, not 6x: faster playback made the decoder drop frames (stutter, Trevor Dec 8 2026)
        try { v.playbackRate = 3; } catch {}
        // rate steps of .25 rather than a new rate every frame: each change makes the decoder resync (stutter on iPhone)
        const t0 = performance.now(); let last = 3; const f = now => { if (S.destroyed || !v.isConnected || isHeld()) return; const k = clamp((now - t0) / 1600), r = Math.round(lerp(3, 1, easeOut(k)) * 4) / 4; if (r !== last) { last = r; try { v.playbackRate = r; } catch {} } if (k < 1) requestAnimationFrame(f); };
        requestAnimationFrame(f);
      }, { once: true });
      on(v, 'error', fail, { once: true });
      const go = () => { if (S.destroyed || !v.isConnected) return; const p = v.play(); if (p && p.catch) p.catch(fail); };
      if (v.getAttribute('src')) return go();
      // still downloading: wait for it (at most 6 s), then play from memory, or stream it if the download failed
      const e = slabFile(v.dataset.src);
      let done = false;
      const use = u => { if (done) return; done = true; v.src = u || v.dataset.src; go(); };
      e.p.then(use); setTimeout(() => use(e.blob), 6000);
    }
    // Plays the turntable forward fast to the end of the turn (the front) and stops on the front frame.
    function spinToFront(v, still) {
      const d = v.duration;
      if (!isFinite(d) || d <= 0) return;
      v.loop = false;
      try { v.playbackRate = clamp((d - v.currentTime) / .6, 1, 5); } catch {}
      const p = v.play(); if (p && p.catch) p.catch(() => {});
      const f = () => {
        if (S.destroyed || !v.isConnected || !still()) return;
        if (v.ended || v.currentTime >= d - .05) { v.pause(); try { v.currentTime = 0; } catch {} return; }
        requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    }
    async function print(ctx, c) {
      const rk = c.rank, col = tc(c.tier || 'Common'); readout('PRINTING'); W.slab = isSlab(c);
      W.raster = { im: (await sealedFrame(c)) || upright(await loadImg(c.image)), line: 0, color: col, glitch: 0 }; const R = W.raster; const dur = c.mythic ? 1900 : [560, 680, 820, 1150, 1550][rk]; sfx.print(dur / 1000, rk);
      const lineFx = setInterval(() => { if (!S.reduced && W.raster) sparks(L.cx - L.cw / 2 + Math.random() * L.cw, L.cy - L.ch / 2 + L.ch * R.line, col, 2, .5, .02); }, 40);
      try {
        if (isSlab(c) && !S.reduced) { // slab prints in stutters (Dec 17 2026): it keeps glitching back before it settles
          const stops = [[.22, .16], [.47, .38], [.7, .6], [.88, .8]], seg = Math.max(220, dur * .22);
          for (const [to, back] of stops) { await ctx.tween(R, 'line', to, seg, k => k); R.glitch = 1; sfx.glitch(); W.shake = 6; vib(14); await ctx.wait(120); R.line = back; R.glitch = 0; await ctx.wait(60); }
          await ctx.tween(R, 'line', 1, seg * .8, k => k);
        } else if (rk >= 3) { await ctx.tween(R, 'line', .42, dur * .4, k => k); R.glitch = 1; sfx.glitch(); W.shake = 5; await ctx.wait(110); R.line = .34; R.glitch = 0; await ctx.tween(R, 'line', .72, dur * .3, k => k); R.glitch = 1; sfx.glitch(); await ctx.wait(90); R.glitch = 0; await ctx.tween(R, 'line', 1, dur * .3, k => k); }
        else await ctx.tween(R, 'line', 1, dur, k => k);
      } finally { clearInterval(lineFx); }
      const n = cardNode(c, true); W.raster = null;
      if (c.mythic) { n.classList.add('is-mythic'); if (!S.reduced) { const fl = document.createElement('div'); fl.className = 'cbd-mflash'; fl.setAttribute('aria-hidden', 'true'); stage.append(fl); fl.addEventListener('animationend', () => fl.remove(), { once: true }); setTimeout(() => fl.remove(), 2000); } sfx.mythic(); }
      scramble(n.querySelector('.cbd-pill'), (c.tier || '').toUpperCase(), 360); scramble(n.querySelector('b'), (isSlab(c) ? slabLabel(c) : c.name) || 'Card', 520);
      revealBurst(rk); sfx.stinger(rk); if (c.mythic && !S.reduced) { sparks(L.cx, L.cy, '#ffffff', 90, 2.1); setTimeout(() => { if (!S.destroyed) { wave(L.cx, L.cy, col, L.ch * 1.8); sparks(L.cx, L.cy, col, 120, 2); } }, 260); } sparks(L.cx, L.cy, col, [8, 18, 36, 70, 130][rk], [.6, .8, 1, 1.3, 1.7][rk]); if (rk >= 2) wave(L.cx, L.cy, col, L.ch * 1.3);
      const slabPull = isSlab(c); if (slabPull && !S.reduced) { const fl = document.createElement('div'); fl.className = 'cbd-slabflash'; fl.setAttribute('aria-hidden', 'true'); stage.append(fl); setTimeout(() => fl.remove(), 1600); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([dx, dy], q) => setTimeout(() => { if (!S.destroyed) sparks(L.cx + dx * L.cw * .46, L.cy + dy * L.ch * .46, '#ffffff', 16, .9, 0); }, 260 + q * 140)); }
      // Dec 17 2026 (Trevor: the "Graded Slab" text at the end "doesn't look good and blocks other stuff"): a slab gets no
      // "… SLAB" banner; the reveal itself says it. Epic+ slabs get the same banner as cards.
      if (slabPull && rk < 3) vib(60);
      else if (rk >= 3) { vib(rk === 4 ? [60, 40, 120] : 60); const bt = /* Box Hunt (Dec 15 2026): a whole booster box says so */ (c.kind === 'sealed' && /booster box|elite trainer box|ultra[\s-]*premium/i.test((c.sealedType || '') + ' ' + (c.name || '')) && rk >= 3) ? (c.mythic ? 'MYTHIC BOX' : rk === 4 ? 'LEGENDARY BOX' : 'EPIC BOX') : rk === 4 ? (c.mythic ? 'MYTHIC PULL' : 'LEGENDARY PULL') : 'EPIC PULL'; banner.style.setProperty('--tc', col); banner.style.setProperty('--chars', bt.length); banner.className = 'cbd-banner' + (c.mythic ? ' is-mythic' : '') + (slabPull ? ' is-slab' : ''); banner.textContent = bt; void banner.offsetWidth; banner.classList.add('on'); scramble(banner, bt, 480); }
      readout((c.tier || 'CARD').toUpperCase() + ' · DECODED');
      const chip = n.querySelector('.cbd-bits');
      if (chip) setTimeout(() => { if (S.destroyed || !chip.isConnected) return; chip.classList.add('on'); countUp(chip, 0, bitsOf(c), [520, 650, 800, 1100, 1400][rk], rk).then(() => { if (!S.reduced && chip.isConnected) { const p = center(chip); sparks(p.x, p.y, col, [6, 8, 12, 20, 32][rk], .6, .02); } }); }, S.reduced ? 0 : 420);
      return n;
    }
    async function toRow(ctx, n, i, c) {
      const s = rowEl.children[i]; if (!s) { n.remove(); return; }
      const a = center(n), b = center(s); n.style.transform = ''; sfx.whoosh();
      if (S.reduced) await n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).finished;
      else await n.animate([{ transform: 'none' }, { transform: `translate(${b.x - a.x}px,${b.y - a.y}px) scale(${b.h / a.h})`, opacity: .85 }], { duration: 400, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' }).finished;
      if (!ctx.alive()) throw ABORT;
      n.remove(); s.classList.remove('sleeved'); s.style.backgroundImage = ''; s.classList.add('filled'); s.style.setProperty('--tc', tc(c.tier || 'Common')); s.innerHTML = c.image ? '<img alt="" src="' + esc(c.image) + '">' : ''; sfx.tick(i);
    }
    async function reform(ctx) {
      readout('RE-SYNC'); W.core.a = 1; W.core.r = 3; W.core.color = CY;
      if (!S.reduced) for (let i = 0; i < 70; i++) { const a = Math.random() * Math.PI * 2, r = Math.max(Wd, Ht) * .6; W.flies.push({ sx: L.cx + Math.cos(a) * r, sy: L.cy + Math.sin(a) * r, tx: L.cx, ty: L.cy, dur: 26 + Math.random() * 10, delay: Math.random() * 8, curve: (Math.random() - .5) * 80, s: 3, c: i % 3 ? CY : '#fff', life: 0 }); }
      sfx.whoosh(); await ctx.tween(W.core, 'r', L.R * .14, 520, easeOut);
    }
    async function run(ctx) {
      // Booster Mystery Box (Trevor, Dec 9 2026): the box cinematic already revealed the five packs, so go straight to
      // the results instead of the card-by-card decode. The same for the five mixed items of a Madness Box (Dec 27 2026).
      if (boxed && (UNIT === 'PACK' || cards.length > 1)) { finish(false); return; }
      rowEl.replaceChildren(...cards.map(() => Object.assign(document.createElement('div'), { className: 'cbd-slot' })));
      sleeveSlots(); await bay(ctx); await scanAndCompress(ctx);
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        if (i > 0) { setHint(`<i>Tap</i> to Decode · ${i + 1} of ${cards.length}`); await ctx.tap(); setHint(''); await reform(ctx); }
        await signal(ctx, c, i); const n = await print(ctx, c);
        await ctx.wait(c.mythic ? 2400 : c.rank >= 3 ? 1500 : 650);
        setHint(i < cards.length - 1 ? '<i>Tap</i> for Next ' + Unit : '<i>Tap</i> for Results'); await ctx.tap(); setHint('');
        ctx.tween(W, 'dim', 0, 400).catch(() => {}); ctx.tween(W, 'beams', 0, 400).catch(() => {});
        await toRow(ctx, n, i, c);
      }
      if (rec) { try { rec.onDone?.(); } catch { /* */ } return; }
      finish(false);
    }

    /* ---------- results ---------- */
    function finish(instant) {
      if (done || S.destroyed) return; done = true; RUN++; tapRes = null; holdAction = null; stage.classList.remove('cbd-overload', 'cbd-slabfx');
      sfx.musicOff(); npEl?.remove(); Object.assign(W, { dim: 0, beams: 0, raster: null, packAlpha: 0, scanOn: false }); W.core.a = 0; W.ring.a = 0; W.bits.length = 0;
      stage.querySelectorAll('.cbd-card,.cbd-hold').forEach(n => n.remove()); tierlab.classList.remove('on'); setHint(''); rowEl.replaceChildren(); ro.textContent = '';
      skipBtn.hidden = true; if (skipAllBtn) skipAllBtn.hidden = true;
      let paintTen = null, tenTick = 0; // "Your First $10" below: half of a card sold here waits for the first top-up
      const sb = !quiet && options.sellBack && typeof options.sellBack.offer === 'function' ? options.sellBack : null;
      const box = document.createElement('div'); box.className = 'cbd-summary';
      // The free Welcome Pack's results (Dec 24 2026, first-visit.ts): one card stands large beside its details, the tour starts from
      // here.
      const hero = free && cards.length === 1;
      box.classList.toggle('cbd-free', free); box.classList.toggle('cbd-hero', hero);
      const total = cards.reduce((a, c) => a + bitsOf(c), 0);
      box.innerHTML = '<h2>' + (replay ? esc(String(replay.by || 'Their')) + '’s ' : 'Your ') + esc(name) + ' Pulls</h2><div class="cbd-pulls"></div>' + (total ? '<div class="cbd-total"><span>Total Cardbit Value</span>' + bitsChip('cbd-bits cbd-sum') + '</div>' : '') + '<div class="cbd-rewards"></div><div class="cbd-acts"></div>';
      if (hero) box.querySelector('h2').textContent = 'Your ' + name.replace(/ Edition$/, ' Pack') + ' Pull';
      stage.append(box); void box.offsetWidth; box.classList.add('on');
      const pulls = box.querySelector('.cbd-pulls');
      // Mythic pulls show first (Dec 10 2026); everything else keeps its pull order.
      const order = cards.map((c, i) => i).sort((a, b) => (cards[b].mythic ? 1 : 0) - (cards[a].mythic ? 1 : 0) || a - b);
      order.forEach((i, pos) => {
        const c = cards[i];
        const b = document.createElement('button'); b.type = 'button'; b.className = 'cbd-pull' + (c.kind === 'sealed' ? ' is-sealed' + (/booster box|elite trainer box|ultra[\s-]*premium/i.test((c.sealedType || '') + ' ' + (c.name || '')) ? ' is-box' : '') : '') + (isSlab(c) ? ' is-slab' : '') + (c.mythic ? ' is-mythic' : ''); b.style.setProperty('--tc', tc(c.tier || 'Common'));
        const v = bitsOf(c);
        // A slab's picture sits in its own slab-shaped box, so the platinum edge follows the slab (cardbit-polish.css).
        const pic = c.image ? '<img alt="" src="' + esc(c.image) + '">' : '<span class="cbd-noimg"></span>';
        b.innerHTML = (c.image && isSlab(c) ? '<span class="cbd-slabpic">' + pic + '</span>' : pic) + condTag(c) + (v ? '<i class="cbd-pv">' + (BITS_ICON ? '<img alt="" src="' + esc(BITS_ICON) + '">' : '') + fmtBits(v) + '</i>' : '') + '<span><b>' + (c.mythic ? '<img class="cbd-gem" alt="" src="/site/img/tiers/mythic-v1.webp" width="14" height="14">' : '') + esc(c.tier || '') + '</b>' + esc(shortName(c)) + '</span>';
        b.setAttribute('aria-label', [c.name, c.condition, c.tier, v ? fmtBits(v) + ' Cardbits' : ''].filter(Boolean).join(', '));
        if (options.onInspect) on(b, 'click', () => options.onInspect(c)); else b.disabled = true;
        if (sb) {
          // Instant Sell Back (Trevor, Nov 30): a small button under each pulled card; the label tracks the server state.
          const cell = document.createElement('div'); cell.className = 'cbd-cell' + (c.mythic ? ' is-mythic' : ''); cell.style.setProperty('--tc', tc(c.tier || 'Common')); cell.append(b);
          const s = document.createElement('button'); s.type = 'button'; s.className = 'cbd-sell'; s.dataset.idx = String(i);
          on(s, 'click', () => sb.sell(c)); cell.append(s); pulls.append(cell);
          if (instant || S.reduced) cell.classList.add('in'); else setTimeout(() => { if (!S.destroyed) cell.classList.add('in'); }, 120 + pos * 110);
        } else
        pulls.append(b);
        if (instant || S.reduced) b.classList.add('in'); else setTimeout(() => { if (!S.destroyed) { b.classList.add('in'); sfx.tick(c.rank); } }, 120 + pos * 110);
      });
      // The total tallies up as the pulls land, then pops with a burst.
      const sum = box.querySelector('.cbd-sum');
      if (sum) {
        if (instant || S.reduced) { sum.querySelector('em').textContent = fmtBits(total); sum.classList.add('pop'); }
        else {
          const top = Math.max(0, ...cards.map(c => c.rank));
          setTimeout(() => { if (S.destroyed || !sum.isConnected) return; countUp(sum, 0, total, Math.min(2200, 700 + cards.length * 160), top).then(() => { if (S.destroyed || !sum.isConnected) return; const p = center(sum); sparks(p.x, p.y, cards.some(c => c.mythic) ? tc('Mythic') : tc(TIERS[top] || 'Common'), 34, 1, .02); sfx.stinger(Math.min(2, top)); }); }, 160 + cards.length * 110);
        }
      }
      // Reward unlock toasts (Dec 4 2026): a real rip that isn't followed by more packs asks what it unlocked.
      if (!quiet && !seqMore) { try { window.dispatchEvent(new CustomEvent('cardbit:opening-done')); } catch {} }
      // Server-side XP and Sparks for this opening (the site's own component).
      let rewards = null; try { rewards = options.onSpread?.() || null; } catch { rewards = null; }
      if (rewards) {
        box.querySelector('.cbd-rewards').append(rewards);
        const sp = rewards.querySelector?.('.cbpr-sparks:not(.is-none)');
        if (sp && !instant && !S.reduced) setTimeout(() => { if (S.destroyed) return; const p = center(sp); sparks(p.x - p.w / 3, p.y, '#ffb65c', 40, 1.1, .03); for (let i = 0; i < 8; i++) setTimeout(() => sfx.spark(i), i * 70); }, 1700);
      }
      if (sb) {
        // Sell All + a status line, between the total and the rewards.
        const row = document.createElement('div'); row.className = 'cbd-sellrow';
        const all = document.createElement('button'); all.type = 'button'; all.className = 'cbd-btn cbd-sellall';
        on(all, 'click', () => sb.sellAll());
        const note = document.createElement('p'); note.className = 'cbd-sellnote'; note.setAttribute('role', 'status'); note.setAttribute('aria-live', 'polite');
        row.append(all, note);
        box.querySelector('.cbd-rewards').before(row);
        const icon = BITS_ICON ? '<img alt="" src="' + esc(BITS_ICON) + '">' : '';
        const paint = msg => {
          if (S.destroyed || !box.isConnected) return;
          box.querySelectorAll('.cbd-sell').forEach(btn => {
            const c = cards[Number(btn.dataset.idx)]; const o = sb.offer(c);
            btn.classList.remove('is-sold', 'is-off');
            if (o.status === 'sellable') { btn.disabled = false; btn.innerHTML = '<span>' + (cards.length === 1 ? 'Sell Back' : 'Sell') + '</span> <b class="cbd-sell-amt">' + icon + fmtBits(o.amount) + '</b>'; btn.setAttribute('aria-label', 'Sell Back ' + (c.name || 'Card') + ' for ' + fmtBits(o.amount) + ' Cardbits'); }
            else { btn.disabled = true; btn.classList.add(o.status === 'sold' ? 'is-sold' : 'is-off'); btn.textContent = o.status === 'sold' ? 'Sold Back' : o.status === 'shipping' ? 'Shipping' : o.status === 'no-offer' ? 'No Offer' : 'Unavailable'; btn.removeAttribute('aria-label'); }
          });
          const n = sb.sellableCount(), tot = sb.sellableTotal();
          all.hidden = n < 2;
          all.innerHTML = 'Sell All ' + n + ' <span class="cbd-price">' + icon + fmtBits(tot) + '</span>';
          all.setAttribute('aria-label', 'Sell All ' + n + ' Cards for ' + fmtBits(tot) + ' Cardbits');
          if (msg != null) note.textContent = msg;
          paintTen?.();
        };
        sb.onChange?.(paint); paint('');
      }
      const acts = box.querySelector('.cbd-acts');
      const primary = document.createElement('button'); primary.type = 'button'; primary.className = 'cbd-btn cbd-primary'; primary.textContent = options.finishLabel || 'View Vault';
      // Short label everywhere (Trevor, Dec 11 2026: "Change the vault button to just View Vault"); the long one stays for screen readers.
      if (/in My Vault$/.test(primary.textContent)) { primary.setAttribute('aria-label', primary.textContent); primary.textContent = 'View Vault'; }
      on(primary, 'click', () => options.onFinish?.()); acts.append(primary);
      if (options.onShare) {
        // Shared Hit (Trevor, Dec 12 2026, replaces the Dec 7 Epic/Legendary rule): the Share button lights up when the
        // opening holds a Rare-or-better card worth 2,000+ Cardbits. The server decides (/api/share-hit), so the
        // highlight and the 200 Bonus Cardbits reward always agree; until it answers the button is a plain Share.
        const sh = document.createElement('button'); sh.type = 'button'; sh.className = 'cbd-btn'; sh.textContent = 'Share';
        on(sh, 'click', () => options.onShare()); acts.append(sh);
        if (!sample && options.shareOpening && window.CardbitSiteSession?.signedIn !== false) {
          fetch('/api/share-hit?opening=' + encodeURIComponent(options.shareOpening), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
            .then(r => r.ok ? r.json() : null).then(v => {
              if (!v || !v.hit || S.destroyed || !sh.isConnected) return;
              sh.classList.add('cbd-share-hit');
              const pays = v.eligible && v.status !== 'paid' && Number(v.bits) > 0;
              sh.innerHTML = '<span class="cbd-share-lbl">Share<span class="cbd-share-long"> Your Hit</span></span>' + (pays ? '<span class="cbd-price">+' + (BITS_ICON ? '<img alt="" src="' + esc(BITS_ICON) + '">' : '') + fmtBits(v.bits) + '</span>' : '');
              sh.setAttribute('aria-label', pays ? 'Share Your Hit and Earn ' + fmtBits(v.bits) + ' Bonus Cardbits' : 'Share Your Hit');
            }).catch(() => {});
        }
      }
      // Add to Binder (Dec 12 2026): one button for the whole pull (real packs only); the sheet picks the binder.
      const bindIds = sample || !window.CardbitBinders || !window.CardbitSiteSession?.signedIn ? [] : cards.filter(c => c.kind !== 'sealed' && c.copyId && !/^sample-/.test(String(c.copyId))).map(c => String(c.copyId));
      if (bindIds.length) {
        // A small pill right under the pulls (Trevor: no extra clutter), not another button in the busy action row.
        const bb = document.createElement('button'); bb.type = 'button'; bb.className = 'cbd-btn cbd-mini cbd-binder'; bb.innerHTML = '<span aria-hidden="true">+</span> Add to Binder';
        bb.setAttribute('aria-label', bindIds.length === 1 ? 'Add ' + (cards.find(c => String(c.copyId) === bindIds[0])?.name || 'This Card') + ' to a Binder' : 'Add These ' + bindIds.length + ' Cards to a Binder');
        on(bb, 'click', () => window.CardbitBinders.add({ ids: bindIds.filter(id => { const c = cards.find(x => String(x.copyId) === id); return !sb || !c || sb.offer(c).status !== 'sold'; }), label: bindIds.length === 1 ? (cards.find(c => String(c.copyId) === bindIds[0])?.name || 'This Card') : 'Your ' + bindIds.length + ' Cards' }));
        const row = document.createElement('div'); row.className = 'cbd-binderrow'; row.append(bb); pulls.after(row);
      }
      // Watch Again sits top right of the stage where Skip was (Trevor, Dec 11 2026), not in the bottom button row.
      const again = document.createElement('button'); again.type = 'button'; again.className = 'cbd-btn cbd-mini cbd-replay'; again.textContent = 'Watch Again';
      on(again, 'click', () => { again.remove(); box.remove(); done = false; skipBtn.hidden = false; if (skipAllBtn) skipAllBtn.hidden = false; stageInView(); start(); });
      skipBtn.parentElement.querySelector('.cbd-replay')?.remove(); skipBtn.after(again);
      if (seqMore) { const all = document.createElement('button'); all.type = 'button'; all.className = 'cbd-btn cbd-skipall'; all.textContent = 'Skip All'; all.setAttribute('aria-label', 'Skip the Rest and See All ' + Number(seq.total) + ' Packs'); on(all, 'click', () => seq.onSkipAll()); acts.insertBefore(all, primary.nextSibling); }
      // Open Another goes through the site's normal purchase confirmation. It doesn't change this opening: its cards were
      // already stored, and Watch Again only replays them. No demo button here (Trevor, Dec 11 2026: "Demo opening should
      // only exist on the pack page"); after a demo, "Open a Pack" leads with its price and goes to the pack page
      // (storefront nextOpening), never buying on one tap.
      const extra = [];
      let paidBtn = null;
      if (options.onOpenAnother) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'cbd-btn cbd-again cbd-primary';
        const price = Number(options.openAnotherBits) > 0 ? Number(options.openAnotherBits) : 0;
        const label = sample ? (boxed ? 'Open a Box' : 'Open a Pack') : 'Open Another';
        b.innerHTML = label + (price ? ' <span class="cbd-price">' + (BITS_ICON ? '<img alt="" src="' + esc(BITS_ICON) + '">' : '') + fmtBits(price) + '</span>' : '');
        b.setAttribute('aria-label', (sample ? 'Go to the Pack Page to Open a ' : 'Open Another ') + name + (price ? ' for ' + fmtBits(price) + ' Cardbits' : ''));
        on(b, 'click', () => options.onOpenAnother()); paidBtn = b;
      }
      // Out of Cardbits after a real opening (Trevor, Dec 5 2026): most new collectors open one pack with their free
      // Welcome Cardbits and stop. When the balance can't cover the next pack, "Buy Cardbits" leads and opens the Buy
      // Cardbits window with the smallest amount that covers it; Open Another steps down.
      let buyBtn = null;
      const nextPrice = Number(options.openAnotherBits) > 0 ? Number(options.openAnotherBits) : 0;
      const bal = Number(window.CardbitSiteSession?.bits);
      if (!quiet && paidBtn && nextPrice && Number.isFinite(bal) && bal < nextPrice && window.CardbitSiteAuth?.buy) {
        buyBtn = document.createElement('button'); buyBtn.type = 'button'; buyBtn.className = 'cbd-btn cbd-primary cbd-buy';
        buyBtn.innerHTML = 'Buy Cardbits <span class="cbd-price">From $10</span>';
        buyBtn.setAttribute('aria-label', 'Buy Cardbits to Open Another ' + name + '. You Need ' + fmtBits(nextPrice - bal) + ' More Cardbits.');
        on(buyBtn, 'click', () => window.CardbitSiteAuth.buy(undefined, { need: nextPrice - bal }));
        paidBtn.classList.remove('cbd-primary');
      }
      // Free-Cardbits nudge (Trevor, Dec 5 2026 night): most collectors open on free + Sell Back Cardbits and never see the
      // Buy window. Collectors who have never bought Cardbits (First Pack Guarantee status "on_buy") get a Buy Cardbits
      // button after every real opening, plus one line saying their first pack after buying is protected. It only opens
      // the normal Buy Cardbits window; nothing is charged or awarded here.
      let nudge = null, keep = null;
      const acct = (() => { try { return window.CardbitStoreContext?.state?.()?.account || null; } catch { return null; } })();
      const fp = acct?.firstPack;
      if (!quiet && acct && fp?.status === 'on_buy' && window.CardbitSiteAuth?.buy) {
        if (!buyBtn) {
          buyBtn = document.createElement('button'); buyBtn.type = 'button'; buyBtn.className = 'cbd-btn cbd-buy';
          buyBtn.innerHTML = 'Buy Cardbits <span class="cbd-price">From $10</span>';
          buyBtn.setAttribute('aria-label', 'Buy Cardbits. Your First Pack After Buying Is Protected.');
          on(buyBtn, 'click', () => window.CardbitSiteAuth.buy(undefined, nextPrice > 0 && Number.isFinite(bal) && bal < nextPrice ? { need: nextPrice - bal } : {}));
        }
        nudge = document.createElement('p'); nudge.className = 'cbd-nudge';
        const ft = acct.firstTopup, ends = ft && ft.endsAt ? Date.parse(ft.endsAt) : Infinity;
        const guarantee = 'Your First Pack After Buying Is Protected: Worth Less Than the Pack Price? We Add the Difference Back, Up to ' + fmtBits(Number(fp.capBits) || 1200) + ' Bonus Cardbits.';
        if (ft && ends > Date.now()) {
          // No endsAt = no deadline (Dec 6 2026): no countdown. No capBits = no cap.
          // First Top-Up Bonus (Dec 5 2026): +20% on the first purchase, with a live countdown.
          const left = () => { const m = Math.max(0, Math.floor((ends - Date.now()) / 60000)); return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m + 'm'; };
          nudge.classList.add('cbd-nudge-bonus');
          nudge.innerHTML = '<span class="cbd-nudge-top"><b>+' + Number(ft.pct) + '% Bonus Cardbits on Your First Top-Up</b> ' + (Number.isFinite(ends) ? '<span class="cbd-nudge-time">Ends in <i>' + left() + '</i></span>' : '') + '</span>' +
            '<span class="cbd-nudge-sub">$10 Gets ' + fmtBits(1000 + Math.min(Number(ft.capBits) || Infinity, Math.floor(1000 * Number(ft.pct) / 100))) + ' Cardbits. ' + guarantee + '</span>';
          const tick = Number.isFinite(ends) && setInterval(() => { if (!nudge?.isConnected || Date.now() >= ends) { clearInterval(tick); if (Date.now() >= ends) nudge?.remove(); return; } const i = nudge.querySelector('.cbd-nudge-time i'); if (i) i.textContent = left(); }, 30000);
          buyBtn.setAttribute('aria-label', 'Buy Cardbits. Plus ' + Number(ft.pct) + ' Percent Bonus Cardbits on Your First Top-Up.');
        } else nudge.innerHTML = '<b>First Pack Guarantee</b> ' + guarantee;
      }
      // After the free Welcome Pack (Trevor, Dec 8 2026): one clear offer instead of the general Buy Cardbits nudge.
      // Nothing is charged until the shopper pays in the window its button opens.
      let offer = null;
      const fb = (!quiet || (sample && /^(first|double|card|tour)$/.test(acct?.offerPreview || ''))) && options.firstBuy; // staff preview: after a Demo Opening
      if (fb?.two) {
        // New buyer offer (Trevor, Dec 23 2026): the first $10 covers two or more of this pack, every bonus and unlocked Cardbit counted.
        offer = document.createElement('div'); offer.className = 'cbd-offer cbd-offer-two';
        offer.innerHTML = '<span class="cbd-offer-pair">' + ('<img class="cbd-offer-pack" alt="" src="' + esc(fb.image) + '">').repeat(Math.min(3, fb.count)) + '</span>' +
          '<div class="cbd-offer-copy"><span class="cbd-offer-k">First Purchase Offer</span><b class="cbd-offer-t">Your First $10 Opens ' + esc(fb.word) + ' Packs</b>' +
          '<span class="cbd-offer-s">' + (Number(acct?.firstTopup?.signupBits) > 0 ? 'Your $10, Bonuses and ' + fmtBits(Number(acct.firstTopup.signupBits)) + ' Sign-Up Cardbits Add Up to ' : 'Your $10 and Bonuses Add Up to ') + fmtBits(fb.total) + ' Cardbits: ' + esc(fb.word) + ' ' + esc(fb.title) + ' Packs.</span></div>';
        const ob = document.createElement('button'); ob.type = 'button'; ob.className = 'cbd-btn cbd-primary cbd-offer-btn';
        ob.innerHTML = (fb.count === 2 ? 'Buy &amp; Open Both' : 'Buy &amp; Open All ' + esc(fb.word)) + ' <span class="cbd-price">$10</span>';
        ob.setAttribute('aria-label', 'Buy and Open ' + fb.word + ' ' + fb.title + ' Packs for $10');
        on(ob, 'click', () => fb.onBuy());
        offer.append(ob);
        nudge = null; buyBtn = null;
        if (fb.same) paidBtn = null; // the offer already opens it
        else if (paidBtn) { paidBtn.classList.remove('cbd-primary'); paidBtn.querySelector('.cbd-price')?.remove(); }
      } else if (fb?.ten) {
        // "Your First $10" (Trevor, Dec 24 2026, in place of "Your Next Pack"): all the Cardbits a first $10 adds, what they are made
        // of, and one button that opens the Buy window on $10. The tour, a card sold back here and the One-Hour Bonus change the sum.
        offer = document.createElement('div'); offer.className = 'cbd-offer cbd-offer-ten';
        const copy = document.createElement('div'); copy.className = 'cbd-offer-copy';
        const ob = document.createElement('button'); ob.type = 'button'; ob.className = 'cbd-btn cbd-primary cbd-offer-btn'; ob.textContent = 'Top Up $10';
        const parts = document.createElement('ul'); parts.className = 'cbd-ten-parts';
        const line = document.createElement('p'); line.className = 'cbd-offer-s';
        paintTen = () => {
          const t = window.CardbitSiteAuth?.firstTen?.();
          if (!t) { offer.remove(); return; }
          clearInterval(tenTick);
          // A limited-time bonus (First-Hour Double Cardbits, Dec 30 2026) says how long it has left, and the sum goes back when it ends.
          const left = () => { const s = Math.max(0, Math.floor((Date.parse(t.timed.endsAt) - Date.now()) / 1000)), h = Math.floor(s / 3600), two = n => String(n).padStart(2, '0'); return (h ? h + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60); };
          copy.innerHTML = '<span class="cbd-offer-k">' + (t.timed ? esc(t.timed.name) + ' <span class="cbd-ten-in">Ends in </span><b class="cbd-ten-clock" role="timer">' + left() + '</b>' : 'Your First $10 Gets You') + '</span><b class="cbd-offer-t">' + (BITS_ICON ? '<img alt="" src="' + esc(BITS_ICON) + '">' : '') + fmtBits(t.total) + ' <span>Cardbits</span></b>';
          parts.innerHTML = t.parts.map((x, i) => '<li class="is-' + x.key + '"><b>' + (i ? '+' : '') + fmtBits(x.bits) + '</b> <span>' + esc(x.label) + '</span></li>').join('');
          line.hidden = !t.opens; line.textContent = t.opens ? 'Half of New Collectors Open ' + t.opens.packs + ' or More Packs on Their First $' + t.opens.cents / 100 + '.' : '';
          ob.setAttribute('aria-label', 'Top Up $10 and Get ' + fmtBits(t.total) + ' Cardbits');
          if (t.timed) tenTick = setInterval(() => {
            const el = copy.querySelector('.cbd-ten-clock');
            if (!el?.isConnected) { clearInterval(tenTick); return; }
            if (Date.parse(t.timed.endsAt) <= Date.now()) { clearInterval(tenTick); paintTen(); } else el.textContent = left();
          }, 1000);
        };
        paintTen();
        for (const e of ['cardbit:tour-reward', 'cardbit:hour-offer']) on(window, e, () => paintTen());
        on(window, 'cardbit:topup-credited', () => offer.remove());
        on(ob, 'click', () => window.CardbitSiteAuth.buy(1000));
        offer.append(copy, ob, parts, line);
        nudge = null; buyBtn = null; // the offer is the buy step; no second Buy Cardbits button
        if (paidBtn) paidBtn.classList.remove('cbd-primary');
      }
      // Round Two Bonus (Trevor, Dec 23 2026): the first top-up is spent and the balance can't cover this pack again.
      if (!offer && (!quiet || (sample && acct?.offerPreview === 'second'))) {
        offer = window.CardbitSiteAuth?.roundTwoCard?.({ title: name.replace(/ Edition$/, ''), image: edition.image, priceBits: nextPrice }) || null;
        if (offer) { nudge = null; buyBtn = null; if (paidBtn) { paidBtn.classList.remove('cbd-primary'); paidBtn.querySelector('.cbd-price')?.remove(); } } // four buttons fit a phone without the price
      }
      // What happens to the free Welcome Pack card (Dec 23 2026, SITE_KEEP_CARD): said once, plainly, right under it.
      const wb = acct?.welcomeBuyback;
      if (wb?.keep && (options.freeCard || (sample && acct.offerPreview === 'card'))) {
        const day = new Date(wb.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' });
        keep = document.createElement('p'); keep.className = 'cbd-keep';
        keep.innerHTML = '<b>Your Card Is in Your Vault.</b> Top Up Any Amount Before ' + esc(day) + ' and It Stays There. If You Don’t, We Buy It Back for Cardbits.';
      }
      if (buyBtn && !buyBtn.classList.contains('cbd-primary')) { if (paidBtn) extra.push(paidBtn); extra.push(buyBtn); }
      else { if (buyBtn) extra.push(buyBtn); if (paidBtn) extra.push(paidBtn); }
      if (extra.length) {
        // The new buttons lead; the page's own button steps down to a secondary style. Between packs of a back-to-back run
        // Buy Cardbits is the only new one and doesn't lead, so Next Pack stays the lead.
        const lead = offer || extra.find(x => x.classList.contains('cbd-primary'));
        if (lead) primary.classList.remove('cbd-primary'); else extra.unshift(primary);
        const row = document.createElement('div'); row.className = 'cbd-acts cbd-acts-next'; row.append(...extra);
        // Phones: the lead button and the second one share the first row (cardbit-site-decode.css).
        if (!offer && extra.length > 1) { row.classList.add('cbd-pair'); extra[1].classList.add('cbd-second'); }
        acts.before(row);
        if (nudge) row.before(nudge);
        if (offer) { row.before(offer); offer.querySelector('button').focus({ preventScroll: true }); }
        else extra[0].focus({ preventScroll: true });
      } else if (offer) { primary.classList.remove('cbd-primary'); acts.before(offer); offer.querySelector('button').focus({ preventScroll: true }); }
      else primary.focus({ preventScroll: true });
      if (keep) box.querySelector('.cbd-acts').before(keep);
      if (free) freeResults(box, { hero, card: cards[0], acts, paidBtn });
      // Emote reactions (Trevor, Dec 1 2026): a "React" row; on a paid opening the reaction shows on these pulls in Live Pulls.
      if (!replay) { try { window.CardbitEmotes?.resultsBar(box, { cards, sample: !!sample }); } catch (e) { console.error(e); } }
      fitSummary(box);
    }

    // The free pack's results: a single card's tier, name, value, Sell Back, Add to Binder and Share sit beside it, so the card gets
    // the height they used to take. Below it: the tour, the next pack, then the small buttons.
    function freeResults(box, o) {
      const pulls = box.querySelector('.cbd-pulls'), next = box.querySelector('.cbd-acts-next');
      if (o.paidBtn && next?.contains(o.paidBtn) && next.children.length === 1) { o.acts.prepend(o.paidBtn); next.remove(); }
      if (o.hero) {
        const c = o.card, v = bitsOf(c); let cell = pulls.firstElementChild;
        if (!cell.classList.contains('cbd-cell')) { const wrap = document.createElement('div'); wrap.className = 'cbd-cell in' + (c.mythic ? ' is-mythic' : ''); wrap.style.setProperty('--tc', tc(c.tier || 'Common')); cell.replaceWith(wrap); wrap.append(cell); cell = wrap; }
        const side = document.createElement('div'); side.className = 'cbd-side';
        side.innerHTML = '<p class="cbd-side-id" aria-hidden="true"><b>' + (c.mythic ? '<img class="cbd-gem" alt="" src="/site/img/tiers/mythic-v1.webp" width="14" height="14">' : '') + esc(c.tier || '') + '</b><strong>' + esc(shortName(c)) + '</strong></p>' + (v ? '<i class="cbd-pv" aria-hidden="true">' + (BITS_ICON ? '<img alt="" src="' + esc(BITS_ICON) + '">' : '') + fmtBits(v) + '</i>' : '');
        const share = [...o.acts.children].find(b => b.textContent === 'Share'), row = box.querySelector('.cbd-binderrow');
        const pair = document.createElement('div'); pair.className = 'cbd-side-row'; pair.append(...[row?.firstElementChild, share].filter(Boolean));
        side.append(...[cell.querySelector('.cbd-sell'), pair.children.length ? pair : null].filter(Boolean));
        row?.remove(); cell.append(side);
      }
      // "Take the Quick Tour": only for an account that has the tour and hasn't finished it (cardbit-site-unlocked.js asks the server).
      window.CardbitUnlocked?.tour?.offer().then(t => {
        const bar = box.querySelector('.cbd-actbar');
        if (!t || !bar || S.destroyed || !box.isConnected) return;
        const b = document.createElement('button'); b.type = 'button'; b.className = 'cbd-btn cbd-tour';
        b.innerHTML = '<img class="cbd-tour-latch" alt="" src="/site/assets/cardbit-latch-cheer.webp"><span>' + (t.mode === 'resume' ? 'Continue the Tour' : 'Take the Quick Tour') + '</span>' + (t.bits ? '<span class="cbd-price">Earn ' + (BITS_ICON ? '<img alt="" src="' + esc(BITS_ICON) + '">' : '') + fmtBits(t.bits) + '</span>' : '');
        b.setAttribute('aria-label', (t.mode === 'resume' ? 'Continue the Tour' : 'Take the Quick Tour') + (t.bits ? ' and Earn ' + fmtBits(t.bits) + ' Cardbits' : ''));
        on(b, 'click', () => window.CardbitUnlocked.tour.open());
        bar.prepend(b);
        on(window, 'cardbit:tour-reward', () => b.remove()); // earned: the 500 is in "Your First $10" now
      });
    }

    // No scrolling on the results (Trevor, Nov 30): the total, Sell All and the pack rewards share one compact row,
    // every button shares one bar, and the cards take the largest size that still fits the stage, on any screen.
    function fitSummary(box) {
      box.classList.add('cbd-fit');
      const rew = box.querySelector(':scope > .cbd-rewards');
      const dock = document.createElement('div'); dock.className = 'cbd-dock';
      rew.before(dock);
      [box.querySelector(':scope > .cbd-total'), box.querySelector(':scope > .cbd-sellrow'), rew, box.querySelector(':scope > .cbem-bar')].forEach(n => n && dock.append(n));
      const rows = box.querySelectorAll(':scope > .cbd-acts');
      if (rows.length) { const bar = document.createElement('div'); bar.className = 'cbd-actbar'; rows[0].before(bar); bar.append(...rows); const ng = box.querySelector(':scope > .cbd-nudge'); if (ng) bar.prepend(ng); const of = box.querySelector(':scope > .cbd-offer'); if (of) bar.prepend(of); const kp = box.querySelector(':scope > .cbd-keep'); if (kp) bar.prepend(kp); }
      const pulls = box.querySelector('.cbd-pulls');
      // Phones with 4+ cards (Booster, Trevor Dec 11 2026: "small images and you cannot read the sell back numbers"):
      // the cards stay big in one row that slides sideways (snap per card) instead of shrinking to fit the width.
      const SWIPE = window.matchMedia('(max-width: 600px)');
      let swipe = false;
      // The row is checked against the width the summary gives it, not the row's own shrink-wrapped width: a value pill
      // that pokes a few px past a lone card (pills are max-content since Dec 15) made every size "too wide", so a single
      // pull stopped at the 60px floor with lots of empty space (Trevor, Dec 18 2026: tiny Epic tile, "Tyra...").
      const roomW = () => { const cs = getComputedStyle(box); return box.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0); };
      const fits = w => {
        box.style.setProperty('--cbd-cw', w + 'px');
        box.classList.toggle('cbd-tight', w < 116);
        return box.scrollHeight <= box.clientHeight + 1 && (swipe || pulls.scrollWidth <= roomW() + 1);
      };
      let queued = false;
      const fit = () => {
        queued = false;
        if (S.destroyed || !box.isConnected || !box.clientHeight) return;
        const n = pulls.children.length;
        swipe = n >= 4 && SWIPE.matches;
        pulls.classList.toggle('cbd-swipe', swipe);
        box.classList.toggle('cbd-has-swipe', swipe);
        let hint = box.querySelector('.cbd-swipe-hint');
        if (swipe && !hint) { hint = document.createElement('p'); hint.className = 'cbd-swipe-hint'; hint.textContent = 'Swipe to See All ' + n + ' ' + Unit + 's'; const br = free && box.querySelector(':scope > .cbd-binderrow'); if (br) br.prepend(hint); else pulls.after(hint); }
        else if (!swipe && hint) hint.remove();
        const cap = n === 1 ? 300 : swipe ? 186 : 196; // one card: up to 300px (Trevor, Dec 5 2026: bigger card on phones)
        const gap = parseFloat(getComputedStyle(pulls).columnGap) || 0;
        // Never smaller than one row needs (so a phone keeps every card on one row), and never under 46px.
        // A sliding row starts at 112px so the picture and the Sell amount stay readable.
        let lo = swipe ? (free ? 100 : 112) : Math.max(46, Math.min(60, Math.floor((pulls.clientWidth - gap * (n - 1)) / n))), hi = cap;
        // The free pack's one card: a picture shorter than the details beside it saves no room, so it stops at their height.
        const side = box.querySelector('.cbd-side');
        if (side) { hi = Math.min(hi, Math.floor(roomW()) - 148); fits(lo); lo = Math.min(hi, Math.max(lo, Math.floor(side.offsetHeight / 1.4))); }
        if (fits(hi)) return;
        if (!fits(lo)) return; // a very short window: the smallest size, and the results scroll as a last resort
        while (hi - lo > 2) { const mid = (lo + hi) >> 1; if (fits(mid)) lo = mid; else hi = mid; }
        fits(lo);
      };
      const later = () => { if (!queued) { queued = true; requestAnimationFrame(fit); } };
      fit();
      const ro = new ResizeObserver(later); ro.observe(stage); ro.observe(dock); const bar0 = box.querySelector('.cbd-actbar'); if (bar0) ro.observe(bar0); // e.g. the React button arriving later
      events.signal.addEventListener('abort', () => ro.disconnect());
      document.fonts?.ready?.then(later);
      const stop = () => ro.disconnect();
      new MutationObserver((m, mo) => { if (!box.isConnected) { stop(); mo.disconnect(); } }).observe(stage, { childList: true });
    }

    async function start() {
      Object.assign(W, { packAlpha: 0, scan: 0, scanOn: false, platform: 0, dim: 0, beams: 0, shake: 0, raster: null });
      W.core = { a: 0, r: 0, color: CY }; W.ring = { a: 0, scale: 1, locked: 0, seek: -Math.PI / 2, seekOn: false, flicker: -1, final: null, shatter: 0 };
      W.bits.length = W.flies.length = W.sparks.length = W.waves.length = 0;
      const ctx = ctxNew();
      try { await run(ctx); } catch (e) { if (e !== ABORT) { console.error(e); finish(true); } }
    }
    start();

    const player = {
      destroy() { if (S.destroyed) return; S.destroyed = true; if (rec) { if (audioTap === rec.onAudio) audioTap = null; setVolume(volPref()); } warmBox.remove(); for (const e of slabFiles.values()) e.p.then(() => { if (e.blob) URL.revokeObjectURL(e.blob); }); RUN++; sfx.musicOff(); events.abort(); io.disconnect(); rs.disconnect(); root.remove(); },
      skip() { finish(true); }
    };
    return player;
  }

  // Opening music for the Booster Mystery Box cinematic (cardbit-site-giftbox.js), which plays before this player
  // mounts (Trevor, Dec 9 2026: "there's no music on the opening"). Same songs, same Sound setting and volume.
  window.CardbitOpeningMusic = Object.freeze({
    start() {
      let stopped = false;
      renewAudio();
      const sfx = makeSfx(() => soundPref() && !stopped, pickMusic());
      if (soundPref()) { audio(true); sfx.musicOn(); }
      return { sfx, stop() { if (stopped) return; sfx.musicOff(); stopped = true; } };
    }
  });

  // The player object is frozen, so swap in a frozen copy that keeps its other helpers.
  window.CardbitOpening = Object.freeze({
    ...window.CardbitOpening,
    mount(host, options) { try { return mount(host, options); } catch (e) { console.error(e); return original(host, options); } }
  });
  window.CardbitDecodeOpening = Object.freeze({ mount });
})();
