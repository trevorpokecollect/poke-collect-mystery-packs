(() => {
  'use strict';
  const script = document.querySelector('script[data-cardbit-entry]');
  const dialog = document.querySelector('dialog[data-cbg-dialog]');
  if (!script || !dialog || dialog.dataset.ready) return;
  dialog.dataset.ready = 'true';
  const labels = document.querySelector('[data-cbg-labels]').content.querySelectorAll('[data-label]');
  const t = Object.fromEntries(Array.from(labels, label => [label.dataset.label, label.textContent]));
  const el = name => dialog.querySelector('[data-cbg-' + name + ']');
  const shortcut = document.querySelector('[data-cbg-shortcut]');
  const join = dialog.querySelector('[data-cbg-act="join"]');
  const visit = dialog.querySelector('[data-cbg-act="visit"]');
  const wnJoin = dialog.querySelector('[data-cbg-act="wn-join"]'), wnUnlock = dialog.querySelector('[data-cbg-act="wn-unlock"]');
  const extraButton = dialog.querySelector('[data-cbg-act="extra"]');
  const extraLink = el('extra-link');
  const region = dialog.querySelector('#cbg-region');
  const cards = [...dialog.querySelectorAll('[data-cbg-method]')];
  const onlySample = script.hasAttribute('data-cbg-sample-only');
  const allowSample = script.hasAttribute('data-cardbit-entry-preview');
  const root = script.dataset.root || '/';
  const endpoint = script.dataset.endpoint;
  const storageKey = 'cardbit:daily-giveaway-panel:' + script.dataset.account;
  const byMethod = Object.fromEntries(cards.map(card => [card.dataset.cbgMethod, card]));
  const integer = n => Number.isSafeInteger(n) && n >= 0;
  const count = n => new Intl.NumberFormat(document.documentElement.lang || 'en').format(n);
  const centralTime = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: 'numeric', hourCycle: 'h23',
  });
  const clockLabel = el('clock-label'), clockValue = el('clock'), clockCaption = el('clock-caption');
  let view = null, mode = 'loading', visitedLive = false, reading = false, writing = false;
  // Today's prize as last seen by the home bar, the banner or this window (Dec 15 2026: opening the window flashed the
  // old 10,000 Cardbits prize until /api/giveaway answered). Until a prize is known the prize area stays empty.
  let knownPrize = null;
  let activeExtra = '', eligibleForm = false, opener = null, timer = 0;
  let nextDrawCheck = 0, welcome = null;
  const siteMode = endpoint === '/api/giveaway';
  // The big Whatnot button (Dec 26 2026): the server says who has it. Staff can see it as a new account would, on this page only.
  let inviteOpened = false, stepPreview = siteMode && new URLSearchParams(location.search).get('whatnot') === 'preview';
  let sampleRecord, dismissedDay = '', wasHome = false;
  const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

  function readSession(key) {
    try { return sessionStorage.getItem(key); } catch { return null; }
  }
  function writeSession(key, value) {
    try { sessionStorage.setItem(key, value); } catch { /* Session storage is optional. */ }
  }
  function referredBy() {
    const code = new URLSearchParams(location.search).get('ref');
    if (uuid.test(code || '')) writeSession('cbGiveawayRef', code);
    const saved = readSession('cbGiveawayRef');
    return uuid.test(code || '') ? code : uuid.test(saved || '') ? saved : '';
  }
  function centralParts(date) {
    return Object.fromEntries(centralTime.formatToParts(date).map(part => [part.type,part.value]));
  }
  // Join Our Discord: 100 entries through the boost's last drawing day (server sends it), then 50.
  const DISCORD_BOOST_DEFAULT = '2026-12-31';
  function discordBoostUntil() {
    if (view && 'discordBoostUntil' in view) return view.discordBoostUntil || null;
    return drawDay() <= DISCORD_BOOST_DEFAULT ? DISCORD_BOOST_DEFAULT : null;
  }
  function discordRate() { return integer(view?.discordEntries) ? view.discordEntries : discordBoostUntil() ? 100 : 50; }
  // Every action counts twice for a few hours (Dec 30 2026): the server sends freeBoost and already doubles discord, share and purchase.
  function freeX() { return view?.freeBoost === 2 ? 2 : 1; }
  function shortDate(day) {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { month:'short', day:'numeric', timeZone:'UTC' });
  }
  // "Sun 8 PM" in Central time, for the Double Giveaway Entries tag (Dec 17 2026).
  function boostWhen(iso) {
    const d = new Date(iso);
    return d.toLocaleString('en-US', { weekday:'short', timeZone:'America/Chicago' }) + ' ' + d.toLocaleString('en-US', { hour:'numeric', minute: d.getUTCMinutes() ? '2-digit' : undefined, timeZone:'America/Chicago' });
  }
  function drawDay(now = new Date()) {
    const parts = centralParts(now);
    const date = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
    if (Number(parts.hour) >= 20) date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
  }
  function previewClose(day) {
    // At 20:00 UTC Chicago is already past that date's daylight-saving transition.
    const afternoon = new Date(day + 'T20:00:00Z');
    const hoursUntilEight = 20 - Number(centralParts(afternoon).hour);
    return new Date(afternoon.getTime() + hoursUntilEight * 3600000).toISOString();
  }
  function onHome() {
    /* SITE */ if (script.dataset.endpoint === '/api/giveaway') return (location.pathname === '/' && !location.hash) || window.matchMedia('(max-width: 640px)').matches; // phones: the quick-action row shows it on every page
    const p = new URLSearchParams(location.search), route = p.get('cb'), surface = p.get('view');
    return (!surface || surface === 'daily-giveaway') && (!route || route === 'home') &&
      (!location.hash || /^#(?:home|daily-giveaway)?\/?$/i.test(location.hash));
  }
  function sampleView(settings) {
    if (!sampleRecord) {
      try { sampleRecord = JSON.parse(readSession(storageKey)) || {}; } catch { sampleRecord = {}; }
      if (!Array.isArray(sampleRecord.claimed)) sampleRecord.claimed = [];
    }
    const day = drawDay();
    if (sampleRecord.day !== day || !sampleRecord.byKind || typeof sampleRecord.byKind !== 'object') {
      sampleRecord.day = day;
      sampleRecord.byKind = {};
    }
    const byKind = sampleRecord.byKind;
    const shareEntries = integer(settings?.shareEntries) ? settings.shareEntries : 100;
    const referralEntries = integer(settings?.referralEntries) ? settings.referralEntries : 500;
    const closesAt = settings?.day === day && Date.parse(settings.closesAt) > Date.now()
      ? settings.closesAt : previewClose(day);
    return { enabled: true, signedIn: true, subscribed: true, held: false, day, prize: 10000,
      closesAt, claimed: sampleRecord.claimed, whatnotDone: sampleRecord.claimed.includes('whatnot'),
      entered: byKind.daily === 1, byKind, total: Object.values(byKind).filter(integer).reduce((a,b) => a+b,0),
      shareEntries, referralEntries, winners: [], freeInstructions: '', rulesUrl: '' };
  }
  function showSample(settings) {
    mode = 'sample';
    view = sampleView(settings);
  }
  function validState(s) {
    return s && typeof s.enabled === 'boolean' && /^\d{4}-\d{2}-\d{2}$/.test(s.day) &&
      Number.isFinite(Date.parse(s.closesAt)) && typeof s.signedIn === 'boolean' &&
      typeof s.subscribed === 'boolean' && typeof s.held === 'boolean' && typeof s.whatnotDone === 'boolean' &&
      typeof s.entered === 'boolean' && Array.isArray(s.claimed) && s.byKind && typeof s.byKind === 'object' &&
      integer(s.total) && integer(s.prize) && integer(s.shareEntries) && integer(s.referralEntries);
  }
  function acceptLive(s) {
    const changed = view?.day && view.day !== s.day;
    if (s.enabled) visitedLive = true;
    if (!s.enabled && allowSample && !visitedLive) showSample(s);
    else { view = s; mode = s.enabled ? 'live' : 'paused'; }
    if (changed) { clearExtras(); notice(t.change_day); }
  }
  async function request(body) {
    const response = await fetch(endpoint + (stepPreview && !body ? '?whatnot=preview' : ''), {
      method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !validState(data)) throw new Error(data?.error || t.unavailable);
    return data;
  }
  async function load() {
    if (reading || writing) return;
    if (onlySample) { showSample(view); render(); return; }
    reading = true;
    try { acceptLive(await request()); void loadPast(); await loadWelcome(); }
    catch {
      if (allowSample && !visitedLive) showSample(view);
      else { mode = 'error'; view = null; clearExtras(); }
    } finally { reading = false; render(); }
  }
  // Site: Email News + Text Alerts are joined inside this window through /api/welcome.
  async function loadWelcome() {
    if (!siteMode || !view?.signedIn) { welcome = null; return; }
    try {
      const r = await fetch('/api/welcome', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      welcome = r.ok ? await r.json() : null;
    } catch { welcome = null; }
  }
  // What each signup pays now, from /api/welcome: the Welcome Reward (200 email / 300 texts), once per account.
  // Founding Collectors still get it unless that part of their founding bonus is already paid, and it counts
  // toward their 1,000 (joinEmail / requestSms).
  function rewardFor(kind) {
    const f = welcome?.founding;
    if (welcome?.[kind]?.awardedAt || (f && (kind === 'email' ? f.emailCredited : f.smsCredited))) return null;
    const n = Number(welcome?.amounts?.[kind]) || 0;
    if (!n) return null;
    return { n, note: count(n) + (welcome?.lock ? ' Bonus Cardbits Are Saved When You Join and Unlock With Your First Top-Up.' : ' Bonus Cardbits Go Straight to Your Wallet When You Join.') + (f ? ' They Count Toward Your Founding Collector Bonus.' : ' One Reward per Account.') };
  }
  function paintRewards() {
    const email = rewardFor('email'), sms = rewardFor('sms');
    el('email-reward').hidden = !email; el('email-reward').textContent = email ? '+' + count(email.n) + ' Cardbits' : '';
    el('email-note').textContent = 'Online Entry Needs Cardbit Email News and Text Alerts.' + (email ? ' ' + email.note : '');
    el('sms-reward').hidden = !sms; el('sms-reward').textContent = sms ? '+' + count(sms.n) + ' Cardbits' : '';
    el('sms-note').hidden = !sms; el('sms-note').textContent = sms ? sms.note : '';
  }
  async function optIn(kind) {
    if (writing || reading || !siteMode) return;
    const consent = el(kind + '-consent').checked;
    const phone = kind === 'sms' ? el('phone').value.trim() : '';
    if (!consent || (kind === 'sms' && !phone)) { notice(kind === 'email' ? t.email_consent : t.sms_consent); focusArea(kind === 'sms' && !phone ? el('phone') : el(kind + '-consent')); return; }
    writing = true; render(); notice('');
    let message = '';
    try {
      const r = await fetch('/api/welcome', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(kind === 'email' ? { action: 'email', consent: true } : { action: 'sms', consent: true, phone }),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw new Error(data?.error || t.unavailable);
      welcome = data; message = data?.message || (kind === 'email' ? t.email_saved : t.sms_saved);
    } catch (err) { writing = false; render(); notice(err.message || t.unavailable); return; }
    writing = false;
    await load();
    notice(message);
    if (view && !gate()) {
      if (!view.whatnotDone) showEligibility();
      else focusArea(join);
      notice(message);
    }
  }
  function notice(text = '') { if (el('message').textContent !== text) el('message').textContent = text; }
  function countdownText(seconds) {
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(part => String(part).padStart(2,'0')).join(':');
  }
  function clock(now = Date.now()) {
    const active = mode === 'live' || mode === 'sample';
    const label = active ? t.draw_in : t.draw_time;
    if (clockLabel.textContent !== label) clockLabel.textContent = label;
    clockValue.hidden = !active;
    const seconds = active ? Math.max(0, Math.ceil((Date.parse(view.closesAt) - now) / 1000)) : 0;
    if (active) {
      const display = countdownText(seconds);
      if (clockValue.textContent !== display) clockValue.textContent = display;
    }
    const expired = active && seconds === 0;
    const caption = expired ? t.draw_ended : t.schedule;
    if (clockCaption.textContent !== caption) clockCaption.textContent = caption;
    return expired;
  }
  function tick() {
    if (!dialog.open || document.hidden) return;
    const now = Date.now();
    if (clock(now) && !reading && !writing && now >= nextDrawCheck) {
      nextDrawCheck = now + 15000;
      void load();
    }
  }
  function gate() {
    if (!view || mode === 'error') return 'error';
    if (mode === 'paused') return 'paused';
    if (!view.signedIn) return 'signin';
    if (view.held) return 'held';
    if (!view.subscribed) return 'email';
    return '';
  }
  function clearExtras() {
    eligibleForm = false; activeExtra = '';
    el('eligibility').hidden = true; el('extra').hidden = true;
  }
  function safeRules(input) {
    if (!input) return '';
    try {
      const u = new URL(input, 'https://cardbit.com');
      return u.origin === 'https://cardbit.com' && !u.username && !u.password && u.pathname !== '/' ? u.href : '';
    } catch { return ''; }
  }
  /* SITE */ // Rotating Daily Giveaway prize (Dec 8 2026): today's prize floats in front of the Cardbit digital sky, the
  // way Poke-Collect's giveaway shows it. The picture is cropped to the product (empty photo border trimmed) when the
  // browser can read it; card art from another site is shown as it is. Paused while the window is closed or hidden;
  // reduced motion draws one still frame.
  const stage = (() => {
    const host = el('stage'), sky = el('stage-sky'), pic = el('stage-img');
    if (!host || !sky || !pic) return { show() {}, stop() {}, trim: () => Promise.resolve(null) };
    const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const trims = new Map(); let raf = 0, src = '', T = 0, last = 0, W = 0, H = 0; const st = {};
    const g = sky.getContext('2d');
    function trim(url) {
      if (trims.has(url)) return Promise.resolve(trims.get(url));
      // Another site's picture (e.g. TCGplayer) has no CORS header: loading it with crossOrigin only logs a console error. Show it as it is.
      try { if (new URL(url, location.href).origin !== location.origin) return Promise.resolve(null); } catch { return Promise.resolve(null); }
      return new Promise(done => {
        const im = new Image(); im.crossOrigin = 'anonymous';
        im.onload = () => {
          let out = null;
          try {
            const n = 96, c = document.createElement('canvas'); c.width = n; c.height = n; const x = c.getContext('2d', { willReadFrequently: true });
            x.drawImage(im, 0, 0, n, n); const d = x.getImageData(0, 0, n, n).data;
            const at = (i, j) => (j * n + i) * 4, bg = [0, 1, 2].map(k => d[k]), bgA = d[3];
            const far = (o) => d[o + 3] > 24 && (bgA < 24 || Math.abs(d[o] - bg[0]) + Math.abs(d[o + 1] - bg[1]) + Math.abs(d[o + 2] - bg[2]) > 54);
            let x0 = n, y0 = n, x1 = -1, y1 = -1;
            for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (far(at(i, j))) { if (i < x0) x0 = i; if (j < y0) y0 = j; if (i > x1) x1 = i; if (j > y1) y1 = j; }
            if (x1 > x0 && y1 > y0 && (x1 - x0 + 1) * (y1 - y0 + 1) < n * n * .9) {
              const sx = Math.floor(x0 / n * im.naturalWidth), sy = Math.floor(y0 / n * im.naturalHeight);
              const sw = Math.ceil((x1 - x0 + 1) / n * im.naturalWidth), sh = Math.ceil((y1 - y0 + 1) / n * im.naturalHeight);
              const big = document.createElement('canvas'); big.width = sw; big.height = sh; big.getContext('2d').drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
              out = big.toDataURL('image/webp', .92);
            }
          } catch { out = null; } // another site's picture: the canvas can't read it, so it shows uncropped
          trims.set(url, out); done(out);
        };
        im.onerror = () => { trims.set(url, null); done(null); };
        im.src = url;
      });
    }
    function size() { const b = host.getBoundingClientRect(), r = Math.min(2, window.devicePixelRatio || 1); W = b.width; H = b.height; sky.width = Math.max(1, Math.round(W * r)); sky.height = Math.max(1, Math.round(H * r)); g.setTransform(r, 0, 0, r, 0, 0); }
    function draw(now) {
      if (!W) size(); if (!W) return;
      const cx = W / 2, cy = H * .46; let ok = false;
      const S = window.CardbitStage;
      g.clearRect(0, 0, W, H);
      if (S?.backdrop) { try { ok = S.backdrop(g, now, { Wd: W, Ht: H, cx, cy, platY: H * .86, color: '#45e3ec', energy: .38 + .14 * Math.sin(T * 1.1), floor: 'soft', res: 420, reduced: reduce(), state: st }); } catch { ok = false; } }
      if (!ok) { const bg = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) * .75); bg.addColorStop(0, 'rgba(69,227,236,.28)'); bg.addColorStop(.55, 'rgba(18,48,56,.9)'); bg.addColorStop(1, '#081316'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
        g.strokeStyle = 'rgba(69,227,236,.12)'; g.lineWidth = 1; for (let i = -8; i <= 8; i++) { g.beginPath(); g.moveTo(cx + i * W * .04, H * .72); g.lineTo(cx + i * W * .16, H); g.stroke(); } }
      const r = Math.min(W, H) * (.5 + .04 * Math.sin(T * 1.6)), gl = g.createRadialGradient(cx, cy, 0, cx, cy, r); gl.addColorStop(0, 'rgba(69,227,236,.30)'); gl.addColorStop(1, 'rgba(69,227,236,0)');
      g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = gl; g.fillRect(cx - r, cy - r, r * 2, r * 2); g.restore();
    }
    function frame(now) { raf = 0; if (!dialog.open || document.hidden || host.hidden) return; const dt = last ? Math.min(.05, (now - last) / 1000) : 1 / 60; last = now; T += dt; draw(now); if (!reduce()) raf = requestAnimationFrame(frame); }
    function run() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }
    window.addEventListener('resize', () => { if (!host.hidden) { W = 0; run(); } });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !host.hidden && dialog.open) run(); });
    return {
      show(url, card, item) {
        host.hidden = !url; host.dataset.kind = card ? 'card' : 'bits'; host.dataset.item = card ? item || 'card' : '';
        if (!url) return;
        if (url !== src) { src = url; pic.src = url; if (card) void trim(url).then(c => { if (c && src === url) pic.src = c; }); }
        W = 0; if (dialog.open) run();
      },
      stop() { if (raf) cancelAnimationFrame(raf); raf = 0; },
      trim,
    };
  })();
  // A prize card's display name: "Mega Darkrai ex - 116/084 · Holofoil (ME05: Pitch Black)" -> "Mega Darkrai ex".
  // The set, number and condition still show on the line under it in the window.
  function shortName(t) {
    const n = String(t || '').replace(/\s+[-\u2013\u2014]\s+.*$/, '').replace(/\s+#?[A-Z]{0,4}\d+\s*\/\s*[A-Z]{0,4}\d+.*$/, '').replace(/\s+\u00b7.*$/, '').replace(/\s*\(.*$/, '').trim();
    return n || String(t || '');
  }
  // Sealed product keeps its whole name ("Prismatic Evolutions Elite Trainer Box"); cards and slabs use the short name
  // (a slab's grade is on the line under it). Trevor, Dec 17 2026.
  const prizeName = (p) => p?.item === 'sealed' ? String(p.title || '') : shortName(p?.title);
  function renderPrize() {
    if (!el('card-prize') || !el('amount')) return; // older dialog markup (Shopify theme copy)
    if (siteMode && view?.prizeInfo) knownPrize = view.prizeInfo;
    const p = siteMode ? view?.prizeInfo || (mode === 'loading' || mode === 'error' ? knownPrize : null) : null, card = p?.kind === 'card';
    if (siteMode && !p && (mode === 'loading' || mode === 'error')) {
      // Not known yet: show no prize rather than a stale 10,000 Cardbits.
      el('card-prize').hidden = true; el('amount').hidden = true; el('overline').textContent = 'Today\u2019s Prize';
      stage.show('', false); return;
    }
    el('card-prize').hidden = !card; el('amount').hidden = card;
    el('overline').textContent = p ? 'Today\u2019s Prize' : 'Daily Prize';
    if (card) {
      el('prize-title').textContent = prizeName(p); el('prize-sub').textContent = p.subtitle || '';
      const worth = el('prize-worth'); // card value in Cardbits (Trevor, Dec 8 2026)
      if (worth) { worth.hidden = !(p.bits > 0); if (p.bits > 0) el('prize-worth-n').textContent = 'Worth ' + count(p.bits) + ' Cardbits'; }
    }
    else if (p?.bits) el('prize').textContent = count(p.bits);
    stage.show(card ? p.image : p ? emblem : '', card, p?.item);
    if (card) { const a = el('stage-img'); a.alt = p.title || ''; }
  }
  const emblem = '/site/assets/cardbit-bits-card-emblem.png';
  /* SITE */ // Home Giveaway Bar (Trevor, Dec 9 2026): under the promo bar, today's prize card floats like it does in
  // this window, next to the collector's entries and the draw countdown. The storefront draws the empty bar
  // ([data-cbx-gw]); this fills it from /api/giveaway (or from the window's own copy once it has loaded) and the
  // whole bar opens the window through [data-giveaway-open].
  let barData = null, barAt = 0, barBusy = false, barTimer = 0;
  const barEl = () => { const b = document.querySelector('#cardbit-store [data-cbx-gw]'); return b && b.isConnected ? b : null; };
  async function barLoad(force = false) {
    if (!siteMode || barBusy || onlySample || !barEl()) return;
    if (!force && Date.now() - barAt < 60000) return;
    barBusy = true; barAt = Date.now();
    try {
      const r = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      const d = r.ok ? await r.json().catch(() => null) : null;
      if (d && (d.enabled === false || validState(d))) { barData = d; if (d.prizeInfo) knownPrize = d.prizeInfo; }
    } catch { /* keep the last copy */ } finally { barBusy = false; paintBar(); }
  }
  function barSet(bar, name, text) { const n = bar.querySelector('[data-cbx-gw-' + name + ']'); if (n && n.textContent !== text) n.textContent = text; }
  function barClock() {
    const bar = barEl();
    if (!bar) { clearInterval(barTimer); barTimer = 0; return; }
    if (document.hidden) return;
    const day = drawDay(), closes = barData?.enabled && barData.day === day ? Date.parse(barData.closesAt) : Date.parse(previewClose(day));
    const seconds = Math.max(0, Math.ceil((closes - Date.now()) / 1000));
    barSet(bar, 'clock', countdownText(seconds));
    if ((seconds === 0 || (barData?.day && barData.day !== day)) && Date.now() - barAt > 15000) void barLoad(true); // new drawing: fresh prize and entries
  }
  function paintBar() {
    const bar = barEl();
    if (!bar) return;
    const d = barData;
    if (d && d.enabled === false) { bar.hidden = true; return; }
    bar.hidden = false;
    const p = d?.prizeInfo, card = p?.kind === 'card' && p.image;
    barSet(bar, 'title', card ? (prizeName(p) || 'Today\u2019s Prize') : count(p?.bits || d?.prize || 10000) + ' Cardbits');
    barSet(bar, 'sub', card ? ([p.bits > 0 ? 'Worth ' + count(p.bits) + ' Cardbits' : '', p.subtitle].filter(Boolean).join(' \u00b7 ') || 'Enter Free Every Day') : 'Enter Free Every Day');
    const img = bar.querySelector('[data-cbx-gw-img]');
    const want = card ? p.image : '';
    if (img && (img.dataset.want || '') !== want) {
      img.dataset.want = want;
      if (card) {
        img.dataset.kind = 'card'; img.dataset.item = p.item || 'card'; img.src = p.image; img.alt = p.title || '';
        void stage.trim(p.image).then(c => { if (c && img.dataset.want === want) img.src = c; });
      }
    }
    const signedIn = Boolean(d?.signedIn);
    barSet(bar, 'entries', signedIn && integer(d.total) ? count(d.total) : '\u2014');
    barSet(bar, 'cta', !d ? 'Enter Now' : !signedIn ? 'Sign In to Enter' : d.entered ? 'Get More Entries' : 'Enter Now');
    bar.toggleAttribute('data-entered', Boolean(signedIn && d.entered));
    if (!barTimer) barTimer = window.setInterval(barClock, 1000);
    barClock();
  }
  function render() {
    /* SITE */ if (siteMode && (mode === 'live' || mode === 'paused') && view) { barData = view; barAt = Date.now(); }
    /* SITE */ paintBar();
    const promotion = onHome();
    document.documentElement.toggleAttribute('data-cardbit-daily-promotion', promotion);
    const today = view?.day || drawDay();
    shortcut.hidden = !promotion || dismissedDay === today || dialog.open;
    document.querySelectorAll('[data-giveaway-open]').forEach(button => {
      button.setAttribute('aria-haspopup','dialog'); button.setAttribute('aria-expanded',String(dialog.open));
    });
    if (!promotion || !dialog.open) return;
    const sample = mode === 'sample', valid = mode === 'live' || sample, lock = gate();
    const already = valid && !lock && view.entered;
    const intros = { loading:t.loading, error:t.unavailable, paused:t.paused, held:t.held, signin:t.signin_note, email:t.email_note };
    const captions = { loading:t.loading, error:t.retry, paused:t.paused, held:t.held, signin:t.signin, email:t.refresh };
    const key = mode === 'loading' ? 'loading' : lock;
    dialog.dataset.cbgStage = key === 'signin' ? '1' : key === 'email' ? '2' : already ? 'done' : '3'; // How to Enter strip (Dec 6 2026)
    el('preview').hidden = !sample; el('sample-note').hidden = !sample;
    el('prize').textContent = count(view?.prize || 10000);
    renderPrize();
    el('total').textContent = valid && view.signedIn ? count(view.total) : '—';
    clock();
    el('intro').textContent = intros[key] || (already ? t.joined_note : view.whatnotDone ? t.daily_intro : t.first_visit);
    el('join-label').textContent = captions[key] || (already ? t.joined : t.join);
    el('free').hidden = Boolean(key);
    el('free').textContent = already ? '✓' : '+' + freeX();
    join.toggleAttribute('data-joined', Boolean(already));
    join.setAttribute('aria-disabled', String(Boolean(already || writing || ['loading','paused','held'].includes(key))));
    const preferences = el('preferences');
    preferences.hidden = key !== 'email';
    if (key === 'email') preferences.href = /* SITE */ script.dataset.endpoint === '/api/giveaway' ? '/welcome' : root + '?cb=welcome';
    const smsOpen = siteMode && mode === 'live' && welcome?.enabled && welcome.signedIn !== false && (!welcome.sms?.status || welcome.sms.status === 'unsubscribed'); // texts are required to enter (Dec 6 2026)
    if (siteMode) {
      preferences.hidden = true;
      join.hidden = key === 'email';
      if (key === 'email') el('intro').textContent = t.email_note_inline;
      el('optin-email').hidden = key !== 'email' || welcome?.email?.status === 'subscribed';
      el('optin-sms').hidden = !smsOpen;
      el('optin').hidden = key !== 'email' && !smsOpen;
      paintRewards();
      dialog.querySelectorAll('[data-cbg-act="email"],[data-cbg-act="sms"]').forEach(b => b.setAttribute('aria-disabled', String(writing)));
    }
    if (lock || view?.whatnotDone) { eligibleForm = false; el('eligibility').hidden = true; }
    if (eligibleForm && mode === 'live') paintStep();
    join.toggleAttribute('data-waiting', Boolean(eligibleForm && bigStep())); // one bright button at a time
    /* Dec 18 2026 (Trevor): the Whatnot step stays done after the first tap, so keep the invite reachable for people who didn't finish signing up. No entries, no server call. */
    el('whatnot-again').hidden = !(mode === 'live' && !lock && view?.whatnotDone);
    if (lock || (!view?.entered && activeExtra !== 'purchase')) { activeExtra = ''; el('extra').hidden = true; }
    const done = { whatnot:view?.whatnotDone, facebook:view?.claimed?.includes('facebook'),
      instagram:view?.claimed?.includes('instagram'), discord:view?.claimed?.includes('discord'), share:Boolean(view?.byKind?.share) };
    const rates = { whatnot:100 * freeX(), facebook:50 * freeX(), instagram:50 * freeX(), discord:discordRate(), share:view?.shareEntries ?? 100, referral:view?.referralEntries ?? 500, purchase:integer(view?.purchaseEntries) ? view.purchaseEntries : 5 }; // entries per 100 paid Cardbits: 10 from the Dec 14 2026 drawing (Trevor, Dec 8 2026), the server sends the period's rate
    cards.forEach(card => {
      const method = card.dataset.cbgMethod, completed = Boolean(done[method]);
      card.toggleAttribute('data-complete', completed);
      let hint = ['facebook','instagram','discord'].includes(method) ? t.social_hint : t[method + '_hint'];
      if (method === 'purchase') hint = hint.replace('{n}', count(rates.purchase));
      card.querySelector('[data-cbg-hint]').textContent = completed ? t.complete : rates[method] === 0 ? t.off : hint;
      // Buy Cardbits shows the $10 minimum top-up's entries (Trevor, Dec 8 2026: "+100", with "10 entries per $1" as the note)
      card.querySelector('[data-cbg-rate]').textContent = '+' + count(method === 'purchase' ? rates.purchase * 10 : rates[method]);
      if (method === 'discord') {
        // Limited-time double entries (Trevor, Dec 11 2026): tag shows only while the server's boost runs.
        const until = discordBoostUntil(), tag = card.querySelector('[data-cbg-limited]');
        card.toggleAttribute('data-limited', Boolean(until) && !completed);
        if (tag) { tag.hidden = !until || completed; if (until) tag.textContent = t.limited_tag.replace('{date}', shortDate(until)); }
      }
      if (method === 'purchase') {
        // Double Giveaway Entries event (Dec 17 2026): the server already sends the boosted rate; tag the card while it runs
        // (staff and test accounts also see it before it starts, marked Staff Preview).
        const b = view?.entryBoost, tag = card.querySelector('[data-cbg-boost]');
        card.toggleAttribute('data-limited', Boolean(b));
        if (tag) { tag.hidden = !b; if (b) tag.textContent = (b.live ? t.boost_tag : t.boost_soon).replace('{x}', String(b.multiplier)).replace('{date}', boostWhen(b.live ? b.endsAt : b.startsAt)); }
      }
      if (!['facebook','instagram','discord'].includes(method))
        card.setAttribute('aria-expanded', String((method === 'whatnot' && eligibleForm) || activeExtra === method));
    });
    const rules = safeRules(view?.rulesUrl);
    el('rules').hidden = !rules;
    if (rules) el('rules').href = rules;
    el('instructions').hidden = !view?.freeInstructions;
    el('instructions').textContent = view?.freeInstructions || '';
    const results = Array.isArray(view?.winners) ? view.winners : [];
    paintPast();
    const winners = el('winners'); winners.hidden = results.length === 0 || Boolean(past?.length); // Past Winners already names these drawings
    const list = winners.querySelector('ul'); list.replaceChildren();
    results.forEach(result => {
      const li = document.createElement('li');
      li.textContent = result.day + ' · ' + (result.prize?.title ? result.prize.title + ' · ' : '') + (result.yours ? t.won : t.awarded);
      list.appendChild(li);
    });
  }
  // Past Winners (Trevor, Jan 1 2027): who won, with their profile and a Trade button when this account can send them an offer.
  // The server decides who is named: a private profile arrives as winner: null. Loaded once each time the window opens.
  const PAST_SHOWN = 3;
  let past = null, pastFor = '', pastAll = false, pastDrawn = null;
  async function loadPast() {
    if (!siteMode || !view?.pastWinners || pastFor === view.day) return;
    const day = pastFor = view.day;
    try {
      const r = await fetch(endpoint + '?view=winners', { credentials:'same-origin', cache:'no-store', headers:{ Accept:'application/json' } });
      const list = r.ok ? (await r.json()).winners : null;
      if (pastFor !== day) return;
      if (Array.isArray(list)) past = list; else pastFor = '';
    } catch { pastFor = ''; }
    if (dialog.open) render();
  }
  function pastFace(w) {
    const icon = w.iconId && (window.CardbitRewardIcons || {})[w.iconId];
    const face = document.createElement(icon ? 'img' : 'span');
    face.className = 'cbg-past-av'; face.style.background = w.bg || '#1b3a3d'; face.style.color = w.fg || '#eaf7f7';
    if (icon) { face.src = icon; face.alt = ''; face.width = face.height = 40; }
    else { face.setAttribute('aria-hidden','true'); face.textContent = /^Collector /.test(w.name) ? w.name.slice(-2) : w.name.slice(0,2).toUpperCase(); }
    const pass = window.CardbitPass;
    if (!pass?.wrap || !(w.ring || w.tier)) return face;
    const holder = document.createElement('span'); holder.className = 'cbg-past-ring';
    holder.innerHTML = pass.wrap(face.outerHTML, w.ring || w.tier, true, w.noScarf);
    return holder;
  }
  function pastRow(item) {
    const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
    const w = item.winner, li = make('li'), body = make('div','cbg-past-body'), acts = make('div','cbg-past-acts');
    const name = item.yours ? 'You' : w ? w.name : 'Private Collector';
    li.append(w ? pastFace(w) : Object.assign(make('span','cbg-past-av is-private','?'), { ariaHidden:'true' }));
    body.append(make('strong','',name), make('span','cbg-past-prize','Won ' + (item.prize ? prizeName(item.prize) : 'the Daily Prize') + ' · ' + shortDate(item.day)));
    if (w?.prizeUp) body.append(make('em','','This Card Is Up for Trade'));
    else if (w?.upForTrade) body.append(make('em','',count(w.upForTrade) + (w.upForTrade === 1 ? ' Card' : ' Cards') + ' Up for Trade'));
    li.append(body);
    if (w) {
      const link = (text, href, cls) => { const a = make('a',cls,text); a.href = href; a.setAttribute('aria-label', text + ': ' + name); acts.append(a); };
      if (w.tradeWith) link('Trade','/friends?tab=trades&with=' + encodeURIComponent(w.tradeWith),'is-trade');
      link('Profile', w.profile, '');
      li.append(acts);
    }
    return li;
  }
  function paintPast() {
    const box = el('past'), more = el('past-more');
    box.hidden = !view?.pastWinners || !past?.length;
    if (box.hidden || (pastDrawn === past && more.getAttribute('aria-expanded') === String(pastAll))) return; // the clock redraws the window: keep focus
    pastDrawn = past;
    el('past-list').replaceChildren(...past.slice(0, pastAll ? past.length : PAST_SHOWN).map(pastRow));
    more.hidden = past.length <= PAST_SHOWN;
    more.textContent = pastAll ? 'Show Fewer' : 'Show More Winners';
    more.setAttribute('aria-expanded', String(pastAll));
  }
  el('past-more').addEventListener('click', () => { pastAll = !pastAll; paintPast(); });
  function sampleAction(body) {
    const day = drawDay();
    if (view.day !== day) { showSample(view); throw new Error(t.change_day); }
    const kind = body.intent === 'social' ? body.network : body.intent === 'enter' ? 'daily' : body.intent;
    const once = ['whatnot','facebook','instagram','discord'].includes(kind);
    const amount = { whatnot:100 * freeX(), facebook:50 * freeX(), instagram:50 * freeX(), discord:discordRate(), daily:freeX(), share:view.shareEntries }[kind];
    if (!amount || (once && view.claimed.includes(kind)) || view.byKind[kind]) return;
    if (kind === 'daily' && !view.whatnotDone || !['whatnot','daily'].includes(kind) && !view.entered) throw new Error(t.join_first);
    if (once) sampleRecord.claimed.push(kind);
    sampleRecord.byKind[kind] = amount;
    if (kind === 'whatnot') sampleRecord.whatnotPending = true;
    if (kind === 'daily' && sampleRecord.whatnotPending) {
      sampleRecord.byKind.whatnot = 100; sampleRecord.whatnotPending = false;
    }
    writeSession(storageKey, JSON.stringify(sampleRecord));
    showSample(view);
  }
  async function mutate(body, message) {
    if (writing || reading || !view || gate()) return;
    if (mode === 'live' && Date.now() >= Date.parse(view.closesAt)) { await load(); notice(t.change_day); return; }
    writing = true; render(); notice('');
    try {
      if (mode === 'sample') sampleAction(body);
      else {
        const day = view.day;
        const result = await request(body);
        acceptLive(result);
        if (!result.enabled || result.day !== day || (body.intent === 'enter' && (!result.entered || result.byKind.daily !== 1)) ||
          (body.intent === 'whatnot' && !result.whatnotDone) ||
          (body.intent === 'social' && !result.claimed.includes(body.network)) || (body.intent === 'share' && !result.byKind.share))
          throw new Error(result.day !== day ? t.change_day : t.unavailable);
        if (body.intent === 'enter') window.dispatchEvent(new CustomEvent('cardbit:daily-entered', {detail:{day}}));
      }
      const restore = el('eligibility').contains(document.activeElement) || el('extra').contains(document.activeElement);
      clearExtras(); notice(message);
      if (restore && dialog.open) focusArea(body.intent === 'share' ? byMethod.share : join);
    } catch (err) {
      notice(err.message || t.unavailable);
      if (visitedLive) {
        try { acceptLive(await request()); } catch { mode = 'error'; view = null; clearExtras(); }
      }
    } finally { writing = false; render(); }
  }
  function focusArea(node) {
    node.focus({preventScroll:true});
    node.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function showEligibility() {
    clearExtras(); eligibleForm = true; el('eligibility').hidden = false;
    const sample = mode === 'sample';
    el('real-eligibility').hidden = sample; el('sample-eligibility').hidden = !sample;
    visit.textContent = sample ? t.try_visit : t.visit;
    el('wn-name').hidden = !nameNeeded();
    notice(''); render();
    if (bigStep()) focusStep(); else focusArea(sample ? visit : region);
  }
  // Phones: bring the whole step into view, down to its last line, then land on the first thing to do.
  function focusStep() {
    const opened = stepOpened();
    el('eligibility').scrollIntoView({block:'end',inline:'nearest'});
    focusArea(!opened ? wnJoin : region.value ? el('wn-user') : region);
  }
  function bigStep() { return nameNeeded() && view.whatnotStep ? view.whatnotStep : null; }
  function stepOpened() { return inviteOpened || bigStep()?.opened === true; }
  /* Dec 26 2026: one button first; the state, the age box and the username wait for the tap. */
  function paintStep() {
    const big = bigStep(), opened = Boolean(big) && stepOpened();
    el('wn-step').hidden = !big; visit.hidden = Boolean(big);
    el('eligibility').toggleAttribute('data-opened', opened);
    el('real-eligibility').hidden = Boolean(big) && !opened; el('wn-name').hidden = big ? !opened : !nameNeeded();
    wnUnlock.classList.toggle('cbg-primary', opened); wnUnlock.classList.toggle('cbg-link', !opened);
    if (!big) return;
    const lead = opened ? t.wn_step_back : t.wn_step_lead;
    if (el('wn-lead').textContent !== lead) el('wn-lead').textContent = lead;
    el('wn-join-label').textContent = opened ? t.wn_step_again : t.wn_step_join;
    el('wn-after').hidden = opened;
    wnJoin.classList.toggle('cbg-primary', !opened); wnJoin.classList.toggle('cbg-link', opened);
  }
  /* Dec 18 2026 (Trevor): on cardbit.com a tap on the invite no longer counts; the collector types their Whatnot username. */
  function nameNeeded() { return mode === 'live' && view?.whatnotNameNeeded === true; }
  function unlockWithName() {
    if (writing || reading || gate() || !eligibleForm) return;
    if (!region.value || !el('adult').checked) { notice(t.state_needed); focusArea(region.value ? el('adult') : region); return; }
    const input = el('wn-user'), name = input.value.trim().replace(/^@+/, '');
    if (!/^[A-Za-z0-9._-]{3,40}$/.test(name) && !/whatnot\.com\//i.test(name)) { notice(t.wn_name_needed); focusArea(input); return; }
    if (bigStep()?.preview) { notice(t.wn_step_preview); return; }
    void mutate({intent:'whatnot',adult:true,region:region.value,ref:referredBy(),username:input.value.trim()},t.saved_whatnot);
  }
  function referralLink() {
    if (!uuid.test(view?.refCode || '')) return '';
    /* SITE */ const address = new URL('/?giveaway=open','https://cardbit.com');
    address.searchParams.set('ref',view.refCode); return address.href;
  }
  function showExtra(kind) {
    clearExtras(); activeExtra = kind;
    const box = el('extra'), sample = mode === 'sample', input = el('ref-link');
    box.hidden = false; input.hidden = true; extraButton.hidden = true; extraLink.hidden = true;
    extraLink.removeAttribute('href'); extraButton.dataset.action = '';
    let heading, detail;
    if (kind === 'referral') {
      heading = t.ref_title; detail = sample ? t.ref_sample : t.ref_description;
      const address = referralLink();
      if (!sample && address) {
        input.value = address; input.hidden = false; extraButton.hidden = false;
        extraButton.textContent = t.copy; extraButton.dataset.action = 'copy';
      } else if (!sample) detail = t.no_ref;
    } else if (kind === 'purchase') {
      heading = t.purchase; { const n = integer(view?.purchaseEntries) ? view.purchaseEntries : 5; detail = t.buy_info.replace('{n}', count(n)).replace('{ex}', count(n * 10)).replace('{big}', count(n * 100)); const b = view?.entryBoost; if (b?.live && t.boost_info) detail += t.boost_info.replace('{x}', String(b.multiplier)).replace('{date}', boostWhen(b.endsAt)); }
      extraLink.href = /* SITE */ script.dataset.endpoint === '/api/giveaway' ? '/cardbits' : root + '?cb=cardbits'; extraLink.textContent = t.view_topups; extraLink.hidden = false;
    } else {
      heading = t.share_title; detail = sample ? t.share_sample : t.share_alt;
      if (sample) { extraButton.hidden = false; extraButton.textContent = t.share_try; extraButton.dataset.action = 'shared'; }
      else {
        const address = referralLink() || 'https://cardbit.com/?giveaway=open';
        extraLink.href = 'mailto:?subject=Cardbit%20Daily%20Giveaway&body=' + encodeURIComponent(address);
        extraLink.textContent = t.share_email; extraLink.hidden = false;
      }
    }
    el('extra-title').textContent = heading; el('extra-desc').textContent = detail;
    notice(''); render(); focusArea(box);
  }
  async function handleJoin() {
    if (writing || reading) return;
    const lock = gate();
    if (lock === 'signin') {
      const back = new URL(location.href); back.searchParams.set('giveaway','open');
      const login = new URL(script.dataset.login,location.origin);
      login.searchParams.set(/* SITE */ script.dataset.endpoint === '/api/giveaway' ? 'return_to' : 'return_url',back.pathname + back.search);
      location.assign(login.href); return;
    }
    if (lock === 'email' && siteMode) {
      if (el('email-consent').checked) await optIn('email');
      else { notice(t.email_consent); focusArea(el('email-consent')); }
      return;
    }
    if (lock === 'email' || lock === 'error') { notice(''); await load(); return; }
    if (lock || !view || view.entered) return;
    if (!view.whatnotDone) { showEligibility(); return; }
    await mutate({intent:'enter',expectedDay:view.day},t.plus_one);
  }
  async function handleMethod(event, method) {
    const realSocial = ['facebook','instagram','discord'].includes(method) && mode === 'live' && !gate() &&
      view.entered && !view.claimed.includes(method) && !writing && !reading && Date.now() < Date.parse(view.closesAt);
    if (!realSocial) event.preventDefault();
    if (writing || reading) return;
    if (gate()) { notice(el('intro').textContent); focusArea(join); return; }
    if (mode === 'live' && Date.now() >= Date.parse(view.closesAt)) { await load(); notice(t.change_day); return; }
    if (method === 'whatnot' && byMethod.whatnot.hasAttribute('data-complete') && !el('whatnot-again').hidden) { notice(t.whatnot_again); focusArea(el('whatnot-again-link')); return; }
    if (byMethod[method].hasAttribute('data-complete')) { notice(t.already); return; }
    if (method === 'whatnot') { showEligibility(); return; }
    if ((method === 'share' && !view.shareEntries) || (method === 'referral' && !view.referralEntries)) { notice(t.off); return; }
    if (method === 'purchase') { showExtra(method); return; }
    if (!view.entered) { notice(t.join_first); focusArea(join); return; }
    if (['facebook','instagram','discord'].includes(method)) { await mutate({intent:'social',network:method},t.saved_bonus); return; }
    if (method === 'share' && mode === 'live' && navigator.share) {
      const day = view.day;
      try {
        await navigator.share({title:document.getElementById('cbg-title').textContent, url:referralLink() || 'https://cardbit.com/?giveaway=open'});
        if (view?.day === day) await mutate({intent:'share'},t.saved_bonus);
        else notice(t.change_day);
      } catch (err) { if (err.name !== 'AbortError') notice(t.share_problem); }
      return;
    }
    showExtra(method);
  }
  dialog.addEventListener('click', event => {
    if (event.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
      return;
    }
    const target = event.target.closest('[data-cbg-method],[data-cbg-act],[data-cbg-close],[data-cbg-extra-link]');
    if (!target) return;
    if (target.hasAttribute('data-cbg-close')) { dialog.close(); return; }
    if (target.dataset.cbgMethod) { void handleMethod(event,target.dataset.cbgMethod); return; }
    if (target === join) { void handleJoin(); return; }
    if (target.dataset.cbgAct === 'email' || target.dataset.cbgAct === 'sms') { void optIn(target.dataset.cbgAct); return; }
    if (target === visit) {
      const sample = mode === 'sample';
      if (sample || writing || reading || gate() || !eligibleForm || !region.value || !el('adult').checked) event.preventDefault();
      if (writing || reading || gate() || !eligibleForm) return;
      if (!sample && (!region.value || !el('adult').checked)) { notice(t.state_needed); focusArea(region.value ? el('adult') : region); return; }
      if (nameNeeded()) { el('wn-name').hidden = false; notice(t.wn_next); focusArea(el('wn-user')); return; } // the link opens Whatnot; nothing counts yet
      void mutate({intent:'whatnot',adult:el('adult').checked,region:region.value,ref:referredBy()},t.saved_whatnot);
      return;
    }
    if (target === wnJoin) { // the link itself opens Whatnot; the tap is counted by cardbit-site-pulse.js
      if (stepOpened() || !eligibleForm) return;
      inviteOpened = true; paintStep(); notice(''); focusStep();
      return;
    }
    if (target === wnUnlock) { unlockWithName(); return; }
    if (target === extraLink && activeExtra === 'share' && mode === 'live') {
      extraButton.hidden = false; extraButton.dataset.action = 'shared'; extraButton.textContent = t.share_confirm; return;
    }
    if (target === extraButton && extraButton.dataset.action === 'shared' && activeExtra === 'share') {
      void mutate({intent:'share'},t.saved_bonus);
    } else if (target === extraButton && extraButton.dataset.action === 'copy') {
      const address = referralLink();
      if (address) Promise.resolve().then(() => navigator.clipboard.writeText(address)).then(() => notice(t.copied)).catch(() => {
        el('ref-link').select(); notice(t.manual_copy);
      });
    }
  });
  function openPanel(button) {
    if (!onHome() || dialog.open) return;
    opener = button || document.querySelector('[data-giveaway-open]');
    clearExtras(); notice(''); pastFor = ''; pastAll = false; dialog.showModal(); el('close').focus({preventScroll:true});
    render(); void load();
    timer = window.setInterval(tick,1000);
  }
  el('wn-user').addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); unlockWithName(); }
  });
  dialog.addEventListener('close', () => {
    clearInterval(timer); stage.stop(); render();
    const button = opener?.isConnected && !opener.closest('[hidden]') ? opener : document.querySelector('[data-giveaway-open]');
    if (button && onHome()) button.focus({preventScroll:true});
  });
  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-giveaway-open]');
    if (button && onHome()) { event.preventDefault(); openPanel(button); }
  });
  shortcut.querySelector('[data-cbg-dismiss]').addEventListener('click', () => {
    dismissedDay = view?.day || drawDay(); writeSession(storageKey + ':dismiss',dismissedDay);
    render(); document.querySelector('#cardbit-store [data-giveaway-open]')?.focus({preventScroll:true});
  });
  /* SITE */ // Home banner: name today's card prize (Cardbits days keep the banner's own count-up).
  let bannerPrize = null, bannerAt = 0;
  async function bannerHeads() {
    const heads = document.querySelectorAll('[data-giveaway-prize-head]');
    if (!siteMode || !heads.length) return;
    if (Date.now() - bannerAt > 300000) {
      bannerAt = Date.now();
      try { const r = await fetch(endpoint + '?view=prompt', { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } }); bannerPrize = r.ok ? (await r.json()).prizeInfo || null : null; if (bannerPrize) knownPrize = bannerPrize; } catch { bannerPrize = null; }
    }
    if (bannerPrize?.kind !== 'card' || !bannerPrize.title) return;
    const name = prizeName(bannerPrize); // "Win Mega Darkrai ex", never the set, number or finish (Trevor, Dec 9 2026)
    document.querySelectorAll('[data-giveaway-prize-head]').forEach(h => {
      if (h.dataset.prize === name) return;
      h.dataset.prize = name; h.replaceChildren('Win ', Object.assign(document.createElement('span'), { className: 'cbh-prize-name', textContent: name }));
      if (bannerPrize.bits > 0) h.append(Object.assign(document.createElement('small'), { className: 'cbh-prize-worth', textContent: 'Worth ' + count(bannerPrize.bits) + ' Cardbits' }));
    });
    // The banner's center shows the prize card instead of the 10,000 Cardbits token (cardbit-hero-scenes.js reads this).
    if (bannerPrize.image && window.CardbitGiveawayPrize?.src !== bannerPrize.image) {
      const src = bannerPrize.image, cut = await stage.trim(src).catch(() => null);
      window.CardbitGiveawayPrize = { src, url: cut || src, title: name };
      window.dispatchEvent(new CustomEvent('cardbit:giveaway-prize'));
    }
  }
  function routeChanged() {
    void bannerHeads(); /* SITE */ paintBar(); void barLoad();
    const home = onHome();
    if (!home && dialog.open) dialog.close();
    const requested = onlySample || new URLSearchParams(location.search).get('giveaway') === 'open';
    if (home && !wasHome && requested) { openPanel(null); /* SITE */ if (!onlySample) try { const u = new URL(location.href); u.searchParams.delete('giveaway'); u.searchParams.delete('whatnot'); history.replaceState(history.state,'',u.pathname + u.search + u.hash); } catch {} } // open once: a refresh must not reopen it
    wasHome = home; render();
  }
  window.addEventListener('cardbit:storefront-rendered',routeChanged);
  window.addEventListener('popstate',routeChanged); window.addEventListener('hashchange',routeChanged);
  /* SITE */ if (script.dataset.endpoint === '/api/giveaway') window.matchMedia('(max-width: 640px)').addEventListener?.('change',routeChanged);
  document.addEventListener('visibilitychange',() => { if (!document.hidden && dialog.open) { clock(); void load(); } });
  window.addEventListener('pageshow',event => { if (event.persisted && dialog.open) void load(); });
  dismissedDay = readSession(storageKey + ':dismiss') || '';
  referredBy(); routeChanged();
})();
