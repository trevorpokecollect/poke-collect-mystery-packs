/*
 * Cardbit site: Trade Market (cardbit.com/trade, Trevor Dec 13 2026: "turn the trade section into more of a
 * marketplace ... show all cards that have been selected to trade as well as collector profiles. It needs to have a
 * great search feature and filters to find the cards you want.")
 *
 * Data: GET /api/binders?market=1 (binders.server.ts tradeMarket): every card in a public Open To Trades binder on a
 * profile this viewer may see, and those collectors. Trades are cards for cards only: only the Sell Back offer as a guide (Dec 13 2026). Trading itself stays in the trade builder on Friends & Trades (/friends?tab=trades&with=…&get=…), which
 * the server checks (friends, or both collectors paid; trade hold; atomic swap).
 * Search, filters and sort run here on the list. The search and tab sit in the address so a search can be shared.
 *
 * Buy From Cardbit (Trevor, Dec 30 2026: this page takes the Card Shop's place): the singles no pack can take, sold by
 * Cardbit for Cardbits. D.shop from the same request; a tile opens the single's own page (/shop/<id>), where buying is.
 * Kept apart from the trades: collectors never sell to each other. /shop lands on #buy-from-cardbit.
 *
 * Looking For tab (Dec 13 2026): collectors' "Looking For" posts (trade-posts.server.ts), with a composer that searches
 * every card in the catalog (GET /api/catalog?q=) or picks from the Want List (GET /api/catalog?wants=1). Picking a
 * card saves it to the Want List (POST /api/catalog want-add); posting is POST /api/binders {action:"post-create"}.
 */
