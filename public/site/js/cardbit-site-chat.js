/*
 * Cardbit standalone site: live chat (site-only, loaded only when SITE_CHAT=on).
 * Closed by default. Desktop/tablet: a compact Chat toggle in the page's top-left corner; the chat panel drops
 * down from it along the LEFT side (wide screens shift the page over). Phones: the toggle sits bottom-left just
 * above the Daily Giveaway button and the panel covers the page.
 * Rooms: Everyone and Pass (Pack Pass members), picked from the room dropdown with live "online" counts.
 * Community (Dec 1 2026): a live "N Online" pill that opens Who's Here (faces of collectors in the room), a Friends
 * room with 1:1 friend chat (GET/POST /api/social), Add Friend and Block on messages, and an inline username picker.
 * Extras: replies, author levels, big pulls (Epic/Legendary) dropped into the Everyone room, chat rules,
 * settings (big pulls on/off, hidden users), hide a user, jump to latest, unread count on the toggle.
 * Emotes (Dec 1 2026): an Emotes button by the composer sends your BitBot reacting (it plays once, then rests);
 * React on any message or big pull adds one emote reaction (tap your pill again to remove it). Locked emotes say how
 * to unlock them. Server rules: same access, mute and pace limits as messages.
 * Staff announcements (Dec 9 2026): staff post them from Card Broker's Chat tab. The live one is pinned at the top of
 * its room (Hide puts that one away for good, on the account), shows in the feed with an Announcement tag, and appears once as a
 * note by the closed Chat button (Open Chat or ×; a newer announcement shows again).
 * Polls GET /api/chat every 5s while open (every 30s while closed, for the unread count) and only while
 * the tab is visible. The server enforces every rule (18+, breaks, links, rate limits, mutes, Pass room).
 */
