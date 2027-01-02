/*
 * Cardbit standalone site: Sign In and Buy Cardbits dialogs.
 *
 * Small themed windows over the page (the site stays visible behind them) instead of the
 * full-page /sign-in and /checkout/cardbits screens, which remain as no-JavaScript fallbacks.
 *
 *   POST /sign-in             (Accept: application/json) intent=send|verify -> {step}|{signedIn}|{error}
 *   POST /checkout/cardbits   (Accept: application/json) amount,state,zip,promo -> {embedded}|{redirect}|{error}
 *     {embedded}: pay in the same window with Stripe Elements, then poll GET /checkout/cardbits/return (JSON)
 *   GET  /auth/google?return_to=
 *
 * The storefront theme file is generated (scripts/site/port-theme.mjs), so this file hooks in
 * from outside: clicks on sign-in links, the signed-out account button, the header wallet and
 * the top-up buttons open these dialogs. The server re-checks everything.
 */
(() => {
  'use strict';
  const PACKAGES = [
    { bits: 1000, bonus: 0, cents: 1000 },
    { bits: 2500, bonus: 0, cents: 2500, only25: true }, // accounts in the Round Two offer (state.account.buy25, Dec 23 2026)
    { bits: 5000, bonus: 0, cents: 5000 },
    { bits: 10000, bonus: 0, cents: 10000 },
    { bits: 50000, bonus: 2500, cents: 50000 }, // only $500 has a bonus, capped at 5% (Trevor, Dec 1 2026)
  ];
  const STATES = [['AK','Alaska'],['AL','Alabama'],['AR','Arkansas'],['AZ','Arizona'],['CA','California'],['CO','Colorado'],['CT','Connecticut'],['DC','District of Columbia'],['DE','Delaware'],['FL','Florida'],['GA','Georgia'],['IA','Iowa'],['IL','Illinois'],['IN','Indiana'],['KS','Kansas'],['KY','Kentucky'],['LA','Louisiana'],['MA','Massachusetts'],['MD','Maryland'],['ME','Maine'],['MI','Michigan'],['MN','Minnesota'],['MO','Missouri'],['MS','Mississippi'],['MT','Montana'],['NC','North Carolina'],['ND','North Dakota'],['NE','Nebraska'],['NH','New Hampshire'],['NJ','New Jersey'],['NM','New Mexico'],['NY','New York'],['OH','Ohio'],['OK','Oklahoma'],['OR','Oregon'],['PA','Pennsylvania'],['RI','Rhode Island'],['SC','South Carolina'],['SD','South Dakota'],['TN','Tennessee'],['TX','Texas'],['VA','Virginia'],['VT','Vermont'],['WI','Wisconsin'],['WV','West Virginia'],['WY','Wyoming']];
  const AFTER_KEY = 'cardbit:after-sign-in';
  const AGE_TICK_KEY = 'cardbit:age-ticked:v1';
  const AGE_OK_KEY = 'cardbit:age-ok:';
  const AGE_MSG = 'Confirm You’re 18 or Older to Continue.';
  const BILLING_KEY = 'cardbit:billing:v1';
  const PROMO_KEY = 'cardbit:promo:v1'; // {code, at} from a ?promo= link, kept 30 days

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const num = n => Number(n).toLocaleString('en-US');
  const usd = c => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const here = () => location.pathname + location.search;
  const sameOrigin = path => { try { const u = new URL(path, location.origin); return u.origin === location.origin ? u.pathname + u.search : '/'; } catch { return '/'; } };
  const store = () => document.getElementById('cardbit-store');
  const asset = name => (window.cardbitAssets || {})[name] || '';
  const session = { get(k) { try { return sessionStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch {} } };
  const local = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

  const GOOGLE_G = '<svg class="cbx-g" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  const APPLE = '<svg class="cbx-g" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M16.37 1.43c0 1.14-.5 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.21-2.98.8-.94 2.14-1.64 3.25-1.68.03.13.05.28.05.43zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.94 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.63-.88-1.7 0-2.3.91-3.67.91-1.38 0-2.33-1.26-3.43-2.8C3.96 18.38 2.92 15.57 2.92 12.92c0-4.28 2.8-6.55 5.55-6.55 1.45 0 2.68.95 3.6.95.87 0 2.22-1.01 3.9-1.01.61 0 2.89.06 4.37 2.19-.13.09-2.38 1.37-2.38 4.19 0 3.26 2.85 4.42 2.96 4.45z"/></svg>';
  const DISCORD = '<svg class="cbx-g" viewBox="0 0 127.14 96.36" width="22" height="17" aria-hidden="true" focusable="false"><path fill="currentColor" d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0a105.89 105.89 0 0 0-26.25 8.09C2.79 32.65-1.71 56.6.54 80.21a105.73 105.73 0 0 0 32.17 16.15 77.7 77.7 0 0 0 6.89-11.11 68.42 68.42 0 0 1-10.85-5.18c.91-.66 1.8-1.34 2.66-2a75.57 75.57 0 0 0 64.32 0c.87.71 1.76 1.39 2.66 2a68.68 68.68 0 0 1-10.87 5.19 77 77 0 0 0 6.89 11.1 105.25 105.25 0 0 0 32.19-16.14c2.64-27.38-4.51-51.11-18.9-72.15zM42.45 65.69C36.18 65.69 31 60 31 53s5-12.74 11.43-12.74S54 46 53.89 53s-5.05 12.69-11.44 12.69zm42.24 0C78.41 65.69 73.25 60 73.25 53s5-12.74 11.44-12.74S96.23 46 96.12 53s-5.04 12.69-11.43 12.69z"/></svg>';
  const providers = () => {
    const raw = store()?.dataset.signInProviders;
    return raw == null ? ['google'] : raw.split(',').filter(Boolean);
  };
  const PROVIDER_BUTTONS = {
    google: ['cbx-google', GOOGLE_G, 'Continue With Google'],
    apple: ['cbx-apple', APPLE, 'Continue With Apple'],
    discord: ['cbx-discord', DISCORD, 'Continue With Discord'],
  };
  const CLOSE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  const LOCK = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

  // ---------- who is signed in (recorded by cardbit-site-store.js from each state read) ----------
  const signedIn = () => window.CardbitSiteSession?.signedIn;
  const balance = () => window.CardbitSiteSession?.bits;

  // ---------- dialog frame ----------
  let dlg = null, lastFocus = null, busy = false;
  // iPhone ignores overflow:hidden on the page, so swiping inside a window also dragged the page behind it (Trevor, Dec 16 2026
  // 6:09 PM CT: "scrolling is really bad on checkout"). Pin the page in place while a window is open and put it back after.
  let frozenAt = null;
  // How much of the bottom of the screen a browser toolbar covers (iPhone Chrome): a fixed probe stretched top-to-bottom
  // is as tall as the area bottom-anchored windows use; the visual viewport is what is really visible.
  function measureToolbarGap() {
    const r = document.documentElement, vv = window.visualViewport;
    let gap = 0;
    if (vv) {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;top:0;bottom:0;left:0;width:1px;visibility:hidden;pointer-events:none';
      document.body.append(probe);
      gap = Math.round(probe.getBoundingClientRect().height - vv.height - vv.offsetTop);
      probe.remove();
    }
    // iPhone Chrome lays its bottom toolbar over the page without telling the page (the probe and the visual viewport
    // measure the same, gap 0), so a bottom-anchored window sat under it (Trevor's iPhone, Dec 16 2026 6:45 PM CT).
    // The bar is ~68 pt including the home-indicator strip; the sheet drops its own safe-area padding there (auth.css).
    const crios = /CriOS/.test(navigator.userAgent) && /iPhone|iPod/.test(navigator.userAgent);
    r.classList.toggle('cb-crios', crios);
    if (crios && gap <= 4 && window.innerHeight > window.innerWidth) gap = 68;
    if (gap > 4 && gap < 200) { r.style.setProperty('--cb-toolbar-gap', gap + 'px'); r.classList.add('cb-gap'); }
    else { r.style.removeProperty('--cb-toolbar-gap'); r.classList.remove('cb-gap'); }
  }
  try { window.visualViewport?.addEventListener('resize', () => { if (frozenAt !== null) measureToolbarGap(); }); } catch {}
  function freezePage() {
    try { measureToolbarGap(); } catch {}
    if (frozenAt !== null) return;
    frozenAt = window.scrollY || 0;
    const b = document.body.style;
    // The side insets are 0 except where a camera sits at the side (closed folding iPhone, phone turned sideways): the page
    // then keeps the same place behind the window instead of widening under the camera.
    const L = 'env(safe-area-inset-left, 0px)', R = 'env(safe-area-inset-right, 0px)';
    b.position = 'fixed'; b.top = -frozenAt + 'px'; b.left = L; b.right = R; b.width = 'calc(100% - ' + L + ' - ' + R + ')';
  }
  function unfreezePage() {
    if (frozenAt === null) return;
    const y = frozenAt; frozenAt = null;
    const b = document.body.style;
    b.position = ''; b.top = ''; b.left = ''; b.right = ''; b.width = '';
    window.scrollTo({ top: y, left: 0, behavior: 'instant' });
  }
  // Swap a dialog between modal (blocks the page) and plain (lets a wallet's own screen sit on top), keeping it shown.
  function setModal(d, modal) {
    if (!d || !d.isConnected || typeof d.showModal !== 'function') return;
    const isModal = d.matches(':modal');
    if (modal === isModal) return;
    try { if (d.open) d.close(); if (modal) d.showModal(); else d.show(); } catch {}
  }
  function close() {
    if (!dlg || busy) return;
    const old = dlg; dlg = null;
    if (S && S.dlg === old) { clearTimeout(S.walletTimer); try { S.ctrl?.destroy?.(); } catch {} }
    if (S && S.dlg === old) sheetStep('closed');
    if (old.open) old.close();
    old.remove();
    document.documentElement.classList.remove('cbx-lock');
    unfreezePage();
    if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
    lastFocus = null;
    // The Buy window closed with nothing paid: the new-collector tour asks once whether to show its One-Hour Bonus (Dec 25 2026).
    // refused = the checkout couldn't start here (a blocked state, a limit they set), or it went on to another page.
    if (S && S.dlg === old) try { document.dispatchEvent(new CustomEvent('cardbit:buy-closed', { detail: { refused: !!S.redirect || !(S.pay || S.loading || S.waitingForZip || S.waitingForAmount) } })); } catch {}
  }
  function open(label, html, cls) {
    // Close a storefront dialog that asked the shopper to sign in, so only one window shows.
    store()?.querySelector('dialog.cb-dialog:not(.cbx) [data-cb-do=close]')?.click();
    // The free pack spin window steps aside (as Not Now) so it can't sit over or close Buy (Dec 6 2026).
    document.querySelector('dialog.cbws:not([data-busy="1"]) [data-cbws=later]')?.click();
    if (dlg) { dlg.remove(); dlg = null; } else lastFocus = document.activeElement;
    dlg = document.createElement('dialog');
    dlg.className = 'cb-dialog cbx ' + (cls || '');
    dlg.setAttribute('aria-labelledby', 'cbx-title');
    dlg.innerHTML = '<button type="button" class="cbx-x" data-cbx="close" aria-label="Close">' + CLOSE + '</button>' + html;
    (store() || document.body).append(dlg);
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
    // The second tap of a double tap on the button that opened this: on a computer it landed beside the window and closed it.
    const shownAt = performance.now();
    if (/\bcbs-quick\b/.test(cls)) dlg.addEventListener('click', e => { if (performance.now() - shownAt < 500) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    dlg.addEventListener('click', e => {
      if (e.target === dlg) { const b = dlg.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close(); }
    });
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    document.documentElement.classList.add('cbx-lock');
    freezePage();
    focusFirst();
    if (!window.CardbitSiteSession) keepOpen(dlg);
    return dlg;
  }
  // Opened before the store has its data (the free pack page for ad clicks): drawing the store replaces everything in it, this
  // window too, so it goes back in with what was typed.
  function keepOpen(d) {
    const root = store(), until = Date.now() + 30_000;
    if (!root) return;
    let field = document.activeElement;
    d.addEventListener('focusin', e => { field = e.target; });
    new MutationObserver((_, o) => {
      if (dlg !== d || Date.now() > until) { o.disconnect(); return; }
      if (d.isConnected) return;
      if (window.CardbitSiteSession) o.disconnect();
      d.style.animation = 'none';
      d.removeAttribute('open');
      root.append(d);
      d.showModal();
      field?.focus?.({ preventScroll: true });
    }).observe(root, { childList: true });
  }
  function focusFirst() {
    const first = dlg?.querySelector('[data-cbx-focus]') || dlg?.querySelector('input:not([type=hidden]),select,button:not(.cbx-x)');
    first?.focus({ preventScroll: true });
  }
  function setError(text) {
    const el = dlg?.querySelector('[data-cbx-error]');
    if (el) { el.textContent = text || ''; el.hidden = !text; }
  }
  function setBusy(button, on, label) {
    busy = on;
    if (!button) return;
    if (on) { button.dataset.label = button.innerHTML; button.disabled = true; button.innerHTML = '<span class="cbx-spin" aria-hidden="true"></span>' + esc(label); }
    else { button.disabled = false; if (button.dataset.label) button.innerHTML = button.dataset.label; }
  }
  async function post(url, fields) {
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(fields)) if (v != null) body.set(k, String(v));
    let res, data;
    try { res = await fetch(url, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, body }); }
    catch { throw new Error('Cardbit Could Not Be Reached. Check Your Connection and Try Again.'); }
    try { data = await res.json(); } catch { data = {}; }
    if (!res.ok || data.error) throw Object.assign(new Error(data.error || 'Something Went Wrong. Please Try Again.'), { code: data.code, state: data.state, status: res.status });
    return data;
  }

  // ---------- Sign In ----------
  const head = (kicker, title, sub, emblem = true) =>
    '<div class="cbx-head">' + (emblem && asset('brand-emblem.png') ? '<img class="cbx-emblem" alt="" width="40" height="40" src="' + esc(asset('brand-emblem.png')) + '">' : '') +
    '<p class="cb-kicker">' + esc(kicker) + '</p><h2 id="cbx-title">' + esc(title) + '</h2>' + (sub ? '<p class="cbx-sub">' + sub + '</p>' : '') + '</div>';
  const errorLine = '<p class="cbx-error" data-cbx-error role="alert" hidden></p>';
  const terms = '<p class="cbx-fine">By Continuing You Agree to the <a href="/policies" target="_blank" rel="noopener">Terms and Privacy Policy</a>.</p>';

  // First visit (Dec 24 2026, first-visit.ts). Most ad visitors arrive inside Facebook's or Instagram's own browser, which doesn't
  // share the phone's Google sign-in: Dec 21 to 24, 68% of the people who chose Google there came back signed in, against 96% in
  // a normal browser. So the email code comes first there, and someone who comes back without finishing is offered it again.
  const FV = document.documentElement.dataset.fv === '1';
  const APP_BROWSER = /FBAN|FBAV|FB_IAB|Instagram|BytedanceWebview|musical_ly|Snapchat|Pinterest/i.test(navigator.userAgent);
  const CODE_FIRST = FV && APP_BROWSER;
  const TRIED_KEY = 'cardbit:provider-tried';
  // On Android a tapped link can open Chrome, where the phone's Google account is (app-chrome.ts). Chrome starts with nothing this
  // browser saved, so the address carries it: the ad's tags, a friend's code, an email's code and the top-up they were making.
  const CHROME = document.documentElement.dataset.ac === '1' && /Android/.test(navigator.userAgent) && /FBAN|FBAV|FB_IAB|Instagram/.test(navigator.userAgent) && !/CardbitApp\//.test(navigator.userAgent);
  const LANDING_KEY = 'cardbit:landing';
  if (CHROME) try {
    const q = new URLSearchParams(location.search), keep = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'fbclid'].filter(k => q.get(k)).map(k => [k, q.get(k)]);
    if (keep.length) session.set(LANDING_KEY, JSON.stringify(keep));
  } catch {}
  // Accept or Decline for ad cookies goes along as a note only the server can write (app-choice.server.ts). It is asked for ahead of
  // the tap, because the tap needs a finished link. window.cardbitChoice is also read by the free pack page's button (ad-pack.ts).
  const CARRY = document.documentElement.dataset.cc === '1' && /FBAN|FBAV|FB_IAB|Instagram/.test(navigator.userAgent) && !/CardbitApp\//.test(navigator.userAgent);
  let carryAt = 0;
  function carryChoice() {
    if (!CARRY || !/(?:^|; )cb_consent=/.test(document.cookie) || Date.now() - carryAt < 6e5) return;
    carryAt = Date.now();
    fetch('/auth/app-choice' + (/[?&]free-pack-page=1(?:&|$)/.test(location.search) ? '?try=1' : ''), { headers: { accept: 'application/json' } })
      .then(r => r.ok ? r.json() : null).then(j => { window.cardbitChoice = j && j.cc ? '&cc=' + j.cc : ''; }).catch(() => {});
  }
  addEventListener('cardbit:ad-choice', () => { window.cardbitChoice = ''; carryAt = 0; carryChoice(); });
  carryChoice();
  function chromeReturn(path) {
    const u = new URL(path, location.origin), put = (k, v) => {
      if (!v || u.searchParams.has(k)) return;
      const had = u.search; u.searchParams.set(k, v);
      if ((u.pathname + u.search).length > 500) u.search = had; // safeReturn's limit
    };
    const buying = /^buy:(\d*)$/.exec(signInState.after || ''), ref = local.get('cbRef');
    if (buying && buying[1]) put('cb_buy', buying[1]);
    if (ref && ref.code && Date.now() - Number(ref.at || 0) < 30 * 864e5) put('ref', String(ref.code));
    put('promo', savedPromo());
    try { JSON.parse(session.get(LANDING_KEY) || '[]').forEach(([k, v]) => put(k, v)); } catch {}
    return u.pathname + u.search;
  }
  function chromeLink() {
    const q = '?return_to=' + encodeURIComponent(chromeReturn(signInState.returnTo || here())) + '&age=1' + (window.cardbitChoice || '');
    return 'intent://' + location.host + '/auth/google/app' + q + '#Intent;scheme=' + location.protocol.slice(0, -1) + ';package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(location.origin + '/auth/google' + q) + ';end';
  }
  // Left behind in the app after Chrome opened, or when it didn't. `link`: the free pack page's button opened it (away).
  function chromeStep(link) {
    const back = signInState.returnTo || here(), free = /[?&]free-pack=1\b/.test(back) && window.cardbitWelcomeOn;
    open('Sign In',
      head('Sign In', 'Finish in Chrome', free ? (link ? 'Sign In There and Open Your Free Pack.' : 'Sign In With Google There and Open Your Free Pack.') : 'Sign In With Google There and Pick Up Where You Left Off.') +
      '<a class="cb-primary cbx-wide cbx-chrome" data-cbx="chrome-again" href="' + esc(link || chromeLink()) + '">Open Chrome Again</a>' +
      '<div class="cbx-or"><span>Chrome Didn’t Open?</span></div>' +
      '<button type="button" class="cb-secondary cbx-wide" data-cbx="change-email">Get a Code by Email</button>' +
      '<div class="cbx-links cbx-chrome-links"><a class="cbx-link" data-cbx="provider-here" href="/auth/google?return_to=' + encodeURIComponent(back) + '&age=1">Use Google Here Instead</a></div>',
      'cbx-signin');
  }
  let signInState = { returnTo: null, after: null, email: '' }, leftFor = null;
  // The free pack page's button left for the phone's own browser (ad-pack.ts). What is here for someone who comes back, or if it
  // never opened: on Android the same step as Google's button, on an iPhone the sign-in window with the email code.
  function away({ to, link, returnTo }) {
    if (signedIn() === true) return;
    signInState = { returnTo: sameOrigin(returnTo), after: null, email: signInState.email || '', age: false };
    if (to === 'chrome') { chromeStep(link); return; }
    leftFor = { to, link };
    emailStep();
  }
  function signIn(opts = {}) {
    leftFor = null;
    carryChoice();
    signInState = { returnTo: opts.returnTo ? sameOrigin(opts.returnTo) : null, after: opts.after || null, email: signInState.email || '', age: false };
    emailStep(opts.error);
  }
  function emailStep(error, note) {
    const back = signInState.returnTo || here();
    const ticked = !!local.get(AGE_TICK_KEY);
    const buttons = providers().filter(p => PROVIDER_BUTTONS[p]).map(p => {
      const [cls, logo, label] = PROVIDER_BUTTONS[p];
      return '<a class="cbx-provider ' + cls + '" data-cbx="provider" href="/auth/' + p + '?return_to=' + encodeURIComponent(back) + '">' + logo + '<span>' + label + '</span></a>';
    }).join('');
    const byProvider = buttons ? '<div class="cbx-providers">' + buttons + '</div>' : '', or = buttons ? '<div class="cbx-or"><span>or</span></div>' : '';
    const byEmail = '<form class="cbx-form" data-cbx-form="send" novalidate><label for="cbx-email">Email</label>' +
      '<input id="cbx-email" name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" required value="' + esc(signInState.email) + '"' + (buttons ? '' : ' data-cbx-focus') + '>' +
      errorLine + (note ? '<p class="cbx-note" role="status">' + esc(note) + '</p>' : '') + '<button type="submit" class="cb-primary cbx-wide">Email Me a Sign-In Code</button></form>';
    open('Sign In',
      (/[?&]free-pack=1\b/.test(back) && window.cardbitWelcomeOn
        ? head('Free Welcome Pack', 'Sign In for Your Free Pack', 'New Here? Signing In Creates Your Account. Then Join Our Emails and Text Alerts and Spin for One Free Pack.')
        : head('Collector Account', 'Sign In to Cardbit', 'Open Packs, Keep Your Pulls and Buy Cardbits. New Here? Signing In Creates Your Account.')) +
      (running(guestOffer) ? '<p class="cbx-guarantee cbx-firsttopup"><b class="cbx-ft-head">+' + num(guestOffer.pct) + '% Bonus on Your First Top-Up</b><span class="cbx-ft-sub">Saved for You. Sign In and It’s on Your Account.</span></p>' : '') +
      '<label class="cbx-check"><input type="checkbox" data-cbx-age' + (ticked ? ' checked' : '') + '><span>I’m 18 or Older and Agree to the <a href="/policies" target="_blank" rel="noopener">Terms and Privacy Policy</a>.</span></label>' +
      (CODE_FIRST ? byEmail + or + byProvider : byProvider + or + byEmail) +
      (leftFor ? '<div class="cbx-links cbx-chrome-links"><button type="button" class="cbx-link" data-cbx="leave-again">' + (leftFor.to === 'safari' ? 'Open in Safari Instead' : 'Open in Your Browser Instead') + '</button></div>' : '') + inviteBox(),
      'cbx-signin' + (CODE_FIRST ? ' cbx-codefirst' : ''));
    wireInviteBox();
    if (error) setError(error);
  }
  const triedProvider = name => { if (CODE_FIRST) session.set(TRIED_KEY, JSON.stringify({ at: Date.now(), name, returnTo: signInState.returnTo, after: signInState.after })); };
  // Back on the site still signed out after leaving for Google, Apple or Discord inside an app's browser: open the window again, once.
  async function providerBack() {
    let t = null; try { t = JSON.parse(session.get(TRIED_KEY)); } catch {}
    if (!t || !CODE_FIRST) return;
    session.set(TRIED_KEY, null);
    if (Date.now() - t.at > 15 * 60_000) return;
    try { const v = await (await fetch('/api/store/state?lite=1', { credentials: 'same-origin', cache: 'no-store' })).json(); if (v.account) return; } catch { return; }
    if (dlg && !dlg.classList.contains('cbx-signin')) return;
    signInState = { ...signInState, returnTo: t.returnTo ? sameOrigin(t.returnTo) : null, after: t.after || null };
    emailStep('', t.name + ' Sign-In Didn’t Finish. A Code by Email Works Here, No Password Needed.');
  }
  if (CODE_FIRST) window.addEventListener('pageshow', providerBack);
  // Invite codes (Dec 7 2026): a friend's code typed here is kept like a ?ref= link and claimed once signed in.
  function inviteBox() {
    const saved = local.get('cbRef');
    const code = saved && saved.code && Date.now() - Number(saved.at || 0) < 30 * 864e5 ? String(saved.code) : '';
    return '<details class="cbx-invite"' + (code ? ' open' : '') + '><summary>Have an Invite Code?</summary>' +
      '<label for="cbx-invite">Friend’s Invite Code</label><input id="cbx-invite" data-cbx-invite maxlength="10" autocomplete="off" autocapitalize="characters" spellcheck="false" value="' + esc(code) + '">' +
      '<p class="cbx-fine" data-cbx-invite-note>New Accounts Only. Your Bonus Comes With Your First Top-Up of $10 or More.</p></details>';
  }
  function wireInviteBox() {
    const box = dlg?.querySelector('[data-cbx-invite]'), note = dlg?.querySelector('[data-cbx-invite-note]');
    if (!box) return;
    box.addEventListener('input', () => {
      const code = box.value.trim().toUpperCase();
      if (/^[A-Z0-9]{5,10}$/.test(code)) { local.set('cbRef', { code, at: Date.now() }); if (note) note.textContent = 'Code Saved. Sign In, Then Top Up $10 or More to Get Your Bonus.'; }
      else if (!code) { try { localStorage.removeItem('cbRef'); } catch {} }
    });
  }
  function ageTicked() {
    const box = dlg?.querySelector('[data-cbx-age]');
    if (!box) return signInState.age === true;
    if (!box.checked) { setError(AGE_MSG); box.focus(); return false; }
    signInState.age = true; local.set(AGE_TICK_KEY, true);
    return true;
  }
  function codeStep(email, note) {
    open('Sign In',
      head('Check Your Email', 'Enter Your Code', 'We Sent a 6-Digit Code to <b>' + esc(email) + '</b>. It Works for 10 Minutes.') +
      '<form class="cbx-form" data-cbx-form="verify" novalidate><label for="cbx-code">Sign-In Code</label>' +
      '<input id="cbx-code" class="cbx-code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required data-cbx-focus>' +
      errorLine + (note ? '<p class="cbx-note" role="status">' + esc(note) + '</p>' : '') +
      '<button type="submit" class="cb-primary cbx-wide">Sign In</button></form>' +
      '<div class="cbx-links"><button type="button" class="cbx-link" data-cbx="resend">Send a New Code</button><button type="button" class="cbx-link" data-cbx="change-email">Use a Different Email</button></div>',
      'cbx-signin');
  }
  async function sendCode(button, resend) {
    const input = dlg?.querySelector('#cbx-email');
    const email = resend ? signInState.email : String(input?.value || '').trim();
    if (!resend && !ageTicked()) return;
    if (!resend && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { setError('Enter a Valid Email Address.'); input?.focus(); return; }
    setError(''); setBusy(button, true, 'Sending…');
    try {
      const r = await post('/sign-in', { intent: 'send', email, return_to: signInState.returnTo || here() });
      busy = false; signInState.email = r.email || email;
      codeStep(signInState.email, resend ? 'A New Code Is on Its Way.' : '');
    } catch (e) { setBusy(button, false); setError(e.message); }
  }
  async function verify(button) {
    const input = dlg?.querySelector('#cbx-code');
    const code = String(input?.value || '').replace(/\D/g, '');
    if (code.length !== 6) { setError('Enter the 6-Digit Code From the Email.'); input?.focus(); return; }
    setError(''); setBusy(button, true, 'Signing In…');
    try {
      await post('/sign-in', { intent: 'verify', email: signInState.email, code, age: signInState.age ? '1' : null, return_to: signInState.returnTo || here() });
      finishSignIn();
    } catch (e) { setBusy(button, false); setError(e.message); input?.select(); }
  }
  function finishSignIn() {
    // The next page draws the member header from its first frame (no slide; see APP_EARLY in shell.server.ts).
    try { localStorage.setItem('cbMember', '1'); sessionStorage.removeItem('cbStoreSnap'); } catch (e) { /* private mode */ }
    if (signInState.after) session.set(AFTER_KEY, signInState.after);
    const to = signInState.returnTo;
    busy = false;
    if (to && to !== here()) location.assign(to); else location.reload();
  }

  // ---------- Buy Cardbits (one-tap sheet) ----------
  // Dec 5 2026 (Trevor): a wallet-style sheet. Apple Pay / Google Pay is the default and needs no typing: the server
  // takes the billing state from the connection (or the state picked last time) and only a taxed state (Alabama) asks
  // for a ZIP. Presets or the keypad set the amount, and the open Stripe checkout is changed in place, so the wallet
  // button always charges what the sheet shows. Card (with Cash App Pay and Link) is the fallback in the method menu.
  const TOPUP_MIN = 1000, BONUS_FROM = 50000;
  const TOPUP_MAX = Number(document.querySelector('meta[name="cb-topup-max"]')?.content) || 200000;
  const PRESETS = [1000, 5000, 10000, 25000, 50000, 100000].filter(b => b <= TOPUP_MAX);
  // Accounts in the Round Two offer also get a $25 button (state.account.buy25, Dec 23 2026).
  // While a Free Pack event runs on an amount between $25 and $50 (Trevor, Dec 28 2026: every $35), its button takes the $25
  // button's place for everyone, and goes away by itself when the event ends.
  const promoBits = () => { const b = Number(spinOffer()?.minDollars) * 100; return b > 2500 && b < 5000 && validCustom(b) ? b : 0; };
  const presets = () => { const second = promoBits() || (liveAcct()?.buy25 ? 2500 : 0); return second ? [1000, second].concat(PRESETS.slice(1)) : PRESETS; };
  const bonusFor = bits => bits >= BONUS_FROM ? Math.floor(bits * .05) : 0;
  const validCustom = bits => Number.isInteger(bits) && bits % 100 === 0 && bits >= TOPUP_MIN && bits <= TOPUP_MAX;
  const STATE_NAME = Object.fromEntries(STATES);
  const EXCLUDED = 'HI ID NV UT WA'.split(' ');
  // Sales tax: the server lists taxed states in <meta name="cb-tax-states">; Stripe works out the exact amount.
  const TAX_STATES = String(document.querySelector('meta[name="cb-tax-states"]')?.content || '').split(',').filter(Boolean);
  const normPromo = v => String(v || '').trim().toUpperCase().replace(/\s+/g, '');
  const sessionIdOf = pay => String(pay?.clientSecret || '').split('_secret_')[0];

  // "What it opens": cheapest pack in stock, plus the priciest one it covers (from the live pack list when loaded).
  const ICON = {
    applePay: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path fill="currentColor" d="M16.37 1.43c0 1.14-.5 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.21-2.98.8-.94 2.14-1.64 3.25-1.68.03.13.05.28.05.43zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.94 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.65-.88-1.7 0-2.31.91-3.69.91-1.4 0-2.36-1.25-3.47-2.83C3.89 18.37 2.9 15.66 2.9 13.08c0-4.14 2.69-6.34 5.34-6.34 1.4 0 2.58.92 3.46.92.84 0 2.15-.98 3.75-.98.61 0 2.8.06 4.24 2.12-.12.09-2.28 1.33-2.28 4.06 0 3.16 2.78 4.28 2.86 4.31z"/></svg>',
    googlePay: '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
    card: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><rect x="2.5" y="5" width="19" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2.5 10h19" stroke="currentColor" stroke-width="2"/></svg>',
    gift: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><rect x="3.5" y="9" width="17" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2.5 9h19M12 9v11M12 9c-1.5-3-5-4-5-1.5S10 9 12 9zm0 0c1.5-3 5-4 5-1.5S14 9 12 9z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    clock: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M3 3.5V8h4.5M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    tag: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M3 12.6V4h8.6l9 9-8.6 8.6z" fill="currentColor" opacity=".9"/><circle cx="7.5" cy="8.5" r="1.6" fill="#0d1416"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    del: '<svg viewBox="0 0 28 20" width="28" height="20" aria-hidden="true" focusable="false"><path d="M8.5 1.5h16a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-16L1.5 10z" fill="currentColor"/><path d="M12.5 6.5l7 7m0-7l-7 7" stroke="#141c1f" stroke-width="2.2" stroke-linecap="round"/></svg>',
  };
  // Wallets come only from Stripe's answer for this exact phone and browser (Dec 6 2026: guessing Apple Pay from an
  // iPhone left iPhone Chrome with no way to pay). Card is always one tap away.
  const WALLET_WAIT_MS = 3500;
  // The short window for someone who never bought (firstTopup.quick; SITE_QUICK_BUY in buyer-offers.ts). Dec 24 2026: half of the
  // people who tapped Top Up on the tour closed the window before it showed a way to pay. Android phones needed about 6 seconds (Google
  // Pay answers after WALLET_WAIT_MS there), and on phones the buttons started below the edge of the screen. Here Pay With Card is there
  // from the first moment, the wallets fill a space kept for them, and the bonus details and promo code are one tap away.
  const QUICK_WALLET_WAIT_MS = 10000, QUICK_MAX = 10000;
  const quickBuy = () => !!firstTopup()?.quick;

  let S = null; // the open sheet
  const sheetOpen = () => !!(S && dlg && dlg.classList.contains('cbx-sheet') && dlg === S.dlg);
  // Steps for staff reports (Dec 6 2026): the sheet opens a pending top-up before the shopper does anything, so it says what
  // happened next (wallets offered, card form, Pay tapped, error, closed) and only a tapped Pay counts as an abandoned checkout.
  function sheetStep(step, detail) {
    try {
      const id = S && S.pay && S.pay.topupId;
      if (!id) return;
      if (step === 'card' || step === 'closed' || step === 'cancel' || step === 'short') { S.sent = S.sent || {}; if (S.sent[id + step]) return; S.sent[id + step] = 1; }
      const fd = new FormData();
      fd.append('topup', id); fd.append('step', step);
      if (detail) fd.append('detail', String(detail).slice(0, 200));
      if (!(navigator.sendBeacon && navigator.sendBeacon('/checkout/cardbits/step', fd)))
        fetch('/checkout/cardbits/step', { method: 'POST', body: fd, credentials: 'same-origin', keepalive: true }).catch(() => {});
    } catch {}
  }

  // Which Buy Cardbits window to show (Trevor, Dec 5 2026: "I like this for the app but not yet for the website"):
  // the one-tap sheet only when FROM_APP (Safari's payment sheet the app opens); everywhere else the classic window.
  // iPhone app (Dec 5 2026): payments run in Safari's sheet so Apple Pay always works. The app's bridge
  // (window.webkit.messageHandlers.cardbit) signs that sheet in and opens /cardbits?cb_buy=..., which opens this
  // same window there. Signed-out and age checks still happen here first.
  const IN_APP = /\bCardbitApp\//.test(navigator.userAgent);
  // FROM_APP: this page is the app itself or Safari's sheet the app opened (/app-link adds cb_app=1; kept for the
  // tab's life). App-only screens, like the one-tap Buy sheet, check this (Trevor, Dec 5 2026: app first, site later).
  const FROM_APP = IN_APP || (() => {
    try {
      if (/[?&]cb_app=1(&|$)/.test(location.search)) { sessionStorage.setItem('cardbit:from-app', '1'); return true; }
      return sessionStorage.getItem('cardbit:from-app') === '1';
    } catch { return false; }
  })();
  window.CardbitFromApp = FROM_APP;
  // Website one-tap sheet: server switch SITE_BUY_SHEET=on adds <meta name="cb-buy-sheet" content="on"> (draft preview first; Dec 5 2026).
  const SHEET_ON_SITE = document.querySelector('meta[name="cb-buy-sheet"]')?.content === 'on';
  const appPay = path => { try { window.webkit.messageHandlers.cardbit.postMessage({ type: 'pay', path }); return true; } catch { return false; } };
  // Buy & Open (Dec 5 2026, Trevor approved "Buy This Pack $X"): opts.pack {title, count} names the pack(s) the shopper
  // is short for, and opts.then runs once the payment is credited, so the pack opens without a second click.
  let afterPaid = null, lastBuyOpts = {};
  // Smallest whole-dollar top-up that covers `need` Cardbits ($10 minimum), in Cardbits (= cents).
  // First purchase (Trevor, Dec 8 2026: next-pack offer after the Welcome Pack, never under $10): the +20% First Top-Up
  // Bonus counts toward the pack, so $10 (1,200 Cardbits with the bonus) covers a 1,200-Cardbit pack instead of $12.
  // coverFor picks the amount and amountOk (below) accepts it, so both use the same total. Until Dec 23 2026 amountOk left
  // the First Top-Up Bonus out: "Buy & Open · $10" on a 1,200-Cardbit pack then refused its own $10 and nobody could pay.
  // The Two-Pack Offer ($10 = two packs) also counts the locked sign-up Cardbits that the first top-up releases.
  const addsUpTo = c => c + bonusFor(c) + eventBonus(c) + firstTopupBonus(c) + boostBonus(c) + (twoPackBonus(c) ? twoPackBonus(c) + unlockNow().signup + unlockNow().sell : 0) + roundTwoBonus(c);
  const coverFor = need => {
    const n = Number(need) || 0;
    let c = Math.min(TOPUP_MAX, Math.max(TOPUP_MIN, Math.ceil(n / 100) * 100));
    while (c - 100 >= TOPUP_MIN && addsUpTo(c - 100) >= n) c -= 100;
    return c;
  };
  const firstPack = () => { try { return window.CardbitStoreContext?.state?.()?.account?.firstPack || null; } catch { return null; } };
  // First Top-Up Bonus (Dec 5 2026): +20% on the first purchase while the countdown runs (server pays it at credit).
  const firstTopup = () => { try { const f = withClaimed(window.CardbitStoreContext?.state?.()?.account)?.firstTopup; if (!f || !f.endsAt || Date.parse(f.endsAt) > Date.now()) return f || null; return f.boost ? { ...f, pct: f.basePct, capBits: 0, endsAt: null, boost: false } : null; } catch { return null; } }; // a limited-time size that just ended leaves the normal +20%
  // Buy window copy (Trevor, Dec 6 2026: "needs to read better"): short headline here, the bonus on every tile and in You Get.
  // Locked Cardbits (Dec 6 2026): sign-up Cardbits and held Sell Back Cardbits that the first top-up unlocks.
  const lockedOf = f => Math.max(0, Number(f?.lockedBits) || 0);
  const firstTopupLine = (sub = 'Added to Any Amount Below', pack = false) => { const f = firstTopup(); if (f?.boost) return doubleLine(f, pack); if (f && twoPackBonus(1)) return twoPackLine(); if (f && noStackEvent()) return '<span class="cbx-guarantee cbx-firsttopup"><b class="cbx-ft-head">First Top-Up Bonus Doesn’t Stack Today</b><span class="cbx-ft-sub">Today’s +' + Number(noStackEvent().pct) + '% Top-Up Bonus Applies Instead.</span>' + (lockedOf(f) ? '<span class="cbx-ft-unlock">It Still Unlocks Your ' + num(lockedOf(f)) + ' Locked Cardbits and Your Earned Rewards.</span>' : '') + '</span>'; return f ? '<span class="cbx-guarantee cbx-firsttopup"><b class="cbx-ft-head">+' + Number(f.pct) + '% Bonus On Your First Top-Up</b><span class="cbx-ft-sub">' + (f.capBits || !loopLine(pack) ? sub + (f.capBits ? ', Up to ' + num(f.capBits) : '. No Cap') + '.' : loopLine(pack)) + '</span>' +
    (lockedOf(f) ? '<span class="cbx-ft-unlock">It Also Unlocks Your ' + num(lockedOf(f)) + ' Locked Cardbits and Your Earned Rewards.</span>' : '') + '</span>' : ''; };
  const unlockNow = () => { const a = liveAcct(); if (!a?.topupLock && !a?.firstTopup) return { signup: 0, sell: 0 };
    const f = a.firstTopup; return { signup: Math.max(0, Number(f?.signupBits) || 0), sell: Math.max(0, Number(f ? f.sellBackBits : a.topupLock?.sellBackBits) || 0) }; };
  const liveAcct = () => { try { return window.CardbitStoreContext?.state?.()?.account || null; } catch { return null; } };
  // Pack Pass invite for repeat buyers (Trevor, Dec 7 2026: no site-wide bar; show it where they top up).
  // state.account.passInvite comes only for accounts with no Pack Pass ever paid; `after` = the Cardbits Added screen,
  // where the top-up that just landed counts toward `need`.
  const passInvite = (after = false) => { try { const v = window.CardbitStoreContext?.state?.()?.account?.passInvite; return v && (Number(v.topups) + (after ? 1 : 0)) >= Number(v.need || 2) ? v : null; } catch { return null; } };
  const passLine = () => { const v = passInvite(); return v ? '<p class="cbx-passline">Top Up Often? <a href="/pass?from=buy-window">Pack Pass</a> Adds Cardbits Every Month, With +' + Number(v.pct) + '% on Your First Month.</p>' : ''; };
  const passCard = () => { const v = passInvite(true); if (!v) return ''; const b = v.bonus || {};
    return '<a class="cbx-passcard" href="/pass?from=topup-done"><span class="cbx-passcard-k">Pack Pass</span><b>Get Cardbits Every Month, +' + Number(v.pct) + '% on Month 1</b>' +
      '<span class="cbx-passcard-t">Plus +' + num(b.plus || 0) + ' · Pro +' + num(b.pro || 0) + ' · Ultimate +' + num(b.ultimate || 0) + ' Bonus Cardbits on Your First Month. Cancel Any Time.</span><span class="cbx-passcard-cta">See Plans</span></a>'; };
  // Top-Up Bonus event (Trevor, Dec 15 2026: "+10% unlimited top up bonus tonight"): state.account.topupEvent while it
  // runs. The server adds it to the checkout's bonus (SiteTopup.eventBits) on top of every other bonus.
  const topupEvent = () => { try { const v = window.CardbitStoreContext?.state?.()?.account?.topupEvent; return v && Date.parse(v.endsAt) > Date.now() ? v : null; } catch { return null; } };
  const eventBonus = bits => { const v = topupEvent(); if (!v || !(bits > 0) || bits < (Number(v.minDollars) || 0) * 100) return 0; const b = Math.floor(bits * Number(v.pct) / 100); return v.capBits ? Math.min(Number(v.capBits), b) : b; };
  const endsCT = iso => { const t = new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }); return t === '12:00 AM' ? 'at Midnight CT' : t + ' CT'; };
  const eventLine = () => { const v = boosted() && !boosted().stacks ? null : topupEvent(); return v ? '<span class="cbx-guarantee cbx-firsttopup cbx-topupevent"><b class="cbx-ft-head">+' + Number(v.pct) + '% Bonus On ' + (Number(v.minDollars) > 0 ? '$' + Number(v.minDollars) + '+ Top-Ups' : 'Every Top-Up') + ' Today</b><span class="cbx-ft-sub">' + (v.capBits ? 'Up to ' + num(v.capBits) + ' Bonus Cardbits' : 'No Cap') + '. Ends ' + endsCT(v.endsAt) + '.' + (firstTopup() ? ' Adds to Your First Top-Up Bonus.' : '') + '</span></span>' : ''; };
  // Mystery Bonus (Jan 3 2027; app/site/promos/mystery-bonus.server.ts): the server rolls it when the payment is credited, so this
  // only says what a top-up can get. Not with Double Cardbits, like there.
  const mystery = bits => { try { const v = window.CardbitStoreContext?.state?.()?.mysteryBonus; return v && Date.parse(v.endsAt) > Date.now() && !(boosted() && !boosted().stacks) && (bits == null || bits >= Number(v.minDollars) * 100) ? v : null; } catch { return null; } };
  const mysteryLine = () => { const v = mystery(); return v ? '<span class="cbx-guarantee cbx-firsttopup cbx-topupevent"><b class="cbx-ft-head">Mystery Bonus On $' + Number(v.minDollars) + '+ Top-Ups ' + (v.allDay ? 'Today' : 'Tonight') + '</b><span class="cbx-ft-sub">A Random +' + v.odds.map(o => o.pct + '% (' + o.chance + '% Chance)').join(', ') + '. Revealed After You Pay. Ends ' + endsCT(v.endsAt) + '.</span></span>' : ''; };
  // Free Pack Spin (Trevor, Dec 16 2026): state.account.topupSpin.offer while a topup_spin event runs and this account
  // hasn't earned it yet: a $20+ top-up earns one free pack spin (the spin window opens after the top-up is credited).
  const spinOffer = () => { try { const v = window.CardbitStoreContext?.state?.()?.account?.topupSpin?.offer; return v && Date.parse(v.endsAt) > Date.now() ? v : null; } catch { return null; } };
  const spinLine = () => { const v = spinOffer(), day = v?.allDay ? 'Today' : 'Tonight'; return v ? '<span class="cbx-guarantee cbx-firsttopup cbx-topupevent cbx-topupspin">' + (v.every ? '<b class="cbx-ft-head">A Free Pack for Every $' + Number(v.minDollars) + ' You Top Up ' + day + '</b><span class="cbx-ft-sub">No Limit: $' + (Number(v.minDollars) * 2) + ' = 2 Free Packs. Ends ' : '<b class="cbx-ft-head">Free Pack With a $' + Number(v.minDollars) + '+ Top-Up ' + day + '</b><span class="cbx-ft-sub">One Free Pack per Account. Ends ') + endsCT(v.endsAt) + '.</span></span>' : ''; };
  // No stacking with a 20%+ Top-Up Bonus event (Dec 22 2026, Christmas Day): the server pays only what the First Top-Up
  // Bonus adds above the event's bonus (first-topup.server.ts NO_STACK_EVENT_PCT), so the window shows the same.
  const boosted = () => { const f = firstTopup(); return f?.boost ? f : null; };
  const noStackEvent = () => { const v = topupEvent(); return v && (boosted() ? !boosted().stacks : Number(v.pct) >= 20) ? v : null; };
  // Double Cardbits (Trevor, Dec 23 2026; app/site/promos/first-double.server.ts): firstTopup.boost = +100% up to capBits for a
  // stated time in place of the +20% (basePct, paid instead when it is more). A Top-Up Bonus event counts toward it.
  // The One-Hour Bonus (hour-offer.server.ts) is the same thing at +50%, but an event adds to it (firstTopup.stacks).
  // What a first top-up usually opens, sell backs included (SITE_BUY_LOOP, Dec 23 2026; buyer-offers.ts LOOP). Sent by the server; not in a pack's own window.
  const loopLine = pack => { const l = !pack && firstTopup()?.loop; return l ? 'Half of New Collectors Open ' + num(l.packs) + ' or More Packs on Their First ' + usd(l.cents) + '.' : ''; };
  const doubleLine = (f, pack) => '<span class="cbx-guarantee cbx-firsttopup"><b class="cbx-ft-head">' + (Number(f.pct) === 100 ? 'Double Cardbits' : '+' + num(f.pct) + '% Bonus') + ' on Your First Top-Up</b><span class="cbx-ft-sub">+' + num(f.pct) + '%, Up to ' + num(f.capBits) + ' Bonus Cardbits. One Time. Ends in ' + countdown(f.endsAt) + '.</span>' + (loopLine(pack) ? '<span class="cbx-ft-unlock">' + loopLine(pack) + '</span>' : '') +
    (lockedOf(f) ? '<span class="cbx-ft-unlock">It Also Unlocks Your ' + num(lockedOf(f)) + ' Locked Cardbits and Your Earned Rewards.</span>' : '') + '</span>';
  const firstTopupBonus = bits => { const f = firstTopup(); if (!f || !(bits > 0)) return 0; let b = Math.floor(bits * Number(f.pct) / 100); if (f.capBits) b = Math.min(Number(f.capBits), b); if (f.boost) { const n = Math.floor(bits * Number(f.basePct) / 100); const big = Number(topupEvent()?.pct) >= 20; b = Math.max(b, f.stacks ? (big ? n - eventBonus(bits) : n) : big ? n : n + eventBonus(bits)); } return noStackEvent() && eventBonus(bits) > 0 ? Math.max(0, b - eventBonus(bits)) : b; };
  // Collector Milestones Top-Up Boost (Dec 18 2026: a collector saw the boost on Rewards but nothing while buying and
  // thought it wasn't applying): state.account.milestoneBoost while one waits. The server pays it when the top-up is
  // credited (+pct% of the Cardbits bought, up to maxBits), claiming it first if Claim wasn't pressed.
  const milestoneBoost = () => { try { return window.CardbitStoreContext?.state?.()?.account?.milestoneBoost || null; } catch { return null; } };
  const boostBonus = bits => { const m = milestoneBoost(); return m && bits > 0 ? Math.min(Number(m.maxBits) || 0, Math.floor(bits * Number(m.pct) / 100)) : 0; };
  const boostLine = () => { const m = milestoneBoost(); return m ? '<span class="cbx-guarantee cbx-firsttopup cbx-topupevent cbx-boostline"><b class="cbx-ft-head">Top-Up Boost: +' + Number(m.pct) + '% on This Top-Up</b><span class="cbx-ft-sub">Your Collector Milestone Reward. Up to ' + num(m.maxBits) + ' Bonus Cardbits, Added When Your Payment Goes Through.</span></span>' : ''; };
  // New buyer offers (Trevor, Dec 23 2026; app/site/promos/buyer-offers.ts). The state names them only for accounts that get
  // them, and the server pays them when the top-up is credited.
  // Two-Pack Offer: account.firstTopup.twoPackBits (300) more on the first Cardbits purchase, so $10 opens two packs.
  const twoPackBonus = bits => { const f = firstTopup(); return f && bits > 0 ? Math.max(0, Number(f.twoPackBits) || 0) : 0; };
  // The offer as shown: every Cardbit the account has after a first $10, and how many packs of 1,000+ Cardbits that opens (the
  // pack in `prefer` when it opens as many, else the priciest one that does). Fewer than two = Cardbits only, no pack count.
  const packWord = n => ['', 'One', 'Two', 'Three', 'Four', 'Five'][n] || num(n);
  const twoPackOffer = prefer => {
    if (!twoPackBonus(TOPUP_MIN)) return null;
    const total = (Number(balance()) || 0) + addsUpTo(TOPUP_MIN);
    const opens = p => p && Number(p.priceBits) >= 1000 ? Math.min(5, Number(p.remaining) || 0, Math.floor(total / Number(p.priceBits))) : 0;
    let packs = []; try { packs = window.CardbitStoreContext?.state?.()?.packs || []; } catch {}
    const count = Math.max(0, ...packs.map(opens));
    if (count < 2) return { total, count: 0, pack: null };
    return { total, count, word: packWord(count), pack: opens(prefer) === count ? prefer : packs.filter(p => opens(p) === count).sort((a, b) => Number(b.priceBits) - Number(a.priceBits))[0] };
  };
  // "Your First $10" on the free pack's results (Trevor, Dec 24 2026): everything a first $10 puts in the wallet, part by part, by the
  // same functions as You Get in this window. Null once the account has bought.
  const firstTen = () => {
    const f = firstTopup(); if (!f) return null;
    const bits = TOPUP_MIN, un = unlockNow(), ev = eventBonus(bits), first = firstTopupBonus(bits), dbl = !!f.boost && !f.stacks && first > 0; // Double Cardbits counts the event
    const parts = [
      { key: 'paid', label: 'Your $10', bits: bits + bonusFor(bits) },
      { key: 'first', label: dbl && Number(f.pct) === 100 ? 'Double Cardbits' : 'First Top-Up', bits: dbl ? first + ev : first },
      { key: 'event', label: 'Today’s Bonus', bits: dbl ? 0 : ev },
      { key: 'more', label: 'New Collector', bits: twoPackBonus(bits) },
      { key: 'locked', label: 'Unlocked', bits: un.signup + un.sell },
    ].filter(p => p.bits > 0);
    return { cents: bits, total: parts.reduce((sum, p) => sum + p.bits, 0), parts, opens: liveAcct()?.firstOpens || null, ...(f.boost && f.endsAt ? { timed: { name: Number(f.pct) === 100 ? 'Double Cardbits' : '+' + num(f.pct) + '% Bonus', endsAt: f.endsAt } } : {}) };
  };
  const twoPackLine = () => {
    const f = firstTopup(), o = twoPackOffer();
    if (!o) return '';
    return '<span class="cbx-guarantee cbx-firsttopup"><b class="cbx-ft-head">' + (o.pack ? 'Your First $10 Opens ' + o.word + ' Packs' : '+' + num(f.twoPackBits) + ' Bonus Cardbits on Your First Top-Up') + '</b>' +
      '<span class="cbx-ft-sub">' + (noStackEvent() ? 'Today’s +' + Number(noStackEvent().pct) + '% Bonus' : '+' + Number(f.pct) + '% First Top-Up Bonus') + ' Plus ' + num(f.twoPackBits) + ' More. Once per Account.</span>' +
      (lockedOf(f) ? '<span class="cbx-ft-unlock">It Also Unlocks Your ' + num(lockedOf(f)) + ' Locked Cardbits and Your Earned Rewards.</span>' : '') + '</span>';
  };
  // Round Two Bonus: account.roundTwo {bits, minDollars, endsAt} for 72 hours after the first purchase, or 7 days for past one-time buyers: a flat bonus on the
  // next top-up of $25 or more. A promo code counts toward it (the buyer gets the bigger of the two).
  const roundTwo = () => { const v = liveAcct()?.roundTwo; return v && Date.parse(v.endsAt) > Date.now() ? v : null; };
  const roundTwoBonus = (bits, promoBits = 0) => { const v = roundTwo(); return v && bits >= Number(v.minDollars) * 100 ? Math.max(0, Number(v.bits) - Math.max(0, promoBits)) : 0; };
  // The amount its buttons open: the smallest that gets the bonus, or a Free Pack event's button when that is on ($35 gets both).
  const roundTwoPay = () => { const v = roundTwo(); return v ? Math.max(Number(v.minDollars) * 100, promoBits()) : 0; };
  const timeLeft = iso => { const m = Math.max(1, Math.floor((Date.parse(iso) - Date.now()) / 60000)), h = Math.floor(m / 60); return h >= 24 ? Math.floor(h / 24) + 'd ' + (h % 24) + 'h' : h ? h + 'h ' + (m % 60) + 'm' : m + 'm'; };
  const countdown = iso => '<i class="cbx-left" data-cbx-left="' + esc(iso) + '">' + timeLeft(iso) + '</i>';
  setInterval(() => document.querySelectorAll('[data-cbx-left]').forEach(el => { if (Date.parse(el.dataset.cbxLeft) > Date.now()) el.textContent = timeLeft(el.dataset.cbxLeft); else { el.closest('[data-cbx-roundtwo]')?.remove(); topupBar(); } }), 30000);
  // Staff preview (/new-buyer-offers) only changes what this device shows, so say what a real payment would do.
  const previewNote = () => liveAcct()?.offerPreview ? '<p class="cbx-fine cbx-preview-note"><b>Staff Preview.</b> Paying Here Is a Real Charge, and Your Account Gets Only the Bonuses It Really Has. <a href="/new-buyer-offers">Preview Options</a></p>' : '';
  const roundTwoLine = () => { const v = roundTwo(); return v ? '<span class="cbx-guarantee cbx-firsttopup cbx-roundtwo" data-cbx-roundtwo><b class="cbx-ft-head">Round Two: +' + num(v.bits) + ' Bonus Cardbits</b><span class="cbx-ft-sub">On Your Next Top-Up of $' + num(v.minDollars) + ' or More. One Time. Ends in ' + countdown(v.endsAt) + '.</span>' +
    '<button type="button" class="cbx-r2-switch" data-cbx="round-two" hidden>Switch to ' + usd(roundTwoPay()) + '</button></span>' : ''; };
  // Results screens (one pack and back-to-back): shown when the balance can't cover the pack they just opened.
  // `pack`: {title, image, priceBits}. Opens the Buy window at $25; nothing is charged or awarded here.
  function roundTwoCard(pack) {
    const v = roundTwo(), price = Number(pack?.priceBits) || 0, bal = Number(balance());
    if (!v || !price || !Number.isFinite(bal) || bal >= price) return null;
    const pay = roundTwoPay(), gets = addsUpTo(pay), n = Math.floor((bal + gets) / price);
    const el = document.createElement('div');
    el.className = 'cbd-offer cbd-offer-r2'; el.setAttribute('data-cbx-roundtwo', '');
    el.innerHTML = (pack.image ? '<img class="cbd-offer-pack" alt="" src="' + esc(pack.image) + '">' : '') +
      '<div class="cbd-offer-copy"><span class="cbd-offer-k">Round Two · Ends in ' + countdown(v.endsAt) + '</span><b class="cbd-offer-t">+' + num(v.bits) + ' Bonus Cardbits</b>' +
      '<span class="cbd-offer-s">Top Up ' + usd(pay) + ' and Get ' + num(gets) + ' Cardbits' + (n >= 2 ? ', Enough for ' + num(n) + ' More ' + esc(pack.title) + (/Box$/.test(pack.title) ? 'es' : ' Packs') : '') + '. One Time Only.</span></div>' +
      '<button type="button" class="cbd-btn cbd-primary cbd-offer-btn">Get ' + num(gets) + ' <span class="cbd-price">' + usd(pay) + '</span></button>';
    el.querySelector('button').setAttribute('aria-label', 'Top Up ' + usd(pay) + ' and Get ' + num(gets) + ' Cardbits');
    el.querySelector('button').addEventListener('click', () => buy(pay));
    return el;
  }
  // Green RGB Mew Giveaway (Dec 26 - Jan 28): entries this purchase adds, counted on the purchased Cardbits only, like the
  // server does when the payment is credited (mew.server.ts). state.mew is absent until the giveaway is public.
  // A Double Entry Day stops at midnight Central even on a page left open (boostEndsAt).
  const mewOpen = () => { try { const m = window.CardbitStoreContext?.state?.()?.mew; if (!m || m.phase !== 'open' || !(Date.parse(m.closesAt) > Date.now())) return null; const boost = m.boost > 1 && (!m.boostEndsAt || Date.parse(m.boostEndsAt) > Date.now()) ? m.boost : 1; return { boost, rate: m.per100 * boost, push: !!m.push }; } catch { return null; } };
  const mewLine = bits => { const m = mewOpen(); return m && bits >= 100 ? '+' + num(Math.floor(bits / 100) * m.rate) + ' Mew Giveaway Entries' + (m.boost > 1 ? ' (' + m.boost + '× Today)' : '') : ''; };
  // The clearer version (SITE_MEW_PUSH; Trevor, Dec 26 2026: "make it more clear that today you get bonus entries when buying
  // cardbits"): the card beside this amount's entries, and every amount button says what it adds.
  const mewBox = bits => { const m = mewOpen(), both = m && m.boost > 1 && window.CardbitStoreContext?.state?.()?.giveawayBoost; const all = both && both.all && both.live && Date.parse(both.endsAt) > Date.now(); return m && m.push && bits >= 100 ? '<img alt="" width="36" height="50" src="https://product-images.tcgplayer.com/fit-in/200x200/717608.jpg"><span class="cbs-mew-copy"><b>+' + num(Math.floor(bits / 100) * m.rate) + (all ? '' : ' Mew') + ' Entries</b><small>' + (all ? 'In Each Giveaway: $1 = ' + num(m.rate) + ' Daily + ' + num(m.rate) + ' Mew' : '$1 = ' + num(m.rate) + ' Entries to Win an RGB Mew') + '</small></span>' + (m.boost > 1 ? '<span class="cbs-mew-2x">' + m.boost + '× Today</span>' : '') : ''; };
  const mewChip = bits => { const m = mewOpen(); if (!m || !m.push) return ''; const n = Math.floor(bits / 100) * m.rate; return '<span class="cbs-mew-n">+' + (n >= 10000 ? num(n / 1000) + 'K' : num(n)) + ' <span>Entries</span></span>'; };
  async function buy(amount, opts = {}) {
    afterPaid = typeof opts.then === 'function' ? opts.then : null;
    lastBuyOpts = opts;
    if (signedIn() === false) { signIn({ after: 'buy:' + (amount || '') }); return; }
    if (IN_APP) {
      const need = Math.ceil(Number(opts.need) || 0);
      const q = new URLSearchParams({ cb_buy: String(Number(amount) || '') });
      if (need > 0) q.set('cb_need', String(need));
      if (appPay('/cardbits?' + q)) return;
    }
    if (await needsAge()) { agePrompt(() => buy(amount, opts)); return; }
    await Promise.race([claimCode(), new Promise(r => setTimeout(r, 2500))]);
    return FROM_APP || SHEET_ON_SITE ? buySheet(amount, opts) : buyClassic(amount, opts);
  }
  async function buySheet(amount, opts = {}) {
    const need = Math.ceil(Number(opts.need) || 0);
    // One-page Buy & Open (Dec 5 2026, Trevor: "as easy as possible to buy a pack"): the sheet names the pack, charges the
    // whole dollars that cover it, and opens it as soon as the payment is credited (afterPaid). No keypad unless asked.
    const pack = need > 0 && opts.pack && opts.pack.title ? opts.pack : null;
    let start = roundTwoPay() || 1000;
    if (pack) start = coverFor(need);
    else if (need > 0) {
      const fit = presets().find(b => b + bonusFor(b) + eventBonus(b) >= need);
      start = fit || Math.min(TOPUP_MAX, Math.max(TOPUP_MIN, Math.ceil(need / 100) * 100));
    } else if (validCustom(Number(amount))) start = Number(amount);
    try { window.CardbitPay?.preload(); } catch {}
    const billing = local.get(BILLING_KEY) || {};
    const quick = !pack && quickBuy(), chips = quick ? presets().filter(b => b <= QUICK_MAX) : presets();
    S = {
      quick, chips, amount: start, typed: chips.includes(start) ? '' : String(start / 100), fresh: true,
      promo: savedPromo(), promoOpen: false, promoError: session.get(PROMO_NOTE) || '', promoAdded: '', state: billing.state || '', zip: billing.zip || '', stateOpen: false,
      wallets: null, cardOpen: false, keypad: false,
      need, pack, packEdit: false, pay: null, ctrl: null, gen: 0, loading: true, updating: false, inflight: false, timer: 0, redirect: null, dlg: null,
    };
    session.set(PROMO_NOTE, null);
    const bal = balance();
    S.dlg = open('Buy Cardbits',
      '<span class="cbs-grab" aria-hidden="true"></span>' +
      '<div class="cbs-top"><a class="cbs-icon" href="/cardbits" aria-label="Balance History">' + ICON.clock + '</a>' +
      '<h2 id="cbx-title" class="cbs-title" tabindex="-1" data-cbx-focus>' + (window.cardbitValueIcon ? '<img alt="" width="22" height="24" src="' + esc(window.cardbitValueIcon) + '">' : '') + (pack ? 'Buy &amp; Open' : 'Buy Cardbits') + '</h2></div>' +
      (pack ? packHead(pack, start, need) : quick && !need && !bal ? '' : '<p class="cbs-bal">' + (need > 0 ? 'You Need <b>' + num(need) + ' More Cardbits</b> for This.' + (Number.isFinite(bal) ? ' Balance: <b>' + num(bal) + '</b>' : '') : Number.isFinite(bal) ? 'Balance: <b>' + num(bal) + ' Cardbits</b>' : 'Use Cardbits to Open Packs and Buy Cards.') + '</p>') +
      '<button type="button" class="cbs-amount" data-cbx="keypad" aria-label="Amount. Tap to Type a Different Amount"><span data-cbs-dollars></span></button>' +
      '<div class="cbs-sum" aria-live="polite"><span>You Pay <b data-cbs-pay-total></b></span><span class="cbs-get">You Get ' + (window.cardbitValueIcon ? '<img alt="" width="18" height="20" src="' + esc(window.cardbitValueIcon) + '">' : '') + '<b data-cbs-bits></b></span></div>' +
      (quick ? '<button type="button" class="cbs-why" data-cbx="why" aria-expanded="false" aria-controls="cbs-more"><span data-cbs-why></span>' + ICON.chevron + '</button><div id="cbs-more" class="cbs-more" data-cbs-more>' : '') +
      '<p class="cbs-opens" data-cbs-opens></p>' + (quick ? offerLines(pack) + '</div>' : '') + '<p class="cbx-mewline" data-cbs-mew hidden></p>' +
      '<div class="cbs-tax" data-cbs-tax hidden></div>' +
      (quick ? '' : offerLines(pack) + PROMO_ROW) + (pack ? '' : passLine()) + '<div class="cbs-mew" data-cbs-mewbox aria-live="polite" hidden></div>' +
      (pack ? '<button type="button" class="cbx-link cbs-other" data-cbx="pack-edit">Choose a Different Amount</button>' : '') +
      '<div class="cbs-presets' + (chips.length % 4 === 3 ? ' is-full' : '') + '" role="radiogroup" aria-label="Amount">' + chips.map(b => '<button type="button" role="radio" aria-checked="false" data-cbx="preset" data-bits="' + b + '">' + usd(b) + (bonusFor(b) ? '<small>+5%</small>' : '') + mewChip(b) + '</button>').join('') +
      '<button type="button" class="cbs-other-chip" data-cbx="keypad" aria-expanded="false">Other</button></div>' +
      '<div class="cbs-keypad" data-cbs-keypad hidden>' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'done', '0', 'del'].map(k =>
        k === 'del' ? '<button type="button" data-cbx="key" data-key="del" aria-label="Delete">' + ICON.del + '</button>'
          : k === 'done' ? '<button type="button" data-cbx="key" data-key="done" class="cbs-done" aria-label="Done">Done</button>'
            : '<button type="button" data-cbx="key" data-key="' + k + '">' + k + '</button>').join('') + '</div>' +
      '<div class="cbs-bill" data-cbs-bill></div>' +
      errorLine +
      '<p class="cbs-fine">By Purchasing, You Agree to Our <a href="/policies#terms" target="_blank" rel="noopener">Terms</a> and <a href="/policies#refund-policy" target="_blank" rel="noopener">Refund Policy</a>. Cardbits Are Final Sale. Not Available in HI, ID, NV, UT or WA.' + (mewOpen()?.push ? ' No Purchase Necessary to Win the Mew: <a href="/mew" target="_blank" rel="noopener">Enter Free</a> · <a href="/official-rules#mew" target="_blank" rel="noopener">Rules</a>.' : '') + '</p>' +
      '<div class="cbs-pay" data-cbs-pay-area>' +
      '<p class="cbs-express-wait" data-cbs-express-wait role="status" hidden><span class="cbx-spin" aria-hidden="true"></span>' + (quick ? 'Loading Faster Ways to Pay…' : 'Loading Payment Options…') + '</p>' +
      '<div class="cbs-express" data-cbs-express hidden></div>' +
      '<p class="cbs-or" data-cbs-or hidden><span>or</span></p>' +
      '<button type="button" class="cbx-wide cbs-card-open" data-cbx="card-open">' + ICON.card + '<span>Pay With Card or Cash App</span></button>' +
      '<div class="cbs-card" data-cbs-card-wrap hidden><div data-cbs-card></div></div>' +
      '<button type="button" class="cb-primary cbx-wide cbs-card-pay" data-cbs-pay hidden disabled>' + LOCK + '<span data-cbs-pay-label>Pay</span></button>' +
      '<button type="button" class="cb-primary cbx-wide cbs-retry" data-cbx="sheet-retry" hidden>Try Again</button>' +
      '<a class="cb-primary cbx-wide cbs-redirect" data-cbs-redirect hidden href="#">' + LOCK + '<span>Continue to Secure Checkout</span></a>' +
      '<div class="cbs-wait" data-cbs-wait><span class="cbx-spin" aria-hidden="true"></span><span data-cbs-wait-text>Loading Secure Checkout…</span></div></div>' + (quick ? PROMO_ROW : '') +
      '<p class="cbs-links"><a href="/redeem">Redeem a Gift Card</a><span aria-hidden="true">·</span><a href="/gift-cards">Give a Gift Card</a><span aria-hidden="true">·</span><a href="/cardbits">Balance History</a></p>',
      'cbx-buy cbx-sheet' + (quick ? ' cbs-quick' : ''));
    if (previewNote()) S.dlg.querySelector('.cbs-top').insertAdjacentHTML('afterend', previewNote());
    render();
    startCheckout();
  }

  const PROMO_ROW = '<div class="cbs-promo" data-cbs-promo></div>';
  const offerLines = pack => mysteryLine() + eventLine() + spinLine() + boostLine() + roundTwoLine() + firstTopupLine(pack ? 'Added to This Purchase' : 'Added to Any Amount', Boolean(pack));
  // A first top-up code typed in the Promo Code box: it is on the account now, so the lines above the box change instead of this checkout.
  function sheetCode(offer) {
    codeClaimed(offer);
    S.promo = ''; S.promoAdded = '+' + num(offer.pct) + '% on Your First Top-Up';
    S.dlg.querySelectorAll('.cbx-firsttopup').forEach(el => el.remove());
    const more = S.dlg.querySelector('[data-cbs-more]');
    if (more) more.insertAdjacentHTML('beforeend', offerLines(S.pack)); else S.dlg.querySelector('[data-cbs-promo]').insertAdjacentHTML('beforebegin', offerLines(S.pack));
  }
  // Mystery Boxes aren't packs, and Monday Madness goes by its name alone (Trevor, Dec 27 2026).
  const isBox = pack => /Box$|^Monday Madness$/.test(pack.title);
  const packWords = pack => {
    const many = pack.count > 1;
    if (pack.title === 'Monday Madness') return pack.title + (many ? ' × ' + num(pack.count) : '');
    return (many ? num(pack.count) + ' ' : '') + pack.title + (isBox(pack) ? (many ? 'es' : '') : many ? ' Packs' : ' Pack');
  };
  function packHead(pack, cents, need) {
    const name = packWords(pack);
    const fp = firstPack();
    const art = pack.image ? '<img class="cbs-pack-art' + (pack.count > 1 ? ' is-stack' : '') + '" alt="" width="64" height="96" src="' + esc(pack.image) + '">' : '';
    return '<div class="cbs-pack' + (art ? ' has-art' : '') + '">' + art + '<div><p class="cbs-pack-name">' + esc(name) + '</p>' +
      '<p class="cbs-pack-note" data-cbs-pack-note>' + packNote(pack, cents, need) + '</p>' +
      '</div></div>' + (fp ? '<p class="cbs-pack-guarantee"><b>First Pack Guarantee:</b> Worth Less Than the Pack Price? We Add the Difference Back, Up to ' + num(fp.capBits) + ' Bonus Cardbits.</p>' : '');
  }
  function packNote(pack, cents, need) {
    // The first top-up's unlocked Cardbits stay in the balance too, as in You Get above (Dec 28 2026: it said 100 when 600 stayed).
    // addsUpTo already has them for the Two-Pack Offer.
    const un = twoPackBonus(cents) ? { signup: 0, sell: 0 } : unlockNow();
    const left = addsUpTo(cents) + un.signup + un.sell - need;
    const bal = balance(), many = pack.count > 1;
    return (isBox(pack) ? (many ? 'Your Boxes Open' : 'Your Box Opens') : many ? 'Your Packs Open' : 'Your Pack Opens') + ' Right After You Pay.' + (Number.isFinite(bal) && bal > 0 ? ' Your <b>' + num(bal) + ' Cardbits</b> Cover the Rest.' : '') + (left > 0 ? ' The Other <b>' + num(left) + ' Cardbits</b> Stay in Your Balance.' : '');
  }
  // Valid amount for the sheet: $10–max whole dollars, and in Buy & Open enough to cover the pack(s).
  const amountOk = () => !!S && validCustom(S.amount) && (!S.pack || addsUpTo(S.amount) >= S.need);

  // ---- what the sheet shows ----
  const matched = () => S.pay && S.pay.amount === S.amount && normPromo(S.promo) === (S.pay.promo || '');
  function render() {
    if (!sheetOpen()) return;
    const d = S.dlg, q = sel => d.querySelector(sel);
    const ok = amountOk();
    q('[data-cbs-dollars]').textContent = '$' + num(S.typed !== '' ? Number(S.typed) : S.amount / 100);
    q('.cbs-amount').classList.toggle('is-bad', !ok);
    const bits = ok ? (matched() ? S.pay.bits : S.amount + bonusFor(S.amount) + eventBonus(S.amount)) : 0;
    // The event's part of the bonus: the server's number once the checkout matches, else the estimate.
    const evb = ok ? (matched() && Number.isFinite(Number(S.pay.eventBits)) ? Number(S.pay.eventBits) : eventBonus(S.amount)) : 0;
    const tax = ok && matched() && S.pay.taxCents > 0;
    const total = tax ? S.pay.cents : S.amount;
    q('[data-cbs-pay-total]').textContent = ok ? (tax ? '$' + (total / 100).toFixed(2) : usd(total)) : '—';
    // First Top-Up Bonus (paid by the server at credit) is counted in You Get, like the classic window.
    const ft = ok ? firstTopupBonus(S.amount) : 0, mb = ok ? boostBonus(S.amount) : 0, tp = ok ? twoPackBonus(S.amount) : 0;
    const r2 = ok ? roundTwoBonus(S.amount, bits - S.amount - bonusFor(S.amount) - evb) : 0; // a promo code counts toward it
    // A first top-up also unlocks the Cardbits waiting on the account (Trevor, Dec 6 2026: "$10 should say 1,700 and tell
    // you why"): sign-up (or Founding) Cardbits and the locked half of Sell Backs. Only what this account really has locked.
    const un = ok ? unlockNow() : { signup: 0, sell: 0 };
    const gets = bits + ft + mb + tp + r2 + un.signup + un.sell;
    q('[data-cbs-bits]').textContent = ok ? num(gets) : '—';
    const extra = ok ? bits - S.amount : 0, dbl = ft + evb > 0 && !!boosted() && !boosted().stacks;
    if (S.quick) { // Double Cardbits says how long it has left (First-Hour Double Cardbits, Dec 30 2026); the amount is in You Get and the list below
      const why = dbl ? 'Includes Double Cardbits · ' + countdown(boosted().endsAt) + ' Left' : 'Includes ' + num(gets - S.amount) + ' in Bonuses and Rewards', el = q('[data-cbs-why]');
      if (el.dataset.is !== why) { el.dataset.is = why; el.innerHTML = why; }
      q('.cbs-why').hidden = !ok || gets <= S.amount;
    }
    const parts = [].concat(extra - evb > 0 ? [num(extra - evb) + ' Bonus'] : [], dbl ? [num(ft + evb) + ' Double Cardbits Bonus'] : evb > 0 ? [num(evb) + ' Today’s Bonus'] : [], ft > 0 && !dbl ? [num(ft) + ' First Top-Up Bonus'] : [], tp > 0 ? [num(tp) + ' New Collector Bonus'] : [], r2 > 0 ? [num(r2) + ' Round Two Bonus'] : [], mb > 0 ? [num(mb) + ' Top-Up Boost'] : [],
      un.signup > 0 ? [num(un.signup) + ' Sign-Up Cardbits Unlocked'] : [], un.sell > 0 ? [num(un.sell) + ' Locked Cardbits Unlocked'] : []);
    if (un.signup + un.sell > 0) parts.unshift(num(bits - extra) + ' Cardbits');
    const mys = ok && mystery(S.amount) ? '<em class="cbs-mystery">Plus a Mystery Bonus: 10% to 50% More</em>' : ok && mystery() ? '<em class="cbs-hint">Mystery Bonus From $' + Number(mystery().minDollars) + '</em>' : '';
    q('[data-cbs-opens]').innerHTML = !ok
      ? (S.amount > TOPUP_MAX ? 'The Most You Can Add at Once Is ' + usd(TOPUP_MAX) + '.' : S.pack && validCustom(S.amount) ? 'Enter ' + usd(coverFor(S.need)) + ' or More to Cover the Pack.' : 'Enter ' + usd(TOPUP_MIN) + ' or More.')
      : un.signup + un.sell > 0 ? '<em>' + parts.join(' + ') + '</em>'
      : (parts.length ? '<em>Includes ' + parts.join(' + ') + '</em>' : S.amount < BONUS_FROM && S.amount >= 25000 ? '<em class="cbs-hint">5% Bonus From ' + usd(BONUS_FROM) + '</em>' : '');
    if (mys) q('[data-cbs-opens]').insertAdjacentHTML('beforeend', mys);
    const r2Btn = q('[data-cbx=round-two]');
    if (r2Btn) r2Btn.hidden = !roundTwo() || S.amount >= Number(roundTwo().minDollars) * 100;
    const mewEl = q('[data-cbs-mew]'), mewBoxEl = q('[data-cbs-mewbox]'), mewHtml = ok ? mewBox(S.amount) : '';
    if (mewBoxEl.dataset.html !== mewHtml) { mewBoxEl.innerHTML = mewHtml; mewBoxEl.dataset.html = mewHtml; }
    mewBoxEl.hidden = !mewHtml;
    mewEl.textContent = ok && !mewHtml ? mewLine(S.amount) : '';
    mewEl.hidden = !mewEl.textContent;
    const taxEl = q('[data-cbs-tax]');
    taxEl.hidden = !tax;
    if (tax) taxEl.innerHTML = '<span>' + esc(S.pay.taxLabel || 'Sales Tax') + ' <b>$' + (S.pay.taxCents / 100).toFixed(2) + '</b></span><span>Cardbits <b>$' + (S.pay.subtotalCents / 100).toFixed(2) + '</b></span>';
    d.querySelectorAll('[data-cbx=preset]').forEach(b => { const on = S.typed === '' && Number(b.dataset.bits) === S.amount; b.setAttribute('aria-checked', String(on)); b.classList.toggle('is-on', on); });
    // promo row
    const applied = S.pay && S.pay.promo && matched() ? S.pay.promo : '';
    const promoEl = q('[data-cbs-promo]');
    const promoHtml = S.promoOpen
      ? '<div class="cbs-promo-head">' + ICON.tag + '<span>Promo Code</span><button type="button" class="cbx-link" data-cbx="promo-toggle">Close</button></div>' +
        '<form class="cbs-promo-form" data-cbs-promo-form novalidate><label class="cbx-sr" for="cbs-promo">Promo Code</label><input id="cbs-promo" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="32" value="' + esc(S.promo) + '" placeholder="Enter Code">' +
        '<button type="submit" class="cb-secondary">Apply</button></form>' + (S.promoError ? '<p class="cbs-promo-err" role="alert">' + esc(S.promoError) + '</p>' : '')
      : '<button type="button" class="cbs-promo-head" data-cbx="promo-toggle">' + ICON.tag + '<span>' + (applied ? esc(applied) : 'Promo Code') + '</span>' +
        (applied ? '<em>+' + num(S.pay.bits - S.amount - bonusFor(S.amount) - evb) + ' Bonus</em>' : S.promo && !matched() ? '<em class="cbs-muted">Checking…</em>' : S.promoAdded ? '<em>' + esc(S.promoAdded) + '</em>' : '<em class="cbs-muted">Add</em>') + ICON.chevron + '</button>' +
        (S.promoError ? '<p class="cbs-promo-err" role="alert">' + esc(S.promoError) + '</p>' : '');
    if (promoEl.dataset.html !== promoHtml) { const focusIn = promoEl.contains(document.activeElement); promoEl.innerHTML = promoHtml; promoEl.dataset.html = promoHtml; if (S.promoOpen && focusIn) promoEl.querySelector('input')?.focus(); }
    // amount keypad (only after "Other" or a tap on the amount) + pay methods
    const packLocked = !!S.pack && !S.packEdit;
    d.classList.toggle('cbs-is-pack', !!S.pack);
    d.classList.toggle('cbs-pack-locked', packLocked);
    const note = q('[data-cbs-pack-note]');
    if (note && ok) note.innerHTML = packNote(S.pack, S.amount, S.need);
    const showKeys = !packLocked && S.keypad;
    q('[data-cbs-keypad]').hidden = !showKeys;
    q('[data-cbs-keypad]').classList.add('has-done');
    const other = q('.cbs-other-chip');
    other.setAttribute('aria-expanded', String(showKeys));
    other.classList.toggle('is-on', showKeys || (S.typed !== '' && !S.chips.includes(S.amount)));
    // Wallet button only once Stripe says this device has one; no wallet (or no answer in time) = card form open.
    const hasWallet = !!(S.wallets && S.wallets.length);
    const cardShown = S.cardOpen || (S.wallets !== null && !hasWallet);
    if (cardShown && S.ctrl) { S.ctrl.showCard(); sheetStep('card'); }
    d.classList.toggle('cbs-is-card', cardShown);
    d.classList.toggle('cbs-has-wallet', hasWallet);
    // Checkout didn't start (server or Stripe error): no endless "Loading" card form, just Try Again.
    const failed = !S.loading && !S.ctrl && !S.redirect && !S.waitingForAmount && !S.waitingForZip;
    q('[data-cbs-card-wrap]').hidden = !cardShown || !!S.redirect || failed;
    // billing
    const name = STATE_NAME[S.state] || S.state;
    const taxed = TAX_STATES.includes(S.state);
    const bill = q('[data-cbs-bill]');
    const billHtml = S.quick && S.loading && !S.state && !S.stateOpen ? '<p class="cbs-bill-line">Checking Your Billing State…</p>' // the server guesses it: no list of 50 states meanwhile
      : S.stateOpen || !S.state
      ? '<div class="cbs-bill-edit"><div><label for="cbs-state">Billing State</label><select id="cbs-state">' + '<option value="">Choose…</option>' +
        STATES.map(([c, n]) => '<option value="' + c + '"' + (S.state === c ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></div>' +
        (taxed ? '<div><label for="cbs-zip">Billing ZIP</label><input id="cbs-zip" inputmode="numeric" autocomplete="billing postal-code" maxlength="5" value="' + esc(S.zip) + '"></div>' : '') + '</div>' +
        (taxed ? '<p class="cbs-note">' + esc(name) + ' Sales Tax Is Added to Cardbits Top-Ups.</p>' : '')
      : '<p class="cbs-bill-line">Billing State <b>' + esc(name) + '</b>' + (taxed && S.zip ? ' · ZIP <b>' + esc(S.zip) + '</b>' : '') + ' <button type="button" class="cbx-link" data-cbx="state-change">Change</button></p>';
    if (bill.dataset.html !== billHtml) { bill.innerHTML = billHtml; bill.dataset.html = billHtml; }
    // pay area
    const area = q('[data-cbs-pay-area]');
    const ready = !!(S.pay && S.ctrl) && !S.loading;
    const waiting = S.loading || S.updating || (ok && !matched() && !!S.pay);
    const blocked = !ok || waiting || !S.pay;
    area.classList.toggle('is-blocked', blocked && !S.redirect);
    // While Stripe works out which wallets this device has, hold the space (spinner) instead of showing Pay With Card
    // alone and then pushing it down when the wallet buttons arrive (Trevor, Dec 6 2026). Capped by WALLET_WAIT_MS.
    const pending = S.wallets === null && !failed && !S.redirect && !S.waitingForZip;
    const ex = q('[data-cbs-express]');
    ex.hidden = !hasWallet || !!S.redirect;
    q('[data-cbs-express-wait]').hidden = !pending;
    q('[data-cbs-or]').hidden = !(hasWallet || (S.quick && pending)) || cardShown || !!S.redirect;
    q('.cbs-card-open').hidden = cardShown || !!S.redirect || failed || (pending && !S.quick) || !!S.waitingForZip;
    q('[data-cbx=sheet-retry]').hidden = !failed;
    const pay = q('[data-cbs-pay]');
    pay.hidden = !cardShown || !!S.redirect || failed;
    q('[data-cbs-pay-label]').textContent = ok ? 'Pay ' + (tax ? '$' + (total / 100).toFixed(2) : usd(total)) + (S.pack ? ' & Open' : '') : 'Pay';
    const redir = q('[data-cbs-redirect]');
    redir.hidden = !S.redirect; if (S.redirect) redir.href = S.redirect;
    const wait = q('[data-cbs-wait]');
    wait.hidden = !(S.loading ? !S.quick : S.updating) || !!S.redirect;
    q('[data-cbs-wait-text]').textContent = S.loading ? 'Loading Secure Checkout…' : 'Updating Total…';
    void ready;
  }

  // ---- talking to the server ----
  async function startCheckout() {
    if (!sheetOpen()) return;
    // Never restart under an open Apple Pay / Google Pay screen: run it once that screen closes.
    if (S.walletOpen) { S.restartAfterWallet = true; return; }
    const gen = ++S.gen;
    clearTimeout(S.timer);
    try { S.ctrl?.destroy?.(); } catch {}
    S.waitingForZip = false;
    S.pay = null; S.ctrl = null; S.redirect = null; S.loading = true; S.updating = false; S.inflight = false;
    const d = S.dlg;
    d.querySelector('[data-cbs-express]').innerHTML = '';
    d.querySelector('[data-cbs-card]').innerHTML = '<p class="cbx-loading" data-cbx-loading role="status"><span class="cbx-spin" aria-hidden="true"></span>Loading Secure Card Form…</p>';
    d.querySelector('[data-cbs-pay]').disabled = true;
    render();
    if (!amountOk()) { S.loading = false; render(); S.waitingForAmount = true; return; }
    S.waitingForAmount = false;
    if (TAX_STATES.includes(S.state) && !/^\d{5}$/.test(S.zip)) { S.loading = false; S.waitingForZip = true; S.stateOpen = true; render(); setError('Enter Your ' + (STATE_NAME[S.state] || S.state) + ' Billing ZIP Code for Sales Tax.'); return; }
    let device = '';
    try { device = window.nSureSDK?.getDeviceId?.() || ''; } catch {}
    let r;
    const promo = normPromo(S.promo);
    try {
      r = await post('/checkout/cardbits', { amount: S.amount, state: S.state || null, zip: S.zip || null, promo, device_id: device, return_to: here() });
    } catch (e) {
      if (gen !== S.gen || !sheetOpen()) return;
      S.loading = false;
      if (e.code === 'sign_in') { busy = false; signIn({ after: 'buy:' + S.amount, error: 'Sign In to Buy Cardbits.' }); return; }
      if (e.code === 'promo') { S.promoError = e.message; S.promo = ''; local.set(PROMO_KEY, null); startCheckout(); return; }
      if (e.code === 'state') { S.state = ''; S.stateOpen = true; render(); setError('Choose Your Billing State to Continue.'); return; }
      // The server guessed the state from the connection (e.g. Alabama) and needs a ZIP: show that state with its ZIP box
      // instead of "Choose…" with no ZIP box (Dec 6 2026 bug check), and wait for the ZIP rather than offering Try Again.
      if (e.code === 'zip') { if (e.state && STATE_NAME[e.state]) S.state = e.state; S.waitingForZip = true; S.stateOpen = true; render(); setError(e.message); S.dlg.querySelector('#cbs-zip')?.focus(); return; }
      render(); setError(e.message); return;
    }
    if (gen !== S.gen || !sheetOpen()) return;
    setError('');
    if (r.redirect) { S.loading = false; S.redirect = r.redirect; render(); return; }
    const pay = r.embedded;
    S.pay = pay;
    if (S.quick) sheetStep('short');
    if (pay.state) S.state = pay.state;
    if (pay.firstTopup) sheetCode(pay.firstTopup);
    if (promo && !pay.promo) S.promo = '';
    if (promo) S.promoError = ''; // without a code it says why the last one was refused
    const ctrl = window.CardbitPay?.sheet ? await window.CardbitPay.sheet(d, pay, hooks(gen)) : null;
    if (gen !== S.gen || !sheetOpen()) return;
    S.ctrl = ctrl; S.loading = false;
    if (!ctrl) S.wallets = S.wallets || [];
    // Card form loads now, hidden, alongside the wallet buttons (Dec 16 2026: it used to start only after Stripe answered for
    // the wallets, so on a slow phone the two waits stacked up to ~20 s). Shown when the shopper picks Card, as before.
    else { try { ctrl.showCard(); } catch {} }
    // Stripe normally answers in well under a second; if it hasn't, open the card form so there is always a way to pay.
    setTimeout(() => { if (sheetOpen() && S.gen === gen && S.wallets === null) { S.wallets = []; S.cardOpen = true; sheetStep('wallets', 'timeout'); render(); } }, S.quick ? QUICK_WALLET_WAIT_MS : WALLET_WAIT_MS);
    render();
    if (!matched()) queueUpdate(0);
  }
  function hooks(gen) {
    const live = () => sheetOpen() && S.gen === gen;
    return {
      active: live,
      isBusy: () => busy || S.updating || !matched(),
      setBusy: on => {
        busy = on;
        const b = S.dlg.querySelector('[data-cbs-pay]');
        S.dlg.classList.toggle('cbs-paying', on);
        if (on) { b.disabled = true; b.dataset.label = b.innerHTML; b.innerHTML = '<span class="cbx-spin" aria-hidden="true"></span>Processing…'; }
        else if (b.dataset.label) { b.disabled = false; b.innerHTML = b.dataset.label; delete b.dataset.label; render(); }
      },
      setError,
      onPaid: () => { const pay = S.pay; S = null; confirmed(pay); },
      onWallets: list => {
        if (!live()) return;
        S.wallets = list;
        sheetStep('wallets', list.join(',') || 'none');
        render();
      },
      checkWallet: billing => {
        const a = billing?.address || {};
        const st = String(a.state || '').trim().toUpperCase();
        const where = STATE_NAME[st] || st;
        if (a.country && String(a.country).toUpperCase() !== 'US') return 'Cardbit Is Only Available With a US Billing Address.';
        if (EXCLUDED.includes(st)) return 'Your Billing Address Is in ' + where + ', Where Cardbit Isn’t Available Yet.';
        if (st && STATE_NAME[st] && st !== S.state && (TAX_STATES.includes(st) || TAX_STATES.includes(S.state)))
          return 'Your Wallet’s Billing Address Is in ' + where + '. Tap Change, Pick ' + where + ' and Try Again.';
        return null;
      },
      // Apple Pay / Google Pay opened or closed. While open, the Buy window is shown non-modal so the wallet's own screen
      // ("Complete your payment", close button) sits on top and can be tapped; a modal <dialog> made it unreachable (Dec 17 2026).
      onWalletOpen: on => {
        if (!live()) return;
        clearTimeout(S.walletTimer);
        S.walletOpen = !!on;
        setModal(S.dlg, !on);
        if (on) {
          // Safety net: a wallet screen still up after 90 s with no payment in progress is taken down with its button.
          S.walletTimer = setTimeout(() => {
            if (!live() || !S.walletOpen || busy) return;
            sheetStep('wallet', 'stuck');
            S.walletOpen = false; setModal(S.dlg, true);
            startCheckout();
          }, 90000);
        } else if (S.restartAfterWallet) {
          S.restartAfterWallet = false;
          if (!busy) { if (S.ctrl && S.pay) queueUpdate(0); else startCheckout(); }
        }
      },
      onChange: () => {},
      onStep: (step, detail) => { if (live()) sheetStep(step, detail); },
    };
  }
  function queueUpdate(delay = 380) {
    if (!sheetOpen()) return;
    clearTimeout(S.timer);
    render();
    if (S.waitingForAmount && amountOk()) { startCheckout(); return; }
    S.timer = setTimeout(pushAmount, delay);
  }
  async function pushAmount() {
    if (!sheetOpen() || S.inflight) return;
    if (S.walletOpen) { S.restartAfterWallet = true; return; }
    if (!S.pay || !S.ctrl) { if (S.redirect && amountOk()) startCheckout(); return; }
    if (!amountOk() || matched()) { S.updating = false; render(); return; }
    const gen = S.gen, want = { amount: S.amount, promo: normPromo(S.promo) };
    S.inflight = true; S.updating = true; render();
    let res = null;
    try {
      await S.ctrl.update(async () => {
        res = await post('/checkout/cardbits', { intent: 'amount', amount: want.amount, promo: want.promo, topup: S.pay.topupId, session: sessionIdOf(S.pay), return_to: here() });
      });
    } catch (e) {
      if (gen !== S.gen || !sheetOpen()) return;
      S.inflight = false; S.updating = false;
      if (e.code === 'promo') { S.promoError = e.message; S.promo = S.pay.promo || ''; render(); if (!matched()) queueUpdate(0); return; }
      // Keep what Stripe will charge and what the sheet shows the same.
      S.amount = S.pay.amount; S.typed = S.chips.includes(S.amount) ? '' : String(S.amount / 100); S.fresh = true;
      render(); setError(e.message || 'That Amount Couldn’t Be Set. Please Try Again.'); return;
    }
    if (gen !== S.gen || !sheetOpen()) return;
    S.inflight = false;
    if (!res || res.restart) { startCheckout(); return; }
    Object.assign(S.pay, res.updated);
    if (res.updated.firstTopup) sheetCode(res.updated.firstTopup);
    S.promoError = ''; setError('');
    S.updating = !matched();
    render();
    if (!matched()) queueUpdate(0);
  }

  // ---- input ----
  function setAmount(bits, typed) {
    S.amount = bits; S.typed = typed;
    setError('');
    // A tapped amount goes to Stripe at once; typing still waits a beat (Dec 16 2026: the wallet buttons stay dimmed until the
    // new total is set, and the extra 0.4 s made Google Pay feel "touchy").
    queueUpdate(typed === '' ? 0 : undefined);
  }
  function keypad(key) {
    if (key === 'done') { S.keypad = false; S.fresh = true; render(); S.dlg.querySelector('.cbs-amount')?.focus(); return; }
    let t = S.fresh ? '' : S.typed;
    if (S.fresh && key === 'del') t = S.typed !== '' ? S.typed : String(S.amount / 100);
    S.fresh = false;
    if (key === 'del') t = t.slice(0, -1);
    else if (/^\d$/.test(key)) { if (t === '' && key === '0') return; if (t.length >= 4) return; t += key; }
    setAmount(t === '' ? 0 : Number(t) * 100, t);
  }

  async function confirmed(pay) {
    busy = false;
    const me = open('Confirming Payment',
      head('Payment Received', 'Adding Your Cardbits…', 'This Takes a Few Seconds.', false) +
      '<p class="cbx-loading" role="status"><span class="cbx-spin" aria-hidden="true"></span>Confirming With Our Payment Processor…</p>', 'cbx-buy');
    // cs = the Checkout Session id (public part of the client secret): lets the server ask Stripe directly
    // instead of waiting for the webhook, so Cardbits land a few seconds sooner.
    const cs = String(pay.clientSecret || '').split('_secret_')[0];
    const url = '/checkout/cardbits/return?topup=' + encodeURIComponent(pay.topupId) + (cs.startsWith('cs_') ? '&cs=' + encodeURIComponent(cs) : '');
    const started = Date.now();
    let last = null;
    while (Date.now() - started < 60000 && dlg === me) {
      try {
        const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
        last = await res.json();
        if (last.status !== 'PENDING') break;
      } catch {}
      await new Promise(r => setTimeout(r, 1000));
    }
    if (dlg !== me) return; // closed while confirming: the webhook still adds the Cardbits
    if (last?.status === 'CREDITED') {
      try { document.dispatchEvent(new CustomEvent('cardbit:topup-credited', { detail: { bits: last.bits, balance: last.balance, opening: !!afterPaid } })); } catch {}
      if (last.ad) {
        const m = document.createElement('meta');
        m.name = 'cb-ad-event'; m.content = JSON.stringify(last.ad);
        document.head.append(m);
        try { window.CardbitAds?.purchased(); } catch {}
      }
      // Mystery Bonus (Jan 3 2027): the box to open, before the pack or the summary that says what it held.
      const box = (last.extras || []).find(x => x.key === 'mystery');
      if (box) { try { await window.CardbitPresents?.mystery?.({ bits: box.bits, pct: last.mysteryPct }); } catch (e) { console.error('[cardbit] mystery bonus', e); } if (dlg !== me) return; }
      // Buy & Open: the pack the shopper paid for opens now (the server checks the balance and price again).
      if (afterPaid) {
        const run = afterPaid; afterPaid = null;
        open('Opening Your Pack', head('Payment Received', 'Opening Your Pack…', num(last.bits) + ' Cardbits Added.', false) +
          '<p class="cbx-loading" role="status"><span class="cbx-spin" aria-hidden="true"></span>Getting Your Pack Ready…</p>', 'cbx-buy');
        setTimeout(() => { close(); try { run(); } catch (e) { console.error('[cardbit] buy & open', e); } }, 450);
        return;
      }
      // First top-up: the Everything Unlocked window (cardbit-site-unlocked.js) shows the Cardbits, held rewards and features instead.
      if (window.CardbitUnlocked?.takeOver?.()) { close(); return; }
      open('Cardbits Added',
        head('All Set', num(last.bits) + ' Cardbits Added', (Array.isArray(last.extras) && last.extras.length ? 'Includes ' + last.extras.map(x => num(x.bits) + ' ' + esc(x.label)).join(' + ') + '. ' : '') + 'Your Balance Is Now <b>' + num(last.balance) + ' Cardbits</b>.') +
        (last.mewEntries > 0 ? '<a class="cbx-mewpaid" href="/mew"><b>+' + num(last.mewEntries) + ' Mew Giveaway Entries</b><span>See Your Entries</span></a>' : '') +
        '<button type="button" class="cb-primary cbx-wide" data-cbx="paid-done" data-cbx-focus>Keep Collecting</button>' + passCard() +
        '<p class="cbx-fine">A Receipt Is on Its Way to Your Email. <a href="/cardbits">Balance History</a></p>', 'cbx-buy cbx-done');
      return;
    }
    if (last?.status === 'REVERSED') {
      open('Payment Update', head('Payment Update', 'This Payment Was Reversed', 'Contact support@cardbit.com With Questions.') +
        '<button type="button" class="cb-primary cbx-wide" data-cbx="paid-done">Close</button>', 'cbx-buy');
      return;
    }
    open('Still Confirming', head('Almost There', 'Your Payment Is Still Confirming', 'Your Cardbits Will Appear as Soon as It Settles, Usually Within a Minute. You Can Keep Browsing.') +
      '<button type="button" class="cb-primary cbx-wide" data-cbx="paid-done" data-cbx-focus>Keep Collecting</button>' +
      '<p class="cbx-fine"><a href="/cardbits">Balance History</a></p>', 'cbx-buy');
  }

  function savedPromo() {
    const p = local.get(PROMO_KEY);
    return p && p.code && Date.now() - p.at < 30 * 864e5 ? String(p.code) : '';
  }
  // First top-up codes from an email (Trevor, Dec 24 2026; app/site/promos/first-code.server.ts). A ?promo= link's code is saved on
  // the account as soon as the shopper is signed in, and changes the size of the First Top-Up Bonus everywhere. Any other code stays
  // in the Promo Code box. Before signing in, the bar at the top and the sign-in window say what the code gives.
  const OTHER_CODE = 'cardbit:promo-other'; // this visit: a code the server said isn't one of these
  const PROMO_NOTE = 'cardbit:promo-note'; // why a linked code can't be used, shown once in the Buy window
  let claiming = null, claimed = null, guestOffer = null;
  const running = o => !!o && Date.parse(o.endsAt) > Date.now();
  // The account as last read from the server, with the bonus this page just claimed when that read was earlier.
  function withClaimed(a) {
    const f = a?.firstTopup;
    if (f && running(claimed) && (!f.boost || claimed.pct > f.pct || (claimed.pct === f.pct && claimed.endsAt > f.endsAt))) { delete f.twoPackBits; Object.assign(f, claimed); a.buy25 = true; }
    return a;
  }
  function codeClaimed(offer) {
    local.set(PROMO_KEY, null);
    claimed = offer; guestOffer = null;
    window.dispatchEvent(new Event('cardbit:hour-offer'));
  }
  function claimCode() {
    const code = savedPromo();
    if (claiming || !code || !signedIn() || session.get(OTHER_CODE) === code) return claiming || Promise.resolve();
    claiming = (async () => {
      try {
        const res = await fetch('/api/first-code', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ code }) });
        const r = await res.json();
        if (r.offer) codeClaimed(r.offer);
        else if (r.code === 'promo') { local.set(PROMO_KEY, null); session.set(PROMO_NOTE, r.error); }
        else if (res.ok) session.set(OTHER_CODE, code);
      } catch { /* the checkout sends the code itself */ }
      claiming = null;
    })();
    return claiming;
  }
  async function guestCode() {
    const code = savedPromo();
    if (!code || signedIn() !== false || session.get(OTHER_CODE) === code) return;
    try {
      const r = await (await fetch('/api/first-code?code=' + encodeURIComponent(code), { credentials: 'same-origin', headers: { Accept: 'application/json' } })).json();
      guestOffer = r.offer || null;
      if (guestOffer) topupBar(); else session.set(OTHER_CODE, code);
    } catch { /* the bar only repeats what the email said */ }
  }
  try {
    const fromLink = new URLSearchParams(location.search).get('promo');
    if (fromLink && /^[A-Za-z0-9-]{2,32}$/.test(fromLink.trim())) local.set(PROMO_KEY, { code: fromLink.trim().toUpperCase(), at: Date.now() });
  } catch {}

  // ---------- Buy Cardbits: classic window (the website; Dec 5 2026 Trevor: the one-tap sheet is for the app only) ----------
  let buyState = { amount: 10000, custom: false };
  // Custom amounts (Trevor, Dec 4 2026): any whole dollar from $10 to the cap the server sends in <meta name="cb-topup-max">
  // (cents). $500 and up gets 5% bonus, rounded down, same as the $500 package. The server checks all of it again.
  // opts.need: the shopper is short this many Cardbits for a pack (Dec 4 2026, Trevor: buying a pack without enough
  // Cardbits must open this window, not the full-page checkout, which only takes the four package amounts and showed
  // "Choose a Cardbits package."). Preselects the smallest package that covers it.
  const classicPackages = () => { const b = promoBits(); return PACKAGES.filter(p => !p.only25 || b || liveAcct()?.buy25).map(p => p.only25 && b ? { bits: b, bonus: 0, cents: b } : p); };
  async function buyClassic(amount, opts = {}) {
    const need = Math.ceil(Number(opts.need) || 0);
    const pack = need > 0 && opts.pack && opts.pack.title ? opts.pack : null;
    const packages = classicPackages();
    if (pack) {
      // Buy & Open: exactly the whole-dollar amount that covers the pack(s), shown as the price of the pack.
      const cover = coverFor(need);
      const fit = packages.find(p => p.bits === cover);
      buyState = fit ? { amount: fit.bits, custom: false } : { amount: cover, custom: true };
    } else if (need > 0) {
      const fit = packages.find(p => p.bits + p.bonus + eventBonus(p.bits) + boostBonus(p.bits) >= need);
      buyState = fit ? { amount: fit.bits, custom: false } : { amount: Math.min(TOPUP_MAX, Math.max(TOPUP_MIN, Math.ceil(need / 100) * 100)), custom: true };
    } else if (packages.some(p => p.bits === Number(amount))) buyState = { amount: Number(amount), custom: false };
    else if (validCustom(Number(amount))) buyState = { amount: Number(amount), custom: true };
    else if (roundTwo()) buyState = { amount: roundTwoPay(), custom: false };
    try { window.CardbitPay?.preload(); } catch {} // fetch Stripe.js while they pick an amount
    const billing = local.get(BILLING_KEY) || {};
    const bal = balance();
    const tiles = packages.map(p => { const ft = firstTopupBonus(p.bits), extra = p.bonus + eventBonus(p.bits) + ft + boostBonus(p.bits) + twoPackBonus(p.bits) + roundTwoBonus(p.bits); return (
      '<label class="cbx-pack' + (extra ? ' cbx-pack-bonus' : '') + '">' +
      '<input type="radio" name="amount" value="' + p.bits + '"' + (!buyState.custom && p.bits === buyState.amount ? ' checked data-cbx-focus' : '') + '>' +
      (p.bits === 50000 ? '<span class="cbx-flag">Best Value</span>' : '') +
      '<span class="cbx-pack-bits">' + (window.cardbitValueIcon ? '<img alt="" width="20" height="22" src="' + esc(window.cardbitValueIcon) + '">' : '') + num(p.bits + extra) + '</span>' +
      '<span class="cbx-pack-math">' + (extra ? num(p.bits) + ' + ' + num(extra) + ' Bonus' : 'Cardbits') + '</span>' +
      '<span class="cbx-pack-price">' + usd(p.cents) + '</span></label>'); }).join('');
    const options = STATES.map(([c, n]) => '<option value="' + c + '"' + (billing.state === c ? ' selected' : '') + '>' + esc(n) + '</option>').join('');
    const fp = firstPack();
    const packName = pack ? (pack.count > 1 ? pack.count + ' ' + pack.title + ' Packs' : pack.title + ' Pack') : '';
    const leftOver = pack ? buyState.amount - need : 0;
    const packHead = pack
      ? head('Buy & Open', 'Buy ' + esc(packName) + ' for ' + usd(buyState.amount),
          (pack.count > 1 ? 'Pay Once and Your Packs Open Right Away.' : 'Pay Once and Your Pack Opens Right Away.') +
          (leftOver > 0 ? ' The Extra <b>' + num(leftOver) + ' Cardbits</b> Stay in Your Balance.' : '') +
          (fp ? '<span class="cbx-guarantee"><b>First Pack Guarantee:</b> If Your Cards Are Worth Less Than the Pack Price, We Add the Difference Back: Up to ' + num(fp.capBits) + ' Bonus Cardbits.</span>' : '') + mysteryLine() + eventLine() + spinLine() + boostLine() + roundTwoLine() + firstTopupLine('Added to Any Amount Below', true), false)
      : '';
    open('Buy Cardbits',
      // Parentheses matter: without them `packHead || head(...) + form` dropped the whole form in Buy & Open (Dec 5 2026 live bug).
      (packHead || head('Cardbits Wallet', 'Buy Cardbits', (need > 0 ? 'You Need <b>' + num(need) + ' More Cardbits</b> for This.' + (Number.isFinite(bal) ? ' Your Balance: <b>' + num(bal) + ' Cardbits</b>' : '') : Number.isFinite(bal) ? 'Your Balance: <b>' + num(bal) + ' Cardbits</b>' : 'Use Cardbits to Open Packs and Buy Cards.') + mysteryLine() + eventLine() + spinLine() + boostLine() + roundTwoLine() + firstTopupLine(), false)) +
      '<form class="cbx-form' + (pack ? ' cbx-packmode' : '') + '" data-cbx-form="buy" novalidate>' +
      (pack ? '<details class="cbx-other"><summary>Choose a Different Amount</summary>' : '') +
      '<fieldset class="cbx-packs"><legend class="cbx-sr">Choose an Amount</legend>' + tiles + '</fieldset>' +
      '<div class="cbx-custom' + (buyState.custom ? ' is-on' : '') + '"><label for="cbx-custom">Or Enter an Amount <small>($' + num(TOPUP_MIN / 100) + ' to $' + num(TOPUP_MAX / 100) + ', 5% Bonus From $' + num(BONUS_FROM / 100) + ')</small></label>' +
      '<div class="cbx-custom-in"><span aria-hidden="true">$</span><input id="cbx-custom" name="custom" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="Custom" value="' + (buyState.custom ? buyState.amount / 100 : '') + '"' + (buyState.custom && !pack ? ' data-cbx-focus' : '') + '></div></div>' +
      (pack ? '</details>' : '') +
      '<div class="cbx-total" data-cbx-total></div>' +
      '<div class="cbx-row"><div><label for="cbx-state">Billing State</label><select id="cbx-state" name="state" autocomplete="billing address-level1" required><option value="">Choose…</option>' + options + '</select></div>' +
      '<div><label for="cbx-zip">Billing ZIP</label><input id="cbx-zip" name="zip" inputmode="numeric" autocomplete="billing postal-code" pattern="[0-9]{5}" maxlength="5" required value="' + esc(billing.zip || '') + '"></div></div>' +
      '<div><label for="cbx-promo">Promo Code <small>(Optional)</small></label><input id="cbx-promo" name="promo" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="32" value="' + esc(savedPromo()) + '"></div>' +
      errorLine + '<button type="submit" class="cb-primary cbx-wide">' + LOCK + '<span>' + (pack ? 'Continue to Payment' : 'Continue to Payment') + '</span></button></form>' +
      (pack ? '' : passLine()) + '<p class="cbx-fine">$1 Buys 100 Cardbits. Pay Securely by Card. Cardbits Purchases Are Final Sale. Not Available in HI, ID, NV, UT or WA. <a href="/cardbits">Balance History</a> · <a href="/gift-cards">Give a Gift Card</a></p>',
      'cbx-buy');
    updateTotal();
  }
  function updateTotal() {
    const el = dlg?.querySelector('[data-cbx-total]');
    if (!el) return;
    const box = dlg.querySelector('#cbx-custom');
    let p;
    if (box && String(box.value).trim() !== '') {
      const dollars = String(box.value).trim();
      const bits = /^\d+$/.test(dollars) ? Number(dollars) * 100 : NaN;
      dlg.querySelector('.cbx-custom')?.classList.add('is-on');
      if (!validCustom(bits)) { buyState = { amount: 0, custom: true }; el.innerHTML = '<span>Enter a Whole-Dollar Amount From $' + num(TOPUP_MIN / 100) + ' to $' + num(TOPUP_MAX / 100) + '.</span>'; taxNote(); return; }
      p = { bits, bonus: bonusFor(bits), cents: bits };
      buyState = { amount: bits, custom: true };
    } else {
      dlg.querySelector('.cbx-custom')?.classList.remove('is-on');
      const picked = Number(dlg.querySelector('input[name=amount]:checked')?.value);
      p = PACKAGES.find(x => x.bits === picked) || (validCustom(picked) ? { bits: picked, bonus: bonusFor(picked), cents: picked } : null); // an event's own amount isn't in the list
      if (!p) { el.innerHTML = ''; buyState = { amount: 0, custom: false }; taxNote(); return; }
      buyState = { amount: p.bits, custom: false };
    }
    const ev = eventBonus(p.bits), ft = firstTopupBonus(p.bits), mb = boostBonus(p.bits), tp = twoPackBonus(p.bits), r2 = roundTwoBonus(p.bits), dbl = ft + ev > 0 && !!boosted() && !boosted().stacks, parts = [num(p.bits)].concat(p.bonus ? [num(p.bonus) + ' Bonus'] : [], dbl ? [num(ft + ev) + ' Double Cardbits Bonus'] : ev ? [num(ev) + ' Today’s Bonus'] : [], ft && !dbl ? [num(ft) + ' First Top-Up Bonus'] : [], tp ? [num(tp) + ' New Collector Bonus'] : [], r2 ? [num(r2) + ' Round Two Bonus'] : [], mb ? [num(mb) + ' Top-Up Boost'] : []);
    const unlock = ft || tp ? lockedOf(firstTopup()) : 0;
    const r2Btn = dlg.querySelector('[data-cbx=round-two]');
    if (r2Btn) r2Btn.hidden = !roundTwo() || p.bits >= Number(roundTwo().minDollars) * 100;
    el.innerHTML = '<span>You Get <b>' + num(p.bits + p.bonus + ev + ft + tp + r2 + mb) + ' Cardbits</b>' + (parts.length > 1 ? ' <small>(' + parts.join(' + ') + ')</small>' : '') +
      (unlock ? ' <small class="cbx-unlock-line">Plus Your ' + num(unlock) + ' Locked Cardbits Unlock</small>' : '') + (mystery(p.bits) ? '<small class="cbs-mystery">Plus a Mystery Bonus: 10% to 50% More</small>' : '') + (mewLine(p.bits) ? '<small class="cbx-mewline">' + mewLine(p.bits) + '</small>' : '') + '</span><b>' + usd(p.cents) + '</b>';
    taxNote();
  }
  // Sales tax (Alabama only, Dec 4 2026): the server lists taxed states in <meta name="cb-tax-states">. The exact
  // amount comes from Stripe on the next step and shows as its own line before Pay.
  function taxNote() {
    const total = dlg?.querySelector('[data-cbx-total]');
    const st = dlg?.querySelector('#cbx-state')?.value;
    if (!total) return;
    let note = dlg.querySelector('[data-cbx-taxnote]');
    if (!st || !TAX_STATES.includes(st)) { note?.remove(); return; }
    if (!note) { note = document.createElement('p'); note.className = 'cbx-fine'; note.setAttribute('data-cbx-taxnote', ''); total.after(note); }
    note.textContent = (STATE_NAME[st] || st) + ' Sales Tax Is Added on the Next Step.';
  }
  async function checkout(button) {
    const f = dlg.querySelector('form');
    const state = f.state.value, zip = String(f.zip.value || '').trim();
    const promo = String(f.promo?.value || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!buyState.amount) { setError('Choose a Package or Enter a Whole-Dollar Amount From $' + num(TOPUP_MIN / 100) + ' to $' + num(TOPUP_MAX / 100) + '.'); (f.custom || f.amount?.[0])?.focus(); return; }
    if (!state) { setError('Choose Your Billing State.'); f.state.focus(); return; }
    if (!/^\d{5}$/.test(zip)) { setError('Enter a 5-Digit ZIP Code.'); f.zip.focus(); return; }
    local.set(BILLING_KEY, { state, zip });
    let device = '';
    try { device = window.nSureSDK?.getDeviceId?.() || ''; } catch {}
    setError(''); setBusy(button, true, 'One Moment…');
    try {
      const r = await post('/checkout/cardbits', { amount: buyState.amount, state, zip, promo, device_id: device, return_to: here() });
      if (r.embedded?.firstTopup) codeClaimed(r.embedded.firstTopup);
      if (r.embedded) { busy = false; payStep(r.embedded); return; }
      location.assign(r.redirect);
    } catch (e) {
      setBusy(button, false);
      if (e.code === 'sign_in') { busy = false; signIn({ after: 'buy:' + buyState.amount, error: 'Sign In to Buy Cardbits.' }); return; }
      if (e.code === 'promo') { local.set(PROMO_KEY, null); f.promo?.focus(); }
      setError(e.message);
    }
  }
  // ---------- Pay inside the window (Stripe Elements; card details go only to Stripe's own fields) ----------
  // Stripe's form is mounted by cardbit-site-pay.js (shared with the Pack Pass page).
  function mountPay(pay, { onPaid }) {
    const root = dlg;
    const button = root.querySelector('[data-cbx-pay]');
    window.CardbitPay.mount(root, pay, {
      active: () => dlg === root,
      isBusy: () => busy,
      setBusy: on => setBusy(button, on, 'Processing…'),
      setError,
      onPaid,
    });
  }
  const payMarkup = label =>
    '<div class="cbx-pay">' +
    '<div class="cbx-express" data-cbx-express><div data-cbx-express-el></div><div class="cbx-or"><span>or Pay by Card</span></div></div>' +
    '<div class="cbx-card" data-cbx-card><p class="cbx-loading" data-cbx-loading role="status"><span class="cbx-spin" aria-hidden="true"></span>Loading Secure Card Form…</p></div>' +
    errorLine + '<button type="button" class="cb-primary cbx-wide" data-cbx-pay disabled>' + LOCK + '<span>' + esc(label) + '</span></button>' +
    '<p class="cbx-secure">' + LOCK + '<span>Card Details Go Straight to Stripe, Our Payment Processor. Cardbit Never Sees Your Card Number.</span></p></div>';

  // Top-up: pay in the same window, then wait for Stripe's signed confirmation and show the new balance.
  function payStep(pay) {
    const usd2 = c => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const total = pay.taxCents > 0 ? usd2(pay.cents) : usd(pay.cents);
    // Taxed state: price, tax and total as separate lines (the tax is never Cardbits).
    const taxLines = pay.taxCents > 0
      ? '<div class="cbx-total"><span>Cardbits</span><b>' + usd2(pay.subtotalCents) + '</b></div>' +
        '<div class="cbx-total"><span>' + esc(pay.taxLabel || 'Sales Tax') + '</span><b>' + usd2(pay.taxCents) + '</b></div>' +
        '<div class="cbx-total"><span><b>Total</b></span><b>' + total + '</b></div>'
      : '';
    open('Pay for Cardbits',
      head('Secure Checkout', 'Pay ' + total, 'You Get <b>' + num(pay.bits + firstTopupBonus(pay.amount) + twoPackBonus(pay.amount) + roundTwoBonus(pay.amount, pay.bits - pay.amount - bonusFor(pay.amount) - (Number(pay.eventBits) || 0)) + boostBonus(pay.amount)) + ' Cardbits</b>.', false) +
      '<button type="button" class="cbx-link cbx-back" data-cbx="buy-back">← Change Amount</button>' + taxLines +
      payMarkup('Pay ' + total) +
      '<p class="cbx-fine">Cardbits Purchases Are Final Sale. See the <a href="/policies" target="_blank" rel="noopener">Policies</a>.</p>',
      'cbx-buy cbx-paying');
    mountPay(pay, { onPaid: () => confirmed(pay) });
  }

  try {
    const fromLink = new URLSearchParams(location.search).get('promo');
    if (fromLink && /^[A-Za-z0-9-]{2,32}$/.test(fromLink.trim())) local.set(PROMO_KEY, { code: fromLink.trim().toUpperCase(), at: Date.now() });
  } catch {}

  // ---------- wiring ----------
  document.addEventListener('submit', e => {
    const form = e.target.closest?.('[data-cbx-form=claim]');
    if (!form || !dlg?.contains(form)) return;
    e.preventDefault(); e.stopPropagation();
    if (!busy) claimSubmit(form);
  }, true);
  document.addEventListener('submit', e => {
    const form = e.target.closest?.('[data-cbx-form]');
    if (!form || !dlg?.contains(form)) return;
    e.preventDefault();
    if (busy) return;
    const button = form.querySelector('button[type=submit]');
    ({ send: () => sendCode(button), verify: () => verify(button), buy: () => checkout(button) })[form.dataset.cbxForm]?.();
  }, true);
  // Classic Buy Cardbits window (website): package pick, custom amount, billing state.
  document.addEventListener('change', e => { if (dlg && e.target.name === 'amount' && dlg.contains(e.target)) { const c = dlg.querySelector('#cbx-custom'); if (c) c.value = ''; updateTotal(); } }, true);
  // Custom amount: typing clears the package pick; digits only.
  document.addEventListener('input', e => {
    if (!dlg || e.target.id !== 'cbx-custom' || !dlg.contains(e.target)) return;
    const clean = String(e.target.value).replace(/\D/g, '').slice(0, 5); if (clean !== e.target.value) e.target.value = clean;
    if (clean) dlg.querySelectorAll('input[name=amount]').forEach(r => { r.checked = false; });
    else if (!dlg.querySelector('input[name=amount]:checked')) { const d = dlg.querySelector('input[name=amount][value="10000"]'); if (d) d.checked = true; }
    updateTotal();
  }, true);
  document.addEventListener('change', e => { if (dlg && e.target.id === 'cbx-state' && dlg.contains(e.target)) taxNote(); }, true);
  // Buy Cardbits sheet: promo form, billing state / ZIP, physical keyboard on the keypad.
  document.addEventListener('submit', e => {
    const form = e.target.closest?.('[data-cbs-promo-form]');
    if (!form || !sheetOpen() || !S.dlg.contains(form)) return;
    e.preventDefault(); e.stopPropagation();
    const code = normPromo(form.querySelector('input')?.value);
    S.promoError = '';
    if (code && !/^[A-Z0-9-]{2,32}$/.test(code)) { S.promoError = 'That Promo Code Isn’t Valid.'; render(); return; }
    S.promo = code; S.promoOpen = false;
    queueUpdate(0);
  }, true);
  document.addEventListener('change', e => {
    if (!sheetOpen() || e.target.id !== 'cbs-state' || !S.dlg.contains(e.target)) return;
    S.state = e.target.value; setError('');
    if (!S.state) return;
    local.set(BILLING_KEY, { state: S.state, zip: S.zip });
    const needZip = TAX_STATES.includes(S.state) && !/^\d{5}$/.test(S.zip);
    if (!needZip) S.stateOpen = false;
    startCheckout(); // a new checkout for the new state (tax and region are set per checkout); waits for a ZIP where taxed
    if (needZip) S.dlg.querySelector('#cbs-zip')?.focus();
  }, true);
  document.addEventListener('input', e => {
    if (!sheetOpen() || e.target.id !== 'cbs-zip' || !S.dlg.contains(e.target)) return;
    const z = String(e.target.value).replace(/\D/g, '').slice(0, 5); if (z !== e.target.value) e.target.value = z;
    S.zip = z;
    if (z.length === 5) { local.set(BILLING_KEY, { state: S.state, zip: z }); S.stateOpen = false; setError(''); startCheckout(); }
  }, true);
  document.addEventListener('keydown', e => {
    if (!sheetOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape' && S.keypad) { e.preventDefault(); keypad('done'); return; }
    if (e.target.closest?.('input,select,textarea')) return;
    if (!S.keypad) return;
    if (/^\d$/.test(e.key)) { e.preventDefault(); keypad(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); keypad('del'); }
  }, true);
  document.addEventListener('input', e => {
    if (e.target.id === 'cbx-code' && String(e.target.value).replace(/\D/g, '').length === 6 && !busy) verify(dlg.querySelector('[data-cbx-form=verify] button[type=submit]'));
  }, true);

  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const t = e.target.closest?.('a,button');
    if (!t) return;
    if (dlg && dlg.contains(t)) {
      const act = t.dataset.cbx;
      if (act === 'close') { e.preventDefault(); close(); }
      else if (act === 'resend') { e.preventDefault(); if (!busy) sendCode(t, true); }
      else if (act === 'change-email') { e.preventDefault(); emailStep(); }
      else if (act === 'age-yes' || act === 'age-no') { e.preventDefault(); if (!busy) ageAnswer(t, act === 'age-yes'); }
      else if (act === 'reload') { e.preventDefault(); location.assign('/'); }
      else if (act === 'buy-back') { e.preventDefault(); if (!busy) buy(buyState.amount, lastBuyOpts.pack ? lastBuyOpts : {}); }
      else if (act === 'pack-edit' && sheetOpen()) { e.preventDefault(); S.packEdit = true; S.keypad = false; render(); S.dlg.querySelector('.cbs-presets button')?.focus(); }
      else if (act === 'preset' && sheetOpen()) { e.preventDefault(); if (!busy) { S.fresh = true; setAmount(Number(t.dataset.bits), ''); } }
      else if (act === 'round-two' && roundTwo()) { e.preventDefault(); if (busy) return; const bits = roundTwoPay(); if (sheetOpen()) { S.fresh = true; setAmount(bits, ''); } else { const c = dlg.querySelector('#cbx-custom'), o = dlg.querySelector('input[name=amount][value="' + bits + '"]'); if (o) { if (c) c.value = ''; o.checked = true; updateTotal(); } } }
      else if (act === 'key' && sheetOpen()) { e.preventDefault(); if (!busy) keypad(t.dataset.key); }
      else if (act === 'keypad' && sheetOpen()) { e.preventDefault(); if (!busy) { if (S.keypad) keypad('done'); else { S.keypad = true; S.fresh = true; render(); } } }
      else if (act === 'sheet-retry' && sheetOpen()) { e.preventDefault(); if (!busy) { setError(''); startCheckout(); } }
      else if (act === 'card-open' && sheetOpen()) { e.preventDefault(); if (!busy) { S.cardOpen = true; render(); S.dlg.querySelector('[data-cbs-card-wrap]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }
      else if (act === 'why' && sheetOpen()) { e.preventDefault(); t.setAttribute('aria-expanded', String(S.dlg.querySelector('[data-cbs-more]').classList.toggle('is-open'))); }
      else if (act === 'promo-toggle' && sheetOpen()) { e.preventDefault(); S.promoOpen = !S.promoOpen; S.promoError = ''; render(); if (S.promoOpen) S.dlg.querySelector('#cbs-promo')?.focus(); }
      else if (act === 'state-change' && sheetOpen()) { e.preventDefault(); S.stateOpen = true; render(); S.dlg.querySelector('#cbs-state')?.focus(); }
      else if (act === 'paid-done') { e.preventDefault(); close(); location.reload(); }
      else if (act === 'claim-later') { e.preventDefault(); close(); }
      else if (act === 'claim-done') { e.preventDefault(); close(); location.assign(t.getAttribute('href') || '/packs'); }
      else if (act === 'provider') {
        if (!ageTicked()) { e.preventDefault(); return; }
        if (CHROME && /^\/auth\/google\?/.test(t.getAttribute('href'))) { t.href = chromeLink(); setTimeout(chromeStep, 700); return; }
        if (signInState.after) session.set(AFTER_KEY, signInState.after);
        t.href = t.getAttribute('href').replace(/&age=1$/, '') + '&age=1';
        triedProvider((/^\/auth\/(\w)(\w+)/.exec(t.getAttribute('href')) || []).slice(1).map((x, i) => i ? x : x.toUpperCase()).join(''));
      }
      else if (act === 'leave-again') { e.preventDefault(); if (leftFor.to === 'safari') window.open(leftFor.link, '_blank'); else location.href = leftFor.link; }
      else if (act === 'provider-here') { if (signInState.after) session.set(AFTER_KEY, signInState.after); triedProvider('Google'); }
      return;
    }
    const href = t.tagName === 'A' ? t.getAttribute('href') || '' : '';
    // Header wallet or any Buy Cardbits button: open the Buy Cardbits window.
    if (t.matches('.cb-wallet-link,[data-cb-buy-cardbits]')) { e.preventDefault(); e.stopPropagation(); buy(Number(t.dataset.cbBuyCardbits) || undefined); return; }
    // Top-up package buttons on the Cardbits page.
    if (t.matches('[data-cb-do=review][data-action=topup]')) { e.preventDefault(); e.stopPropagation(); buy(Number(t.dataset.amount)); return; }
    // Account button while signed out: sign in right away (lands on My Account).
    if (t.matches('.cb-binder-link') && signedIn() === false) { e.preventDefault(); e.stopPropagation(); signIn({ returnTo: '/account' }); return; }
    // Any link to the full-page sign-in.
    if (href && /^\/sign-in(?:[?#]|$)/.test(href)) {
      e.preventDefault(); e.stopPropagation();
      const rt = new URL(href, location.origin).searchParams.get('return_to');
      signIn({ returnTo: rt && rt !== here() ? rt : null });
    }
  }, true);

  // The tour's last step: fetch Stripe's script while they read it, so the short window's wallet buttons come sooner.
  const warm = () => { if (quickBuy()) window.CardbitPay?.preload(); };
  window.CardbitSiteAuth = Object.freeze({ signIn, away, buy, close, warm, claim: maybeClaim, coverFor: need => coverFor(need), firstTen, twoPackOffer, roundTwoCard });

  // ---------- First Top-Up bar + Top-Up Lock (Trevor, Dec 6 2026) ----------
  // "A very slim banner at the top of the page for new accounts that lets them know their first top-up gets the 20%
  // bonus + 500." Shows while the account has never bought Cardbits (state.account.firstTopup). The X hides it for
  // this visit. CardbitTopupLock tells other scripts whether rewards, chat, trades and spins wait for a top-up.
  const TOPBAR_HIDE = 'cardbit:topup-bar-hidden'; // '1', or the end of the limited-time bonus it was closed on: a new one shows again
  const liveAccount = () => { try { return window.CardbitStoreContext?.state?.()?.account || null; } catch { return null; } };
  window.CardbitTopupLock = Object.freeze({
    locked: () => !!liveAccount()?.topupLock,
    lockedBits: () => lockedOf(liveAccount()?.firstTopup) || Number(liveAccount()?.topupLock?.sellBackBits) || 0,
  });
  // Welcome Pack auto Sell Back (Trevor, Dec 9 2026: "build in a reminder to notify them in case they do log back in.
  // Say 'Your Card Will Be Bought Back @'"): while an account that never topped up still holds free Welcome Pack cards,
  // the bar says when they sell back (state.account.welcomeBuyback, app/site/promos/welcome-expiry.server.ts). It wins
  // over the First Top-Up message; its X hides it for this visit only, so it shows again on the next visit.
  const BUYBACK_HIDE = 'cardbit:welcome-buyback-hidden';
  const welcomeBuyback = () => { const w = liveAccount()?.welcomeBuyback; return w && w.at && Date.parse(w.at) > Date.now() - 36e5 ? w : null; };
  const shortWhen = iso => { try { const d = new Date(iso); return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }) + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }).replace(':00', '') + ' CT'; } catch { return ''; } };
  const shortDay = iso => { try { return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }); } catch { return ''; } };
  // One bar at a time: the Welcome Pack sell back date, else the first top-up offer, else Round Two.
  const ROUND_TWO_HIDE = 'cardbit:round-two-hidden'; // its X keeps it away for the whole offer: past buyers have it for 7 days
  function topupBar() {
    const root = document.getElementById('cardbit-store');
    if (!root) return;
    const old = root.querySelector('[data-cbx-topbar]'), v = signedIn() === false ? guestBar() : barView();
    document.documentElement.classList.toggle('cbx-has-topbar', !!v);
    if (!v) { old?.remove(); return; }
    const bar = old || document.createElement('div');
    if (!old) { bar.className = 'cbx-topbar'; bar.setAttribute('data-cbx-topbar', ''); bar.setAttribute('role', 'region'); }
    if (bar.dataset.sig !== v.sig) { bar.innerHTML = v.html; bar.dataset.sig = v.sig; bar.setAttribute('aria-label', v.label); }
    if (root.firstElementChild !== bar) root.prepend(bar);
  }
  // Came from an email with a first top-up code and hasn't signed in yet.
  function guestBar() {
    const o = guestOffer;
    if (!running(o) || session.get(TOPBAR_HIDE)) return null;
    return { sig: 'guest:' + o.endsAt, label: 'First Top-Up Offer', html:
      '<p class="cbx-topbar-txt"><span class="cbx-topbar-long"><b>+' + num(o.pct) + '% Bonus on Your First Top-Up</b>, Up to ' + num(o.capBits) + ' Bonus Cardbits. Ends in ' + countdown(o.endsAt) + '</span>' +
      '<span class="cbx-topbar-short"><b>+' + num(o.pct) + '% on Your First Top-Up</b> <span class="cbx-nowrap">' + countdown(o.endsAt) + ' Left</span></span></p>' +
      '<button type="button" class="cbx-topbar-buy" data-cbx-guest>Sign Up</button>' +
      '<button type="button" class="cbx-topbar-x" data-cbx-topbar-x="first" aria-label="Hide for Now">×</button>' };
  }
  function barView() {
    const own = firstTopup(), hid = session.get(TOPBAR_HIDE), f = hid && !(own?.boost && own.endsAt && hid !== own.endsAt) ? null : own, two = f ? twoPackOffer() : null;
    const wb = session.get(BUYBACK_HIDE) ? null : welcomeBuyback();
    if (f?.boost) {
      const head = Number(f.pct) === 100 ? 'Double Cardbits' : '+' + num(f.pct) + '% Bonus';
      return { sig: 'dbl:' + f.endsAt, label: 'Limited-Time First Top-Up Offer', html:
        '<p class="cbx-topbar-txt"><span class="cbx-topbar-long"><b>' + head + ' on Your First Top-Up</b>, Up to ' + num(f.capBits) + ' Bonus Cardbits. Ends in ' + countdown(f.endsAt) + '</span>' +
        '<span class="cbx-topbar-short"><b>' + head + ' on Your First Top-Up</b> <span class="cbx-nowrap">' + countdown(f.endsAt) + ' Left</span></span></p>' +
        '<button type="button" class="cbx-topbar-buy" data-cb-buy-cardbits>Top Up</button>' +
        '<button type="button" class="cbx-topbar-x" data-cbx-topbar-x="first" aria-label="Hide for Now">×</button>' };
    }
    // The Two-Pack Offer leads until the last day before the Welcome Pack card sells back, then the date does.
    if (wb && !(two?.pack && Date.parse(wb.at) - Date.now() > 24 * 36e5)) {
      const one = Number(wb.cards) === 1, card = one ? 'Card' : 'Cards';
      // Until its last 48 hours the bar leads with how to keep the card (Dec 23 2026, SITE_KEEP_CARD).
      if (wb.keep && Date.parse(wb.at) - Date.now() > 48 * 36e5) {
        const by = shortDay(wb.at), pct = f ? Number(f.pct) : 0;
        return { sig: 'wk:' + wb.at + ':' + wb.cards + ':' + pct, label: 'Keep Your Free ' + card, html:
          '<p class="cbx-topbar-txt"><span class="cbx-topbar-long"><b>Keep Your Free ' + card + '.</b> Top Up Any Amount Before ' + by + ' and ' + (one ? 'It Stays' : 'They Stay') + ' in Your Vault.' + (pct ? ' Your First Top-Up Gets +' + pct + '% Bonus Cardbits.' : '') + '</span>' +
          '<span class="cbx-topbar-short"><b>Keep Your Free ' + card + '</b> <span class="cbx-nowrap">Before ' + by + '</span></span></p>' +
          '<a class="cbx-topbar-link" href="/vault">View</a>' +
          '<button type="button" class="cbx-topbar-buy" data-cb-buy-cardbits>Top Up</button>' +
          '<button type="button" class="cbx-topbar-x" data-cbx-topbar-x="buyback" aria-label="Hide for Now">×</button>' };
      }
      return { sig: 'wb:' + wb.at + ':' + wb.cards, label: 'Welcome Pack Sell Back', html:
        '<p class="cbx-topbar-txt"><span class="cbx-topbar-long"><b>Your ' + card + ' Will Be Bought Back @ ' + esc(wb.when || shortWhen(wb.at)) + '</b> Top Up Any Amount to Keep Your Free Welcome Pack ' + card + '.</span>' +
        '<span class="cbx-topbar-short"><b>' + card + ' Bought Back @</b> <b class="cbx-nowrap">' + esc(shortWhen(wb.at)) + '</b></span></p>' +
        '<a class="cbx-topbar-link" href="/vault">View</a>' +
        '<button type="button" class="cbx-topbar-buy" data-cb-buy-cardbits>Top Up</button>' +
        '<button type="button" class="cbx-topbar-x" data-cbx-topbar-x="buyback" aria-label="Hide for Now">×</button>' };
    }
    if (f && two?.pack) {
      const keep = wb ? ' and Keeps Your Free Welcome Pack ' + (Number(wb.cards) === 1 ? 'Card' : 'Cards') : '';
      return { sig: '2p:' + two.count + (keep && ':' + wb.cards), label: 'First Top-Up Offer', html:
        '<p class="cbx-topbar-txt"><span class="cbx-topbar-long"><b>Your First $10 Opens ' + two.word + ' Packs</b>' + keep + '</span>' +
        '<span class="cbx-topbar-short"><b>Your First $10 Opens ' + two.word + ' Packs</b></span></p>' +
        '<button type="button" class="cbx-topbar-buy" data-cb-buy-cardbits="1000">Top Up<span class="cbx-topbar-long"> $10</span></button>' +
        '<button type="button" class="cbx-topbar-x" data-cbx-topbar-x="first" aria-label="Hide for Now">×</button>' };
    }
    if (f) {
      const locked = lockedOf(f), pct = Number(f.pct);
      return { sig: pct + ':' + locked, label: 'First Top-Up Bonus', html:
        '<p class="cbx-topbar-txt"><span class="cbx-topbar-long"><b>Your First Top-Up Gets +' + pct + '% Bonus Cardbits</b>' + (locked ? ' and Unlocks Your ' + num(locked) + ' Cardbits' : '') + '</span>' +
        '<span class="cbx-topbar-short"><b>First Top-Up: +' + pct + '%' + (locked ? ' + ' + num(locked) + ' Cardbits' : ' Bonus') + '</b></span></p>' +
        '<button type="button" class="cbx-topbar-buy" data-cb-buy-cardbits>Buy Cardbits</button>' +
        '<button type="button" class="cbx-topbar-x" data-cbx-topbar-x="first" aria-label="Hide for Now">×</button>' };
    }
    const r = session.get(ROUND_TWO_HIDE) ? null : roundTwo();
    if (!r || local.get(ROUND_TWO_HIDE) === r.endsAt) return null;
    const pay = roundTwoPay();
    return { sig: 'r2:' + r.endsAt + ':' + pay, label: 'Round Two Bonus', html:
      '<p class="cbx-topbar-txt"><span class="cbx-topbar-long"><b>Round Two: +' + num(r.bits) + ' Bonus Cardbits</b> on Your Next Top-Up of $' + num(r.minDollars) + ' or More. Ends in ' + countdown(r.endsAt) + '</span>' +
      '<span class="cbx-topbar-short"><b>+' + num(r.bits) + ' Bonus on $' + num(r.minDollars) + '</b> <span class="cbx-nowrap">' + countdown(r.endsAt) + ' Left</span></span></p>' +
      '<button type="button" class="cbx-topbar-buy" data-cb-buy-cardbits="' + pay + '">Top Up<span class="cbx-topbar-long"> ' + usd(pay) + '</span></button>' +
      '<button type="button" class="cbx-topbar-x" data-cbx-topbar-x="round-two" aria-label="Hide">×</button>' };
  }
  // My Cardbits lists four amounts with only the 5% bonus counted, and said "No Bonus" on a night with one (Dec 24 2026). Each shows
  // what the Buy window would say for this account.
  function walletAmounts() {
    document.querySelectorAll('#cardbit-store .cb-wallet-packages .cb-package').forEach(el => {
      const bits = Number(el.querySelector('[data-amount]')?.dataset.amount), extra = addsUpTo(bits) - bits;
      const total = el.querySelector('.cb-package-number'), math = el.querySelector('.cb-package-math'), chip = el.querySelector('.cb-package-chip');
      if (!bits || !total || !math || total.textContent === num(bits + extra)) return;
      total.textContent = num(bits + extra); math.textContent = num(bits) + ' + ' + num(extra) + ' Bonus';
      if (chip) chip.textContent = '+' + Math.round(extra * 100 / bits) + '% Bonus';
    });
  }
  // Rewards page: one note above Check-In and the Daily Spins while the account is locked (the server refuses both).
  function rewardsLockNote() {
    const grid = document.querySelector('[data-rw-spins]');
    const old = document.querySelector('[data-cbx-rw-lock]');
    const lockAcct = liveAccount()?.topupLock;
    if (!grid || !lockAcct) { old?.remove(); return; }
    if (old) return;
    const note = document.createElement('div');
    note.className = 'cbx-lock-note'; note.setAttribute('data-cbx-rw-lock', '');
    note.innerHTML = '<span><b>' + (lockAcct.spins ? 'Daily Spins and Check-In Rewards Unlock With Your First Top-Up.' : 'Mission and Badge Rewards Unlock With Your First Top-Up.') + '</b> Missions, Badges and Your Pokédex Keep Counting Now, and Those Rewards Are Ready to Claim After You Top Up. Daily and Weekly Missions Can Be Claimed Any Time.</span><button type="button" class="cbx-lock-buy" data-cb-buy-cardbits>Buy Cardbits</button>';
    (grid.closest('section') || grid.parentElement).prepend(note);
  }
  const drawn = () => requestAnimationFrame(() => { topupBar(); rewardsLockNote(); walletAmounts(); });
  window.addEventListener('cardbit:storefront-rendered', drawn);
  drawn(); // the page can be drawn before this file runs (a quick answer from the server), and then the event is already gone
  // "Not Now" on the tour just started the One-Hour Bonus: its countdown shows even if the +20% bar was closed earlier.
  window.addEventListener('cardbit:hour-offer', () => { session.set(TOPBAR_HIDE, ''); topupBar(); walletAmounts(); });
  document.addEventListener('DOMContentLoaded', () => setTimeout(rewardsLockNote, 1500));
  document.addEventListener('click', e => {
    if (e.target.closest?.('[data-cbx-guest]')) { signIn(); return; }
    const x = e.target.closest?.('[data-cbx-topbar-x]');
    if (!x) return;
    const k = x.dataset.cbxTopbarX;
    if (k === 'round-two') local.set(ROUND_TWO_HIDE, roundTwo()?.endsAt);
    session.set(k === 'buyback' ? BUYBACK_HIDE : k === 'round-two' ? ROUND_TWO_HIDE : TOPBAR_HIDE, (k === 'first' && firstTopup()?.boost && firstTopup().endsAt) || '1'); topupBar();
  });

  // The storefront asks signed-out shoppers to sign in with its own small dialog that links to
  // /sign-in. Swap it straight for the sign-in window so it takes one click, not two.
  function watchStorefront() {
    const root = store();
    if (!root) return;
    new MutationObserver(() => {
      const theirs = root.querySelector('dialog.cb-dialog:not(.cbx) .cb-login a[href^="/sign-in"]');
      if (theirs && !dlg) signIn();
    }).observe(root, { childList: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchStorefront); else watchStorefront();
  // Opened from the iPhone app's payment sheet (/cardbits?cb_buy=<amount>[&cb_need=<n>]): open Buy Cardbits right away.
  (() => {
    let q; try { q = new URLSearchParams(location.search); } catch { return; }
    if (!q.has('cb_buy') || IN_APP) return;
    const amount = Number(q.get('cb_buy')) || undefined, need = Number(q.get('cb_need')) || 0;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch {}
    // Wait for the session and store state (Dec 6 2026: opening at DOMContentLoaded did nothing on a fresh page load).
    const ready = () => window.CardbitSiteSession && window.CardbitSiteSession.signedIn !== undefined && (() => { try { return !!window.CardbitStoreContext?.state?.(); } catch { return false; } })();
    let tries = 0;
    const go = () => { if (!ready() && tries++ < 40) { setTimeout(go, 200); return; } setTimeout(() => buy(amount, need > 0 ? { need } : {}), 250); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  })();

  // After a reload or a Google round trip: reopen what the shopper was doing, or show a sign-in error.
  // ---------- 18+ confirmation for signed-in accounts that haven't confirmed yet ----------
  function agePrompt(then) {
    open('Confirm Your Age',
      head('One Quick Thing', 'Are You 18 or Older?', 'Cardbit Is for Collectors 18 and Older. Confirm Once and You’re All Set.') +
      errorLine +
      '<div class="cbx-stack"><button type="button" class="cb-primary cbx-wide" data-cbx="age-yes">I’m 18 or Older</button>' +
      '<button type="button" class="cb-secondary cbx-wide" data-cbx="age-no">I’m Under 18</button></div>' +
      '<p class="cbx-fine">See the <a href="/policies" target="_blank" rel="noopener">Terms and Privacy Policy</a>.</p>',
      'cbx-age');
    ageThen = then || null;
  }
  let ageThen = null;
  async function ageAnswer(button, yes) {
    if (!yes) {
      setBusy(button, true, 'Signing Out…');
      try { await fetch('/api/store/logout', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{}' }); } catch {}
      busy = false; local.set(AGE_TICK_KEY, false);
      open('Signed Out', head('Signed Out', 'Come Back When You’re 18', 'Cardbit Accounts Are Only for Collectors 18 and Older.') +
        '<button type="button" class="cb-primary cbx-wide" data-cbx="reload">Continue Browsing</button>', 'cbx-age');
      return;
    }
    setError(''); setBusy(button, true, 'Saving…');
    try {
      const res = await fetch('/api/age', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ confirm: true, source: 'prompt' }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'That Didn’t Save. Please Try Again.');
      const id = window.CardbitSiteSession?.id; if (id) session.set(AGE_OK_KEY + id, '1');
      busy = false; const next = ageThen; ageThen = null; close(); next?.();
    } catch (e) { setBusy(button, false); setError(e.message); }
  }
  async function needsAge() {
    const id = window.CardbitSiteSession?.id;
    if (!signedIn() || !id || session.get(AGE_OK_KEY + id)) return false;
    try {
      const res = await fetch('/api/age', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      if (!res.ok) return false;
      const body = await res.json();
      if (body.confirmed) { session.set(AGE_OK_KEY + id, '1'); return false; }
      return true;
    } catch { return false; }
  }

  // ---------- Claim Your Free Cardbits (Trevor, Dec 5 2026) ----------
  // Google, Apple and Discord sign-ups never see an email checkbox, so many new accounts started with 0 Cardbits and
  // never found Welcome Rewards. Once per account on this device, a signed-in collector who can still earn a Welcome
  // Reward (email 200, texts 300; same /api/welcome rules and wording as the Welcome Rewards page) gets this window.
  const CLAIM_SEEN_KEY = 'cardbit:claim-seen:';
  const SMS_LEGAL = 'Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not a condition of purchase. US numbers only. See our <a href="/policies#sms-terms" target="_blank" rel="noopener">Text Message Terms</a> and <a href="/policies#privacy-policy" target="_blank" rel="noopener">Privacy Policy</a>.';
  const claimable = c => !!c && !c.status && !c.awardedAt;
  async function welcomeAsk(payload) {
    let res, data;
    try { res = await fetch('/api/welcome', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) }); }
    catch { throw new Error('Cardbit Could Not Be Reached. Check Your Connection and Try Again.'); }
    try { data = await res.json(); } catch { data = {}; }
    if (!res.ok || data.error) throw new Error(data.error || 'That Didn’t Save. Please Try Again.');
    return data;
  }
  async function maybeClaim() {
    const id = window.CardbitSiteSession?.id;
    if (!signedIn() || !id || dlg || local.get(CLAIM_SEEN_KEY + id)) return;
    if (/^\/(?:welcome|sign-in|checkout|early|opening)(?:[/?#]|$)/.test(location.pathname) || document.querySelector('.cbd-stage,.cbd-root')) return;
    let view;
    try { const r = await fetch('/api/welcome', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }); if (!r.ok) return; view = await r.json(); } catch { return; }
    if (!view?.enabled || !view.signedIn || dlg) return;
    // The free Welcome Pack spin asks for the same sign-ups (Dec 5 2026), so don't ask twice.
    const wp = window.CardbitStoreContext?.state?.()?.account?.welcomePack;
    if (wp?.needs && (wp.needs.email || wp.needs.sms)) return;
    const email = claimable(view.email), sms = claimable(view.sms);
    if (!email && !sms) return;
    local.set(CLAIM_SEEN_KEY + id, Date.now());
    const total = (email ? 200 : 0) + (sms ? 300 : 0), lockedW = !!view.lock; // Signup Lock (Dec 6 2026)
    open(lockedW ? 'Lock In Your Bonus Cardbits' : 'Claim Your Free Cardbits',
      head('Welcome Rewards', lockedW ? 'Lock In ' + num(total) + ' Bonus Cardbits' : 'Claim ' + num(total) + ' Free Cardbits', lockedW ? 'Join Now. They Unlock With Your First Top-Up, On Top of the First Top-Up Bonus. Choose Email, Texts, or Both.' : 'Enough to Open Your First Pack. Choose Email, Texts, or Both.') +
      '<form class="cbx-form cbx-claim" data-cbx-form="claim" novalidate>' +
      (email ? '<label class="cbx-claim-opt"><input type="checkbox" name="email" data-cbx-focus><span><b>Email News <em>+200</em></b>Email Me Cardbit News and Offers. Sent to ' + esc(view.email.address || 'Your Email') + '.</span></label>' : '') +
      (sms ? '<div class="cbx-claim-opt cbx-claim-sms"><label><input type="checkbox" name="sms"><span><b>Text Alerts <em>+300</em></b>I Agree to Recurring Automated Marketing Texts from Cardbit at This Number.</span></label>' +
        '<label class="cbx-sr" for="cbx-claim-phone">Mobile Number</label><input id="cbx-claim-phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="Mobile Number (555) 555-0123">' +
        '<p class="cbx-fine">' + SMS_LEGAL + '</p></div>' : '') +
      errorLine +
      '<button type="submit" class="cb-primary cbx-wide">' + (lockedW ? 'Lock In My Cardbits' : 'Claim My Cardbits') + '</button>' +
      '<button type="button" class="cb-secondary cbx-wide" data-cbx="claim-later">Not Now</button></form>' +
      '<p class="cbx-fine">One Reward per Channel per Account. ' + (lockedW ? 'Rewards Unlock With Your First Cardbits Top-Up.' : 'No Purchase Required.') + ' You Keep Earned Cardbits If You Unsubscribe. You Can Also Claim Later Under <a href="/welcome">Welcome Rewards</a>.</p>',
      'cbx-claim-win');
  }
  async function claimSubmit(form) {
    const wantEmail = !!form.querySelector('[name=email]')?.checked;
    const smsBox = form.querySelector('[name=sms]'), phone = String(form.querySelector('[name=phone]')?.value || '').trim();
    const wantSms = !!smsBox?.checked;
    setError('');
    if (wantSms && !phone) { setError('Enter Your Mobile Number for Text Alerts.'); form.querySelector('[name=phone]')?.focus(); return; }
    if (phone && !wantSms) { setError('Check the Text Alerts Box to Get Texts at This Number.'); smsBox?.focus(); return; }
    if (!wantEmail && !wantSms) { setError('Choose Email, Texts, or Both.'); return; }
    const button = form.querySelector('[type=submit]');
    setBusy(button, true, 'Claiming…');
    let added = 0, held = 0, problem = '';
    try {
      if (wantEmail) { const r = await welcomeAsk({ action: 'email', consent: true }); if (r.email?.awardedAt) added += 200; else if (r.lock && r.email?.status) held += 200; }
      if (wantSms) {
        try { const r = await welcomeAsk({ action: 'sms', consent: true, phone }); if (r.sms?.awardedAt) added += 300; else if (r.lock && r.sms?.status) held += 300; }
        catch (err) { problem = err.message; }
      }
    } catch (err) { problem = err.message; }
    busy = false;
    if (!added && held) {
      open('Bonus Cardbits Locked In',
        head('Welcome to Cardbit', num(held) + ' Cardbits Locked In', (problem ? esc(problem) + ' ' : '') + 'They Unlock With Your First Top-Up, Along With Your First Top-Up Bonus.') +
        '<button type="button" class="cb-primary cbx-wide" data-cb-buy-cardbits data-cbx-focus>Buy Cardbits</button><a class="cb-secondary cbx-wide" href="/packs" data-cbx="claim-done">Not Now</a>', 'cbx-claim-win cbx-done');
      return;
    }
    if (!added) { setBusy(button, false); setError(problem || 'That Didn’t Save. Please Try Again.'); return; }
    open('Cardbits Added',
      head('Welcome to Cardbit', num(added) + ' Cardbits Added', (problem ? esc(problem) + ' ' : '') + 'Pick a Pack and Rip It. Every Card Is Yours.') +
      '<a class="cb-primary cbx-wide" href="/packs" data-cbx="claim-done" data-cbx-focus>Open a Pack</a>', 'cbx-claim-win cbx-done');
  }

  // After a reload or a sign-in round trip: confirm age if needed, reopen what the shopper was
  // doing, or show a sign-in error.
  async function resume() {
    const url = new URL(location.href);
    const err = url.searchParams.get('signin_error');
    if (err) {
      url.searchParams.delete('signin_error');
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
      signIn({ error: err.slice(0, 200) });
      return;
    }
    claimCode(); guestCode();
    const after = session.get(AFTER_KEY);
    session.set(AFTER_KEY, null);
    const continueAfter = () => { if (after && after.startsWith('buy:') && signedIn()) buy(Number(after.slice(4)) || undefined); };
    if (await needsAge()) { if (!dlg) agePrompt(() => { continueAfter(); setTimeout(() => { if (!dlg) maybeClaim(); }, 1200); }); return; }
    continueAfter();
    // Give the page a moment first, and never cover a window the shopper opened.
    setTimeout(() => { if (!dlg) maybeClaim(); }, 2500);
  }
  // Wait for the first account read so we know whether the shopper is signed in.
  let tries = 0;
  (function waitForSession() {
    if (window.CardbitSiteSession || tries++ > 50) resume(); else setTimeout(waitForSession, 100);
  })();
})();
