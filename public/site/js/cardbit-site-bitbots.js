/* BitBots collection page (cardbit.com/bitbots, Dec 12 2026). The server draws every BitBot (app/site/engage/
   bitbots-page.server.ts); this marks what the member owns from /api/rewards (icons[].unlocked, avatar, level, xp, pass)
   and /api/missions (progress per mission), builds Closest to Unlocking, and runs the detail window: Equip + idle style
   (POST /api/rewards action "avatar", same as Rewards) and Claim for a finished mission (POST /api/missions action "claim").
   The server decides every unlock; this only shows it. */
(() => {
  const D = window.cardbitBitbots;
  const page = document.querySelector('.bb-page');
  if (!D || !page) return;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bots = D.bots, byId = Object.fromEntries(bots.map((b) => [b.id, b]));
  const IDLES = [{ id: 'aura', name: 'Aura' }, { id: 'play', name: 'Playful' }, { id: 'hype', name: 'Hyped' }, { id: 'still', name: 'Still' }];
  const PASS_NAME = { plus: 'Plus', pro: 'Pro', ultimate: 'Ultimate' };
  const PASS_RANK = { plus: 0, pro: 1, ultimate: 2 };
  const status = $('[data-bb-status]'), dialog = $('[data-bb-dialog]');
  let rw = null, missions = {}, filter = 'all', openId = null, topupLocked = false;

  const art = (b, idle) => (idle && idle !== 'still' && !reduce ? b.idles[idle] : b.still) || b.still;
  const post = (url, body) =>
    fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'Something Went Wrong. Please Try Again.'), { data: j }); return j; });
  const get = (url) => fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

  /* Owned / progress for one BitBot. ratio 0..1 drives the meter and Closest to Unlocking. */
  function stateOf(b) {
    const icon = rw && rw.icons && rw.icons.find((i) => i.id === b.id);
    const owned = Boolean(icon && icon.unlocked);
    if (owned) return { owned: true, ratio: 1, text: b.shelf === 'pass' ? 'Active With Your Plan' : 'Collected' };
    if (b.shelf === 'level') {
      const xp = rw ? rw.xp || 0 : 0, need = b.xpNeeded || 0;
      return { owned: false, ratio: need ? Math.min(1, xp / need) : 0, text: fmt(Math.max(0, need - xp)) + ' XP to Go', away: Math.max(0, need - xp), unit: 'xp' };
    }
    if (b.shelf === 'mission') {
      const m = missions[b.mission];
      if (!m) return { owned: false, ratio: 0, text: b.limited ? (b.mission === 'winter-full-tree-2026' ? 'Back Next Holiday' : 'Event Ended') : 'Not Started', hidden: b.limited };
      if (m.state === 'ready' || m.state === 'claimed') return { owned: false, ratio: 1, ready: true, text: 'Ready to Claim', mission: m };
      return { owned: false, ratio: m.goal ? m.progress / m.goal : 0, text: fmt(m.progress) + ' of ' + fmt(m.goal), mission: m };
    }
    const tier = rw && rw.pass && rw.pass.tier;
    return { owned: false, ratio: 0, text: tier ? 'Upgrade to ' + PASS_NAME[b.pass] : 'Join Pack Pass', pass: true, tier };
  }

  function paint() {
    const equipped = rw && rw.avatar && rw.avatar.iconId;
    let owned = 0;
    for (const slot of $$('.bb-slot')) {
      const b = byId[slot.dataset.bot], st = stateOf(b);
      if (st.owned) owned++;
      slot.classList.toggle('is-owned', st.owned);
      slot.classList.toggle('is-locked', !st.owned);
      slot.classList.toggle('is-ready', Boolean(st.ready));
      slot.classList.toggle('is-equipped', equipped === b.id);
      slot.hidden = (filter === 'owned' && !st.owned) || (filter === 'locked' && st.owned);
      const meter = $('.bb-meter', slot), s = $('.bb-state', slot);
      meter.hidden = st.owned || st.pass || !st.ratio;
      meter.firstElementChild.style.width = (st.ratio * 100).toFixed(1) + '%';
      s.textContent = equipped === b.id ? 'Equipped' : st.owned ? 'Collected' : st.text;
      $('.bb-tile', slot).setAttribute('aria-label', b.name + ', ' + (equipped === b.id ? 'Equipped' : st.owned ? 'Collected' : 'Locked, ' + b.how + ', ' + st.text));
    }
    for (const sh of $$('.bb-shelf')) {
      const list = bots.filter((b) => b.shelf === sh.dataset.shelf);
      $('[data-shelf-count]', sh).textContent = list.filter((b) => stateOf(b).owned).length + ' of ' + list.length;
      sh.hidden = !$$('.bb-slot', sh).some((s) => !s.hidden);
    }
    const total = bots.length;
    $('[data-bb-count]').innerHTML = 'You&rsquo;ve Collected <b>' + owned + '</b> of ' + total + ' BitBots';
    const bar = $('[data-bb-bar]');
    bar.setAttribute('aria-valuenow', String(owned));
    bar.firstElementChild.style.width = ((owned / total) * 100).toFixed(1) + '%';
    const eq = equipped && byId[equipped];
    $('[data-bb-sub]').textContent = eq ? 'Equipped: ' + eq.name + '. Tap any BitBot to see how to get it.' : 'No BitBot equipped yet. Tap one you own to equip it.';
    const hero = $('[data-bb-equipped] img');
    if (eq) { hero.src = art(eq, rw.avatar.idle || 'aura'); $('[data-bb-equipped]').classList.add('is-on'); }
    closest();
  }

  /* Closest to Unlocking: Ready to Claim first, then the highest progress among locked level + mission BitBots. */
  function closest() {
    const box = $('[data-bb-closest]');
    const picks = bots.filter((b) => b.shelf !== 'pass').map((b) => ({ b, st: stateOf(b) }))
      .filter((x) => !x.st.owned && !x.st.hidden && (x.st.ready || x.st.ratio > 0 || x.b.shelf === 'level'))
      .sort((x, y) => (Boolean(y.st.ready) - Boolean(x.st.ready)) || (y.st.ratio - x.st.ratio) || ((x.b.xpNeeded || 0) - (y.b.xpNeeded || 0))).slice(0, 3);
    box.hidden = !picks.length;
    $('[data-bb-close-list]').innerHTML = picks.map(({ b, st }) =>
      '<li><button type="button" class="bb-close" data-open="' + esc(b.id) + '"><img src="' + esc(b.still) + '" alt="" width="56" height="56">' +
      '<span class="bb-close-copy"><b>' + esc(b.name) + '</b><small>' + esc(b.how) + '</small><span class="bb-meter"><span style="width:' + (st.ratio * 100).toFixed(1) + '%"></span></span>' +
      '<small class="bb-close-st' + (st.ready ? ' is-ready' : '') + '">' + esc(st.text) + '</small></span></button></li>').join('');
  }

  /* Detail window. */
  function detail(id, note) {
    const b = byId[id]; if (!b) return;
    if (dialog.dataset.for !== id) delete dialog.dataset.pick;
    openId = id;
    const st = stateOf(b), equipped = rw && rw.avatar && rw.avatar.iconId === id;
    const idle = (dialog.dataset.pick && dialog.dataset.for === id ? dialog.dataset.pick : '') || (equipped && rw.avatar.idle) || 'aura';
    dialog.dataset.for = id; dialog.dataset.pick = idle;
    let acts = '', prog = '';
    if (!D.signedIn) acts = '<a class="cb-primary" href="/sign-in?return_to=%2Fbitbots">Sign In to Collect</a>';
    else if (st.owned) {
      acts = '<fieldset class="bb-idles"><legend>Idle Animation</legend>' + IDLES.map((s) =>
        '<button type="button" data-idle="' + s.id + '" aria-pressed="' + (idle === s.id) + '"><img src="' + esc(art(b, s.id)) + '" alt="" width="56" height="56"><span>' + s.name + '</span></button>').join('') + '</fieldset>' +
        (equipped && (rw.avatar.idle || 'aura') === idle ? '<button type="button" class="cb-secondary" disabled>Equipped</button>' : '<button type="button" class="cb-primary" data-equip>' + (equipped ? 'Save Idle Animation' : 'Equip ' + esc(b.name)) + '</button>');
    } else if (st.ready && topupLocked) acts = '<p class="bb-d-keep">Mission done! Mission rewards unlock with your first Cardbits top-up, then claim ' + esc(b.name) + ' here.</p><button type="button" class="cb-primary" data-cb-buy-cardbits>Buy Cardbits</button>';
    else if (st.ready) acts = '<button type="button" class="cb-primary" data-claim="' + esc(b.mission) + '">Claim Mission &amp; Unlock ' + esc(b.name) + '</button>';
    else if (b.shelf === 'level') acts = '<a class="cb-secondary" href="/rewards#xp">How to Earn XP</a>';
    else if (b.shelf === 'pass') acts = '<a class="cb-primary" href="/pass">' + (st.tier ? 'Upgrade to ' : 'Join ') + 'Pack Pass ' + PASS_NAME[b.pass] + '</a>';
    else if (st.mission && st.mission.href) acts = '<a class="cb-secondary" href="' + esc(st.mission.href) + '">' + esc(st.mission.go || 'Get Started') + '</a>';
    if (D.signedIn && !st.owned && !st.pass && !st.hidden)
      prog = '<div class="bb-d-prog"><div class="bb-meter is-big" role="progressbar" aria-label="' + esc(b.name) + ' Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(st.ratio * 100) + '"><span style="width:' + (st.ratio * 100).toFixed(1) + '%"></span></div><p>' +
        (b.shelf === 'level' ? 'Level ' + (rw ? rw.level : 1) + ' Now · ' + esc(st.text) + ' (Level ' + b.minLevel + ')' : esc(st.text)) + '</p></div>';
    const shelfName = { level: 'Level BitBot', mission: b.limited ? (b.mission === 'winter-full-tree-2026' ? 'Limited Holiday BitBot' : 'Limited Event BitBot') : 'Mission BitBot', pass: 'Pack Pass BitBot' }[b.shelf];
    const keep = b.shelf === 'pass' ? 'Usable while your Pack Pass ' + PASS_NAME[b.pass] + ' (or higher) plan is active.' : b.shelf === 'mission' ? 'Yours to keep for good once you claim the mission.' : b.minLevel <= 1 ? 'Free for every collector.' : 'Yours to keep once you reach Level ' + b.minLevel + '.';
    $('[data-bb-d-body]').innerHTML =
      '<button type="button" class="bb-d-close" data-close aria-label="Close">&times;</button>' +
      '<div class="bb-d-art' + (st.owned ? '' : ' is-locked') + '"><img data-d-art src="' + esc(st.owned || !D.signedIn ? art(b, idle) : b.still) + '" alt="" width="180" height="180"></div>' +
      '<p class="bb-kicker">' + shelfName + '</p><h2 id="bb-d-name">' + esc(b.name) + '</h2>' +
      '<p class="bb-d-how"><b>How to Get It:</b> ' + esc(b.how) + '</p><p class="bb-d-keep">' + keep + '</p>' + prog +
      '<div class="bb-d-acts">' + acts + '</div><p class="bb-d-note" role="status" data-d-note>' + esc(note || '') + '</p>';
    if (!dialog.open) { dialog.showModal ? dialog.showModal() : dialog.setAttribute('open', ''); }
  }

  dialog.addEventListener('click', async (e) => {
    if (e.target === dialog || e.target.closest('[data-close]')) return dialog.close();
    const idleBtn = e.target.closest('button[data-idle]');
    if (idleBtn) { dialog.dataset.pick = idleBtn.dataset.idle; return detail(openId); }
    const note = $('[data-d-note]', dialog);
    const eq = e.target.closest('[data-equip]');
    if (eq) {
      eq.disabled = true; note.textContent = 'Saving…';
      try {
        rw = Object.assign({}, rw, await post('/api/rewards', { action: 'avatar', iconId: openId, idle: dialog.dataset.pick }));
        window.CardbitRewardsNav && window.CardbitRewardsNav.update && window.CardbitRewardsNav.update({ level: rw.level, avatar: rw.avatar, pass: rw.pass, ring: rw.ring });
        paint(); detail(openId, byId[openId].name + ' Is Equipped.');
      } catch (err) { eq.disabled = false; note.textContent = err.message; }
      return;
    }
    const cl = e.target.closest('[data-claim]');
    if (cl) {
      cl.disabled = true; note.textContent = 'Claiming…';
      try {
        const r = await post('/api/missions', { action: 'claim', id: cl.dataset.claim });
        window.CardbitSparks?.sync();
        setMissions(r);
        rw = (await get('/api/rewards')) || rw;
        paint(); detail(openId, byId[openId].name + ' Unlocked! Tap Equip to Wear It.');
      } catch (err) { cl.disabled = false; note.textContent = err.message; }
    }
  });
  dialog.addEventListener('close', () => { const t = openId && $('.bb-slot[data-bot="' + openId + '"] .bb-tile'); t && t.focus({ preventScroll: true }); });
  page.addEventListener('click', (e) => {
    const t = e.target.closest('.bb-slot');
    if (t) return detail(t.dataset.bot);
    const c = e.target.closest('[data-open]');
    if (c) return detail(c.dataset.open);
    const f = e.target.closest('[data-bb-filter]');
    if (f) { filter = f.dataset.bbFilter; for (const b of $$('[data-bb-filter]')) b.setAttribute('aria-pressed', String(b === f)); paint(); }
  });
  function setMissions(r) { topupLocked = Boolean(r && r.topupLocked); missions = {}; for (const m of (r && r.missions) || []) missions[m.id] = m; }

  // Phones: How BitBots Work starts folded (one line), so the BitBots are on the first screen.
  const how = $('[data-bb-how]'); if (how && window.matchMedia && matchMedia('(max-width:760px)').matches) how.open = false;
  // Shelf chips scroll to the shelf (with the filter reset so it's visible).
  page.addEventListener('click', (e) => { const a = e.target.closest('.bb-jump a'); if (!a) return; e.preventDefault(); const t = document.querySelector(a.getAttribute('href')); t && t.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); });
  // Deep link: /bitbots#ripsnap opens that BitBot.
  const fromHash = () => { const id = decodeURIComponent(location.hash.slice(1)); if (byId[id]) detail(id); };
  if (!D.signedIn) { fromHash(); return; }
  Promise.all([get('/api/rewards'), get('/api/missions')]).then(([r, m]) => {
    if (!r || r.signedIn === false || r.enabled === false) { status.textContent = 'Your Collection Couldn’t Load. Please Refresh.'; return; }
    rw = r; setMissions(m); paint(); fromHash();
  });
})();
