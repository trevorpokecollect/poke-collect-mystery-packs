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
  function close() {
    if (!dlg || busy) return;
    const old = dlg; dlg = null;
    if (old.open) old.close();
    old.remove();
    document.documentElement.classList.remove('cbx-lock');
    if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
    lastFocus = null;
  }
  function open(label, html, cls) {
    // Close a storefront dialog that asked the shopper to sign in, so only one window shows.
    store()?.querySelector('dialog.cb-dialog:not(.cbx) [data-cb-do=close]')?.click();
    if (dlg) { dlg.remove(); dlg = null; } else lastFocus = document.activeElement;
    dlg = document.createElement('dialog');
    dlg.className = 'cb-dialog cbx ' + (cls || '');
    dlg.setAttribute('aria-labelledby', 'cbx-title');
    dlg.innerHTML = '<button type="button" class="cbx-x" data-cbx="close" aria-label="Close">' + CLOSE + '</button>' + html;
    (store() || document.body).append(dlg);
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
    dlg.addEventListener('click', e => {
      if (e.target === dlg) { const b = dlg.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close(); }
    });
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    document.documentElement.classList.add('cbx-lock');
    focusFirst();
    return dlg;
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
    if (!res.ok || data.error) throw Object.assign(new Error(data.error || 'Something Went Wrong. Please Try Again.'), { code: data.code, status: res.status });
    return data;
  }

  // ---------- Sign In ----------
  const head = (kicker, title, sub, emblem = true) =>
    '<div class="cbx-head">' + (emblem && asset('brand-emblem.png') ? '<img class="cbx-emblem" alt="" width="40" height="40" src="' + esc(asset('brand-emblem.png')) + '">' : '') +
    '<p class="cb-kicker">' + esc(kicker) + '</p><h2 id="cbx-title">' + esc(title) + '</h2>' + (sub ? '<p class="cbx-sub">' + sub + '</p>' : '') + '</div>';
  const errorLine = '<p class="cbx-error" data-cbx-error role="alert" hidden></p>';
  const terms = '<p class="cbx-fine">By Continuing You Agree to the <a href="/policies" target="_blank" rel="noopener">Terms and Privacy Policy</a>.</p>';

  let signInState = { returnTo: null, after: null, email: '' };
  function signIn(opts = {}) {
    signInState = { returnTo: opts.returnTo ? sameOrigin(opts.returnTo) : null, after: opts.after || null, email: signInState.email || '', age: false };
    emailStep(opts.error);
  }
  function emailStep(error) {
    const back = signInState.returnTo || here();
    const ticked = !!local.get(AGE_TICK_KEY);
    const buttons = providers().filter(p => PROVIDER_BUTTONS[p]).map(p => {
      const [cls, logo, label] = PROVIDER_BUTTONS[p];
      return '<a class="cbx-provider ' + cls + '" data-cbx="provider" href="/auth/' + p + '?return_to=' + encodeURIComponent(back) + '">' + logo + '<span>' + label + '</span></a>';
    }).join('');
    open('Sign In',
      head('Collector Account', 'Sign In to Cardbit', 'Open Packs, Keep Your Pulls and Buy Cardbits. New Here? Signing In Creates Your Account.') +
      '<label class="cbx-check"><input type="checkbox" data-cbx-age' + (ticked ? ' checked' : '') + '><span>I’m 18 or Older and Agree to the <a href="/policies" target="_blank" rel="noopener">Terms and Privacy Policy</a>.</span></label>' +
      (buttons ? '<div class="cbx-providers">' + buttons + '</div><div class="cbx-or"><span>or</span></div>' : '') +
      '<form class="cbx-form" data-cbx-form="send" novalidate><label for="cbx-email">Email</label>' +
      '<input id="cbx-email" name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" required value="' + esc(signInState.email) + '"' + (buttons ? '' : ' data-cbx-focus') + '>' +
      errorLine + '<button type="submit" class="cb-primary cbx-wide">Email Me a Sign-In Code</button></form>',
      'cbx-signin');
    if (error) setError(error);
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
    if (signInState.after) session.set(AFTER_KEY, signInState.after);
    const to = signInState.returnTo;
    busy = false;
    if (to && to !== here()) location.assign(to); else location.reload();
  }

  // ---------- Buy Cardbits ----------
  let buyState = { amount: 10000, custom: false };
  // Custom amounts (Trevor, Dec 4 2026): any whole dollar from $10 to the cap the server sends in <meta name="cb-topup-max">
  // (cents). $500 and up gets 5% bonus, rounded down, same as the $500 package. The server checks all of it again.
  const TOPUP_MIN = 1000, BONUS_FROM = 50000;
  const TOPUP_MAX = Number(document.querySelector('meta[name="cb-topup-max"]')?.content) || 200000;
  const bonusFor = bits => bits >= BONUS_FROM ? Math.floor(bits * .05) : 0;
  const validCustom = bits => Number.isInteger(bits) && bits % 100 === 0 && bits >= TOPUP_MIN && bits <= TOPUP_MAX;
  // opts.need: the shopper is short this many Cardbits for a pack (Dec 4 2026, Trevor: buying a pack without enough
  // Cardbits must open this window, not the full-page checkout, which only takes the four package amounts and showed
  // "Choose a Cardbits package."). Preselects the smallest package that covers it.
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
  const appPay = path => { try { window.webkit.messageHandlers.cardbit.postMessage({ type: 'pay', path }); return true; } catch { return false; } };
  async function buy(amount, opts = {}) {
    if (signedIn() === false) { signIn({ after: 'buy:' + (amount || '') }); return; }
    if (IN_APP) {
      const need = Math.ceil(Number(opts.need) || 0);
      const q = new URLSearchParams({ cb_buy: String(Number(amount) || '') });
      if (need > 0) q.set('cb_need', String(need));
      if (appPay('/cardbits?' + q)) return;
    }
    if (await needsAge()) { agePrompt(() => buy(amount, opts)); return; }
    const need = Math.ceil(Number(opts.need) || 0);
    if (need > 0) {
      const fit = PACKAGES.find(p => p.bits + p.bonus >= need);
      buyState = fit ? { amount: fit.bits, custom: false } : { amount: Math.min(TOPUP_MAX, Math.max(TOPUP_MIN, Math.ceil(need / 100) * 100)), custom: true };
    } else if (PACKAGES.some(p => p.bits === Number(amount))) buyState = { amount: Number(amount), custom: false };
    else if (validCustom(Number(amount))) buyState = { amount: Number(amount), custom: true };
    try { window.CardbitPay?.preload(); } catch {} // fetch Stripe.js while they pick an amount
    const billing = local.get(BILLING_KEY) || {};
    const bal = balance();
    const tiles = PACKAGES.map(p =>
      '<label class="cbx-pack' + (p.bonus ? ' cbx-pack-bonus' : '') + '">' +
      '<input type="radio" name="amount" value="' + p.bits + '"' + (!buyState.custom && p.bits === buyState.amount ? ' checked data-cbx-focus' : '') + '>' +
      (p.bits === 50000 ? '<span class="cbx-flag">Best Value</span>' : '') +
      '<span class="cbx-pack-bits">' + (window.cardbitValueIcon ? '<img alt="" width="20" height="22" src="' + esc(window.cardbitValueIcon) + '">' : '') + num(p.bits + p.bonus) + '</span>' +
      '<span class="cbx-pack-math">' + (p.bonus ? '+' + num(p.bonus) + ' Bonus' : 'Cardbits') + '</span>' +
      '<span class="cbx-pack-price">' + usd(p.cents) + '</span></label>').join('');
    const options = STATES.map(([c, n]) => '<option value="' + c + '"' + (billing.state === c ? ' selected' : '') + '>' + esc(n) + '</option>').join('');
    open('Buy Cardbits',
      head('Cardbits Wallet', 'Buy Cardbits', need > 0 ? 'You Need <b>' + num(need) + ' More Cardbits</b> for This.' + (Number.isFinite(bal) ? ' Your Balance: <b>' + num(bal) + ' Cardbits</b>' : '') : Number.isFinite(bal) ? 'Your Balance: <b>' + num(bal) + ' Cardbits</b>' : 'Use Cardbits to Open Packs and Buy Cards.', false) +
      '<form class="cbx-form" data-cbx-form="buy" novalidate><fieldset class="cbx-packs"><legend class="cbx-sr">Choose an Amount</legend>' + tiles + '</fieldset>' +
      '<div class="cbx-custom' + (buyState.custom ? ' is-on' : '') + '"><label for="cbx-custom">Or Enter an Amount <small>($' + num(TOPUP_MIN / 100) + ' to $' + num(TOPUP_MAX / 100) + ', 5% Bonus From $' + num(BONUS_FROM / 100) + ')</small></label>' +
      '<div class="cbx-custom-in"><span aria-hidden="true">$</span><input id="cbx-custom" name="custom" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="Custom" value="' + (buyState.custom ? buyState.amount / 100 : '') + '"' + (buyState.custom ? ' data-cbx-focus' : '') + '></div></div>' +
      '<div class="cbx-total" data-cbx-total></div>' +
      '<div class="cbx-row"><div><label for="cbx-state">Billing State</label><select id="cbx-state" name="state" autocomplete="billing address-level1" required><option value="">Choose…</option>' + options + '</select></div>' +
      '<div><label for="cbx-zip">Billing ZIP</label><input id="cbx-zip" name="zip" inputmode="numeric" autocomplete="billing postal-code" pattern="[0-9]{5}" maxlength="5" required value="' + esc(billing.zip || '') + '"></div></div>' +
      '<div><label for="cbx-promo">Promo Code <small>(Optional)</small></label><input id="cbx-promo" name="promo" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="32" value="' + esc(savedPromo()) + '"></div>' +
      errorLine + '<button type="submit" class="cb-primary cbx-wide">' + LOCK + '<span>Continue to Payment</span></button></form>' +
      '<p class="cbx-fine">$1 Buys 100 Cardbits. Pay Securely by Card. Cardbits Purchases Are Final Sale. Not Available in HI, ID, NV, UT or WA. <a href="/cardbits">Balance History</a> · <a href="/gift-cards">Give a Gift Card</a></p>',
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
      p = PACKAGES.find(x => x.bits === picked);
      if (!p) { el.innerHTML = ''; buyState = { amount: 0, custom: false }; taxNote(); return; }
      buyState = { amount: p.bits, custom: false };
    }
    el.innerHTML = '<span>You Get <b>' + num(p.bits + p.bonus) + ' Cardbits</b>' + (p.bonus ? ' <small>(' + num(p.bits) + ' + ' + num(p.bonus) + ' Bonus)</small>' : '') + '</span><b>' + usd(p.cents) + '</b>';
    taxNote();
  }
  // Sales tax (Alabama only, Dec 4 2026): the server lists taxed states in <meta name="cb-tax-states">. The exact
  // amount comes from Stripe on the next step and shows as its own line before Pay.
  const TAX_STATES = String(document.querySelector('meta[name="cb-tax-states"]')?.content || '').split(',').filter(Boolean);
  const STATE_NAME = { AL: 'Alabama' };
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
      head('Secure Checkout', 'Pay ' + total, 'You Get <b>' + num(pay.bits) + ' Cardbits</b>.', false) +
      '<button type="button" class="cbx-link cbx-back" data-cbx="buy-back">← Change Amount</button>' + taxLines +
      payMarkup('Pay ' + total) +
      '<p class="cbx-fine">Cardbits Purchases Are Final Sale. See the <a href="/policies" target="_blank" rel="noopener">Policies</a>.</p>',
      'cbx-buy cbx-paying');
    mountPay(pay, { onPaid: () => confirmed(pay) });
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
      if (last.ad) {
        const m = document.createElement('meta');
        m.name = 'cb-ad-event'; m.content = JSON.stringify(last.ad);
        document.head.append(m);
        try { window.CardbitAds?.purchased(); } catch {}
      }
      open('Cardbits Added',
        head('All Set', num(last.bits) + ' Cardbits Added', 'Your Balance Is Now <b>' + num(last.balance) + ' Cardbits</b>.') +
        '<button type="button" class="cb-primary cbx-wide" data-cbx="paid-done" data-cbx-focus>Keep Collecting</button>' +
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
      else if (act === 'buy-back') { e.preventDefault(); if (!busy) buy(buyState.amount); }
      else if (act === 'paid-done') { e.preventDefault(); close(); location.reload(); }
      else if (act === 'claim-later') { e.preventDefault(); close(); }
      else if (act === 'claim-done') { e.preventDefault(); close(); location.assign(t.getAttribute('href') || '/packs'); }
      else if (act === 'provider') {
        if (!ageTicked()) { e.preventDefault(); return; }
        if (signInState.after) session.set(AFTER_KEY, signInState.after);
        t.href = t.getAttribute('href').replace(/&age=1$/, '') + '&age=1';
      }
      return;
    }
    const href = t.tagName === 'A' ? t.getAttribute('href') || '' : '';
    // Header wallet or any Buy Cardbits button: open the Buy Cardbits window.
    if (t.matches('.cb-wallet-link,[data-cb-buy-cardbits]')) { e.preventDefault(); e.stopPropagation(); buy(); return; }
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

  window.CardbitSiteAuth = Object.freeze({ signIn, buy, close, claim: maybeClaim });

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
    const go = () => buy(amount, need > 0 ? { need } : {});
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
    const email = claimable(view.email), sms = claimable(view.sms);
    if (!email && !sms) return;
    local.set(CLAIM_SEEN_KEY + id, Date.now());
    const total = (email ? 200 : 0) + (sms ? 300 : 0);
    open('Claim Your Free Cardbits',
      head('Welcome Rewards', 'Claim ' + num(total) + ' Free Cardbits', 'Enough to Open Your First Pack. Choose Email, Texts, or Both.') +
      '<form class="cbx-form cbx-claim" data-cbx-form="claim" novalidate>' +
      (email ? '<label class="cbx-claim-opt"><input type="checkbox" name="email" data-cbx-focus><span><b>Email News <em>+200</em></b>Email Me Cardbit News and Offers. Sent to ' + esc(view.email.address || 'Your Email') + '.</span></label>' : '') +
      (sms ? '<div class="cbx-claim-opt cbx-claim-sms"><label><input type="checkbox" name="sms"><span><b>Text Alerts <em>+300</em></b>I Agree to Recurring Automated Marketing Texts from Cardbit at This Number.</span></label>' +
        '<label class="cbx-sr" for="cbx-claim-phone">Mobile Number</label><input id="cbx-claim-phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="Mobile Number (555) 555-0123">' +
        '<p class="cbx-fine">' + SMS_LEGAL + '</p></div>' : '') +
      errorLine +
      '<button type="submit" class="cb-primary cbx-wide">Claim My Cardbits</button>' +
      '<button type="button" class="cb-secondary cbx-wide" data-cbx="claim-later">Not Now</button></form>' +
      '<p class="cbx-fine">One Reward per Channel per Account. No Purchase Required. You Keep Earned Cardbits If You Unsubscribe. You Can Also Claim Later Under <a href="/welcome">Welcome Rewards</a>.</p>',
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
    let added = 0, problem = '';
    try {
      if (wantEmail) { const r = await welcomeAsk({ action: 'email', consent: true }); if (r.email?.awardedAt) added += 200; }
      if (wantSms) {
        try { const r = await welcomeAsk({ action: 'sms', consent: true, phone }); if (r.sms?.awardedAt) added += 300; }
        catch (err) { problem = err.message; }
      }
    } catch (err) { problem = err.message; }
    busy = false;
    if (!added) { setBusy(button, false); setError(problem || 'That Didn’t Save. Please Try Again.'); return; }
    open('Cardbits Added',
      head('Welcome to Cardbit', num(added) + ' Cardbits Added', (problem ? esc(problem) + ' ' : '') + 'Pick a Pack and Rip It. Every Card Is Real.') +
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
