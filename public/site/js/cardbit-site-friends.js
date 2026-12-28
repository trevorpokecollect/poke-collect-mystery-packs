/*
 * Cardbit standalone site: Friends & Trades page (cardbit.com/friends, Dec 1 2026) and the Add Friend / Message /
 * Trade buttons on collector profiles.
 * Tabs: Friends, Requests, Trades, Binders, Matches, Find Collectors, Settings (Binders + Matches: Dec 12 2026). Data: GET/POST /api/social and /api/trades.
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
  const TABS = [['friends', 'Friends'], ['requests', 'Requests'], ['trades', 'Trades'], ['binders', 'Binders'], ['matches', 'Matches'], ['find', 'Find Collectors'], ['settings', 'Settings']];
  const BINDERS_ON = document.currentScript?.dataset.binders !== 'off';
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
  // Fair Trade Check (Trevor, Dec 13 2026): a plain About Even / A Bit Uneven / Lopsided read of the two sides' sell-back
  // totals, with a slider-style meter. It never prints an amount; cards with no Sell Back offer are left out of it.
  const fair = (giveList, getList) => {
    const g = total(giveList), r = total(getList);
    if (!giveList.length || !getList.length) return '';
    const unknown = [...giveList, ...getList].some(c => c.sellBack == null);
    if (!g || !r) return '<div class="cbfr-fair is-unknown"><span class="cbfr-fair-t">Fair Trade Check <b>Can’t Tell</b></span><small>Some cards have no Sell Back offer to compare.</small></div>';
    const ratio = Math.min(g, r) / Math.max(g, r);
    const more = g > r ? 'You Give' : 'You Get';
    const [cls, word] = ratio >= 0.85 ? ['is-even', 'About Even'] : ratio >= 0.6 ? ['is-tilt', more + ' a Bit More'] : ['is-lop', 'Lopsided: ' + more + ' Much More'];
    const pos = Math.round(100 * r / (g + r));
    return '<div class="cbfr-fair ' + cls + '" role="img" aria-label="Fair Trade Check: ' + esc(word) + '"><span class="cbfr-fair-t">Fair Trade Check <b>' + esc(word) + '</b></span>' +
      '<span class="cbfr-fair-m" aria-hidden="true"><i style="left:' + pos + '%"></i></span><span class="cbfr-fair-l" aria-hidden="true"><small>You Give More</small><small>Even</small><small>You Get More</small></span>' +
      (unknown ? '<small class="cbfr-fair-n">Some cards have no Sell Back offer, so this is a rough read.</small>' : '') + '</div>';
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
  if (!TABS.some(([k]) => k === tab) || (!BINDERS_ON && (tab === 'binders' || tab === 'matches'))) tab = 'friends';
  let BS = { q: new URLSearchParams(location.search).get('q') || '', res: null, busy: false }, bsel = null, BD = null, M = null, edit = null, adding = false, addPicked = new Set(), addFilter = '', newOpen = false, delArm = false; // binders + matches

  function setTab(t, push = true) {
    tab = t; msg = ''; err = '';
    if (push) { const u = new URL(location.href); u.searchParams.set('tab', t); if (t !== 'trades') u.searchParams.delete('with'); history.replaceState(null, '', u); }
    if (t !== 'binders') { edit = null; adding = false; }
    if (t === 'trades' && !T) loadTrades(); else if (t === 'binders' && !BD) loadBinders(); else if (t === 'matches') loadMatches(); else draw();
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

  const GIFT_ICON = '<svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4.5" rx="1"/><path d="M5 12.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7.5M12 8v13"/><path d="M12 8C10.5 4.5 6.5 4 6.5 6.3S10 8 12 8c2 0 5.5-.4 5.5-1.7S13.5 4.5 12 8z"/></svg>';
  function friendRow(f) {
    return '<li class="cbfr-person">' + face(f) + '<div class="cbfr-who"><b>' + esc(f.name) + '</b><small>' + (f.online ? '<i class="cbfr-dot"></i>Online' : 'Level ' + esc(f.level)) + ' · Friends Since ' + esc(date(f.since)) + '</small></div>' +
      // Gift Packs live here (Trevor, Dec 13 2026: off the pack pages, "an icon next to the friend").
      '<a class="cbfr-gift" href="/gift-packs?to=' + encodeURIComponent(f.id) + '" aria-label="Gift a Pack to ' + esc(f.name) + '" title="Gift a Pack">' + GIFT_ICON + '</a>' +
      '<div class="cbfr-acts"><button type="button" class="cb-primary" data-dm="' + esc(f.id) + '">Message' + (f.unread ? ' <b class="cbfr-pill">' + f.unread + '</b>' : '') + '</button>' +
      (S.trades.on ? '<button type="button" class="cb-secondary" data-trade-with="' + esc(f.id) + '">Trade</button>' : '') +
      (f.profile ? '<a class="cb-secondary" href="' + esc(f.profile) + '">Profile</a>' : '') +
      '<details class="cbfr-more"><summary aria-label="More for ' + esc(f.name) + '">•••</summary><div><button type="button" data-remove="' + esc(f.id) + '">Remove Friend</button><button type="button" data-block-friend="' + esc(f.id) + '">Block</button></div></details></div></li>';
  }

  function friendsTab() {
    const fr = S.friends.friends;
    if (!fr.length) return '<div class="cbfr-empty"><h2>No Friends Yet</h2><p>Add collectors you meet in chat, or find them by username.</p><button type="button" class="cb-primary" data-tab="find">Find Collectors</button></div>';
    const on = fr.filter(f => f.online).length;
    return '<div class="cbfr-subrow"><p class="cbfr-sub">' + fr.length + ' Friend' + (fr.length === 1 ? '' : 's') + (on ? ' · <i class="cbfr-dot"></i>' + on + ' Online' : '') + '</p><a class="cbfr-giftlink" href="/gift-packs">' + GIFT_ICON + 'Gift a Pack</a></div><ul class="cbfr-people">' + fr.map(friendRow).join('') + '</ul>';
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
    const counterBtn = t.handle ? '<button type="button" class="cb-secondary" data-tcounter="' + esc(t.id) + '">Counter</button>' : '';
    const acts = t.status === 'pending'
      ? (t.direction === 'received'
        ? '<button type="button" class="cb-primary" data-taccept="' + esc(t.id) + '">Accept Trade</button>' + counterBtn + '<button type="button" class="cb-secondary" data-tdecline="' + esc(t.id) + '">Decline</button>'
        : '<button type="button" class="cb-secondary" data-tcancel="' + esc(t.id) + '">Cancel Offer</button>')
      : t.status === 'review' ? '<button type="button" class="cb-secondary" data-tcancel="' + esc(t.id) + '">Cancel Trade</button>' : '';
    const ch = CH[t.thread];
    const chatBtn = '<button type="button" class="cb-ghost cbfr-chat-b" data-tchat="' + esc(t.thread) + '" aria-expanded="' + !!(ch && ch.open) + '">' + (ch && ch.open ? 'Hide Messages' : 'Messages' + (t.messages ? ' (' + t.messages + ')' : '')) + (t.unread ? '<span class="cbfr-pip">' + t.unread + '</span>' : '') + '</button>';
    const head = (t.counter ? '<i class="cbfr-ctr">Counter-Offer</i> ' : '') + (t.direction === 'received' ? 'From ' + esc(t.with) : 'To ' + esc(t.with));
    const meta = t.status === 'pending' ? 'Expires ' + esc(when(t.expiresAt)) : esc(t.label) + (t.decidedAt && t.status !== 'review' ? ' · ' + esc(when(t.decidedAt)) : '');
    return '<li class="cbfr-offer is-' + esc(t.status) + '"><header><b>' + head + '</b><span class="cbfr-tag">' + meta + '</span></header><div class="cbfr-sides">' + side('You Give', t.youGive) + '<span class="cbfr-swap" aria-hidden="true">⇄</span>' + side('You Get', t.youGet) + '</div>' +
      (t.status === 'pending' ? fair(t.youGive, t.youGet) + delta(total(t.youGive), total(t.youGet)) : t.status === 'review' ? '<p class="cbfr-checking"><b>Cardbit Is Checking This Trade.</b> We check some trades before the cards move. Your cards stay in your vault, and we’ll let you know when it’s done.</p>' : '') + '<div class="cbfr-acts">' + acts + chatBtn + '</div>' + (ch && ch.open ? chatBox(t.thread) : '') + '</li>';
  }
  // ---------- Trade chat (Dec 13 2026) ----------
  const CH = {}; // thread id -> { open, data, err, draft }
  function chatBox(id) {
    const ch = CH[id];
    const d = ch.data;
    const list = !d ? '<p class="cbfr-muted">Loading Messages…</p>' : d.messages.length
      ? '<ol class="cbfr-msgs">' + d.messages.map(m => '<li class="' + (m.mine ? 'is-mine' : '') + '"><p>' + esc(m.body) + '</p><small>' + esc(when(m.createdAt)) + (m.mine ? '' : ' · <button type="button" class="cbfr-link" data-treport="' + esc(m.id) + '">Report</button>') + '</small></li>').join('') + '</ol>'
      : '<p class="cbfr-muted">No messages yet. Say hi, or explain your counter.</p>';
    const form = d && d.canWrite
      ? '<form class="cbfr-msgf" data-tmsg="' + esc(id) + '"><label class="cb-sr" for="cbfr-m-' + esc(id) + '">Message ' + esc(d.with) + '</label><input id="cbfr-m-' + esc(id) + '" maxlength="280" autocomplete="off" placeholder="Message ' + esc(d.with) + '" value="' + esc(ch.draft || '') + '" data-tdraft="' + esc(id) + '"><button class="cb-primary" type="submit">Send</button></form>'
      : d ? '<p class="cbfr-muted">This trade chat has closed.</p>' : '';
    return '<div class="cbfr-chat" aria-live="polite">' + (ch.err ? '<p class="cbfr-err" role="alert">' + esc(ch.err) + '</p>' : '') + list + form + '<p class="cbfr-muted cbfr-chat-n">Cards only: never share contact details or arrange payments. Report anything off.</p></div>';
  }
  async function loadChat(id) {
    const ch = CH[id] || (CH[id] = { open: true });
    try { ch.data = await api('/api/trades?thread=' + encodeURIComponent(id)); ch.err = ''; } catch (e) { ch.err = e.message; }
    if (T) for (const l of [T.incoming, T.outgoing, T.history]) for (const t of l) if (t.thread === id) t.unread = 0;
    draw();
  }
  function tradesTab() {
    if (!S.trades.on) return '<p class="cbfr-muted">Trading is paused right now.</p>';
    if (B) return builder();
    if (!T) return '<p class="cbfr-muted">Loading Trades…</p>';
    const fr = S.friends.friends;
    const start = fr.length
      ? '<form class="cbfr-new" data-newtrade><label for="cbfr-with"><b>Start a Trade</b><small>Card for card with a friend. No Cardbits or money change hands.</small></label><div><select id="cbfr-with">' + fr.map(f => '<option value="' + esc(f.id) + '">' + esc(f.name) + '</option>').join('') + '</select><button class="cb-primary" type="submit">Pick Cards</button></div></form>'
      : '<div class="cbfr-empty"><p>Add a friend to start trading.</p><button type="button" class="cb-primary" data-tab="find">Find Collectors</button></div>';
    const how = '<details class="cbfr-how"><summary>How Trading Works</summary><ul><li>Trades are cards for cards between friends. Nobody can buy, sell or pay for cards with other collectors.</li><li>You confirm by sending an offer. Your friend confirms by accepting. The cards swap vaults instantly and both of you get them at the same moment.</li><li>Trading unlocks after your first top-up, for you and your friend.</li><li>Each card shows its current Cardbits sell-back value, with a total for each side, so you can see whether a trade raises or lowers your sell-back value. These amounts are for reference only and change with the market.</li><li>If a card is sold back, shipped or traded before the offer is accepted, the offer can’t complete and nothing moves.</li><li>Cardbit checks some trades before the cards move. If yours is one of them, we’ll let you know when it’s done.</li><li>Offers expire after 3 days. Completed trades are final, except that Cardbit support can reverse a trade for fraud or a mistake.</li></ul></details>';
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
    const giveL = B.mine.filter(c => picked.give.has(c.id)), getL = B.theirs.filter(c => picked.get.has(c.id));
    const ctr = !!B.counterOf;
    const confirm = confirmOpen
      ? '<div class="cbfr-confirm" role="dialog" aria-modal="true" aria-labelledby="cbfr-confirm-h"><div><h3 id="cbfr-confirm-h">' + (ctr ? 'Send This Counter-Offer?' : 'Send This Offer?') + '</h3><p>You give <b>' + g + ' card' + (g === 1 ? '' : 's') + '</b> and get <b>' + r + ' card' + (r === 1 ? '' : 's') + '</b> from ' + esc(B.friend.name) + '.</p>' + fair(giveL, getL) + delta(gv, rv) + '<p>' + (ctr ? 'Their offer closes and this one goes to them instead. ' : '') + 'If they accept, the cards swap vaults right away. Trades are cards only: no Cardbits or money change hands.</p>' +
        '<div class="cbfr-acts"><button type="button" class="cb-primary" data-send-offer>' + (ctr ? 'Send Counter-Offer' : 'Send Offer') + '</button><button type="button" class="cb-secondary" data-confirm-close>Keep Editing</button></div></div></div>'
      : '';
    return '<div class="cbfr-builder"><p class="cbfr-back"><button type="button" class="cb-ghost" data-builder-close>← All Trades</button></p><h2>' + (ctr ? 'Counter ' + esc(B.friend.name) + '’s Offer' : 'Trade With ' + esc(B.friend.name)) + '</h2>' +
      (ctr ? '<p class="cbfr-muted">Their offer is filled in. Change the cards on either side, then send it back.</p>' : '') +
      (B.friend.open ? '<p class="cbfr-muted">You can ask for cards in ' + esc(B.friend.name) + '’s Open To Trades binders. Add them as a friend to trade any card.</p>' : '') +
      '<p class="cbfr-muted">Pick at least one card on each side, up to ' + B.maxPerSide + '. ' + (B.holdHours ? 'New cards have a ' + B.holdHours + '-hour trade hold. ' : '') + SB_NOTE + '</p>' +
      '<div class="cbfr-picks">' + side('give', 'You Give', B.mine) + side('get', 'You Get', B.theirs) + '</div>' +
      '<div class="cbfr-bar"><div class="cbfr-bar-t"><span><span class="cbfr-sum">You Give <b>' + g + '</b> ' + (g === 1 ? 'Card' : 'Cards') + ' ' + cb(gv) + '</span><i aria-hidden="true">⇄</i><span class="cbfr-sum">You Get <b>' + r + '</b> ' + (r === 1 ? 'Card' : 'Cards') + ' ' + cb(rv) + '</span></span>' + delta(gv, rv, true) + fair(giveL, getL) + '</div><button type="button" class="cb-primary" data-review' + (ok ? '' : ' disabled') + '>' + (ctr ? 'Review Counter' : 'Review Offer') + '</button></div>' + confirm + '</div>';
  }


  // ---------- Binders + Trade Matches (Trevor, Dec 12 2026) ----------
  // Showcase binders hold cards from your vault (never values). "Open To Trades" binders are matched against other
  // collectors' Want Lists. The server enforces ownership, limits and privacy; trades still go through the builder.
  const THEME_LABEL = { cyan: 'Cyan', mythic: 'Mythic Pink', legendary: 'Legendary Orange', epic: 'Epic Purple', rare: 'Rare Blue', uncommon: 'Uncommon Green' };
  function bcard(c, opts = {}) {
    const color = TIER[c.tier] || '#2a3b40';
    const img = c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async">' : '<span class="cbfr-noimg" aria-hidden="true"></span>';
    const inner = img + '<span class="cbfr-card-t">' + (c.tier ? '<i style="--t:' + color + '">' + esc(c.tier) + '</i>' : '') + '<b>' + esc(c.name) + '</b><small>' + esc(c.set || '') + (c.number ? ' · #' + esc(c.number) : '') + '</small>' +
      (c.condition ? '<em>' + esc(c.condition) + '</em>' : '') + (opts.note ? '<span class="cbfr-hold">' + esc(opts.note) + '</span>' : '') + '</span>';
    if (opts.pick) return '<li class="cbfr-card' + (opts.picked ? ' is-picked' : '') + '" style="--t:' + color + '"><button type="button" data-bpick="' + esc(c.id) + '" aria-pressed="' + !!opts.picked + '" aria-label="' + esc(c.name + (c.condition ? ', ' + c.condition : '')) + '">' + inner + '<span class="cbfr-check" aria-hidden="true"></span></button></li>';
    if (opts.tools) return '<li class="cbfr-card cbbd-edit" style="--t:' + color + '">' + inner + '<span class="cbbd-tools">' +
      '<button type="button" data-bmove="' + esc(c.id) + ':-1" aria-label="Move ' + esc(c.name) + ' Earlier"' + (opts.first ? ' disabled' : '') + '>‹</button>' +
      '<button type="button" data-bremove="' + esc(c.id) + '" aria-label="Remove ' + esc(c.name) + ' From Binder">×</button>' +
      '<button type="button" data-bmove="' + esc(c.id) + ':1" aria-label="Move ' + esc(c.name) + ' Later"' + (opts.last ? ' disabled' : '') + '>›</button></span></li>';
    return '<li class="cbfr-card" style="--t:' + color + '">' + inner + '</li>';
  }
  function binderForm(b) {
    const L = BD.limits;
    const themes = L.themes.map(t => '<label class="cbbd-swatch" data-theme="' + t + '"><input type="radio" name="theme" value="' + t + '"' + ((b ? b.theme : 'cyan') === t ? ' checked' : '') + '><i aria-hidden="true"></i><span class="cb-sr">' + esc(THEME_LABEL[t] || t) + '</span></label>').join('');
    const kind = b ? b.forTrade : false;
    return '<form class="cbbd-form" data-bform="' + (b ? esc(b.id) : 'new') + '">' +
      '<label for="cbbd-title-' + (b ? 'e' : 'n') + '"><b>Binder Name</b></label><input id="cbbd-title-' + (b ? 'e' : 'n') + '" name="title" maxlength="40" required value="' + esc(b ? b.title : '') + '" placeholder="My Best Pulls">' +
      '<fieldset><legend><b>Cover Color</b></legend><div class="cbbd-swatches">' + themes + '</div></fieldset>' +
      '<fieldset><legend><b>Binder Type</b></legend><div class="cbbd-kinds">' +
      '<label><input type="radio" name="kind" value="show"' + (kind ? '' : ' checked') + '><span><b>Showcase</b><small>Show off your cards on your profile.</small></span></label>' +
      '<label><input type="radio" name="kind" value="trade"' + (kind ? ' checked' : '') + '><span><b>Open To Trades</b><small>Collectors who have these cards on their Want List can find them and ask to trade.</small></span></label></div></fieldset>' +
      '<label class="cbfr-switch"><span><b>Show on My Profile</b><small>Off: only you can see this binder, and it isn’t matched for trades.</small></span><input type="checkbox" name="public"' + (!b || b.public ? ' checked' : '') + '><i aria-hidden="true"></i></label>' +
      '<div class="cbfr-acts"><button class="cb-primary" type="submit">' + (b ? 'Save Changes' : 'Create Binder') + '</button>' + (b ? '' : '<button type="button" class="cb-secondary" data-bnew-close>Cancel</button>') + '</div></form>';
  }
  // Binder covers (Trevor, Dec 12 2026: "still a bit confusing... doesn't look great"): each binder shows as a small
  // binder page (its first 9 cards in a 3x3 grid) so the shelf explains itself.
  function binderMini(b) {
    const cards = b.cards.slice(0, 9);
    return '<span class="cbbd-mini" aria-hidden="true">' + Array.from({ length: 9 }, (_, i) => { const c = cards[i]; return c && c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async">' : '<i></i>'; }).join('') + '</span>';
  }
  const binderSteps = '<ol class="cbbd-steps">' +
    '<li><b>1</b><span><strong>Make a Binder</strong>Showcase, or Open To Trades</span></li>' +
    '<li><b>2</b><span><strong>Add Cards</strong>From your vault. They stay in it.</span></li>' +
    '<li><b>3</b><span><strong>Show It Off</strong>On your profile, or share the link</span></li></ol>';
  function bindersTab() {
    if (!BD) return '<p class="cbfr-muted">Loading Binders…</p>';
    if (edit) { const b = BD.binders.find(x => x.id === edit); if (b) return adding ? binderPicker(b) : binderEditor(b); edit = null; }
    const L = BD.limits;
    if (!BD.binders.length) {
      return '<div class="cbbd-hero"><h2>Make Your First Binder</h2><p class="cbfr-muted">Pick your best cards from your vault and show them on your profile. Never any card values.</p>' + binderSteps + '</div>' + binderForm(null);
    }
    const tile = b => '<li data-theme="' + esc(b.theme) + '"><button type="button" class="cbbd-cv" data-bedit="' + esc(b.id) + '">' + binderMini(b) +
      '<span class="cbbd-cv-t"><b>' + esc(b.title) + '</b><small>' + (b.forTrade ? '<i class="cbbd-tag is-trade">Trades</i>' : '<i class="cbbd-tag">Showcase</i>') + b.cards.length + ' Card' + (b.cards.length === 1 ? '' : 's') + (b.public ? '' : ' · Hidden') + '</small></span></button></li>';
    const room = BD.binders.length < L.binders;
    const addTile = room && !newOpen ? '<p><button type="button" class="cbbd-newrow" data-bnew><b aria-hidden="true">+</b> New Binder</button></p>' : '';
    return '<p class="cbfr-lead cbbd-lead">Tap a binder to add cards, arrange or share it.</p>' +
      '<ul class="cbbd-shelf">' + BD.binders.map(tile).join('') + '</ul>' + addTile +
      (newOpen ? '<h2>New Binder</h2>' + binderForm(null) : '') +
      (room ? '' : '<p class="cbfr-muted">You have the most binders (' + L.binders + ').</p>') +
      '<p class="cbfr-muted cbbd-foot">Your binders show on <a href="' + esc(BD.settings.profile) + '">your profile</a>' + (BD.settings.profilePublic ? '' : ' (private: friends only)') + '. <button type="button" class="cb-link" data-tab="matches">See Trade Matches</button></p>';
  }
  function binderEditor(b) {
    const cards = b.cards;
    const n = Math.max(1, Math.ceil(cards.length / 9));
    const pocket = (c, i) => {
      if (!c) return '<li class="cbbd-pocket is-empty" aria-hidden="true"></li>';
      const on = bsel === c.id;
      return '<li class="cbbd-pocket' + (on ? ' is-sel' : '') + '" style="--t:' + (TIER[c.tier] || '#2a3b40') + '"><button type="button" data-bsel="' + esc(c.id) + '" aria-pressed="' + on + '" aria-label="' + esc(c.name + (c.condition ? ', ' + c.condition : '') + ', pocket ' + (i + 1)) + '">' +
        (c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async">' : '<span class="cbfr-noimg" aria-hidden="true"></span>') + '</button></li>';
    };
    let pages = '';
    for (let k = 0; k < n; k++) pages += '<p class="cbbd-pg">Page ' + (k + 1) + '</p><ol class="cbbd-page">' + Array.from({ length: 9 }, (_, j) => pocket(cards[k * 9 + j], k * 9 + j)).join('') + '</ol>';
    const si = cards.findIndex(c => c.id === bsel), sc = cards[si];
    const bar = sc ? '<div class="cbfr-bar cbbd-selbar"><div class="cbfr-bar-t"><span><b>' + esc(sc.name) + '</b></span></div>' +
      '<button type="button" class="cb-secondary" data-bmove="' + esc(sc.id) + ':-1" aria-label="Move Earlier"' + (si === 0 ? ' disabled' : '') + '>‹</button>' +
      '<button type="button" class="cb-secondary" data-bmove="' + esc(sc.id) + ':1" aria-label="Move Later"' + (si === cards.length - 1 ? ' disabled' : '') + '>›</button>' +
      '<button type="button" class="cb-secondary cbbd-rm" data-bremove="' + esc(sc.id) + '">Remove</button><button type="button" class="cb-primary" data-bsel-done>Done</button></div>' : '';
    const del = '<button type="button" class="cb-ghost cbbd-del" data-bdelete="' + esc(b.id) + '">' + (delArm ? 'Tap Again to Delete' : 'Delete Binder') + '</button>';
    return '<div class="cbbd-editor" data-theme="' + esc(b.theme) + '"><p class="cbfr-back"><button type="button" class="cb-ghost" data-bclose>‹ All Binders</button></p>' +
      '<div class="cbbd-ehead"><h2>' + esc(b.title) + '</h2><small>' + (b.forTrade ? '<i class="cbbd-tag is-trade">Open To Trades</i>' : '<i class="cbbd-tag">Showcase</i>') + cards.length + ' / ' + BD.limits.cards + (b.public ? '' : ' · Only You') + '</small></div>' +
      '<div class="cbfr-acts cbbd-eacts"><button type="button" class="cb-primary" data-badd>+ Add Cards</button>' +
      (cards.length && window.CardbitBinders ? '<button type="button" class="cb-secondary" data-bshare-own>Share</button>' : '') +
      '<a class="cb-secondary" href="' + esc(BD.settings.profile) + '?binder=' + encodeURIComponent(b.id) + '">View</a></div>' +
      (cards.length ? '<p class="cbfr-muted cbbd-hint">Tap a card to move or remove it.</p>' + pages
        : '<div class="cbfr-empty"><p>This binder is empty.</p><button type="button" class="cb-primary" data-badd>+ Add Cards From Your Vault</button></div>') +
      '<details class="cbfr-how"><summary>Binder Settings</summary>' + binderForm(b) + del + '<p class="cbfr-muted">Deleting a binder never removes cards from your vault.</p></details>' + bar + '</div>';
  }
  function binderPicker(b) {
    const q = addFilter.toLowerCase();
    const names = new Map(BD.binders.map(x => [x.id, x.title]));
    const list = BD.vault.filter(c => c.binderId !== b.id && (!q || (c.name + ' ' + c.set).toLowerCase().includes(q)));
    const room = BD.limits.cards - b.cards.length;
    return '<div class="cbbd-editor"><p class="cbfr-back"><button type="button" class="cb-ghost" data-bpick-close>← Back to ' + esc(b.title) + '</button></p><h2>Add Cards to ' + esc(b.title) + '</h2>' +
      '<p class="cbfr-muted">Pick cards from your vault. A card can be in one binder at a time; picking one from another binder moves it here. ' + room + ' pocket' + (room === 1 ? '' : 's') + ' left.</p>' +
      '<input type="search" class="cbbd-search" data-bfilter value="' + esc(addFilter) + '" placeholder="Search Your Vault" aria-label="Search Your Vault">' +
      (list.length ? '<ul class="cbfr-cards">' + list.map(c => bcard(c, { pick: true, picked: addPicked.has(c.id), note: c.binderId ? 'In ' + (names.get(c.binderId) || 'Another Binder') : '' })).join('') + '</ul>'
        : '<p class="cbfr-muted">' + (BD.vault.length ? 'No cards match.' : 'Your vault is empty. Open a pack to get cards.') + '</p>') +
      '<div class="cbfr-bar"><div class="cbfr-bar-t"><span><b>' + addPicked.size + '</b> Picked</span></div><button type="button" class="cb-primary" data-badd-go' + (addPicked.size && addPicked.size <= room ? '' : ' disabled') + '>Add ' + (addPicked.size || '') + ' Card' + (addPicked.size === 1 ? '' : 's') + '</button></div></div>';
  }
  function matchesTab() {
    if (!M) return '<p class="cbfr-muted">Finding Trade Matches…</p>';
    const sw = '<label class="cbfr-switch"><span><b>Show My Want List in Trade Matches</b><small>When you have an Open To Trades binder, collectors see which of their cards you want (never your whole list).</small></span><input type="checkbox" data-wants-shared' + (M.wantsShared !== false ? ' checked' : '') + '><i aria-hidden="true"></i></label>';
    // Setup card (Dec 12 2026): the two things that make matches work, checked off when done.
    const step = (done, title, text, act) => '<li class="' + (done ? 'is-done' : '') + '"><b aria-hidden="true">' + (done ? '✓' : '') + '</b><span><strong>' + title + '</strong>' + text + '</span>' + (done ? '' : act) + '</li>';
    const setup = !M.wants || !M.hasTradeBinder ? '<div class="cbbd-setup"><h2>Get Trade Matches</h2><ol>' +
      step(M.wants > 0, 'Save Cards You Want', M.wants ? M.wants + ' on your Want List' : 'Tap Save to Want List on Chase or any card', '<a class="cb-primary" href="/chase">Chase</a>') +
      step(M.hasTradeBinder, 'Open a Binder to Trades', M.hasTradeBinder ? 'Collectors can find your cards' : 'So collectors who want your cards find you', '<button type="button" class="cb-secondary" data-tab="binders">Binders</button>') +
      '</ol><p class="cbfr-muted">Matches show collectors who have cards you want, or want cards you have. Trades are cards for cards between friends.</p></div>' : '';
    // Search every Open To Trades binder (Trevor, Dec 13 2026). Paying customers can trade with anyone they find.
    const find = '<form class="cbbd-find" data-bfind role="search"><input type="search" name="q" value="' + esc(BS.q) + '" placeholder="Search Trade Binders (e.g. Charizard)" aria-label="Search Trade Binders" maxlength="60"><button type="submit" class="cb-primary">Search</button></form>';
    const payNote = M.paid === false ? '<p class="cbfr-muted cbbd-paynote">Trade with any collector, not just friends, after your first top-up. <a href="/checkout/cardbits">Top Up</a></p>' : '';
    const found = BS.busy ? '<p class="cbfr-muted">Searching…</p>' : BS.res ? (BS.res.results.length
      ? '<h2 class="cbbd-fh">' + BS.res.results.length + ' Collector' + (BS.res.results.length === 1 ? '' : 's') + ' With &ldquo;' + esc(BS.res.query) + '&rdquo;</h2><ul class="cbfr-offers">' + BS.res.results.map(r => '<li class="cbfr-offer cbbd-mrow"><header>' + face(r, 40) + '<div class="cbfr-who"><b>' + esc(r.name) + '</b><small>Level ' + esc(r.level) + ' · ' + r.count + ' Up For Trade</small></div></header>' +
          '<ul class="cbfr-cards is-small">' + r.cards.map(c => bcard(c)).join('') + '</ul><div class="cbfr-acts">' +
          (r.tradeWith ? '<button type="button" class="cb-primary" data-match-trade="' + esc(r.tradeWith) + '" data-get="' + esc(r.cards.map(c => c.id).filter(Boolean).slice(0, 1).join(',')) + '" data-give="">Offer a Trade</button>' : '') +
          '<a class="cb-secondary" href="' + esc(r.profile) + '#binders">View Binders</a></div></li>').join('') + '</ul>'
      : '<div class="cbfr-empty"><p>No Open To Trades binders have &ldquo;' + esc(BS.res.query) + '&rdquo; right now.</p></div>') + '<h2 class="cbbd-fh">Your Matches</h2>' : '';
    if (!M.wants && !M.matches.length) return find + payNote + found + setup;
    const side = (label, list) => list.length ? '<div class="cbfr-side"><h4>' + label + ' <small>' + list.length + '</small></h4><ul class="cbfr-cards is-small">' + list.map(c => bcard(c)).join('') + '</ul></div>' : '';
    const row = m => {
      const act = m.tradeWith
        ? '<button type="button" class="cb-primary" data-match-trade="' + esc(m.tradeWith) + '" data-get="' + esc(m.theyHave.map(c => c.id).filter(Boolean).slice(0, 10).join(',')) + '" data-give="' + esc(m.theyWant.map(c => c.id).filter(Boolean).slice(0, 10).join(',')) + '">Offer a Trade</button>'
        : m.friend === 'incoming' && m.friendId ? '<button type="button" class="cb-primary" data-accept="' + esc(m.friendId) + '">Accept Friend Request</button>'
          : m.friend === 'outgoing' ? '<button type="button" class="cb-secondary" disabled>Request Sent</button>'
            : m.canAdd ? '<button type="button" class="cb-primary" data-add-profile="' + esc(m.slug) + '">Add Friend to Trade</button>' : '';
      return '<li class="cbfr-offer cbbd-mrow"><header>' + face(m, 40) + '<div class="cbfr-who"><b>' + esc(m.name) + (m.twoWay ? ' <span class="cbbd-two">Two-Way Match</span>' : '') + '</b><small>Level ' + esc(m.level) + (m.online ? ' · <i class="cbfr-dot"></i>Online' : '') + '</small></div></header>' +
        '<div class="cbfr-sides">' + side('Has From Your Want List', m.theyHave) + side('Wants From Your Vault', m.theyWant) + '</div>' +
        '<div class="cbfr-acts">' + act + '<a class="cb-secondary" href="' + esc(m.profile) + '">View Binders</a></div></li>';
    };
    return find + payNote + found + (setup || '<p class="cbfr-lead">Collectors who have cards you want, or want cards you have. Two-way matches first.</p>') +
      (M.matches.length ? '<ul class="cbfr-offers">' + M.matches.map(row).join('') + '</ul>' : '<div class="cbfr-empty"><p>No matches yet. They show up as collectors open binders to trades.</p></div>') + '<details class="cbfr-how"><summary>Matching Settings</summary>' + sw + '</details>';
  }
  async function loadBinders() {
    try { BD = await api('/api/binders'); } catch (e) { err = e.message; BD = BD || null; }
    draw();
  }
  async function runFind() {
    const u = new URL(location.href); if (BS.q) u.searchParams.set('q', BS.q); else u.searchParams.delete('q'); history.replaceState(null, '', u);
    if (BS.q.length < 2) { BS.res = null; return draw(); }
    BS.busy = true; draw();
    try { BS.res = await api('/api/binders?search=' + encodeURIComponent(BS.q)); } catch (e) { err = e.message; BS.res = null; }
    BS.busy = false; draw();
    root.querySelector('[data-bfind]')?.scrollIntoView({ block: 'start', behavior: 'auto' });
  }
  async function loadMatches() {
    draw();
    try { M = await api('/api/binders?matches=1'); if (!BD) BD = await api('/api/binders'); M.wantsShared = BD.settings.wantsShared; } catch (e) { err = e.message; M = M || { matches: [], wants: 0, hasTradeBinder: true, counts: { people: 0 } }; }
    draw();
  }
  async function bact(body, okText) {
    if (busy) return null;
    busy = true;
    try { const d = await api('/api/binders', body); BD = d; msg = okText || ''; err = ''; return d; }
    catch (e) { err = e.message; msg = ''; return null; }
    finally { busy = false; draw(); }
  }
  function formBody(f) {
    return { title: f.querySelector('[name=title]').value.trim(), theme: (f.querySelector('[name=theme]:checked') || {}).value || 'cyan', forTrade: (f.querySelector('[name=kind]:checked') || {}).value === 'trade', public: f.querySelector('[name=public]').checked };
  }

  function draw() {
    if (!root) return;
    if (!S) return;
    const counts = { friends: S.friends.friends.length, requests: S.friends.incoming.length, trades: S.trades.open, matches: M ? M.counts.people : 0 };
    const head = '<div class="cbfr-me">' + (S.me.username ? '<span>Signed In As <b>' + esc(S.me.username) + '</b></span><a class="cb-secondary" href="' + esc(S.me.profile) + '">My Profile</a>' : '') + '</div>';
    if (!S.me.username) {
      root.innerHTML = '<p class="cb-kicker">Community</p><h1>Friends &amp; Trades</h1><p class="cbfr-lead">Pick a username to add friends, message them and trade cards.</p>' + note() + unameForm(true);
      return;
    }
    const tabs = '<div class="cbfr-tabs" role="tablist">' + TABS.filter(([k]) => BINDERS_ON || (k !== 'binders' && k !== 'matches')).map(([k, label]) => '<button type="button" role="tab" aria-selected="' + (tab === k) + '" data-tab="' + k + '">' + label + (counts[k] && k !== 'friends' ? ' <b class="cbfr-pill">' + counts[k] + '</b>' : counts[k] ? ' <small>' + counts[k] + '</small>' : '') + '</button>').join('') + '</div>';
    const body = tab === 'friends' ? friendsTab() : tab === 'requests' ? requestsTab() : tab === 'trades' ? tradesTab() : tab === 'binders' ? bindersTab() : tab === 'matches' ? matchesTab() : tab === 'find' ? findTab() : settingsTab();
    const focusId = document.activeElement && document.activeElement.id;
    root.innerHTML = '<p class="cb-kicker">Community</p><h1>Friends &amp; Trades</h1>' + head + tabs + note() + '<div class="cbfr-panel" role="tabpanel">' + body + '</div>';
    { const bar = root.querySelector('.cbfr-tabs'), on = bar && bar.querySelector('[aria-selected="true"]'); if (on && (on.offsetLeft + on.offsetWidth > bar.scrollLeft + bar.clientWidth || on.offsetLeft < bar.scrollLeft)) bar.scrollLeft = on.offsetLeft - 12; } // keep the open tab visible on phones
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
  async function openBuilder(id, pre) {
    tab = 'trades'; picked = { give: new Set(), get: new Set() }; filter = { give: '', get: '' }; confirmOpen = false; msg = ''; err = '';
    const u = new URL(location.href); u.searchParams.set('tab', 'trades'); u.searchParams.set('with', id); history.replaceState(null, '', u);
    root.querySelector('.cbfr-panel') && (root.querySelector('.cbfr-panel').innerHTML = '<p class="cbfr-muted">Loading Cards…</p>');
    try { B = await api('/api/trades?with=' + encodeURIComponent(id) + (pre && pre.counterOf ? '&counter=' + encodeURIComponent(pre.counterOf) : '')); } catch (e) { B = null; err = e.message; if (!T) await loadTrades(); }
    // Pre-picked cards from a Trade Match or a profile binder (Dec 12 2026): only cards that can be traded now.
    if (B && pre) for (const [side, list, ids] of [['get', B.theirs, pre.get], ['give', B.mine, pre.give]])
      for (const cid of ids || []) if (picked[side].size < B.maxPerSide && list.some(c => c.id === cid && c.tradable)) picked[side].add(cid);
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
      const bf = e.target.closest('[data-bfilter]');
      if (bf) { addFilter = bf.value; const pos = bf.selectionStart; draw(); const n = root.querySelector('[data-bfilter]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } return; }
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
      const ws = e.target.closest('[data-wants-shared]');
      if (ws) { if (await bact({ action: 'settings', wantsShared: ws.checked }, 'Saved.')) { if (M) M.wantsShared = BD.settings.wantsShared; draw(); } return; }
      const s = e.target.closest('[data-setting]');
      if (s) await act({ action: 'settings', [s.dataset.setting]: s.checked }, 'Saved.');
    });
    root.addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target;
      if (f.matches('[data-bfind]')) { BS.q = f.querySelector('input').value.trim(); return runFind(); }
      if (f.matches('[data-uname]')) { const v = f.querySelector('input').value.trim(); if (await act({ action: 'username', username: v }, 'Saved. You’re ' + v + ' now.')) { if (tab === 'settings') return; } return; }
      if (f.matches('[data-search]')) {
        const v = f.querySelector('input').value.trim();
        const d = await act({ action: 'request', username: v });
        if (d) status(d.status === 'friends' ? 'You’re friends now!' : 'Friend request sent to ' + v + '.');
        return;
      }
      if (f.matches('[data-newtrade]')) return openBuilder(f.querySelector('select').value);
      if (f.matches('[data-bform]')) {
        const id = f.dataset.bform;
        if (id === 'new') { const d = await bact({ action: 'create', ...formBody(f) }, 'Binder created. Add some cards!'); if (d) { newOpen = false; edit = d.created; adding = true; addPicked = new Set(); addFilter = ''; draw(); } }
        else await bact({ action: 'update', id, ...formBody(f) }, 'Saved.');
        return;
      }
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
      const ap = t.closest('[data-add-profile]'); if (ap) { const d = await act({ action: 'request', profile: ap.dataset.addProfile }); if (d) { status(d.status === 'friends' ? 'You’re friends now!' : 'Friend request sent.'); if (tab === 'matches') loadMatches(); } return; }
      if (t.closest('[data-bnew]')) { newOpen = true; draw(); const i = root.querySelector('#cbbd-title-n'); if (i) i.focus(); return; }
      if (t.closest('[data-bnew-close]')) { newOpen = false; return draw(); }
      const bs = t.closest('[data-bsel]'); if (bs) { bsel = bsel === bs.dataset.bsel ? null : bs.dataset.bsel; const y = scrollY; draw(); scrollTo(0, y); root.querySelector('[data-bsel="' + bs.dataset.bsel + '"]')?.focus({ preventScroll: true }); return; }
      if (t.closest('[data-bsel-done]')) { const id = bsel; bsel = null; const y = scrollY; draw(); scrollTo(0, y); root.querySelector('[data-bsel="' + id + '"]')?.focus({ preventScroll: true }); return; }
      const be = t.closest('[data-bedit]'); if (be) { edit = be.dataset.bedit; bsel = null; adding = false; delArm = false; msg = ''; err = ''; draw(); scrollTo(0, 0); return; }
      if (t.closest('[data-bclose]')) { edit = null; bsel = null; adding = false; delArm = false; return draw(); }
      if (t.closest('[data-bshare-own]') && edit) {
        const b = BD.binders.find(x => x.id === edit); if (!b) return;
        window.CardbitBinders?.share({ url: BD.settings.profile + '?binder=' + encodeURIComponent(b.id), title: b.title, owner: S?.me?.username || '', forTrade: b.forTrade, theme: b.theme,
          private: !b.public, friendsOnly: !BD.settings.profilePublic, cards: b.cards.slice(0, 9).map(c => ({ name: c.name, image: c.image, tier: c.tier })), count: b.cards.length });
        return;
      }
      if (t.closest('[data-badd]')) { adding = true; addPicked = new Set(); addFilter = ''; draw(); scrollTo(0, 0); return; }
      if (t.closest('[data-bpick-close]')) { adding = false; return draw(); }
      const bp = t.closest('[data-bpick]');
      if (bp) { const id = bp.dataset.bpick; if (addPicked.has(id)) addPicked.delete(id); else addPicked.add(id); const y = scrollY; draw(); scrollTo(0, y); const again = root.querySelector('[data-bpick="' + id + '"]'); if (again) again.focus({ preventScroll: true }); return; }
      if (t.closest('[data-badd-go]') && edit) { const n = addPicked.size; if (await bact({ action: 'add', id: edit, copyIds: [...addPicked] }, n + ' Card' + (n === 1 ? '' : 's') + ' Added.')) { adding = false; addPicked = new Set(); draw(); } return; }
      const br = t.closest('[data-bremove]'); if (br) { bsel = null; return bact({ action: 'remove', copyIds: [br.dataset.bremove] }, 'Removed. The card is still in your vault.'); }
      const bm = t.closest('[data-bmove]');
      if (bm && edit) {
        const [cid, dir] = bm.dataset.bmove.split(':'); const b = BD.binders.find(x => x.id === edit); if (!b) return;
        const ids = b.cards.map(c => c.id), i = ids.indexOf(cid), j = i + Number(dir);
        if (i < 0 || j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        const y = scrollY; await bact({ action: 'order', id: edit, copyIds: ids }); scrollTo(0, y);
        const again = root.querySelector('[data-bmove="' + cid + ':' + dir + '"]'); if (again && !again.disabled) again.focus({ preventScroll: true });
        return;
      }
      const bd = t.closest('[data-bdelete]');
      if (bd) { if (!delArm) { delArm = true; return draw(); } delArm = false; if (await bact({ action: 'delete', id: bd.dataset.bdelete }, 'Binder deleted. Its cards are still in your vault.')) { edit = null; draw(); } return; }
      const mt = t.closest('[data-match-trade]');
      if (mt) return openBuilder(mt.dataset.matchTrade, { get: (mt.dataset.get || '').split(',').filter(Boolean), give: (mt.dataset.give || '').split(',').filter(Boolean) });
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
        const d = await act({ action: 'propose', friendId: B.friend.id, counterOf: B.counterOf || undefined, give: [...picked.give], get: [...picked.get], requestId: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, '') }, (B.counterOf ? 'Counter-offer sent to ' : 'Offer sent to ') + B.friend.name + '.', '/api/trades');
        if (d) { B = null; confirmOpen = false; const u = new URL(location.href); u.searchParams.delete('with'); history.replaceState(null, '', u); S.trades.open = T ? T.incoming.length : S.trades.open; draw(); }
        else { confirmOpen = false; draw(); }
        return;
      }
      const ta = t.closest('[data-taccept]'); if (ta) { const d = await act({ action: 'accept', id: ta.dataset.taccept }, 'Trade complete! The cards are in your vault.', '/api/trades'); if (d) { if (d.status === 'review') status('Trade accepted. Cardbit is checking it before the cards move.'); S.trades.open = T.incoming.length; draw(); } return; }
      const td = t.closest('[data-tdecline]'); if (td) { if (await act({ action: 'decline', id: td.dataset.tdecline }, 'Offer declined.', '/api/trades')) { S.trades.open = T.incoming.length; draw(); } return; }
      const tc = t.closest('[data-tcancel]'); if (tc) return act({ action: 'cancel', id: tc.dataset.tcancel }, 'Canceled. Your cards are still in your vault.', '/api/trades');
      const tk = t.closest('[data-tcounter]');
      if (tk && T) {
        const o = T.incoming.find(x => x.id === tk.dataset.tcounter); if (!o || !o.handle) return;
        return openBuilder(o.handle, { counterOf: o.id, give: o.youGive.map(c => c.id).filter(Boolean), get: o.youGet.map(c => c.id).filter(Boolean) });
      }
      const tch = t.closest('[data-tchat]');
      if (tch) { const id = tch.dataset.tchat; const ch = CH[id] || (CH[id] = { open: false }); ch.open = !ch.open; draw(); if (ch.open) { await loadChat(id); root.querySelector('[data-tdraft="' + id + '"]')?.focus(); } return; }
      const trp = t.closest('[data-treport]');
      if (trp) { try { await api('/api/trades', { action: 'report', messageId: trp.dataset.treport, reason: 'other' }); status('Reported. Staff will take a look.'); } catch (er) { status(er.message, true); } return; }
    });
    root.addEventListener('input', e => { const d = e.target.closest('[data-tdraft]'); if (d && CH[d.dataset.tdraft]) CH[d.dataset.tdraft].draft = d.value; });
    root.addEventListener('submit', async e => {
      const f = e.target.closest('[data-tmsg]'); if (!f) return;
      e.preventDefault();
      const id = f.dataset.tmsg, ch = CH[id], input = f.querySelector('input'), body = input.value.trim();
      if (!body || !ch || ch.sending) return;
      ch.sending = true;
      try { const d = await api('/api/trades', { action: 'message', thread: id, body }); ch.data = d; ch.draft = ''; ch.err = ''; } catch (er) { ch.err = er.message; }
      ch.sending = false; draw(); root.querySelector('[data-tdraft="' + id + '"]')?.focus();
    });
    // Open trade chats refresh every 15 seconds while nobody is typing.
    setInterval(() => { if (document.hidden || tab !== 'trades' || B) return; for (const [id, ch] of Object.entries(CH)) if (ch.open && !root.contains(document.activeElement)) loadChat(id); }, 15000);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && confirmOpen) { confirmOpen = false; draw(); } });
    (async () => {
      await loadSocial();
      const w = new URLSearchParams(location.search).get('with');
      const qs = new URLSearchParams(location.search), ids = k => (qs.get(k) || '').split(',').filter(Boolean).slice(0, 10);
      if (S && S.me.username && tab === 'trades') {
        if (w) await openBuilder(w, { get: ids('get'), give: ids('give') });
        else { await loadTrades(); const th = qs.get('thread'); if (th) { CH[th] = { open: true }; await loadChat(th); } }
      }
      if (S && S.me.username && tab === 'binders') await loadBinders();
      if (S && S.me.username && tab === 'matches') { await loadMatches(); if (BS.q) runFind(); }
    })();
    // Keep online dots, unread counts and requests fresh while the page is open.
    setInterval(() => { if (!document.hidden && S && !B && !busy && tab !== 'binders' && !root.contains(document.activeElement)) loadSocial(); }, 30000);
  }

  // ---------- Profile binders: page buttons (swipe works on its own) ----------
  for (const book of document.querySelectorAll('[data-binder-book]')) {
    const pages = book.querySelector('.cbbd-pages'), label = book.querySelector('[data-bpage-n]');
    if (!pages) continue;
    const step = () => { const p = pages.querySelector('.cbbd-page'); return p ? p.getBoundingClientRect().width + parseFloat(getComputedStyle(pages).columnGap || '0') : pages.clientWidth; };
    const total = pages.querySelectorAll('.cbbd-page').length;
    const sync = () => {
      const st = step(), per = Math.max(1, Math.round(pages.clientWidth / st)), at = Math.round(pages.scrollLeft / st);
      if (label) label.textContent = per > 1 && at + 1 < total ? 'Pages ' + (at + 1) + '–' + Math.min(total, at + per) + ' of ' + total : 'Page ' + Math.min(total, at + 1) + ' of ' + total;
      const [prev, next] = book.querySelectorAll('[data-bpage]');
      if (prev) prev.disabled = at <= 0;
      if (next) next.disabled = at + per >= total;
    };
    const go = d => { const per = Math.max(1, Math.round(pages.clientWidth / step())); pages.scrollBy({ left: d * per * step(), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
    book.addEventListener('click', e => { const b = e.target.closest('[data-bpage]'); if (b) go(Number(b.dataset.bpage)); });
    pages.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); go(e.key === 'ArrowRight' ? 1 : -1); } });
    let raf = 0; pages.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(sync); }, { passive: true });
    addEventListener('resize', sync); book.closest('details')?.addEventListener('toggle', sync); sync();
  }

  // ---------- Profile binder shelf: tap a cover to show that binder (links still work without JS) ----------
  document.addEventListener('click', e => {
    const a = e.target instanceof Element ? e.target.closest('[data-bshow]') : null;
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const el = document.getElementById('binder-' + a.dataset.bshow); if (!el) return;
    e.preventDefault();
    for (const b of document.querySelectorAll('.cbbd-sec .cbbd[id^="binder-"]')) b.hidden = b !== el;
    for (const c of document.querySelectorAll('[data-bshow]')) c.toggleAttribute('aria-current', c === a);
    if (a.getAttribute('aria-current') !== null) a.setAttribute('aria-current', 'true');
    const u = new URL(location.href); u.searchParams.set('binder', a.dataset.bshow); u.hash = ''; history.replaceState(null, '', u);
    dispatchEvent(new Event('resize'));
    const r = el.getBoundingClientRect(); if (r.top > innerHeight * .7) el.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  // ---------- Profile binders: Share Binder, and a shared link (?binder=<id>) scrolls to its binder ----------
  document.addEventListener('click', e => {
    const b = e.target instanceof Element ? e.target.closest('[data-bshare]') : null;
    if (!b || !window.CardbitBinders) return;
    try { window.CardbitBinders.share(JSON.parse(b.dataset.bshare)); } catch { /* bad data */ }
  });
  { const id = new URLSearchParams(location.search).get('binder'); const el = id && document.getElementById('binder-' + id);
    if (el) setTimeout(() => el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 120); }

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
