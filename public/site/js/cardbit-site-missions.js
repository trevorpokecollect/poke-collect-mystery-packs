/*
 * Cardbit standalone site: Missions + badges on /rewards (F1) and the Pokédex page /pokedex (F3). Trevor, Nov 30 2026.
 * Data: /api/missions (app/site/engage/missions.server.ts). Styles: public/site/css/cardbit-site-missions.css.
 */
(function () {
  'use strict';
  if (window.CardbitMissions) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  const GROUPS = ['Packs', 'Daily', 'Vault', 'Pokédex', 'Collections'];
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
    if (m.sparks) bits.push('+' + fmt(m.sparks) + ' Sparks');
    bits.push('Badge: ' + esc(m.badge));
    return bits.join(' · ');
  }
  function missionRow(m) {
    const pct = Math.round((m.progress / m.goal) * 100);
    const action = m.state === 'ready'
      ? '<button type="button" class="cb-primary cbms-claim" data-claim="' + esc(m.id) + '">Claim</button>'
      : m.state === 'claimed' ? '<span class="cbms-done">✓ Earned</span>'
      : '<span class="cbms-count">' + fmt(m.progress) + ' / ' + fmt(m.goal) + '</span>';
    return '<li class="cbms-item is-' + m.state + '"><span class="cbms-badge" aria-hidden="true">' + badgeGlyph(m) + '</span>' +
      '<div class="cbms-copy"><h4>' + esc(m.title) + '</h4><p>' + esc(m.detail) + '</p>' +
      '<div class="cbms-bar" role="progressbar" aria-label="' + esc(m.title) + ' progress" aria-valuemin="0" aria-valuemax="' + m.goal + '" aria-valuenow="' + m.progress + '"><span style="width:' + pct + '%"></span></div>' +
      '<p class="cbms-reward">' + reward(m) + '</p></div><div class="cbms-act">' + action + '</div></li>';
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
  function renderRewards(sec, note) {
    const ms = data.missions;
    const earned = data.badges.length;
    sec.innerHTML = '<div class="cbr-section-head"><div><h2 id="rw-missions">Missions</h2><p class="cbr-muted">One-Time Goals That Earn XP, Sparks and a Badge for Your Collector Profile. Missions Never Change Spins, Giveaway Entries, the Leaderboard or Pack Odds.</p></div>' +
      '<div class="cbms-side"><p class="cbms-tally"><b>' + earned + '</b> of ' + ms.length + ' Badges</p>' + (profile ? '<a class="cbms-link" href="' + esc(profile) + '">View My Collector Profile</a>' : '') + '</div></div>' +
      '<p role="status" class="cbms-status">' + esc(note || '') + '</p>' +
      GROUPS.map(g => {
        const list = ms.filter(m => m.group === g);
        if (!list.length) return '';
        return '<div class="cbms-group"><h3>' + esc(g) + (g === 'Pokédex' || g === 'Collections' ? ' <a class="cbms-link" href="/pokedex">Open My Pokédex</a>' : '') + '</h3><ul class="cbms-list">' +
          list.sort((a, b) => rank(a) - rank(b)).map(missionRow).join('') + '</ul></div>';
      }).join('');
  }
  const rank = m => (m.state === 'ready' ? 0 : m.state === 'open' ? 1 : 2);

  async function claim(id, rerender) {
    if (busy) return;
    busy = true;
    let note = '';
    try {
      const r = await fetch('/api/missions', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'claim', id }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) note = j.error || 'Something Went Wrong. Try Again.';
      else {
        data = j;
        const res = j.result || {};
        note = 'Badge Earned: ' + (res.badge || '') + (res.xp ? ' · +' + fmt(res.xp) + ' XP' : '') + (res.sparks ? ' · +' + fmt(res.sparks) + ' Sparks' : '');
        window.CardbitBell?.refresh?.();
      }
    } catch (e) { note = 'Something Went Wrong. Try Again.'; }
    busy = false;
    rerender(note);
  }

  // ---- /rewards: Invite Friends (F6) ----
  async function mountInvite(after) {
    let v;
    try { const r = await fetch('/api/referral', { credentials: 'same-origin', headers: { Accept: 'application/json' } }); if (!r.ok) return; v = await r.json(); } catch (e) { return; }
    if (!v.on) return;
    const sec = document.createElement('section');
    sec.id = 'invite'; sec.className = 'cbr-card cbms cbms-invite'; sec.setAttribute('aria-labelledby', 'rw-invite');
    sec.innerHTML = '<div class="cbr-section-head"><div><h2 id="rw-invite">Invite Friends, Get ' + fmt(v.bits) + ' Cardbits Each</h2>' +
      '<p class="cbr-muted">When a friend signs up with your link and their first top-up of $' + (v.minTopupBits / 100) + ' or more clears our ' + v.holdDays + '-day hold, you both get ' + fmt(v.bits) + ' bonus Cardbits. One per friend. See <a href="/policies#referrals">Referral Terms</a>.</p></div>' +
      '<p class="cbms-tally"><b>' + fmt(v.paid) + '</b> Paid · ' + fmt(v.waiting) + ' Waiting</p></div>' +
      '<div class="cbms-invite-row"><label class="cb-sr" for="cbms-link">Your Invite Link</label><input id="cbms-link" readonly value="' + esc(v.link) + '">' +
      '<button type="button" class="cb-primary" data-invite-copy>Copy Link</button>' + (navigator.share ? '<button type="button" class="cb-secondary" data-invite-share>Share</button>' : '') + '</div>' +
      '<p role="status" class="cbms-status" data-invite-status></p>';
    after.after(sec);
    sec.addEventListener('click', async e => {
      const st = sec.querySelector('[data-invite-status]');
      if (e.target.closest('[data-invite-copy]')) {
        try { await navigator.clipboard.writeText(v.link); st.textContent = 'Link Copied.'; } catch (err) { const i = sec.querySelector('#cbms-link'); i.select(); st.textContent = 'Press Copy on Your Keyboard to Copy the Link.'; }
      } else if (e.target.closest('[data-invite-share]')) {
        try { await navigator.share({ title: 'Cardbit', text: 'Open real Pokémon card packs on Cardbit. We both get ' + v.bits + ' bonus Cardbits:', url: v.link }); } catch (err) { /* closed */ }
      }
    });
    if (location.hash === '#invite') sec.scrollIntoView({ block: 'start' });
  }

  // ---- /pokedex ----
  function renderDex(root, filter) {
    const d = data.dex;
    const have = new Map(d.entries.map(e => [e.dex, e]));
    const cols = d.collections.map(c => {
      const done = c.have >= c.total;
      const m = data.missions.find(x => x.id === 'collection-' + c.id);
      return '<li class="cbdx-col' + (done ? ' is-done' : '') + '"><div class="cbdx-col-head"><h3>' + esc(c.title) + '</h3><span>' + c.have + ' / ' + c.total + '</span></div>' +
        '<div class="cbms-bar" role="progressbar" aria-label="' + esc(c.title) + ' progress" aria-valuemin="0" aria-valuemax="' + c.total + '" aria-valuenow="' + c.have + '"><span style="width:' + Math.round(c.have / c.total * 100) + '%"></span></div>' +
        '<ul class="cbdx-members">' + c.members.map(x => '<li class="' + (x.have ? 'is-have' : '') + '"><span class="cbdx-no">#' + String(x.dex).padStart(4, '0') + '</span>' + esc(x.name) + (x.have ? ' <span class="cbdx-check" aria-label="Registered">✓</span>' : '') + '</li>').join('') + '</ul>' +
        '<p class="cbdx-col-badge">Badge: ' + esc(c.badge) + (m && m.state === 'ready' ? ' <button type="button" class="cb-primary cbms-claim" data-claim="' + esc(m.id) + '">Claim</button>' : m && m.state === 'claimed' ? ' <span class="cbms-done">✓ Earned</span>' : '') + '</p></li>';
    }).join('');
    const q = (filter.q || '').trim().toLowerCase();
    const showAll = filter.view === 'all';
    const rows = [];
    for (let n = 1; n <= d.size; n++) {
      const e = have.get(n);
      if (!showAll && !e) continue;
      const name = e ? e.name : (filter.names?.[n - 1] || '???');
      if (q && !(e && e.name.toLowerCase().includes(q)) && !String(n).includes(q)) continue;
      // Pictures are the collector's own card scans (Trevor, Dec 1 2026); unregistered entries get our own blank card, never official artwork.
      const pic = e && e.image ? '<img src="' + esc(e.image) + '" alt="" loading="lazy" decoding="async" width="245" height="342">' : '<span class="cbdx-blank" aria-hidden="true">' + (e ? '✓' : '?') + '</span>';
      rows.push('<li class="cbdx-entry' + (e ? ' is-have' : '') + '"><span class="cbdx-pic">' + pic + '</span><span class="cbdx-no">#' + String(n).padStart(4, '0') + '</span><span class="cbdx-name">' + (e ? esc(name) : '???') + '</span></li>');
    }
    root.innerHTML = '<p class="cbr-kicker">My Vault</p><h1>My Pokédex</h1>' +
      '<p class="cb-lead">Every Pokémon you pull or buy registers here, one entry per species. Entries never go away, even after you sell back or ship the card.</p>' +
      '<div class="cbdx-summary"><div class="cbdx-big"><b>' + fmt(d.count) + '</b><span>of ' + fmt(d.size) + ' Registered</span></div>' +
      '<div class="cbms-bar cbdx-mainbar" role="progressbar" aria-label="Pokédex progress" aria-valuemin="0" aria-valuemax="' + d.size + '" aria-valuenow="' + d.count + '"><span style="width:' + Math.max(0.5, d.count / d.size * 100).toFixed(1) + '%"></span></div></div>' +
      '<p role="status" class="cbms-status">' + esc(filter.note || '') + '</p>' +
      '<h2>Themed Collections</h2><p class="cbr-muted">Short collections you can actually finish. Any card of each Pokémon counts. Finish one to claim its badge.</p><ul class="cbdx-cols">' + cols + '</ul>' +
      '<div class="cbdx-list-head"><h2 style="margin:0">Registered Pokémon</h2><div class="cbdx-tools"><label class="cbdx-search"><span class="cb-sr">Search</span><input type="search" placeholder="Search Pokémon" value="' + esc(filter.q || '') + '" data-dex-q></label>' +
      '<div class="cbdx-seg" role="group" aria-label="Show"><button type="button" data-dex-view="mine" aria-pressed="' + !showAll + '">Registered</button><button type="button" data-dex-view="all" aria-pressed="' + showAll + '">All ' + fmt(d.size) + '</button></div></div></div>' +
      (rows.length ? '<ol class="cbdx-grid">' + rows.join('') + '</ol>' : '<p class="cbdx-empty">' + (d.count ? 'No Matches.' : 'No Pokémon Registered Yet. Open a pack or buy a single to start your Pokédex.') + ' <a href="/packs">Browse Packs</a></p>');
  }

  async function start() {
    const dexRoot = document.querySelector('[data-pokedex]');
    if (dexRoot) {
      const filter = { view: 'mine', q: '', note: '' };
      const draw = () => renderDex(dexRoot, filter);
      try { await load(); draw(); } catch (e) { dexRoot.innerHTML = '<h1>My Pokédex</h1><p class="cbdx-empty">' + (String(e.message).includes('401') ? 'Sign In to See Your Pokédex. <a href="/sign-in?return_to=/pokedex">Sign In</a>' : 'We Couldn’t Load Your Pokédex. Refresh to Try Again.') + '</p>'; return; }
      dexRoot.addEventListener('click', e => {
        const v = e.target.closest('[data-dex-view]');
        if (v) { filter.view = v.dataset.dexView; draw(); return; }
        const c = e.target.closest('[data-claim]');
        if (c) claim(c.dataset.claim, note => { filter.note = note; draw(); });
      });
      let t = 0;
      dexRoot.addEventListener('input', e => {
        if (!e.target.matches('[data-dex-q]')) return;
        clearTimeout(t);
        t = setTimeout(() => { filter.q = e.target.value; draw(); const i = dexRoot.querySelector('[data-dex-q]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 200);
      });
      return;
    }
    const sec = mountRewards();
    if (!sec) return;
    sec.innerHTML = '<h2 id="rw-missions">Missions</h2><p class="cbr-muted">Loading Missions…</p>';
    try { await load(); } catch (e) { sec.innerHTML = '<h2 id="rw-missions">Missions</h2><p class="cbr-muted">We Couldn’t Load Missions. Refresh to Try Again.</p>'; return; }
    const draw = note => renderRewards(sec, note);
    draw();
    mountInvite(sec);
    sec.addEventListener('click', e => { const c = e.target.closest('[data-claim]'); if (c) claim(c.dataset.claim, draw); });
    if (location.hash === '#missions') sec.scrollIntoView({ block: 'start' });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  window.CardbitMissions = { reload: () => load() };
})();
