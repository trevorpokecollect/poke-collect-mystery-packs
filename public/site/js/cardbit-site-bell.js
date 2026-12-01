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

  const FRIENDS = '<svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.6c2.6.2 4.4 1.9 5 4.9"/></svg>';
  let data = { unread: 0, notices: [], signedIn: false };
  let loaded = false, open = false, btn = null, panel = null, lastFocus = null;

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
  const KIND_ICON = { want: '♥', shipment: '📦', mission: '★', referral: '🤝', event: '⚡', sellback: '↺', spin: '🎡' };

  function ago(iso) {
    const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return 'Just Now';
    if (s < 3600) return Math.floor(s / 60) + 'm Ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h Ago';
    return Math.floor(s / 86400) + 'd Ago';
  }

  function mountButton() {
    const nav = document.querySelector('#cardbit-store .cb-account, .cb-account');
    if (!nav || !data.signedIn) { if (btn && !data.signedIn) { btn.remove(); const f = document.querySelector('.cbb-friends'); if (f) f.remove(); } return; }
    if (btn && btn.isConnected && nav.contains(btn)) return;
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'cbb-bell';
      btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
      btn.innerHTML = BELL + '<span class="cbb-count" hidden></span>';
      btn.addEventListener('click', () => (open ? close() : show()));
    }
    const before = nav.querySelector('.cb-binder-link');
    nav.insertBefore(btn, before || null);
    // Friends & Trades link next to the bell (Trevor, Dec 1 2026: "Where do people see their friends?").
    if (window.CardbitFriendsLink !== false && !nav.querySelector('.cbb-friends')) {
      const f = document.createElement('a');
      f.className = 'cbb-bell cbb-friends'; f.href = '/friends'; f.setAttribute('aria-label', 'Friends & Trades'); f.title = 'Friends & Trades';
      f.innerHTML = FRIENDS;
      if (location.pathname === '/friends') f.setAttribute('aria-current', 'page');
      nav.insertBefore(f, btn);
    }
    render();
  }

  function render() {
    if (btn) {
      const c = btn.querySelector('.cbb-count'), n = data.unread;
      c.hidden = !n; c.textContent = n > 9 ? '9+' : String(n);
      btn.setAttribute('aria-label', n ? 'Notifications, ' + n + ' Unread' : 'Notifications');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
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
    panel.innerHTML = '<div class="cbb-head"><h2 id="cbb-h">Notifications</h2><button type="button" class="cbb-x" data-cbb-close aria-label="Close">×</button></div>' + list + add +
      '<a class="cbb-foot" href="/chase">Manage Your Want List on Chase</a>';
  }

  function place() {
    if (!panel || !btn) return;
    const r = btn.getBoundingClientRect();
    const phone = window.innerWidth <= 640;
    panel.style.top = Math.round(r.bottom + 8) + 'px';
    panel.style.right = phone ? '8px' : Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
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
    panel.querySelector('[data-cbb-close]')?.focus();
    await refresh();
    const unreadIds = data.notices.filter(n => !n.read).map(n => n.id);
    if (unreadIds.length) markRead(unreadIds);
  }
  function close(refocus) {
    open = false;
    if (panel) panel.hidden = true;
    render();
    if (refocus && (lastFocus === btn || !lastFocus) && btn) btn.focus();
  }
  document.addEventListener('click', e => { if (open && panel && !panel.contains(e.target) && !btn?.contains(e.target)) close(); });
  document.addEventListener('keydown', e => { if (open && e.key === 'Escape') close(true); });
  window.addEventListener('resize', () => { if (open) place(); });

  async function refresh() {
    try {
      const r = await fetch('/api/notices', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!r.ok) return;
      data = await r.json(); loaded = true;
      mountButton(); render(); claimRef();
    } catch (e) { /* offline: keep what we have */ }
  }
  async function markRead(ids) {
    try {
      const r = await fetch('/api/notices', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'read', ids }) });
      if (!r.ok) return;
      const next = await r.json();
      // Keep this panel's "new" dots until it closes; update the count now.
      data.unread = next.unread;
      render();
      for (const n of data.notices) if (ids.includes(n.id)) n.read = true;
    } catch (e) { /* try again next time */ }
  }

  // ---- F6 invite links: remember ?ref=CODE for 30 days; a new account claims it once signed in ----
  function rememberRef() {
    try {
      const code = new URL(location.href).searchParams.get('ref');
      if (code && /^[A-Za-z0-9]{5,10}$/.test(code)) store('cbRef', JSON.stringify({ code: code.toUpperCase(), at: Date.now() }));
    } catch (e) { /* bad URL */ }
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
      const r = await fetch('/api/referral', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'claim', code: saved.code }) });
      if (r.status < 500) { try { localStorage.removeItem('cbRef'); } catch (e) { /* */ } }
    } catch (e) { /* try next visit */ }
  }

  function start() {
    rememberRef();
    ensureManifest();
    let counted = true;
    try { counted = !!sessionStorage.getItem('cbVisitCounted'); sessionStorage.setItem('cbVisitCounted', '1'); } catch (e) { /* private mode */ }
    if (!counted) store('cbVisits', String(Number(store('cbVisits') || 0) + 1));
    refresh();
    setInterval(() => { if (!document.hidden && data.signedIn) refresh(); }, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && data.signedIn) refresh(); });
    // The storefront redraws its header on every route; put the bell back when it does.
    new MutationObserver(() => { if (data.signedIn && !(btn && btn.isConnected)) mountButton(); }).observe(document.body, { childList: true, subtree: true });
    if (isIos()) setTimeout(maybeTip, 2500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  window.CardbitBell = { refresh, install };
})();
