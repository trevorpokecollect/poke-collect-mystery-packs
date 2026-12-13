/*
 * Cardbit site: Trade Market (cardbit.com/trade, Trevor Dec 13 2026: "turn the trade section into more of a
 * marketplace ... show all cards that have been selected to trade as well as collector profiles. It needs to have a
 * great search feature and filters to find the cards you want.")
 *
 * Data: GET /api/binders?market=1 (binders.server.ts tradeMarket): every card in a public Open To Trades binder on a
 * profile this viewer may see, and those collectors. Cards for cards only: no values, no prices, nothing bought or
 * sold here. Trading itself stays in the trade builder on Friends & Trades (/friends?tab=trades&with=…&get=…), which
 * the server checks (friends, or both collectors paid; trade hold; atomic swap).
 * Search, filters and sort run here on the list. The search and tab sit in the address so a search can be shared.
 */
(() => {
  'use strict';
  const root = document.querySelector('[data-market]');
  if (!root || window.CardbitMarket) return;
  window.CardbitMarket = true;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  const TIER = { Mythic: '#FF2BD6', Legendary: '#FFB65C', Epic: '#c77dff', Rare: '#4f8bff', Uncommon: '#3ad29f', Common: '#9aa7b3' };
  const TIERS = ['Mythic', 'Legendary', 'Epic', 'Rare', 'Uncommon', 'Common'];
  const PASS = { plus: 1, pro: 1, ultimate: 1 };
  const PAGE = 36;
  const lang = v => ({ en: 'English', ja: 'Japanese', jp: 'Japanese' })[String(v || '').toLowerCase()] || v || 'English';
  const icons = () => window.CardbitRewardIcons || {};
  const initials = n => (/^Collector /.test(n || '') ? n.slice(-2) : String(n || '?').slice(0, 2).toUpperCase());

  const url = new URL(location.href);
  const S = {
    tab: url.searchParams.get('tab') === 'collectors' ? 'collectors' : 'cards',
    q: (url.searchParams.get('q') || '').slice(0, 60),
    tiers: new Set(), langs: new Set(), conds: new Set(), set: '',
    wanted: url.searchParams.get('wanted') === '1', tradable: false,
    by: null, sort: 'new', shown: PAGE, filtersOpen: false,
  };
  let D = null, err = '', note = '';

  async function load() {
    try {
      const r = await fetch('/api/binders?market=1', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error();
      D = await r.json();
      D.cards.forEach(c => { c.hay = (c.name + ' ' + c.set + ' ' + (c.number ? '#' + c.number + ' ' + c.number : '') + ' ' + (D.collectors[c.by]?.name || '')).toLowerCase(); });
      err = '';
    } catch (e) { err = 'We Couldn’t Load the Trade Market. Check Your Connection and Try Again.'; }
    draw();
  }

  function face(p, size) {
    const u = p.iconId && icons()[p.iconId];
    const st = ' style="background:' + esc(p.bg || '#1b3a3d') + ';color:' + esc(p.fg || '#eaf7f7') + ';width:' + size + 'px;height:' + size + 'px"';
    const f = u ? '<img class="cbmk-av" alt="" width="' + size + '" height="' + size + '"' + st + ' src="' + esc(u) + '">' : '<span class="cbmk-av"' + st + '>' + esc(initials(p.name)) + '</span>';
    return window.CardbitPass && window.CardbitPass.wrap ? window.CardbitPass.wrap(f, p.ring || (PASS[p.tier] ? p.tier : null), true, p.noScarf) : f;
  }

  // ---------- filtering ----------
  function matches(c, skip) {
    if (S.by != null && c.by !== S.by) return false;
    if (S.q) { for (const w of S.q.toLowerCase().split(/\s+/).filter(Boolean)) if (!c.hay.includes(w.replace(/^#/, ''))) return false; }
    if (skip !== 'tier' && S.tiers.size && !S.tiers.has(c.tier || 'Common')) return false;
    if (skip !== 'lang' && S.langs.size && !S.langs.has(lang(c.language))) return false;
    if (skip !== 'cond' && S.conds.size && !S.conds.has(c.condition)) return false;
    if (skip !== 'set' && S.set && c.set !== S.set) return false;
    if (S.wanted && !c.wanted) return false;
    if (S.tradable && !c.id) return false;
    return true;
  }
  function sorted(list) {
    const t = c => { const i = TIERS.indexOf(c.tier || 'Common'); return i < 0 ? 9 : i; };
    const by = {
      new: (a, b) => b.added.localeCompare(a.added),
      tier: (a, b) => t(a) - t(b) || b.added.localeCompare(a.added),
      name: (a, b) => a.name.localeCompare(b.name) || a.set.localeCompare(b.set),
      set: (a, b) => a.set.localeCompare(b.set) || String(a.number).localeCompare(String(b.number), 'en', { numeric: true }),
    }[S.sort];
    // Cards on the viewer's Want List come first in every sort.
    return [...list].sort((a, b) => Number(!!b.wanted) - Number(!!a.wanted) || by(a, b));
  }
  const filterCount = () => S.tiers.size + S.langs.size + S.conds.size + (S.set ? 1 : 0);

  // ---------- drawing ----------
  function intro() {
    const mine = D.myOpenCards || 0;
    const steps = '<details class="cbmk-how"' + (D.signedIn && !mine ? ' open' : '') + '><summary>How Trading Works</summary><ol>' +
      '<li><b>Put Cards Up for Trade.</b> In <a href="/vault">My Vault</a>, tap <b>+ Binder</b> on a card, then turn on <b>Open To Trades</b> for that binder. Its cards show here.</li>' +
      '<li><b>Find a Card.</b> Search below, or tick <b>My Want List</b> to see only cards you saved on <a href="/chase">Chase</a>.</li>' +
      '<li><b>Offer a Trade.</b> Tap a card, then <b>Trade for This Card</b> and pick cards from your vault to offer. Cards for cards only: no Cardbits change hands.</li>' +
      '<li><b>They Accept.</b> The cards swap vaults at once. You can trade with friends, and with any collector once you’ve both made a Cardbits purchase.</li></ol></details>';
    const acts = '<div class="cbmk-acts">' +
      (D.signedIn
        ? '<a class="cbmk-act is-main" href="/friends?tab=binders"><b>My Binders' + (mine ? '<span class="cbmk-n" aria-hidden="true">' + fmt(mine) + '</span>' : '') + '</b><small>' + (mine ? fmt(mine) + ' Card' + (mine === 1 ? '' : 's') + ' Up for Trade' : 'Put Your Cards Up for Trade') + '</small></a>' +
          '<a class="cbmk-act" href="/friends?tab=trades"><b>My Trades</b><small>Offers Sent & Received</small></a>' +
          '<a class="cbmk-act" href="/friends?tab=matches"><b>Matches</b><small>Who Has What You Want</small></a>'
        : '<a class="cbmk-act is-main" href="/account"><b>Sign In to Trade</b><small>Browse Freely, Sign In to Offer a Trade</small></a>') +
      '</div>';
    const gate = D.signedIn && !D.paid ? '<p class="cbmk-note">You can trade with friends now. To trade with any collector here, make your first Cardbits purchase.</p>' : '';
    return '<p class="cbmk-lead">Every card collectors have up for trade. Cards for cards: no Cardbits change hands.</p>' + acts + gate + steps;
  }
  function controls(cards) {
    const opts = (k, get) => { const m = new Map(); for (const c of D.cards) if (matches(c, k)) { const v = get(c); m.set(v, (m.get(v) || 0) + 1); } return m; };
    const tiers = opts('tier', c => c.tier || 'Common'), langs = opts('lang', c => lang(c.language)), conds = opts('cond', c => c.condition), sets = opts('set', c => c.set);
    const chip = (group, v, n, on) => '<button type="button" class="cbmk-chip' + (group === 'tier' ? ' is-tier' : '') + '" data-mk-chip="' + group + '" data-v="' + esc(v) + '" aria-pressed="' + on + '"' +
      (group === 'tier' ? ' style="--t:' + (TIER[v] || '#9aa7b3') + '"' : '') + '>' + esc(v) + ' <small>' + fmt(n) + '</small></button>';
    const list = (group, m, sel, order) => [...m.keys()].concat([...sel].filter(v => !m.has(v))).sort(order || ((a, b) => a.localeCompare(b))).map(v => chip(group, v, m.get(v) || 0, sel.has(v))).join('');
    const nf = filterCount();
    const panel = '<div class="cbmk-panel" id="cbmk-panel"' + (S.filtersOpen ? '' : ' hidden') + '>' +
      '<fieldset><legend>Tier</legend><div class="cbmk-chips">' + list('tier', tiers, S.tiers, (a, b) => TIERS.indexOf(a) - TIERS.indexOf(b)) + '</div></fieldset>' +
      '<fieldset><legend>Language</legend><div class="cbmk-chips">' + list('lang', langs, S.langs) + '</div></fieldset>' +
      '<fieldset><legend>Condition</legend><div class="cbmk-chips">' + list('cond', conds, S.conds) + '</div></fieldset>' +
      '<label class="cbmk-set"><span>Set</span><select data-mk-set><option value="">All Sets</option>' + [...sets.keys()].concat(S.set && !sets.has(S.set) ? [S.set] : []).sort().map(v => '<option value="' + esc(v) + '"' + (S.set === v ? ' selected' : '') + '>' + esc(v) + ' (' + fmt(sets.get(v) || 0) + ')</option>').join('') + '</select></label>' +
      (nf ? '<button type="button" class="cb-textlink" data-mk="clear">Clear Filters</button>' : '') + '</div>';
    const by = S.by != null && D.collectors[S.by];
    return '<div class="cbmk-tools">' +
      '<label class="cbmk-search"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>' +
      '<input type="search" data-mk-q value="' + esc(S.q) + '" placeholder="Search Cards, Sets or Collectors" aria-label="Search the Trade Market" autocomplete="off" enterkeyhint="search"></label>' +
      '<div class="cbmk-row">' +
      '<button type="button" class="cbmk-chip is-filter" data-mk="filters" aria-expanded="' + S.filtersOpen + '" aria-controls="cbmk-panel">Filters' + (nf ? ' <b>' + nf + '</b>' : '') + '</button>' +
      (D.signedIn ? '<button type="button" class="cbmk-chip is-want" data-mk="wanted" aria-pressed="' + S.wanted + '">My Want List' + (D.wants ? '' : ' <small>Empty</small>') + '</button>' : '') +
      (D.signedIn ? '<button type="button" class="cbmk-chip" data-mk="tradable" aria-pressed="' + S.tradable + '">Can Trade Now</button>' : '') +
      '<label class="cbmk-sort"><span class="cbmk-sr">Sort</span><select data-mk-sort aria-label="Sort">' +
      [['new', 'Newest'], ['tier', 'Tier: High to Low'], ['name', 'Name A–Z'], ['set', 'Set & Number']].map(([k, l]) => '<option value="' + k + '"' + (S.sort === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
      '</div>' + panel +
      (by ? '<p class="cbmk-by">' + face(by, 24) + '<span>Cards From <b>' + esc(by.name) + '</b></span><button type="button" class="cb-textlink" data-mk="all-collectors">Show Everyone</button></p>' : '') +
      '</div>';
  }
  function tile(c) {
    const p = D.collectors[c.by] || {};
    const col = TIER[c.tier] || '#2a3b40';
    return '<li class="cbmk-card" style="--t:' + col + '"><button type="button" data-mk-card="' + D.cards.indexOf(c) + '" aria-label="' + esc(c.name + ', ' + c.set + (c.number ? ' #' + c.number : '') + ', ' + c.condition + ', from ' + p.name + (c.wanted ? ', on your Want List' : '')) + '">' +
      '<span class="cbmk-pic">' + (c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async">' : '<span class="cbmk-noimg" aria-hidden="true"></span>') +
      (c.wanted ? '<span class="cbmk-want">On Your Want List</span>' : '') + '</span>' +
      '<span class="cbmk-t">' + (c.tier ? '<i>' + esc(c.tier) + '</i>' : '') + '<b>' + esc(c.name) + '</b><small>' + esc(c.set) + (c.number ? ' · #' + esc(c.number) : '') + '</small>' +
      '<em>' + esc(c.condition) + (lang(c.language) !== 'English' ? ' · ' + esc(lang(c.language)) : '') + '</em>' +
      '<span class="cbmk-owner">' + face(p, 20) + '<span>' + esc(p.name) + '</span></span></span></button></li>';
  }
  function cardsView() {
    const list = sorted(D.cards.filter(c => matches(c)));
    const shown = list.slice(0, S.shown);
    const body = !D.cards.length
      ? '<div class="cbmk-empty"><h2>No Cards Up for Trade Yet</h2><p>Be the first: put cards from your vault in a binder and turn on Open To Trades.</p><a class="cb-primary" href="/friends?tab=binders">Put Your Cards Up for Trade</a></div>'
      : !list.length
        ? '<div class="cbmk-empty"><h2>No Matching Cards</h2><p>' + (S.wanted && !D.wants ? 'Your Want List is empty. Save cards on Chase to see them here when a collector puts one up.' : 'Try another search or clear a filter.') + '</p>' +
          (S.wanted && !D.wants ? '<a class="cb-secondary" href="/chase">Open Chase</a>' : '<button type="button" class="cb-secondary" data-mk="clear-all">Clear Search & Filters</button>') + '</div>'
        : '<ul class="cbmk-grid">' + shown.map(tile).join('') + '</ul>' +
          (list.length > shown.length ? '<button type="button" class="cb-secondary cbmk-more" data-mk="more">Show More Cards · ' + fmt(list.length - shown.length) + ' Left</button>' : '');
    return '<p class="cbmk-count" role="status">' + fmt(list.length) + ' Card' + (list.length === 1 ? '' : 's') + ' Up for Trade</p>' + body;
  }
  function collectorsView() {
    const q = S.q.toLowerCase().trim();
    const rows = D.collectors.map((p, i) => ({ p, i, cards: D.cards.filter(c => c.by === i && matches(c)) }))
      .filter(r => r.cards.length || (q && r.p.name.toLowerCase().includes(q) && !filterCount() && !S.wanted && !S.tradable))
      .map(r => (r.cards.length ? r : { ...r, cards: D.cards.filter(c => c.by === r.i) }))
      .sort((a, b) => b.p.wanted - a.p.wanted || Number(!!b.p.tradeWith) - Number(!!a.p.tradeWith) || b.cards.length - a.cards.length || a.p.name.localeCompare(b.p.name));
    if (!rows.length) return '<div class="cbmk-empty"><h2>No Matching Collectors</h2><p>Try another search or clear a filter.</p><button type="button" class="cb-secondary" data-mk="clear-all">Clear Search & Filters</button></div>';
    return '<p class="cbmk-count" role="status">' + fmt(rows.length) + ' Collector' + (rows.length === 1 ? '' : 's') + ' Trading</p><ul class="cbmk-people">' + rows.map(({ p, i, cards }) =>
      '<li class="cbmk-person"><a class="cbmk-who" href="' + esc(p.profile) + '">' + face(p, 46) + '<span><b>' + esc(p.name) + '</b><small>Level ' + fmt(p.level) + ' · ' + fmt(p.count) + ' Card' + (p.count === 1 ? '' : 's') + ' Up for Trade' + (p.friend === 'friends' ? ' · Friend' : '') + '</small>' +
      (p.wanted ? '<em>' + fmt(p.wanted) + ' on Your Want List</em>' : '') + '</span></a>' +
      '<div class="cbmk-strip" aria-hidden="true">' + cards.slice(0, 5).map(c => '<span style="--t:' + (TIER[c.tier] || '#2a3b40') + '">' + (c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async">' : '') + '</span>').join('') + '</div>' +
      '<div class="cbmk-pbtns"><button type="button" class="cb-primary" data-mk-by="' + i + '">See Their Cards</button><a class="cb-secondary" href="' + esc(p.profile) + '">Profile & Binders</a></div></li>').join('') + '</ul>';
  }
  function draw() {
    const focus = document.activeElement && root.contains(document.activeElement) ? (document.activeElement.matches('[data-mk-q]') ? '[data-mk-q]' : null) : null;
    const caret = focus ? document.activeElement.selectionStart : 0;
    const head = '<p class="cb-kicker">Cards for Cards</p><h1>Trade Market</h1>';
    if (err) { root.innerHTML = head + '<div class="cbmk-empty" role="alert"><p>' + esc(err) + '</p><button type="button" class="cb-primary" data-mk="retry">Try Again</button></div>'; return; }
    if (!D) return;
    const nCards = D.cards.length, nPeople = D.collectors.length;
    root.innerHTML = head + intro() +
      '<div class="cbmk-tabs" role="tablist" aria-label="Trade Market">' +
      '<button type="button" role="tab" data-mk-tab="cards" aria-selected="' + (S.tab === 'cards') + '">Cards <small>' + fmt(nCards) + '</small></button>' +
      '<button type="button" role="tab" data-mk-tab="collectors" aria-selected="' + (S.tab === 'collectors') + '">Collectors <small>' + fmt(nPeople) + '</small></button></div>' +
      (nCards ? controls() : '') + '<div class="cbmk-body" data-mk-body>' + (S.tab === 'cards' ? cardsView() : collectorsView()) + '</div>' +
      '<p class="cbmk-flash" role="status" aria-live="polite">' + esc(note) + '</p>';
    note = '';
    if (focus) { const el = root.querySelector(focus); if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(caret, caret); } catch (e) { /* */ } } }
  }
  // Only the list changes while typing (keeps the keyboard up on phones).
  function drawBody() {
    const b = root.querySelector('[data-mk-body]');
    if (!b) return draw();
    b.innerHTML = S.tab === 'cards' ? cardsView() : collectorsView();
  }
  function keepUrl() {
    const u = new URL(location.href);
    S.q ? u.searchParams.set('q', S.q) : u.searchParams.delete('q');
    S.tab === 'collectors' ? u.searchParams.set('tab', 'collectors') : u.searchParams.delete('tab');
    S.wanted ? u.searchParams.set('wanted', '1') : u.searchParams.delete('wanted');
    history.replaceState(history.state, '', u);
  }

  // ---------- card sheet ----------
  let sheet = null, opener = null;
  function closeSheet() {
    if (!sheet) return;
    sheet.remove(); sheet = null;
    document.documentElement.classList.remove('cbmk-lock');
    opener && opener.isConnected && opener.focus({ preventScroll: true });
  }
  function action(c, p) {
    const slug = String(p.profile || '').split('/').pop();
    if (!D.signedIn) return '<a class="cb-primary" href="/account">Sign In to Trade</a>';
    if (!D.username) return '<a class="cb-primary" href="/friends">Pick a Username to Trade</a>';
    if (p.tradeWith && c.id) return '<a class="cb-primary" href="/friends?tab=trades&amp;with=' + encodeURIComponent(p.tradeWith) + '&amp;get=' + encodeURIComponent(c.id) + '">Trade for This Card</a>';
    if (!D.paid) return (p.canAdd ? '<button type="button" class="cb-primary" data-mk-add="' + esc(slug) + '">Add Friend to Trade</button>' : '') +
      '<p class="cbmk-sheet-note">Trade with any collector after your first Cardbits purchase' + (p.canAdd ? ', or add them as a friend' : '') + '.</p><a class="cb-secondary" href="/cardbits?cb_buy=">Buy Cardbits</a>';
    if (p.friend === 'outgoing') return '<p class="cbmk-sheet-note">Friend request sent. You can trade once they accept.</p>';
    if (p.canAdd) return '<button type="button" class="cb-primary" data-mk-add="' + esc(slug) + '">Add Friend to Trade</button><p class="cbmk-sheet-note">' + esc(p.name) + ' hasn’t made a Cardbits purchase yet, so trades with them are for friends.</p>';
    return '<p class="cbmk-sheet-note">' + esc(p.name) + ' isn’t taking trades from everyone yet. Check their profile.</p>';
  }
  function openSheet(i, from) {
    const c = D.cards[i], p = D.collectors[c.by] || {};
    closeSheet();
    opener = from;
    const back = document.createElement('div');
    back.className = 'cbmk-back';
    back.innerHTML = '<div class="cbmk-sheet" role="dialog" aria-modal="true" aria-labelledby="cbmk-sh" style="--t:' + (TIER[c.tier] || '#2a3b40') + '">' +
      '<button type="button" class="cbmk-x" data-mk="close" aria-label="Close">×</button>' +
      '<div class="cbmk-sheet-pic">' + (c.image ? '<img src="' + esc(c.image) + '" alt="' + esc(c.name) + '">' : '<span class="cbmk-noimg"></span>') + '</div>' +
      '<div class="cbmk-sheet-t">' + (c.tier ? '<i>' + esc(c.tier) + '</i>' : '') + '<h2 id="cbmk-sh">' + esc(c.name) + '</h2>' +
      '<p>' + esc(c.set) + (c.number ? ' · #' + esc(c.number) : '') + '</p><p class="cbmk-tags"><span>' + esc(c.condition) + '</span><span>' + esc(lang(c.language)) + '</span>' + (c.finish && !/^normal$/i.test(c.finish) ? '<span>' + esc(c.finish) + '</span>' : '') + (c.wanted ? '<span class="is-want">On Your Want List</span>' : '') + '</p>' +
      '<a class="cbmk-sheet-who" href="' + esc(p.profile) + '">' + face(p, 36) + '<span><b>' + esc(p.name) + '</b><small>Level ' + fmt(p.level) + ' · ' + fmt(p.count) + ' Up for Trade · See Profile</small></span></a>' +
      '<div class="cbmk-sheet-acts">' + action(c, p) + '<button type="button" class="cb-textlink" data-mk-by="' + c.by + '">More Cards From ' + esc(p.name) + '</button></div>' +
      '<p class="cbmk-sheet-msg" role="status" aria-live="polite"></p></div></div>';
    document.body.append(back);
    document.documentElement.classList.add('cbmk-lock');
    sheet = back;
    back.addEventListener('click', e => { if (e.target === back) closeSheet(); });
    back.querySelector('.cbmk-x').focus({ preventScroll: true });
  }
  document.addEventListener('keydown', e => {
    if (!sheet) return;
    if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
    if (e.key === 'Tab') {
      const f = [...sheet.querySelectorAll('a[href],button:not([disabled])')];
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });

  // ---------- events ----------
  let typing = null;
  root.addEventListener('input', e => {
    if (!e.target.matches('[data-mk-q]')) return;
    clearTimeout(typing);
    typing = setTimeout(() => { S.q = e.target.value.slice(0, 60); S.shown = PAGE; keepUrl(); drawBody(); }, 160);
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('[data-mk-sort]')) { S.sort = t.value; S.shown = PAGE; draw(); root.querySelector('[data-mk-sort]')?.focus(); }
    else if (t.matches('[data-mk-set]')) { S.set = t.value; S.shown = PAGE; draw(); root.querySelector('[data-mk-set]')?.focus(); }
  });
  function refocus(sel) { const el = root.querySelector(sel); el && el.focus({ preventScroll: true }); }
  document.addEventListener('click', async e => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    const inSheet = sheet && sheet.contains(t);
    if (!root.contains(t) && !inSheet) return;
    const by = t.closest('[data-mk-by]');
    if (by) { S.by = Number(by.dataset.mkBy); S.tab = 'cards'; S.shown = PAGE; closeSheet(); keepUrl(); draw(); root.querySelector('.cbmk-tabs')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    const add = t.closest('[data-mk-add]');
    if (add) {
      add.disabled = true;
      const msg = sheet && sheet.querySelector('.cbmk-sheet-msg');
      try {
        const r = await fetch('/api/social', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'request', profile: add.dataset.mkAdd }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || 'Something Went Wrong. Try Again.');
        for (const p of D.collectors) if (String(p.profile).split('/').pop() === add.dataset.mkAdd) { p.friend = d.status === 'friends' ? 'friends' : 'outgoing'; p.canAdd = false; }
        if (msg) msg.textContent = d.status === 'friends' ? 'You’re friends now! Reload to trade.' : 'Friend request sent. You can trade once they accept.';
        add.remove();
      } catch (er) { add.disabled = false; if (msg) msg.textContent = er.message; }
      return;
    }
    const card = t.closest('[data-mk-card]');
    if (card) { openSheet(Number(card.dataset.mkCard), card); return; }
    const tab = t.closest('[data-mk-tab]');
    if (tab) { S.tab = tab.dataset.mkTab; S.shown = PAGE; keepUrl(); draw(); refocus('[data-mk-tab="' + S.tab + '"]'); return; }
    const chip = t.closest('[data-mk-chip]');
    if (chip) {
      const set = { tier: S.tiers, lang: S.langs, cond: S.conds }[chip.dataset.mkChip];
      set.has(chip.dataset.v) ? set.delete(chip.dataset.v) : set.add(chip.dataset.v);
      S.shown = PAGE; draw(); refocus('[data-mk-chip="' + chip.dataset.mkChip + '"][data-v="' + CSS.escape(chip.dataset.v) + '"]'); return;
    }
    const b = t.closest('[data-mk]');
    if (!b) return;
    const k = b.dataset.mk;
    if (k === 'close') return closeSheet();
    if (k === 'retry') { err = ''; root.innerHTML = '<p class="cbmk-status" role="status">Loading…</p>'; return load(); }
    if (k === 'filters') { S.filtersOpen = !S.filtersOpen; draw(); refocus('[data-mk="filters"]'); }
    else if (k === 'wanted') { S.wanted = !S.wanted; S.shown = PAGE; keepUrl(); draw(); refocus('[data-mk="wanted"]'); }
    else if (k === 'tradable') { S.tradable = !S.tradable; S.shown = PAGE; draw(); refocus('[data-mk="tradable"]'); }
    else if (k === 'clear') { S.tiers.clear(); S.langs.clear(); S.conds.clear(); S.set = ''; draw(); refocus('[data-mk="filters"]'); }
    else if (k === 'clear-all') { S.tiers.clear(); S.langs.clear(); S.conds.clear(); S.set = ''; S.q = ''; S.wanted = false; S.tradable = false; S.by = null; keepUrl(); draw(); refocus('[data-mk-q]'); }
    else if (k === 'all-collectors') { S.by = null; draw(); }
    else if (k === 'more') { const n = S.shown; S.shown += PAGE; drawBody(); root.querySelectorAll('[data-mk-card]')[n]?.focus({ preventScroll: true }); }
  });
  load();
})();
