/* Cardbit site: game music (Trevor, Dec 4 2026).
   Customers can play the site's original 8-bit songs while they browse, like a game soundtrack.
   - Turned on from the Game Music panel on the home page: pick one song (it loops) or Shuffle.
   - Off by default. The choice (on/off, song or Shuffle, volume) is saved on this device (localStorage cardbit.bgm.v1).
   - The song and spot carry over between pages (sessionStorage cardbit.bgm.pos). Browsers only allow sound after a tap
     or key press on each full page load, so after a full page change the song picks up again on the first tap.
   - While music is on, a small note button floats on every page to pause, skip or change the volume.
   - It steps aside while a pack opening plays its own song (event cardbit:opening-music from cardbit-site-decode.js).
   data-music lists the same loop files the openings use (public/site/audio/opening/). */
(() => {
  'use strict';
  if (window.CardbitMusic) return;
  const URLS = String(document.currentScript?.dataset.music || '').split(/[\s,]+/).filter(Boolean);
  if (!URLS.length) return;
  const slugOf = url => (String(url).split('?')[0].split('/').pop() || '').replace(/\.mp3$/, '').replace(/[^a-z0-9-]/g, '');
  const titleOf = slug => slug.split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  const SONGS = URLS.map(url => ({ slug: slugOf(url), title: titleOf(slugOf(url)), url })).filter(s => s.slug);
  const bySlug = slug => SONGS.find(s => s.slug === slug) || null;
  const KEY = 'cardbit.bgm.v1', POS = 'cardbit.bgm.pos';
  const SHUFFLE_MIN = 75; // seconds: in Shuffle, a song plays at least this long (whole loops) before the next one

  const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return { on: v.on === true, mode: v.mode === 'shuffle' || bySlug(v.mode) ? v.mode : 'shuffle', vol: Number.isFinite(+v.vol) ? Math.max(0, Math.min(100, Math.round(+v.vol))) : 50 }; } catch { return { on: false, mode: 'shuffle', vol: 50 }; } };
  const P = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch {} };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- audio ---------- */
  let ac = null, master = null, track = null, current = '', ducked = false, nextTimer = 0, unlockArmed = false;
  const bufs = new Map(); // url -> Promise<AudioBuffer>
  const gainFor = v => .55 * Math.pow(v / 100, 1.7); // background level: a bit under the opening songs
  function ctx() {
    if (ac && ac.state === 'closed') { ac = null; track = null; bufs.clear(); }
    if (!ac) {
      try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
      master = ac.createGain(); master.gain.value = Math.max(.0001, gainFor(P.vol)); master.connect(ac.destination);
    }
    return ac;
  }
  // Only the two most recent songs stay decoded (raw audio is about 11 MB a song); older ones reload when picked again.
  const decode = song => {
    if (bufs.has(song.url)) { const hit = bufs.get(song.url); bufs.delete(song.url); bufs.set(song.url, hit); return hit; }
    while (bufs.size >= 2) bufs.delete(bufs.keys().next().value);
    if (!bufs.has(song.url)) bufs.set(song.url, fetch(song.url).then(r => { if (!r.ok) throw new Error('song'); return r.arrayBuffer(); })
      .then(b => new Promise((ok, no) => ac.decodeAudioData(b, ok, no))).catch(e => { bufs.delete(song.url); throw e; }));
    return bufs.get(song.url);
  };
  function stopTrack(fade = .6) {
    clearTimeout(nextTimer);
    const t = track; track = null;
    if (!t || !ac) return;
    const now = ac.currentTime;
    t.bus.gain.cancelScheduledValues(now); t.bus.gain.setValueAtTime(Math.max(.0001, t.bus.gain.value), now); t.bus.gain.exponentialRampToValueAtTime(.0001, now + fade);
    setTimeout(() => { try { t.src.stop(); t.bus.disconnect(); } catch {} }, fade * 1000 + 100);
  }
  const position = () => track && ac ? (track.offset + ac.currentTime - track.t0) % track.buf.duration : 0;
  function pickShuffle(except) {
    const pool = SONGS.filter(s => s.slug !== except);
    return (pool.length ? pool : SONGS)[Math.floor(Math.random() * (pool.length || SONGS.length))];
  }
  async function playSong(song, offset = 0) {
    const c = ctx(); if (!c || !song) return;
    current = song.slug; syncUi();
    let buf; try { buf = await decode(song); } catch { if (P.mode === 'shuffle') { current = ''; } syncUi(); return; }
    if (!P.on || ducked || current !== song.slug) return;
    stopTrack(1.2);
    const bus = c.createGain(), src = c.createBufferSource();
    src.buffer = buf; src.loop = true; bus.gain.setValueAtTime(.0001, c.currentTime); src.connect(bus).connect(master);
    const t0 = c.currentTime, off = offset % buf.duration;
    src.start(t0, off); bus.gain.exponentialRampToValueAtTime(1, t0 + 1.2);
    track = { src, bus, buf, t0, offset: off, slug: song.slug };
    scheduleNext();
    if (c.state !== 'running') armUnlock();
    syncUi();
  }
  function scheduleNext() {
    clearTimeout(nextTimer);
    if (!track || P.mode !== 'shuffle') return;
    const d = track.buf.duration, loops = Math.max(1, Math.ceil(SHUFFLE_MIN / d));
    const left = loops * d - (track.offset + (ac.currentTime - track.t0)) % (loops * d);
    nextTimer = setTimeout(() => { if (P.on && !ducked && P.mode === 'shuffle') playSong(pickShuffle(current)); }, Math.max(1, left - .6) * 1000);
  }
  function start(resume) {
    if (!P.on || ducked) return;
    let saved = null; try { saved = resume ? JSON.parse(sessionStorage.getItem(POS) || 'null') : null; } catch {}
    const keep = saved && bySlug(saved.slug) && (P.mode === 'shuffle' || P.mode === saved.slug);
    const song = keep ? bySlug(saved.slug) : P.mode === 'shuffle' ? pickShuffle(current) : bySlug(P.mode);
    // A page change takes a moment; count it so the song lines up with where it was.
    const offset = keep ? Math.max(0, Number(saved.pos) || 0) + Math.min(5, Math.max(0, (Date.now() - (Number(saved.at) || 0)) / 1000)) : 0;
    playSong(song, offset);
  }
  // Browsers keep audio silent until the visitor taps or presses a key on this page.
  function armUnlock() {
    if (unlockArmed) return; unlockArmed = true;
    const go = () => { unlockArmed = false; for (const e of ['pointerdown', 'keydown', 'touchend']) removeEventListener(e, go, true); if (ac && ac.state !== 'running') ac.resume().catch(() => {}); };
    for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, go, true);
  }
  function remember() {
    if (!track) return;
    try { sessionStorage.setItem(POS, JSON.stringify({ slug: track.slug, pos: position(), at: Date.now() })); } catch {}
  }
  setInterval(remember, 1000);
  addEventListener('pagehide', remember);
  document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) { remember(); ac.suspend?.().catch(() => {}); } else if (P.on && !ducked) { ac.resume().catch(() => {}); armUnlock(); } });
  // iPhone Safari leaves the audio "interrupted" after a lock, call or app switch and may refuse to resume until the
  // next tap; armUnlock wakes it on that tap (Dec 6 2026).
  addEventListener('pageshow', () => { if (ac && P.on && !ducked && ac.state !== 'running') { ac.resume().catch(() => {}); armUnlock(); } });
  addEventListener('cardbit:opening-music', e => {
    const playing = !!e.detail?.playing;
    if (playing === ducked) return;
    ducked = playing;
    if (ducked) { remember(); stopTrack(.5); syncUi(); } else if (P.on) setTimeout(() => { if (!ducked && P.on && !track) start(true); }, 400);
  });

  /* ---------- controls ---------- */
  function setOn(on) {
    P.on = on; save();
    if (on) { const c = ctx(); c?.resume().catch(() => {}); start(true); }
    else { remember(); stopTrack(); current = ''; try { sessionStorage.removeItem(POS); } catch {} }
    syncUi();
  }
  function setMode(mode) {
    if (mode !== 'shuffle' && !bySlug(mode)) return;
    P.mode = mode; save();
    if (P.on) { ctx()?.resume().catch(() => {}); playSong(mode === 'shuffle' ? (track ? null : pickShuffle(current)) || bySlug(current) : bySlug(mode)); if (mode === 'shuffle') scheduleNext(); }
    syncUi();
  }
  function next() {
    if (!P.on) return setOn(true);
    ctx()?.resume().catch(() => {});
    if (P.mode === 'shuffle') return playSong(pickShuffle(current));
    const i = SONGS.findIndex(s => s.slug === (current || P.mode)), song = SONGS[(i + 1) % SONGS.length];
    P.mode = song.slug; save(); playSong(song);
  }
  function setVol(v) {
    P.vol = Math.max(0, Math.min(100, Math.round(v))); save();
    if (ac && master) master.gain.setTargetAtTime(Math.max(.0001, gainFor(P.vol)), ac.currentTime, .04);
    syncUi();
  }

  const NOTE = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 18.5a3 3 0 1 1-2-2.83V5l12-2v12.5a3 3 0 1 1-2-2.83V7.1L9 8.6z" fill="currentColor"/></svg>';
  const NEXT = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 5l9 7-9 7zM16 5h3v14h-3z" fill="currentColor"/></svg>';
  const options = () => '<option value="shuffle">Shuffle All Songs</option>' + SONGS.map(s => `<option value="${esc(s.slug)}">${esc(s.title)}</option>`).join('');
  const nowText = () => !P.on ? 'Music Off' : ducked ? 'Paused for Your Opening' : current ? titleOf(current) : 'Loading…';
  const controlsHtml = id => `
      <div class="cbm-row">
        <button type="button" class="cbm-power" data-cbm="power" aria-pressed="false"><span class="cbm-dot" aria-hidden="true"></span><span data-cbm-power-label>Music Off</span></button>
        <label class="cbm-pick"><span class="cbm-sr">Song</span><select data-cbm="mode" id="${id}-mode">${options()}</select></label>
        <button type="button" class="cbm-icon" data-cbm="next" aria-label="Next Song">${NEXT}</button>
      </div>
      <div class="cbm-row cbm-row-b">
        <p class="cbm-now" aria-live="polite">${NOTE}<span data-cbm-now>Music Off</span></p>
        <label class="cbm-vol-wrap"><span class="cbm-sr">Music Volume</span><input type="range" class="cbm-vol" data-cbm="vol" min="0" max="100" step="5" aria-label="Music Volume"></label>
      </div>`;
  function wire(box) {
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-cbm]'); if (!b) return;
      if (b.dataset.cbm === 'power') setOn(!P.on);
      else if (b.dataset.cbm === 'next') next();
    });
    box.addEventListener('change', e => { if (e.target.matches('[data-cbm=mode]')) setMode(e.target.value); });
    box.addEventListener('input', e => { if (e.target.matches('[data-cbm=vol]')) setVol(Number(e.target.value)); });
  }
  function syncBox(box) {
    if (!box) return;
    const pw = box.querySelector('[data-cbm=power]');
    pw.setAttribute('aria-pressed', String(P.on)); pw.classList.toggle('is-on', P.on);
    box.querySelector('[data-cbm-power-label]').textContent = P.on ? 'Music On' : 'Music Off';
    const sel = box.querySelector('[data-cbm=mode]'); if (document.activeElement !== sel) sel.value = P.mode;
    const vol = box.querySelector('[data-cbm=vol]'); if (document.activeElement !== vol) vol.value = String(P.vol);
    vol.style.setProperty('--cbm-v', P.vol + '%'); vol.setAttribute('aria-valuetext', P.vol + '%');
    box.querySelector('[data-cbm-now]').textContent = nowText();
    box.classList.toggle('is-on', P.on);
  }

  // Home page panel at the bottom of the page, last on the page (Trevor, Dec 5 2026; Shop Singles row above it removed Dec 18 2026).
  // The storefront redraws the page on its own, so keep putting it back.
  function homePanel() {
    if (location.pathname !== '/') return null;
    const shelf = document.getElementById('cb-pack-counter'); if (!shelf) return null;
    const stack = shelf.parentElement;
    let box = document.querySelector('.cbm-home');
    if (box && box.parentElement === stack && !box.nextElementSibling) return box;
    box?.remove();
    box = document.createElement('section');
    box.className = 'cbm-home'; box.setAttribute('aria-labelledby', 'cbm-home-h');
    box.innerHTML = `<div class="cbm-home-copy"><span class="cbm-badge" aria-hidden="true">${NOTE}</span><div><h2 id="cbm-home-h">Game Music</h2>
      <p>Play our original 8-bit songs while you browse. Pick a favorite or shuffle them all.</p></div></div><div class="cbm-box">${controlsHtml('cbm-home')}</div>`;
    wire(box); stack.append(box); syncBox(box);
    return box;
  }
  // Floating note button on every page while music is on.
  let fab = null;
  function floating() {
    if (!fab) {
      fab = document.createElement('div'); fab.className = 'cbm-fab'; fab.hidden = true;
      fab.innerHTML = `<button type="button" class="cbm-fab-btn" aria-expanded="false" aria-controls="cbm-pop" aria-label="Game Music">${NOTE}<span class="cbm-eq" aria-hidden="true"><i></i><i></i><i></i></span></button>
        <div class="cbm-pop cbm-box" id="cbm-pop" role="group" aria-label="Game Music" hidden>${controlsHtml('cbm-pop')}</div>`;
      const btn = fab.querySelector('.cbm-fab-btn'), pop = fab.querySelector('.cbm-pop');
      const open = o => { pop.hidden = !o; btn.setAttribute('aria-expanded', String(o)); };
      btn.addEventListener('click', () => open(pop.hidden));
      document.addEventListener('pointerdown', e => { if (!pop.hidden && !fab.contains(e.target)) open(false); });
      fab.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { open(false); btn.focus(); } });
      wire(pop);
      document.body.append(fab);
    }
    fab.hidden = !P.on;
    fab.classList.toggle('is-playing', P.on && !!track && !ducked);
    syncBox(fab.querySelector('.cbm-pop'));
    placeFab();
    if (!P.on) { fab.querySelector('.cbm-pop').hidden = true; fab.querySelector('.cbm-fab-btn').setAttribute('aria-expanded', 'false'); }
  }
  // Sit just above the Daily Giveaway button (or the phone tab bar), never on top of them.
  function placeFab() {
    if (!fab || fab.hidden) return;
    let bottom = 15;
    for (const el of document.querySelectorAll('.cbg-shortcut, .cb-tabbar, .cb-dockbar')) {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (!r.height || cs.display === 'none' || cs.visibility === 'hidden' || r.bottom < innerHeight - 4 - (el.matches('.cbg-shortcut') ? 40 : 0)) continue;
      if (el.matches('.cbg-shortcut') && r.left > 120) continue;
      bottom = Math.max(bottom, Math.round(innerHeight - r.top + 10));
    }
    fab.style.setProperty('--cbm-bottom', bottom + 'px');
  }
  addEventListener('resize', placeFab); setInterval(placeFab, 1500);
  function syncUi() { syncBox(document.querySelector('.cbm-home')); if (document.body) floating(); }

  let raf = 0;
  const watch = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; homePanel(); }); };
  function boot() {
    homePanel(); floating();
    new MutationObserver(watch).observe(document.body, { childList: true, subtree: true });
    addEventListener('popstate', watch);
    if (P.on) { ctx(); start(true); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();

  window.CardbitMusic = Object.freeze({ songs: SONGS.map(s => ({ slug: s.slug, title: s.title })), setOn, setMode, next, setVol, state: () => ({ ...P, playing: current, ducked }) });
})();
