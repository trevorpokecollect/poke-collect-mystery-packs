/*
 * Cardbit standalone site: app-style navigation on phones (Trevor, Nov 26 2026; rearranged Dec 3 2026).
 *
 * - A slim bottom tab bar replaces the header's menu row: Packs, Pokédex, Card Shop, Account, and the player's own
 *   framed icon with its level (Rewards) at the bottom right. Help left the tab bar (Dec 3): Ask Latch and the footer
 *   still reach it. Account opens the same account menu + notifications panel as the header button (above the bar).
 * - Pack Pass moved from the tab bar into the header (where the account button was) on phones.
 * - The round floating buttons (Chat, Friends, Daily Giveaway, Ask Latch, Daily Rewards) become small, static buttons
 *   in one slim row just above the tab bar. Each widget keeps its own button and panel; this script only places
 *   the buttons (inline !important styles beat the widgets' own measured offsets). Ask Latch wears a "?" badge, and
 *   the Daily Giveaway button a "!" badge until today's entry is in.
 *
 * Phones only (max-width 640px, same breakpoint as the widgets). Wider screens keep the header menu and the
 * widgets' own corners. Styles: public/site/css/cardbit-site-appnav.css.
 */
(function () {
  'use strict';
  if (window.CardbitAppNav) return;
  // The Sparks number in the header, in real time (Trevor, Dec 29 2026: "If it doesn't update in real time we need to fix").
  // Anything that earns or spends Sparks without a page load calls CardbitSparks.sync(): it reads the balance from the server
  // and writes it in the header. While a just opened pack is face down the store script keeps the old number (no spoilers).
  // Coming back to the tab, or with the Back button, asks too.
  window.CardbitSparks = (() => {
    let timer = 0, last = 0;
    async function read(tries) {
      const R = window.CardbitRevealRewards, ticket = R?.sparksTicket?.();
      last = Date.now();
      try {
        const r = await fetch('/api/store/state?lite=1', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
        const n = r.ok ? (await r.json())?.account?.sparks : null;
        if (!Number.isFinite(n)) return;
        const shown = R?.sparksNow ? R.sparksNow(n, ticket) : n;
        if (shown == null) { if (tries < 5) sync(2000, tries + 1); return; }
        const v = shown.toLocaleString('en-US');
        for (const el of document.querySelectorAll('[data-sparks-balance]')) el.textContent = v;
        for (const el of document.querySelectorAll('.cb-sparks-link')) el.setAttribute('aria-label', 'Sparks, Balance ' + v);
      } catch (e) { /* offline: the next page load reads it */ }
    }
    function sync(wait = 0, tries = 0) { clearTimeout(timer); timer = setTimeout(() => read(tries), wait); }
    const back = () => { if (!document.hidden && document.documentElement.classList.contains('cb-member') && Date.now() - last > 20000) sync(); };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', e => { if (e.persisted) { last = 0; back(); } });
    document.addEventListener('cardbit:topup-credited', () => sync()); // a first top-up unlocks waiting Sparks
    return Object.freeze({ sync: () => sync() });
  })();
  const PHONE = window.matchMedia('(max-width: 640px)');
  const html = document.documentElement;

  // Cardbit nav icons (Trevor picked Nov 26 2026): small renders of the site's own art: a real Mystery pack, a glowing
  // Legendary card, two Cardbit cards, the gold Cardbit coin (Pack Pass) and a help bubble. Gray when idle, full color
  // when current (CSS). Files: public/site/img/nav/<id>.webp (192px, also used for the app designs; the site shows the 128px copies in img/nav/sm/).
  const ICON_V = 'r3';
  const icon = id => '<img class="cb-ic cb-ic-' + id + '" src="/site/img/nav/sm/' + id + '.webp?v=' + ICON_V + '" alt="" width="24" height="24" decoding="async">';
  // Rewards orb glyph (Dec 4 2026: a clean gift on apricot instead of the busy Latch art).
  const ORB_GIFT = '<svg class="cb-orb-ic" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="9" width="17" height="11.5" rx="2"/><path d="M2.5 9h19v3.5h-19zM12 9v11.5M12 9c-1.6-3.4-6-4.4-6-1.6C6 9 9.2 9 12 9zm0 0c1.6-3.4 6-4.4 6-1.6C18 9 14.8 9 12 9z"/></svg>';
  // Account tab icon (Trevor, Dec 12 2026: "draw these in code but better"): neon line art like the BitBots,
  // tinted glass fill + glow (CSS), instead of the plain outline person.
  const ME = '<svg class="cb-ic cb-ic-me cb-neon" width="27" height="27" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><circle cx="12" cy="8.6" r="3.6" fill="#00E6E1" fill-opacity=".16" stroke="#00E6E1"/><path d="M4.8 20.2c.9-3.9 3.8-6 7.2-6s6.3 2.1 7.2 6z" fill="#00E6E1" fill-opacity=".16" stroke="#00E6E1"/></svg>';
  // Phone tabs (Trevor, Dec 3 2026): Packs, Pokédex, Card Shop, Account, then the player's icon at the bottom right.
  // Chase moved to My Account (and out of the desktop header) the same day.
  // Dec 4 2026 "One Clean Bar": Rewards became a big raised orb in the middle of the bar (it merges the player tab
  // and the Daily Rewards circle), and the row of floating circles above the bar was replaced by one Social bubble.
  const TABS = [
    { id: 'packs', href: '/packs', label: 'Packs' },
    { id: 'pokedex', href: '/pokedex', label: 'Pokédex' },
    { id: 'rewards', href: '/rewards', label: 'Rewards', orb: true },
    { id: 'cards', href: '/shop', label: 'Cards', cards: true },
    { id: 'account', href: '/account', label: 'Account', account: true },
  ];
  // Cards (Trevor, Dec 13 2026: "I cannot even find the chase section anywhere on mobile... change the Card Shop button
  // to Cards for quick access to vault, shop, and trade"): the tab opens a menu like the Rewards orb: My Vault, Card
  // Shop, Chase, Trade. Every card page lights it.
  const ALIASES = { 'card-shop': 'cards', singles: 'cards', shop: 'cards', vault: 'cards', binder: 'cards', chase: 'cards', card: 'cards', friends: 'cards', trade: 'cards', 'ship-together': 'cards' };
  // Pack Pass sits in the header on phones (it was a tab before Dec 3 2026).
  const PASS = { href: '/pass', label: 'Pack Pass' };

  function current() {
    const seg = location.pathname.replace(/^\/+/, '').split('/')[0].toLowerCase();
    return ALIASES[seg] || seg;
  }

  let bar = null;
  function mountBar() {
    if (bar && bar.isConnected) return bar;
    bar = document.createElement('nav');
    bar.className = 'cb-tabbar';
    bar.setAttribute('aria-label', 'Main');
    bar.innerHTML = TABS.map(t =>
      '<a class="cb-tab cb-tab-' + t.id + '" href="' + t.href + '" data-tab="' + t.id + '" aria-label="' + t.label + '">' +
      (t.account ? '<span class="cb-tab-ic">' + ME + '<b class="cb-tab-n" hidden></b></span>'
        : t.orb ? '<span class="cb-orb">' + ORB_GIFT + '<b class="cb-orb-n" hidden></b></span>'
        : icon(t.cards ? 'shop' : t.id)) +
      '<span class="cb-tab-label">' + t.label + '</span></a>').join('');
    // Account: the header's account menu (signed in) opens above the bar; signed out it goes to sign-in like before.
    bar.querySelector('.cb-tab-account').addEventListener('click', e => {
      const menu = document.querySelector('.cbb-me');
      if (menu && window.CardbitBell && window.CardbitBell.toggle) { e.preventDefault(); window.CardbitBell.toggle(e.currentTarget); }
    });
    // Rewards orb (Trevor, Dec 4 2026): opens a small menu: Daily Rewards, Daily Giveaway, Rewards Profile.
    const orb = bar.querySelector('.cb-tab-rewards');
    orb.setAttribute('aria-haspopup', 'menu');
    orb.setAttribute('aria-controls', 'cb-rewards-menu');
    orb.addEventListener('click', e => { e.preventDefault(); toggleMenu('rewards'); });
    const cards = bar.querySelector('.cb-tab-cards');
    cards.setAttribute('aria-haspopup', 'menu');
    cards.setAttribute('aria-controls', 'cb-cards-menu');
    cards.setAttribute('aria-expanded', 'false');
    cards.setAttribute('aria-label', 'Cards Menu');
    cards.addEventListener('click', e => { e.preventDefault(); toggleMenu('cards'); });
    document.body.append(bar);
    syncAccount(); syncPlayer();
    return bar;
  }
  // Account tab mirrors the header account button: its unread count, and Sign In while signed out.
  function syncAccount() {
    const tab = bar && bar.querySelector('.cb-tab-account');
    if (!tab) return;
    const menu = document.querySelector('.cbb-me');
    const signin = document.querySelector('.cb-account .cb-binder-link');
    const label = menu ? 'Account' : 'Sign In';
    if (!menu && signin && signin.getAttribute('href')) tab.setAttribute('href', signin.getAttribute('href'));
    const span = tab.querySelector('.cb-tab-label');
    if (span.textContent !== label) span.textContent = label;
    const c = menu && menu.querySelector('.cbb-count');
    const n = tab.querySelector('.cb-tab-n');
    const txt = c && !c.hidden ? c.textContent : '';
    n.hidden = !txt; if (n.textContent !== txt) n.textContent = txt;
    if (!menu) tab.setAttribute('aria-label', label);
    else if (!tab.hasAttribute('aria-expanded')) tab.setAttribute('aria-label', txt ? 'Account Menu, ' + txt + ' New Notifications' : 'Account Menu');
    if (menu) tab.setAttribute('aria-haspopup', 'dialog'); else tab.removeAttribute('aria-haspopup');
  }
  // Player tab: the header's framed icon + level (cardbit-rewards-nav.js). Until it loads, and on pages that don't
  // draw it, the tab reuses the last one seen this session (signed in only); signed out it shows the Daily Rewards art.
  const FACE_KEY = 'cbAppNavFace';
  function syncPlayer() {
    const tab = bar && bar.querySelector('.cb-tab-rewards');
    if (!tab) return;
    const src = document.querySelector('#cardbit-store .cbr-nav');
    let html = '', label = 'Rewards';
    if (src) {
      const cl = src.cloneNode(true); cl.querySelector('.cbr-nav-n')?.remove(); // desktop count pip isn't part of the face
      html = cl.innerHTML; label = src.getAttribute('aria-label') || label;
      try { sessionStorage.setItem(FACE_KEY, JSON.stringify({ html, label })); } catch (e) { /* private mode */ }
    } else if (document.querySelector('.cbb-me') || !document.getElementById('cardbit-store')) {
      try { const saved = JSON.parse(sessionStorage.getItem(FACE_KEY) || 'null'); if (saved) { html = saved.html; label = saved.label; } } catch (e) { /* none */ }
    }
    // The orb's caption is the player's level (apricot), or "Rewards" until there is one.
    const tmp = document.createElement('span'); tmp.innerHTML = html;
    const lv = tmp.querySelector(':scope > span:last-child:not(.cbpf-mini):not(.cbr-mini)');
    const cap = tab.querySelector('.cb-tab-label'), text = lv ? lv.textContent.trim() : 'Rewards';
    if (cap.textContent !== text) cap.textContent = text;
    // Badge: the Daily Rewards count, plus one while today's giveaway entry isn't in.
    const lb = document.querySelector('.cb-launch .cb-launch-badge');
    const n = (lb && !lb.hidden ? parseInt(lb.textContent, 10) || 0 : 0) + (gwNeeds && giveawayButton() ? 1 : 0);
    const nb = tab.querySelector('.cb-orb-n'), nt = n > 9 ? '9+' : String(n);
    nb.hidden = !n; if (nb.textContent !== nt) nb.textContent = nt;
    level = lv ? text : '';
    rewardsReady = lb && !lb.hidden ? parseInt(lb.textContent, 10) || 0 : 0;
    const open = !!(menus.rewards && !menus.rewards.hidden), lopen = !!document.querySelector('.cb-launch.is-open');
    tab.setAttribute('aria-expanded', String(open || lopen));
    const al = 'Rewards Menu' + (lv ? ', ' + text : '') + (n ? ', ' + n + ' Ready' : '');
    if (tab.getAttribute('aria-label') !== al) tab.setAttribute('aria-label', al);
    syncHeadBadge(n, al, open);
    tab.classList.toggle('has-level', !!lv);
    // The orb wears the player's own framed icon when signed in (Trevor, Dec 4 2026), else the gift.
    const orbBox = tab.querySelector('.cb-orb');
    if (lv) lv.remove();
    const face = tmp.innerHTML.trim();
    if (orbBox.dataset.face !== face) {
      orbBox.dataset.face = face;
      const badge = orbBox.querySelector('.cb-orb-n');
      orbBox.innerHTML = face ? '<span class="cb-orb-face">' + face + '</span>' : ORB_GIFT;
      orbBox.append(badge);
      orbBox.classList.toggle('has-face', !!face);
    }
  }
  // Desktop header level badge (Trevor, Dec 12 2026: "desktop needs the same features and ease of navigation"): it opens
  // the same Rewards menu as the phone orb (Daily Rewards, Daily Giveaway, Rewards Profile, My BitBots), dropping down
  // under the badge, and wears the same "ready" count. Ctrl/Cmd-click (or no script) still goes to /rewards.
  function syncHeadBadge(n, al, open) {
    const nt = n > 9 ? '9+' : String(n);
    for (const a of document.querySelectorAll('#cardbit-store .cbr-nav')) {
      if (a.getAttribute('aria-haspopup') !== 'menu') { a.setAttribute('aria-haspopup', 'menu'); a.setAttribute('aria-controls', 'cb-rewards-menu'); }
      const ex = String(!PHONE.matches && open);
      if (a.getAttribute('aria-expanded') !== ex) a.setAttribute('aria-expanded', ex);
      if (a.getAttribute('aria-label') !== al) a.setAttribute('aria-label', al);
      let b = a.querySelector('.cbr-nav-n');
      if (!b) { b = document.createElement('b'); b.className = 'cbr-nav-n'; b.setAttribute('aria-hidden', 'true'); a.append(b); }
      // Only touch what changed: the store's MutationObserver re-runs this on any attribute write inside the header.
      if (b.hidden !== !n) b.hidden = !n;
      if (b.textContent !== nt) b.textContent = nt;
    }
  }
  const headBadge = () => [...document.querySelectorAll('#cardbit-store .cbr-nav')].find(a => a.offsetParent) || null;
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('#cardbit-store .cbr-nav');
    if (!a || PHONE.matches || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    toggleMenu('rewards', a);
  }, true);
  document.addEventListener('submit', e => { if (e.target && e.target.matches && e.target.matches('form[action="/sign-out"]')) { try { sessionStorage.removeItem(FACE_KEY); sessionStorage.removeItem('cbStoreSnap'); localStorage.removeItem('cbMember'); } catch (err) { /* */ } } }, true);
  // Steady header (Dec 5 2026): remember how wide this member's balance, Sparks and account buttons were, so the next
  // page keeps that room from the first frame (the inline head script reads cbHeadW) and nothing slides when they fill in.
  function saveHeadWidths() {
    try {
      if (!document.documentElement.classList.contains('cb-member')) return;
      const acc = document.querySelector('.cb-head .cb-account');
      const sp = acc && acc.querySelector('.cb-sparks-link:not([hidden])'), bal = acc && acc.querySelector('.cb-balance');
      if (!sp || !bal || !sp.offsetWidth) return;
      const els = [acc, sp, bal], old = els.map(e => e.style.minWidth);
      els.forEach(e => { e.style.minWidth = '0px'; });
      const w = { b: Math.ceil(bal.getBoundingClientRect().width), s: Math.ceil(sp.getBoundingClientRect().width), a: Math.ceil(acc.getBoundingClientRect().width) };
      els.forEach((e, i) => { e.style.minWidth = old[i]; });
      const key = PHONE.matches ? 'p' : innerWidth < 1100 ? 't' : 'd';
      const all = JSON.parse(localStorage.getItem('cbHeadW') || '{}'); all[key] = w;
      localStorage.setItem('cbHeadW', JSON.stringify(all));
    } catch (e) { /* private mode */ }
  }
  setTimeout(saveHeadWidths, 3000); setTimeout(saveHeadWidths, 9000);
  document.addEventListener('submit', e => { if (e.target && e.target.matches && e.target.matches('form[action="/sign-out"]')) { try { localStorage.removeItem('cbHeadW'); } catch (err) { /* */ } } }, true);
  // Header Pack Pass button (phones only, CSS): replaces the account button there.
  function mountHeaderPass() {
    for (const nav of document.querySelectorAll('.cb-account')) {
      if (nav.querySelector('.cb-head-pass')) continue;
      const a = document.createElement('a');
      a.className = 'cb-head-pass';
      a.href = PASS.href;
      a.setAttribute('aria-label', PASS.label);
      a.innerHTML = '<img src="/site/img/nav/sm/pass.webp?v=' + ICON_V + '" alt="" width="22" height="22" decoding="async"><span>Pass</span>';
      nav.append(a);
    }
    const onPass = current() === 'pass';
    for (const a of document.querySelectorAll('.cb-head-pass')) {
      if (onPass) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
  }

  // ---- Daily Giveaway "not entered yet" badge (phones) ----------------------------------------------------------
  // Asks /api/giveaway?view=prompt once per page (and again after the giveaway panel closes); hidden once today's
  // entry is in, while the giveaway is paused, or when the account is on hold. Signed-out visitors see it too.
  let gwNeeds = false, gwLoading = false, gwLoaded = false;
  async function loadGiveaway() {
    if (gwLoading || !(PHONE.matches || window.matchMedia('(min-width: 641px)').matches)) return;
    gwLoading = true;
    try {
      // The light "prompt" view: today's window + whether this account's entry is in (signed out = not entered).
      const r = await fetch('/api/giveaway?view=prompt', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      const d = r.ok ? await r.json() : null;
      gwNeeds = !!(d && d.enabled === true && !d.held && d.entered !== true);
    } catch (e) { gwNeeds = false; }
    gwLoading = false; gwLoaded = true;
    markGiveaway();
  }
  function markGiveaway() {
    const s = document.querySelector('.cbg-shortcut');
    const btn = s && (s.querySelector('[data-giveaway-open]') || s);
    if (!btn) return;
    let dot = s.querySelector('.cb-gw-dot');
    if (!dot) { dot = document.createElement('span'); dot.className = 'cb-gw-dot'; dot.setAttribute('aria-hidden', 'true'); dot.textContent = '!'; s.append(dot); }
    dot.hidden = !gwNeeds;
    // Desktop's Daily Rewards panel shows its Daily Giveaway row with "!" from this (cardbit-site-play.js).
    if (window.cbGwNeeds !== gwNeeds) { window.cbGwNeeds = gwNeeds; window.dispatchEvent(new Event('cardbit:gw-needs')); }
    if (!btn.dataset.cbBaseLabel) btn.dataset.cbBaseLabel = btn.getAttribute('aria-label') || (btn.textContent || '').trim() || 'Daily Giveaway';
    btn.setAttribute('aria-label', btn.dataset.cbBaseLabel + (gwNeeds ? ', Not Entered Today' : ''));
    syncPlayer();
  }
  window.addEventListener('cardbit:daily-entered', () => { gwNeeds = false; markGiveaway(); });

  // Desktop header (Trevor, Dec 13 2026, same features on desktop): "Card Shop" becomes "Cards", a drop-down with the
  // same four rows as the phone tab. Ctrl/Cmd-click (or no script) still goes to the Card Shop.
  const headCardLinks = () => [...document.querySelectorAll('#cardbit-store .cb-nav a.cb-navlink')].filter(a => a.querySelector('.cb-nav-shop'));
  const headCards = () => headCardLinks().find(a => a.offsetParent) || null;
  function syncHeadCards() {
    const on = current() === 'cards', open = !!(menus.cards && !menus.cards.hidden && menus.cards.classList.contains('is-desk'));
    for (const a of headCardLinks()) {
      a.classList.add('cb-nav-cards');
      if (a.getAttribute('aria-haspopup') !== 'menu') { a.setAttribute('aria-haspopup', 'menu'); a.setAttribute('aria-controls', 'cb-cards-menu'); }
      const ex = String(open);
      if (a.getAttribute('aria-expanded') !== ex) a.setAttribute('aria-expanded', ex);
      const t = [...a.children].find(c => c.tagName === 'SPAN' && !c.classList.contains('cb-nav-icon'));
      if (t && t.textContent !== 'Cards') t.textContent = 'Cards';
      if (on && a.getAttribute('aria-current') !== 'page') a.setAttribute('aria-current', 'page');
      else if (!on && a.hasAttribute('aria-current')) a.removeAttribute('aria-current');
    }
  }
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('#cardbit-store .cb-nav a.cb-nav-cards');
    if (!a || PHONE.matches || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    toggleMenu('cards', a);
  }, true);

  function markCurrent() {
    syncHeadCards();
    if (!bar) return;
    const cur = current();
    for (const a of bar.querySelectorAll('.cb-tab')) {
      if (a.dataset.tab === cur) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  }

  // Desktop header (and any page header): swap the old one-color mask icons for the same set.
  function upgradeHeaderIcons() {
    for (const span of document.querySelectorAll('.cb-nav .cb-nav-icon:not(.cb-ic-host)')) {
      const id = (span.className.match(/cb-nav-(packs|pokedex|chase|shop|help|partners|pass)\b/) || [])[1];
      if (!id) continue;
      span.classList.add('cb-ic-host');
      span.innerHTML = icon(id);
    }
  }

  // ---- Social bubble (phones, Dec 4 2026 "One Clean Bar") -------------------------------------------------------
  // One round button above the tab bar, at the right, replaces the row of Chat, Friends, Daily Giveaway, Ask Latch and
  // Daily Rewards circles. It opens a small menu: Live Chat, Friends & Trades, Ask Latch. Each widget keeps its own
  // panel; their own buttons are only hidden (CSS) and clicked from here. Daily Rewards and the Daily Giveaway moved
  // to the Rewards orb in the tab bar. Badge = unread chat + waiting friend requests.
  const SVG = (d, w) => '<svg viewBox="0 0 24 24" width="' + (w || 20) + '" height="' + (w || 20) + '" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  const I_CHAT = '<path d="M4 5h16v11H9l-5 4z"/>';
  const I_FRIENDS = '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.6c2.6.2 4.4 1.9 5 4.9"/>';
  const I_HELP = '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/>';
  let friendsN = 0, friendsAsked = false;
  function askFriends() {
    if (friendsAsked || !document.querySelector('.cbb-me')) return;
    friendsAsked = true;
    fetch('/api/social', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(r => (r.ok ? r.json() : null)).then(d => { friendsN = (d && d.friends && d.friends.incoming && d.friends.incoming.length) || 0; syncSocial(); }).catch(() => {});
  }
  const chatBtn = () => document.querySelector('.cb-chat-btn');
  const helpBtn = () => document.querySelector('.cb-help .cb-help-btn');
  function giveawayButton() {
    const s = document.querySelector('.cbg-shortcut');
    return s && !s.hidden ? (s.querySelector('[data-giveaway-open]') || s) : null;
  }
  let social = null, level = '', rewardsReady = 0;
  const menus = {};
  // icon: SVG path data (plain line icon), { svg } (full neon SVG) or { bot: true } (the player's own BitBot).
  const SVG_ROW = (k, icon, label, sub, extra, href) => (href ? '<a role="menuitem" href="' + href + '"' : '<button type="button" role="menuitem"') + ' data-item="' + k + '">' +
    (icon && icon.svg ? icon.svg : icon && icon.bot ? myBot() : SVG(icon)) +
    '<span class="cb-mi-t"><span>' + label + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>' + (extra || '') + (href ? '</a>' : '</button>');
  // Rewards menu icons (Trevor, Dec 12 2026: "draw these in code but better"): neon line art in the BitBots' style,
  // apricot + Latch cyan, tinted glass fill, glow from CSS (.cb-neon). My BitBots shows a real BitBot.
  const I_STAR = { svg: '<svg class="cb-neon" width="28" height="28" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="M11.2 3.8l2.3 4.6 5.1.75-3.7 3.6.88 5.1-4.58-2.4-4.58 2.4.88-5.1-3.7-3.6 5.1-.75z" fill="#FFB65C" fill-opacity=".16" stroke="#FFB65C"/><path d="M19.6 2.6l.55 1.45 1.45.55-1.45.55-.55 1.45-.55-1.45-1.45-.55 1.45-.55z" fill="#00E6E1" stroke="#00E6E1" stroke-width=".9"/><circle cx="19.8" cy="18.6" r=".95" fill="#00E6E1" stroke="none"/></svg>' };
  const I_GIFT_N = { svg: '<svg class="cb-neon" width="28" height="28" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><rect x="4.6" y="11.2" width="14.8" height="9.3" rx="1.6" fill="#FFB65C" fill-opacity=".16" stroke="#FFB65C"/><rect x="3.3" y="7.8" width="17.4" height="3.6" rx="1.2" fill="#FFB65C" fill-opacity=".16" stroke="#FFB65C"/><path d="M12 7.8v12.7" stroke="#00E6E1"/><path d="M12 7.6c-1-2.7-4.7-3.7-5-1.5-.2 1.7 2.7 1.7 5 1.5zM12 7.6c1-2.7 4.7-3.7 5-1.5.2 1.7-2.7 1.7-5 1.5z" fill="#00E6E1" fill-opacity=".16" stroke="#00E6E1" stroke-width="1.5"/></svg>' };
  const I_MEDAL = { svg: '<svg class="cb-neon" width="28" height="28" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="M8.6 14.4l-2 6.4 2.7-.9 1.6 2 1.1-4.6M15.4 14.4l2 6.4-2.7-.9-1.6 2-1.1-4.6" fill="#00E6E1" fill-opacity=".16" stroke="#00E6E1" stroke-width="1.5"/><circle cx="12" cy="9.4" r="6.5" fill="#FFB65C" fill-opacity=".16" stroke="#FFB65C"/><path d="M9.3 10.6L12 7.9l2.7 2.7" stroke="#FFB65C" stroke-width="2"/></svg>' };
  const I_BOT = { bot: true };
  // Cards menu icons (Dec 13 2026): same neon line style as the Rewards menu, in Latch cyan.
  const NEON = d => ({ svg: '<svg class="cb-neon" width="28" height="28" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="#00E6E1" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">' + d + '</svg>' });
  const I_VAULT = NEON('<rect x="3.4" y="4.2" width="17.2" height="15" rx="2.2" fill="#00E6E1" fill-opacity=".16"/><circle cx="12" cy="11.7" r="3.3"/><path d="M12 8.4v1.3M12 13.7V15M8.7 11.7h1.3M14 11.7h1.3M6.6 19.2v1.4M17.4 19.2v1.4" stroke-width="1.5"/>');
  const I_SHOP = NEON('<rect x="8.2" y="3.4" width="11" height="15" rx="1.8" fill="#00E6E1" fill-opacity=".1" stroke-width="1.5" opacity=".7"/><rect x="4.8" y="5.8" width="11" height="15" rx="1.8" fill="#00E6E1" fill-opacity=".16"/><path d="M10.3 10.6l1.1 2.2 2.4.35-1.75 1.7.42 2.4-2.17-1.14-2.17 1.14.42-2.4-1.75-1.7 2.4-.35z" fill="#fff" fill-opacity=".9" stroke="#fff" stroke-width=".9"/>');
  const I_CHASE = NEON('<circle cx="12" cy="12" r="8" fill="#00E6E1" fill-opacity=".16"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r="1.2" fill="#fff" stroke="#fff"/><path d="M12 1.8v3.4M12 18.8v3.4M1.8 12h3.4M18.8 12h3.4" stroke-width="1.6"/>');
  const I_TRADE = NEON('<rect x="2.8" y="5" width="7.4" height="10.2" rx="1.4" fill="#00E6E1" fill-opacity=".16"/><rect x="13.8" y="8.8" width="7.4" height="10.2" rx="1.4" fill="#00E6E1" fill-opacity=".16"/><path d="M11.4 6.4h4.8l-1.7-1.7M12.6 17.6H7.8l1.7 1.7" stroke="#fff" stroke-width="1.6"/>');
  // My BitBots row (Trevor, Dec 12 2026: "an actual bitbot", then "get rid of the circle around the bitbot and make it
  // bigger"): the player's equipped BitBot (header Rewards badge picture), else Latch, drawn inline from its idle SVG
  // with the round backdrop, grid and floor shadow taken out and the view cropped to the bot. An idle pick keeps its
  // animation; a still pick (or Latch fallback) stays still.
  const botCache = {};
  function botSource() {
    const img = document.querySelector('#cardbit-store .cbr-nav img.cbr-mini');
    const src = (img && img.getAttribute('src')) || '';
    let m = src.match(/\/site\/img\/idles\/([\w-]+)\.svg/);
    if (m) return { url: '/site/img/idles/' + m[1] + '.svg', still: false };
    m = src.match(/\/cardbit-icon-([\w-]+)\.(?:svg|webp)/);
    return { url: '/site/img/idles/' + (m ? m[1] : 'latch') + '-aura.svg', still: true };
  }
  function myBot() {
    const b = botSource(), c = botCache[b.url];
    return '<span class="cb-mi-bot' + (b.still ? ' is-still' : '') + '" data-bot="' + b.url + '" aria-hidden="true">' + (c && c.svg ? c.svg : '') + '</span>';
  }
  function hydrateBot(menu) {
    const box = menu && menu.querySelector('.cb-mi-bot[data-bot]');
    if (!box || box.firstChild) return;
    const url = box.getAttribute('data-bot'), c = botCache[url] || (botCache[url] = {});
    if (!c.req) c.req = fetch(url, { credentials: 'same-origin' }).then(r => (r.ok ? r.text() : '')).catch(() => '');
    c.req.then(text => {
      if (!text || !box.isConnected) return;
      if (!c.svg) {
        const bare = text
          .replace(/<rect width="256" height="256" fill="url\(#(?:bg|grid)-[\w-]+\)"\/>/g, '')
          .replace(/<ellipse cx="128" cy="226" rx="60" ry="9" fill="#000" opacity="\.3"\/>/, '')
          .replace(/ width="256" height="256"/, ' width="30" height="30"')
          .replace(/ role="img"/, '').replace(/ aria-label="[^"]*"/, '');
        box.innerHTML = bare;
        const svg = box.querySelector('svg');
        if (!svg) return;
        try {
          const bb = svg.getBBox(), side = Math.max(bb.width, bb.height) * 1.04;
          if (side > 20) svg.setAttribute('viewBox', [bb.x + bb.width / 2 - side / 2, bb.y + bb.height / 2 - side / 2, side, side].map(n => Math.round(n)).join(' '));
        } catch (e) { /* not laid out yet: keep the full view */ }
        c.svg = box.innerHTML;
      } else box.innerHTML = c.svg;
    });
  }
  function menuEl(name) {
    if (menus[name] && menus[name].isConnected) return menus[name];
    const m = document.createElement('div');
    m.className = 'cb-pop-menu cb-' + name + '-menu';
    m.id = 'cb-' + name + '-menu';
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', name === 'rewards' ? 'Rewards' : name === 'cards' ? 'Cards' : 'Chat, Friends and Help');
    m.hidden = true;
    m.addEventListener('click', e => {
      const it = e.target.closest('[data-item]');
      if (!it) return;
      const k = it.dataset.item;
      if (it.tagName === 'A') { closeMenus(); return; } // plain links
      closeMenus();
      // Open the widget after this tap finishes. Clicking it synchronously let the same tap bubble on to the
      // widgets' own "tap outside closes me" listeners, which shut the Daily Rewards panel the instant it opened
      // (Dec 4 2026 support report: phones couldn't open Daily Rewards).
      setTimeout(() => {
        if (k === 'chat') chatBtn()?.click();
        else if (k === 'help') helpBtn()?.click();
        else if (k === 'daily') document.querySelector('.cb-launch .cb-launch-btn')?.click();
        else if (k === 'giveaway') giveawayButton()?.click();
      }, 0);
    });
    m.addEventListener('keydown', e => {
      const items = [...m.querySelectorAll('[role="menuitem"]')], i = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); closeMenus(true); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = items.length; items[(i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n]?.focus(); }
    });
    document.body.append(m);
    return (menus[name] = m);
  }
  // Desktop (Trevor, Dec 11 2026 declutter, item 3): the same bubble sits bottom-left on wider screens too, so Chat and
  // Ask Latch share one button; Daily Rewards stays bottom-right and carries the Daily Giveaway inside its panel.
  const DESK = window.matchMedia('(min-width: 761px)'); // same breakpoint as the cardbit-site.css desktop declutter block (Dec 11 2026 fix: 641-760px got an unstyled button)
  function mountSocial() {
    if (!(PHONE.matches || DESK.matches) || !(chatBtn() || helpBtn())) { if (social) { social.remove(); social = null; } return null; }
    if (!(social && social.isConnected)) {
      social = document.createElement('button');
      social.type = 'button';
      social.className = 'cb-social-btn';
      social.setAttribute('aria-haspopup', 'menu');
      social.setAttribute('aria-expanded', 'false');
      social.setAttribute('aria-controls', 'cb-social-menu');
      social.innerHTML = SVG(I_CHAT, 24) + '<b class="cb-social-n" hidden></b>';
      social.addEventListener('click', () => toggleMenu('social'));
      document.body.append(social);
    }
    askFriends();
    return social;
  }
  function chatUnread() {
    const u = document.querySelector('.cb-chat-unread');
    return u && !u.hidden ? parseInt(u.textContent, 10) || 0 : 0;
  }
  function syncSocial() {
    if (!social) return;
    const chat = chatUnread(), n = chat + friendsN;
    const b = social.querySelector('.cb-social-n'), t = n > 9 ? '9+' : String(n);
    b.hidden = !n; if (b.textContent !== t) b.textContent = t;
    const al = 'Chat, Friends and Help' + (chat ? ', ' + chat + ' Unread' : '') + (friendsN ? ', ' + friendsN + ' Friend Request' + (friendsN === 1 ? '' : 's') : '');
    if (social.getAttribute('aria-label') !== al) social.setAttribute('aria-label', al);
  }
  const pill = (t, warm) => '<b class="cb-mi-pill' + (warm ? ' is-warm' : '') + '">' + t + '</b>';
  function fillMenu(name) {
    const m = menuEl(name);
    if (name === 'social') {
      const chat = chatUnread();
      m.innerHTML =
        (chatBtn() ? SVG_ROW('chat', I_CHAT, 'Live Chat', '', chat ? pill(chat > 99 ? '99+' : chat) : '') : '') +
        (document.querySelector('.cbb-me') || chatBtn() ? SVG_ROW('friends', I_FRIENDS, 'Friends &amp; Trades', '', friendsN ? pill(friendsN) : '', '/friends') : '') +
        (helpBtn() ? SVG_ROW('help', I_HELP, 'Ask Latch (Help)', '') : '');
    } else if (name === 'cards') {
      const signedIn = !!document.querySelector('.cbb-me');
      m.innerHTML =
        SVG_ROW('vault', I_VAULT, 'My Vault', signedIn ? 'Your Cards, Sell Back & Ship' : 'Sign In to See Your Cards', '', '/vault') +
        SVG_ROW('shop', I_SHOP, 'Card Shop', 'Buy Singles With Cardbits', '', '/shop') +
        SVG_ROW('chase', I_CHASE, 'Chase', 'Top Cards & Your Want List', '', '/chase') +
        SVG_ROW('trade', I_TRADE, 'Trade Market', 'Every Card Up for Trade', '', '/trade');
      const cur = location.pathname.replace(/^\/+/, '').split('/')[0].toLowerCase();
      const here = { shop: 'shop', 'card-shop': 'shop', singles: 'shop', vault: 'vault', binder: 'vault', chase: 'chase', friends: 'trade', trade: 'trade' }[cur];
      const it = here && m.querySelector('[data-item="' + here + '"]');
      if (it) it.setAttribute('aria-current', 'page');
    } else {
      // Daily Rewards opens its panel when it's on the page (signed in), else the Rewards page; the giveaway opens its
      // dialog, or the home page's when this page doesn't have it.
      const launch = document.querySelector('.cb-launch .cb-launch-btn'), gw = giveawayButton();
      m.innerHTML =
        SVG_ROW('daily', I_STAR, 'Daily Rewards', rewardsReady ? 'Ready to Claim' : 'Check In & Spin', rewardsReady ? pill(rewardsReady, true) : '', launch ? '' : '/rewards') +
        SVG_ROW('giveaway', I_GIFT_N, 'Daily Giveaway', gwNeeds ? 'Enter Free Today' : 'Free Daily Entry', gwNeeds ? pill('!', true) : '', gw ? '' : '/?giveaway=open') +
        SVG_ROW('profile', I_MEDAL, 'Rewards Profile', (level ? level + ' · ' : '') + 'XP, Badges & Missions', '', '/rewards') +
        SVG_ROW('bitbots', I_BOT, 'My BitBots', 'Collect, Equip & Customize', '', '/bitbots');
      requestAnimationFrame(() => hydrateBot(m));
    }
  }
  const rewardsBtn = () => (PHONE.matches ? bar && bar.querySelector('.cb-tab-rewards') : headBadge());
  const cardsBtn = () => (PHONE.matches ? bar && bar.querySelector('.cb-tab-cards') : headCards());
  const menuBtn = name => (name === 'social' ? social : name === 'cards' ? cardsBtn() : rewardsBtn());
  function toggleMenu(name, anchor) {
    const m = menuEl(name);
    if (!m.hidden) return closeMenus(true);
    closeMenus();
    fillMenu(name);
    // Desktop: drop down under the header badge, right edges lined up (Cards: under its header link, left edges lined up).
    const desk = name !== 'social' && !PHONE.matches && !!anchor;
    m.classList.toggle('is-desk', desk);
    m.style.top = ''; m.style.right = ''; m.style.left = '';
    if (desk) {
      const r = anchor.getBoundingClientRect();
      m.style.top = Math.round(r.bottom + scrollY + 8) + 'px';
      if (name === 'cards') m.style.left = Math.max(12, Math.round(r.left + scrollX)) + 'px';
      else m.style.right = Math.max(12, Math.round(document.documentElement.clientWidth - r.right)) + 'px';
    }
    m.hidden = false;
    const btn = menuBtn(name);
    btn && btn.setAttribute('aria-expanded', 'true');
    m.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
  }
  function closeMenus(focusBack) {
    for (const [name, m] of Object.entries(menus)) {
      if (!m || m.hidden) continue;
      m.hidden = true;
      const btn = menuBtn(name);
      if (btn) { btn.setAttribute('aria-expanded', 'false'); if (focusBack) btn.focus({ preventScroll: true }); }
    }
  }
  const closeSocial = closeMenus;
  document.addEventListener('pointerdown', e => {
    const t = e.target;
    if (Object.values(menus).some(m => m && !m.hidden && m.contains(t))) return;
    if ((social && social.contains(t)) || (bar && bar.querySelector('.cb-tab-rewards, .cb-tab-cards') && [...bar.querySelectorAll('.cb-tab-rewards, .cb-tab-cards')].some(b => b.contains(t))) || (t.closest && t.closest('#cardbit-store :is(.cbr-nav, .cb-nav-cards)'))) return;
    closeMenus();
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenus(true); });

  // Fast page switching (Trevor, Dec 13 2026: "swapping page to page is a little slow"). The storefront draws Home,
  // Packs, Card Shop, My Account, My Vault, Chase… itself, so its own header links switch instantly without a reload.
  // Links outside it (phone tab bar, account and Rewards menus, footer, notifications) were plain links: every tap
  // reloaded the whole site and waited for the account again (~1-1.5 s). On a storefront page they now take the same
  // in-app route. Pages the storefront doesn't draw (Rewards, Pokédex, Pass…) still load normally.
  // Kill switch: SITE_FAST_NAV=off (shell.server.ts writes data-fast-nav="off" on <html>).
  const IN_APP = new Set(['', 'packs', 'chase', 'card', 'shop', 'ship-together', 'account', 'shipments', 'vault', 'binder', 'openings', 'cardbits', 'help', 'collector-profiles']);
  function inAppRoute(a) {
    if (html.dataset.fastNav === 'off') return null;
    const store = document.getElementById('cardbit-store');
    const ctx = window.CardbitStoreContext;
    // Only the full storefront (not the standalone pages that borrow its header), and only once it has mounted.
    if (!store || !ctx || typeof ctx.go !== 'function' || store.classList.contains('cb-standalone')) return null;
    // Pages the server answered specially keep their own first render.
    if (store.dataset.notFound || store.dataset.packEnded) return null;
    if ((a.target && a.target !== '_self') || a.hasAttribute('download') || a.dataset.cbRoute != null) return null;
    let u;
    try { u = new URL(a.href, location.href); } catch (e) { return null; }
    // Same site, a plain page address (query strings and #anchors open panels or jump: leave those to the browser).
    if (u.origin !== location.origin || u.search || u.hash) return null;
    const route = u.pathname.replace(/^\/+|\/+$/g, '');
    const parts = route.toLowerCase().split('/');
    // /account/limits, /account/delete, /account/discord are server pages of their own.
    if (parts[0] === 'account' && parts.length > 1) return null;
    return IN_APP.has(parts[0]) ? route : null;
  }
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest && e.target.closest('a[href]');
    const route = a && inAppRoute(a);
    if (route == null) return;
    e.preventDefault();
    // A purchase or Sell Back in flight: stay put, like the storefront's own links do.
    if (window.CardbitStoreContext.busy && window.CardbitStoreContext.busy()) return;
    closeMenus();
    try { window.CardbitStoreContext.go(route); } catch (err) { location.assign(a.href); }
  });

  // Keep the orb and bubble badges in step with the widgets.
  function watchWidgets() {
    for (const el of [document.querySelector('.cb-launch'), chatBtn()]) {
      if (!el || el.dataset.cbAppWatch) continue;
      el.dataset.cbAppWatch = '1';
      let q = false;
      new MutationObserver(() => {
        if (q) return; q = true;
        requestAnimationFrame(() => { q = false; syncPlayer(); syncSocial(); });
      }).observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'aria-expanded'] });
    }
  }

  // Pack openings play full screen: no bars while the pack is being opened.
  const immersive = () => /^\/open(\/|$)/.test(location.pathname);
  function layout() {
    const on = PHONE.matches && !!bar;
    html.classList.toggle('cb-app', on);
    html.classList.toggle('cb-app-immersive', on && immersive());
    // Older builds placed the widget buttons in a row with inline styles; clear any left over.
    for (const el of document.querySelectorAll('.cb-dock-item')) {
      for (const p of ['left', 'right', 'top', 'bottom', 'transform', 'translate']) el.style.removeProperty(p);
      el.classList.remove('cb-dock-item');
    }
    html.classList.toggle('cb-desk-social', !on && DESK.matches && !!(chatBtn() || helpBtn()));
    if (on || DESK.matches) { mountSocial(); syncSocial(); watchWidgets(); }
    else { closeMenus(); }
    // The desktop Rewards drop-down is placed once when it opens; a resize (or switching to the phone layout) closes it.
    if (Object.values(menus).some(m => m && !m.hidden && m.classList.contains('is-desk')) && (PHONE.matches || lastW !== innerWidth)) closeMenus();
    lastW = innerWidth;
  }
  let lastW = innerWidth;

  // ---- Back to Results (Trevor, Dec 3 2026) ---------------------------------------------------------------------
  // Tapping a card on a pack's results opens its card page. That page gets a Back to Results button, and returning
  // to the opening jumps straight to the saved results instead of playing the reveal again. Both only re-show the
  // stored opening: nothing here asks the server for anything.
  const BTR_KEY = 'cbBackToResults', SEEN_KEY = 'cbResultsSeen';
  const ss = (k, v) => { try { if (v === undefined) return JSON.parse(sessionStorage.getItem(k) || 'null'); sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } return null; };
  const BackToResults = {
    mark(openingId, copyId) {
      if (!openingId || !copyId) return;
      ss(BTR_KEY, { openingId: String(openingId), copyId: String(copyId), from: location.pathname + location.search });
      const seen = (ss(SEEN_KEY) || []).filter(x => x !== String(openingId)).slice(-19);
      seen.push(String(openingId)); ss(SEEN_KEY, seen);
    },
    seen(openingId) { return (ss(SEEN_KEY) || []).includes(String(openingId)); },
  };
  window.CardbitBackToResults = BackToResults;
  function backButton() {
    // The storefront shows binder/<copy> routes at /vault/<copy>; accept both (before Dec 3 2026 only /binder/ matched,
    // so the button never appeared).
    const m = location.pathname.match(/^\/(?:binder|vault)\/(?!opening\/)([^/]+)\/?$/);
    const saved = ss(BTR_KEY);
    const main = document.querySelector('#cardbit-store main');
    const old = document.querySelector('.cb-back-results');
    if (!m || !saved || decodeURIComponent(m[1]) !== saved.copyId || !main) { if (old && !(m && saved)) old.remove(); return; }
    if (old && main.contains(old)) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'cb-back-results';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg><span>Back to Results</span>';
    b.addEventListener('click', () => {
      if (history.length > 1) history.back(); else location.assign(saved.from || '/openings/' + encodeURIComponent(saved.openingId));
    });
    main.prepend(b);
  }

  let queued = false;
  function update() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!document.body) return;
      mountBar();
      markCurrent();
      upgradeHeaderIcons();
      mountHeaderPass();
      syncAccount();
      syncPlayer();
      layout();
      if (!gwLoaded) loadGiveaway(); else markGiveaway();
      backButton();
    });
  }

  // The storefront routes with history.pushState; follow it so the right tab lights up.
  for (const m of ['pushState', 'replaceState']) {
    const orig = history[m];
    history[m] = function () { const r = orig.apply(this, arguments); update(); return r; };
  }
  window.addEventListener('popstate', update);
  window.addEventListener('cardbit:storefront-rendered', update);
  window.addEventListener('resize', update);
  if (PHONE.addEventListener) PHONE.addEventListener('change', update);
  function start() {
    update();
    // The storefront redraws its header on every route; re-apply the icons when it does.
    const store = document.getElementById('cardbit-store');
    // Also mirror the account button (count, sign-in state) and the player's framed icon whenever they change.
    if (store) new MutationObserver(() => {
      if (store.querySelector('.cb-nav .cb-nav-icon:not(.cb-ic-host)') || [...store.querySelectorAll('.cb-account')].some(n => !n.querySelector('.cb-head-pass'))) update();
      else { syncAccount(); syncPlayer(); }
    }).observe(store, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'aria-label'] });
    // The giveaway panel closing may mean a new entry: ask again.
    document.addEventListener('close', e => { if (e.target && e.target.matches && e.target.matches('dialog[data-cbg-dialog]')) { gwLoaded = false; loadGiveaway(); } }, true);
    // Widgets mount (and the giveaway shortcut shows/hides) after load; re-place when the body changes.
    new MutationObserver(muts => {
      for (const m of muts) {
        if (m.type === 'attributes' || [...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === 1 && !n.classList?.contains('cb-tabbar') && !n.classList?.contains('cb-dockbar') && !n.classList?.contains('cb-social-btn') && !n.classList?.contains('cb-social-menu'))) { update(); return; }
      }
    }).observe(document.body, { childList: true, attributes: true, attributeFilter: ['hidden'], subtree: false });
    // The giveaway shortcut toggles [hidden] on itself.
    const watchShortcut = () => { const s = document.querySelector('.cbg-shortcut'); if (s && !s.dataset.cbDockWatch) { s.dataset.cbDockWatch = '1'; new MutationObserver(update).observe(s, { attributes: true, attributeFilter: ['hidden'] }); } };
    watchShortcut();
    new MutationObserver(watchShortcut).observe(document.body, { childList: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  window.CardbitAppNav = { update };
})();
