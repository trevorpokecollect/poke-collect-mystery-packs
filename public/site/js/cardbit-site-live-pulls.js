/* Cardbit site: Live Pulls, upgraded (approved by Trevor, Nov 25 2026).
   Works on top of the storefront's own feed (cardbit-storefront.js keeps rendering the list and
   choosing pulls). This file only presents it:
   - new pulls slide in face down and flip over, with a glow in their tier color
   - Epic and Legendary pulls get a "Big Hit" badge and, at most once every 20 seconds, a short
     spotlight over the section (only while it is on screen; never with reduced motion)
   - a "Latest Hit" tile (Trevor, Dec 1: was "Biggest Hit Today"): the most recent Epic or Legendary pull, from
     /api/recent?hit=1 (revealed, paid pulls only). With no Epic or Legendary pull yet it shows the
     highest-Cardbits card in the packs' Top Chases as "Top Hit Right Now", so the tile never drops out (Nov 27).
   - the tile and the spotlight play over a live stage like the pack opening: GPU nebula tinted to the tier,
     turning light rays, shockwaves and rising sparks, with a foil card that flips in when a new hit lands.
   - reactions (Dec 1 2026): the collector's own emote reaction from their results screen (or the top reaction) sits
     on the card's corner with the reaction count; tap it to play it.
   - React button (Trevor, Dec 21 2026): under every Live Pulls and Biggest Hits Today tile, everyone's reactions and a
     tap to add yours (CardbitEmotes.pullPop). With it on, the corner shows only the collector's own reaction.
   - who pulled it (Trevor, Dec 1 2026): under each live pull, the collector's icon (with their Pack Pass frame) and the
     same anonymous "Collector XXXX" name chat and the Leaderboard use, linking to their public profile. Private
     profiles show an anonymous "Private Collector" badge. Never real names, emails or retail values. */