// True while the chat covers the page (phones and tablets); CardbitPageCovered (shell) asks it (Dec 14 2026).
window.CardbitChatCovers = () => document.documentElement.classList.contains('cb-chat-open') && matchMedia('(max-width: 1179px)').matches;
(() => {
  'use strict';
  // Top-Up Lock (Dec 6 2026): the chat API says so itself (access.topupLocked), so the lock note shows before the
  // username picker even on pages without the store state (Rewards, Pass, ...).
  // The chat API's own answer wins once it is in: chat can be open while other features still wait (SITE_FREE_CHAT, Dec 23 2026).
  const chatLocked = () => { const a = data && data.access; return a && 'topupLocked' in a ? !!a.topupLocked : !!window.CardbitTopupLock?.locked(); };
  // Friend messages always wait for the first top-up.
  const dmLocked = () => !!(window.CardbitTopupLock?.locked() || chatLocked() || (data && data.access && data.access.gapSeconds));
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const icons = () => window.CardbitRewardIcons || {};
  const PLAN = Object.assign({ name: 'Pack Pass', short: 'Pass', path: '/pass' }, window.cardbitPlan || {});
  const BADGE = { staff: 'Staff', bot: 'Cardbit Tip', plus: PLAN.short + ' Plus', pro: PLAN.short + ' Pro', ultimate: PLAN.short + ' Ultimate' };
  const PASS_TIERS = { plus: 1, pro: 1, ultimate: 1 };
  const ROOM_NAME = { main: 'Everyone', club: PLAN.short, friends: 'Friends' };
  const BIG = { Mythic: 1, Legendary: 1, Epic: 1 };
  const REASON = {
    sign_in: 'Sign In to join the chat.',
    age: 'Confirm you are 18 or older on the Rewards page to join the chat.',
    paused: 'Chat is paused during your break.',
    on_hold: 'This account is on hold. Contact Support@cardbit.com.',
  };
  const RULES = [
    ['Be Kind', 'No harassment, hate or threats. Treat everyone with respect.'],
    ['No Links or Contact Details', 'Links, emails and phone numbers are blocked to stop scams.'],
    ['Keep Trades on Cardbit', 'No buying, selling, trading or payments off the site, and no “DM me”.'],
    ['No Spam', 'No repeated messages, codes or self-promotion.'],
    ['18+ Only', 'Chat is for verified adults. Staff will never ask for your password.'],
    ['Automatic Moderation', 'Messages are checked automatically, including by AI, before they post. Breaking the rules can get you muted automatically.'],
    ['See Something? Report It', 'Use the flag on a message to report it to staff.'],
    ['Emotes', 'Emotes and reactions follow the same rules and limits as messages. Spamming them can get you muted.'],
  ];
  const REPORT_REASONS = [['harassment', 'Harassment or Bullying'], ['hate', 'Hate Speech'], ['scam', 'Scam or Off-Site Trade'], ['spam', 'Spam'], ['personal_info', 'Personal Info'], ['sexual', 'Sexual Content'], ['other', 'Something Else']];

  // Per-browser preferences (never required: everything works if storage is blocked).
  const store = {
    get(k, d) { try { const v = localStorage.getItem('cb-chat-' + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem('cb-chat-' + k, JSON.stringify(v)); } catch (_) { /* private mode */ } },
  };
  const session = {
    get(k) { try { return sessionStorage.getItem('cb-chat-' + k); } catch (_) { return null; } },
    set(k, v) { try { sessionStorage.setItem('cb-chat-' + k, v); } catch (_) { /* private mode */ } },
  };

  let open = false, room = store.get('room', 'main'), data = null, timer = 0, busy = false, stopPeek = false;
  let menu = null; // 'rooms' | 'emoji' | 'rules' | 'settings' | 'here' | null
  let social = null; // /api/social state while the Friends room is open
  let dm = null, dmWith = null; // open friend chat { friend, messages } and its friend handle
  let replyTo = null; // { id, name, body }
  let reportTarget = null; // { id, name, body } while the Report sheet is open
  let notice = ''; // short confirmation under the composer (e.g. after a report)
  // Staff tools: the message being moderated, the muted list (null = loading), and the last failure's reason.
  let modTarget = null, mutes = null, modBusy = false, modErr = '', banAsk = false, lastErr = '';
  let pulls = [], pullsAt = 0, pullReacts = {}, potw = null;
  // Emote messages play once when they arrive, then rest. playing: message key -> end time.
  const playing = new Map(), played = new Set();
  const EM = () => window.CardbitEmotes;
  let seenId = session.get('seen') || null, unread = 0, unseenBelow = 0, lastId = null;
  let showPulls = store.get('pulls', true);
  let hidden = store.get('hidden', []);
  if (!Array.isArray(hidden)) hidden = [];
  if (room !== 'main' && room !== 'club' && room !== 'friends') room = 'main';

  const time = iso => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const initials = n => (/^Collector /.test(n || '') ? n.slice(-2) : /\s/.test(n || '') ? n.split(' ').map(w => w[0]).join('').slice(0, 2) : (n || '?').slice(0, 2).toUpperCase());
  const svg = (d, s = 18) => '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg>';
  const I = {
    chat: 'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
    chev: 'M7 10l5 5 5-5z',
    left: 'M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z',
    reply: 'M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z',
    hide: 'M12 6a9.8 9.8 0 0 1 9 6 9.9 9.9 0 0 1-2.6 3.6l1.4 1.4L18.4 18.4 4.6 4.6 6 3.2l2.2 2.2A10 10 0 0 1 12 6zm-9 6a9.8 9.8 0 0 1 3.3-4.2l1.5 1.5A4 4 0 0 0 13.7 15l1.6 1.6A10 10 0 0 1 3 12z',
    rules: 'M6 2h9l5 5v15H6zm8 1.5V8h4.5zM8 12h10v2H8zm0 4h10v2H8z',
    gear: 'M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.4-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.4L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.4 2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.7h4l.4-2.7a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
    down: 'M11 4h2v12l5.5-5.5 1.4 1.4L12 19.8 4.1 11.9l1.4-1.4L11 16z',
    lock: 'M12 2a5 5 0 0 1 5 5v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v3h6V7a3 3 0 0 0-3-3z',
    flag: 'M5 3h2v18H5zm3 1h10l-2 4 2 4H8z',
    addf: 'M15 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2zm9 4c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4z',
    block: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM4 12a8 8 0 0 1 12.9-6.3L5.7 16.9A7.9 7.9 0 0 1 4 12zm8 8a7.9 7.9 0 0 1-4.9-1.7L18.3 7.1A8 8 0 0 1 12 20z',
    people: 'M16 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm-8 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm0 2c-2.3 0-7 1.2-7 3.5V19h14v-2.5C15 14.2 10.3 13 8 13zm8 0c-.3 0-.6 0-1 .1a4.2 4.2 0 0 1 2 3.4V19h6v-2.5c0-2.3-4.7-3.5-7-3.5z',
    swap: 'M7 7h11l-3-3 1.4-1.4L22.8 9l-6.4 6.4L15 14l3-3H7zm10 10H6l3 3-1.4 1.4L1.2 15l6.4-6.4L9 10l-3 3h11z',
    smile: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm-3.5 7a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm7 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM7 14a5.5 5.5 0 0 0 10 0z',
    react: 'M11 3a8 8 0 1 0 7.7 10.2h-2.1A6 6 0 1 1 11 5zm-3 5.5a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm5.5 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zM6.8 13a4.6 4.6 0 0 0 8.4 0zM19 2v3h3v2h-3v3h-2V7h-3V5h3V2z',
  };
  const EMOJI = ['🔥', '😍', '😂', '🙌', '👏', '💎', '⚡', '🎉', '😭', '👀', '🤞', '❤️'];

  function avatar(m) {
    if (m.announce) return '<img class="cb-chat-av cb-chat-av-brand" alt="" width="32" height="32" src="/site/fast/brand-emblem.webp">';
    const url = m.iconId && icons()[m.iconId];
    const style = ' style="background:' + esc(m.bg) + ';color:' + esc(m.fg) + '"';
    const face = url
      ? '<img class="cb-chat-av" alt="" width="32" height="32"' + style + ' src="' + esc(url) + '">'
      : '<span class="cb-chat-av"' + style + '>' + esc(initials(m.name)) + '</span>';
    // Pack Pass members: portrait frame around the icon instead of a text tag. Icon Rings (Dec 5 2026): m.ring wins.
    // Seasonal theme: CardbitPass.wrap adds the Winter Scarf frame when there's no Pass frame (cardbit-site-pass.js).
    return window.CardbitPass ? window.CardbitPass.wrap(face, m.ring || (PASS_TIERS[m.badge] ? m.badge : null), true, m.noScarf) : face;
  }
  // Staff posts and Latch's Cardbit Tips (badge 'bot', Dec 4 2026) can't be reported, friended, blocked or hidden.
  const team = m => m.badge === 'staff' || m.badge === 'bot';
  // A tip's Learn More button: site paths only.
  function tipCta(m) {
    const t = m.tip;
    if (!t || typeof t.link !== 'string' || !/^\/(?![\/\\])/.test(t.link)) return '';
    return '<a class="cb-chat-tip-cta" href="' + esc(t.link) + '"' + (t.link === '/?giveaway=open' ? ' data-chat-tip-giveaway' : '') + '>' + esc(t.cta || 'Learn More') + '</a>';
  }
  // Profile card (Trevor, Dec 13 2026): tapping a collector's picture or name opens a small card with View Profile,
  // Ask to Trade and Add Friend (or Message for friends). Staff, Latch and announcements have no card.
  const whoable = m => !team(m) && !m.announce && !m.mine;
  function friendOf(m) {
    const fr = social && social.friends;
    if (!fr) return null;
    const hit = f => (m.profile && f.profile === m.profile) || f.name === m.name;
    return { friend: (fr.friends || []).find(hit) || null, sent: (fr.outgoing || []).some(hit), asked: (fr.incoming || []).some(hit) };
  }
  function whoPop(m) {
    const pub = !!(m.profile && /^\/collector\/[a-f0-9]+$/.test(m.profile));
    const rel = friendOf(m);
    const f = rel && rel.friend;
    const signedIn = data && data.access && data.access.canRead;
    const btns = [];
    if (pub) btns.push('<a class="cb-chat-who-btn" href="' + esc(m.profile) + '">' + svg(I.people, 16) + 'View Profile</a>');
    if (socialOn() && signedIn && (f || pub)) {
      const h = f ? f.id : 'p:' + m.profile.slice('/collector/'.length);
      btns.push('<a class="cb-chat-who-btn" href="/friends?tab=trades&amp;with=' + encodeURIComponent(h) + '">' + svg(I.swap, 16) + 'Ask to Trade</a>');
    }
    if (socialOn() && signedIn) {
      btns.push(f ? '<button type="button" class="cb-chat-who-btn" data-chat-dm="' + esc(f.id) + '">' + svg(I.chat, 16) + 'Message</button>'
        : rel && rel.sent ? '<span class="cb-chat-who-btn is-done">' + svg(I.addf, 16) + 'Request Sent</span>'
        : '<button type="button" class="cb-chat-who-btn is-main" data-chat-addf="' + esc(m.id) + '">' + svg(I.addf, 16) + (rel && rel.asked ? 'Accept Friend' : 'Add Friend') + '</button>');
    }
    if (modable(m)) btns.push('<button type="button" class="cb-chat-who-btn is-danger" data-chat-mod="' + esc(m.id) + '">' + svg(I.block, 16) + 'Moderate</button>');
    const note = !pub && !f ? '<p class="cb-chat-muted">Their profile is private.</p>' : '';
    const lead = !signedIn ? '<p class="cb-chat-muted">Sign in to add friends and trade.</p>' : '';
    return '<div class="cb-chat-pop cb-chat-whopop" role="dialog" aria-label="' + esc(m.name) + '">' +
      '<div class="cb-chat-who-top">' + avatar(m) + '<span><b>' + esc(m.name) + '</b>' + (m.level ? '<small>Level ' + esc(m.level) + (f ? ' · Friend' : '') + '</small>' : f ? '<small>Friend</small>' : '') + '</span></div>' +
      note + lead + (btns.length ? '<div class="cb-chat-who-btns">' + btns.join('') + '</div>' : '') + '</div>';
  }
  // Staff tools (Trevor, Dec 28 2026: "I need more moderation tools for the website chat"). Moderate on a message, or on
  // the profile card, opens a sheet: clear their messages, mute, ban, undo. Muted in the footer lists everyone muted.
  const isMod = () => !!(data && data.access && data.access.staff);
  const modable = m => !!m.canModerate && !team(m) && !m.mine && !m.announce;
  const untilText = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const plural = n => n + (n === 1 ? ' message' : ' messages');
  function modPop() {
    const t = modTarget;
    if (!t) return '';
    const live = (data.messages || []).find(x => x.id === t.id);
    const muted = live ? live.muted : t.muted;
    const b = (act, label, cls) => '<button type="button" data-chat-modact="' + act + '"' + (cls ? ' class="' + cls + '"' : '') + (modBusy ? ' disabled' : '') + '>' + label + '</button>';
    const body = banAsk
      ? '<p><b>Ban ' + esc(t.name) + ' from chat?</b></p><p class="cb-chat-muted">They can still read chat, but can’t post, react or message anyone until you unban them. Their messages from the last 24 hours are deleted.</p>' +
        '<div class="cb-chat-reasons">' + b('ban', 'Yes, Ban From Chat', 'is-danger') + b('noban', 'Cancel') + '</div>'
      : (muted ? '<p class="cb-chat-modstate">' + (muted.banned ? 'Banned from chat.' : 'Muted until ' + esc(untilText(muted.until)) + '.') + '</p><div class="cb-chat-reasons">' + b('unmute', muted.banned ? 'Unban' : 'Unmute') + '</div>' : '') +
        (muted && muted.banned ? '' : '<h4>Mute</h4><div class="cb-chat-reasons">' + b('1', '1 Hour') + b('24', '24 Hours') + b('168', '7 Days') + b('720', '30 Days') + '</div>' +
          '<p class="cb-chat-muted">Muting also deletes their messages from the last 24 hours.</p>') +
        '<h4>More</h4><div class="cb-chat-reasons">' + b('clear', 'Delete Their Messages') + (muted && muted.banned ? '' : b('askban', 'Ban From Chat', 'is-danger')) + '</div>';
    return '<div class="cb-chat-pop cb-chat-sheet cb-chat-mod" role="dialog" aria-label="Moderate ' + esc(t.name) + '"><header><h3>Moderate ' + esc(t.name) + '</h3><button type="button" data-chat-menu="" aria-label="Close">×</button></header>' +
      '<p class="cb-chat-quote"><span>' + esc((t.body || 'Emote').slice(0, 120)) + '</span></p>' + body +
      (modErr ? '<p class="cb-chat-moderr" role="alert">' + esc(modErr) + '</p>' : '') + '</div>';
  }
  function mutesPop() {
    const list = !mutes ? (modErr ? '' : '<p class="cb-chat-muted">Loading…</p>') : mutes.length
      ? '<ul class="cb-chat-hidden">' + mutes.map(m => '<li><span>' + esc(m.name) + '<small>' + (m.banned ? 'Banned' : 'Until ' + esc(untilText(m.until))) + (m.auto ? ' · Automatic' : '') + '</small></span><button type="button" data-chat-unmute="' + esc(m.key) + '" aria-label="' + (m.banned ? 'Unban ' : 'Unmute ') + esc(m.name) + '"' + (modBusy ? ' disabled' : '') + '>' + (m.banned ? 'Unban' : 'Unmute') + '</button></li>').join('') + '</ul>'
      : '<p class="cb-chat-muted">Nobody is muted or banned.</p>';
    return '<div class="cb-chat-pop cb-chat-sheet cb-chat-mod" role="dialog" aria-label="Muted and banned"><header><h3>Muted and Banned</h3><button type="button" data-chat-menu="" aria-label="Close">×</button></header>' + list +
      (modErr ? '<p class="cb-chat-moderr" role="alert">' + esc(modErr) + '</p>' : '') + '</div>';
  }
  // The sheet stays open, with the reason, when a tool fails; it closes only once the server says it's done.
  async function modPost(body) {
    if (modBusy) return null;
    modBusy = true; modErr = ''; paint();
    const ok = await post(body);
    modBusy = false;
    if (!ok) { modErr = lastErr || 'Something went wrong.'; paint(); return null; }
    return data;
  }
  function openMod(id) {
    const m = data && data.messages.find(x => x.id === id);
    if (!m) return;
    modTarget = { id: m.id, name: m.name, body: m.body, muted: m.muted }; modErr = ''; banAsk = false; menu = 'mod'; notice = ''; paint();
    const b = document.querySelector('.cb-chat-mod [data-chat-modact]'); if (b) b.focus({ preventScroll: true });
  }
  async function modAct(act) {
    const t = modTarget;
    if (!t) return;
    if (act === 'askban' || act === 'noban') { banAsk = act === 'askban'; modErr = ''; paint(); const f = document.querySelector('.cb-chat-mod [data-chat-modact]'); if (f) f.focus({ preventScroll: true }); return; }
    const d = await modPost(act === 'clear' || act === 'unmute' ? { action: act, id: t.id } : { action: 'mute', id: t.id, hours: act === 'ban' ? 'ban' : Number(act) });
    if (!d) return;
    const r = d.done || {}, name = r.name || t.name;
    if (menu === 'mod') menu = null;
    modTarget = null; banAsk = false;
    flash(act === 'unmute' ? name + ' can chat again.'
      : act === 'clear' ? plural(r.removed || 0) + ' from ' + name + ' deleted.'
      : name + (r.banned ? ' is banned from chat.' : ' is muted until ' + untilText(r.until) + '.') + (r.removed ? ' ' + plural(r.removed) + ' deleted.' : ''));
  }
  async function loadMutes() {
    mutes = null; modErr = ''; paint();
    try {
      const r = await fetch('/api/chat', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'mutes' }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      mutes = d.mutes;
    } catch (_) { modErr = 'The list didn’t load. Close it and try again.'; }
    paint();
  }
  function messageHtml(m) {
    const badge = m.announce ? '<span class="cb-chat-badge cb-chat-badge-announce">Announcement</span>'
      : m.badge && !(PASS_TIERS[m.badge] && window.CardbitPass) ? '<span class="cb-chat-badge cb-chat-badge-' + esc(m.badge) + '">' + esc(BADGE[m.badge] || m.badge) + '</span>' : '';
    const mutedTag = m.muted ? '<span class="cb-chat-badge cb-chat-badge-muted">' + (m.muted.banned ? 'Banned' : 'Muted') + '</span>' : '';
    const level = m.level ? '<span class="cb-chat-lv" title="Level ' + esc(m.level) + '">' + esc(m.level) + '</span>' : '';
    const quote = m.reply
      ? '<p class="cb-chat-quote">' + svg(I.reply, 12) + '<span>' + (m.reply.removed ? '<i>Message removed</i>' : '<b>' + esc(m.reply.name) + '</b> ' + esc(m.reply.body)) + '</span></p>'
      : '';
    const canReply = data && data.access && data.access.canRead && !data.access.mutedUntil;
    const acts = '<span class="cb-chat-acts">' +
      (canReply ? '<button type="button" data-chat-menu="react:' + esc(m.id) + '" aria-label="React to ' + esc(m.name) + '" title="React" aria-expanded="' + (menu === 'react:' + m.id) + '">' + svg(I.react, 15) + '</button>' : '') +
      (canReply ? '<button type="button" data-chat-reply="' + esc(m.id) + '" aria-label="Reply to ' + esc(m.name) + '" title="Reply">' + svg(I.reply, 15) + '</button>' : '') +
      (!team(m) && !m.mine && data && data.access && data.access.canRead ? '<button type="button" data-chat-report="' + esc(m.id) + '" aria-label="Report message from ' + esc(m.name) + '" title="Report">' + svg(I.flag, 15) + '</button>' : '') +
      (!team(m) && !m.mine && socialOn() ? '<button type="button" data-chat-addf="' + esc(m.id) + '" aria-label="Add ' + esc(m.name) + ' as a friend" title="Add Friend">' + svg(I.addf, 15) + '</button>' : '') +
      (!team(m) && !m.mine && socialOn() ? '<button type="button" data-chat-block="' + esc(m.id) + '" aria-label="Block ' + esc(m.name) + '" title="Block">' + svg(I.block, 15) + '</button>' : '') +
      (!team(m) && !socialOn() ? '<button type="button" data-chat-hide="' + esc(m.name) + '" aria-label="Hide messages from ' + esc(m.name) + '" title="Hide this user">' + svg(I.hide, 15) + '</button>' : '') +
      (m.canModerate ? '<button type="button" class="cb-chat-danger" data-chat-del="' + esc(m.id) + '" title="Delete for everyone">Delete</button>' +
        (modable(m) ? '<button type="button" class="cb-chat-danger" data-chat-mod="' + esc(m.id) + '" title="Mute, ban or clear messages">Moderate</button>' : '') : '') +
      '</span>';
    return '<li tabindex="-1" data-k="m:' + esc(m.id) + '" class="cb-chat-msg' + (m.badge === 'staff' ? ' is-staff' : '') + (m.badge === 'bot' ? ' is-tip' : '') + (m.announce ? ' is-announce' : '') + (m.emote ? ' has-emote' : '') + '">' + quote + '<div class="cb-chat-row">' + (whoable(m) ? '<button type="button" class="cb-chat-avbtn" data-chat-menu="who:' + esc(m.id) + '" aria-expanded="' + (menu === 'who:' + m.id) + '" aria-label="' + esc(m.name) + ': profile, trade and friend options">' + avatar(m) + '</button>' : avatar(m)) +
      '<div class="cb-chat-main"><p class="cb-chat-who">' + (whoable(m) ? '<button type="button" class="cb-chat-name" data-chat-menu="who:' + esc(m.id) + '" aria-expanded="' + (menu === 'who:' + m.id) + '"><b>' + esc(m.name) + '</b></button>' : m.profile && /^\/collector\/[a-f0-9]+$/.test(m.profile) ? '<a class="cb-chat-name" href="' + esc(m.profile) + '" title="View Profile"><b>' + esc(m.name) + '</b></a>' : '<b>' + esc(m.name) + '</b>') + level + badge + mutedTag + '<time>' + esc(time(m.createdAt)) + '</time></p>' +
      (m.emote ? emoteBody(m) : '<p class="cb-chat-text">' + esc(m.body) + '</p>') + tipCta(m) +
      (EM() ? EM().pillsHtml(m.reactions, 'chat-react', m.id, !canReply) : '') + '</div></div>' + acts +
      (menu === 'react:' + m.id ? reactPop('chat-react', m.id) : '') + (menu === 'who:' + m.id ? whoPop(m) : '') + '</li>';
  }
  // An emote message: the sender's BitBot, 72px. New ones play once (kept playing across repaints), then rest.
  function emoteBody(m) {
    const key = 'm:' + m.id;
    if (!played.has(key)) {
      played.add(key);
      if (Date.now() - new Date(m.createdAt).getTime() < 20000) playing.set(key, Date.now() + ((EM() && EM().PLAY_MS) || 4800));
    }
    const live = (playing.get(key) || 0) > Date.now();
    const im = EM() ? EM().img(m.emote.art, 72, { play: live, key: live ? key : '', alt: m.name + ' reacted ' + m.emote.name }) : '';
    return '<p class="cb-chat-emote"><button type="button" class="cbem-replay" title="Play Again" aria-label="Play ' + esc(m.emote.name) + ' Again">' + im + '</button><span>' + esc(m.emote.name) + '</span></p>';
  }
  // Pick an emote to react with (messages and big pulls). Locked ones explain themselves.
  function reactPop(attr, target) {
    const t = EM() && EM().tray();
    return '<div class="cb-chat-pop cb-chat-reactpop" role="dialog" aria-label="React">' + (EM() ? EM().pickerHtml(t, attr, ' data-cbem-target="' + esc(target) + '"') : '') +
      '<p class="cb-chat-muted cb-chat-emonote" data-chat-emonote></p></div>';
  }
  // Dec 26 2026: the menu opens above its pull card, or below it when the top of the room is too close (it used to be
  // cut off there). Picked once per open, so a repaint never moves the emotes under a finger.
  let popBelow = false;
  function placePop() {
    const list = document.querySelector('.cb-chat-list'), pop = list && list.querySelector('.cb-chat-reactpop');
    if (!pop) return;
    const row = pop.closest('.cb-chat-pull');
    if (row) {
      const l = list.getBoundingClientRect(), r = row.getBoundingClientRect(), need = pop.offsetHeight - 8;
      // Room above counts what can still be scrolled down to; never open past the very top of the room.
      popBelow = r.top - l.top < need && r.top - l.top + list.scrollTop < need;
      row.classList.toggle('is-pop-below', popBelow);
    }
    pop.scrollIntoView({ block: 'nearest' });
  }
  function pullHtml(p) {
    // Dec 13 2026 (Beledge in chat, Trevor OK): bigger picture; tapping it opens the full-size card (zoomPull).
    const img = p.image ? '<button type="button" class="cb-chat-pull-pic" data-chat-zoom="' + esc(p.id) + '" aria-label="See ' + esc(p.name) + ' Full Size"><img src="' + esc(p.image) + '" alt="" width="72" height="100" loading="lazy"></button>' : '';
    const popOn = menu === 'preact:' + p.id;
    return '<li data-k="p:' + esc(p.id) + '" class="cb-chat-pull cb-chat-pull-' + esc(String(p.tier).toLowerCase()) + (popOn ? ' is-pop' + (popBelow ? ' is-pop-below' : '') : '') + '"><div><p class="cb-chat-pull-k">' + (String(p.tier) === 'Mythic' ? '<img class="cb-chat-gem" src="/site/img/tiers/mythic-v1.webp" alt="" width="16" height="16">' : '') + esc(p.tier) + ' Pull!</p>' +
      '<p class="cb-chat-pull-n">' + esc(p.name) + '</p><p class="cb-chat-pull-s">' + esc(p.set || '') + (p.number ? ' · ' + (/^sealed$/i.test(p.number) ? 'Sealed' : '#' + esc(p.number)) : '') + '</p>' +
      '<p class="cb-chat-pull-t">A Collector Just Pulled This · ' + esc(time(p.at)) + '</p>' + pullReactHtml(p) + '</div>' + img +
      (popOn ? reactPop('chat-preact', p.id) : '') + '</li>';
  }
  // Full-size card for a big pull (Dec 13 2026). A native <dialog> so it sits above the chat, traps focus and closes
  // on Escape (the chat's own Escape handler already steps aside while a dialog is open). Never values, and never
  // who pulled it: chat pull posts stay anonymous.
  function zoomPull(p, from) {
    const old = document.querySelector('dialog.cb-chat-zoom');
    if (old) old.remove();
    const tier = String(p.tier || '');
    const canAsk = !!(window.CardbitPullCard && typeof window.CardbitPullCard.open === 'function' && /^[a-z0-9_-]{6,60}$/i.test(String(p.id || '')));
    // The button's wording comes from that script (CardbitPullCard.label), so the two never disagree.
    const askLabel = canAsk ? String(window.CardbitPullCard.label || 'Ask to Trade').slice(0, 40) : '';
    const d = document.createElement('dialog');
    d.className = 'cb-chat-zoom cb-chat-zoom-' + esc(tier.toLowerCase());
    d.setAttribute('aria-label', p.name);
    d.innerHTML = '<div class="cb-chat-zoom-box"><button type="button" class="cb-chat-zoom-x" data-zoom-x aria-label="Close">×</button>' +
      '<div class="cb-chat-zoom-card" data-card-image><img src="' + esc(p.image) + '" alt="' + esc(p.name) + '" width="367" height="512"></div>' +
      '<p class="cb-chat-zoom-k">' + (tier === 'Mythic' ? '<img class="cb-chat-gem" src="/site/img/tiers/mythic-v1.webp" alt="" width="16" height="16">' : '') + esc(tier) + ' Pull!</p>' +
      '<h3 class="cb-chat-zoom-n">' + esc(p.name) + '</h3>' +
      '<p class="cb-chat-zoom-s">' + esc(p.set || '') + (p.number ? ' · ' + (/^sealed$/i.test(p.number) ? 'Sealed' : '#' + esc(p.number)) : '') + (p.condition ? ' · ' + esc(p.condition) : '') + '</p>' +
      '<p class="cb-chat-zoom-t">' + 'A Collector Just Pulled This' + ' · ' + esc(time(p.at)) + '</p>' +
      // Trade-interest button (cardbit-site-pull-card.js, trade thread): only when that script is on the page.
      '<div class="cb-chat-zoom-acts">' + (canAsk ? '<button type="button" class="cb-chat-zoom-go" data-zoom-ask>' + esc(askLabel) + '</button>' : '') +
      '<a class="' + (canAsk ? 'cb-chat-zoom-alt' : 'cb-chat-zoom-go') + '" href="/trade?q=' + encodeURIComponent(String(p.name || '').slice(0, 60)) + '">Find It on the Trade Market</a>'
      + '</div></div>';
    const done = () => { d.remove(); if (from && from.isConnected) from.focus({ preventScroll: true }); };
    d.addEventListener('close', done);
    d.addEventListener('click', e => {
      if (e.target === d || e.target.closest('[data-zoom-x]')) return d.close();
      const ask = e.target.closest('[data-zoom-ask]');
      if (ask && window.CardbitPullCard) window.CardbitPullCard.open(p.id, ask);
    });
    document.body.append(d);
    d.showModal();
    const x = d.querySelector('[data-zoom-x]'); if (x) x.focus({ preventScroll: true });
  }
  // Pull of the Week, pinned above Everyone (Dec 7 2026, Trevor: "isn't it supposed to show up in chat? It's hard to
  // find"): this week's open vote (nominee pictures + time left) and/or last week's winner, with a link to vote.
  // Hide puts it away until the next vote opens on Monday; it also goes away once the viewer has voted this week.
  // Staff announcement pinned above the room (Dec 9 2026). Hide = this announcement only.
  const annLink = a => (a && a.link && /^\/(?![\/\\])/.test(a.link) ? a.link : '');
  // Hides stay hidden until the next announcement or vote (Trevor, Dec 21 2026): saved on the account (data.pinsHidden,
  // so every device agrees) and in this browser. The in-page list covers a refresh that was already on its way and
  // browsers that block storage.
  const hidNow = { ann: [], potw: [] };
  const localHides = pin => [].concat(store.get(pin + '-hide', [])); // older visits saved one id, not a list
  const pinHidden = (pin, key) => hidNow[pin].includes(key) || localHides(pin).includes(key) || !!(data && data.pinsHidden && data.pinsHidden[pin].includes(key));
  function hidePin(pin, key) {
    if (!key || hidNow[pin].includes(key)) return;
    hidNow[pin].push(key);
    store.set(pin + '-hide', localHides(pin).filter(k => k !== key).concat(key).slice(-20));
    if (data && data.pinsHidden) fetch('/api/chat', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'hide_pin', pin, id: key }) }).catch(() => { /* still hidden in this browser */ });
  }
  const annShown = a => !!(a && a.id && !pinHidden('ann', a.id));
  function annCta(a, cls) {
    const l = annLink(a);
    return l ? '<a class="' + cls + '" href="' + esc(l) + '">' + esc(a.linkLabel || 'Take a Look') + '</a>' : '';
  }
  function annHtml(a) {
    return '<section class="cb-chat-ann" data-k="ann:' + esc(a.id) + '" aria-label="Staff Announcement">' +
      '<img class="cb-chat-ann-logo" src="/site/fast/brand-emblem.webp" alt="" width="28" height="28">' +
      '<div class="cb-chat-ann-copy"><p class="cb-chat-ann-k">Staff Announcement</p><p class="cb-chat-ann-t">' + esc(a.body) + '</p>' + annCta(a, 'cb-chat-ann-cta') + '</div>' +
      '<button type="button" class="cb-chat-ann-hide" data-chat-ann-hide aria-label="Hide This Announcement">Hide</button></section>';
  }
  // The note by the closed Chat button: once per announcement (Everyone room), for collectors who can read chat.
  function peek() {
    const box = document.querySelector('.cb-chat-peek');
    if (!box) return;
    const a = !open && data && data.room === 'main' && data.access && data.access.canRead ? data.announcement : null;
    const show = !!(a && a.id && store.get('ann-seen', '') !== a.id && annShown(a));
    if (!show) { if (!box.hidden) { box.hidden = true; box.innerHTML = ''; } return; }
    if (box.dataset.id === a.id && !box.hidden) return;
    box.dataset.id = a.id;
    box.innerHTML = '<img class="cb-chat-ann-logo" src="/site/fast/brand-emblem.webp" alt="" width="28" height="28">' +
      '<div class="cb-chat-ann-copy"><p class="cb-chat-ann-k">Staff Announcement</p><p class="cb-chat-ann-t">' + esc(a.body) + '</p>' +
      '<div class="cb-chat-peek-acts"><button type="button" class="cb-chat-peek-open" data-chat-peek-open>Open Chat</button>' + annCta(a, 'cb-chat-peek-link') + '</div></div>' +
      '<button type="button" class="cb-chat-peek-x" data-chat-peek-x aria-label="Dismiss Announcement">×</button>';
    box.hidden = false;
  }
  const annSeen = () => { const a = data && data.announcement; if (a && a.id) store.set('ann-seen', a.id); };
  // Hide on the pinned card, or × on the note by the closed button: that announcement is put away in both places.
  const annDismiss = () => { const a = data && data.announcement; if (a && a.id) { hidePin('ann', a.id); annSeen(); } };
  const potwKey = p => p.vote || (p.open ? p.open.week : '');
  function potwShown(p) {
    if (!p || !(p.name || p.open)) return false;
    if (pinHidden('potw', potwKey(p)) || localHides('potw').includes('v' + potwKey(p))) return false; // 'v' = saved before Dec 21 2026
    if (p.open && data && data.potwVoted === p.open.week) return false;
    return true;
  }
  function potwLeft(iso) {
    const ms = Date.parse(iso) - Date.now();
    if (!(ms > 0)) return '';
    const d = Math.floor(ms / 86400e3), h = Math.floor((ms % 86400e3) / 3600e3);
    return d ? d + 'd ' + h + 'h Left' : h ? h + 'h Left' : 'Closing Soon';
  }
  function potwHtml(p) {
    const o = p.open;
    const pics = p.name ? (p.image ? [p.image] : []) : o ? o.images : [];
    const art = pics.length ? '<span class="cb-chat-potw-cards">' + pics.slice(0, 3).map(src => '<img src="' + esc(src) + '" alt="" width="34" height="48" loading="lazy">').join('') + '</span>' : '';
    const line = p.name
      ? '<b class="cb-chat-potw-n">' + esc(p.name) + '</b><span class="cb-chat-potw-s">Pulled by <b>' + esc(p.owner) + '</b> · ' + esc(String(p.votes)) + (p.votes === 1 ? ' Vote' : ' Votes') + '</span>'
      : '<b class="cb-chat-potw-n">Vote for the Best Hit</b><span class="cb-chat-potw-s">' + esc(String(o.count)) + (o.count === 1 ? ' Hit' : ' Hits') + ' Up for a Vote' + (potwLeft(o.closesAt) ? ' · ' + esc(potwLeft(o.closesAt)) : '') + '</span>';
    return '<div class="cb-chat-potw"><a class="cb-chat-potw-link" href="/rewards#potw" aria-label="Pull of the Week: ' + esc(p.name ? p.name + ' pulled by ' + p.owner + '. Vote this week.' : 'vote for last week’s best hit.') + '">' + art +
      '<span class="cb-chat-potw-copy"><span class="cb-chat-potw-k"><img src="/site/img/badges/potw-win.webp" alt="" width="16" height="16">Pull of the Week</span>' + line + '</span>' +
      (o ? '<span class="cb-chat-potw-go">Vote</span>' : '') + '</a>' +
      '<button type="button" class="cb-chat-potw-hide" data-chat-potw-hide aria-label="Hide Pull of the Week Until the Next Vote">Hide</button></div>';
  }
  // Big pulls carry the collector's own reaction (from their results screen) and everyone's reactions.
  function pullReactHtml(p) {
    const r = pullReacts[p.id] || p.reactions || null;
    const can = data && data.access && data.access.canRead && !data.access.mutedUntil;
    const own = r && r.owner ? '<span class="cb-chat-pull-own"><button type="button" class="cbem-replay" title="Play Again" aria-label="Play the Collector\u2019s Reaction">' + (EM() ? EM().img(r.owner.art, 26, { alt: '' }) : '') + '</button>Their Reaction</span>' : '';
    const pills = r && EM() ? EM().pillsHtml(r.pills, 'chat-preact', p.id, !can) : '';
    const btn = can ? '<button type="button" class="cb-chat-pull-react" data-chat-menu="preact:' + esc(p.id) + '" aria-expanded="' + (menu === 'preact:' + p.id) + '">' + svg(I.react, 14) + 'React</button>' : '';
    return own || pills || btn ? '<div class="cb-chat-pull-rx">' + own + pills + btn + '</div>' : '';
  }
  function feedHtml() {
    const msgs = data.messages.filter(m => !hidden.includes(m.name));
    let items = msgs.map(m => ({ at: m.createdAt, html: messageHtml(m) }));
    if (room === 'main' && showPulls && pulls.length) {
      const since = data.messages.length ? data.messages[0].createdAt : new Date(Date.now() - 3600e3).toISOString();
      items = items.concat(pulls.filter(p => BIG[p.tier] && p.at >= since).map(p => ({ at: p.at, html: pullHtml(p) })));
      items.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    }
    return items.length ? items.map(x => x.html).join('') : '<li class="cb-chat-empty">No messages yet. Say hi!</li>';
  }

  const count = n => (typeof n === 'number' ? '<span class="cb-chat-dot" aria-hidden="true"></span>' + n.toLocaleString('en-US') : '');
  function roomsMenu(a) {
    const online = (data && data.online) || {};
    const rooms = socialOn() ? ['main', 'club', 'friends'] : ['main', 'club'];
    const unreadDm = dmUnread();
    return '<div class="cb-chat-pop cb-chat-rooms" role="menu">' + rooms.map(r => {
      const locked = r === 'club' && !(a && a.club);
      const sub = r === 'main' ? 'Every Collector' : r === 'club' ? esc(PLAN.name) + ' Members' : 'Chat 1:1 With Friends';
      const right = r === 'friends' ? (unreadDm ? '<b class="cb-chat-pill">' + unreadDm + '</b>' : '') : count(online[r]);
      return '<button type="button" role="menuitemradio" aria-checked="' + (room === r) + '" data-chat-room="' + r + '">' +
        '<span>' + esc(ROOM_NAME[r]) + (locked ? ' ' + svg(I.lock, 13) : '') + '<small>' + sub + '</small></span>' +
        '<em>' + right + '</em></button>';
    }).join('') + '</div>';
  }
  const socialOn = () => !!(data && data.social && data.social.on);
  const dmUnread = () => (data && data.social && data.social.dmUnread) || 0;
  function face(p, size) {
    const url = p.iconId && icons()[p.iconId];
    const st = ' style="background:' + esc(p.bg) + ';color:' + esc(p.fg) + '"';
    const f = url ? '<img class="cb-chat-av" alt="" width="' + size + '" height="' + size + '"' + st + ' src="' + esc(url) + '">' : '<span class="cb-chat-av"' + st + '>' + esc(initials(p.name)) + '</span>';
    return window.CardbitPass ? window.CardbitPass.wrap(f, p.ring || (PASS_TIERS[p.tier] ? p.tier : null), true, p.noScarf) : f;
  }
  // Who's Here: everyone in the room right now. Public profiles show by name; the rest are counted.
  function herePop() {
    const h = data && data.here;
    const n = data && data.online ? (room === 'club' ? data.online.club : data.online.main) : 0;
    const list = h && h.shown.length
      ? '<ul class="cb-chat-here">' + h.shown.map(p => '<li>' + (p.profile ? '<a href="' + esc(p.profile) + '">' : '<span class="cb-chat-here-row">') + face(p, 30) + '<span><b>' + esc(p.name) + (p.you ? ' <small>(You)</small>' : '') + '</b><small>Level ' + esc(p.level) + '</small></span>' + (p.profile ? '</a>' : '</span>') + '</li>').join('') +
        // Everyone signed in is listed (Trevor, Dec 23 2026); private profiles share one row with no names.
        (h.privates ? '<li><span class="cb-chat-here-row is-private"><span class="cb-chat-av" aria-hidden="true">?</span><span><b>' + (h.privates === 1 ? '1 Private Collector' : h.privates.toLocaleString('en-US') + ' Private Collectors') + '</b><small>Profile Hidden</small></span></span></li>' : '') + '</ul>'
      : (n || 0) > 1 ? '' : '<p class="cb-chat-muted">Just you right now. Say hi!</p>';
    // Dec 7 2026: Online counts every signed-in collector on the site; the faces are public profiles (up to 24).
    const extra = h && h.everyone ? Math.max(0, (n || 0) - h.shown.length - (h.privates || 0)) : Math.max(h ? h.more : 0, (n || 0) - (h ? h.shown.length : 0));
    const more = extra > 0 ? '<p class="cb-chat-muted">+' + extra.toLocaleString('en-US') + ' more collectors online</p>' : '';
    return '<div class="cb-chat-pop cb-chat-sheet" role="dialog" aria-label="Who\u2019s here"><header><h3><span class="cb-chat-live"></span>' + (n || 0).toLocaleString('en-US') + ' Online Now</h3><button type="button" data-chat-menu="" aria-label="Close">×</button></header>' +
      list + more + (socialOn() ? '<p><a class="cb-chat-link" href="/friends">Find Friends</a></p>' : '') + '</div>';
  }
  // Friends room: the friends list, or a 1:1 conversation with one friend.
  function friendsBody(a) {
    if (!social) return '<p class="cb-chat-note">Loading Friends…</p>';
    if (dmWith && dm) {
      const f = dm.friend;
      const msgs = dm.messages.length
        ? dm.messages.map(m => '<li class="cb-chat-dm' + (m.mine ? ' is-mine' : '') + '"><p class="cb-chat-text">' + esc(m.body) + '</p><time>' + esc(time(m.createdAt)) + (m.mine && m.read ? ' · Seen' : '') + '</time>' +
            (!m.mine ? '<button type="button" class="cb-chat-dm-flag" data-chat-dmreport="' + esc(m.id) + '" aria-label="Report message" title="Report">' + svg(I.flag, 13) + '</button>' : '') + '</li>').join('')
        : '<li class="cb-chat-empty">Say hi to ' + esc(f.name) + '! Messages follow the chat rules.</li>';
      const form = dmLocked()
        ? '<div class="cbx-lock-note"><span><b>Friend Messages Unlock With Your First Top-Up.</b></span><button type="button" class="cbx-lock-buy" data-cb-buy-cardbits>Buy Cardbits</button></div>'
        : a.mutedUntil
        ? '<p class="cb-chat-note cb-chat-foot-note">' + (a.banned ? 'You’re banned from chat.' : 'You’re muted in chat for now.') + '</p>'
        : '<form class="cb-chat-form" data-chat-dmform><label class="cb-chat-sr" for="cb-chat-input">Message ' + esc(f.name) + '</label>' +
          '<input id="cb-chat-input" name="body" maxlength="280" autocomplete="off" placeholder="Message ' + esc(f.name) + '…" required>' +
          '<button type="button" class="cb-chat-emo-btn" data-chat-menu="emoji" aria-label="Add emoji" aria-expanded="' + (menu === 'emoji') + '">' + svg(I.smile, 20) + '</button>' +
          '<button type="submit" class="cb-chat-send">Send</button></form>' +
          (menu === 'emoji' ? '<div class="cb-chat-pop cb-chat-emoji">' + EMOJI.map(e => '<button type="button" data-chat-emoji="' + e + '">' + e + '</button>').join('') + '</div>' : '');
      return '<div class="cb-chat-dmhead"><button type="button" data-chat-dmback aria-label="Back to friends">' + svg(I.left, 18) + '</button>' + face(f, 28) +
        '<span><b>' + esc(f.name) + '</b><small>' + (f.online ? '<i class="cb-chat-dot"></i>Online' : 'Level ' + esc(f.level)) + '</small></span>' +
        (f.profile ? '<a href="' + esc(f.profile) + '" title="View Profile">Profile</a>' : '') + '<a href="/friends?tab=trades&amp;with=' + encodeURIComponent(f.id) + '" title="Trade cards">' + svg(I.swap, 15) + 'Trade</a></div>' +
        '<ol class="cb-chat-list" aria-live="polite">' + msgs + '</ol><p class="cb-chat-err" role="alert" hidden></p>' + form;
    }
    if (!social.me.username && dmLocked()) return '<div class="cbx-lock-note"><span><b>Friend Messages Unlock With Your First Top-Up.</b> Pick Your Username After That.</span><button type="button" class="cbx-lock-buy" data-cb-buy-cardbits>Buy Cardbits</button></div>';
    if (!social.me.username) return usernameForm('Pick a username to add friends and chat 1:1.');
    const fr = social.friends;
    const req = fr.incoming.length ? '<a class="cb-chat-reqs" href="/friends?tab=requests">' + svg(I.addf, 16) + fr.incoming.length + ' Friend Request' + (fr.incoming.length === 1 ? '' : 's') + '</a>' : '';
    const list = fr.friends.length
      ? '<ul class="cb-chat-friends">' + fr.friends.map(f => '<li><button type="button" data-chat-dm="' + esc(f.id) + '">' + face(f, 32) + '<span><b>' + esc(f.name) + '</b><small>' + (f.online ? '<i class="cb-chat-dot"></i>Online' : 'Level ' + esc(f.level)) + '</small></span>' +
          (f.unread ? '<b class="cb-chat-pill">' + f.unread + '</b>' : '') + '</button></li>').join('') + '</ul>'
      : '<p class="cb-chat-note">No friends yet. Add collectors from chat with ' + svg(I.addf, 14) + ' or find them on the Friends page.</p>';
    return '<div class="cb-chat-fbody">' + req + list + '<a class="cb-chat-cta" href="/friends">' + svg(I.people, 16) + ' Friends &amp; Trades</a></div>';
  }
  function usernameForm(lead) {
    return '<form class="cb-chat-uname" data-chat-uname><p>' + esc(lead) + '</p><label class="cb-chat-sr" for="cb-chat-uname">Username</label>' +
      '<div><input id="cb-chat-uname" name="username" minlength="3" maxlength="16" pattern="[A-Za-z][A-Za-z0-9_]{2,15}" autocomplete="off" placeholder="Username" required><button type="submit" class="cb-chat-send">Save</button></div>' +
      '<small>3–16 letters, numbers or underscores. Choose carefully: usernames are permanent.</small><p class="cb-chat-err" role="alert" hidden></p></form>';
  }
  // Emotes button: your BitBot's face. Its sheet sends an emote reaction to the room.
  function emoteBtn() {
    const t = data && data.emotes;
    if (!t || !EM()) return '';
    return '<button type="button" class="cb-chat-emote-btn" data-chat-menu="emotes" aria-label="Send an emote" title="Emotes" aria-expanded="' + (menu === 'emotes') + '"><img alt="" width="26" height="26" src="' + esc(EM().still(t.character + '-hype')) + '"></button>';
  }
  function emotesPop() {
    const t = data && data.emotes;
    if (!t || !EM()) return '';
    const n = t.emotes.filter(e => e.unlocked).length;
    return '<div class="cb-chat-pop cb-chat-sheet cb-chat-emotes" role="dialog" aria-label="Emotes"><header><h3>Send an Emote</h3><button type="button" data-chat-menu="" aria-label="Close emotes">×</button></header>' +
      '<p class="cb-chat-muted">' + esc(t.characterName) + ' Reacts for You. ' + n + ' of ' + t.emotes.length + ' Unlocked.</p>' +
      EM().pickerHtml(t, 'chat-sendemote') + '<p class="cb-chat-muted cb-chat-emonote" data-chat-emonote></p>' +
      '<p><a class="cb-chat-link" href="/rewards?tab=emote">Emote Tray</a></p></div>';
  }
  function rulesPop() {
    return '<div class="cb-chat-pop cb-chat-sheet"><header><h3>Chat Rules</h3><button type="button" data-chat-menu="" aria-label="Close rules">×</button></header><ul>' +
      RULES.map(([t, d]) => '<li><b>' + esc(t) + '</b>' + esc(d) + '</li>').join('') +
      '</ul><p>Breaking the rules can get you muted. <a href="/policies#terms">Full Terms</a></p></div>';
  }
  function reportPop() {
    if (!reportTarget) return '';
    return '<div class="cb-chat-pop cb-chat-sheet" role="dialog" aria-label="Report message"><header><h3>Report Message</h3><button type="button" data-chat-menu="" aria-label="Close report">×</button></header>' +
      '<p class="cb-chat-quote"><span><b>' + esc(reportTarget.name) + '</b> ' + esc(reportTarget.body.slice(0, 120)) + '</span></p>' +
      '<p>What’s wrong with it?</p><div class="cb-chat-reasons">' +
      REPORT_REASONS.map(([k, t]) => '<button type="button" data-chat-reason="' + k + '">' + esc(t) + '</button>').join('') +
      '</div><p class="cb-chat-muted">Staff review every report. Messages several people report are hidden until staff check them.</p></div>';
  }
  function settingsPop() {
    const list = hidden.length
      ? '<ul class="cb-chat-hidden">' + hidden.map(n => '<li><span>' + esc(n) + '</span><button type="button" data-chat-unhide="' + esc(n) + '">Unhide</button></li>').join('') + '</ul>'
      : '<p class="cb-chat-muted">You haven’t hidden anyone.</p>';
    return '<div class="cb-chat-pop cb-chat-sheet"><header><h3>Chat Settings</h3><button type="button" data-chat-menu="" aria-label="Close settings">×</button></header>' +
      '<label class="cb-chat-switch"><span>Big Pulls in Chat<small>Epic, Legendary and Mythic pulls show in Everyone</small></span>' +
      '<input type="checkbox" data-chat-pulls' + (showPulls ? ' checked' : '') + '><i aria-hidden="true"></i></label>' +
      '<h4>Hidden Users</h4>' + list + '</div>';
  }

  function railHtml() {
    const a = data && data.access;
    const online = data && data.online;
    const head = '<header class="cb-chat-head"><h2 id="cb-chat-title">Chat</h2>' +
      '<button type="button" class="cb-chat-room" data-chat-menu="rooms" aria-haspopup="menu" aria-expanded="' + (menu === 'rooms') + '">' +
      '<span>' + esc(ROOM_NAME[room]) + '</span>' + (room === 'friends' && dmUnread() ? '<b class="cb-chat-pill">' + dmUnread() + '</b>' : '') + svg(I.chev, 18) + '</button>' +
      (online && room !== 'friends' ? '<button type="button" class="cb-chat-online" data-chat-menu="here" aria-expanded="' + (menu === 'here') + '" title="Who\u2019s here"><span class="cb-chat-live" aria-hidden="true"></span><b>' + (online[room] || 0).toLocaleString('en-US') + '</b> Online</button>' : '') +
      '<button type="button" class="cb-chat-x" aria-label="Close chat" title="Close chat">' + svg(I.left, 22) + '</button></header>' +
      (menu === 'rooms' ? roomsMenu(a) : '');
    let body;
    if (!a) body = '<p class="cb-chat-note">Loading…</p>';
    else if (!a.canRead) {
      body = '<div class="cb-chat-gate"><p class="cb-chat-note">' + esc(REASON[a.reason] || 'Chat is unavailable.') + '</p>' +
        (a.reason === 'sign_in' ? '<a class="cb-chat-cta" href="/sign-in?return_to=' + encodeURIComponent(location.pathname) + '">Sign In</a>' : '') +
        (a.reason === 'age' ? '<a class="cb-chat-cta" href="/rewards">Go to Rewards</a>' : '') +
        (a.reason === 'paused' ? '<a class="cb-chat-cta" href="/account/limits">Limits &amp; Breaks</a>' : '') + '</div>';
    } else if (room === 'friends') {
      body = friendsBody(a);
    } else if (room === 'club' && !a.club) {
      body = '<div class="cb-chat-gate"><p class="cb-chat-note">The ' + esc(PLAN.short) + ' room is for ' + esc(PLAN.name) + ' members.</p><a class="cb-chat-cta" href="' + esc(PLAN.path) + '">See ' + esc(PLAN.name) + '</a></div>';
    } else {
      const reply = replyTo
        ? '<div class="cb-chat-replying">' + svg(I.reply, 14) + '<span>Replying to <b>' + esc(replyTo.name) + '</b> ' + esc(replyTo.body.slice(0, 60)) + '</span>' +
          '<button type="button" data-chat-unreply aria-label="Cancel reply">×</button></div>'
        : '';
      const form = chatLocked()
        ? '<div class="cbx-lock-note"><span><b>Chat Unlocks With Your First Top-Up.</b> You Can Read Along Now.</span><button type="button" class="cbx-lock-buy" data-cb-buy-cardbits>Buy Cardbits</button></div>'
        : a.mutedUntil
        ? '<p class="cb-chat-note cb-chat-foot-note">' + (a.banned ? 'You’re banned from chat. Questions? Email Support@cardbit.com.' : 'You’re muted until ' + esc(untilText(a.mutedUntil)) + '.') + '</p>'
        : socialOn() && !data.social.username && !(store.get('uname-later', 0) > Date.now())
        ? usernameForm('Pick a username before you chat. It shows on your messages, Live Pulls and the Leaderboard.') + '<button type="button" class="cb-chat-later" data-chat-later>Not Now</button>'
        : reply + (a.gapSeconds ? '<p class="cb-chat-pace">One Message Every ' + Number(a.gapSeconds) + ' Seconds Until Your First Top-Up</p>' : '') +
          '<form class="cb-chat-form"><label class="cb-chat-sr" for="cb-chat-input">Message</label>' +
          '<input id="cb-chat-input" name="body" maxlength="280" autocomplete="off" placeholder="Say something nice…" required>' +
          '<button type="button" class="cb-chat-emo-btn" data-chat-menu="emoji" aria-label="Add emoji" aria-expanded="' + (menu === 'emoji') + '">' + svg(I.smile, 20) + '</button>' +
          emoteBtn() +
          '<button type="submit" class="cb-chat-send">Send</button></form>' +
          (menu === 'emoji' ? '<div class="cb-chat-pop cb-chat-emoji">' + EMOJI.map(e => '<button type="button" data-chat-emoji="' + e + '">' + e + '</button>').join('') + '</div>' : '') +
          (menu === 'emotes' ? emotesPop() : '');
      const ann = data.room === room && annShown(data.announcement) ? data.announcement : null;
      if (ann) store.set('ann-seen', ann.id);
      body = (ann ? annHtml(ann) : '') + (room === 'main' && potwShown(potw) ? potwHtml(potw) : '') + '<ol class="cb-chat-list" aria-live="polite">' + feedHtml() + '</ol>' +
        '<button type="button" class="cb-chat-jump"' + (unseenBelow ? '' : ' hidden') + '>' + svg(I.down, 14) + (unseenBelow > 0 ? unseenBelow + ' New' : 'Latest') + '</button>' +
        '<p class="cb-chat-err" role="alert" hidden></p>' + (notice ? '<p class="cb-chat-note cb-chat-ok" role="status">' + esc(notice) + '</p>' : '') + form;
    }
    const pop = menu === 'rules' ? rulesPop() : menu === 'settings' ? settingsPop() : menu === 'report' ? reportPop() : menu === 'here' ? herePop() : menu === 'mod' ? modPop() : menu === 'mutes' ? mutesPop() : '';
    const tools = '<footer class="cb-chat-tools">' +
      '<button type="button" data-chat-menu="rules" aria-expanded="' + (menu === 'rules') + '" title="Chat rules">' + svg(I.rules, 16) + 'Rules</button>' +
      '<button type="button" data-chat-menu="settings" aria-expanded="' + (menu === 'settings') + '" title="Chat settings">' + svg(I.gear, 16) + 'Settings</button>' +
      (isMod() ? '<button type="button" data-chat-menu="mutes" aria-expanded="' + (menu === 'mutes') + '" title="Muted and banned (staff)">' + svg(I.block, 16) + 'Muted</button>' : '') + '</footer>';
    return head + '<div class="cb-chat-body">' + body + '</div>' + pop + tools;
  }

  function onScroll(e) {
    const l = e.currentTarget;
    const jump = document.querySelector('.cb-chat-jump');
    const near = l.scrollHeight - l.scrollTop - l.clientHeight < 60;
    if (near) unseenBelow = 0;
    if (jump) { jump.hidden = near; if (near) jump.innerHTML = svg(I.down, 14) + 'Latest'; }
  }
  // Update the rail in place instead of rebuilding it, so polling never steals focus (which re-opened the
  // phone keyboard), never restarts emotes, and never moves what someone is reading. Messages and pulls are
  // matched by data-k so a new message (or the oldest one dropping off) only adds/removes that one row.
  function morphNode(a, b) {
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.isEqualNode(b)) return;
    if (a.tagName === 'IMG' && a.dataset.cbemKey && a.dataset.cbemKey === b.dataset.cbemKey) return; // still playing
    for (const at of Array.from(a.attributes)) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
    for (const at of Array.from(b.attributes)) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
    if (a.tagName !== 'INPUT' && a.tagName !== 'TEXTAREA') morphKids(a, b);
  }
  function morphKids(from, to) {
    const keyed = new Map();
    for (const c of from.children) if (c.dataset.k) keyed.set(c.dataset.k, c);
    let cur = from.firstChild;
    for (const n of Array.from(to.childNodes)) {
      const k = n.nodeType === 1 ? n.dataset.k : '';
      let match = null;
      if (k) match = keyed.get(k) || null;
      else if (cur && cur.nodeType === n.nodeType && !(cur.nodeType === 1 && cur.dataset.k) && (cur.nodeType !== 1 || (cur.tagName === n.tagName && cur.id === n.id))) match = cur;
      if (match) {
        if (k) keyed.delete(k);
        if (match === cur) cur = cur.nextSibling; else from.insertBefore(match, cur);
        morphNode(match, n);
      } else from.insertBefore(n, cur);
    }
    while (cur) { const nx = cur.nextSibling; cur.remove(); cur = nx; }
  }
  function paint() {
    const rail = document.querySelector('.cb-chat-rail');
    if (!rail || !open) return;
    // Keep what people are typing (message, username, DM, search) if a field does get swapped out.
    const drafts = {}; rail.querySelectorAll('input[id]').forEach((el) => { if (el.type !== 'checkbox' && el.type !== 'radio') drafts[el.id] = el.value; });
    const act = document.activeElement && rail.contains(document.activeElement) && document.activeElement.id ? document.activeElement : null;
    const list = rail.querySelector('.cb-chat-list');
    const atBottom = !list || list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    // Scrolled up reading: remember the first row in view and where it sits, then put it back after the update.
    let anchor = null, anchorY = 0;
    if (list && !atBottom) {
      const lt = list.getBoundingClientRect().top;
      for (const li of list.children) { const r = li.getBoundingClientRect(); if (li.dataset.k && r.bottom > lt) { anchor = li; anchorY = r.top; break; } }
    }
    const top = list ? list.scrollTop : 0;
    const tpl = document.createElement('div');
    tpl.innerHTML = railHtml();
    morphKids(rail, tpl);
    for (const id in drafts) { const el = rail.querySelector('#' + CSS.escape(id)); if (el && drafts[id] && !el.value) el.value = drafts[id]; }
    rail.querySelectorAll('img[data-cbem-key]').forEach((n) => { if (!n.cbeT && EM() && (playing.get(n.dataset.cbemKey) || 0) > Date.now()) EM().play(n, Math.max(400, playing.get(n.dataset.cbemKey) - Date.now())); });
    // Only refocus if the field was really swapped out (room/view change); re-focusing the same field reopens phone keyboards.
    if (act && !act.isConnected) { const el = rail.querySelector('#' + CSS.escape(act.id)); if (el && document.activeElement !== el) el.focus({ preventScroll: true }); }
    const nl = rail.querySelector('.cb-chat-list');
    if (nl) {
      // A React menu that's open stays where it is; jumping to the newest message would push it out of view.
      if (atBottom) { nl.scrollTop = nl === list && menu && /^p?react:/.test(menu) ? top : nl.scrollHeight; unseenBelow = 0; const j = rail.querySelector('.cb-chat-jump'); if (j) j.hidden = true; }
      else { const j = rail.querySelector('.cb-chat-jump'); if (j) j.hidden = false; }
      if (!atBottom && anchor && anchor.isConnected && nl.contains(anchor)) nl.scrollTop += anchor.getBoundingClientRect().top - anchorY;
      else if (!atBottom && nl !== list) nl.scrollTop = top;
      nl.addEventListener('scroll', onScroll, { passive: true });
    }
  }
  function showError(msg) {
    const e = document.querySelector('.cb-chat-err');
    if (e) { e.textContent = msg; e.hidden = !msg; }
    if (msg && notice) { notice = ''; const ok = document.querySelector('.cb-chat-ok'); if (ok) ok.remove(); }
  }
  function badge() {
    const b = document.querySelector('.cb-chat-unread');
    if (!b) return;
    const total = unread + dmUnread();
    b.textContent = total > 99 ? '99+' : String(total);
    b.hidden = open || !total;
    const on = document.querySelector('.cb-chat-btn-online');
    const n = data && data.online && data.online.main;
    if (on) on.innerHTML = typeof n === 'number' && n > 0 ? count(n) : '';
    peek();
  }

  // Unread (toggle badge, Everyone room) and "N New" (rail, when scrolled up) bookkeeping.
  function track(prevLast) {
    const msgs = (data && data.messages) || [];
    const newest = msgs.length ? msgs[msgs.length - 1].id : null;
    if (open) {
      if (prevLast && newest && newest !== prevLast) {
        const i = msgs.findIndex(m => m.id === prevLast);
        const added = i >= 0 ? msgs.length - 1 - i : 1;
        const list = document.querySelector('.cb-chat-list');
        if (list && list.scrollHeight - list.scrollTop - list.clientHeight >= 60) unseenBelow += added;
      }
      if (room === 'main') { seenId = newest; unread = 0; if (newest) session.set('seen', newest); }
    } else {
      const i = seenId ? msgs.findIndex(m => m.id === seenId) : -1;
      unread = !seenId ? 0 : i < 0 ? msgs.length : msgs.length - 1 - i;
      if (!seenId && newest) { seenId = newest; session.set('seen', newest); }
    }
    lastId = newest;
  }

  async function loadPulls() {
    if (!open || room !== 'main' || Date.now() - pullsAt < 30_000) return; // also feeds the pinned Pull of the Week card
    pullsAt = Date.now();
    try {
      const r = await fetch('/api/recent?big=1&potw=1', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (r.ok) {
        const j = await r.json(), had = new Set(pulls.map(p => p.id));
        // A pull is in this feed from the moment its pack is bought. While an opening is on the page, new ones wait: one may be this collector's own card, still face down.
        const wait = !!window.CardbitUnlocks?.ripping?.(), isNew = p => !had.has(p.id) && Date.now() - Date.parse(p.at) < 15 * 60_000;
        const next = (j.pulls || []).filter(p => BIG[p.tier] && !(wait && isNew(p)));
        // Never take a card away while its React menu is open.
        const held = menu && pulls.find(p => menu === 'preact:' + p.id);
        pulls = held && !next.some(p => p.id === held.id) ? next.concat(held) : next;
        potw = j.potw || null;
      }
      await loadPullReacts();
    } catch (_) { /* next time */ }
  }
  // The viewer's own reactions on big pulls (the public feed is cached and can't say which pill is yours).
  async function loadPullReacts() {
    const ids = pulls.map(p => p.id).slice(0, 40);
    if (!ids.length) return;
    try {
      const r = await fetch('/api/emotes?pulls=' + ids.join(','), { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      if (r.ok) pullReacts = (await r.json()).reactions || {};
    } catch (_) { /* keep the feed's copy */ }
  }
  async function emotePost(body) {
    busy = true;
    try {
      const r = await fetch('/api/emotes', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Something went wrong.');
      return d;
    } catch (err) { showError(err.message); return null; } finally { busy = false; }
  }
  function emoteLockNote(btn, id) {
    const t = EM() && EM().tray(); const e = t && t.emotes.find(x => x.id === id);
    const n = btn.closest('.cb-chat-pop') && btn.closest('.cb-chat-pop').querySelector('[data-chat-emonote]');
    if (n && e) n.innerHTML = esc(EM().lockText(e)) + ' <a class="cb-chat-link" href="/rewards?tab=emote">Emote Tray</a>';
  }
  async function loadSocial() {
    try {
      const r = await fetch('/api/social' + (dmWith ? '?dm=' + encodeURIComponent(dmWith) : ''), { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { if (dmWith) { dmWith = null; dm = null; } return; }
      if (dmWith) dm = d; else social = d;
    } catch (_) { /* next tick */ }
  }
  async function load() {
    if (busy) return;
    if (open && room === 'friends') {
      await Promise.all([loadSocial(), dmWith && !social ? (async () => { const k = dmWith; dmWith = null; await loadSocial(); dmWith = k; })() : null]);
    }
    const r0 = open && room !== 'friends' ? room : 'main';
    try {
      const [r] = await Promise.all([
        fetch('/api/chat?room=' + r0 + (open && menu === 'here' ? '&here=all' : ''), { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }),
        loadPulls(),
      ]);
      if (!r.ok) { if (!open) stopPeek = true; return; }
      const prev = lastId;
      data = await r.json();
      if (data.emotes && EM()) EM().setTray(data.emotes);
      // Signed-out or blocked visitors: no background polling while chat is closed.
      if (!open && (!data.access || !data.access.canRead)) stopPeek = true;
      track(prev);
      paint();
      badge();
    } catch (_) { /* try again next tick */ }
  }
  async function post(body) {
    busy = true; lastErr = '';
    try {
      const r = await fetch('/api/chat', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ room, ...body }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Something went wrong.');
      const prev = lastId;
      data = { ...d, online: d.online || (data && data.online) };
      track(prev);
      return true;
    } catch (err) {
      lastErr = err.message;
      showError(err.message);
      return false;
    } finally { busy = false; }
  }

  async function socialPost(body) {
    busy = true;
    try {
      const r = await fetch('/api/social', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Something went wrong.');
      return d;
    } catch (err) {
      showError(err.message);
      return null;
    } finally { busy = false; }
  }
  function flash(msg) { notice = msg; paint(); setTimeout(() => { if (notice === msg) { notice = ''; paint(); } }, 5000); }
  async function openDm(id) {
    if (!open) setOpen(true, false);
    room = 'friends'; store.set('room', room); dmWith = id; dm = null; menu = null; paint();
    await load(); paint();
    const i = document.querySelector('#cb-chat-input'); if (i) i.focus();
    const l = document.querySelector('.cb-chat-list'); if (l) l.scrollTop = l.scrollHeight;
  }
  window.CardbitChat = { openDm };

  function poll() {
    clearInterval(timer);
    timer = setInterval(() => {
      if (document.hidden) return;
      if (open || !stopPeek) load();
    }, open ? 5000 : 30000);
  }
  function setOpen(v, focus) {
    open = v;
    menu = null;
    session.set('open', open ? '1' : '');
    const root = document.querySelector('.cb-chat');
    const btn = root.querySelector('.cb-chat-btn');
    btn.setAttribute('aria-expanded', String(open));
    root.querySelector('.cb-chat-rail').hidden = !open;
    document.documentElement.classList.toggle('cb-chat-open', open);
    // Typing lag on phones (Trevor, Dec 14 2026): with the chat over the page, the banner, snow and every CSS animation
    // behind it kept running and left the phone no time for the keyboard. Below 1180 px the chat covers the page, so the
    // page pauses (cardbit-site-chat.css; the banner and snow ask CardbitChatCovers) until the chat closes.
    if (open) {
      unread = 0; stopPeek = false; lastId = null;
      paint(); load();
      if (focus) setTimeout(() => { const touch = matchMedia('(pointer: coarse)').matches; const x = (!touch && root.querySelector('#cb-chat-input')) || root.querySelector('.cb-chat-x'); if (x) x.focus({ preventScroll: true }); }, 30);
    } else { replyTo = null; if (focus) btn.focus(); }
    badge();
    poll();
  }
  function insertEmoji(e) {
    const input = document.querySelector('#cb-chat-input');
    if (!input) return;
    const s = input.selectionStart ?? input.value.length, t = input.selectionEnd ?? s;
    input.value = input.value.slice(0, s) + e + input.value.slice(t);
    input.focus();
    input.setSelectionRange(s + e.length, s + e.length);
  }

  // Phones: the toggle sits bottom-left, just above the Daily Giveaway button (measured, so they never overlap).
  let placing = 0;
  let placeKey = '';
  function place() {
    placing = 0;
    const root = document.querySelector('.cb-chat');
    if (!root) return;
    const g = document.querySelector('.cbg-shortcut');
    // Speed pass (Dec 14 2026): skip the measure when nothing about the shortcut changed (this runs after every page
    // change, and each measure forced a full layout while the home page loaded).
    const key = (g ? (g.hidden ? 'h' : 's') + g.className : '-') + '|' + innerWidth + 'x' + innerHeight;
    if (key === placeKey) return;
    placeKey = key;
    const gr = g && !g.hidden && getComputedStyle(g).display !== 'none' ? g.getBoundingClientRect() : null;
    root.style.setProperty('--ch-bottom', Math.round(gr && gr.height ? innerHeight - gr.top + 10 : 16) + 'px');
  }
  const schedule = () => { if (!placing) placing = requestAnimationFrame(place); };

  function mount() {
    if (document.querySelector('.cb-chat')) return;
    const root = document.createElement('div');
    root.className = 'cb-chat';
    root.innerHTML = '<button type="button" class="cb-chat-btn" aria-expanded="false" aria-controls="cb-chat-rail" aria-label="Open chat" title="Chat">' + svg(I.chat, 20) +
      '<span class="cb-chat-btn-label">Chat</span><span class="cb-chat-btn-online"></span>' + svg(I.chev, 18) +
      '<span class="cb-chat-unread" hidden></span></button>' +
      '<div class="cb-chat-peek" role="status" hidden></div>' +
      '<aside class="cb-chat-rail" id="cb-chat-rail" aria-labelledby="cb-chat-title" hidden></aside>';
    document.body.append(root);
    place();
    addEventListener('resize', schedule);
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
    setTimeout(place, 600);
    root.querySelector('.cb-chat-btn').addEventListener('click', () => setOpen(!open, true));
    document.addEventListener('keydown', e => {
      // The announcement note by the closed button: Escape dismisses it when focus is on it.
      if (e.key === 'Escape' && !open && !e.defaultPrevented && e.target && e.target.closest && e.target.closest('.cb-chat-peek')) { annDismiss(); peek(); root.querySelector('.cb-chat-btn').focus(); return; }
      if (e.key !== 'Escape' || !open || e.defaultPrevented) return;
      // Escape belongs to whatever is on top: a modal, a spin, the bell or account menu, Ask Latch. Only close the
      // chat when focus is in the chat (or nowhere) and nothing else is open (Dec 1 2026 chat-open audit).
      // e.target = what had focus when Escape was pressed (another handler may already have moved focus).
      const a = e.target;
      if (a && a !== document.body && a !== document.documentElement && !root.contains(a)) return;
      if (document.querySelector('dialog[open],html.cbr-lock-scroll,.cbfr-confirm,.cbb-panel:not([hidden]),.cb-help.is-open,.cb-launch.is-open')) return;
      if (menu) { menu = null; paint(); } else setOpen(false, true);
    }, true); // capture: look before the menu/modal's own Escape handler closes it
    root.addEventListener('change', e => {
      if (e.target.matches('[data-chat-pulls]')) { showPulls = e.target.checked; store.set('pulls', showPulls); pullsAt = 0; load(); }
    });
    root.addEventListener('click', async e => {
      const t = e.target;
      // Tapping a message (not one of its buttons or links) focuses it, which shows its React/Reply bar on phones.
      const row = t.closest && t.closest('.cb-chat-msg');
      if (row && !t.closest('button,a,input,.cb-chat-pop') && document.activeElement !== row && !row.contains(document.activeElement)) row.focus({ preventScroll: true });
      // Tablets and small laptops: the open chat floats over the page with a dimmed backdrop (the root's ::before).
      // A click on the backdrop closes the chat instead of silently hitting nothing under the panel.
      if (t === root && open) return setOpen(false, false);
      if (t.closest('.cb-chat-x')) return setOpen(false, true);
      if (t.closest('[data-chat-ann-hide]')) { annDismiss(); paint(); const x = root.querySelector('.cb-chat-x'); if (x) x.focus({ preventScroll: true }); return; }
      if (t.closest('[data-chat-peek-open]')) { annSeen(); room = 'main'; store.set('room', room); dmWith = null; dm = null; return setOpen(true, true); }
      if (t.closest('[data-chat-peek-x]')) { annDismiss(); peek(); return root.querySelector('.cb-chat-btn').focus(); }
      if (t.closest('.cb-chat-peek-link')) annSeen();
      if (t.closest('[data-chat-potw-hide]')) { if (potw) hidePin('potw', potwKey(potw)); paint(); return; }
      // Giveaway tip: open the giveaway panel right here when this page has it (else the link goes home and opens it).
      if (t.closest('[data-chat-tip-giveaway]')) {
        const gw = document.querySelector('.cbg-shortcut [data-giveaway-open]');
        if (gw && !gw.closest('[hidden]')) { e.preventDefault(); if (innerWidth < 641) setOpen(false, false); gw.click(); return; }
      }
      const jump = t.closest('.cb-chat-jump');
      if (jump) { const l = root.querySelector('.cb-chat-list'); if (l) l.scrollTop = l.scrollHeight; unseenBelow = 0; jump.hidden = true; return; }
      const se = t.closest('[data-chat-sendemote]');
      if (se) {
        if (se.dataset.cbemLocked) return emoteLockNote(se, se.dataset.chatSendemote);
        menu = null; paint();
        if (await post({ action: 'emote', emote: se.dataset.chatSendemote })) { unseenBelow = 0; paint(); const l = root.querySelector('.cb-chat-list'); if (l) l.scrollTop = l.scrollHeight; }
        return;
      }
      const rx = t.closest('[data-chat-react]');
      if (rx) {
        if (rx.dataset.cbemLocked) return emoteLockNote(rx, rx.dataset.chatReact);
        const id = rx.dataset.cbemTarget, msg = data && data.messages.find(x => x.id === id);
        const mineNow = msg && (msg.reactions || []).find(g => g.mine);
        const clear = rx.classList.contains('cbem-pill') && mineNow && mineNow.emote === rx.dataset.chatReact;
        menu = null;
        if (await post({ action: 'react', id, emote: clear ? null : rx.dataset.chatReact })) paint(); else paint();
        return;
      }
      const prx = t.closest('[data-chat-preact]');
      if (prx) {
        if (prx.dataset.cbemLocked) return emoteLockNote(prx, prx.dataset.chatPreact);
        const id = prx.dataset.cbemTarget, cur = pullReacts[id] || (pulls.find(p => p.id === id) || {}).reactions;
        const mineNow = cur && (cur.pills || []).find(g => g.mine);
        const clear = prx.classList.contains('cbem-pill') && mineNow && mineNow.emote === prx.dataset.chatPreact;
        menu = null; paint();
        const d = await emotePost({ action: 'pull', ids: [id], emote: clear ? null : prx.dataset.chatPreact });
        if (d && d.reactions) { pullReacts = Object.assign({}, pullReacts, d.reactions); if (!d.reactions[id]) pullReacts[id] = { owner: null, pills: [], total: 0 }; }
        paint();
        return;
      }
      const zm = t.closest('[data-chat-zoom]');
      if (zm) { const p = pulls.find(x => x.id === zm.dataset.chatZoom); if (p && p.image) zoomPull(p, zm); return; }
      const m = t.closest('[data-chat-menu]');
      if (m) {
        const v = m.dataset.chatMenu || null; menu = menu === v ? null : v; popBelow = false; paint();
        if (menu && /^p?react:/.test(menu)) placePop();
        if (menu === 'mutes') return loadMutes();
        if (menu === 'here' && data?.here?.everyone) load(); // the whole list, only while it's open
        if (menu && menu.startsWith('who:')) {
          const pop = root.querySelector('.cb-chat-whopop'); if (pop) pop.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          // Friend status for the card's buttons: fetched once, then the card repaints.
          if (!social && socialOn() && data.access && data.access.canRead) { await loadSocial(); if (menu === v) { paint(); const p2 = root.querySelector('.cb-chat-whopop'); if (p2) p2.scrollIntoView({ block: 'nearest' }); } }
        }
        return;
      }
      const em = t.closest('[data-chat-emoji]');
      if (em) { insertEmoji(em.dataset.chatEmoji); return; }
      const tab = t.closest('[data-chat-room]');
      if (tab) {
        menu = null; replyTo = null;
        if (tab.dataset.chatRoom !== room) { room = tab.dataset.chatRoom; store.set('room', room); dmWith = null; dm = null; if (room !== 'friends') { data = data && { ...data, messages: [] }; lastId = null; } unseenBelow = 0; }
        paint(); return load();
      }
      const rep = t.closest('[data-chat-reply]');
      if (rep) {
        const msg = data && data.messages.find(x => x.id === rep.dataset.chatReply);
        if (msg) { replyTo = { id: msg.id, name: msg.name, body: msg.body }; menu = null; paint(); const i = root.querySelector('#cb-chat-input'); if (i) i.focus(); }
        return;
      }
      if (t.closest('[data-chat-unreply]')) { replyTo = null; return paint(); }
      const rpt = t.closest('[data-chat-report]');
      if (rpt) {
        const msg = data && data.messages.find(x => x.id === rpt.dataset.chatReport);
        if (msg) { reportTarget = { id: msg.id, name: msg.name, body: msg.body }; menu = 'report'; notice = ''; paint(); const b = root.querySelector('[data-chat-reason]'); if (b) b.focus(); }
        return;
      }
      const why = t.closest('[data-chat-reason]');
      if (why && reportTarget) {
        const id = reportTarget.id;
        menu = null; reportTarget = null; paint();
        if (await post({ action: 'report', id, reason: why.dataset.chatReason })) { notice = 'Thanks. Staff will take a look.'; paint(); setTimeout(() => { notice = ''; paint(); }, 5000); }
        return;
      }
      const addf = t.closest('[data-chat-addf]');
      if (addf) {
        const d = await socialPost({ action: 'request', messageId: addf.dataset.chatAddf });
        if (d) { if (menu && menu.startsWith('who:')) await loadSocial(); flash(d.status === 'friends' ? 'You’re friends now!' : 'Friend request sent.'); }
        return;
      }
      const blk = t.closest('[data-chat-block]');
      if (blk) {
        const msg = data && data.messages.find(x => x.id === blk.dataset.chatBlock);
        if (await socialPost({ action: 'block', messageId: blk.dataset.chatBlock })) {
          if (msg) data.messages = data.messages.filter(x => x.name !== msg.name);
          flash('Blocked. You won’t see their messages. Unblock anytime on your Friends page.');
          load();
        }
        return;
      }
      const dmb = t.closest('[data-chat-dm]');
      if (dmb) return openDm(dmb.dataset.chatDm);
      if (t.closest('[data-chat-dmback]')) { dmWith = null; dm = null; paint(); return load(); }
      const dmr = t.closest('[data-chat-dmreport]');
      if (dmr) {
        if (await socialPost({ action: 'dm_report', id: dmr.dataset.chatDmreport, reason: 'other' })) flash('Thanks. Staff will take a look. You can also block them on your Friends page.');
        return;
      }
      if (t.closest('[data-chat-later]')) { store.set('uname-later', Date.now() + 864e5); return paint(); }
      const hide = t.closest('[data-chat-hide]');
      if (hide) { const n = hide.dataset.chatHide; if (!hidden.includes(n)) hidden = hidden.concat(n).slice(-200); store.set('hidden', hidden); return paint(); }
      const un = t.closest('[data-chat-unhide]');
      if (un) { hidden = hidden.filter(n => n !== un.dataset.chatUnhide); store.set('hidden', hidden); return paint(); }
      const del = t.closest('[data-chat-del]');
      if (del) { if (await post({ action: 'delete', id: del.dataset.chatDel })) paint(); return; }
      const mod = t.closest('[data-chat-mod]');
      if (mod) return openMod(mod.dataset.chatMod);
      const ma = t.closest('[data-chat-modact]');
      if (ma) return modAct(ma.dataset.chatModact);
      const um = t.closest('[data-chat-unmute]');
      if (um) { const d = await modPost({ action: 'unmute', key: um.dataset.chatUnmute }); if (d) { mutes = d.mutes || []; flash(((d.done && d.done.name) || 'They') + ' can chat again.'); } return; }
      if (menu && !t.closest('.cb-chat-pop')) { menu = null; paint(); }
    });
    root.addEventListener('submit', async e => {
      e.preventDefault();
      if (e.target.matches('[data-chat-uname]')) {
        const v = e.target.querySelector('input').value.trim();
        const d = await socialPost({ action: 'username', username: v });
        if (d) { social = d; if (data && data.social) data.social.username = d.me.username; flash('You’re ' + d.me.username + ' now!'); }
        else { const er = e.target.querySelector('.cb-chat-err'); const g = document.querySelector('.cb-chat-err'); if (er && g && g !== er) { er.textContent = g.textContent; er.hidden = false; } }
        return;
      }
      if (e.target.matches('[data-chat-dmform]')) {
        const input = root.querySelector('#cb-chat-input');
        const text = input.value.trim();
        if (!text || !dmWith) return;
        const d = await socialPost({ action: 'dm', id: dmWith, body: text });
        if (d) { dm = d; input.value = ''; paint(); const l = root.querySelector('.cb-chat-list'); if (l) l.scrollTop = l.scrollHeight; }
        return;
      }
      const input = root.querySelector('#cb-chat-input');
      const text = input.value.trim();
      if (!text) return;
      const btn = root.querySelector('.cb-chat-send');
      btn.disabled = true;
      menu = null;
      if (await post({ action: 'send', body: text, ...(replyTo ? { replyTo: replyTo.id } : {}) })) {
        root.querySelector('#cb-chat-input').value = ''; replyTo = null; unseenBelow = 0;
        paint();
        const l = root.querySelector('.cb-chat-list'); if (l) l.scrollTop = l.scrollHeight;
      }
      const b2 = root.querySelector('.cb-chat-send');
      if (b2) b2.disabled = false;
    });
    // Closed on every fresh visit; stays open while moving between pages in the same tab.
    if (session.get('open') === '1') setOpen(true, false); else { load(); poll(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
