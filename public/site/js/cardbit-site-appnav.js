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
  const PHONE = window.matchMedia('(max-width: 640px)');
  const html = document.documentElement;

  // Cardbit nav icons (Trevor picked Nov 26 2026): small renders of the site's own art: a real Mystery pack, a glowing
  // Legendary card, two Cardbit cards, the gold Cardbit coin (Pack Pass) and a help bubble. Gray when idle, full color
  // when current (CSS). Files: public/site/img/nav/<id>.webp (192px, also used for the app designs).
  const ICON_V = 'r3';
  const icon = id => '<img class="cb-ic cb-ic-' + id + '" src="/site/img/nav/' + id + '.webp?v=' + ICON_V + '" alt="" width="24" height="24" decoding="async">';
  const ME = '<svg class="cb-ic cb-ic-me" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c.9-4 4.1-6 8-6s7.1 2 8 6"/></svg>';
  // Phone tabs (Trevor, Dec 3 2026): Packs, Pokédex, Card Shop, Account, then the player's icon at the bottom right.
  // Chase moved to My Account (and out of the desktop header) the same day.
  // Dec 4 2026 "One Clean Bar": Rewards became a big raised orb in the middle of the bar (it merges the player tab
  // and the Daily Rewards circle), and the row of floating circles above the bar was replaced by one Social bubble.
  const TABS = [
    { id: 'packs', href: '/packs', label: 'Packs' },
    { id: 'pokedex', href: '/pokedex', label: 'Pokédex' },
    { id: 'rewards', href: '/rewards', label: 'Rewards', orb: true },
    { id: 'shop', href: '/shop', label: 'Card Shop' },
    { id: 'account', href: '/account', label: 'Account', account: true },
  ];
  const ALIASES = { 'card-shop': 'shop', singles: 'shop', vault: 'account', binder: 'account' };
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
        : t.orb ? '<span class="cb-orb">' + icon('daily-rewards') + '<b class="cb-orb-n" hidden></b></span>'
        : icon(t.id)) +
      '<span class="cb-tab-label">' + t.label + '</span></a>').join('');
    // Account: the header's account menu (signed in) opens above the bar; signed out it goes to sign-in like before.
    bar.querySelector('.cb-tab-account').addEventListener('click', e => {
      const menu = document.querySelector('.cbb-me');
      if (menu && window.CardbitBell && window.CardbitBell.toggle) { e.preventDefault(); window.CardbitBell.toggle(e.currentTarget); }
    });
    // Rewards orb: opens the Daily Rewards panel when it's on the page (signed in); otherwise today's Daily Giveaway
    // if that's showing, else the Rewards page.
    bar.querySelector('.cb-tab-rewards').addEventListener('click', e => {
      const lb = document.querySelector('.cb-launch .cb-launch-btn');
      if (lb) { e.preventDefault(); closeSocial(); lb.click(); return; }
      const gw = giveawayButton();
      if (gw && current() !== 'rewards') { e.preventDefault(); closeSocial(); gw.click(); }
    });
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
      html = src.innerHTML; label = src.getAttribute('aria-label') || label;
      try { sessionStorage.setItem(FACE_KEY, JSON.stringify({ html, label })); } catch (e) { /* private mode */ }
    } else if (document.querySelector('.cbb-me') || !document.getElementById('cardbit-store')) {
      try { const saved = JSON.parse(sessionStorage.getItem(FACE_KEY) || 'null'); if (saved) { html = saved.html; label = saved.label; } } catch (e) { /* none */ }
    }
    // The orb keeps the Daily Rewards art; its caption is the player's level (apricot), or "Rewards" until there is one.
    const tmp = document.createElement('span'); tmp.innerHTML = html;
    const lv = tmp.querySelector(':scope > span:last-child:not(.cbpf-mini):not(.cbr-mini)');
    const cap = tab.querySelector('.cb-tab-label'), text = lv ? lv.textContent.trim() : 'Rewards';
    if (cap.textContent !== text) cap.textContent = text;
    // Badge: the Daily Rewards count, plus one while today's giveaway entry isn't in.
    const lb = document.querySelector('.cb-launch .cb-launch-badge');
    const n = (lb && !lb.hidden ? parseInt(lb.textContent, 10) || 0 : 0) + (gwNeeds && giveawayButton() ? 1 : 0);
    const nb = tab.querySelector('.cb-orb-n'), nt = n > 9 ? '9+' : String(n);
    nb.hidden = !n; if (nb.textContent !== nt) nb.textContent = nt;
    const lbtn = document.querySelector('.cb-launch .cb-launch-btn');
    if (lbtn) tab.setAttribute('aria-expanded', lbtn.getAttribute('aria-expanded') || 'false'); else tab.removeAttribute('aria-expanded');
    const al = (lbtn ? 'Daily Rewards' : label) + (lv ? ', ' + text : '') + (n ? ', ' + n + ' Ready' : '');
    if (tab.getAttribute('aria-label') !== al) tab.setAttribute('aria-label', al);
    tab.classList.toggle('has-level', !!lv);
  }
  document.addEventListener('submit', e => { if (e.target && e.target.matches && e.target.matches('form[action="/sign-out"]')) { try { sessionStorage.removeItem(FACE_KEY); } catch (err) { /* */ } } }, true);
  // Header Pack Pass button (phones only, CSS): replaces the account button there.
  function mountHeaderPass() {
    for (const nav of document.querySelectorAll('.cb-account')) {
      if (nav.querySelector('.cb-head-pass')) continue;
      const a = document.createElement('a');
      a.className = 'cb-head-pass';
      a.href = PASS.href;
      a.setAttribute('aria-label', PASS.label);
      a.innerHTML = '<img src="/site/img/nav/pass.webp?v=' + ICON_V + '" alt="" width="22" height="22" decoding="async"><span>Pass</span>';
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
    if (gwLoading || !PHONE.matches) return;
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
    if (!btn.dataset.cbBaseLabel) btn.dataset.cbBaseLabel = btn.getAttribute('aria-label') || (btn.textContent || '').trim() || 'Daily Giveaway';
    btn.setAttribute('aria-label', btn.dataset.cbBaseLabel + (gwNeeds ? ', Not Entered Today' : ''));
    syncPlayer(); giveawayRow();
  }
  window.addEventListener('cardbit:daily-entered', () => { gwNeeds = false; markGiveaway(); });

  function markCurrent() {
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
      const id = (span.className.match(/cb-nav-(packs|pokedex|chase|shop|help|pass)\b/) || [])[1];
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
  const I_GIFT = '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M12 8c-1.5-3-5-4-5-1.5S10 8 12 8zm0 0c1.5-3 5-4 5-1.5S14 8 12 8z"/>';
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
  let social = null, menu = null;
  function mountSocial() {
    if (!PHONE.matches || !(chatBtn() || helpBtn())) { if (social) { social.remove(); menu && menu.remove(); social = menu = null; } return null; }
    if (!(social && social.isConnected)) {
      social = document.createElement('button');
      social.type = 'button';
      social.className = 'cb-social-btn';
      social.setAttribute('aria-haspopup', 'menu');
      social.setAttribute('aria-expanded', 'false');
      social.setAttribute('aria-controls', 'cb-social-menu');
      social.innerHTML = SVG(I_CHAT, 24) + '<b class="cb-social-n" hidden></b>';
      social.addEventListener('click', () => (menu && !menu.hidden ? closeSocial(true) : openSocial()));
      menu = document.createElement('div');
      menu.className = 'cb-social-menu';
      menu.id = 'cb-social-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('aria-label', 'Chat, Friends and Help');
      menu.hidden = true;
      menu.addEventListener('click', e => {
        const it = e.target.closest('[data-social]');
        if (!it) return;
        const k = it.dataset.social;
        closeSocial();
        if (k === 'chat') { const c = chatBtn(); c && c.click(); }
        else if (k === 'help') { const h = helpBtn(); h && h.click(); }
        // Friends is a plain link.
      });
      menu.addEventListener('keydown', e => {
        const items = [...menu.querySelectorAll('[role="menuitem"]')], i = items.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); closeSocial(true); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = items.length; items[(i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n]?.focus(); }
      });
      document.body.append(social, menu);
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
  function openSocial() {
    if (!menu) return;
    const chat = chatUnread();
    const row = (k, icon, label, extra, href) => (href ? '<a role="menuitem" href="' + href + '"' : '<button type="button" role="menuitem"') + ' data-social="' + k + '">' + SVG(icon) + '<span>' + label + '</span>' + (extra || '') + (href ? '</a>' : '</button>');
    menu.innerHTML =
      (chatBtn() ? row('chat', I_CHAT, 'Live Chat', chat ? '<b class="cb-social-pill">' + (chat > 99 ? '99+' : chat) + '</b>' : '') : '') +
      (document.querySelector('.cbb-me') || chatBtn() ? row('friends', I_FRIENDS, 'Friends &amp; Trades', friendsN ? '<b class="cb-social-pill">' + friendsN + '</b>' : '', '/friends') : '') +
      (helpBtn() ? row('help', I_HELP, 'Ask Latch (Help)') : '');
    menu.hidden = false;
    social.setAttribute('aria-expanded', 'true');
    menu.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
  }
  function closeSocial(focusBack) {
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    social.setAttribute('aria-expanded', 'false');
    if (focusBack) social.focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', e => { if (menu && !menu.hidden && !menu.contains(e.target) && !social.contains(e.target)) closeSocial(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSocial(true); });

  // Daily Giveaway inside the Daily Rewards panel (phones): a row at the top while the giveaway is showing.
  function giveawayRow() {
    const panel = document.querySelector('.cb-launch-panel');
    if (!panel || panel.hidden || !PHONE.matches) return;
    const gw = giveawayButton();
    let row = panel.querySelector('.cb-lr-gwrow');
    if (!gw) { row && row.remove(); return; }
    if (!row) {
      row = document.createElement('button');
      row.type = 'button';
      row.className = 'cb-lr-gwrow';
      row.addEventListener('click', () => {
        const lb = document.querySelector('.cb-launch .cb-launch-btn');
        if (lb && lb.getAttribute('aria-expanded') === 'true') lb.click();
        const g = giveawayButton(); g && g.click();
      });
      panel.prepend(row);
    }
    const html = SVG(I_GIFT, 22) + '<span><strong>Daily Giveaway</strong><small>' + (gwNeeds ? 'Not Entered Today · Free Entry' : 'Entered Today · See Details') + '</small></span>' + (gwNeeds ? '<b>!</b>' : '');
    if (row.innerHTML !== html) row.innerHTML = html;
  }

  // Keep the orb and bubble badges (and the giveaway row, which the panel's redraws drop) in step with the widgets.
  function watchWidgets() {
    for (const el of [document.querySelector('.cb-launch'), chatBtn()]) {
      if (!el || el.dataset.cbAppWatch) continue;
      el.dataset.cbAppWatch = '1';
      let q = false;
      new MutationObserver(() => {
        if (q) return; q = true;
        requestAnimationFrame(() => { q = false; syncPlayer(); syncSocial(); giveawayRow(); });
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
    if (on) { mountSocial(); syncSocial(); giveawayRow(); watchWidgets(); }
    else { closeSocial(); }
  }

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
      if (PHONE.matches && !gwLoaded) loadGiveaway(); else markGiveaway();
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