(() => {
  'use strict';
  const RANK = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, master: 4, mythic: 5 };
  const NAMES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];
  const COLORS = ['#f4f7ff', '#62e987', '#538fff', '#b47aff', '#ff9b3c', '#ff2bd6'];
  const SPOT_GAP = 20000;
  const script = document.currentScript;
  const BACK = script?.dataset.back || '';
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => motion.matches;

  /* Live stage behind the Latest Hit tile and the spotlight: nebula sky (CardbitStage.backdrop, own small canvas),
     rays, shockwaves and sparks drawn in 2D on top. Runs only while on screen and visible; reduced motion = one still frame. */
  function hitStage(host) {
    const cv = document.createElement('canvas'); cv.className = 'cbx-fx'; cv.setAttribute('aria-hidden', 'true'); host.prepend(cv);
    const g = cv.getContext('2d'), bgSt = { own: true }, P = [], waves = [];
    let W = 0, H = 0, raf = 0, want = false, seen = false, last = 0, T = 0, nextWave = 1.4, burst = 0, color = COLORS[4], rank = 4, gpu = true;
    // Speed pass (Dec 14 2026): size from the ResizeObserver's own report, not a fresh page measure (forced layout).
    function size(es) { const b = es?.[es.length - 1]?.borderBoxSize?.[0], r = b ? { width: b.inlineSize, height: b.blockSize } : host.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); if (!r.width) return; if (r.width === W && r.height === H) return; W = r.width; H = r.height; cv.width = Math.round(W * d); cv.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0); if (!raf) draw(0, performance.now()); }
    new ResizeObserver(size).observe(host);
    new IntersectionObserver(es => { seen = es[0].isIntersecting; tick(); }, { threshold: 0.05 }).observe(host);
    document.addEventListener('visibilitychange', () => tick());
    const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + Math.max(0, Math.min(1, a)) + ')'; };
    function card() {
      const im = host.querySelector('img'), b = host.getBoundingClientRect();
      if (!im || !b.width) return [W / 2, H * .42, H * .4];
      const a = im.getBoundingClientRect(); return [a.left - b.left + a.width / 2, a.top - b.top + a.height / 2, a.height || H * .4];
    }
    function spark(x, y, out) { const a = out ? Math.random() * Math.PI * 2 : -Math.PI / 2 + (Math.random() - .5) * 1.2, v = out ? 60 + Math.random() * 220 : 18 + Math.random() * 40; P.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 1.2 + Math.random() * 1.4, s: 1.4 + Math.random() * 2.4, c: Math.random() < .3 ? '#ffffff' : color }); }
    function draw(dt, now) {
      if (!W) return; const [cx, cy, ch] = card();
      g.clearRect(0, 0, W, H);
      let sky = false;
      if (gpu && window.CardbitStage?.backdrop) { try { sky = window.CardbitStage.backdrop(g, now, { Wd: W, Ht: H, cx, cy, color, energy: .45 + .2 * Math.sin(T * 1.3) + burst * .5, burst, floor: false, res: 520, reduced: reduced(), state: bgSt }); } catch { sky = false; } if (!sky) gpu = false; }
      if (!sky) { const bg = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) * .8); bg.addColorStop(0, hexA(color, .22)); bg.addColorStop(1, '#061015'); g.fillStyle = bg; g.fillRect(0, 0, W, H); }
      g.save(); g.globalCompositeOperation = 'lighter';
      // turning light rays from behind the card
      const len = Math.max(W, H) * 1.05, n = 16, ra = (rank >= 4 ? .26 : .17) * (1 + burst * 1.4);
      g.save(); g.translate(cx, cy); g.rotate(T * .22);
      for (let i = 0; i < n; i++) { g.rotate(Math.PI * 2 / n); const w = i % 2 ? .05 : .09, gr = g.createLinearGradient(0, 0, len, 0); gr.addColorStop(0, hexA(color, ra)); gr.addColorStop(.6, hexA(color, ra * .25)); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(len, -len * w); g.lineTo(len, len * w); g.fill(); }
      g.restore();
      // bloom behind the card
      const br = ch * (.85 + .08 * Math.sin(T * 2.1)), bl = g.createRadialGradient(cx, cy, 0, cx, cy, br); bl.addColorStop(0, hexA(color, .42 + burst * .4)); bl.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = bl; g.fillRect(cx - br, cy - br, br * 2, br * 2);
      // shockwaves
      if (dt) { nextWave -= dt; if (nextWave <= 0) { nextWave = rank >= 4 ? 2.6 : 3.4; waves.push({ r: ch * .32, a: .8 }); } }
      for (let i = waves.length - 1; i >= 0; i--) { const w = waves[i]; w.r += (Math.max(W, H) * .75 - w.r) * Math.min(1, dt * 1.6) + dt * 40; w.a -= dt * .55; if (w.a <= 0) { waves.splice(i, 1); continue; }
        g.strokeStyle = hexA(color, w.a * .35); g.lineWidth = 9 * w.a + 2; g.beginPath(); g.arc(cx, cy, w.r, 0, Math.PI * 2); g.stroke();
        g.strokeStyle = hexA('#ffffff', w.a * .7); g.lineWidth = 1.4; g.beginPath(); g.arc(cx, cy, w.r, 0, Math.PI * 2); g.stroke(); }
      // rising sparks around the card
      if (dt) { let k = (rank >= 4 ? 26 : 16) * dt; for (; k > 0; k--) if (k >= 1 || Math.random() < k) spark(cx + (Math.random() - .5) * ch * .9, cy + (Math.random() - .3) * ch * .7, false); }
      const sprite = window.CardbitStage?.glow;
      for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; p.life += dt; if (p.life >= p.max) { P.splice(i, 1); continue; } p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.pow(.2, dt); p.vy = p.vy * Math.pow(.35, dt) - 14 * dt;
        const a = Math.sin(Math.PI * p.life / p.max); g.globalAlpha = a; const gs = p.s * 6;
        if (sprite) g.drawImage(sprite(p.c), p.x - gs / 2, p.y - gs / 2, gs, gs); else { g.fillStyle = p.c; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); } }
      g.globalAlpha = 1; g.restore();
      // keep the text readable: darken under the card
      const sc = g.createLinearGradient(0, cy + ch * .35, 0, H); sc.addColorStop(0, 'rgba(3,9,11,0)'); sc.addColorStop(1, 'rgba(3,9,11,.82)'); g.fillStyle = sc; g.fillRect(0, cy + ch * .35, W, H);
      burst = Math.max(0, burst - dt * 1.1);
    }
    function frame(now) { raf = 0; if (!running()) return; const lite = window.CardbitStage?.lite, gate = window.CardbitStage?.frameGate; if (gate && !gate(now)) { raf = requestAnimationFrame(frame); return; } /* Safari lite mode: same 60/30 fps frames as the banner */ const dt = last ? Math.min(lite ? .067 : .05, (now - last) / 1000) : 1 / 60; last = now; T += dt; draw(dt, now); raf = requestAnimationFrame(frame); }
    const running = () => want && seen && !document.hidden && !reduced();
    function tick() { if (running()) { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } } else if (raf) { cancelAnimationFrame(raf); raf = 0; } if (!running() && W) draw(0, performance.now()); }
    return {
      set(c, r) { color = c; rank = r; },
      reveal() { burst = 1; waves.push({ r: 10, a: 1 }, { r: 4, a: .7 }); const [cx, cy] = card(); if (!reduced()) for (let i = 0; i < 46; i++) spark(cx, cy, true); },
      start() { want = true; host.classList.add('cbx-fx-on'); tick(); },
      stop() { want = false; tick(); }
    };
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeSrc = v => { try { const u = new URL(String(v || ''), location.href); return /^(?:https?|blob):$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };

  // Collector badge under a live pull. Colors match the Leaderboard and chat initials.
  const FACE = { cobalt: ['#4057F5', '#FAF8F3'], apricot: ['#FFB65C', '#17213B'], navy: ['#17213B', '#FAF8F3'], mint: ['#3DD6A3', '#17213B'],
    berry: ['#C2417A', '#FAF8F3'], sky: ['#5FC3F2', '#17213B'], violet: ['#7A52E0', '#FAF8F3'], ember: ['#E8553B', '#FAF8F3'] };
  const LOCK = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M12 2a5 5 0 0 1 5 5v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v3h6V7a3 3 0 0 0-3-3z"/></svg>';
  function whoHtml(c) {
    if (!c) return '<span class="cbx-who is-private"><span class="cbx-who-av">' + LOCK + '</span><span class="cbx-who-name">Private Collector</span></span>';
    const name = String(c.name || 'Collector');
    const url = c.iconId && (window.CardbitRewardIcons || {})[c.iconId];
    const [bg, fg] = FACE[c.color] || ['#202b2e', '#b6c4c5'];
    const face = url
      ? '<img class="cbx-who-av" alt="" width="22" height="22" style="background:#17213B" src="' + esc(url) + '">'
      : '<span class="cbx-who-av" style="background:' + bg + ';color:' + fg + '">' + esc(name.replace(/^Collector\s*/, '').slice(-2)) + '</span>';
    const framed = window.CardbitPass?.wrap ? window.CardbitPass.wrap(face, c.ring || c.tier || null, true, c.noScarf) : face;
    const href = /^\/collector\/[a-f0-9]+$/.test(c.profile || '') ? c.profile : '';
    const inner = framed + '<span class="cbx-who-name">' + esc(name) + '</span>';
    return href ? '<a class="cbx-who" href="' + esc(href) + '" aria-label="Pulled by ' + esc(name) + ', view profile">' + inner + '</a>'
      : '<span class="cbx-who">' + inner + '</span>';
  }

  function rankOf(text) {
    const k = String(text || '').trim().toLowerCase();
    return Object.hasOwn(RANK, k) ? RANK[k] : -1;
  }
  function tierOfCard(a) {
    const badge = a.querySelector('.cb-tier-badge');
    const r = rankOf(badge?.textContent);
    if (r >= 0) return r;
    const color = (a.style.getPropertyValue('--cb-pull-tier') || '').trim().toLowerCase();
    const i = COLORS.indexOf(color);
    return color === '#ffb65c' ? 4 : i;
  }

  let todayCache = null; // last Biggest Hits Today list, so a re-rendered feed shows it at once
  function mount(section) {
    if (section.dataset.cbxLive) return;
    const list = section.querySelector('[data-feed-items]');
    const heading = section.querySelector('.cb-feed-heading');
    if (!list || !heading) return;
    section.dataset.cbxLive = '1';
    section.classList.add('cbx-lp');

    const title = heading.querySelector('h2');
    if (title && !heading.querySelector('.cbx-live')) {
      const live = document.createElement('span');
      live.className = 'cbx-live';
      live.textContent = 'Live';
      title.after(live);
    }

    const body = document.createElement('div');
    body.className = 'cbx-lp-body';
    const hit = document.createElement('aside');
    hit.className = 'cbx-hit';
    hit.hidden = true;
    hit.setAttribute('aria-label', 'Latest Hit');
    const rail = document.createElement('div');
    rail.className = 'cbx-rail';
    heading.after(body);
    rail.append(list);
    if (!list.hasAttribute('tabindex')) { list.tabIndex = 0; list.setAttribute('aria-label', 'Live Pulls, scroll sideways for more'); }
    body.append(hit, rail);

    const spot = document.createElement('div');
    spot.className = 'cbx-spot';
    spot.setAttribute('aria-hidden', 'true');
    section.append(spot);

    let seen = null, lastSpot = 0, onScreen = false, spotTimer = 0;
    const hitFx = hitStage(hit), spotStage = hitStage(spot);
    new IntersectionObserver(es => { onScreen = es[0].isIntersecting; }, { threshold: 0.35 }).observe(section);

    // Who pulled each live card, keyed by the feed ref (the pull id). Unknown refs trigger one extra read.
    const who = new Map(), asked = new Set();
    let whoAt = 0, whoTimer = 0;
    function drawWho(li) {
      const ref = li.dataset.feedRef;
      if (!who.has(ref)) { li.querySelector(':scope > .cbx-who')?.remove(); li.classList.remove('cbx-has-who'); return; }
      const html = whoHtml(who.get(ref));
      const old = li.querySelector(':scope > .cbx-who');
      if (old && old.dataset.html === html) return;
      old?.remove();
      li.insertAdjacentHTML('beforeend', html);
      li.lastElementChild.dataset.html = html;
      li.classList.add('cbx-has-who');
    }
    const rx = new Map();
    function learn(pulls) {
      for (const p of Array.isArray(pulls) ? pulls : []) {
        if (p && typeof p.id === 'string' && 'collector' in p) who.set(p.id, p.collector && typeof p.collector === 'object' ? p.collector : null);
        if (p && typeof p.id === 'string' && 'reactions' in p) rx.set(p.id, p.reactions && typeof p.reactions === 'object' ? p.reactions : null);
      }
    }
    const reactOn = () => !!window.CardbitEmotes?.pullReactOn?.();
    const isPull = id => /^[a-z0-9]{8,40}$/i.test(id || ''); // sample rows (before any real pull) can't take reactions
    function drawReact(li, id, name) {
      let b = li.querySelector(':scope > .cbx-react');
      if (!reactOn() || !isPull(id)) { b?.remove(); return; }
      const r = window.CardbitEmotes.pullState(id, rx.get(id));
      // The collector's own reaction counts too, so the number matches the one inside the React window.
      const pills = (Array.isArray(r?.pills) ? r.pills : []).filter(p => /^[a-z0-9-]+$/.test(p?.art || '')).map(p => ({ ...p }));
      if (r?.owner && /^[a-z0-9-]+$/.test(r.owner.art || '')) {
        const same = pills.find(p => p.emote === r.owner.emote);
        if (same) same.n++; else pills.push({ ...r.owner, n: 1 });
      }
      const n = pills.reduce((a, p) => a + (p.n | 0), 0), mine = !!(r && (r.mine || pills.some(p => p.mine)));
      const face = art => '<img alt="" width="22" height="22" src="/site/img/pass/emotes/still/' + art + '.svg" loading="lazy" decoding="async">';
      const html = n ? '<span class="cbx-react-f">' + pills.slice(0, 3).map(p => face(p.art)).join('') + '</span><b>' + (n > 999 ? '999+' : n) + '</b>' : '<span class="cbx-react-f">' + face('latch-hype') + '</span><b>React</b>';
      if (!b) {
        b = document.createElement('button');
        b.type = 'button'; b.className = 'cbx-react'; b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
        b.addEventListener('click', () => window.CardbitEmotes.pullPop(b, id, b.dataset.name, rx.get(id)));
      }
      if (li.lastElementChild !== b) li.append(b);
      b.dataset.name = name;
      if (b.dataset.html !== html) { b.innerHTML = html; b.dataset.html = html; }
      b.classList.toggle('is-mine', mine); b.classList.toggle('is-empty', !n);
      const label = 'React to ' + name + (n ? ', ' + n + (n === 1 ? ' Reaction' : ' Reactions') : '') + (mine ? ', You Reacted' : '');
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
    }
    const reactLive = li => drawReact(li, li.dataset.feedRef, li.querySelector('.cb-pull-name')?.textContent || 'This Pull');
    const reactToday = () => todayList.querySelectorAll(':scope > li').forEach(li => drawReact(li, li.dataset.bht, li.querySelector('.cbx-bht-name')?.textContent || 'This Pull'));
    function drawRx(li) {
      const r = rx.get(li.dataset.feedRef);
      const on = reactOn(), many = !on && r && r.total > 1;
      const top = r && (r.owner || (!on && Array.isArray(r.pills) && r.pills[0])) || null;
      const art = top && typeof top.art === 'string' && /^[a-z-]+$/.test(top.art) ? top.art : '';
      const html = art ? '<button type="button" class="cbem-replay cbx-rx" title="' + (r.owner ? 'Their Reaction' : 'Reactions') + '" aria-label="' + (r.owner ? 'The Collector Reacted' : 'Reactions') + (many ? ', ' + r.total + ' Reactions' : '') + '. Play It">' +
        '<img class="cbem-img" alt="" width="30" height="30" data-cbem-art="' + art + '" src="/site/img/pass/emotes/still/' + art + '.svg" loading="lazy">' + (many ? '<b>' + Math.min(99, r.total | 0) + '</b>' : '') + '</button>' : '';
      const old = li.querySelector(':scope > .cbx-rx');
      if (old && old.dataset.html === html) return;
      old?.remove();
      if (!html) return;
      li.insertAdjacentHTML('beforeend', html);
      li.lastElementChild.dataset.html = html;
    }
    function askWho(items) {
      const missing = items.filter(li => !who.has(li.dataset.feedRef) && !asked.has(li.dataset.feedRef));
      if (!missing.length || whoTimer) return;
      whoTimer = setTimeout(() => { whoTimer = 0; missing.forEach(li => asked.add(li.dataset.feedRef)); readHit(); }, Math.max(800, 15000 - (Date.now() - whoAt)));
    }

    function decorate(li, fresh) {
      const a = li.querySelector('.cb-feed-card');
      if (!a) return -1;
      drawWho(li); drawRx(li); reactLive(li);
      const r = tierOfCard(a);
      li.classList.remove('cbx-r0', 'cbx-r1', 'cbx-r2', 'cbx-r3', 'cbx-r4', 'cbx-r5');
      if (r >= 0) { li.classList.add('cbx-r' + r); li.style.setProperty('--cbx-tc', COLORS[r]); }
      const scan = a.querySelector('.cb-mini-scan');
      if (scan && BACK && !scan.querySelector('.cbx-back')) {
        const back = document.createElement('img');
        back.className = 'cbx-back'; back.alt = ''; back.src = BACK; back.decoding = 'async';
        scan.append(back);
      }
      if (r >= 3 && !a.querySelector('.cbx-badge')) {
        const b = document.createElement('span');
        b.className = 'cbx-badge' + (r === 5 ? ' is-mythic' : ''); b.textContent = r === 5 ? 'Mythic Hit' : 'Big Hit'; b.setAttribute('aria-hidden', 'true');
        a.prepend(b);
      }
      if (fresh && !reduced()) {
        li.classList.add('cbx-new');
        // Wait for the card flip (the longest part), not the 0.5 s slide: removing the class early cut the flip short
        // and snapped the card face up (Dec 12 2026). A timer backs it up when the tab is in the background.
        const done = () => { li.classList.remove('cbx-new'); li.removeEventListener('animationend', end); };
        const end = e => { if (e.animationName === 'cbx-flip') done(); };
        li.addEventListener('animationend', end);
        setTimeout(done, 1400);
      }
      return r;
    }

    function process() {
      const items = [...list.querySelectorAll(':scope > li[data-feed-ref]')];
      const refs = new Set(items.map(li => li.dataset.feedRef));
      let best = null;
      for (const li of items) {
        const fresh = seen !== null && !seen.has(li.dataset.feedRef);
        const r = decorate(li, fresh);
        if (fresh && r >= 3 && (!best || r > best.r)) best = { li, r };
      }
      if (best) spotlight(best.li, best.r);
      if (whoAt) askWho(items);
      // Placeholders (no data-feed-ref) don't count as seen, so the first real pulls to load don't all flip in as "new".
      if (items.length) seen = refs;
      if (!liveHit) feedHit(items);
    }

    function spotlight(li, r) {
      if (reduced() || !onScreen || document.hidden || Date.now() - lastSpot < SPOT_GAP) return;
      const a = li.querySelector('.cb-feed-card');
      const src = safeSrc(a?.querySelector('.cb-mini-scan img:not(.cbx-back)')?.src);
      if (!src) return;
      lastSpot = Date.now();
      const name = a.querySelector('.cb-pull-name')?.textContent || '';
      const pack = [...(a.querySelector('.cb-pull-meta')?.childNodes || [])].filter(n => !(n.nodeType === 1 && (n.classList.contains('cb-tier-badge') || n.getAttribute('aria-hidden')))).map(n => n.textContent).join('').replace(/^\s*·\s*/, '').trim();
      spot.style.setProperty('--cbx-tc', COLORS[r]);
      spot.innerHTML = '<i class="cbx-rays"></i><div class="cbx-spot-in"><strong>' + esc(NAMES[r]) + ' Pull!</strong><img alt="" src="' + esc(src) + '"><span>' + esc([name, pack].filter(Boolean).join(' · ')) + '</span></div>';
      spot.classList.add('on');
      spotStage.set(COLORS[r], r); spotStage.start(); spotStage.reveal();
      clearTimeout(spotTimer);
      spotTimer = setTimeout(() => { spot.classList.remove('on'); setTimeout(() => spotStage.stop(), 350); }, 2600);
    }
    spot.addEventListener('click', () => { spot.classList.remove('on'); spotStage.stop(); });

    // Latest Hit
    let liveHit = null;
    // Trevor, Dec 11 2026 (3:13 PM CT): "get rid of the Latest Hit because that's irrelevant now" (Biggest Hits Today
    // covers it). The tile stays switched off everywhere; Live Pulls is just the moving row of cards.
    const SHOW_HIT = false;
    function drawHit(h) {
      if (!h || !SHOW_HIT) { hit.hidden = true; section.classList.remove('cbx-has-hit'); hitFx.stop(); return; }
      const key = [h.label, h.name, h.src, h.meta, h.when].join('|');
      if (hit.dataset.key === key) return;
      const card = [h.name, h.src].join('|'), isNew = hit.dataset.card !== undefined && hit.dataset.card !== card;
      hit.dataset.key = key; hit.dataset.card = card;
      const tc = h.color || COLORS[Math.max(0, h.r)];
      hit.style.setProperty('--cbx-tc', tc);
      const chip = h.r >= 0 ? '<span class="cbx-hit-tier">' + esc(NAMES[h.r]) + '</span>' : '';
      const inner = '<i class="cbx-rays" aria-hidden="true"></i><span class="cbx-hit-label">' + esc(h.label) + '</span>' +
        '<span class="cbx-hit-card"><img alt="' + esc(h.name) + '" src="' + esc(h.src) + '" loading="lazy" decoding="async"></span>' + chip +
        '<strong class="cbx-hit-name">' + esc(h.name) + '</strong><span class="cbx-hit-meta">' + esc(h.meta) + '</span>' +
        (h.when ? '<span class="cbx-hit-when">' + esc(h.when) + '</span>' : '');
      [...hit.children].forEach(n => { if (!n.classList.contains('cbx-fx')) n.remove(); });
      hit.insertAdjacentHTML('beforeend', h.href ? '<a href="' + esc(h.href) + '">' + inner + '</a>' : inner);
      hit.hidden = false;
      section.classList.add('cbx-has-hit');
      hitFx.set(tc, h.r < 0 ? 4 : h.r); hitFx.start();
      if (isNew && !reduced()) { hit.classList.remove('cbx-hit-in'); void hit.offsetWidth; hit.classList.add('cbx-hit-in'); hitFx.reveal(); }
    }
    // Highest Cardbits offer among the pack tiles' Top Chases (same cards and amounts the page already shows).
    function poolHit() {
      let best = null;
      for (const a of document.querySelectorAll('#cardbit-store .cb-chase-link')) {
        const amount = Number((a.querySelector('.cb-pull-amount')?.textContent || '').replace(/[^\d]/g, ''));
        const src = safeSrc(a.querySelector('.cb-mini-scan img')?.src);
        if (src && amount > 0 && (!best || amount > best.amount)) best = { amount, src, a };
      }
      if (!best) return null;
      return { label: 'Top Hit Right Now', r: -1, color: '#00e6e1', src: best.src, name: best.a.querySelector('.cb-pull-name')?.textContent || '', meta: best.amount.toLocaleString('en-US') + ' Cardbits', href: best.a.getAttribute('href') || '' };
    }
    function feedHit(items) {
      const top = poolHit();
      if (top) return drawHit(top);
      let best = null;
      for (const li of items) {
        const a = li.querySelector('.cb-feed-card');
        const r = a ? tierOfCard(a) : -1;
        const src = safeSrc(a?.querySelector('.cb-mini-scan img:not(.cbx-back)')?.src);
        if (src && (!best || r > best.r)) best = { r, src, a };
      }
      if (!best || best.r < 2) return drawHit(null);
      drawHit({ label: 'Top Hit Right Now', r: best.r, src: best.src, name: best.a.querySelector('.cb-pull-name')?.textContent || '', meta: NAMES[best.r] || '', href: best.a.getAttribute('href') || '' });
    }
    function ago(iso) {
      const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
      if (!Number.isFinite(s)) return '';
      if (s < 60) return 'Just Now';
      if (s < 3600) return Math.floor(s / 60) + 'm Ago';
      if (s < 172800) return Math.floor(s / 3600) + 'h Ago';
      return Math.floor(s / 86400) + 'd Ago';
    }
    // Pull of the Week (Dec 6 2026): last week's winning hit, all week, in a strip under the Live Pulls heading. With no
    // winner yet, the strip invites everyone to this week's open vote instead (Dec 7 2026).
    function drawPotw(p) {
      let el = section.querySelector('.cbx-potw');
      const o = p && p.open;
      const src = safeSrc(p?.name ? p.image : o?.images?.[0]);
      if (!p || !src || (!p.name && !o)) { if (el) el.remove(); return; }
      if (!el) { el = document.createElement('a'); el.className = 'cbx-potw'; heading.after(el); }
      el.href = '/rewards#potw';
      el.setAttribute('aria-label', p.name ? 'Pull of the Week: ' + p.name + ', pulled by ' + p.owner + '. See this week\u2019s vote.' : 'Pull of the Week: vote for last week\u2019s best hit.');
      el.innerHTML = '<span class="cbx-potw-rays" aria-hidden="true"></span><span class="cbx-potw-card"><img src="' + esc(src) + '" alt="" width="52" height="72" loading="lazy"></span>' +
        '<span class="cbx-potw-copy"><b class="cbx-potw-k"><img src="/site/img/badges/potw-win.webp" alt="" width="20" height="20">Pull of the Week</b>' +
        (p.name
          ? '<span class="cbx-potw-n">' + esc(p.name) + '</span><span class="cbx-potw-s">Pulled by <b>' + esc(p.owner) + '</b> · ' + esc(String(p.votes)) + (p.votes === 1 ? ' Vote' : ' Votes') + '</span></span>'
          : '<span class="cbx-potw-n">Vote for Last Week\u2019s Best Hit</span><span class="cbx-potw-s">' + esc(String(o.count)) + (o.count === 1 ? ' Hit' : ' Hits') + ' Up for a Vote</span></span>') +
        (o ? '<span class="cbx-potw-go">Vote This Week</span>' : '');
    }
    /* Biggest Hits Today (Trevor, Dec 11 2026: "a Biggest Hits Today above the live feed"): today's most valuable real
       pulls since midnight Central, best first, in a strip right under the Big Chases bar. Same card tiles as Live Pulls:
       tier glow, Card Shop value in Cardbits, the pack, who pulled it and when. A tile opens that pack's page. The list
       comes with the minute read below (&today=1); with nothing pulled yet today the strip stays hidden. */
    const today = document.createElement('section');
    today.className = 'cbx-bht'; today.hidden = true;
    today.setAttribute('aria-labelledby', 'cbx-bht-title');
    today.innerHTML = '<div class="cbx-bht-head"><h2 id="cbx-bht-title">Biggest Hits Today</h2><span class="cbx-bht-sub">Top Pulls Since Midnight CT</span></div><ol class="cbx-bht-list" tabindex="0" aria-label="Biggest Hits Today, best first"></ol>';
    // Placement (Trevor, Dec 11 2026, 1:59 PM CT: "move biggest hits under the new chase banner"): right under the Big
    // Chases bar, else above Shop Packs, else at the top of Live Pulls. A re-rendered home drops any older copy first.
    const stack = section.closest('.cb-home-stack');
    stack?.querySelectorAll(':scope > .cbx-bht').forEach(el => el.remove());
    // Trevor, Dec 11 2026 (3:13 PM CT): Live Pulls moves back up, right under Biggest Hits Today (above Shop Packs),
    // as a smaller row that fits more cards (cardbit-site-live-pulls.css, .cbx-lp-top).
    const placeToday = () => {
      const reel = stack?.querySelector(':scope > [data-cbcr]'), shop = stack?.querySelector(':scope > #cb-pack-counter');
      if (reel) { if (reel.nextElementSibling !== today) reel.after(today); }
      else if (shop) { if (shop.previousElementSibling !== today) shop.before(today); }
      else if (today.parentElement !== section) section.insertBefore(today, section.firstChild);
      if (today.parentElement === stack && section.parentElement === stack && today.nextElementSibling !== section) today.after(section);
      if (section.parentElement === stack) section.classList.add('cbx-lp-top');
    };
    placeToday();
    const todayList = today.querySelector('ol');
    let todayIds = null;
    const packLink = id => {
      const a = document.querySelector('#cardbit-store a[data-cb-route="packs/' + CSS.escape(String(id)) + '"]');
      return a?.getAttribute('href') || '/packs/' + encodeURIComponent(id);
    };
    const packName = (id, fallback) => document.querySelector('[data-edition-info="' + CSS.escape(String(id || '')) + '"] h3')?.textContent || fallback || '';
    function drawToday(rows) {
      const list = (Array.isArray(rows) ? rows : []).filter(p => p && typeof p.id === 'string' && safeSrc(p.image) && Number(p.value) > 0).slice(0, 6);
      if (!list.length) { today.hidden = true; todayIds = new Set(); todayList.textContent = ''; return; }
      const parts = list.map((p, i) => {
        const r = rankOf(p.tier), color = COLORS[r] || COLORS[0];
        const bits = Math.round(Number(p.value)).toLocaleString('en-US') + ' Cardbits';
        const pack = packName(p.packId, p.packName), when = ago(p.at);
        const who = p.collector ? String(p.collector.name || 'Collector') : 'Private Collector';
        const label = ['Number ' + (i + 1), p.name, NAMES[r] || p.tier || '', bits, pack, 'Pulled by ' + who, when].filter(Boolean).join(', ');
        const html = '<li class="cbx-bht-item' + (i === 0 ? ' is-top' : '') + (r >= 0 ? ' cbx-r' + r : '') + '" data-bht="' + esc(p.id) + '" style="--cbx-tc:' + color + '">' +
          '<a class="cbx-bht-card" data-cb-route="packs/' + esc(p.packId) + '" href="' + esc(packLink(p.packId)) + '" aria-label="' + esc(label) + '">' +
          '<span class="cbx-bht-rank" aria-hidden="true">#' + (i + 1) + '</span>' +
          '<span class="cbx-bht-pic"><img src="' + esc(safeSrc(p.image)) + '" alt="" width="120" height="167" loading="lazy" decoding="async"></span>' +
          '<strong class="cbx-bht-name">' + esc(p.name) + '</strong>' +
          '<span class="cbx-bht-bits">' + esc(bits) + '</span>' +
          // Phones hide the trailing " Edition" so tier + pack fit one line (Trevor, Dec 11 2026: condense Biggest Hits).
          '<span class="cbx-bht-meta">' + [esc(NAMES[r] || p.tier || ''), pack ? esc(pack.replace(/ Edition$/, '')) + (/ Edition$/.test(pack) ? '<span class="cbx-bht-ed"> Edition</span>' : '') : ''].filter(Boolean).join(' · ') + '</span>' +
          (when ? '<span class="cbx-bht-when">' + esc(when) + '</span>' : '') + '</a>' + whoHtml(p.collector) + '</li>';
        // The same tile minus its time ("4m Ago" moves every minute) decides whether a tile on screen can stay.
        return { id: p.id, html, key: html.replace(/<span class="cbx-bht-when">[^<]*<\/span>/, '').replace(/ aria-label="[^"]*"/, ''), when, label };
      });
      const html = parts.map(x => x.html).join('');
      if (todayList.dataset.html === html) return;
      todayList.dataset.html = html;
      const before = todayIds;
      /* Tiles already on screen stay in place (Trevor, Dec 12 2026: cards blinked out for a frame). Rebuilding the list on
         every minute read threw each picture away and decoded it again, and restarted every shine at the same moment. */
      const old = new Map([...todayList.children].map(li => [li.dataset.bht, li]));
      const want = parts.map(x => {
        const li = old.get(x.id);
        if (li && li.dataset.key === x.key) {
          old.delete(x.id);
          const a = li.querySelector('.cbx-bht-card'), w = li.querySelector('.cbx-bht-when');
          if (w && x.when && w.textContent !== x.when) w.textContent = x.when;
          if (a && a.getAttribute('aria-label') !== x.label) a.setAttribute('aria-label', x.label);
          return li;
        }
        const t = document.createElement('template'); t.innerHTML = x.html;
        const n = t.content.firstElementChild; n.dataset.key = x.key; return n;
      });
      old.forEach(li => li.remove());
      want.forEach((li, i) => { if (todayList.children[i] !== li) todayList.insertBefore(li, todayList.children[i] || null); });
      todayIds = new Set(list.map(p => p.id));
      placeToday(); // the Big Chases bar can appear or leave between reads
      today.hidden = false;
      // A pull that just made the list slides in (not on the first draw, never with reduced motion).
      if (before && !reduced()) todayList.querySelectorAll(':scope > li').forEach(li => {
        if (before.has(li.dataset.bht)) return;
        li.classList.add('cbx-bht-new');
        li.addEventListener('animationend', e => { if (e.target === li) li.classList.remove('cbx-bht-new'); }, { once: true });
      });
    }

    const showToday = rows => { learn(rows); drawToday(rows); reactToday(); };
    if (todayCache) showToday(todayCache);
    // You reacted (here, or in the Pulled Card sheet), or the button was just switched on for this account.
    const reacted = () => {
      if (!section.isConnected) { window.removeEventListener('cardbit:pull-reacted', reacted); return; }
      list.querySelectorAll(':scope > li[data-feed-ref]').forEach(li => { drawRx(li); reactLive(li); });
      reactToday();
    };
    window.addEventListener('cardbit:pull-reacted', reacted);

    async function readHit() {
      if (document.hidden || !section.isConnected) return;
      try {
        const url = window.CardbitSite?.api ? window.CardbitSite.api('recent?limit=24&hit=1&hits=1&today=1') : '/api/recent?limit=24&hit=1&hits=1&today=1';
        const res = await fetch(url, { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
        if (!res.ok) return;
        const data = await res.json();
        whoAt = Date.now(); learn(data?.pulls);
        list.querySelectorAll(':scope > li[data-feed-ref]').forEach(li => { drawWho(li); drawRx(li); reactLive(li); });
        drawPotw(data?.potw);
        if ('today' in (data || {})) { todayCache = data.today; showToday(data.today); }
        // Latest Hit = the newest Epic or Legendary pull (Trevor, Dec 1 2026; replaces the highest-value-today pick).
        const p = data?.latestHit, src = safeSrc(p?.image), r = rankOf(p?.tier);
        if (!p || !src || r < 3) { liveHit = null; process(); return; }
        const pack = document.querySelector('[data-edition-info="' + CSS.escape(String(p.packId || '')) + '"] h3')?.textContent || '';
        const match = [...list.querySelectorAll('.cb-feed-card')].find(a => a.querySelector('.cb-pull-name')?.textContent === p.name);
        liveHit = { label: 'Latest Hit', r, src, name: p.name, meta: pack, when: ago(p.at), href: match?.getAttribute('href') || '' };
        drawHit(liveHit);
      } catch { /* the feed still works without the tile */ }
    }

    // The storefront's own feed read already carries each row's collector (Dec 4 2026: names flickered while the
    // separate hit read was a few seconds older than the feed, and each missing row was only asked about once).
    window.addEventListener('cardbit:live-pulls', e => { learn(e.detail); list.querySelectorAll(':scope > li[data-feed-ref]').forEach(li => { drawWho(li); drawRx(li); reactLive(li); }); });
    new MutationObserver(() => process()).observe(list, { childList: true });
    process();
    readHit();
    const poll = setInterval(() => { if (!section.isConnected) { clearInterval(poll); return; } readHit(); }, 60000);
    // a tab opened in the background skips the first read; read as soon as it's shown
    document.addEventListener('visibilitychange', () => { if (!document.hidden && section.isConnected && !liveHit) readHit(); });
  }

  // F9 (Trevor, Nov 30 2026): Recent Pulls on each pack page. The last real, paid pulls from that pack only, with
  // tier outline and how long ago. Same /api/recent feed as the home page, narrowed with ?pack=. On computers it fills
  // the column under the pack art; on phones it sits after the buy area. No names, no values.
  const wide = window.matchMedia('(min-width: 731px)');
  function agoText(iso) {
    const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (!Number.isFinite(s)) return '';
    if (s < 60) return 'Just Now';
    if (s < 3600) return Math.floor(s / 60) + 'm Ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h Ago';
    return Math.floor(s / 86400) + 'd Ago';
  }
  // The pack's id (cobalt, prism, gold, ember, amethyst) from the page itself. The address uses the friendly name
  // (/packs/mystery), which is not the id the feed stores, so ?pack=mystery found nothing and the box stayed hidden
  // on every pack but Gold (Dec 1 2026).
  function packId(detail) {
    const fromPage = detail?.querySelector('[data-cbm-qty]')?.getAttribute('data-cbm-qty') ||
      (detail?.querySelector('a[data-cb-route^="packs/"][data-cb-route*="/pool"]')?.getAttribute('data-cb-route') || '').split('/')[1] ||
      detail?.querySelector('a[data-cb-route^="demo/"]')?.getAttribute('data-cb-route')?.split('/')[1] || '';
    if (fromPage) return decodeURIComponent(fromPage);
    const m = location.pathname.match(/^\/packs\/([^/]+)\/?$/);
    return m ? decodeURIComponent(m[1]) : '';
  }
  function placePackPulls(box) {
    const detail = box.__detail;
    if (!detail?.isConnected) return;
    const stage = detail.querySelector(':scope > .cb-detail-stage');
    // Computers: its own grid item under the pack art (CSS puts it in the left column, row 2). It used to go inside
    // the art box, which is a fixed-ratio, overflow-hidden frame, so it covered the wrapper and was cut off.
    if (wide.matches && stage) { if (box.parentElement !== detail) detail.appendChild(box); }
    else if (box.previousElementSibling !== detail) detail.after(box);
    // Top Chase bar (Trevor, Dec 6 2026): on computers it sits under Recent Hits in the left column and stretches to
    // fill the gap so the left column ends even with the buy column. On phones it stays a slim bar after Recent Hits.
    const chase = detail.querySelector(':scope > .cb-topchase') || detail.parentElement?.querySelector(':scope > .cb-topchase');
    if (!chase) return;
    if (wide.matches && stage) { if (chase.previousElementSibling !== box) box.after(chase); }
    else if (chase.previousElementSibling !== box) box.after(chase);
  }
  // Staff only: "Demo Pulls" fills the box with pretend pulls to test the layout. The server decides who is staff and
  // only then sends demo rows; they are labeled "Demo — no purchase" and never shown to customers.
  const DEMO_KEY = 'cbr-pp-demo';
  const demoWanted = () => { try { return /[?&]demo-pulls=1\b/.test(location.search) || sessionStorage.getItem(DEMO_KEY) === '1'; } catch { return false; } };
  const setDemo = on => { try { if (on) sessionStorage.setItem(DEMO_KEY, '1'); else sessionStorage.removeItem(DEMO_KEY); } catch { /* private mode */ } };
  async function fillPackPulls(box) {
    const id = box.dataset.pack;
    const wantDemo = demoWanted();
    // Recent Hits (Trevor, Dec 5 2026): the box shows Rare, Epic and Legendary pulls first, with a button for every pull.
    // A pack with no recent hits falls back to every pull, so the box never sits empty.
    const read = async hitsOnly => {
      const res = await fetch('/api/recent?limit=12&staff=1&pack=' + encodeURIComponent(id) + (wantDemo ? '&demo=1' : '') + (hitsOnly ? '&hits=1' : ''), { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
      return res.ok ? res.json() : null;
    };
    try {
      let hitsView = box.dataset.all !== '1' && !wantDemo;
      let data = await read(hitsView);
      if (!data || !box.isConnected) { box.hidden = true; return; }
      const staff = data?.staff === true, demo = staff && data?.demo === true;
      const rows = d => (Array.isArray(d?.pulls) ? d.pulls : []).filter(p => safeSrc(p?.image) && (demo ? p.demo === true : !p.demo)).slice(0, 12);
      let pulls = rows(data), fellBack = false;
      if (hitsView && !pulls.length) { const all = await read(false); if (!box.isConnected) return; if (all) { data = all; pulls = rows(all); } hitsView = false; fellBack = true; }
      // Customers: nothing until there is a real pull. Staff: always shown, so the empty state can be checked too.
      if (!pulls.length && !staff) { box.hidden = true; return; }
      const toggle = staff ? '<button type="button" class="cbr-pp-demo-btn" data-cbr-pp-demo aria-pressed="' + demo + '">' + (demo ? 'Show Real Pulls' : 'Demo Pulls') + '</button>' : '';
      const ribbon = demo ? '<p class="cbr-pp-demo-note" role="note"><b>Demo — no purchase.</b> Pretend pulls for staff layout testing. Customers never see these.</p>' : '';
      box.classList.toggle('is-demo', demo);
      const switcher = demo || fellBack ? '' : '<button type="button" class="cbr-pp-demo-btn cbr-pp-all-btn" data-cbr-pp-all aria-pressed="' + !hitsView + '">' + (hitsView ? 'Show All Pulls' : 'Show Hits Only') + '</button>';
      box.innerHTML = '<div class="cbr-pp-head"><h2 class="cbr-pp-title">' + (hitsView ? 'Recent Hits' : 'Recent Pulls') + (demo ? ' <span class="cbr-pp-demo-tag">Demo</span>' : '') + '</h2>' + switcher + toggle + '</div>' + ribbon +
        (pulls.length ? '<ul class="cbr-pp-list">' + pulls.map(p => {
          const r = rankOf(p.tier), color = COLORS[r] || COLORS[0];
          return '<li class="cbr-pp-item" style="--cbr-pp-tier:' + color + '"><img src="' + esc(safeSrc(p.image)) + '" alt="" loading="lazy" decoding="async" width="72" height="100">' +
            '<span class="cbr-pp-name">' + esc(p.name) + '</span><span class="cbr-pp-meta"><b>' + esc(NAMES[r] || p.tier || '') + '</b> · ' + esc(demo ? 'Demo' : agoText(p.at)) + '</span></li>';
        }).join('') + '</ul>' : '<p class="cbr-pp-empty">No Pulls From This Pack Yet.</p>');
      box.hidden = false;
      box.setAttribute('aria-label', hitsView ? 'Recent Rare, Epic, Legendary and Mythic Pulls From This Pack' : 'Recent Pulls From This Pack');
      box.querySelector('[data-cbr-pp-all]')?.addEventListener('click', () => { box.dataset.all = hitsView ? '1' : ''; fillPackPulls(box); });
      box.querySelector('[data-cbr-pp-demo]')?.addEventListener('click', () => {
        setDemo(!demo);
        if (demo && /[?&]demo-pulls=1\b/.test(location.search)) { const u = new URL(location.href); u.searchParams.delete('demo-pulls'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); }
        fillPackPulls(box);
      });
    } catch { box.hidden = true; /* nothing shows without the feed */ }
  }
  async function mountPackPulls(detail) {
    if (detail.dataset.cbPackPulls) return;
    const id = packId(detail);
    if (!id) return;
    detail.dataset.cbPackPulls = '1';
    const box = document.createElement('section');
    box.className = 'cbr-pack-pulls';
    box.setAttribute('aria-label', 'Recent Pulls From This Pack');
    box.hidden = true;
    box.dataset.pack = id;
    box.__detail = detail;
    // Launch polish (Dec 3 2026): hold the box's space with placeholder tiles while the feed loads, so the page
    // doesn't jump a few seconds later. Customers' boxes still hide if the pack has no real pulls yet.
    box.hidden = false;
    box.setAttribute('aria-busy', 'true');
    box.innerHTML = '<div class="cbr-pp-head"><h2 class="cbr-pp-title">Recent Hits</h2></div><ul class="cbr-pp-list" aria-hidden="true">' +
      '<li class="cbr-pp-item cbr-pp-skel"><span class="cbr-pp-skel-img"></span><span class="cbr-pp-skel-line"></span></li>'.repeat(12) + '</ul>';
    placePackPulls(box);
    fillPackPulls(box).finally(() => box.removeAttribute('aria-busy'));
  }
  wide.addEventListener?.('change', () => document.querySelectorAll('.cbr-pack-pulls').forEach(placePackPulls));

  /* Live pack opening counter (Trevor, Dec 9 2026: on from 4 PM to midnight Central, every day; he picked "Packs
     opened today"). /api/live-counter says { on: false } outside the schedule; then the home "Live" pill stays plain and
     nothing shows on pack pages. In the window, the home pill reads "Live · 1,240 Packs Opened Today" (phones:
     "Live · 1,240 Opened Today"). Single pack pages show no counter (Dec 12 2026). Real openings only
     (no demo, reversed or staff). Nothing shows while the day's count is still 0.
     Bigger version (Trevor, Dec 9 2026: "a bit more noticeable", Live Pulls sits low on the page): a large glowing counter
     beside the Shop Packs heading (home and /packs), reading every 15 s; when the number goes up it counts up to the new
     number and flashes (no motion with reduced motion). */
  const LC_EVERY = 15000;
  let lc = { on: false }, lcTimer = 0, lcBusy = false, lcAsked = false, lcLast = 0;
  function lcPaint() {
    // Only touch the DOM when the words change: this runs from the page's MutationObserver too.
    document.querySelectorAll('#cardbit-store .cb-feed-heading .cbx-live').forEach(pill => {
      // One counter per page (Trevor, Dec 11 2026): the big one beside Shop Packs carries the number, so this pill just says Live.
      const want = 'Live';
      if (pill.textContent !== want) pill.textContent = want;
      const aria = '';
      if ((pill.getAttribute('aria-label') || '') !== aria) aria ? pill.setAttribute('aria-label', aria) : pill.removeAttribute('aria-label');
    });
    // No counter on single pack pages (Trevor, Dec 12 2026): beside Recent Hits a site-wide number read as if that one
    // pack had been opened that many times. Home and /packs keep it. Clears a pill left by an older copy of this script.
    document.querySelectorAll('#cardbit-store .cbr-pp-head .cbx-live').forEach(pill => pill.remove());
    lcBig();
  }
  // Big counter beside "Shop Packs" (home #cb-pack-counter heading and the /packs page heading).
  let lcShown = 0, lcAnim = 0;
  function lcBig() {
    const today = lc.on ? Number(lc.today) || 0 : 0;
    document.querySelectorAll('#cardbit-store #cb-pack-counter > .cb-section-head, #cardbit-store .cb-pack-page-head').forEach(head => {
      let box = head.querySelector('.cbx-count');
      if (!today) { if (box) box.remove(); return; }
      if (!box) {
        box = document.createElement('span');
        box.className = 'cbx-count';
        box.innerHTML = '<span class="cbx-count-live">Live</span><b class="cbx-count-n"></b><span class="cbx-count-l"></span>';
        head.append(box);
        box.querySelector('.cbx-count-n').textContent = (lcShown || today).toLocaleString('en-US');
      }
      const label = today === 1 ? 'Pack Opened Today' : 'Packs Opened Today';
      const l = box.querySelector('.cbx-count-l');
      if (l.textContent !== label) l.textContent = label;
      const aria = 'Live: ' + today.toLocaleString('en-US') + ' ' + label;
      if (box.getAttribute('aria-label') !== aria) box.setAttribute('aria-label', aria);
    });
    if (!today) { lcShown = 0; return; }
    if (!lcShown || reduced() || today < lcShown) { lcSet(today); return; }
    if (today === lcShown || lcAnim) return;
    // Count up from the shown number to the new one and flash once.
    const from = lcShown, to = today, t0 = performance.now(), dur = Math.min(1600, 500 + (to - from) * 60);
    document.querySelectorAll('#cardbit-store .cbx-count').forEach(b => { b.classList.remove('is-bump'); void b.offsetWidth; b.classList.add('is-bump'); });
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      lcSet(Math.round(from + (to - from) * e));
      lcAnim = k < 1 ? requestAnimationFrame(step) : 0;
    };
    lcAnim = requestAnimationFrame(step);
  }
  function lcSet(n) {
    lcShown = n;
    const txt = n.toLocaleString('en-US');
    document.querySelectorAll('#cardbit-store .cbx-count-n').forEach(el => { if (el.textContent !== txt) el.textContent = txt; });
  }
  async function lcRead() {
    if (lcBusy || document.visibilityState !== 'visible') return;
    // /packs has no Live Pulls feed, only its Shop Packs heading (Trevor, Dec 11 2026: "add the live pack counter to the packs page").
    if (!document.querySelector('#cardbit-store .cb-feed-heading, #cardbit-store .cb-pack-page-head')) return;
    lcBusy = true;
    lcAsked = true;
    lcLast = Date.now();
    try {
      const res = await fetch('/api/live-counter', { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
      const data = res.ok ? await res.json() : null;
      lc = data && data.on === true ? { on: true, today: data.today } : { on: false };
    } catch { /* keep the last answer */ }
    lcBusy = false;
    lcPaint();
  }
  function lcStart() {
    if (lcTimer) return;
    // Polls again (Trevor, Dec 17 2026: "it should probably go back to refreshing every 15 seconds or so"; Dec 16 it
    // was cut to once per load during the checkout slowdown). Kept light: one tiny cached GET every 15 s, only while
    // the tab is visible and a Shop Packs heading is on screen (lcRead checks both), plus one read when the tab comes
    // back after being hidden for 15 s or more.
    lcTimer = setInterval(lcRead, LC_EVERY);
    lcRead();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - lcLast >= LC_EVERY) lcRead();
    });
  }

  // The storefront renders client-side and re-renders on navigation, so watch for the feed.
  function scan() {
    document.querySelectorAll('#cardbit-store .cb-pull-feed').forEach(mount);
    document.querySelectorAll('#cardbit-store .cb-detail.cb-detail-with-odds').forEach(mountPackPulls);
    // The storefront draws its headings after this script starts: read as soon as one appears instead of waiting 30 s.
    if (lcTimer && !lcAsked && !lcBusy) lcRead();
    if (lc.on) lcPaint();
    else if (lcTimer && document.querySelector('#cardbit-store .cbr-pp-head .cbx-live')) lcPaint();
  }
  /* Card shine, one card at a time (Trevor, Dec 12 2026: "they all shine at the same time"). Every ~2 s one on-screen
     Big Hit in Live Pulls or one Biggest Hits Today card gets a single sweep of light (.cbg-on, CSS in
     cardbit-site-live-pulls.css). Order is shuffled, the last two cards sit out, and Mythic (x3) and Legendary (x2) come
     up more often. Nothing runs while the tab is hidden, and never with reduced motion. */
  const GLINT = '#cardbit-store .cbx-lp li:is(.cbx-r3,.cbx-r4,.cbx-r5):not(.cbx-new) .cb-mini-scan,#cardbit-store .cbx-bht-item .cbx-bht-pic';
  const glintRecent = [];
  function glint() {
    setTimeout(glint, 1700 + Math.random() * 900);
    if (document.hidden || reduced()) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const hosts = [...document.querySelectorAll(GLINT)].filter(el => {
      if (el.classList.contains('cbg-on') || !el.querySelector('img')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    });
    if (!hosts.length) return;
    const fresh = hosts.filter(el => !glintRecent.includes(el));
    const pool = [];
    (fresh.length ? fresh : hosts).forEach(el => {
      const li = el.closest('li'), w = li?.classList.contains('cbx-r5') ? 3 : li?.classList.contains('cbx-r4') ? 2 : 1;
      for (let i = 0; i < w; i++) pool.push(el);
    });
    const el = pool[Math.floor(Math.random() * pool.length)];
    glintRecent.push(el); if (glintRecent.length > Math.min(2, hosts.length - 1)) glintRecent.shift();
    const off = () => { el.classList.remove('cbg-on'); el.removeEventListener('animationend', end); };
    const end = e => { if (e.animationName === 'cbg-sweep') off(); };
    el.addEventListener('animationend', end);
    el.classList.add('cbg-on');
    setTimeout(off, 1600);
  }

  const start = () => {
    scan();
    lcStart();
    setTimeout(glint, 1200);
    const root = document.getElementById('cardbit-store') || document.body;
    new MutationObserver(scan).observe(root, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
