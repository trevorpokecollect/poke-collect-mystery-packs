/*
 * Cardbit standalone site: header bell inbox + Add to Home Screen (F12, Trevor Nov 30 2026).
 *
 * - Signed-in collectors get a bell in the header's account row. It opens a small panel with their own updates
 *   (Want List restocks, shipments, missions, referrals, events) from /api/notices. Opening the panel marks
 *   what it shows as read. Signed-out visitors see no bell.
 * - Add to Home Screen: the panel has a row for it, and phones get one small, dismissible tip on a later visit.
 *   Chrome/Android uses the browser's own install prompt; iPhone gets the Share > Add to Home Screen steps.
 *   No web push (Trevor: leave it out unless asked).
 * Styles: public/site/css/cardbit-site-bell.css. Loaded with the app nav on every page that has the site header.
 */
(function () {
  'use strict';
  if (window.CardbitBell) return;
  const POLL_MS = 90 * 1000;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } return null; };

  let data = { unread: 0, notices: [], signedIn: false };
  let loaded = false, open = false, btn = null, panel = null, lastFocus = null;
  // Phones (Dec 3 2026): the tab bar's Account tab opens this panel too; it then sits above the tab bar.
  let anchor = null;

  // ---- Add to Home Screen ------------------------------------------------------------------------
  let installEvent = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; render(); maybeTip(); });
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  const canInstall = () => !standalone() && (installEvent || isIos());
  function ensureManifest() {
    if (!document.querySelector('link[rel="manifest"]')) {
      const l = document.createElement('link'); l.rel = 'manifest'; l.href = '/site/manifest.webmanifest'; document.head.append(l);
    }
    if (!document.querySelector('link[rel="apple-touch-icon"]')) {
      const l = document.createElement('link'); l.rel = 'apple-touch-icon'; l.href = '/site/img/app/icon-180.png'; document.head.append(l);
    }
  }
  async function install() {
    if (installEvent) {
      installEvent.prompt();
      try { await installEvent.userChoice; } catch (e) { /* closed */ }
      installEvent = null; store('cbA2hsDone', '1'); hideTip(); render();
      return;
    }
    showIosSteps();
  }
  function showIosSteps() {
    let d = document.querySelector('.cbb-ios');
    if (!d) {
      d = document.createElement('div');
      d.className = 'cbb-ios'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'cbb-ios-h');
      d.innerHTML = '<div class="cbb-ios-card"><h2 id="cbb-ios-h">Add Cardbit to Your Home Screen</h2>' +
        '<ol><li>Tap the <strong>Share</strong> button <span class="cbb-share" aria-hidden="true"></span> at the bottom of Safari.</li>' +
        '<li>Scroll and tap <strong>Add to Home Screen</strong>.</li><li>Tap <strong>Add</strong>.</li></ol>' +
        '<button type="button" class="cbb-btn" data-cbb-ios-close>Got It</button></div>';
      d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-cbb-ios-close]')) closeIos(); });
      d.addEventListener('keydown', e => { if (e.key === 'Escape') closeIos(); });
      document.body.append(d);
    }
    d.hidden = false;
    d.querySelector('[data-cbb-ios-close]').focus();
  }
  function closeIos() { const d = document.querySelector('.cbb-ios'); if (d) d.hidden = true; store('cbA2hsDone', '1'); hideTip(); }

  // One small tip on phones, from the third visit, until installed or dismissed.
  function maybeTip() {
    if (!window.matchMedia('(max-width: 640px)').matches || !canInstall() || store('cbA2hsDone') || store('cbA2hsTip')) return;
    if (/^\/open(\/|$)/.test(location.pathname) || document.querySelector('.cbb-tip')) return;
    const visits = Number(store('cbVisits') || 0);
    if (visits < 3) return;
    const t = document.createElement('div');
    t.className = 'cbb-tip'; t.setAttribute('role', 'region'); t.setAttribute('aria-label', 'Add to Home Screen');
    t.innerHTML = '<img src="/site/img/app/icon-192.png" alt="" width="36" height="36"><p><strong>Add Cardbit to Your Home Screen</strong><span>Open packs in one tap, like an app.</span></p>' +
      '<button type="button" class="cbb-btn" data-cbb-add>Add</button><button type="button" class="cbb-x" data-cbb-tip-close aria-label="Dismiss">×</button>';
    t.addEventListener('click', e => {
      if (e.target.closest('[data-cbb-add]')) install();
      else if (e.target.closest('[data-cbb-tip-close]')) { store('cbA2hsTip', '1'); hideTip(); }
    });
    document.body.append(t);
  }
  function hideTip() { document.querySelector('.cbb-tip')?.remove(); }

  // ---- Bell ---------------------------------------------------------------------------------------
  const BELL = '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-6V11a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66A7 7 0 0 0 5 11v5l-2 2v1h18v-1l-2-2Z"/></svg>';
  // Header account button: same neon person as the phone Account tab (Trevor, Dec 12 2026).
  const ME = '<svg class="cb-neon" width="22" height="22" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><circle cx="12" cy="8.6" r="3.6" fill="#00E6E1" fill-opacity=".16" stroke="#00E6E1"/><path d="M4.8 20.2c.9-3.9 3.8-6 7.2-6s6.3 2.1 7.2 6z" fill="#00E6E1" fill-opacity=".16" stroke="#00E6E1"/></svg>';
  const MI = { vault: '<path d="M4 7h16v13H4zM8 7V4h8v3M9 13h6"/>', friends: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.6c2.6.2 4.4 1.9 5 4.9"/>', rewards: '<path d="M4 11h16v9H4zM2 7h20v4H2zM12 7v13M12 7c-2-4-6-4-6-1.5S10 7 12 7c2 0 6-1 6-1.5S14 3 12 7"/>', gift: '<rect x="2.5" y="6" width="19" height="13" rx="2"/><path d="M9 6v13M2.5 12h19M9 12c-1.5 2-3 3-4.5 3.5M9 12c1.5 2 3 3 4.5 3.5"/>', limits: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', partners: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>', pack: '<path d="M6 3h12l-1 3 1 3-1 3 1 3-1 3 1 3H6l1-3-1-3 1-3-1-3 1-3z"/><path d="M10 10l2-2 2 2-2 2z"/>', bot: '<rect x="5" y="8" width="14" height="11" rx="3.5"/><path d="M12 8V4.5M2.5 12.5v3M21.5 12.5v3"/><circle cx="12" cy="3.6" r="1"/><path d="M9.5 12.6v1.2M14.5 12.6v1.2"/>' };
  const mi = k => '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + MI[k] + '</svg>';
  let friendReqs = 0;
  function menuHtml() {
    const acct = document.querySelector('.cb-account .cb-binder-link');
    const href = (acct && acct.getAttribute('href')) || '/account';
    const item = (k, h, label, extra = '') => '<a class="cbb-mi" href="' + esc(h) + '"' + (location.pathname === h ? ' aria-current="page"' : '') + '>' + mi(k) + '<span>' + label + '</span>' + extra + '</a>';
    // Free Welcome Pack (Trevor, Dec 5 2026: "If someone never wants to claim their free pack, can they dismiss the
    // notification... can it show up elsewhere?"): while it's unclaimed it always waits here, even after the banner's X.
    const freePack = window.CardbitStoreContext?.state?.()?.account?.welcomePack ? '<a class="cbb-mi cbb-mi-free" href="/packs?free-pack=1">' + mi('pack') + '<span>Free Pack</span><b class="cbb-mi-n">1</b></a>' : '';
    // A Free Pack won with a pack, a top-up or a present waits here too (Dec 26 2026): its banner is only on Home and Packs.
    const won = window.CardbitStoreContext?.state?.()?.account?.topupSpin?.ready, wonN = won ? Math.max(1, Number(won.left) || 1) : 0;
    const wonPack = wonN ? '<button type="button" class="cbb-mi cbb-mi-free" data-cbw-open="topup">' + mi('pack') + '<span>' + (wonN > 1 ? 'Open Your Free Packs' : 'Open Your Free Pack') + '</span><b class="cbb-mi-n">' + wonN + '</b></button>' : '';
    // Sell Your Cards + Partners near the top (Trevor, Dec 11 2026: easier to find on phones, where the Account tab opens
    // this menu). Both wear the site's ChatGPT-made art: the Sell Back badge and the Partners nav icon.
    const SELL = 'https://poke-collect.com/apps/buylist?utm_source=cardbit&amp;utm_medium=referral&amp;utm_campaign=account-menu';
    // Declutter (Trevor, Dec 12 2026: "starting to get cluttered"): My Account & Vault stays a full row, every other
    // destination is a two-across tile (same on phones and desktop), and Sign Out is a slim footer row.
    const art = (src, label, h, ext) => '<a class="cbb-mi cbb-mi-art" href="' + h + '"' + (ext ? ' target="_blank" rel="noopener"' : (location.pathname === h ? ' aria-current="page"' : '')) + '>' +
      '<img src="' + src + '" alt="" width="22" height="22" decoding="async"><span>' + label + (ext ? '<span class="cbb-ext" aria-hidden="true">↗</span><span class="cb-sr"> (opens Poke-Collect in a new tab)</span>' : '') + '</span></a>';
    return '<nav class="cbb-menu" aria-label="Account">' + wonPack + freePack + item('vault', href, 'My Account &amp; Vault').replace('class="cbb-mi"', 'class="cbb-mi cbb-mi-main"') +
      '<div class="cbb-grid">' +
      art('/site/img/badges/sellback-10.webp', 'Sell Your Cards', SELL, true) +
      art('/site/img/nav/sm/partners.webp?v=r3', 'Partners', '/partners', false) +
      item('friends', '/friends', 'Friends &amp; Trades', friendReqs ? '<b class="cbb-mi-n">' + (friendReqs > 9 ? '9+' : friendReqs) + '</b>' : '') +
      item('rewards', '/rewards', 'Rewards') + item('bot', '/bitbots', 'My BitBots') + item('gift', '/gift-cards', 'Gift Cards') + item('limits', '/account/limits', 'Limits &amp; Breaks') +
      '</div><form method="post" action="/sign-out" class="cbb-out"><button type="submit" class="cbb-mi">' + mi('out') + '<span>Sign Out</span></button></form></nav>';
  }
  async function loadFriendReqs() {
    try {
      const r = await fetch('/api/social', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!r.ok) return;
      const d = await r.json(); friendReqs = (d.friends && d.friends.incoming && d.friends.incoming.length) || 0; render();
    } catch (e) { /* social off or offline */ }
  }
  const KIND_ICON = { friend: '👋', trade: '⇄',  want: '♥', shipment: '📦', mission: '★', referral: '🤝', event: '⚡', sellback: '↺', spin: '🎡', offer: '🎁', tour: '🎁', advent: '🎄', newyear: '🎆' };

  function ago(iso) {
    const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return 'Just Now';
    if (s < 3600) return Math.floor(s / 60) + 'm Ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h Ago';
    return Math.floor(s / 86400) + 'd Ago';
  }

  function mountButton() {
    const nav = document.querySelector('#cardbit-store .cb-account, .cb-account');
    if (!nav || !data.signedIn) { if (btn && !data.signedIn) { btn.remove(); nav && nav.classList.remove('cbb-merged'); } return; }
    if (btn && btn.isConnected && nav.contains(btn)) return;
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'cbb-bell cbb-me';
      btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
      btn.innerHTML = ME + '<span class="cbb-count" hidden></span>';
      btn.addEventListener('click', () => (open ? close() : show()));
    }
    const before = nav.querySelector('.cb-binder-link');
    nav.insertBefore(btn, before || null);
    // One account menu (Trevor, Dec 1 2026: header was cluttered): this button replaces My Account and the bell.
    nav.classList.add('cbb-merged');
    render();
  }

  function render() {
    if (btn) {
      const c = btn.querySelector('.cbb-count'), n = data.unread;
      c.hidden = !n; c.textContent = n > 9 ? '9+' : String(n);
      btn.setAttribute('aria-label', n ? 'Account Menu, ' + n + ' New Notifications' : 'Account Menu');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      const tab = document.querySelector('.cb-tabbar .cb-tab-account');
      if (tab) {
        tab.setAttribute('aria-label', btn.getAttribute('aria-label'));
        tab.setAttribute('aria-expanded', open && anchor === tab ? 'true' : 'false');
        const tn = tab.querySelector('.cb-tab-n');
        if (tn) { tn.hidden = c.hidden; tn.textContent = c.textContent; }
      }
    }
    if (!panel || !open) return;
    const list = data.notices.length
      ? '<ul class="cbb-list">' + data.notices.map(n => {
        const inner = '<span class="cbb-ic" aria-hidden="true">' + (KIND_ICON[n.kind] || '•') + '</span><span class="cbb-txt"><strong>' + esc(n.title) + '</strong>' +
          (n.body ? '<span>' + esc(n.body) + '</span>' : '') + '<time datetime="' + esc(n.at) + '">' + ago(n.at) + '</time></span>';
        return '<li class="' + (n.read ? '' : 'is-new') + '">' + (n.href ? '<a href="' + esc(n.href) + '">' + inner + '</a>' : '<div>' + inner + '</div>') + '</li>';
      }).join('') + '</ul>'
      : '<p class="cbb-empty">' + (loaded ? 'No Updates Yet. Restock alerts, shipments and rewards show up here.' : 'Loading…') + '</p>';
    const add = canInstall() ? '<button type="button" class="cbb-add" data-cbb-add><img src="/site/img/app/icon-192.png" alt="" width="28" height="28"><span><strong>Add Cardbit to Your Home Screen</strong><span>Open packs in one tap, like an app.</span></span></button>' : '';
    // Clear close (Trevor, Dec 12 2026): a labeled Close button at the very top, plus a dimmed backdrop (tap to close).
    panel.innerHTML = '<div class="cbb-top"><strong>Account</strong><button type="button" class="cbb-close" data-cbb-close aria-label="Close Account Menu"><span aria-hidden="true">×</span> Close</button></div>' +
      menuHtml() + '<div class="cbb-head"><h2 id="cbb-h">Notifications</h2></div>' + list + add +
      '<a class="cbb-foot" href="/chase">Manage Your Want List on Chase</a>';
  }

  // 8px in from the edge, and clear of a camera at the side of the screen (closed folding iPhone).
  const EDGE = 'calc(8px + env(safe-area-inset-right, 0px))';
  function place() {
    if (!panel || !btn) return;
    const phone = window.innerWidth <= 640;
    if (anchor && anchor.isConnected) {
      // Opened from the phone tab bar: rise from just above it, right-aligned.
      const a = anchor.getBoundingClientRect();
      panel.style.top = 'auto';
      panel.style.bottom = Math.round(window.innerHeight - a.top + 8) + 'px';
      panel.style.right = EDGE;
      panel.style.maxHeight = Math.max(240, Math.round(a.top - 24)) + 'px';
      return;
    }
    panel.style.bottom = ''; panel.style.maxHeight = '';
    const r = btn.getBoundingClientRect();
    panel.style.top = Math.round(r.bottom + 8) + 'px';
    panel.style.right = phone ? EDGE : Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
  }

  async function show() {
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'cbb-panel'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-labelledby', 'cbb-h');
      panel.addEventListener('click', e => {
        if (e.target.closest('[data-cbb-close]')) close(true);
        else if (e.target.closest('[data-cbb-add]')) install();
        else if (e.target.closest('a')) close();
      });
      panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(true); } });
      document.body.append(panel);
    }
    lastFocus = document.activeElement;
    open = true; panel.hidden = false; place(); render();
    loadFriendReqs();
    panel.querySelector('.cbb-mi')?.focus();
    await refresh();
    const unreadIds = data.notices.filter(n => !n.read).map(n => n.id);
    // More unread than the list holds (a big restock burst): opening the bell clears them all, so the badge can't stick.
    if (data.unread > unreadIds.length) markRead(null);
    else if (unreadIds.length) markRead(unreadIds);
  }
  function close(refocus) {
    open = false;
    if (panel) panel.hidden = true;
    render();
    const from = anchor; anchor = null;
    if (refocus && from && from.isConnected) from.focus();
    else if (refocus && (lastFocus === btn || !lastFocus) && btn) btn.focus();
  }
  // Open or close the panel from another control (the phone tab bar's Account tab).
  function toggle(from) {
    if (open) { const same = anchor === from; close(true); if (same) return; }
    anchor = from || null;
    show();
  }
  document.addEventListener('click', e => { if (open && panel && !panel.contains(e.target) && !btn?.contains(e.target) && !anchor?.contains(e.target)) close(); });
  document.addEventListener('keydown', e => { if (open && e.key === 'Escape') close(true); });
  window.addEventListener('resize', () => { if (open) place(); });

  // Special offer pop-up (Sell Back Bonus, Trevor Dec 6 2026: "you have a special offer" that takes you to your vault).
  // Shows once per offer notice while it's unread; not on My Vault itself (the vault shows the offer) or during an opening.
  function offerPop() {
    const n = (data.notices || []).find(x => x.kind === 'offer' && !x.read && x.href);
    const shown = document.querySelector('.cbb-offer');
    if (shown && n && shown.dataset.id === n.id) return;
    shown?.remove();
    if (!n || store('cbOfferPop:' + n.id) || /^\/(open|vault)(\/|$)/.test(location.pathname)) return;
    const t = document.createElement('div');
    t.className = 'cbb-tip cbb-offer'; t.dataset.id = n.id; t.setAttribute('role', 'region'); t.setAttribute('aria-label', 'Special Offer');
    t.innerHTML = '<span class="cbb-offer-ic" aria-hidden="true">🎁</span><p><strong>' + esc(n.title) + '</strong><span>' + esc(n.body || '') + '</span></p>' +
      '<a class="cbb-btn" href="' + esc(n.href) + '" data-cbb-offer-go>See My Offer</a><button type="button" class="cbb-x" data-cbb-offer-close aria-label="Dismiss">×</button>';
    t.addEventListener('click', e => {
      if (e.target.closest('[data-cbb-offer-go]')) { store('cbOfferPop:' + n.id, '1'); markRead([n.id]); }
      else if (e.target.closest('[data-cbb-offer-close]')) { store('cbOfferPop:' + n.id, '1'); t.remove(); }
    });
    document.body.append(t);
  }
  async function refresh() {
    try {
      const r = await fetch('/api/notices', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!r.ok) return;
      data = await r.json(); loaded = true;
      mountButton(); render(); claimRef(); offerPop();
    } catch (e) { /* offline: keep what we have */ }
  }
  async function markRead(ids) {
    try {
      const r = await fetch('/api/notices', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(ids ? { action: 'read', ids } : { action: 'read' }) });
      if (!r.ok) return;
      const next = await r.json();
      // Keep this panel's "new" dots until it closes; update the count now.
      data.unread = next.unread;
      render();
      for (const n of data.notices) if (!ids || ids.includes(n.id)) n.read = true;
    } catch (e) { /* try again next time */ }
  }

  // ---- F6 invite links: remember ?ref=CODE for 30 days; a new account claims it once signed in ----
  function rememberRef() {
    try {
      const code = new URL(location.href).searchParams.get('ref');
      if (code && /^[A-Za-z0-9]{5,10}$/.test(code)) store('cbRef', JSON.stringify({ code: code.toUpperCase(), at: Date.now() }));
    } catch (e) { /* bad URL */ }
  }
  // ---- Shared Hit links (Trevor, Dec 12 2026): cardbit.com/h/<token> lands here with ?hit=<token>. After a few seconds
  // on a visible page (the visitor cookie is set by then; bots and link previews never run this), report the visit
  // once so the sharer can earn their reward. The server decides whether it counts.
  function reportHit() {
    let token = null;
    try { token = new URL(location.href).searchParams.get('hit'); } catch (e) { return; }
    if (!token || !/^[A-Za-z0-9_-]{10,40}$/.test(token)) return;
    try { if (sessionStorage.getItem('cbHit:' + token)) return; } catch (e) { /* private mode */ }
    const send = () => {
      if (document.hidden) { document.addEventListener('visibilitychange', send, { once: true }); return; }
      try { sessionStorage.setItem('cbHit:' + token, '1'); } catch (e) { /* */ }
      fetch('/api/share-hit', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'visit', token }) }).catch(() => {});
      try { const u = new URL(location.href); u.searchParams.delete('hit'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (e) { /* */ }
    };
    setTimeout(send, 4000);
  }
  let refTried = false;
  async function claimRef() {
    if (refTried || !data.signedIn) return;
    refTried = true;
    let saved = null;
    try { saved = JSON.parse(store('cbRef') || 'null'); } catch (e) { saved = null; }
    if (!saved || !saved.code) return;
    if (Date.now() - Number(saved.at || 0) > 30 * 86400000) { try { localStorage.removeItem('cbRef'); } catch (e) { /* */ } return; }
    try {
      const r = await fetch('/api/referral', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'claim', code: saved.code, auto: true }) });
      if (r.status === 400 || r.status === 409) setTimeout(refresh, 800); // shows the "Invite Code Not Added" notice
      if (r.status < 500) { try { localStorage.removeItem('cbRef'); } catch (e) { /* */ } }
    } catch (e) { /* try next visit */ }
  }

  // Card Shop "Have Cards to Sell?" strip (Trevor, Dec 11 2026): a slim bar at the top of /shop that sends cards people
  // already own to Poke-Collect's buylist. Everyone sees it (guests too); the storefront redraws the page on every
  // route and filter change, so it is put back whenever it goes missing.
  const SHOP_SELL = 'https://poke-collect.com/apps/buylist?utm_source=cardbit&amp;utm_medium=referral&amp;utm_campaign=shop-strip';
  function ensureShopStrip() {
    if (location.pathname.replace(/\/+$/, '') !== '/shop') return;
    const main = document.querySelector('#cb-stage');
    if (!main || main.querySelector('.cbb-sell')) return;
    const page = main.querySelector(':scope > .cb-page, :scope > .cb-wrap');
    if (!page) return;
    const bar = document.createElement('a');
    bar.className = 'cbb-sell';
    bar.href = SHOP_SELL.replace(/&amp;/g, '&');
    bar.target = '_blank';
    bar.rel = 'noopener';
    bar.innerHTML = '<img src="/site/img/badges/sellback-10.webp" alt="" width="34" height="34" decoding="async">' +
      '<span class="cbb-sell-tx"><b>Have Cards to Sell?</b><small>Poke-Collect Buylist. Cash or Credit</small></span>' +
      '<span class="cbb-sell-go">Sell to Poke-Collect<span class="cb-sr"> (opens in a new tab)</span></span>';
    const head = page.querySelector(':scope > h1'); // "Shop Singles", above the filters
    if (head) head.after(bar); else page.prepend(bar);
  }

  function start() {
    rememberRef();
    reportHit();
    window.addEventListener('cardbit:storefront-rendered', ensureShopStrip);
    ensureShopStrip();
    ensureManifest();
    let counted = true;
    try { counted = !!sessionStorage.getItem('cbVisitCounted'); sessionStorage.setItem('cbVisitCounted', '1'); } catch (e) { /* private mode */ }
    if (!counted) store('cbVisits', String(Number(store('cbVisits') || 0) + 1));
    refresh();
    setInterval(() => { if (!document.hidden && data.signedIn) refresh(); }, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && data.signedIn) refresh(); });
    // The storefront redraws its header on every route; put the bell back when it does.
    new MutationObserver(() => { if (data.signedIn && !(btn && btn.isConnected)) mountButton(); ensureShopStrip(); }).observe(document.body, { childList: true, subtree: true });
    if (isIos()) setTimeout(maybeTip, 2500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  window.CardbitBell = { refresh, install, toggle };
})();
