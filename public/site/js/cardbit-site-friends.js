/*
 * Cardbit standalone site: Friends & Trades page (cardbit.com/friends, Dec 1 2026) and the Add Friend / Message /
 * Trade buttons on collector profiles.
 * Tabs: Friends, Requests, Trades, Find Collectors, Settings. Data: GET/POST /api/social and /api/trades.
 * The server enforces every rule (usernames, friends only, blocks, trade hold, card-for-card, atomic swap);
 * this script only draws and asks. Trade screens show each card's current Cardbits sell-back value as a
 * reference (always with the Cardbits logo); profiles never show values.
 */
(() => {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const icons = () => window.CardbitRewardIcons || {};
  const PASS = { plus: 1, pro: 1, ultimate: 1 };
  const TIER = { Mythic: '#FF2BD6', Legendary: '#FFB65C', Epic: '#c77dff', Rare: '#4f8bff', Uncommon: '#3ad29f', Common: '#9aa7b3' };
  const TABS = [['friends', 'Friends'], ['requests', 'Requests'], ['trades', 'Trades'], ['find', 'Find Collectors'], ['settings', 'Settings']];
  const date = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const bits = n => Number(n || 0).toLocaleString('en-US');
  // Each card's current Cardbits sell-back value, as a reference on trade screens (never retail or market).
  // Trevor, Dec 1 2026: keep it to Cardbits amounts, always with the Cardbits logo by the number.
  const BITS_ICON = document.currentScript?.dataset.bits || '';
  const cb = (n, cls = '') => '<span class="cbfr-bits' + (cls ? ' ' + cls : '') + '">' + (BITS_ICON ? '<img src="' + esc(BITS_ICON) + '" alt="Cardbits" width="14" height="14">' : '') + '<b>' + (n == null ? '—' : bits(n)) + '</b></span>';
  const total = list => list.reduce((n, c) => n + (c.sellBack || 0), 0);
  // What the trade does to your sell-back value: get minus give.
  const delta = (give, get, short) => {
    const d = get - give;
    if (!give && !get) return '';
    if (short) return '<p class="cbfr-delta ' + (d > 0 ? 'is-up' : d < 0 ? 'is-down' : 'is-even') + '">Your Sell-Back Value ' + (d === 0 ? 'Stays the Same' : (d > 0 ? '+' : '−') + ' ' + cb(Math.abs(d))) + '</p>';
    if (d === 0) return '<p class="cbfr-delta is-even">Even trade: your Cardbits sell-back value stays the same.</p>';
    return '<p class="cbfr-delta ' + (d > 0 ? 'is-up' : 'is-down') + '">This trade ' + (d > 0 ? 'raises' : 'lowers') + ' your Cardbits sell-back value by ' + cb(Math.abs(d)) + '</p>';
  };
  const SB_NOTE = 'Cardbits amounts show what Cardbit would pay for each card today if sold back. They’re for reference and change with the market.';
  const when = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const initials = n => (/^Collector /.test(n || '') ? n.slice(-2) : String(n || '?').slice(0, 2).toUpperCase());

  async function api(path, body) {
    const r = await fetch(path, body
      ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }
      : { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || 'Something Went Wrong. Try Again.'); e.code = d.code; e.data = d; e.status = r.status; throw e; }
    return d;
  }
  function face(p, size = 44) {
    const url = p.iconId && icons()[p.iconId];
    const st = ' style="background:' + esc(p.bg || '#4057F5') + ';color:' + esc(p.fg || '#FAF8F3') + ';width:' + size + 'px;height:' + size + 'px"';
    const f = url ? '<img class="cbfr-av" alt="" width="' + size + '" height="' + size + '"' + st + ' src="' + esc(url) + '">' : '<span class="cbfr-av"' + st + '>' + esc(initials(p.name)) + '</span>';
    return window.CardbitPass && window.CardbitPass.wrap ? window.CardbitPass.wrap(f, p.ring || (PASS[p.tier] ? p.tier : null), true, p.noScarf) : f;
  }
  function card(c, opts = {}) {
    const color = TIER[c.tier] || '#2a3b40';
    const img = c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async">' : '<span class="cbfr-noimg" aria-hidden="true"></span>';
    const sel = opts.selectable;
    const disabled = sel && !c.tradable;
    const tag = disabled ? '<span class="cbfr-hold">Trade Hold · ' + esc(date(c.holdUntil)) + '</span>' : c.available === false ? '<span class="cbfr-hold">No Longer Available</span>' : '';
    const inner = img + '<span class="cbfr-card-t">' + (c.tier ? '<i style="--t:' + color + '">' + esc(c.tier) + '</i>' : '') + '<b>' + esc(c.name) + '</b><small>' + esc(c.set || '') + (c.number ? ' · #' + esc(c.number) : '') + '</small>' +
      (c.condition ? '<em>' + esc(c.condition) + '</em>' : '') + cb(c.sellBack, 'is-card') + tag + '</span>';
    if (!sel) return '<li class="cbfr-card" style="--t:' + color + '">' + inner + '</li>';
    return '<li class="cbfr-card' + (opts.picked ? ' is-picked' : '') + '" style="--t:' + color + '"><button type="button" data-pick="' + esc(opts.side) + ':' + esc(c.id) + '" aria-pressed="' + !!opts.picked + '"' + (disabled ? ' disabled' : '') +
      ' aria-label="' + esc(c.name + (c.condition ? ', ' + c.condition : '') + (disabled ? ', on trade hold' : '')) + '">' + inner + '<span class="cbfr-check" aria-hidden="true"></span></button></li>';
  }

  // ---------- Friends & Trades page ----------
  const root = document.querySelector('[data-friends]');
  let S = null, T = null, B = null; // social state, trades, open builder
  let tab = new URLSearchParams(location.search).get('tab') || 'friends';
  let picked = { give: new Set(), get: new Set() }, filter = { give: '', get: '' }, confirmOpen = false, msg = '', err = '', busy = false;
  if (!TABS.some(([k]) => k === tab)) tab = 'friends';

  function setTab(t, push = true) {
    tab = t; msg = ''; err = '';
    if (push) { const u = new URL(location.href); u.searchParams.set('tab', t); if (t !== 'trades') u.searchParams.delete('with'); history.replaceState(null, '', u); }
    if (t === 'trades' && !T) loadTrades(); else draw();
  }
  function status(text, isErr) { msg = isErr ? '' : text; err = isErr ? text : ''; draw(); }

  function unameForm(first) {
    // Usernames are permanent once picked (Trevor, Dec 1 2026); changes go through support.
    if (!first && S.me.username) return '<div class="cbfr-uname is-set"><b>Your Username</b><p class="cbfr-uname-v">' + esc(S.me.username) + '</p><small>Usernames are permanent. To request a change, email <a href="mailto:support@cardbit.com">Support@cardbit.com</a>.</small></div>';
    return '<form class="cbfr-uname" data-uname><label for="cbfr-uname"><b>' + (first ? 'Pick Your Username' : 'Change Username') + '</b><small>3–16 letters, numbers or underscores, starting with a letter. It shows in chat, Live Pulls, the Leaderboard, your profile and trades. ' +
      'Choose carefully: usernames are permanent.' + '</small></label>' +
      '<div><input id="cbfr-uname" name="username" minlength="3" maxlength="16" autocomplete="off" spellcheck="false" value="' + esc(S.me.username || '') + '" placeholder="Username" required' + (S.me.locked ? ' disabled' : '') + '>' +
      '<button class="cb-primary" type="submit"' + (S.me.locked ? ' disabled' : '') + '>Save</button></div><p class="cbfr-hint" data-uname-hint aria-live="polite"></p>' +
      (S.me.locked ? '<p class="cbfr-err">Cardbit staff reset your username. Contact Support@cardbit.com to pick a new one.</p>' : '') + '</form>';
  }

  function friendRow(f) {
    return '<li class="cbfr-person">' + face(f) + '<div class="cbfr-who"><b>' + esc(f.name) + '</b><small>' + (f.online ? '<i class="cbfr-dot"></i>Online' : 'Level ' + esc(f.level)) + ' · Friends Since ' + esc(date(f.since)) + '</small></div>' +
      '<div class="cbfr-acts"><button type="button" class="cb-primary" data-dm="' + esc(f.id) + '">Message' + (f.unread ? ' <b class="cbfr-pill">' + f.unread + '</b>' : '') + '</button>' +
      (S.trades.on ? '<button type="button" class="cb-secondary" data-trade-with="' + esc(f.id) + '">Trade</button>' : '') +
      (f.profile ? '<a class="cb-secondary" href="' + esc(f.profile) + '">Profile</a>' : '') +
      '<details class="cbfr-more"><summary aria-label="More for ' + esc(f.name) + '">•••</summary><div><button type="button" data-remove="' + esc(f.id) + '">Remove Friend</button><button type="button" data-block-friend="' + esc(f.id) + '">Block</button></div></details></div></li>';
  }

  function friendsTab() {
    const fr = S.friends.friends;
    if (!fr.length) return '<div class="cbfr-empty"><h2>No Friends Yet</h2><p>Add collectors you meet in chat, or find them by username.</p><button type="button" class="cb-primary" data-tab="find">Find Collectors</button></div>';
    const on = fr.filter(f => f.online).length;
    return '<p class="cbfr-sub">' + fr.length + ' Friend' + (fr.length === 1 ? '' : 's') + (on ? ' · <i class="cbfr-dot"></i>' + on + ' Online' : '') + '</p><ul class="cbfr-people">' + fr.map(friendRow).join('') + '</ul>';
  }
  function requestsTab() {
    const inc = S.friends.incoming, out = S.friends.outgoing;
    const row = (p, acts) => '<li class="cbfr-person">' + face(p) + '<div class="cbfr-who"><b>' + esc(p.name) + '</b><small>Level ' + esc(p.level) + ' · ' + esc(date(p.since)) + '</small></div><div class="cbfr-acts">' + acts + (p.profile ? '<a class="cb-secondary" href="' + esc(p.profile) + '">Profile</a>' : '') + '</div></li>';
    return '<h2>Friend Requests</h2>' + (inc.length ? '<ul class="cbfr-people">' + inc.map(p => row(p, '<button type="button" class="cb-primary" data-accept="' + esc(p.id) + '">Accept</button><button type="button" class="cb-secondary" data-decline="' + esc(p.id) + '">Decline</button>')).join('') + '</ul>' : '<p class="cbfr-muted">No requests right now.</p>') +
      '<h2>Sent Requests</h2>' + (out.length ? '<ul class="cbfr-people">' + out.map(p => row(p, '<button type="button" class="cb-secondary" data-cancel="' + esc(p.id) + '">Cancel</button>')).join('') + '</ul>' : '<p class="cbfr-muted">No requests waiting.</p>');
  }
  function findTab() {
    const sug = S.suggestions || [];
    return '<form class="cbfr-search" data-search><label for="cbfr-q"><b>Add by Username</b><small>Usernames are exact. Capitals and underscores don’t matter.</small></label><div><input id="cbfr-q" name="q" maxlength="20" autocomplete="off" spellcheck="false" placeholder="Username" required><button class="cb-primary" type="submit">Send Request</button></div></form>' +
      '<h2>Collectors to Add</h2>' + (sug.length
        ? '<ul class="cbfr-grid">' + sug.map(p => '<li class="cbfr-sug">' + face(p, 56) + '<b>' + esc(p.name) + '</b><small>Level ' + esc(p.level) + ' · ' + esc(p.why) + '</small><div><button type="button" class="cb-primary" data-add-profile="' + esc(p.slug) + '">Add Friend</button><a class="cb-secondary" href="' + esc(p.profile) + '">Profile</a></div></li>').join('') + '</ul>'
        : '<p class="cbfr-muted">No suggestions right now. Hop into chat to meet collectors.</p>');
  }
  function settingsTab() {
    const sw = (key, on, label, sub) => '<label class="cbfr-switch"><span><b>' + label + '</b><small>' + sub + '</small></span><input type="checkbox" data-setting="' + key + '"' + (on ? ' checked' : '') + '><i aria-hidden="true"></i></label>';
    const bl = S.friends.blocked;
    return unameForm(false) +
      '<h2>Privacy</h2><div class="cbfr-switches">' +
      sw('profilePublic', S.me.profilePublic, 'Public Profile', 'Anyone can see your profile from chat, Live Pulls and the Leaderboard. Off: only friends can.') +
      sw('vaultPublic', S.me.vaultPublic, 'Show My Vault Cards', 'Your vault cards appear on your profile (never values). Friends always see your cards and their Cardbits sell-back values when building a trade.') +
      sw('friendRequests', S.me.friendRequests, 'Friend Requests', 'Let collectors send you friend requests.') + '</div>' +
      '<p><a class="cb-secondary" href="' + esc(S.me.profile) + '">View My Profile</a></p>' +
      '<h2>Blocked</h2>' + (bl.length ? '<ul class="cbfr-blocked">' + bl.map(b => '<li><span>' + esc(b.name) + '</span><button type="button" class="cb-secondary" data-unblock="' + esc(b.ref) + '">Unblock</button></li>').join('') + '</ul>' : '<p class="cbfr-muted">You haven’t blocked anyone. Blocking hides their chat messages and stops friend requests, messages and trades.</p>');
  }

  // ---------- Trades ----------
  function offer(t) {
    const side = (label, list) => '<div class="cbfr-side"><h4>' + label + ' <small>' + list.length + ' Card' + (list.length === 1 ? '' : 's') + '</small>' + cb(total(list), 'is-total') + '</h4><ul class="cbfr-cards is-small">' + list.map(c => card(c)).join('') + '</ul></div>';
    const acts = t.status === 'pending'
      ? (t.direction === 'received'
        ? '<button type="button" class="cb-primary" data-taccept="' + esc(t.id) + '">Accept Trade</button><button type="button" class="cb-secondary" data-tdecline="' + esc(t.id) + '">Decline</button>'
        : '<button type="button" class="cb-secondary" data-tcancel="' + esc(t.id) + '">Cancel Offer</button>')
      : '';
    const head = t.direction === 'received' ? 'From ' + esc(t.with) : 'To ' + esc(t.with);
    const meta = t.status === 'pending' ? 'Expires ' + esc(when(t.expiresAt)) : esc(t.label) + (t.decidedAt ? ' · ' + esc(when(t.decidedAt)) : '');
    return '<li class="cbfr-offer is-' + esc(t.status) + '"><header><b>' + head + '</b><span class="cbfr-tag">' + meta + '</span></header><div class="cbfr-sides">' + side('You Give', t.youGive) + '<span class="cbfr-swap" aria-hidden="true">⇄</span>' + side('You Get', t.youGet) + '</div>' +
      (t.status === 'pending' ? delta(total(t.youGive), total(t.youGet)) : '') + (acts ? '<div class="cbfr-acts">' + acts + '</div>' : '') + '</li>';
  }
  function tradesTab() {
    if (!S.trades.on) return '<p class="cbfr-muted">Trading is paused right now.</p>';
    if (B) return builder();
    if (!T) return '<p class="cbfr-muted">Loading Trades…</p>';
    const fr = S.friends.friends;
    const start = fr.length
      ? '<form class="cbfr-new" data-newtrade><label for="cbfr-with"><b>Start a Trade</b><small>Card for card with a friend. No Cardbits or money change hands.</small></label><div><select id="cbfr-with">' + fr.map(f => '<option value="' + esc(f.id) + '">' + esc(f.name) + '</option>').join('') + '</select><button class="cb-primary" type="submit">Pick Cards</button></div></form>'
      : '<div class="cbfr-empty"><p>Add a friend to start trading.</p><button type="button" class="cb-primary" data-tab="find">Find Collectors</button></div>';
    const how = '<details class="cbfr-how"><summary>How Trading Works</summary><ul><li>Trades are cards for cards between friends. Nobody can buy, sell or pay for cards with other collectors.</li><li>You confirm by sending an offer. Your friend confirms by accepting. The cards swap vaults instantly and both of you get them at the same moment.</li><li>Newly added cards have a short trade hold before they can be traded.</li><li>Each card shows its current Cardbits sell-back value, with a total for each side, so you can see whether a trade raises or lowers your sell-back value. These amounts are for reference only and change with the market.</li><li>If a card is sold back, shipped or traded before the offer is accepted, the offer can’t complete and nothing moves.</li><li>Offers expire after 3 days. Completed trades are final, except that Cardbit support can reverse a trade for fraud or a mistake.</li></ul></details>';
    const sec = (title, list, empty) => '<h2>' + title + '</h2>' + (list.length ? '<ul class="cbfr-offers">' + list.map(offer).join('') + '</ul>' : '<p class="cbfr-muted">' + empty + '</p>');
    return start + how + sec('Offers for You', T.incoming, 'No offers right now.') + sec('Your Offers', T.outgoing, 'You have no open offers.') + sec('Trade History', T.history, 'No trades yet.');
  }
  function builder() {
    const side = (key, title, list) => {
      const q = filter[key].toLowerCase();
      const shown = list.filter(c => !q || (c.name + ' ' + c.set).toLowerCase().includes(q));
      const ready = list.filter(c => c.tradable).length;
      return '<section class="cbfr-pick"><header><h3>' + title + ' <small>' + picked[key].size + ' / ' + B.maxPerSide + '</small></h3><input type="search" data-filter="' + key + '" value="' + esc(filter[key]) + '" placeholder="Search Cards" aria-label="Search ' + esc(title) + '"></header>' +
        (list.length ? '<p class="cbfr-muted">' + ready + ' of ' + list.length + ' cards can be traded now.</p><ul class="cbfr-cards">' + shown.map(c => card(c, { selectable: true, side: key, picked: picked[key].has(c.id) })).join('') + '</ul>'
          : '<p class="cbfr-muted">' + (key === 'give' ? 'Your vault is empty.' : 'Their vault is empty.') + '</p>') + '</section>';
    };
    const g = picked.give.size, r = picked.get.size;
    const gv = total(B.mine.filter(c => picked.give.has(c.id))), rv = total(B.theirs.filter(c => picked.get.has(c.id)));
    const ok = g > 0 && r > 0;
    const confirm = confirmOpen
      ? '<div class="cbfr-confirm" role="dialog" aria-modal="true" aria-labelledby="cbfr-confirm-h"><div><h3 id="cbfr-confirm-h">Send This Offer?</h3><p>You give <b>' + g + ' card' + (g === 1 ? '' : 's') + '</b> and get <b>' + r + ' card' + (r === 1 ? '' : 's') + '</b> from ' + esc(B.friend.name) + '.</p>' + delta(gv, rv) + '<p>If they accept, the cards swap vaults right away. Trades are cards only: no Cardbits or money change hands.</p>' +
        '<div class="cbfr-acts"><button type="button" class="cb-primary" data-send-offer>Send Offer</button><button type="button" class="cb-secondary" data-confirm-close>Keep Editing</button></div></div></div>'
      : '';
    return '<div class="cbfr-builder"><p class="cbfr-back"><button type="button" class="cb-ghost" data-builder-close>← All Trades</button></p><h2>Trade With ' + esc(B.friend.name) + '</h2>' +
      '<p class="cbfr-muted">Pick at least one card on each side, up to ' + B.maxPerSide + '. New cards have a ' + B.holdHours + '-hour trade hold. ' + SB_NOTE + '</p>' +
      '<div class="cbfr-picks">' + side('give', 'You Give', B.mine) + side('get', 'You Get', B.theirs) + '</div>' +
      '<div class="cbfr-bar"><div class="cbfr-bar-t"><span>You Give <b>' + g + '</b> ' + cb(gv) + ' <i aria-hidden="true">⇄</i> You Get <b>' + r + '</b> ' + cb(rv) + '</span>' + delta(gv, rv, true) + '</div><button type="button" class="cb-primary" data-review' + (ok ? '' : ' disabled') + '>Review Offer</button></div>' + confirm + '</div>';
  }

  function draw() {
    if (!root) return;
    if (!S) return;
    const counts = { friends: S.friends.friends.length, requests: S.friends.incoming.length, trades: S.trades.open };
    const head = '<div class="cbfr-me">' + (S.me.username ? '<span>Signed In As <b>' + esc(S.me.username) + '</b></span><a class="cb-secondary" href="' + esc(S.me.profile) + '">My Profile</a>' : '') + '</div>';
    if (!S.me.username) {
      root.innerHTML = '<p class="cb-kicker">Community</p><h1>Friends &amp; Trades</h1><p class="cbfr-lead">Pick a username to add friends, message them and trade cards.</p>' + note() + unameForm(true);
      return;
    }
    const tabs = '<div class="cbfr-tabs" role="tablist">' + TABS.map(([k, label]) => '<button type="button" role="tab" aria-selected="' + (tab === k) + '" data-tab="' + k + '">' + label + (counts[k] && k !== 'friends' ? ' <b class="cbfr-pill">' + counts[k] + '</b>' : counts[k] ? ' <small>' + counts[k] + '</small>' : '') + '</button>').join('') + '</div>';
    const body = tab === 'friends' ? friendsTab() : tab === 'requests' ? requestsTab() : tab === 'trades' ? tradesTab() : tab === 'find' ? findTab() : settingsTab();
    const focusId = document.activeElement && document.activeElement.id;
    root.innerHTML = '<p class="cb-kicker">Community</p><h1>Friends &amp; Trades</h1>' + head + tabs + note() + '<div class="cbfr-panel" role="tabpanel">' + body + '</div>';
    if (focusId) { const el = document.getElementById(focusId); if (el) { el.focus(); if (el.setSelectionRange && el.value) el.setSelectionRange(el.value.length, el.value.length); } }
  }
  const note = () => (err ? '<p class="cbfr-err" role="alert">' + esc(err) + '</p>' : msg ? '<p class="cbfr-ok" role="status">' + esc(msg) + '</p>' : '');

  async function loadSocial() {
    try { S = await api('/api/social'); draw(); }
    catch (e) {
      if (!root) return;
      root.innerHTML = '<p class="cb-kicker">Community</p><h1>Friends &amp; Trades</h1>' + (e.status === 401
        ? '<p>Sign In to add friends, chat and trade cards.</p><p><a class="cb-primary" href="/sign-in?return_to=/friends">Sign In</a></p>'
        : '<p class="cbfr-err" role="alert">' + esc(e.message) + '</p>' + (e.code === 'age' ? '<p><a class="cb-secondary" href="/rewards">Go to Rewards</a></p>' : e.code === 'paused' ? '<p><a class="cb-secondary" href="/account/limits">Limits &amp; Breaks</a></p>' : ''));
    }
  }
  async function loadTrades() {
    try { T = await api('/api/trades'); } catch (e) { err = e.message; T = { incoming: [], outgoing: [], history: [] }; }
    draw();
  }
  async function openBuilder(id) {
    tab = 'trades'; picked = { give: new Set(), get: new Set() }; filter = { give: '', get: '' }; confirmOpen = false; msg = ''; err = '';
    const u = new URL(location.href); u.searchParams.set('tab', 'trades'); u.searchParams.set('with', id); history.replaceState(null, '', u);
    root.querySelector('.cbfr-panel') && (root.querySelector('.cbfr-panel').innerHTML = '<p class="cbfr-muted">Loading Cards…</p>');
    try { B = await api('/api/trades?with=' + encodeURIComponent(id)); } catch (e) { B = null; err = e.message; if (!T) await loadTrades(); }
    draw();
  }
  function closeBuilder() { B = null; confirmOpen = false; const u = new URL(location.href); u.searchParams.delete('with'); history.replaceState(null, '', u); if (!T) loadTrades(); else draw(); }

  async function act(body, okText, path = '/api/social') {
    if (busy) return null;
    busy = true;
    try {
      const d = await api(path, body);
      if (path === '/api/social' && d.friends) S = d;
      if (path === '/api/trades' && d.incoming) T = { incoming: d.incoming, outgoing: d.outgoing, history: d.history };
      msg = okText || ''; err = '';
      return d;
    } catch (e) {
      err = e.message; msg = '';
      if (path === '/api/trades' && e.data && e.data.incoming) T = { incoming: e.data.incoming, outgoing: e.data.outgoing, history: e.data.history };
      return null;
    } finally { busy = false; draw(); }
  }
  const messageFriend = id => {
    if (window.CardbitChat && window.CardbitChat.openDm) window.CardbitChat.openDm(id);
    else status('Chat is loading. Try again in a moment.', true);
  };

  if (root) {
    let hintTimer = 0;
    root.addEventListener('input', e => {
      const f = e.target.closest('[data-filter]');
      if (f) { filter[f.dataset.filter] = f.value; const pos = f.selectionStart; draw(); const n = root.querySelector('[data-filter="' + f.dataset.filter + '"]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } return; }
      if (e.target.id === 'cbfr-uname') {
        clearTimeout(hintTimer);
        const v = e.target.value.trim();
        hintTimer = setTimeout(async () => {
          const h = root.querySelector('[data-uname-hint]');
          if (!h || v.length < 3 || v === S.me.username) { if (h) { h.textContent = ''; h.className = 'cbfr-hint'; } return; }
          try { const r = await api('/api/social', { action: 'check', username: v }); h.textContent = r.message; h.className = 'cbfr-hint ' + (r.ok ? 'is-ok' : 'is-bad'); } catch (_) { /* typing */ }
        }, 400);
      }
    });
    root.addEventListener('change', async e => {
      const s = e.target.closest('[data-setting]');
      if (s) await act({ action: 'settings', [s.dataset.setting]: s.checked }, 'Saved.');
    });
    root.addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target;
      if (f.matches('[data-uname]')) { const v = f.querySelector('input').value.trim(); if (await act({ action: 'username', username: v }, 'Saved. You’re ' + v + ' now.')) { if (tab === 'settings') return; } return; }
      if (f.matches('[data-search]')) {
        const v = f.querySelector('input').value.trim();
        const d = await act({ action: 'request', username: v });
        if (d) status(d.status === 'friends' ? 'You’re friends now!' : 'Friend request sent to ' + v + '.');
        return;
      }
      if (f.matches('[data-newtrade]')) return openBuilder(f.querySelector('select').value);
    });
    root.addEventListener('click', async e => {
      const t = e.target;
      const tb = t.closest('[data-tab]'); if (tb) { B = null; return setTab(tb.dataset.tab); }
      const dmb = t.closest('[data-dm]'); if (dmb) return messageFriend(dmb.dataset.dm);
      const tw = t.closest('[data-trade-with]'); if (tw) return openBuilder(tw.dataset.tradeWith);
      const map = [['data-accept', 'accept', 'You’re friends now!'], ['data-decline', 'decline', 'Request declined.'], ['data-cancel', 'cancel', 'Request canceled.'], ['data-remove', 'remove', 'Friend removed.']];
      for (const [attr, action, ok] of map) { const b = t.closest('[' + attr + ']'); if (b) return act({ action, id: b.getAttribute(attr) }, ok); }
      const bf = t.closest('[data-block-friend]'); if (bf) return act({ action: 'block', friendId: bf.dataset.blockFriend }, 'Blocked. They can’t message you, send requests or trade with you.');
      const ub = t.closest('[data-unblock]'); if (ub) return act({ action: 'unblock', ref: ub.dataset.unblock }, 'Unblocked.');
      const ap = t.closest('[data-add-profile]'); if (ap) { const d = await act({ action: 'request', profile: ap.dataset.addProfile }); if (d) status(d.status === 'friends' ? 'You’re friends now!' : 'Friend request sent.'); return; }
      const pk = t.closest('[data-pick]');
      if (pk && B) {
        const [side, id] = pk.dataset.pick.split(':');
        const set = picked[side];
        if (set.has(id)) set.delete(id); else if (set.size < B.maxPerSide) set.add(id); else { err = 'Up to ' + B.maxPerSide + ' cards on each side.'; }
        const y = scrollY; draw(); scrollTo(0, y);
        const again = root.querySelector('[data-pick="' + side + ':' + id + '"]'); if (again) again.focus({ preventScroll: true });
        return;
      }
      if (t.closest('[data-builder-close]')) return closeBuilder();
      if (t.closest('[data-review]')) { confirmOpen = true; draw(); const b = root.querySelector('[data-send-offer]'); if (b) b.focus(); return; }
      if (t.closest('[data-confirm-close]')) { confirmOpen = false; return draw(); }
      if (t.closest('[data-send-offer]') && B) {
        const d = await act({ action: 'propose', friendId: B.friend.id, give: [...picked.give], get: [...picked.get], requestId: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, '') }, 'Offer sent to ' + B.friend.name + '.', '/api/trades');
        if (d) { B = null; confirmOpen = false; const u = new URL(location.href); u.searchParams.delete('with'); history.replaceState(null, '', u); S.trades.open = T ? T.incoming.length : S.trades.open; draw(); }
        else { confirmOpen = false; draw(); }
        return;
      }
      const ta = t.closest('[data-taccept]'); if (ta) { if (await act({ action: 'accept', id: ta.dataset.taccept }, 'Trade complete! The cards are in your vault.', '/api/trades')) { S.trades.open = T.incoming.length; draw(); } return; }
      const td = t.closest('[data-tdecline]'); if (td) { if (await act({ action: 'decline', id: td.dataset.tdecline }, 'Offer declined.', '/api/trades')) { S.trades.open = T.incoming.length; draw(); } return; }
      const tc = t.closest('[data-tcancel]'); if (tc) return act({ action: 'cancel', id: tc.dataset.tcancel }, 'Offer canceled.', '/api/trades');
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && confirmOpen) { confirmOpen = false; draw(); } });
    (async () => {
      await loadSocial();
      const w = new URLSearchParams(location.search).get('with');
      if (S && S.me.username && tab === 'trades') { if (w) await openBuilder(w); else await loadTrades(); }
    })();
    // Keep online dots, unread counts and requests fresh while the page is open.
    setInterval(() => { if (!document.hidden && S && !B && !busy && !root.contains(document.activeElement)) loadSocial(); }, 30000);
  }

  // ---------- Collector profile buttons (Add Friend / Message / Trade) ----------
  const prof = document.querySelector('[data-profile-social]');
  if (prof) {
    prof.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b) return;
      const out = prof.querySelector('[data-social-status]');
      const say = (t, bad) => { if (out) { out.textContent = t; out.classList.toggle('is-bad', !!bad); } };
      try {
        if (b.dataset.add) { b.disabled = true; const d = await api('/api/social', { action: 'request', profile: b.dataset.add }); say(d.status === 'friends' ? 'You’re friends now!' : 'Friend request sent.'); b.textContent = d.status === 'friends' ? 'Friends' : 'Request Sent'; }
        else if (b.dataset.accept) { b.disabled = true; await api('/api/social', { action: 'accept', id: b.dataset.accept }); say('You’re friends now!'); setTimeout(() => location.reload(), 600); }
        else if (b.dataset.dm) { if (window.CardbitChat) window.CardbitChat.openDm(b.dataset.dm); }
        else if (b.dataset.block) { b.disabled = true; await api('/api/social', { action: 'block', profile: b.dataset.block }); location.href = '/friends?tab=settings'; }
      } catch (err) { b.disabled = false; say(err.message, true); }
    });
  }
})();
