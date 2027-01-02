/*
 * Cardbit standalone site: Missions + badges on /rewards (F1) and the Pokédex page /pokedex (F3). Trevor, Nov 30 2026.
 * Data: /api/missions (app/site/engage/missions.server.ts). Styles: public/site/css/cardbit-site-missions.css.
 */
(function () {
  'use strict';
  // Top-Up Lock (Trevor, Dec 6 2026): one-time missions and badges are still earned before the first top-up; claiming
  // the reward waits for it (Daily and Weekly missions reset, so they stay claimable). The button says so and opens Buy Cardbits.
  // The server says so in /api/missions (topupLocked), so the button is right even before the store state loads.
  const LOCK_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>';
  const isLocked = () => !!(data && data.topupLocked) || !!window.CardbitTopupLock?.locked();
  const claimBtn = (id, label, extra) => isLocked()
    ? '<button type="button" class="cb-primary cbms-claim cbms-claim-locked' + (extra || '') + '" data-cb-buy-cardbits aria-label="Top Up to Claim: Opens Buy Cardbits" title="Earned! This Reward Unlocks With Your First Top-Up">' + LOCK_SVG + '<span>Top Up to Claim</span></button>'
    : '<button type="button" class="cb-primary cbms-claim' + (extra || '') + '" data-claim="' + esc(id) + '">' + label + '</button>';
  const lockNote = () => isLocked()
    ? '<div class="cbms-lock-note">' + LOCK_SVG + '<span><b>Earned Rewards Unlock With Your First Top-Up.</b> Missions, badges and your Pokédex keep counting now. Daily and Weekly missions can be claimed any time.</span><button type="button" class="cb-primary cbms-lock-buy" data-cb-buy-cardbits>Buy Cardbits</button></div>'
    : '';
  // Rewards and Pokédex pages don't load the Buy Cardbits window, so a Buy button there goes to /cardbits and opens it (cb_buy).
  document.addEventListener('click', e => {
    const b = e.target.closest?.('[data-cb-buy-cardbits]');
    if (!b || window.CardbitSiteAuth?.buy) return;
    e.preventDefault(); location.assign('/cardbits?cb_buy=');
  });
  if (window.CardbitMissions) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  const boostTag = m => (m && m.sparksBoost > 1 ? ' (' + (m.sparksBoost === 2 ? '2' : m.sparksBoost) + '×)' : ''); // site-wide Double Sparks (Dec 16 2026)
  // Category buttons on Rewards (Trevor, Dec 4 2026): Missions (things you do), Achievements (Pokédex goals) and Badges (the case).
  const CATS = [
    { id: 'missions', label: 'Missions', groups: ['Packs', 'Pulls', 'Daily', 'Levels', 'Vault', 'Shop', 'Community', 'Follow'] },
    { id: 'achievements', label: 'Achievements', groups: ['Pokédex', 'Regions', 'Collections'] },
    { id: 'badges', label: 'Badges', groups: [] },
  ];
  const GROUP_LABEL = { Follow: 'Follow Cardbit', Regions: 'Pokédex Regions', Collections: 'Themed Collections', 'Pokédex': 'Pokédex Milestones' };
  const GROUPS = CATS[0].groups.concat(CATS[1].groups);
  let data = null, busy = false, profile = '';

  async function load() {
    const r = await fetch('/api/missions', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('missions ' + r.status);
    data = await r.json();
    if (data.profile) profile = data.profile;
  }

  function reward(m) {
    const bits = [];
    if (m.xp) bits.push('+' + fmt(m.xp) + ' XP');
    if (m.sparks) bits.push('+' + fmt(m.sparks) + ' Sparks' + boostTag(m));
    if (m.emote) bits.push(m.emote + ' Emote');
    bits.push('Badge: ' + esc(m.badge));
    return bits.join(' · ');
  }
  function missionRow(m) {
    const pct = Math.round((m.progress / m.goal) * 100);
    const action = m.state === 'ready'
      ? claimBtn(m.id, 'Claim', '')
      : m.state === 'claimed' ? '<span class="cbms-done">✓ Earned</span>'
      : m.go ? '<a class="cb-secondary cbms-claim cbms-go" href="' + esc(m.go.href) + '">' + esc(m.go.label) + '</a>'
      : m.href ? '<a class="cb-secondary cbms-claim cbms-go" href="' + esc(m.href) + '" target="_blank" rel="noopener" data-visit="' + esc(m.id) + '">' + (m.id === 'join-discord' ? 'Join' : 'Follow') + '<span class="cb-sr"> (Opens in a New Tab)</span></a>'
      : '<span class="cbms-count">' + fmt(m.progress) + ' / ' + fmt(m.goal) + '</span>';
    return '<li class="cbms-item is-' + m.state + '"><span class="cbms-badge" aria-hidden="true">' + badgeImg(m) + '</span>' +
      '<div class="cbms-copy"><h4>' + esc(m.title) + limitedTag(m) + '</h4><p>' + esc(m.detail) + '</p>' +
      (m.href || m.go ? '' : '<div class="cbms-bar" role="progressbar" aria-label="' + esc(m.title) + ' progress" aria-valuemin="0" aria-valuemax="' + m.goal + '" aria-valuenow="' + m.progress + '"><span style="width:' + pct + '%"></span></div>') +
      '<p class="cbms-reward">' + reward(m) + '</p></div><div class="cbms-act">' + action + '</div></li>';
  }
  // Limited-time missions (Dec 2026 holiday event: the Santa Hat). Shown only during their window or once earned.
  function limitedTag(m) {
    if (!m.limited) return '';
    const end = m.endsAt ? new Date(new Date(m.endsAt).getTime() - 1).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }) : '';
    return ' <span class="cbms-limited">Limited' + (end && m.state !== 'claimed' ? ' · Ends ' + esc(end) : '') + '</span>';
  }
  // Collectible badge art (Trevor, Dec 1 2026): public/site/img/badges/<id>.svg, URL from the server (m.art).
  function badgeImg(m) {
    return m.art ? '<img src="' + esc(m.art) + '" alt="" width="120" height="120" loading="lazy" decoding="async">' : badgeGlyph(m);
  }
  function badgeGlyph(m) {
    const g = { Packs: '✦', Daily: '🔥', Vault: '📦', 'Pokédex': '◉', Collections: '★' }[m.group] || '★';
    return g;
  }

  // ---- /rewards: Missions section ----
  function mountRewards() {
    const content = document.querySelector('[data-rw-content]');
    if (!content) return false;
    let sec = document.getElementById('missions');
    if (!sec) {
      sec = document.createElement('section');
      sec.id = 'missions'; sec.className = 'cbr-card cbms'; sec.setAttribute('aria-labelledby', 'rw-missions');
      const spins = content.querySelector('.cbr-spins');
      if (spins) spins.after(sec); else content.append(sec);
    }
    return sec;
  }
  const loadCat = () => { try { const h = location.hash.slice(1); if (CATS.some(c => c.id === h)) return h; return localStorage.getItem('cbms-cat') || 'missions'; } catch (e) { return 'missions'; } };
  let cat = 'missions', caseFilter = 'all';
  // Shorter Rewards page (Trevor, Dec 5 2026): each mission group shows its first few, the rest behind Show More.
  const narrow = () => { try { return matchMedia('(max-width:760px)').matches; } catch (e) { return false; } };
  const openGroups = new Set();
  let GROUP_SHOW = 3, CASE_SHOW = 10;
  const sizeGroups = () => { GROUP_SHOW = narrow() ? 2 : 3; CASE_SHOW = narrow() ? 8 : 10; };
  sizeGroups();
  function catCounts(c) {
    const list = c.id === 'badges' ? data.missions : data.missions.filter(m => c.groups.includes(m.group));
    const extra = c.id === 'missions' && data.period ? data.period.missions.filter(m => m.state === 'ready').length : 0;
    return { total: list.length, earned: list.filter(m => m.state === 'claimed').length, ready: list.filter(m => m.state === 'ready').length + extra };
  }
  // Each tiered chain shows only its next unfinished step; finished ones move to "Earned" at the bottom.
  function visible(list) {
    const seen = new Set();
    return list.filter(m => {
      if (m.state !== 'open') return m.state === 'ready';
      if (!m.chain) return true;
      if (seen.has(m.chain)) return false;
      seen.add(m.chain);
      return true;
    }).sort((a, b) => rank(a) - rank(b) || (b.progress / b.goal) - (a.progress / a.goal));
  }
  // Daily & Weekly (Trevor, Dec 4 2026): repeat every day / week, XP and Sparks only (no badges).
  const until = ms => { const h = Math.floor(ms / 3600000), d = Math.floor(h / 24); return d >= 1 ? d + 'd ' + (h % 24) + 'h' : h + 'h ' + Math.max(1, Math.floor(ms / 60000) % 60) + 'm'; };
  function periodRow(m) {
    const pct = Math.round((m.progress / m.goal) * 100);
    const bits = [m.xp && '+' + fmt(m.xp) + ' XP', m.sparks && '+' + fmt(m.sparks) + ' Sparks' + boostTag(m)].filter(Boolean).join(' · ');
    // Daily and Weekly missions reset, so they stay claimable before a top-up (only one-time rewards wait).
    const action = m.state === 'ready' ? '<button type="button" class="cb-primary cbms-claim" data-claim="' + esc(m.id) + '">Claim</button>'
      : m.state === 'claimed' ? '<span class="cbms-done">✓ Done</span>' : '<span class="cbms-count">' + fmt(m.progress) + ' / ' + fmt(m.goal) + '</span>';
    return '<li class="cbms-pitem is-' + m.state + '"><span class="cbms-pdot" aria-hidden="true"></span><div class="cbms-copy"><h4>' + esc(m.title) + '</h4><p>' + esc(m.detail) + '</p>' +
      '<div class="cbms-bar" role="progressbar" aria-label="' + esc(m.title) + ' progress" aria-valuemin="0" aria-valuemax="' + m.goal + '" aria-valuenow="' + m.progress + '"><span style="width:' + pct + '%"></span></div>' +
      '<p class="cbms-reward">' + bits + '</p></div><div class="cbms-act">' + action + '</div></li>';
  }
  function periodPanel() {
    const p = data.period;
    if (!p) return '';
    const col = (period, label, resets) => {
      const list = p.missions.filter(m => m.period === period);
      const done = list.filter(m => m.state === 'claimed').length;
      return '<div class="cbms-pcol is-' + period + '"><div class="cbms-phead"><h3>' + label + '</h3><span>' + done + ' / ' + list.length + ' · Resets in ' + until(resets) + '</span></div><ul class="cbms-plist">' + list.map(periodRow).join('') + '</ul></div>';
    };
    return '<section class="cbms-period" aria-label="Daily and Weekly Missions">' + col('daily', 'Daily', p.resetsIn.daily) + col('weekly', 'This Week', p.resetsIn.weekly) + '</section>';
  }
  function missionPanel(c) {
    const all = data.missions.filter(m => c.groups.includes(m.group));
    const groups = c.groups.map(g => {
      // Open limited missions (Gold Rush, Dec 16 2026) lead their group, so they're never hidden under Show More.
      const lim = m => (m.limited && m.state !== 'claimed' ? 1 : 0);
      const list = visible(all.filter(m => m.group === g).sort((a, b) => lim(b) - lim(a) || a.goal - b.goal));
      if (!list.length) return '';
      const open = openGroups.has(g), cut = !open && list.length > GROUP_SHOW + 1;
      const more = list.length > GROUP_SHOW + 1 ? '<button type="button" class="cbms-more" data-more-group="' + esc(g) + '" aria-expanded="' + open + '">' + (open ? 'Show Less' : 'Show ' + (list.length - GROUP_SHOW) + ' More') + '</button>' : '';
      return '<div class="cbms-group"><h3>' + esc(GROUP_LABEL[g] || g) + (g === 'Pokédex' || g === 'Collections' || g === 'Regions' ? ' <a class="cbms-link" href="/pokedex">Open My Pokédex</a>' : '') + '</h3>' +
        (g === 'Follow' ? '<p class="cbms-note">We can’t check these, so tapping Follow or Join completes the mission. XP and a badge only.</p>' : '') +
        '<ul class="cbms-list">' + (cut ? list.slice(0, GROUP_SHOW) : list).map(missionRow).join('') + '</ul>' + more + '</div>';
    }).join('');
    const earned = all.filter(m => m.state === 'claimed').sort((a, b) => Date.parse(b.claimedAt || 0) - Date.parse(a.claimedAt || 0));
    return (c.id === 'missions' ? periodPanel() : '') + (groups || '<p class="cbr-muted">You’ve Finished Everything Here. More Coming Soon.</p>') +
      (earned.length ? '<details class="cbms-earned"><summary>Earned (' + earned.length + ')</summary><ul class="cbms-list">' + earned.map(missionRow).join('') + '</ul></details>' : '');
  }
  function badgePanel() {
    const shown = m => caseFilter === 'all' || (caseFilter === 'earned' ? m.state === 'claimed' : m.state !== 'claimed');
    const rows = GROUPS.map(g => {
      const list = data.missions.filter(m => m.group === g && shown(m));
      if (!list.length) return '';
      const key = 'case:' + g, open = openGroups.has(key), cut = !open && list.length > CASE_SHOW + 2;
      const more = list.length > CASE_SHOW + 2 ? '<button type="button" class="cbms-more" data-more-group="' + esc(key) + '" aria-expanded="' + open + '">' + (open ? 'Show Less' : 'Show All ' + list.length) + '</button>' : '';
      return '<div class="bcase-row"><h3>' + esc(GROUP_LABEL[g] || g) + '</h3><ul class="bcase-grid">' + (cut ? list.slice(0, CASE_SHOW) : list).map(m => caseSlot(m)).join('') + '</ul>' + more + '</div>';
    }).join('');
    const seg = '<div class="dx-seg cbms-seg" role="group" aria-label="Show Badges">' + [['all', 'All'], ['earned', 'Earned'], ['locked', 'Not Yet']].map(([v, l]) => '<button type="button" data-case="' + v + '" aria-pressed="' + (caseFilter === v) + '">' + l + '</button>').join('') + '</div>';
    return seg + (rows ? '<div class="bcase">' + rows + '</div>' : '<p class="cbr-muted">' + (caseFilter === 'earned' ? 'No Badges Yet. Finish a Mission or Achievement to Earn Your First.' : 'You’ve Earned Every Badge!') + '</p>');
  }
  function renderRewards(sec, note) {
    const ms = data.missions;
    const earned = data.badges.length;
    const c = CATS.find(x => x.id === cat) || CATS[0];
    const tabs = '<div class="cbms-cats" role="group" aria-label="Show">' + CATS.map(x => {
      const k = catCounts(x);
      return '<button type="button" class="cbms-cat" data-cat="' + x.id + '" aria-pressed="' + (x.id === c.id) + '">' +
        '<img class="cbms-cat-i" src="/site/img/rewards/cat-' + x.id + '.webp?v=d4b" alt="" width="64" height="64" decoding="async">' +
        '<span class="cbms-cat-t"><span class="cbms-cat-l">' + x.label + '</span>' +
        '<span class="cbms-cat-n">' + (x.id === 'badges' ? k.earned + ' / ' + k.total : k.earned + ' / ' + k.total + ' Done') + '</span></span>' +
        (k.ready ? '<span class="cbms-cat-ready">' + k.ready + ' Ready</span>' : '') + '</button>';
    }).join('') + '</div>';
    sec.innerHTML = '<div class="cbr-section-head"><div><h2 id="rw-missions">Missions &amp; Badges</h2><p class="cbr-muted">Missions Are Things You Do, Achievements Are Pokédex Goals, and Every One Earns a Badge for Your Collector Profile. They Never Change Spins, Giveaway Entries, the Leaderboard or Pack Odds.</p></div>' +
      '<div class="cbms-side"><p class="cbms-tally"><b>' + earned + '</b> of ' + ms.length + ' Badges</p>' + (profile ? '<a class="cbms-link" href="' + esc(profile) + '">View My Collector Profile</a>' : '') + '</div></div>' +
      tabs + lockNote() + '<p role="status" class="cbms-status">' + esc(note || '') + '</p>' +
      '<div class="cbms-panel" data-cat-panel="' + c.id + '">' + (c.id === 'badges' ? badgePanel() : missionPanel(c)) + '</div>';
  }
  const rank = m => (m.state === 'ready' ? 0 : m.state === 'open' ? 1 : 2);

  async function claim(id, rerender) {
    if (busy) return;
    busy = true;
    let note = '';
    try {
      const r = await fetch('/api/missions', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'claim', id }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok && j.code === 'topup_required') {
        // Locked before the first top-up: show the locked buttons and open Buy Cardbits instead of a silent error.
        if (data) data.topupLocked = true;
        note = j.error || 'Mission and Badge Rewards Unlock With Your First Top-Up.';
        (window.CardbitSiteAuth?.buy || (() => location.assign('/cardbits?cb_buy=')))();
      } else if (!r.ok) note = j.error || 'Something Went Wrong. Try Again.';
      else {
        data = j;
        const res = j.result || {};
        note = (res.badge ? 'Badge Earned: ' + res.badge : 'Done: ' + (res.title || 'Mission')) + (res.xp ? ' · +' + fmt(res.xp) + ' XP' : '') + (res.sparks ? ' · +' + fmt(res.sparks) + ' Sparks' : '');
        window.CardbitBell?.refresh?.();
        // Header Sparks pill (Dec 5 2026 bug check): add the claimed Sparks now instead of waiting for a reload.
        if (res.sparks && !res.already) for (const n of document.querySelectorAll('[data-sparks-balance]')) {
          const v = (Number(String(n.textContent).replace(/[^0-9]/g, '')) || 0) + res.sparks;
          n.textContent = v.toLocaleString('en-US'); n.closest('.cb-sparks-link')?.setAttribute('aria-label', 'Sparks, Balance ' + v.toLocaleString('en-US'));
        }
        window.CardbitSparks?.sync();
        // Unlock animation (Dec 4 2026): the same celebration toast as everywhere else on the site.
        if (!res.already) {
          const m = (j.missions || []).find(x => x.id === id), p = !m && j.period ? j.period.missions.find(x => x.id === id) : null;
          window.CardbitUnlocks?.celebrate({ kind: m ? (m.cat === 'Achievements' ? 'achievement' : 'mission') : p ? p.period : 'mission', title: (m || p || {}).title || res.badge || 'Mission', badge: res.badge || null, art: m ? m.art : null, xp: res.xp, sparks: res.sparks, emote: m ? m.emote : null });
          window.dispatchEvent(new CustomEvent('cardbit:missions-changed', { detail: { id, source: 'page' } }));
        }
      }
    } catch (e) { note = 'Something Went Wrong. Try Again.'; }
    busy = false;
    rerender(note);
  }


  const communityReady = () => { const g = data && data.goals; if (!g) return 0; return [g.current, g.previous].filter(Boolean).reduce((n, w) => n + (w.eligible ? w.goals.filter(x => x.reached && !x.claimed).length : 0), 0); };
  // ---- /rewards: Collector Milestones (Trevor, Dec 6 2026) ----
  // One-time rewards for lifetime paid on Cardbit (top-ups + Pack Pass, refunds don't count): Bonus Cardbits, a
  // Top-Up Boost, Free Shipments and Collector Rings. Data: /api/missions .milestones (app/site/promos/milestones.server.ts).
  const usd = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  function msRow(m, act) {
    // Medallion art (Dec 6 2026): public/site/img/rewards/milestones/<reward>-<metal>.webp, ChatGPT art finished by scripts/site/rewards-icons-webp.py.
    const metal = m.cents < 10000 ? 'bronze' : m.cents < 25000 ? 'silver' : m.cents < 50000 ? 'gold' : 'holo';
    const kind = m.ring ? (m.reward === 'bits' ? 'ring-bits' : 'ring') : m.reward;
    const icon = '<img src="/site/img/rewards/milestones/' + esc(kind) + '-' + metal + '.webp?v=3" alt="" width="64" height="64" loading="lazy" decoding="async">';
    return '<li class="cbml-step' + (act ? ' is-ready' : '') + '"><span class="cbml-icon">' + icon + '</span><div><b>' + esc(usd(m.cents)) + ' Paid</b><span>' + esc(m.title) + '</span></div>' +
      (act ? '<button type="button" class="cb-primary cbml-claim" data-ms-claim="' + m.cents + '">Claim</button>' : '<span class="cbml-lock">Locked</span>') + '</li>';
  }
  function renderMilestones(el, note) {
    const ms = data && data.milestones;
    if (!ms) { el.hidden = true; return; }
    el.hidden = false;
    const next = ms.next;
    const from = !next || next.cents <= 2500 ? 0 : next.cents - (next.cents <= 10000 ? 2500 : 5000); // the step before it
    const pct = next ? Math.max(2, Math.min(100, Math.round(((ms.paidCents - from) / (next.cents - from)) * 100))) : 100;
    const chips = [
      ms.boostReady ? '<span class="cbml-chip">Top-Up Boost Ready: +' + ms.boostReady.pct + '% on Your Next Top-Up (Up to ' + fmt(ms.boostReady.maxBits) + ')</span>' : '',
      ms.shipCredits ? '<span class="cbml-chip">' + ms.shipCredits + ' Free Shipment' + (ms.shipCredits > 1 ? 's' : '') + ' Waiting</span>' : '',
    ].join('');
    const ready = ms.ready.length ? '<h3>Ready to Claim</h3><ul class="cbml-list">' + ms.ready.map(m => msRow(m, true)).join('') + '</ul>' + (ms.ready.length > 1 ? '<button type="button" class="cb-primary cbml-all" data-ms-claim="all">Claim All (' + ms.ready.length + ')</button>' : '') : '';
    const ahead = [next, ...(ms.upcoming || [])].filter(Boolean);
    el.innerHTML = '<div class="cbr-section-head"><div><h2 id="rw-milestones">Collector Milestones</h2><p class="cbr-muted">One-Time Rewards for What You Pay on Cardbit (Top-Ups and ' + esc((window.cardbitPlan && window.cardbitPlan.name) || 'Pack Pass') + '). Each One Unlocks Once.</p></div>' +
      '<div class="cbms-side"><p class="cbms-tally"><b>' + esc(usd(ms.paidCents)) + '</b> Paid So Far</p></div></div>' +
      (next ? '<div class="cbml-next"><p><b>' + esc(usd(next.needCents)) + ' More</b> Unlocks ' + esc(next.title) + '</p><div class="cbms-bar" role="progressbar" aria-label="Progress to the ' + esc(usd(next.cents)) + ' milestone" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div>' +
        '<button type="button" class="cb-secondary cbml-buy" data-cb-buy-cardbits>Buy Cardbits</button></div>' : '') +
      (chips ? '<p class="cbml-chips">' + chips + '</p>' : '') + '<p role="status" class="cbms-status">' + esc(note || '') + '</p>' + ready +
      (ahead.length ? '<h3>Coming Up</h3><ul class="cbml-list">' + ahead.map(m => msRow(m, false)).join('') + '</ul>' : '') +
      '<p class="cbr-muted cbml-fine">Free Play, Sell Back Cardbits and Gift Cards Don’t Count. A Refund or Chargeback Takes Back Bonus Cardbits From Milestones It Drops You Below. Top-Up Boost Adds 10% of the Cardbits You Buy, Up to 150 Bonus Cardbits. Free Shipments Never Expire. <a href="/policies#milestones">Details</a></p>';
  }
  async function claimMilestone(cents, rerender) {
    if (busy) return;
    busy = true;
    let note = '';
    try {
      const r = await fetch('/api/missions', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'milestone', ...(cents === 'all' ? {} : { cents: Number(cents) }) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) note = j.error || 'Something Went Wrong. Try Again.';
      else {
        data.milestones = j.milestones;
        const got = (j.milestoneClaim && j.milestoneClaim.claimed) || [];
        note = got.length ? 'Claimed: ' + got.map(m => m.title).join(', ') : 'Already Claimed.';
        if (j.milestoneClaim && j.milestoneClaim.bits) document.querySelectorAll('[data-wallet-balance]').forEach(n => { n.textContent = fmt(j.milestoneClaim.balance); });
        if (got.length) window.CardbitUnlocks?.celebrate({ kind: 'mission', title: got.length > 1 ? got.length + ' Collector Milestones' : 'Collector Milestone: ' + got[0].title, badge: null });
        window.CardbitBell?.refresh?.();
      }
    } catch (e) { note = 'Something Went Wrong. Try Again.'; }
    busy = false;
    rerender(note);
  }


  // ---- /rewards: Level Rewards (Trevor, Dec 30 2026): Levels 5 to 100 ----
  // One-time Bonus Cardbits for every level past 50, a new BitBot every 5 levels, ranks and rings every 10, free
  // shipments from Level 60 and stars after 100. Data: /api/missions .levelRewards (app/site/rewards/level-rewards.server.ts);
  // null while the new levels aren't open to this collector, and then there is no tab.
  const LW_ART = id => '/site/assets/cardbit-icon-' + esc(id) + '.svg?v=1';
  const lwPlural = (n, word) => fmt(n) + ' ' + word + (n === 1 ? '' : 's');
  function lwRoad(s) {
    const state = s.claimed ? 'done' : s.reached ? 'ready' : 'ahead';
    const ring = s.ring ? '<img class="cblw-ring" src="' + esc(s.ring.url) + '" alt="" loading="lazy" decoding="async">' : '';
    const extras = [s.rank ? esc(s.rank) + ' Rank + Ring' : '', s.ship ? s.ship + ' Free Shipment' + (s.ship === 1 ? '' : 's') + ' a Month' : ''].filter(Boolean);
    return '<li class="cblw-stop is-' + state + (s.ring ? ' has-ring' : '') + '"><span class="cblw-lv">Level ' + s.level + '</span>' +
      '<span class="cblw-art">' + (s.icon ? '<img src="' + LW_ART(s.icon.id) + '" alt="" loading="lazy" decoding="async">' : '') + ring + '</span>' +
      '<b class="cblw-name">' + esc(s.icon ? s.icon.name : s.label) + '</b><span class="cblw-bits">' + fmt(s.bits) + ' Cardbits</span>' +
      extras.map(x => '<span class="cblw-extra">' + x + '</span>').join('') +
      (state === 'ready' ? '<button type="button" class="cb-primary cblw-claim" data-lw-claim="' + s.step + '" aria-label="Claim the Level ' + s.level + ' Reward">Claim</button>'
        : '<span class="cblw-state">' + (state === 'done' ? '✓ Claimed' : 'Locked') + '</span>') + '</li>';
  }
  // Levels 5 to 50 (Trevor, Dec 30 2026): Daily Spins, BitBots, ranks and emotes that open by themselves at the level.
  const lwGives = s => [s.spin ? s.spin.name : '', s.icons.length > 1 ? s.icons.length + ' New BitBots' : s.icons.length ? s.icons[0].name : '', s.rank ? s.rank + ' Rank' : ''].filter(Boolean).join(' + ');
  function lwEarly(s) {
    const many = s.icons.length > 1;
    const lines = [many ? s.icons.map(i => i.name).join(', ') : '', s.rank ? s.rank + ' Rank' : '', ...s.extras].filter(Boolean);
    return '<li class="cblw-stop is-early is-' + (s.reached ? 'done' : 'ahead') + '"><span class="cblw-lv">Level ' + s.level + '</span>' +
      '<span class="cblw-art' + (many ? ' is-trio' : '') + '">' + s.icons.slice(0, 3).map(i => '<img src="' + esc(i.url) + '?v=1" alt="" loading="lazy" decoding="async">').join('') + '</span>' +
      '<b class="cblw-name">' + esc(many ? s.icons.length + ' New BitBots' : s.icons.length ? s.icons[0].name : 'Level ' + s.level) + '</b>' +
      (s.spin ? '<span class="cblw-bits cblw-spin"><img src="/site/assets/cardbit-spin-' + esc(s.spin.id) + '-still.svg?v=1" alt="" width="26" height="26" loading="lazy" decoding="async">' + esc(s.spin.name) + '</span>' : '') +
      lines.map(x => '<span class="cblw-extra">' + esc(x) + '</span>').join('') +
      '<span class="cblw-state">' + (s.reached ? '✓ Unlocked' : 'Locked') + '</span></li>';
  }
  function renderLevels(el, note) {
    const lr = data && data.levelRewards;
    if (!lr) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    // Keep the road where the collector left it when a claim redraws the section.
    const old = el.querySelector('.cblw-road'), left = old ? old.scrollLeft : null;
    const nx = lr.nextEarly || lr.next, gives = lr.nextEarly ? lwGives(nx) : [fmt(nx.bits) + ' Bonus Cardbits', nx.icon ? nx.icon.name : '', nx.rank ? nx.rank + ' Rank' : ''].filter(Boolean).join(' + ');
    const levels = lr.ready.filter(s => !s.star), stars = lr.ready.length - levels.length;
    const what = [levels.length ? (levels.length === 1 ? levels[0].label : 'Levels ' + levels[0].level + ' to ' + levels[levels.length - 1].level) : '', stars ? lwPlural(stars, 'Star') : ''].filter(Boolean).join(' and ');
    el.innerHTML = '<div class="cbr-section-head"><div><h2 id="rw-levels">Level Rewards</h2><p class="cbr-muted">A New BitBot Every 5 Levels, Daily Spins and Ranks on the Way to Level 50, Then Bonus Cardbits for Every Level Past It.</p></div>' +
      '<div class="cbms-side"><p class="cbms-tally"><b>Level ' + lr.level + (lr.stars ? ' ★' + fmt(lr.stars) : '') + '</b> ' + esc(lr.rank) + '</p></div></div>' +
      (lr.ready.length ? '<div class="cblw-ready"><img src="/site/assets/cardbit-bits-card-emblem.png" alt="" width="64" height="64"><div><small>Ready to Claim</small><b>' + fmt(lr.readyBits) + ' Bonus Cardbits</b><span>From ' + esc(what) + '</span></div>' +
        '<button type="button" class="cb-primary" data-lw-claim="all">' + (lr.ready.length > 1 ? 'Claim All (' + lr.ready.length + ')' : 'Claim') + '</button></div>' : '') +
      '<p role="status" class="cbms-status">' + esc(note || '') + '</p>' +
      '<div class="cblw-next"><p><b>' + fmt(nx.xpAway) + ' XP</b> to ' + esc(nx.label) + '</p><span>' + esc(gives) + '</span><div class="cbms-bar" role="progressbar" aria-label="Progress to ' + esc(nx.label) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + nx.pct + '"><span style="width:' + Math.max(2, nx.pct) + '%"></span></div></div>' +
      '<h3 class="cblw-h">The Road to Level 100</h3><ol class="cblw-road" tabindex="0" aria-label="Level Rewards From Level 5 to Level 100">' + lr.early.map(lwEarly).join('') + lr.road.map(lwRoad).join('') + '</ol>' +
      '<ul class="cblw-perks"><li><b>' + fmt(lr.small.bits) + ' Cardbits</b><span>For Each Level in Between, After Level 50</span></li>' +
      '<li><b>' + (lr.ship.perMonth ? lr.ship.left + ' of ' + lr.ship.perMonth + ' Left This Month' : 'Free Shipments') + '</b><span>' + (lr.ship.perMonth ? 'Free ' + (lr.ship.perMonth === 1 ? 'Shipment' : 'Shipments') + ' From Your Level, Used by Itself' : '1 a Month From Level 60, 2 From Level 75') + '</span></li>' +
      '<li><b>★ Every ' + fmt(lr.star.xp) + ' XP</b><span>After Level 100: a Star and ' + fmt(lr.star.bits) + ' Cardbits, With No Limit</span></li></ul>' +
      '<p class="cbr-muted cbml-fine">Rewards Up to Level 50 Unlock by Themselves. Each Bonus Cardbits Reward Pays Once. If a Pack Is Reversed and You Drop Below a Level, Its Bonus Cardbits Are Taken Back. Free Shipments Reset on the 1st (Central) and Don’t Carry Over. <a href="/policies#level-rewards">Details</a></p>';
    const road = el.querySelector('.cblw-road');
    if (left != null) road.scrollLeft = left;
    else lwCenter(el);
  }
  /** Start the road at the first reward that isn't claimed yet (phones scroll it sideways). */
  function lwCenter(el) {
    const road = el.querySelector('.cblw-road'), stop = road && (road.querySelector('.is-ready') || road.querySelector('.is-ahead'));
    if (stop && road.scrollWidth > road.clientWidth) road.scrollLeft = Math.max(0, stop.offsetLeft - road.offsetLeft - 12);
  }
  async function claimLevel(step, rerender) {
    if (busy) return;
    busy = true;
    let note = '';
    try {
      const r = await fetch('/api/missions', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'level', ...(step === 'all' ? {} : { step: Number(step) }) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) note = j.error || 'Something Went Wrong. Try Again.';
      else {
        data.levelRewards = j.levelRewards;
        const got = (j.levelClaim && j.levelClaim.claimed) || [], bits = (j.levelClaim && j.levelClaim.bits) || 0;
        note = got.length ? 'Claimed: ' + fmt(bits) + ' Bonus Cardbits' : 'Already Claimed.';
        if (bits) document.querySelectorAll('[data-wallet-balance]').forEach(n => { n.textContent = fmt(j.levelClaim.balance); });
        if (got.length) window.CardbitUnlocks?.celebrate({ kind: 'level', title: '+' + fmt(bits) + ' Bonus Cardbits', badge: null });
        window.CardbitBell?.refresh?.();
      }
    } catch (e) { note = 'Something Went Wrong. Try Again.'; }
    busy = false;
    rerender(note);
  }

  // ---- /rewards: Community (Trevor, Dec 6 2026): Community Goals + Pull of the Week ----
  // Data: /api/missions .goals (community-goals.server.ts) and .potw (pull-of-week.server.ts).
  const dayLeft = iso => { const ms = new Date(iso).getTime() - Date.now(); const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24; return ms <= 0 ? 'Ended' : d ? d + 'd ' + h + 'h Left' : h + 'h Left'; };
  // Phone redesign (Trevor, Dec 7 2026: "the community reward doesn't make sense"): a plain 3-step explainer, the
  // viewer's own status (in or not yet), then one row per goal with its reward, progress and Claim, plus Claim All.
  function goalsHtml(g, label, current) {
    const top = g.goals[g.goals.length - 1].target;
    const pct = Math.min(100, Math.round((g.opened / top) * 100));
    const open = g.goals.filter(x => x.reached && g.eligible && !x.claimed);
    const total = g.goals.reduce((n, x) => n + (x.sparks || 0), 0);
    const rows = g.goals.map(x => {
      const left = Math.max(0, x.target - g.opened);
      const state = !x.reached ? '<span class="cbcg-togo">' + fmt(left) + ' To Go</span>' :
        !g.eligible ? '<span class="cbcg-togo is-done">Reached</span>' :
        x.claimed ? '<span class="cbcg-done">' + CHECK + 'Claimed</span>' :
        '<button type="button" class="cb-primary cbcg-claim" data-goal="' + esc(g.week) + ':' + x.n + '">Claim</button>';
      return '<li class="cbcg-goal' + (x.reached ? ' is-reached' : '') + (x.claimed ? ' is-claimed' : '') + '"><span class="cbcg-num" aria-hidden="true">' + x.n + '</span>' +
        '<span class="cbcg-what"><b>+' + fmt(x.sparks) + ' Sparks' + boostTag(x) + '</b><span>When the Community Opens ' + fmt(x.target) + ' Paid Packs</span>' +
        '<span class="cbcg-mini" aria-hidden="true"><i style="width:' + Math.min(100, Math.round((g.opened / x.target) * 100)) + '%"></i></span></span>' + state + '</li>';
    }).join('');
    const you = g.eligible
      ? '<p class="cbcg-you is-in">' + CHECK + '<span><b>You’re In.</b> You Opened ' + fmt(g.yours) + ' Paid Pack' + (g.yours === 1 ? '' : 's') + (current ? ' This Week' : ' Last Week') + ', So You Get Every Goal Reward Below.</span></p>'
      : current ? '<p class="cbcg-you"><span><b>You’re Not In Yet.</b> Open 1 Paid Pack This Week to Get Every Goal Reward, Including Goals Already Reached.</span><a class="cb-primary cbcg-shop" href="/packs">Shop Packs</a></p>'
      : '<p class="cbcg-you"><span>You Didn’t Open a Paid Pack Last Week, So These Rewards Aren’t Yours. Open One This Week to Join.</span></p>';
    return '<div class="cbcg' + (current ? '' : ' is-prev') + '"><div class="cbcg-top"><p class="cbcg-k">' + esc(label) + '</p>' + (current ? '<span class="cbcg-time">' + CLOCK + esc(dayLeft(g.endsAt)) + '</span>' : '') + '</div>' +
      '<p class="cbcg-n"><b>' + fmt(g.opened) + '</b> Paid Packs Opened by Everyone' + (g.opened >= top ? ' · All Goals Reached!' : '') + '</p>' +
      '<div class="cbms-bar cbcg-bar" role="progressbar" aria-label="Community packs opened" aria-valuemin="0" aria-valuemax="' + top + '" aria-valuenow="' + Math.min(g.opened, top) + '"><span style="width:' + pct + '%"></span></div>' +
      you + '<ol class="cbcg-goals">' + rows + '</ol>' +
      (open.length > 1 ? '<button type="button" class="cb-primary cbcg-all" data-goal-all="' + esc(g.week) + '">Claim All · +' + fmt(open.reduce((n, x) => n + x.sparks, 0)) + ' Sparks</button>' : '') +
      (current ? '<p class="cbr-muted cbcg-fine">Up to ' + fmt(total) + ' Sparks Each This Week. Unclaimed Rewards Stay Claimable Through Next Week.</p>' : '') + '</div>';
  }
  const GOALS_HOW = '<ol class="cbcg-how"><li><b>1</b><span>Every Paid Pack Anyone Opens This Week Counts Toward the Goals.</span></li>' +
    '<li><b>2</b><span>Each Goal Reached Unlocks Sparks for Everyone Who Opened at Least 1 Paid Pack This Week.</span></li>' +
    '<li><b>3</b><span>Claim Your Sparks Here. Goals Reset Every Monday.</span></li></ol>';
  // Pull of the Week (redesign Dec 6 2026, Trevor: "needs a lot of improvement"): last week's winner in a spotlight,
  // then the nominees as tier-lit cards with a live vote meter, a Leading tag and the viewer's own vote marked.
  const POTW_BADGE = '/site/img/badges/potw-win.webp';
  const CROWN = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/></svg>';
  const CLOCK = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function potwHtml(p) {
    if (!p) return '';
    const total = p.nominees.reduce((n, x) => n + (x.votes || 0), 0);
    const top = Math.max(0, ...p.nominees.map(x => x.votes || 0));
    const tier = t => String(t || '').toLowerCase();
    const card = n => {
      const pct = total ? Math.round((n.votes / total) * 100) : 0;
      const lead = top > 0 && n.votes === top;
      const act = n.mine ? '<span class="cbpw-state is-mine">Your Pull</span>' : p.myVote === n.copyId ? '<span class="cbpw-state is-voted">' + CHECK + 'Your Vote</span>' :
        '<button type="button" class="cbpw-vote" data-potw="' + esc(n.copyId) + '" aria-label="Vote for ' + esc(n.name) + ' pulled by ' + esc(n.owner) + '">Vote</button>';
      return '<li class="cbpw-card t-' + esc(tier(n.tier)) + (p.myVote === n.copyId ? ' is-voted' : '') + (lead ? ' is-lead' : '') + '">' +
        '<div class="cbpw-art">' + (n.image ? '<img src="' + esc(n.image) + '" alt="" loading="lazy" decoding="async" width="180" height="252">' : '<span class="cbpw-ph"></span>') +
        '<span class="cbpw-tier">' + esc(n.tier) + '</span>' + (lead ? '<span class="cbpw-lead">' + CROWN + 'Leading</span>' : '') + '</div>' +
        '<div class="cbpw-body"><b class="cbpw-name">' + esc(n.name) + '</b><span class="cbpw-set">' + esc(n.setName) + '</span><span class="cbpw-by">Pulled by <strong>' + esc(n.owner) + '</strong></span>' +
        '<div class="cbpw-meter" aria-hidden="true"><i style="width:' + Math.max(pct, n.votes ? 4 : 0) + '%"></i></div><span class="cbpw-count">' + fmt(n.votes) + (n.votes === 1 ? ' Vote' : ' Votes') + (total ? ' · ' + pct + '%' : '') + '</span>' + act + '</div></li>';
    };
    const w = p.winner;
    const hero = w ? '<div class="cbpw-hero t-' + esc(tier(w.tier)) + '"><div class="cbpw-hero-art">' + (w.image ? '<img src="' + esc(w.image) + '" alt="" loading="lazy" decoding="async" width="150" height="210">' : '') + '</div>' +
      '<div class="cbpw-hero-copy"><span class="cbpw-hero-k"><img src="' + POTW_BADGE + '" alt="" width="34" height="34">Last Week’s Pull of the Week</span><b>' + esc(w.name) + '</b><span class="cbpw-set">' + esc(w.setName) + ' · ' + esc(w.tier) + '</span>' +
      '<span class="cbpw-by">Pulled by <strong>' + esc(w.owner) + '</strong> · ' + fmt(w.votes) + (w.votes === 1 ? ' Vote' : ' Votes') + '</span>' +
      '<span class="cbpw-hero-ring"><img src="/site/img/pass/rings/potw.svg" alt="" width="40" height="40">' + (w.you ? 'That’s Yours! Wear the Pull of the Week Ring This Week in Customize → Ring.' : 'Wears the Pull of the Week Ring All Week') + '</span></div></div>' : '';
    const head = '<div class="cbpw-head"><img src="' + POTW_BADGE + '" alt="" width="56" height="56"><div><b>Vote for Last Week’s Best Hit</b><span>Last Week’s Biggest Hits Worth 5,000+ Cardbits, One per Collector. The Winner Gets the Badge and Wears the Ring for a Week.</span></div>' +
      '<span class="cbpw-clock">' + CLOCK + esc(dayLeft(p.closesAt)) + '</span></div>';
    return '<div class="cbpw">' + hero + head +
      (p.nominees.length ? '<ol class="cbpw-rail">' + p.nominees.map(card).join('') + '</ol><p class="cbr-muted cbpw-fine">One Vote per Collector. You Can Change It Until Voting Closes Sunday Night.' + (data && data.topupLocked && data.votesLocked !== false ? ' Voting Unlocks With Your First Top-Up.' : '') + '</p>' :
        '<p class="cbpw-empty">No Hits Worth 5,000+ Cardbits Last Week. Next Week’s Vote Starts Monday.</p>') + '</div>';
  }
  function renderCommunity(el, note) {
    if (!data || (!data.goals && !data.potw)) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = '<div class="cbr-section-head"><div><h2 id="rw-community">Community</h2><p class="cbr-muted">A Vote on Last Week’s Best Hit, and Weekly Goals Everyone Works Toward Together.</p></div></div><p role="status" class="cbms-status">' + esc(note || '') + '</p>' +
      (data.potw ? '<h3 class="cbcg-h" id="potw" tabindex="-1">Pull of the Week</h3>' + potwHtml(data.potw) : '') +
      (data.goals ? '<h3 class="cbcg-h">Community Goals</h3>' + GOALS_HOW + goalsHtml(data.goals.current, 'This Week', true) + (data.goals.previous ? goalsHtml(data.goals.previous, 'Last Week · Claim Before Sunday', false) : '') : '');
  }
  async function communityAct(body, rerender) {
    if (busy) return;
    busy = true;
    let note = '';
    try {
      const r = await fetch('/api/missions', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok && j.code === 'topup_required') { note = j.error || 'Voting Unlocks With Your First Top-Up.'; (window.CardbitSiteAuth?.buy || (() => location.assign('/cardbits?cb_buy=')))(); }
      else if (!r.ok) note = j.error || 'Something Went Wrong. Try Again.';
      else {
        if (j.potw) { data.potw = j.potw; note = 'Vote Saved.'; }
        if (j.goals) { window.CardbitSparks?.sync(); data.goals = j.goals; note = j.goalClaim && j.goalClaim.sparks ? 'Community Goal Claimed · +' + fmt(j.goalClaim.sparks) + ' Sparks' : 'Already Claimed.';
          if (j.goalClaim && j.goalClaim.sparks && !j.goalClaim.already) for (const n of document.querySelectorAll('[data-sparks-balance]')) { const v = (Number(String(n.textContent).replace(/[^0-9]/g, '')) || 0) + j.goalClaim.sparks; n.textContent = v.toLocaleString('en-US'); } }
      }
    } catch (e) { note = 'Something Went Wrong. Try Again.'; }
    busy = false;
    rerender(note);
  }

  // ---- /rewards: Invite Friends (F6) ----
  // Redesign (Trevor, Dec 7 2026: "this needs to look better too"): reward hero with the ChatGPT handshake badge,
  // three steps, your numbers, the link with Copy / Share / Text / Email, and the Recruiter / Ambassador badges.
  let invite = null;
  const inviteBadge = id => (data && data.missions || []).find(m => m.id === id);
  function renderInvite(sec, note) {
    const v = invite;
    const usd = '$' + fmt(v.minTopupBits / 100);
    // Dec 7 2026 (Trevor): the friend gets +20% extra on a first top-up of $10+ (max 1,000), on top of the First
    // Top-Up Bonus everyone gets, so "+40%"; the inviter gets 1,000 after the hold.
    const fpct = Number(v.friendPct) || 0, total = fpct + (Number(v.firstTopupPct) || 0);
    const friendGift = fpct ? '+' + total + '%' : fmt(v.bits);
    const steps = [
      ['Share Your Link', 'Send it to a friend, or tap Share on any pull. Your link is built into the share.'],
      ['They Join and Top Up ' + usd + '+', fpct ? 'They sign up with your link and get +' + total + '% Bonus Cardbits on a first top-up of ' + usd + ' or more, right away.' : 'Your friend signs up with your link and makes a first top-up of ' + usd + ' or more.'],
      ['You Get ' + fmt(v.bits), 'After the ' + v.holdDays + '-day hold clears, ' + fmt(v.bits) + ' Bonus Cardbits land in your balance.'],
    ];
    const badge = (id, label) => {
      const m = inviteBadge(id);
      if (!m) return '';
      const st = m.state === 'claimed' ? '<span class="cbiv-bst is-done">✓ Earned</span>' : m.state === 'ready' ? '<span class="cbiv-bst is-ready">Ready to Claim</span>' : '<span class="cbiv-bst">' + fmt(m.progress) + ' / ' + fmt(m.goal) + '</span>';
      return '<li class="cbiv-badge is-' + m.state + '">' + (m.art ? '<img src="' + esc(m.art) + '" alt="" width="56" height="56" loading="lazy" decoding="async">' : '') +
        '<div><b>' + esc(m.badge || label) + '</b><span>' + esc(m.detail) + '</span><span class="cbiv-brw">' + [m.xp && '+' + fmt(m.xp) + ' XP', m.sparks && '+' + fmt(m.sparks) + ' Sparks'].filter(Boolean).join(' · ') + '</span></div>' + st + '</li>';
    };
    const badges = badge('referral-1', 'Recruiter') + badge('referral-5', 'Ambassador');
    const msg = fpct
      ? 'Open Pokémon card packs on Cardbit. Sign up with my link and get ' + friendGift + ' Bonus Cardbits on your first top-up of ' + usd + '+: ' + v.link
      : 'Open Pokémon card packs on Cardbit. Sign up with my link and we both get ' + fmt(v.bits) + ' bonus Cardbits: ' + v.link;
    let by = '';
    if (v.invitedBy) {
      if (v.invitedTerms === 1) by = v.invitedBy === 'PAID' ? 'Your Referral Bonus Was Paid.' : v.invitedBy === 'VOID' ? 'That Invite Didn’t Qualify.' : 'Your Bonus Pays After Your First $10+ Top-Up Clears the Hold.';
      else by = v.friendBonusBits > 0 ? 'Your Invite Bonus of ' + fmt(v.friendBonusBits) + ' Cardbits Came With Your First Top-Up.' : v.invitedBy === 'VOID' ? 'That Invite Didn’t Qualify.' : 'Top Up ' + usd + ' or More to Get ' + friendGift + ' on Your First Top-Up.';
    }
    sec.innerHTML = '<div class="cbiv-hero"><img class="cbiv-art" src="/site/img/badges/referral-1.webp" alt="" width="104" height="104" decoding="async">' +
      '<div class="cbiv-copy"><p class="cbiv-kick">Invite Friends</p><h2 id="rw-invite">' + (fpct ? 'Get ' + fmt(v.bits) + ' Cardbits When a Friend Tops Up ' + usd + '+' : 'Give ' + fmt(v.bits) + ', Get ' + fmt(v.bits)) + '</h2>' +
      (fpct ? '<p>It has to be their first top-up, and <b>' + usd + ' or more</b>. They get <b>' + friendGift + ' Bonus Cardbits</b> on it, and you get <b>' + fmt(v.bits) + '</b> for each friend.</p>'
        : '<p>Every friend who joins and tops up earns you both <b>' + fmt(v.bits) + ' Bonus Cardbits</b>.</p>') + '</div></div>' +
      '<div class="cbiv-link"><label for="cbms-link">Your Invite Link</label><div class="cbiv-field"><input id="cbms-link" readonly value="' + esc(v.link) + '">' +
      '<button type="button" class="cb-primary" data-invite-copy>Copy Link</button></div>' +
      '<div class="cbiv-share">' + (navigator.share ? '<button type="button" class="cb-secondary" data-invite-share>Share</button>' : '') +
      '<a class="cb-secondary" href="sms:?&amp;body=' + encodeURIComponent(msg) + '">Text</a>' +
      '<a class="cb-secondary" href="mailto:?subject=' + encodeURIComponent('Open Pokémon packs with me on Cardbit') + '&amp;body=' + encodeURIComponent(msg) + '">Email</a></div>' +
      '<p role="status" class="cbms-status" data-invite-status>' + esc(note || '') + '</p></div>' +
      '<div class="cbiv-stats" role="list">' +
      '<div role="listitem"><b>' + fmt(v.joined ?? (v.paid + v.waiting)) + '</b><span>Friends Joined</span></div>' +
      '<div role="listitem"><b>' + fmt(v.holding ?? v.waiting) + '</b><span>In the ' + v.holdDays + '-Day Hold</span></div>' +
      '<div role="listitem" class="is-paid"><b>' + fmt(v.earnedBits ?? v.paid * v.bits) + '</b><span>Cardbits Earned</span></div></div>' +
      '<h3 class="cbiv-h">How It Works</h3><ol class="cbiv-steps">' + steps.map((x, i) => '<li><span class="cbiv-num" aria-hidden="true">' + (i + 1) + '</span><div><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div></li>').join('') + '</ol>' +
      (badges ? '<h3 class="cbiv-h">Invite Badges</h3><ul class="cbiv-badges">' + badges + '</ul>' : '') +
      (by ? '<p class="cbiv-by">You Joined With a Friend’s Link. ' + by + '</p>' : '') +
      (v.canClaim ? '<form class="cbiv-link cbiv-claim" data-invite-claim novalidate><label for="cbiv-code">Got a Friend’s Invite Code?</label>' +
        '<div class="cbiv-field"><input id="cbiv-code" name="code" maxlength="10" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Enter Code"><button type="submit" class="cb-secondary">Apply Code</button></div>' +
        '<p class="cbms-status" data-claim-status role="status">' + (fpct ? 'Get ' + friendGift + ' Bonus Cardbits on Your First Top-Up of ' + usd + ' or More.' : '') + '</p></form>' : '') +
      '<p class="cbiv-fine">' + fmt(v.bits) + ' Bonus Cardbits per friend whose first top-up of ' + usd + '+ clears the ' + v.holdDays + '-day hold. ' + (fpct && total > fpct ? 'Your friend’s +' + total + '% is the +' + (total - fpct) + '% First Top-Up Bonus plus an extra +' + fpct + '% from you (up to ' + fmt(v.friendCapBits) + ' Bonus Cardbits). ' : fpct ? 'Your friend’s +' + fpct + '% is up to ' + fmt(v.friendCapBits) + ' Bonus Cardbits. ' : '') + 'Bonus Cardbits have no cash value. Accounts that share a device, payment card or internet connection don’t qualify. <a href="/policies#referrals">Referral Terms</a></p>';
  }
  async function mountInvite(after) {
    try { const r = await fetch('/api/referral', { credentials: 'same-origin', headers: { Accept: 'application/json' } }); if (!r.ok) return false; invite = await r.json(); } catch (e) { return false; }
    if (!invite.on) return false;
    const v = invite;
    const sec = document.createElement('section');
    sec.id = 'invite'; sec.className = 'cbr-card cbms cbms-invite cbiv'; sec.setAttribute('aria-labelledby', 'rw-invite');
    renderInvite(sec, '');
    after.after(sec);
    sec.addEventListener('click', async e => {
      const st = sec.querySelector('[data-invite-status]');
      if (e.target.closest('[data-invite-copy]')) {
        try { await navigator.clipboard.writeText(v.link); st.textContent = 'Link Copied.'; const b = e.target.closest('[data-invite-copy]'); b.textContent = '✓ Copied'; setTimeout(() => { b.textContent = 'Copy Link'; }, 2000); } catch (err) { const i = sec.querySelector('#cbms-link'); i.select(); st.textContent = 'Press Copy on Your Keyboard to Copy the Link.'; }
      } else if (e.target.closest('[data-invite-share]')) {
        const fp = Number(v.friendPct) || 0, tot = fp + (Number(v.firstTopupPct) || 0);
        const text = fp ? 'Open Pokémon card packs on Cardbit. Sign up with my link and get +' + tot + '% Bonus Cardbits on your first top-up of $' + fmt(v.minTopupBits / 100) + '+:' : 'Open Pokémon card packs on Cardbit. We both get ' + v.bits + ' bonus Cardbits:';
        try { await navigator.share({ title: 'Cardbit', text, url: v.link }); } catch (err) { /* closed */ }
      }
    });
    sec.addEventListener('submit', async e => {
      const form = e.target.closest('[data-invite-claim]');
      if (!form) return;
      e.preventDefault();
      const st = form.querySelector('[data-claim-status]'), btn = form.querySelector('button');
      const code = String(form.querySelector('input').value || '').trim().toUpperCase();
      if (!/^[A-Z0-9]{5,10}$/.test(code)) { st.textContent = 'Enter the Code Exactly as Your Friend Shared It.'; return; }
      btn.disabled = true; st.textContent = 'Checking…';
      try {
        const r = await fetch('/api/referral', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'claim', code }) });
        const out = await r.json().catch(() => ({}));
        if (!r.ok) { st.textContent = out.error || 'That Code Didn’t Work. Try Again.'; btn.disabled = false; return; }
        try { localStorage.removeItem('cbRef'); } catch (err) { /* private mode */ }
        const again = await fetch('/api/referral', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
        if (again.ok) invite = await again.json();
        renderInvite(sec, 'Code Applied. Your Bonus Comes With Your First Top-Up of $' + fmt(invite.minTopupBits / 100) + ' or More.');
      } catch (err) { st.textContent = 'Couldn’t Reach Cardbit. Try Again.'; btn.disabled = false; }
    });
    sec.querySelector('#cbms-link')?.addEventListener('focus', ev => ev.target.select());
    return true;
  }

  // ---- /rewards: How to Earn XP ----
  // Redesign (Trevor, Dec 7 2026: "needs updated with all of the ways to get XP and it needs to look better").
  // Every number comes from the server: data.xpGuide (app/site/rewards/xp-guide.server.ts) for packs, check-in, share,
  // Pack Pass, Daily Spin XP results, Double XP events and Advent doors; data.period / data.missions for missions.
  // cardbit-rewards.js still fills [data-rw-earn] (kept, hidden) so its render never breaks.
  const XP_ART = n => '/site/img/' + n + '.webp';
  function xpRow(o) {
    const st = o.state === 'claimed' ? '<span class="cbxp-st is-done">✓ Done</span>'
      : o.state === 'ready' ? '<button type="button" class="cb-primary cbxp-btn" data-xp-go="missions">Claim</button>'
      : o.go ? '<button type="button" class="cb-secondary cbxp-btn" ' + o.go + '>' + esc(o.goLabel) + '</button>'
      : o.href ? '<a class="cb-secondary cbxp-btn" href="' + esc(o.href) + '">' + esc(o.goLabel) + '</a>'
      : o.count ? '<span class="cbxp-st">' + esc(o.count) + '</span>' : '';
    return '<li class="cbxp-row' + (o.state ? ' is-' + o.state : '') + '"><span class="cbxp-pill">' + esc(o.xp) + '</span><div class="cbxp-txt"><b>' + esc(o.title) + '</b><span>' + esc(o.detail) + '</span></div>' + st + '</li>';
  }
  function renderXp() {
    const sec = document.querySelector('section[aria-labelledby="rw-earn"]');
    if (!sec || !data) return;
    const g = data.xpGuide;
    if (!g) { sec.classList.remove('cbxp-on'); return; }
    if (sec.contains(document.activeElement) && document.activeElement !== document.body && sec.querySelector('.cbxp')) return; // don't yank focus
    let box = sec.querySelector('.cbxp');
    if (!box) { box = document.createElement('div'); box.className = 'cbxp'; sec.append(box); sec.classList.add('cbxp-on'); }
    const head = sec.querySelector('#rw-earn');
    const per = g.packPer100;
    const period = (data.period && data.period.missions) || [];
    const daily = period.filter(m => m.period === 'daily' && m.xp);
    const weekly = period.filter(m => m.period === 'weekly' && m.xp);
    const checkBtn = document.querySelector('[data-rw-checkin]');
    const checkedIn = !!(checkBtn && checkBtn.disabled);
    const dailyFree = g.checkIn + daily.reduce((n, m) => n + m.xp, 0) + (g.share || 0);
    const weeklyXp = weekly.reduce((n, m) => n + m.xp, 0);
    const once = (data.missions || []).filter(m => m.xp && !m.limited);
    const onceLeft = once.filter(m => m.state !== 'claimed');
    const onceLeftXp = onceLeft.reduce((n, m) => n + m.xp, 0);
    const cnt = (cat) => { const l = onceLeft.filter(m => m.cat === cat); return { n: l.length, xp: l.reduce((t, m) => t + m.xp, 0) }; };
    const mis = cnt('Missions'), ach = cnt('Achievements');
    const live = (g.events || []).find(e => e.live);
    const mult = m => (m === 2 ? 'Double' : m === 3 ? 'Triple' : m + 'x') + ' XP';
    const day = iso => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Chicago' });
    const ex = [500, 1200, 3500].map(b => '<li><span>' + fmt(b) + ' <i>Cardbits</i></span><b>' + fmt(Math.round(b * per / 100) * (live ? live.multiplier : 1)) + ' XP</b></li>').join('');
    const pass = g.pass ? '<div class="cbxp-pass"><img src="' + XP_ART('badges/pass-1') + '" alt="" width="40" height="40" loading="lazy" decoding="async"><p><b>' + esc(g.pass.name) + ' Boost:</b> ' +
      g.pass.tiers.map(t => '+' + t.pct + '% ' + esc(t.name)).join(' · ') + ' on Pack XP.</p><a class="cbxp-link" href="' + esc(g.pass.path) + '">See ' + esc(g.pass.name) + '</a></div>' : '';
    const dailyRows = [
      // The check-in (level card) and the Check In daily mission are one habit, so they show as one row.
      (() => { const cm = daily.find(m => m.id === 'daily-checkin'); const xp = g.checkIn + (cm ? cm.xp : 0);
        const state = !checkedIn ? '' : cm && cm.state === 'ready' ? 'ready' : cm && cm.state !== 'claimed' ? '' : 'claimed';
        return { xp: '+' + xp, title: 'Daily Check-In', detail: cm ? 'Check in on your level card (+' + g.checkIn + '), then claim the Check In mission (+' + cm.xp + '). Keeps your streak going.' : 'Tap Check In on your level card. Keeps your streak going too.', state, go: 'data-xp-checkin', goLabel: 'Check In' }; })(),
      ...daily.filter(m => m.id !== 'daily-checkin').map(m => ({ xp: '+' + m.xp, title: m.title, detail: m.detail, state: m.state === 'open' ? '' : m.state, count: m.goal > 1 ? fmt(m.progress) + ' / ' + fmt(m.goal) : '', go: m.id === 'daily-spin' ? 'data-xp-go="spins"' : '', goLabel: m.id === 'daily-spin' ? 'Spin' : '', href: m.id === 'daily-pack' ? '/packs' : '' }))
        .map(o => (o.href && !o.goLabel ? { ...o, goLabel: 'Open' } : o)),
      g.share ? { xp: '+' + g.share, title: 'Share a Pull', detail: 'Share or save a pull picture from your pack results or My Vault. Once a day.' } : null,
      g.spin ? { xp: g.spin.min === g.spin.max ? '+' + g.spin.max : g.spin.min + '–' + g.spin.max, title: 'Daily Spin XP Prizes', detail: 'Some Daily Spin results are XP. See What You Can Win on each spin.', go: 'data-xp-go="spins"', goLabel: 'Spins' } : null,
    ].filter(Boolean);
    const weeklyRows = weekly.map(m => ({ xp: '+' + m.xp, title: m.title, detail: m.detail, state: m.state === 'open' ? '' : m.state, count: fmt(m.progress) + ' / ' + fmt(m.goal) }));
    const events = [];
    for (const e of g.events || []) events.push({ xp: (e.multiplier === 2 ? '2x' : e.multiplier + 'x'), title: e.live ? mult(e.multiplier) + ' Is Live' : mult(e.multiplier) + ' · ' + day(e.startsAt), detail: 'Every paid pack earns ' + e.multiplier + 'x pack XP' + (e.live ? ' until ' + new Date(e.endsAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) + ' CT.' : ' all day (Central).'), href: e.live ? '/packs' : '', goLabel: e.live ? 'Open' : '' });
    if (g.advent) {
      events.push({ xp: '+' + g.advent.tueThu, title: 'Advent Calendar Doors', detail: 'Tuesday and Thursday doors give XP and Sparks through Dec 23.', href: '/holiday', goLabel: 'Open' });
      if (g.advent.bonusDoor) events.push({ xp: '+' + g.advent.bonusDoor, title: 'Advent Bonus Door', detail: 'One extra door you can open on any one day through Dec ' + g.advent.bonusDoorUntil + '.', href: '/holiday', goLabel: 'Open' });
    }
    const block = (art, title, sub, rows) => '<section class="cbxp-blk"><div class="cbxp-bh"><img src="' + XP_ART(art) + '" alt="" width="44" height="44" loading="lazy" decoding="async"><div><h3>' + esc(title) + '</h3><p>' + esc(sub) + '</p></div></div><ul class="cbxp-rows">' + rows.map(xpRow).join('') + '</ul></section>';
    box.innerHTML = '<div class="cbxp-hero"><img class="cbxp-hart" src="' + XP_ART('badges/level-10') + '" alt="" width="96" height="96" decoding="async"><div class="cbxp-hcopy" data-xp-head></div></div>' +
      '<ul class="cbxp-stats"><li><b>' + fmt(dailyFree) + ' XP</b><span>Free Every Day</span></li><li><b>' + fmt(weeklyXp) + ' XP</b><span>Every Week</span></li><li><b>' + fmt(onceLeftXp) + ' XP</b><span>Left in Missions</span></li></ul>' +
      (live ? '<p class="cbxp-live"><b>' + esc(mult(live.multiplier)) + ' Is Live</b> Paid packs earn ' + live.multiplier + 'x pack XP today.</p>' : '') +
      '<section class="cbxp-feat"><div class="cbxp-fh"><img src="' + XP_ART('badges/packs-10') + '" alt="" width="64" height="64" loading="lazy" decoding="async"><div><p class="cbxp-kick">Biggest Source</p><h3>Open Paid Packs</h3></div></div>' +
      '<p class="cbxp-big"><b>' + per + ' XP</b> for Every 100 Cardbits You Spend on Packs</p><ul class="cbxp-ex" aria-label="Examples">' + ex + '</ul>' + pass +
      '<a class="cb-primary cbxp-cta" href="/packs">Browse Packs</a></section>' +
      '<div class="cbxp-cols">' + block('badges/streak-7', 'Every Day', 'Up to ' + fmt(dailyFree) + ' XP a Day Without Spending. Resets at Midnight Central.', dailyRows) +
      block('badges/streak-30', 'Every Week', 'Weekly Missions Run Monday to Sunday Central.', weeklyRows) + '</div>' +
      '<section class="cbxp-blk"><div class="cbxp-bh"><img src="' + XP_ART('rewards/cat-missions') + '" alt="" width="44" height="44" loading="lazy" decoding="async"><div><h3>One-Time Missions &amp; Badges</h3><p>Each Pays Its XP Once, With a Badge for Your Case.</p></div></div>' +
      '<ul class="cbxp-tiles"><li><img src="' + XP_ART('rewards/cat-missions') + '" alt="" width="52" height="52" loading="lazy" decoding="async"><b>Missions</b><span>' + fmt(mis.n) + ' Left · ' + fmt(mis.xp) + ' XP</span><button type="button" class="cb-secondary cbxp-btn" data-xp-go="missions" data-xp-cat="missions">View</button></li>' +
      '<li><img src="' + XP_ART('rewards/cat-achievements') + '" alt="" width="52" height="52" loading="lazy" decoding="async"><b>Pokédex Achievements</b><span>' + fmt(ach.n) + ' Left · ' + fmt(ach.xp) + ' XP</span><button type="button" class="cb-secondary cbxp-btn" data-xp-go="missions" data-xp-cat="achievements">View</button></li>' +
      (invite && invite.on ? '<li><img src="' + XP_ART('badges/referral-1') + '" alt="" width="52" height="52" loading="lazy" decoding="async"><b>Invite Friends</b><span>Recruiter and Ambassador Badges Pay XP</span><button type="button" class="cb-secondary cbxp-btn" data-xp-go="invite">Invite</button></li>' : '') + '</ul></section>' +
      (events.length ? block('badges/whatnot-bonus', 'Bonus Events', 'Limited-Time Ways to Earn Extra XP.', events) : '') +
      '<p class="cbxp-fine">XP Has No Cash Value and Never Turns Into Cardbits. Free Spins, Free Openings and Demo Openings Don’t Earn Pack XP or Count Toward the Leaderboard. Cardbits From Sell Backs Earn XP When You Spend Them on Packs.</p>';
    if (head) box.querySelector('[data-xp-head]').append(head);
    const sub = document.createElement('p'); sub.textContent = 'Every Level Unlocks Something New: Bigger Daily Spins, Icons and Rings. Here’s Every Way to Earn It.';
    box.querySelector('[data-xp-head]').append(sub);
  }
  function wireXp() {
    const sec = document.querySelector('section[aria-labelledby="rw-earn"]');
    if (!sec || sec.dataset.xpWired) return;
    sec.dataset.xpWired = '1';
    sec.addEventListener('click', e => {
      const ci = e.target.closest('[data-xp-checkin]');
      if (ci) { const b = document.querySelector('[data-rw-checkin]'); if (b && !b.disabled) { b.click(); setTimeout(() => { document.activeElement?.blur?.(); renderXp(); }, 1500); } return; }
      const go = e.target.closest('[data-xp-go]');
      if (!go) return;
      if (go.dataset.xpCat) { cat = go.dataset.xpCat; try { localStorage.setItem('cbms-cat', cat); } catch (err) { /* private mode */ } const ms = document.getElementById('missions'); if (ms) renderRewards(ms, ''); }
      showView(go.dataset.xpGo, { remember: true, scroll: 'section', focus: true });
    });
  }

  // ---- /pokedex ----
  // Redesign (Trevor, Dec 1 2026): a field-research dex in Cardbit's own style. Pictures are only the collector's own
  // card scans; everything else is our own original art. Never official Pokémon artwork, sprites, Poké Ball or
  // Pokédex device imagery.
  const GENS = [[1, 151], [152, 251], [252, 386], [387, 493], [494, 649], [650, 721], [722, 809], [810, 905], [906, 1025]];
  const no = n => String(n).padStart(4, '0');
  const phone = () => { try { return matchMedia('(max-width:760px)').matches; } catch (e) { return false; } };
  const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : 0);
  function ring(count, size) {
    const r = 52, c = 2 * Math.PI * r, p = size ? count / size : 0;
    return '<svg class="dx-ring" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="' + r + '" class="dx-ring-track"/>' +
      '<circle cx="60" cy="60" r="' + r + '" class="dx-ring-fill" stroke-dasharray="' + (c * p).toFixed(1) + ' ' + c.toFixed(1) + '"/>' +
      Array.from({ length: 36 }, (_, i) => '<line x1="60" y1="3" x2="60" y2="' + (i % 9 ? 6 : 9) + '" transform="rotate(' + i * 10 + ' 60 60)"/>').join('') + '</svg>';
  }
  function scan(e, cls) {
    return e && e.image ? '<img class="' + (cls || '') + '" src="' + esc(e.image) + '" alt="" loading="lazy" decoding="async" width="245" height="342">' : '';
  }
  function caseSlot(m, label) {
    const st = m ? m.state : 'open';
    const sub = st === 'claimed' ? '<span class="bcase-sub">Earned</span>'
      : st === 'ready' ? claimBtn(m.id, 'Claim<span class="cb-sr"> ' + esc(label || m.badge || '') + ' Badge</span>', ' bcase-claim')
      : '<span class="bcase-sub">' + fmt(m ? m.progress : 0) + ' / ' + fmt(m ? m.goal : 0) + '</span>';
    return '<li class="bcase-slot is-' + (st === 'claimed' ? 'earned' : st === 'ready' ? 'ready' : 'locked') + '"><span class="bcase-art">' +
      (m && m.art ? '<img src="' + esc(m.art) + '" alt="" width="120" height="120" loading="lazy" decoding="async">' : '') +
      (st === 'claimed' ? '' : '<span class="bcase-lock" aria-hidden="true"></span>') + '</span>' +
      '<span class="bcase-name">' + esc(label || (m && m.badge) || '') + '</span>' + sub + '</li>';
  }
  function renderDex(root, filter) {
    const d = data.dex;
    const have = new Map(d.entries.map(e => [e.dex, e]));
    const mission = id => data.missions.find(x => x.id === id);
    const recent = d.entries.filter(e => e.image).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 3);
    const latest = d.entries.slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    const dexMissions = data.missions.filter(m => m.cat === 'Achievements');
    const earned = dexMissions.filter(m => m.state === 'claimed').length;
    const ready = dexMissions.filter(m => m.state === 'ready').length;

    const gens = GENS.map(([a, b], i) => {
      let n = 0;
      for (const e of d.entries) if (e.dex >= a && e.dex <= b) n++;
      return '<li><span class="dx-gen-l">Gen ' + (i + 1) + '</span><span class="dx-gen-bar"><span style="width:' + Math.max(n ? 3 : 0, pct(n, b - a + 1)) + '%"></span></span><span class="dx-gen-n">' + n + '<small>/' + (b - a + 1) + '</small></span></li>';
    }).join('');
    const fan = recent.length
      ? '<div class="dx-fan" aria-hidden="true">' + recent.map((e, i) => '<span class="dx-fan-card" style="--i:' + i + '">' + scan(e) + '</span>').join('') + '</div>'
      : '<div class="dx-fan is-empty" aria-hidden="true"><span class="dx-fan-card" style="--i:1"><span class="dx-qmark">?</span></span></div>';
    const hero = '<section class="dx-hero" aria-labelledby="dx-title"><span class="dx-corner tl"></span><span class="dx-corner tr"></span><span class="dx-corner bl"></span><span class="dx-corner br"></span>' +
      '<div class="dx-hero-main"><div class="dx-meter">' + ring(d.count, d.size) + '<div class="dx-meter-n"><b>' + fmt(d.count) + '</b><span>of ' + fmt(d.size) + '</span><small>' + pct(d.count, d.size) + '% Complete</small></div></div>' +
      '<div class="dx-hero-copy"><p class="dx-kicker">My Vault · Field Research</p><h1 id="dx-title">My Pokédex</h1>' +
      '<p class="dx-lead">Every Pokémon you pull or buy registers here, one entry per species, pictured with your own card. Entries never go away, even after you sell back or ship the card.</p>' +
      '<p class="dx-lead-short">Pull or buy any Pokémon card to add its species. Entries stay, even after you sell back or ship.</p>' +
      '<ul class="dx-chips"><li><b>' + earned + '</b> / ' + dexMissions.length + ' Badges</li>' + (ready ? '<li class="is-ready"><b>' + ready + '</b> Ready to Claim</li>' : '') +
      (latest ? '<li>Latest: <b>' + esc(latest.name) + '</b></li>' : '') + '</ul></div>' + fan + '</div>' +
      '<ol class="dx-gens" aria-label="Registered by generation">' + gens + '</ol></section>';

    const caseHtml = '<section class="dx-sec" aria-labelledby="dx-case"><div class="dx-sec-head"><div><h2 id="dx-case">Badge Case</h2><p class="cbr-muted">Finish a collection or hit a milestone, then claim its badge. Badges show on your Collector Profile.</p></div>' +
      (profile ? '<a class="cbms-link" href="' + esc(profile) + '">View My Collector Profile</a>' : '') + '</div>' + lockNote() +
      '<div class="bcase"><div class="bcase-row dx-case-cols"><h3>Themed Collections</h3><ul class="bcase-grid">' + d.collections.map(c => caseSlot(mission('collection-' + c.id), c.badge)).join('') + '</ul></div>' +
      '<div class="bcase-row"><h3>Pokédex Milestones</h3><ul class="bcase-grid">' + data.missions.filter(m => m.group === 'Pokédex').map(m => caseSlot(m)).join('') + '</ul></div>' +
      '<div class="bcase-row"><h3>Pokédex Regions</h3><ul class="bcase-grid">' + data.missions.filter(m => m.group === 'Regions').map(m => caseSlot(m)).join('') + '</ul></div></div></section>';

    // Phone condense (Trevor, Dec 12 2026: "the page is far too long"): collections sort ready-to-claim first, then
    // closest to done; on phones each one is a slim row whose Pokémon open on tap, and only the first few show.
    const colRank = c => { const m = mission('collection-' + c.id), st = m ? m.state : 'open'; return st === 'ready' ? 3 : st === 'claimed' ? 0 : c.have ? 1 + c.have / c.total : 0.5; };
    const colsSorted = d.collections.slice().sort((a, b) => colRank(b) - colRank(a) || b.have / b.total - a.have / a.total);
    const colOpen = filter.colOpen || {};
    const COL_PHONE = phone() ? 6 : 8; // desktop shows two rows of four
    const cols = colsSorted.map((c, ci) => {
      const done = c.have >= c.total;
      const m = mission('collection-' + c.id);
      const state = m ? m.state : 'open';
      const open = !!colOpen[c.id];
      const tag = state === 'ready' ? '<span class="dx-col-tag is-ready">Badge Ready</span>' : state === 'claimed' ? '<span class="dx-col-tag is-earned">✓ Earned</span>' : '';
      return '<li class="dx-col' + (done ? ' is-done' : '') + (open ? ' is-open' : '') + (ci >= COL_PHONE && !filter.colsAll ? ' is-extra' : '') + '"><div class="dx-col-head"><span class="dx-col-art' + (state === 'claimed' ? ' is-earned' : '') + '">' + (m && m.art ? '<img src="' + esc(m.art) + '" alt="" width="120" height="120" loading="lazy" decoding="async">' : '') + '</span>' +
        '<div class="dx-col-title"><h3>' + esc(c.title) + '</h3><span class="dx-col-badge">Badge: ' + esc(c.badge) + '</span>' + tag + '</div><span class="dx-col-n">' + c.have + '<small>/' + c.total + '</small></span>' +
        '<button type="button" class="dx-col-toggle" data-dex-col="' + esc(c.id) + '" aria-expanded="' + open + '" aria-controls="dx-slots-' + esc(c.id) + '"><span class="cb-sr">' + (open ? 'Hide' : 'Show') + ' ' + esc(c.title) + ' Pokémon</span><span class="dx-col-chev" aria-hidden="true"></span></button></div>' +
        '<div class="cbms-bar" role="progressbar" aria-label="' + esc(c.title) + ' progress" aria-valuemin="0" aria-valuemax="' + c.total + '" aria-valuenow="' + c.have + '"><span style="width:' + Math.round(c.have / c.total * 100) + '%"></span></div>' +
        '<ul class="dx-slots" id="dx-slots-' + esc(c.id) + '">' + c.members.map(x => {
          const e = have.get(x.dex);
          return '<li class="dx-slot' + (x.have ? ' is-have' : '') + '"><span class="dx-slot-pic">' + (x.have ? (scan(e) || '<span class="dx-check" aria-hidden="true">✓</span>') : '<span class="dx-qmark" aria-hidden="true">?</span>') + '</span>' +
            '<span class="dx-slot-no">No. ' + no(x.dex) + '</span><span class="dx-slot-name">' + esc(x.name) + (x.have ? '<span class="cb-sr"> (Registered)</span>' : '<span class="cb-sr"> (Not Registered)</span>') + '</span></li>';
        }).join('') + '</ul>' +
        (state === 'ready' ? claimBtn(m.id, 'Claim ' + esc(c.badge) + ' Badge', ' dx-col-claim') : state === 'claimed' ? '<p class="dx-col-earned">✓ Badge Earned</p>' : '') + '</li>';
    }).join('');

    const q = (filter.q || '').trim().toLowerCase();
    const showAll = filter.view === 'all';
    const gen = filter.gen || 0;
    const [lo, hi] = gen ? GENS[gen - 1] : [1, d.size];
    const rows = [];
    for (let n = lo; n <= hi; n++) {
      const e = have.get(n);
      if (!showAll && !e) continue;
      if (q && !(e && e.name.toLowerCase().includes(q)) && !String(n).includes(q)) continue;
      const when = e ? new Date(e.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
      rows.push('<li class="dx-entry' + (e ? ' is-have' : '') + '"' + (e ? ' title="Registered ' + esc(when) + '"' : '') + '><span class="dx-entry-no">No. ' + no(n) + '</span>' +
        '<span class="dx-entry-pic">' + (e ? (scan(e) || '<span class="dx-check" aria-hidden="true">✓</span>') : '<span class="dx-qmark" aria-hidden="true">?</span>') + '</span>' +
        '<span class="dx-entry-name">' + (e ? esc(e.name) : '???') + '</span></li>');
    }
    const limit = filter.limit || (phone() ? 40 : 60);
    const more = rows.length > limit ? '<button type="button" class="cb-secondary dx-more" data-dex-more>Show More (' + fmt(rows.length - limit) + ' Left)</button>' : '';
    rows.length = Math.min(rows.length, limit);
    const genTabs = '<div class="dx-gentabs" role="group" aria-label="Generation"><button type="button" data-dex-gen="0" aria-pressed="' + (gen === 0) + '">All Gens</button>' +
      GENS.map(([a, b], i) => { let n = 0; for (const e of d.entries) if (e.dex >= a && e.dex <= b) n++; return '<button type="button" data-dex-gen="' + (i + 1) + '" aria-pressed="' + (gen === i + 1) + '">Gen ' + (i + 1) + '<small class="dx-gentab-n"> ' + n + '/' + (b - a + 1) + '</small></button>'; }).join('') + '</div>';
    const list = '<section class="dx-sec" aria-labelledby="dx-entries"><div class="dx-sec-head"><h2 id="dx-entries">Entries</h2><div class="dx-tools"><label class="dx-search"><span class="cb-sr">Search</span><input type="search" placeholder="Search Pokémon" value="' + esc(filter.q || '') + '" data-dex-q></label>' +
      '<div class="dx-seg" role="group" aria-label="Show"><button type="button" data-dex-view="mine" aria-pressed="' + !showAll + '">Registered</button><button type="button" data-dex-view="all" aria-pressed="' + showAll + '">All Entries</button></div></div></div>' + genTabs +
      (rows.length ? '<ol class="dx-grid">' + rows.join('') + '</ol>' + more : '<p class="cbdx-empty">' + (d.count ? 'No Matches.' : 'No Pokémon Registered Yet. Open a pack or buy a single to start your Pokédex.') + ' <a href="/packs">Browse Packs</a></p>') + '</section>';

    const colsDone = d.collections.filter(c => c.have >= c.total).length;
    const colReady = d.collections.filter(c => { const m = mission('collection-' + c.id); return m && m.state === 'ready'; }).length;
    const caseMs = data.missions.filter(m => m.group === 'Pokédex' || m.group === 'Regions');
    const caseReady = caseMs.filter(m => m.state === 'ready').length, caseEarned = caseMs.filter(m => m.state === 'claimed').length;
    const view = filter.tab || 'entries';
    const tabBtn = (id, label, sub, n) => '<button type="button" data-dex-tab="' + id + '" aria-pressed="' + (view === id) + '"><span class="dx-tab-l">' + label + '</span><span class="dx-tab-sub">' + sub + '</span>' + (n ? '<span class="dx-tab-n">' + n + ' Ready</span>' : '') + '</button>';
    // Section bar (Trevor, Dec 12 2026): one part of the Pokédex at a time, on phones and (same day) desktop too.
    const tabs = '<nav class="dx-tabs" aria-label="Pokédex Sections">' + tabBtn('entries', 'Entries', fmt(d.count) + ' Registered', 0) +
      tabBtn('collections', 'Collections', colsDone + ' / ' + d.collections.length + ' Done', colReady) + tabBtn('badges', 'Badges', caseEarned + ' / ' + caseMs.length + ' Earned', caseReady) + '</nav>';
    const colsMore = d.collections.length > COL_PHONE && !filter.colsAll ? '<button type="button" class="cb-secondary dx-more dx-cols-more" data-dex-cols-all>Show All ' + d.collections.length + ' Collections</button>' : '';
    root.dataset.dxView = view;
    root.innerHTML = hero + tabs + '<p role="status" class="cbms-status">' + esc(filter.note || '') + '</p>' +
      '<div class="dx-part" data-dx-part="badges">' + caseHtml + '</div>' +
      '<div class="dx-part" data-dx-part="collections"><section class="dx-sec" aria-labelledby="dx-cols"><div class="dx-sec-head"><div><h2 id="dx-cols">Themed Collections</h2><p class="cbr-muted">Short collections you can actually finish. Any card of each Pokémon counts.<span class="dx-phone-only"> Open one to see its Pokémon.</span></p></div></div><ul class="dx-cols">' + cols + '</ul>' + colsMore + '</section></div>' +
      '<div class="dx-part" data-dx-part="entries">' + list + '</div>';
  }


  // ---- /rewards: one section at a time (Trevor, Dec 5 2026: "this entire page is getting really long") ----
  // Level + streak stay on top; a section bar below them shows Daily Spins, Missions & Badges, Customize,
  // Invite Friends or How to Earn XP. The sections stay where cardbit-rewards.js and cardbit-site-pass.js
  // draw them; data-rw-view on [data-rw-content] picks which one shows (CSS in cardbit-site-missions.css).
  // Old links keep working: #missions/#achievements/#badges, #invite and ?tab=emote open their section.
  // Phone redesign (Trevor, Dec 7 2026: "the buttons aren't clearly defined"): every section is a framed tile with
  // its ChatGPT badge art, so the bar reads as buttons, not text. Icons reuse existing ChatGPT webp badges.
  const VIEWS = [
    { id: 'spins', label: 'Daily Spins', sel: '.cbr-spins', icon: 'badges/spins-10' },
    { id: 'missions', label: 'Missions & Badges', short: 'Missions', sel: '#missions', icon: 'rewards/cat-missions' },
    { id: 'levels', label: 'Level Rewards', short: 'Levels', sel: '#level-rewards:not([hidden])', hash: 'level-rewards', icon: 'badges/level-50' },
    { id: 'milestones', label: 'Collector Milestones', short: 'Milestones', sel: '#milestones', icon: 'rewards/milestones/ring-gold' },
    { id: 'community', label: 'Community', sel: '#community', icon: 'badges/friends-5' },
    { id: 'look', label: 'Customize', sel: '[data-rw-icon-panel]', hash: 'customize', icon: 'badges/icon' },
    { id: 'invite', label: 'Invite Friends', short: 'Invite', sel: '#invite', icon: 'badges/referral-1' },
    { id: 'xp', label: 'How to Earn XP', short: 'Earn XP', sel: 'section[aria-labelledby="rw-earn"]', icon: 'badges/level-10' },
  ];
  const HASH_VIEW = { spins: 'spins', missions: 'missions', 'level-rewards': 'levels', levels: 'levels', milestones: 'milestones', community: 'community', potw: 'community', achievements: 'missions', badges: 'missions', customize: 'look', invite: 'invite', xp: 'xp' };
  const PAINT_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 3a9 9 0 0 0 0 18c1.1 0 1.8-.8 1.8-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.8-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3Zm-5.5 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z"/></svg>';
  let viewRoot = null, viewBar = null;
  const reduceMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  function wantedView() {
    const h = location.hash.slice(1);
    if (HASH_VIEW[h]) return HASH_VIEW[h];
    try { if (new URLSearchParams(location.search).get('tab')) return 'look'; } catch (e) { /* old browser */ }
    return 'spins';
  }
  function markSections() { for (const v of VIEWS) viewRoot.querySelector(v.sel)?.setAttribute('data-rw-sec', v.id); }
  function paintViews() {
    try { renderXp(); } catch (e) { /* the guide never blocks the page */ }
    if (!viewBar) return;
    markSections();
    const left = Number((document.querySelector('[data-rw-left]')?.textContent || '').replace(/\D/g, '')) || 0;
    const ready = data ? CATS.slice(0, 2).reduce((n, c) => n + catCounts(c).ready, 0) : 0;
    const keep = document.activeElement && viewBar.contains(document.activeElement) ? document.activeElement.dataset.view : null;
    viewBar.innerHTML = VIEWS.filter(v => viewRoot.querySelector('[data-rw-sec="' + v.id + '"]')).map(v => {
      const n = v.id === 'spins' ? left : v.id === 'missions' ? ready : v.id === 'levels' ? ((data && data.levelRewards && data.levelRewards.ready.length) || 0) : v.id === 'milestones' ? ((data && data.milestones && data.milestones.ready.length) || 0) : v.id === 'community' ? communityReady() : 0;
      const tag = n ? '<span class="cbrv-n">' + n + (v.id === 'spins' ? ' Left' : ' Ready') + '</span>' : '';
      const name = v.short ? '<span class="cbrv-long">' + esc(v.label) + '</span><span class="cbrv-short" aria-hidden="true">' + esc(v.short) + '</span>' : esc(v.label);
      return '<button type="button" data-view="' + v.id + '" aria-pressed="' + (viewRoot.dataset.rwView === v.id) + '"' + (v.short ? ' aria-label="' + esc(v.label) + (n ? ', ' + n + (v.id === 'spins' ? ' Left' : ' Ready') : '') + '"' : '') + '><img class="cbrv-ic" src="/site/img/' + v.icon + '.webp" alt="" width="30" height="30" decoding="async"><span class="cbrv-name">' + name + '</span>' + tag + '</button>';
    }).join('');
    if (keep) viewBar.querySelector('[data-view="' + keep + '"]')?.focus({ preventScroll: true });
  }
  function showView(id, opts) {
    const o = opts || {};
    markSections();
    if (!viewRoot.querySelector('[data-rw-sec="' + id + '"]')) id = 'spins';
    viewRoot.dataset.rwView = id;
    paintViews();
    if (id === 'levels') { const lw = document.getElementById('level-rewards'); if (lw) lwCenter(lw); } // it has no width until its tab is open
    if (o.remember) {
      const v = VIEWS.find(x => x.id === id), h = v.hash || id;
      const keepCat = id === 'missions' && ['#achievements', '#badges'].includes(location.hash);
      try { if (!keepCat) history.replaceState(history.state, '', location.pathname + location.search + '#' + h); } catch (e) { /* file:// */ }
    }
    if (o.scroll) {
      const sec = viewRoot.querySelector('[data-rw-sec="' + id + '"]'), head = sec && sec.querySelector('h2');
      if (!sec) return;
      const target = o.scroll === 'bar' ? viewBar : sec;
      if (target.getBoundingClientRect().top < 0 || target.getBoundingClientRect().top > innerHeight * 0.6) target.scrollIntoView({ block: 'start', behavior: reduceMotion() ? 'auto' : 'smooth' });
      if (o.focus && head) { head.setAttribute('tabindex', '-1'); head.focus({ preventScroll: true }); }
    }
  }
  function setupViews(content) {
    if (viewRoot || !content.querySelector('.cbr-spins')) return;
    viewRoot = content;
    markSections();
    viewRoot.dataset.rwView = wantedView() === 'invite' ? 'invite' : 'spins';
    viewBar = document.createElement('nav');
    viewBar.className = 'cbrv-bar';
    viewBar.setAttribute('aria-label', 'Rewards Sections');
    (content.querySelector('.cbr-top') || content.firstElementChild).after(viewBar);
    showView(wantedView() === 'invite' ? 'spins' : wantedView());
    if (wantedView() === 'invite') viewRoot.dataset.rwView = 'invite'; // the invite card loads a moment later
    viewBar.addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) showView(b.dataset.view, { remember: true, scroll: 'bar' }); });
    viewBar.addEventListener('keydown', e => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const bs = [...viewBar.querySelectorAll('[data-view]')], i = bs.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault(); bs[(i + (e.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length].focus();
    });
    // Customize button above the profile card (Trevor, Dec 5 2026: "hard to find where you can customize your character").
    const tabs = document.querySelector('.cbr-tabs');
    if (tabs && !document.querySelector('.cbrv-custom')) {
      const row = document.createElement('div');
      row.className = 'cbrv-toprow';
      tabs.before(row); row.append(tabs);
      const btn = document.createElement('a');
      btn.className = 'cbrv-custom'; btn.href = '#customize';
      btn.innerHTML = PAINT_SVG + '<span>Customize<span class="cbrv-long"> Your Look</span></span>';
      btn.addEventListener('click', e => { e.preventDefault(); showView('look', { remember: true, scroll: 'section', focus: true }); });
      row.append(btn);
    }
    // The avatar on the level card opens Customize too (cardbit-rewards.js then scrolls to it).
    document.querySelector('[data-rw-open-icons]')?.addEventListener('click', () => showView('look', { remember: true }), true);
    addEventListener('hashchange', () => { const h = location.hash.slice(1); if (HASH_VIEW[h]) showView(HASH_VIEW[h], { scroll: 'section' }); });
    const left = document.querySelector('[data-rw-left]');
    if (left && window.MutationObserver) new MutationObserver(() => paintViews()).observe(left, { childList: true, characterData: true, subtree: true });
  }

  async function start() {
    const dexRoot = document.querySelector('[data-pokedex]');
    if (dexRoot) {
      const DX_TABS = ['entries', 'collections', 'badges'];
      const hashTab = () => { const h = location.hash.slice(1); return DX_TABS.includes(h) ? h : 'entries'; };
      const filter = { view: 'mine', q: '', note: '', gen: 0, tab: hashTab(), colOpen: {}, colsAll: false };
      const root_focus = v => dexRoot.querySelector('[data-dex-gen="' + v + '"]')?.focus();
      const draw = () => renderDex(dexRoot, filter);
      try { await load(); draw(); } catch (e) { dexRoot.innerHTML = '<p class="dx-kicker">My Vault · Field Research</p><h1>My Pokédex</h1><p class="cbdx-empty">' + (String(e.message).includes('401') ? 'Sign In to See Your Pokédex. <a href="/sign-in?return_to=/pokedex">Sign In</a>' : 'We Couldn’t Load Your Pokédex. Refresh to Try Again.') + '</p>'; return; }
      dexRoot.addEventListener('click', e => {
        const v = e.target.closest('[data-dex-view]');
        if (e.target.closest('[data-dex-more]')) { filter.limit = (filter.limit || (phone() ? 40 : 60)) + 120; draw(); return; }
        const tb = e.target.closest('[data-dex-tab]');
        if (tb) {
          filter.tab = tb.dataset.dexTab; filter.note = ''; draw();
          try { history.replaceState(history.state, '', location.pathname + location.search + (filter.tab === 'entries' ? '' : '#' + filter.tab)); } catch (err) { /* file:// */ }
          const bar = dexRoot.querySelector('.dx-tabs');
          dexRoot.querySelector('[data-dex-tab="' + filter.tab + '"]')?.focus({ preventScroll: true });
          if (bar && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: 'start' });
          return;
        }
        const ct = e.target.closest('[data-dex-col]');
        if (ct) { const id = ct.dataset.dexCol; filter.colOpen[id] = !filter.colOpen[id]; draw(); dexRoot.querySelector('[data-dex-col="' + id + '"]')?.focus({ preventScroll: true }); return; }
        if (e.target.closest('[data-dex-cols-all]')) { filter.colsAll = true; draw(); return; }
        if (v) { filter.limit = 60; filter.view = v.dataset.dexView; if (filter.view === 'all' && !filter.gen) filter.gen = 1; draw(); return; }
        const g = e.target.closest('[data-dex-gen]');
        if (g) { filter.limit = 60; filter.gen = Number(g.dataset.dexGen) || 0; draw(); root_focus(g.dataset.dexGen); return; }
        const c = e.target.closest('[data-claim]');
        if (c) claim(c.dataset.claim, note => { filter.note = note; draw(); });
      });
      addEventListener('hashchange', () => { const t2 = hashTab(); if (t2 !== filter.tab) { filter.tab = t2; draw(); } });
      let t = 0;
      dexRoot.addEventListener('input', e => {
        if (!e.target.matches('[data-dex-q]')) return;
        clearTimeout(t);
        t = setTimeout(() => { filter.q = e.target.value; filter.limit = 60; draw(); const i = dexRoot.querySelector('[data-dex-q]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 200);
      });
      return;
    }
    const sec = mountRewards();
    if (!sec) return;
    setupViews(sec.parentElement);
    sec.innerHTML = '<h2 id="rw-missions">Missions</h2><p class="cbr-muted">Loading Missions…</p>';
    try { await load(); } catch (e) { sec.innerHTML = '<h2 id="rw-missions">Missions</h2><p class="cbr-muted">We Couldn’t Load Missions. Refresh to Try Again.</p>'; return; }
    cat = loadCat();
    const draw = note => { renderRewards(sec, note); paintViews(); };
    // Collector Milestones: its own section after Missions (hidden when switched off).
    let msSec = document.getElementById('milestones');
    if (!msSec) { msSec = document.createElement('section'); msSec.id = 'milestones'; msSec.className = 'cbr-card cbms cbml'; msSec.setAttribute('aria-labelledby', 'rw-milestones'); sec.after(msSec); }
    const drawMs = note => { renderMilestones(msSec, note); paintViews(); };
    drawMs();
    msSec.addEventListener('click', e => { const b = e.target.closest('[data-ms-claim]'); if (b) claimMilestone(b.dataset.msClaim, drawMs); });
    // Level Rewards: Levels 51 to 100, between Missions and Milestones (hidden, with no tab, until the levels are open).
    let lwSec = document.getElementById('level-rewards');
    if (!lwSec) { lwSec = document.createElement('section'); lwSec.id = 'level-rewards'; lwSec.className = 'cbr-card cbms cblw'; lwSec.setAttribute('aria-labelledby', 'rw-levels'); sec.after(lwSec); }
    const drawLw = note => { renderLevels(lwSec, note); paintViews(); };
    drawLw();
    lwSec.addEventListener('click', e => { const b = e.target.closest('[data-lw-claim]'); if (b) claimLevel(b.dataset.lwClaim, drawLw); });
    let cmSec = document.getElementById('community');
    if (!cmSec) { cmSec = document.createElement('section'); cmSec.id = 'community'; cmSec.className = 'cbr-card cbms cbcm'; cmSec.setAttribute('aria-labelledby', 'rw-community'); msSec.after(cmSec); }
    const drawCm = note => { renderCommunity(cmSec, note); paintViews(); };
    drawCm();
    cmSec.addEventListener('click', e => {
      const v = e.target.closest('[data-potw]'); if (v) { communityAct({ action: 'potw', id: v.dataset.potw }, drawCm); return; }
      const all = e.target.closest('[data-goal-all]');
      if (all) { (async () => { const w = data.goals && [data.goals.current, data.goals.previous].find(x => x && x.week === all.dataset.goalAll); if (!w) return; let got = 0;
        for (const x of w.goals.filter(y => y.reached && !y.claimed)) { await communityAct({ action: 'goal', week: w.week, n: x.n }, () => {}); got += x.sparks; }
        drawCm(got ? 'Community Goals Claimed · +' + fmt(got) + ' Sparks' : ''); })(); return; }
      const g = e.target.closest('[data-goal]'); if (g) { const [week, n] = g.dataset.goal.split(':'); communityAct({ action: 'goal', week, n: Number(n) }, drawCm); }
    });
    draw();
    paintViews();
    // A link to #level-rewards, #milestones or #community opens that tab (those sections are added after the tab bar is set up).
    if (viewRoot && ['levels', 'milestones', 'community'].includes(wantedView())) showView(wantedView(), { scroll: 'section' });
    wireXp();
    mountInvite(sec).then(ok => { paintViews(); if (viewRoot && viewRoot.dataset.rwView === 'invite') showView(ok ? 'invite' : 'spins', { scroll: ok && location.hash === '#invite' ? 'section' : false }); });
    sec.addEventListener('click', e => {
      const mg = e.target.closest('[data-more-group]');
      if (mg) { const g = mg.dataset.moreGroup; if (openGroups.has(g)) openGroups.delete(g); else openGroups.add(g); draw(); sec.querySelector('[data-more-group="' + CSS.escape(g) + '"]')?.focus({ preventScroll: true }); return; }
      const t = e.target.closest('[data-cat]');
      if (t) { cat = t.dataset.cat; try { localStorage.setItem('cbms-cat', cat); } catch (err) { /* private mode */ } draw(); sec.querySelector('[data-cat="' + cat + '"]')?.focus(); return; }
      const f = e.target.closest('[data-case]');
      if (f) { caseFilter = f.dataset.case; draw(); sec.querySelector('[data-case="' + caseFilter + '"]')?.focus(); return; }
      // Click-only missions: the link opens in a new tab (default action) and the claim records it.
      const v = e.target.closest('[data-visit]');
      // Before the first top-up the reward waits, so the link just opens (Dec 23 2026: it opened Buy Cardbits as well).
      if (v) { if (isLocked()) draw('Follow Rewards Unlock With Your First Top-Up. Tap This Again After It to Claim.'); else claim(v.dataset.visit, draw); return; }
      const c = e.target.closest('[data-claim]'); if (c) claim(c.dataset.claim, draw);
    });
    if (['#missions', '#achievements', '#badges'].includes(location.hash)) sec.scrollIntoView({ block: 'start' });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  // ---- Swipe rails (Trevor, Dec 7 2026: "make the user aware that you need to swipe to see more options") ----
  // On phones the Customize rows (BitBots, Pack Pass characters, emotes, sleeves, reveal effects) and the Pull of the
  // Week nominees scroll sideways. Each gets a "N · Swipe" cue on its heading, edge fades, an arrow button and page dots.
  // Rows are re-drawn by cardbit-rewards.js / cardbit-site-pass.js, so a MutationObserver re-wraps new ones.
  const RAIL_SEL = '[data-rw-icons], .cbp-chars, .cbp-emotes, .cbp-sleeves, .cbp-fxs, .cbpw-rail';
  const ARROW = d => '<svg viewBox="0 0 24 24" width="' + (d ? 18 : 12) + '" height="' + (d ? 18 : 12) + '" aria-hidden="true"><path d="' + (d === 'l' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7') + '" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function railRefresh(w) {
    const row = w.querySelector(':scope > ' + RAIL_SEL.split(', ').join(', :scope > '));
    if (!row) return;
    const over = row.scrollWidth > row.clientWidth + 4 && matchMedia('(max-width:760px)').matches;
    w.classList.toggle('is-rail', over);
    const x = row.scrollLeft, max = row.scrollWidth - row.clientWidth;
    w.classList.toggle('at-start', x <= 4);
    w.classList.toggle('at-end', x >= max - 4);
    for (const el of w.querySelectorAll('.cbsw-fade, .cbsw-go, .cbsw-dots')) el.hidden = !over;
    const pages = over ? Math.min(8, Math.ceil(row.scrollWidth / row.clientWidth)) : 0;
    const dots = w.querySelector('.cbsw-dots');
    if (dots.children.length !== pages) dots.innerHTML = '<i></i>'.repeat(pages);
    const on = pages ? Math.round((x / Math.max(1, max)) * (pages - 1)) : -1;
    [...dots.children].forEach((d, i) => d.classList.toggle('is-on', i === on));
    const head = w.previousElementSibling && /^(LEGEND|H3|H4)$/.test(w.previousElementSibling.tagName) ? w.previousElementSibling : null;
    if (head) {
      let cue = head.querySelector('.cbsw-cue');
      if (over && !cue) { cue = document.createElement('span'); cue.className = 'cbsw-cue'; head.append(cue); }
      if (cue) { cue.hidden = !over; const n = String(row.children.length); if (cue.dataset.n !== n) { cue.dataset.n = n; cue.innerHTML = n + ' · Swipe ' + ARROW(); } }
    }
  }
  function railify(row) {
    if (row.parentElement && row.parentElement.classList.contains('cbsw')) return;
    const w = document.createElement('div');
    w.className = 'cbsw at-start';
    row.before(w); w.append(row);
    w.insertAdjacentHTML('beforeend', '<span class="cbsw-fade is-l" aria-hidden="true"></span><span class="cbsw-fade is-r" aria-hidden="true"></span>' +
      '<button type="button" class="cbsw-go is-l" aria-label="Scroll Back">' + ARROW('l') + '</button><button type="button" class="cbsw-go is-r" aria-label="See More">' + ARROW('r') + '</button>');
    const dots = document.createElement('div'); dots.className = 'cbsw-dots'; dots.setAttribute('aria-hidden', 'true'); w.append(dots);
    let raf = 0;
    row.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => railRefresh(w)); }, { passive: true });
    for (const b of w.querySelectorAll('.cbsw-go')) b.addEventListener('click', () => row.scrollBy({ left: (b.classList.contains('is-l') ? -1 : 1) * row.clientWidth * 0.8, behavior: reduceMotion() ? 'auto' : 'smooth' }));
    if (window.ResizeObserver) new ResizeObserver(() => railRefresh(w)).observe(row);
    if (window.MutationObserver) new MutationObserver(() => railRefresh(w)).observe(row, { childList: true });
    railRefresh(w);
  }
  function watchRails() {
    const root = document.querySelector('[data-rw-content]') || document.querySelector('.cbr-page');
    if (!root) return;
    const scan = () => { for (const r of root.querySelectorAll(RAIL_SEL)) railify(r); for (const w of root.querySelectorAll('.cbsw')) railRefresh(w); };
    let t = 0;
    if (window.MutationObserver) new MutationObserver(() => { cancelAnimationFrame(t); t = requestAnimationFrame(scan); }).observe(root, { childList: true, subtree: true });
    scan();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchRails, { once: true });
  else watchRails();
  // refresh (Dec 5 2026 bug check): the Rewards page calls this after a check-in or spin so a mission that just became
  // ready shows Claim without a page reload. It doesn't fire cardbit:missions-changed, so unlock toasts still play.
  const refresh = () => {
    const sec = document.getElementById('missions');
    if (!data || !sec) return Promise.resolve();
    return load().then(() => { renderRewards(sec, ''); const ms = document.getElementById('milestones'); if (ms) renderMilestones(ms, ''); const lw = document.getElementById('level-rewards'); if (lw) renderLevels(lw, ''); const cm = document.getElementById('community'); if (cm) renderCommunity(cm, ''); paintViews(); }).catch(() => {});
  };
  window.CardbitMissions = { reload: () => load(), refresh };
  // A Claim on an unlock toast: reload so the list shows it as earned.
  window.addEventListener('cardbit:missions-changed', e => {
    if (e.detail && e.detail.source === 'page') return;
    const sec = document.getElementById('missions'), dex = document.querySelector('[data-pokedex]');
    if (!data || (!sec && !dex)) return;
    load().then(() => { if (dex) renderDex(dex, { view: 'mine', q: '', note: '', gen: 0 }); else if (sec) { renderRewards(sec, ''); paintViews(); } }).catch(() => {});
  });
})();