(() => {
  'use strict';
  const root = document.querySelector('[data-market]');
  if (!root || window.CardbitMarket) return;
  window.CardbitMarket = true;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  /* Trevor Dec 13 2026: show the same Sell Back value the trade window shows, as a guide. */
  const BITS_ICON = document.currentScript?.dataset.bits || '';
  const val = (n, cls) => n == null ? '' : '<span class="cbmk-val' + (cls ? ' ' + cls : '') + '" title="Cardbit Sell Back offer">' + (BITS_ICON ? '<img src="' + BITS_ICON.replace(/"/g, '&quot;') + '" alt="" width="14" height="14">' : '') + '<b>' + Number(n).toLocaleString('en-US') + '</b><small>Sell Back</small></span>';
  const TIER = { Mythic: '#FF2BD6', Legendary: '#FFB65C', Epic: '#c77dff', Rare: '#4f8bff', Uncommon: '#3ad29f', Common: '#9aa7b3' };
  const TIERS = ['Mythic', 'Legendary', 'Epic', 'Rare', 'Uncommon', 'Common'];
  const PASS = { plus: 1, pro: 1, ultimate: 1 };
  const PAGE = 36;
  const lang = v => ({ en: 'English', ja: 'Japanese', jp: 'Japanese' })[String(v || '').toLowerCase()] || v || 'English';
  const icons = () => window.CardbitRewardIcons || {};
  const initials = n => (/^Collector /.test(n || '') ? n.slice(-2) : String(n || '?').slice(0, 2).toUpperCase());

  const url = new URL(location.href);
  const S = {
    tab: ['collectors', 'wanted'].includes(url.searchParams.get('tab')) ? url.searchParams.get('tab') : 'cards',
    q: (url.searchParams.get('q') || '').slice(0, 60),
    tiers: new Set(), langs: new Set(), conds: new Set(), set: '',
    wanted: url.searchParams.get('wanted') === '1', tradable: false,
    by: null, sort: 'new', shown: PAGE, filtersOpen: false, shopAll: false,
  };
  const SHOP_ID = 'buy-from-cardbit', SHOP_ROW = 12;
  let D = null, err = '', note = '';

  async function load() {
    try {
      const r = await fetch('/api/binders?market=1', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error();
      D = await r.json();
      D.posts = D.posts || [];
      D.shop = D.shop || [];
      D.shop.forEach(c => { c.hay = (c.name + ' ' + c.set + ' ' + (c.number ? '#' + c.number + ' ' + c.number : '') + (c.grade ? ' ' + c.grade + ' slab' : '')).toLowerCase(); });
      D.posts.forEach(p => { p.hay = (p.author.name + ' ' + (p.note || '') + ' ' + p.cards.map(c => c.name + ' ' + c.set + ' ' + (c.number || '')).join(' ')).toLowerCase(); });
      D.cards.forEach(c => { c.hay = (c.name + ' ' + c.set + ' ' + (c.number ? '#' + c.number + ' ' + c.number : '') + ' ' + (D.collectors[c.by]?.name || '')).toLowerCase(); });
      err = '';
    } catch (e) { err = 'We Couldn’t Load the Trade Market. Check Your Connection and Try Again.'; }
    draw();
    if (!landed && D && location.hash === '#' + SHOP_ID) { landed = true; const el = document.getElementById(SHOP_ID); if (el) { el.scrollIntoView({ block: 'start' }); el.focus({ preventScroll: true }); } }
  }
  let landed = false;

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
    const steps = '<details class="cbmk-how"><summary>How Trading Works</summary><ol>' +
      '<li><b>Put Cards Up for Trade.</b> In <a href="/vault">My Vault</a>, tap <b>+ Binder</b> on a card, then turn on <b>Open To Trades</b> for that binder. Its cards show here.</li>' +
      '<li><b>Find a Card.</b> Search below, or tick <b>My Want List</b> to see only cards you saved on <a href="/chase">Chase</a>.</li>' +
      '<li><b>Offer a Trade.</b> Tap a card, then <b>Trade for This Card</b> and pick cards from your vault to offer. Cards for cards only: no Cardbits change hands.</li>' +
      '<li><b>Post What You’re Hunting.</b> On <b>Looking For</b>, post up to 6 cards you want, from any set. Collectors who have one can offer it to you.</li>' +
      '<li><b>They Accept.</b> The cards swap vaults at once. Either side can counter an offer or send a message about it. You can trade once you’ve both made a Cardbits purchase.</li></ol></details>';
    const acts = '<div class="cbmk-acts">' +
      (D.signedIn
        ? '<a class="cbmk-act is-main" href="/friends?tab=binders"><b>My Binders' + (mine ? '<span class="cbmk-n" aria-hidden="true">' + fmt(mine) + '</span>' : '') + '</b><small>' + (mine ? fmt(mine) + ' Card' + (mine === 1 ? '' : 's') + ' Up for Trade' : 'Put Your Cards Up for Trade') + '</small></a>' +
          '<a class="cbmk-act" href="/friends?tab=trades"><b>My Trades</b><small>Offers Sent & Received</small></a>' +
          '<a class="cbmk-act" href="/friends?tab=matches"><b>Matches</b><small>Who Has What You Want</small></a>'
        : '<a class="cbmk-act is-main" href="/account"><b>Sign In to Trade</b><small>Browse Freely, Sign In to Offer a Trade</small></a>') +
      '</div>';
    const gate = D.signedIn && !D.paid ? '<p class="cbmk-note">Trading unlocks with your first Cardbits purchase. Until then you can browse, save cards to your Want List and post what you’re looking for.</p>' : '';
    return '<p class="cbmk-lead">Trade cards for cards with other collectors. No Cardbits change hands in a trade.</p>' + acts + gate + steps;
  }
  function controls(cards) {
    const opts = (k, get) => { const m = new Map(); for (const c of D.cards) if (matches(c, k)) { const v = get(c); m.set(v, (m.get(v) || 0) + 1); } return m; };
    const tiers = opts('tier', c => c.tier || 'Common'), langs = opts('lang', c => lang(c.language)), conds = opts('cond', c => c.condition), sets = opts('set', c => c.set);
    const chip = (group, v, n, on) => '<button type="button" class="cbmk-chip' + (group === 'tier' ? ' is-tier' : '') + '" data-mk-chip="' + group + '" data-v="' + esc(v) + '" aria-pressed="' + on + '"' +
      (group === 'tier' ? ' style="--t:' + (TIER[v] || '#9aa7b3') + '"' : '') + '>' + esc(v) + ' <small>' + fmt(n) + '</small></button>';
    const list = (group, m, sel, order) => [...m.keys()].concat([...sel].filter(v => !m.has(v))).sort(order || ((a, b) => a.localeCompare(b))).map(v => chip(group, v, m.get(v) || 0, sel.has(v))).join('');
    const nf = filterCount();
    const panel = '<div class="cbmk-panel" id="cbmk-panel"' + (S.filtersOpen ? '' : ' hidden') + '>' +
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
      [['new', 'Newest'], ['name', 'Name A–Z'], ['set', 'Set & Number']].map(([k, l]) => '<option value="' + k + '"' + (S.sort === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
      '</div>' + panel +
      (by ? '<p class="cbmk-by">' + face(by, 24) + '<span>Cards From <b>' + esc(by.name) + '</b></span><button type="button" class="cb-textlink" data-mk="all-collectors">Show Everyone</button></p>' : '') +
      '</div>';
  }
  // ---------- Buy From Cardbit ----------
  function shopView() {
    const words = S.tab === 'cards' ? S.q.toLowerCase().split(/\s+/).filter(Boolean).map(w => w.replace(/^#/, '')) : [];
    const list = D.shop.filter(c => words.every(w => c.hay.includes(w)));
    const came = location.hash === '#' + SHOP_ID;
    // Nothing for sale (or nothing matching the search): the section goes away, unless a Card Shop link led here.
    if (!list.length && (words.length || !came)) return '';
    const all = S.shopAll && list.length > SHOP_ROW, shown = all ? list : list.slice(0, SHOP_ROW);
    return '<section class="cbmk-shop" id="' + SHOP_ID + '" tabindex="-1" aria-labelledby="cbmk-shop-h"><div class="cbmk-shop-hd"><h2 id="cbmk-shop-h">Buy From Cardbit' + (list.length ? ' <small>' + fmt(list.length) + '</small>' : '') + '</h2>' +
      (list.length > SHOP_ROW ? '<button type="button" class="cb-textlink" data-mk="shop-all" aria-expanded="' + all + '">' + (all ? 'Show Less' : 'See All') + '</button>' : '') + '</div>' +
      (list.length
        ? '<p class="cbmk-shop-sub">' + (D.shop.some(c => c.grade) ? 'Singles and graded slabs' : 'Singles') + ' you can buy with Cardbits. They go straight to My Vault.</p><ul class="cbmk-shop-row' + (all ? ' is-all' : '') + '">' + shown.map(shopTile).join('') + '</ul>'
        : '<p class="cbmk-shop-sub">No singles for sale right now. New cards go into packs first.</p><a class="cb-secondary" href="/packs">Shop Packs</a>') + '</section>';
  }
  function shopTile(c) {
    const cond = (c.grade || c.condition) + (lang(c.language) !== 'English' ? ' · ' + lang(c.language) : '');
    return '<li><a class="cbmk-buy" href="/shop/' + encodeURIComponent(c.id) + '" aria-label="' + esc(c.name + ', ' + c.set + ', ' + cond + ', ' + fmt(c.priceBits) + ' Cardbits') + '">' +
      '<span class="cbmk-buy-pic">' + (c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async">' : '<span class="cbmk-noimg" aria-hidden="true"></span>') + '</span>' +
      '<span class="cbmk-buy-t"><b>' + esc(c.name) + '</b><small>' + esc(c.set) + '</small><small>' + esc(cond) + '</small>' +
      '<span class="cbmk-price">' + (BITS_ICON ? '<img src="' + esc(BITS_ICON) + '" alt="" width="16" height="16">' : '') + fmt(c.priceBits) + '</span></span></a></li>';
  }
  function drawShop() { const el = root.querySelector('[data-mk-shop]'); if (el) el.innerHTML = shopView(); }
  /* "Have Cards to Sell?" (Trevor, Dec 11 2026) moved here from the top of the Card Shop. */
  const sellStrip = () => '<a class="cbb-sell cbmk-sell" href="https://poke-collect.com/apps/buylist?utm_source=cardbit&amp;utm_medium=referral&amp;utm_campaign=trade-strip" target="_blank" rel="noopener">' +
    '<img src="/site/img/badges/sellback-10.webp" alt="" width="34" height="34" loading="lazy" decoding="async"><span class="cbb-sell-tx"><b>Have Cards to Sell?</b><small>Poke-Collect Buylist. Cash or Credit</small></span>' +
    '<span class="cbb-sell-go">Sell to Poke-Collect<span class="cbmk-sr"> (opens in a new tab)</span></span></a>';
  function tile(c) {
    const p = D.collectors[c.by] || {};
    const col = '#2a3b40'; /* Trevor Dec 13 2026: no tiers in trade */
    return '<li class="cbmk-card" style="--t:' + col + '"><button type="button" data-mk-card="' + D.cards.indexOf(c) + '" aria-label="' + esc(c.name + ', ' + c.set + (c.number ? ' #' + c.number : '') + ', ' + c.condition + ', from ' + p.name + (c.wanted ? ', on your Want List' : '')) + '">' +
      '<span class="cbmk-pic">' + (c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async">' : '<span class="cbmk-noimg" aria-hidden="true"></span>') +
      (c.wanted ? '<span class="cbmk-want">On Your Want List</span>' : '') + '</span>' +
      '<span class="cbmk-t"><b>' + esc(c.name) + '</b><small>' + esc(c.set) + (c.number ? ' · #' + esc(c.number) : '') + '</small>' +
      '<em>' + esc(c.condition) + (lang(c.language) !== 'English' ? ' · ' + esc(lang(c.language)) : '') + '</em>' + val(c.sellBack) +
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
      '<div class="cbmk-strip" aria-hidden="true">' + cards.slice(0, 5).map(c => '<span style="--t:#2a3b40">' + (c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async">' : '') + '</span>').join('') + '</div>' +
      '<div class="cbmk-pbtns"><button type="button" class="cb-primary" data-mk-by="' + i + '">See Their Cards</button><a class="cb-secondary" href="' + esc(p.profile) + '">Profile & Binders</a></div></li>').join('') + '</ul>';
  }
  function draw() {
    const focus = document.activeElement && root.contains(document.activeElement) ? (document.activeElement.matches('[data-mk-q]') ? '[data-mk-q]' : null) : null;
    const caret = focus ? document.activeElement.selectionStart : 0;
    const head = '<p class="cb-kicker">Collector to Collector</p><h1>Trade Market</h1>';
    if (err) { root.innerHTML = head + '<div class="cbmk-empty" role="alert"><p>' + esc(err) + '</p><button type="button" class="cb-primary" data-mk="retry">Try Again</button></div>'; return; }
    if (!D) return;
    const nCards = D.cards.length, nPeople = D.collectors.length;
    root.innerHTML = head + intro() + '<div data-mk-shop>' + shopView() + '</div>' +
      '<div class="cbmk-tabs" role="tablist" aria-label="Trade Market">' +
      '<button type="button" role="tab" data-mk-tab="cards" aria-selected="' + (S.tab === 'cards') + '">Cards <small>' + fmt(nCards) + '</small></button>' +
      '<button type="button" role="tab" data-mk-tab="wanted" aria-selected="' + (S.tab === 'wanted') + '">Looking For <small>' + fmt(D.posts.length) + '</small></button>' +
      '<button type="button" role="tab" data-mk-tab="collectors" aria-selected="' + (S.tab === 'collectors') + '">Collectors <small>' + fmt(nPeople) + '</small></button></div>' +
      (S.tab === 'wanted' ? wantedTools() : nCards ? controls() : '') + '<div class="cbmk-body" data-mk-body>' + body() + '</div>' + sellStrip() +
      '<p class="cbmk-flash" role="status" aria-live="polite">' + esc(note) + '</p>';
    note = '';
    if (focus) { const el = root.querySelector(focus); if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(caret, caret); } catch (e) { /* */ } } }
  }
  // Only the list changes while typing (keeps the keyboard up on phones).
  function drawBody() {
    const b = root.querySelector('[data-mk-body]');
    if (!b) return draw();
    b.innerHTML = body();
    drawShop();
  }
  const body = () => (S.tab === 'cards' ? cardsView() : S.tab === 'wanted' ? wantedView() : collectorsView());

  // ---------- Looking For posts (Dec 13 2026) ----------
  const C = { open: false, q: '', results: null, busy: false, picked: new Map(), note: '', wants: null, err: '' };
  const cardName = c => c.name + ' · ' + c.set + (c.number ? ' #' + c.number : '');
  function wantedTools() {
    return '<div class="cbmk-tools"><label class="cbmk-search"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>' +
      '<input type="search" data-mk-q value="' + esc(S.q) + '" placeholder="Search Posts, Cards or Collectors" aria-label="Search Looking For posts" autocomplete="off" enterkeyhint="search"></label></div>' +
      '<div class="cbmk-compose" data-mk-comp>' + composer() + '</div>';
  }
  function miniCard(c, attrs, extra) {
    return '<span class="cbmk-mini"' + (attrs || '') + '>' + (c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async">' : '<span class="cbmk-noimg" aria-hidden="true"></span>') +
      '<span><b>' + esc(c.name) + '</b><small>' + esc(c.set) + (c.number ? ' · #' + esc(c.number) : '') + (c.finish && !/^normal$/i.test(c.finish) ? ' · ' + esc(c.finish) : '') + (lang(c.language) !== 'English' ? ' · ' + esc(lang(c.language)) : '') + '</small>' + (extra || '') + '</span></span>';
  }
  function composer() {
    if (!D.signedIn) return '<div class="cbmk-post-cta"><p><b>Hunting for a card?</b> Sign in to post what you’re looking for.</p><a class="cb-secondary" href="/account">Sign In</a></div>';
    if (!D.username) return '<div class="cbmk-post-cta"><p><b>Hunting for a card?</b> Pick a username to post what you’re looking for.</p><a class="cb-secondary" href="/friends">Pick a Username</a></div>';
    if (!C.open) return '<div class="cbmk-post-cta"><p><b>Hunting for a card?</b> Post up to 6 cards from any set. Collectors who have one can offer a trade.</p><button type="button" class="cb-primary" data-mk="compose">Post What You’re Looking For</button></div>';
    const picked = [...C.picked.values()];
    const pickedIds = new Set(C.picked.keys());
    const res = C.busy ? '<p class="cbmk-muted">Searching…</p>' : C.results == null ? '' : !C.results.length ? '<p class="cbmk-muted">No cards found. Try the card name and set, like “Umbreon Evolving Skies”.</p>'
      : '<ul class="cbmk-picks">' + C.results.map((c, i) => '<li><button type="button" data-mk-pickres="' + i + '" aria-pressed="' + pickedIds.has(c.key) + '"' + (!pickedIds.has(c.key) && C.picked.size >= 6 ? ' disabled' : '') + '>' + miniCard(c, '', pickedIds.has(c.key) ? '<em>Added</em>' : '') + '</button></li>').join('') + '</ul>';
    const wants = (C.wants || []).filter(c => !pickedIds.has(c.key));
    return '<form class="cbmk-comp" data-mk-postform><h2>What Are You Looking For?</h2>' +
      '<label class="cbmk-search is-comp"><span class="cb-sr">Search every card</span><input type="search" data-mk-cq value="' + esc(C.q) + '" placeholder="Search Every Card: Name, Set or Number" autocomplete="off" enterkeyhint="search"></label>' +
      '<p class="cbmk-muted">Every English and Japanese set, not only cards on Cardbit. Cards you pick also go on your Want List.</p>' +
      '<div data-mk-res>' + res + '</div>' +
      (wants.length ? '<details class="cbmk-wl"' + (C.q ? '' : ' open') + '><summary>From Your Want List</summary><ul class="cbmk-picks">' + wants.slice(0, 60).map(c => '<li><button type="button" data-mk-pickwant="' + esc(c.key) + '"' + (C.picked.size >= 6 ? ' disabled' : '') + '>' + miniCard(c) + '</button></li>').join('') + '</ul></details>' : '') +
      '<h3>Your Post <small>' + picked.length + ' / 6 Cards</small></h3>' +
      (picked.length ? '<ul class="cbmk-picked">' + picked.map(c => '<li>' + miniCard(c) + '<button type="button" class="cbmk-rm" data-mk-unpick="' + esc(c.key) + '" aria-label="Remove ' + esc(c.name) + '">×</button></li>').join('') + '</ul>' : '<p class="cbmk-muted">Pick at least one card.</p>') +
      '<label class="cbmk-note"><span>Note <small>Optional · 140 Characters</small></span><input data-mk-note maxlength="140" value="' + esc(C.note) + '" placeholder="Like: Finishing my Eeveelution binder"></label>' +
      (C.err ? '<p class="cbmk-err" role="alert">' + esc(C.err) + '</p>' : '') +
      '<div class="cbmk-comp-acts"><button type="submit" class="cb-primary"' + (picked.length ? '' : ' disabled') + '>Post</button><button type="button" class="cb-secondary" data-mk="compose-close">Cancel</button></div>' +
      '<p class="cbmk-muted">Cards for cards only. Posts close after 14 days. Never share contact details.</p></form>';
  }
  function drawComp() {
    const box = root.querySelector('[data-mk-comp]');
    if (!box) return;
    const a = document.activeElement, sel = a && box.contains(a) ? (a.matches('[data-mk-cq]') ? '[data-mk-cq]' : a.matches('[data-mk-note]') ? '[data-mk-note]' : null) : null;
    const caret = sel ? a.selectionStart : 0;
    box.innerHTML = composer();
    if (sel) { const el = box.querySelector(sel); if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(caret, caret); } catch (e) { /* */ } } }
  }
  async function getJson(path, body) {
    const r = await fetch(path, body ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) } : { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Something Went Wrong. Try Again.');
    return d;
  }
  let cq = null, cqSeq = 0;
  async function searchAll(q) {
    const seq = ++cqSeq;
    if (q.trim().length < 2) { C.results = null; C.busy = false; return drawComp(); }
    C.busy = true; drawComp();
    try { const d = await getJson('/api/catalog?q=' + encodeURIComponent(q)); if (seq === cqSeq) { C.results = d.cards; C.err = ''; } }
    catch (e) { if (seq === cqSeq) { C.results = []; C.err = e.message; } }
    if (seq === cqSeq) { C.busy = false; drawComp(); }
  }
  function postAction(p) {
    if (p.mine) return '<button type="button" class="cb-secondary" data-mk-close-post="' + esc(p.id) + '">Close Post</button>';
    if (!D.signedIn) return '<a class="cb-secondary" href="/account">Sign In to Offer a Trade</a>';
    if (!D.username) return '<a class="cb-secondary" href="/friends">Pick a Username to Trade</a>';
    const give = p.cards.flatMap(c => c.have).slice(0, 10);
    if (p.tradeWith) return '<a class="' + (give.length ? 'cb-primary' : 'cb-secondary') + '" href="/friends?tab=trades&amp;with=' + encodeURIComponent(p.tradeWith) + (give.length ? '&amp;give=' + encodeURIComponent(give.join(',')) : '') + '">' + (give.length ? 'Offer Your Card' + (p.youHave > 1 ? 's' : '') : 'Offer a Trade') + '</a>';
    if (!D.paid) return '<a class="cb-secondary" href="/cardbits?cb_buy=">Buy Cardbits to Trade</a><small class="cbmk-muted">Trading unlocks after your first Cardbits purchase.</small>';
    if (p.author.friend === 'outgoing') return '<small class="cbmk-muted">Friend request sent.</small>';
    return '<a class="cb-secondary" href="' + esc(p.author.profile) + '">See Profile</a>';
  }
  function wantedView() {
    const words = S.q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = D.posts.filter(p => words.every(w => p.hay.includes(w)));
    if (!D.posts.length) return '<div class="cbmk-empty"><h2>No Posts Yet</h2><p>Be the first to post the cards you’re hunting.</p></div>';
    if (!list.length) return '<div class="cbmk-empty"><h2>No Matching Posts</h2><p>Try another search.</p><button type="button" class="cb-secondary" data-mk="clear-all">Clear Search</button></div>';
    return '<p class="cbmk-count" role="status">' + fmt(list.length) + ' Collector' + (list.length === 1 ? ' Is' : 's Are') + ' Looking</p><ul class="cbmk-posts">' + list.map(p =>
      '<li class="cbmk-post' + (p.mine ? ' is-mine' : '') + (p.youHave ? ' is-have' : '') + '"><header><a class="cbmk-who" href="' + esc(p.author.profile) + '">' + face(p.author, 38) + '<span><b>' + esc(p.author.name) + (p.mine ? ' <i class="cbmk-you">You</i>' : '') + '</b><small>Level ' + fmt(p.author.level) + ' · Posted ' + esc(new Date(p.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + '</small></span></a>' +
      (p.youHave ? '<span class="cbmk-have">You Have ' + (p.youHave === 1 ? 'One' : p.youHave) + '</span>' : '') + '</header>' +
      (p.note ? '<p class="cbmk-pnote">' + esc(p.note) + '</p>' : '') +
      '<ul class="cbmk-pcards">' + p.cards.map(c => '<li class="' + (c.have.length ? 'is-have' : '') + '">' + miniCard(c, '', c.have.length ? '<em>In Your Vault</em>' : '') + '</li>').join('') + '</ul>' +
      '<div class="cbmk-pacts">' + postAction(p) + '</div></li>').join('') + '</ul>';
  }
  function keepUrl() {
    const u = new URL(location.href);
    S.q ? u.searchParams.set('q', S.q) : u.searchParams.delete('q');
    S.tab !== 'cards' ? u.searchParams.set('tab', S.tab) : u.searchParams.delete('tab');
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
    if (!D.signedIn) return '<a class="cb-primary" href="/account">Sign In to Trade</a>';
    if (!D.username) return '<a class="cb-primary" href="/friends">Pick a Username to Trade</a>';
    if (p.tradeWith && c.id) return '<a class="cb-primary" href="/friends?tab=trades&amp;with=' + encodeURIComponent(p.tradeWith) + '&amp;get=' + encodeURIComponent(c.id) + '">Trade for This Card</a>';
    /* Dec 13 2026: every trade (friends too) needs a Cardbits purchase on both sides. */
    if (!D.paid) return '<a class="cb-primary" href="/cardbits?cb_buy=">Buy Cardbits to Start Trading</a><p class="cbmk-sheet-note">Trading unlocks after your first Cardbits purchase.</p>';
    if (p.friend === 'outgoing') return '<p class="cbmk-sheet-note">Friend request sent.</p>';
    if (p.cantTrade) return '<p class="cbmk-sheet-note">' + esc(p.name) + ' can\'t trade right now. Check back later.</p>';
    return '<p class="cbmk-sheet-note">' + esc(p.name) + ' can trade after their first Cardbits purchase.</p>';
  }
  function openSheet(i, from) {
    const c = D.cards[i], p = D.collectors[c.by] || {};
    closeSheet();
    opener = from;
    const back = document.createElement('div');
    back.className = 'cbmk-back';
    back.innerHTML = '<div class="cbmk-sheet" role="dialog" aria-modal="true" aria-labelledby="cbmk-sh" style="--t:#2a3b40">' +
      '<button type="button" class="cbmk-x" data-mk="close" aria-label="Close">×</button>' +
      '<div class="cbmk-sheet-pic">' + (c.image ? '<img src="' + esc(c.image) + '" alt="' + esc(c.name) + '">' : '<span class="cbmk-noimg"></span>') + '</div>' +
      '<div class="cbmk-sheet-t"><h2 id="cbmk-sh">' + esc(c.name) + '</h2>' + val(c.sellBack, 'is-sheet') +
      '<p>' + esc(c.set) + (c.number ? ' · #' + esc(c.number) : '') + '</p><p class="cbmk-tags"><span>' + esc(c.condition) + '</span><span>' + esc(lang(c.language)) + '</span>' + (c.finish && !/^normal$/i.test(c.finish) ? '<span>' + esc(c.finish) + '</span>' : '') + (c.wanted ? '<span class="is-want">On Your Want List</span>' : '') + '</p>' +
      '</div>' +
      /* Dec 13 2026 cleanup (Trevor: "This looks bad"): owner row and actions span the whole sheet under the picture. */
      '<a class="cbmk-sheet-who" href="' + esc(p.profile) + '">' + face(p, 40) + '<span class="cbmk-who-t"><b>' + esc(p.name) + '</b><small>Level ' + fmt(p.level) + ' · ' + fmt(p.count) + (p.count === 1 ? ' Card' : ' Cards') + ' Up for Trade</small></span><span class="cbmk-who-go">See Profile<i aria-hidden="true">›</i></span></a>' +
      '<div class="cbmk-sheet-acts">' + action(c, p) + '<button type="button" class="cb-textlink" data-mk-by="' + c.by + '">More Cards From ' + esc(p.name) + '</button></div>' +
      '<p class="cbmk-sheet-msg" role="status" aria-live="polite"></p></div>';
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
    if (e.target.matches('[data-mk-cq]')) { C.q = e.target.value.slice(0, 80); clearTimeout(cq); cq = setTimeout(() => searchAll(C.q), 300); return; }
    if (e.target.matches('[data-mk-note]')) { C.note = e.target.value.slice(0, 140); return; }
    if (!e.target.matches('[data-mk-q]')) return;
    clearTimeout(typing);
    typing = setTimeout(() => { S.q = e.target.value.slice(0, 60); S.shown = PAGE; keepUrl(); drawBody(); }, 160);
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('[data-mk-sort]')) { S.sort = t.value; S.shown = PAGE; draw(); root.querySelector('[data-mk-sort]')?.focus(); }
    else if (t.matches('[data-mk-set]')) { S.set = t.value; S.shown = PAGE; draw(); root.querySelector('[data-mk-set]')?.focus(); }
  });
  root.addEventListener('submit', async e => {
    if (!e.target.matches('[data-mk-postform]')) return;
    e.preventDefault();
    if (C.posting || !C.picked.size) return;
    C.posting = true; C.err = '';
    try {
      const d = await getJson('/api/binders', { action: 'post-create', keys: [...C.picked.keys()], note: C.note });
      Object.assign(C, { open: false, q: '', results: null, picked: new Map(), note: '', wants: null });
      D = null; await load(); note = 'Posted! Collectors with your cards can offer a trade now.'; draw();
      void d;
    } catch (er) { C.err = er.message; drawComp(); }
    C.posting = false;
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
    const pr = t.closest('[data-mk-pickres]');
    if (pr && C.results) {
      const c = C.results[Number(pr.dataset.mkPickres)];
      if (!c || C.picked.has(c.key)) return;
      if (C.picked.size >= 6) { C.err = 'Up to 6 cards per post.'; return drawComp(); }
      pr.disabled = true;
      try { await getJson('/api/catalog', { action: 'want-add', tcgplayerId: c.tcgplayerId, finish: c.finish }); C.picked.set(c.key, c); C.err = ''; }
      catch (er) { C.err = er.message; }
      return drawComp();
    }
    const pw = t.closest('[data-mk-pickwant]');
    if (pw && C.wants) { const c = C.wants.find(x => x.key === pw.dataset.mkPickwant); if (c && C.picked.size < 6) C.picked.set(c.key, c); return drawComp(); }
    const up = t.closest('[data-mk-unpick]');
    if (up) { C.picked.delete(up.dataset.mkUnpick); return drawComp(); }
    const cp = t.closest('[data-mk-close-post]');
    if (cp) {
      cp.disabled = true;
      try { await getJson('/api/binders', { action: 'post-close', id: cp.dataset.mkClosePost }); D = null; await load(); note = 'Post closed.'; draw(); }
      catch (er) { cp.disabled = false; note = er.message; draw(); }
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
    if (k === 'compose') {
      C.open = true; drawComp(); root.querySelector('[data-mk-cq]')?.focus();
      if (!C.wants) { try { C.wants = (await getJson('/api/catalog?wants=1')).wants; } catch (er) { C.wants = []; } drawComp(); }
      return;
    }
    if (k === 'compose-close') { C.open = false; C.err = ''; drawComp(); root.querySelector('[data-mk="compose"]')?.focus(); return; }
    if (k === 'retry') { err = ''; root.innerHTML = '<p class="cbmk-status" role="status">Loading…</p>'; return load(); }
    if (k === 'filters') { S.filtersOpen = !S.filtersOpen; draw(); refocus('[data-mk="filters"]'); }
    else if (k === 'wanted') { S.wanted = !S.wanted; S.shown = PAGE; keepUrl(); draw(); refocus('[data-mk="wanted"]'); }
    else if (k === 'tradable') { S.tradable = !S.tradable; S.shown = PAGE; draw(); refocus('[data-mk="tradable"]'); }
    else if (k === 'clear') { S.tiers.clear(); S.langs.clear(); S.conds.clear(); S.set = ''; draw(); refocus('[data-mk="filters"]'); }
    else if (k === 'clear-all') { S.tiers.clear(); S.langs.clear(); S.conds.clear(); S.set = ''; S.q = ''; S.wanted = false; S.tradable = false; S.by = null; keepUrl(); draw(); refocus('[data-mk-q]'); }
    else if (k === 'all-collectors') { S.by = null; draw(); }
    else if (k === 'shop-all') { S.shopAll = !S.shopAll; drawShop(); refocus('[data-mk="shop-all"]'); }
    else if (k === 'more') { const n = S.shown; S.shown += PAGE; drawBody(); root.querySelectorAll('[data-mk-card]')[n]?.focus({ preventScroll: true }); }
  });
  load();
})();
