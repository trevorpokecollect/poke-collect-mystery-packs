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
  const TABS = [
    { id: 'packs', href: '/packs', label: 'Packs' },
    { id: 'pokedex', href: '/pokedex', label: 'Pokédex' },
    { id: 'shop', href: '/shop', label: 'Card Shop' },
    { id: 'account', href: '/account', label: 'Account', account: true },
    { id: 'rewards', href: '/rewards', label: 'Rewards', player: true },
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
        : t.player ? '<span class="cb-tab-ic cb-tab-face">' + icon('daily-rewards') + '</span>'
        : icon(t.id)) +
      '<span class="cb-tab-label">' + t.label + '</span></a>').join('');
    // Account: the header's account menu (signed in) opens above the bar; signed out it goes to sign-in like before.
    bar.querySelector('.cb-tab-account').addEventListener('click', e => {
      const menu = document.querySelector('.cbb-me');
      if (menu && window.CardbitBell && window.CardbitBell.toggle) { e.preventDefault(); window.CardbitBell.toggle(e.currentTarget); }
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
    const slot = tab.querySelector('.cb-tab-face');
    const next = html || icon('daily-rewards');
    if (slot.dataset.src !== next) { slot.dataset.src = next; slot.innerHTML = next; slot.classList.toggle('has-face', !!html); }
    tab.setAttribute('aria-label', label);
    // The tab's caption is the player's level (apricot), or "Rewards" until there is one.
    const lv = slot.querySelector(':scope > span:last-child:not(.cbpf-mini):not(.cbr-mini)');
    const cap = tab.querySelector('.cb-tab-label'), text = lv ? lv.textContent.trim() : 'Rewards';
    if (cap.textContent !== text) cap.textContent = text;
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
  }
  window.addEventListener('cardbit:daily-entered', () => { gwNeeds = false; markGiveaway(); });

  function markCurrent() {
    if (!bar) return;
    const cur = current();
    for (const a of bar.querySelectorAll('.cb-tab')) {
      if (a.dataset.tab === cur) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    if (friends) { if (cur === 'friends') friends.setAttribute('aria-current', 'page'); else friends.removeAttribute('aria-current'); }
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

  // ---- Friends button (phones, Dec 3 2026): beside Chat in the quick-action row; opens Friends & Trades. --------
  // Signed in, it shows how many friend requests are waiting (GET /api/social, once per page).
  const FRIENDS = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.6c2.6.2 4.4 1.9 5 4.9"/></svg>';
  let friends = null, friendsAsked = false;
  function mountFriends() {
    if (!PHONE.matches || !document.querySelector('.cb-chat-btn')) return null;
    if (!(friends && friends.isConnected)) {
      friends = document.createElement('a');
      friends.className = 'cb-friends-btn';
      friends.href = '/friends';
      friends.setAttribute('aria-label', 'Friends & Trades');
      friends.innerHTML = FRIENDS + '<b class="cb-friends-n" hidden></b>';
      document.body.append(friends);
    }
    if (!friendsAsked && document.querySelector('.cbb-me')) {
      friendsAsked = true;
      fetch('/api/social', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(r => (r.ok ? r.json() : null)).then(d => {
          const n = (d && d.friends && d.friends.incoming && d.friends.incoming.length) || 0;
          const b = friends && friends.querySelector('.cb-friends-n');
          if (!b) return;
          b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n);
          friends.setAttribute('aria-label', n ? 'Friends & Trades, ' + n + ' Friend Request' + (n === 1 ? '' : 's') : 'Friends & Trades');
        }).catch(() => {});
    }
    return friends;
  }

  // ---- Quick-action row: the floating widget buttons, small and static, in one row ----------------
  // [element that is position:fixed, its visible round button] in row order, left to right.
  const ITEMS = [
    () => { const b = document.querySelector('.cb-chat-btn'); return b && [b, b]; },
    () => { const f = mountFriends(); return f && [f, f]; },
    () => { const s = document.querySelector('.cbg-shortcut'); return s && !s.hidden && [s, s.querySelector('[data-giveaway-open]') || s]; },
    () => { const h = document.querySelector('.cb-help'); return h && [h, h.querySelector('.cb-help-btn') || h]; },
    () => { const l = document.querySelector('.cb-launch'); return l && [l, l.querySelector('.cb-launch-btn') || l]; },
  ];
  const PROPS = ['left', 'right', 'top', 'bottom', 'transform', 'translate'];
  let placed = new Set();
  function clear(el) {
    for (const p of PROPS) el.style.removeProperty(p);
    el.classList.remove('cb-dock-item');
  }
  // Pack openings play full screen: no bars while the pack is being opened.
  const immersive = () => /^\/open(\/|$)/.test(location.pathname);
  // Row style: "bar" = the buttons sit in a slim strip above the tab bar; "float" = no strip behind them.
  const dockStyle = () => (document.querySelector('[data-dock-style]')?.dataset.dockStyle || 'bar');
  let strip = null;
  function layout() {
    const on = PHONE.matches && !!bar;
    html.classList.toggle('cb-app', on);
    html.classList.toggle('cb-app-immersive', on && immersive());
    html.dataset.dock = dockStyle();
    const items = on ? ITEMS.map(f => f()).filter(Boolean) : [];
    const next = new Set(items.map(([fixed]) => fixed));
    for (const el of placed) if (!next.has(el)) clear(el);
    placed = next;
    html.classList.toggle('cb-app-dock', items.length > 0);
    if (items.length && !(strip && strip.isConnected)) {
      strip = document.createElement('div');
      strip.className = 'cb-dockbar';
      strip.setAttribute('aria-hidden', 'true');
      document.body.append(strip);
    }
    if (!items.length) return;
    // Evenly spaced across the screen, like an app's action row.
    const w = window.innerWidth, n = items.length, size = 40;
    items.forEach(([fixed], i) => {
      const center = ((i + 0.5) / n) * w;
      fixed.classList.add('cb-dock-item');
      fixed.style.setProperty('left', Math.round(center - size / 2) + 'px', 'important');
      fixed.style.setProperty('right', 'auto', 'important');
      fixed.style.setProperty('top', 'auto', 'important');
      fixed.style.setProperty('bottom', 'var(--cb-dock-bottom)', 'important');
      fixed.style.setProperty('transform', 'none', 'important');
      fixed.style.setProperty('translate', 'none', 'important');
    });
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
        if (m.type === 'attributes' || [...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === 1 && !n.classList?.contains('cb-tabbar') && !n.classList?.contains('cb-dockbar') && !n.classList?.contains('cb-friends-btn'))) { update(); return; }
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
