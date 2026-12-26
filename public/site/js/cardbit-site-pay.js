/*
 * Cardbit: pay on our own page with Stripe Elements (Checkout Sessions, ui_mode "elements").
 *
 * Used by the Buy Cardbits window (cardbit-site-auth.js) and the Pack Pass page (/pass). Card details are typed
 * into Stripe's own secure fields (iframes from js.stripe.com) and never touch Cardbit. Cardbits and plan perks are
 * still added only by the signed Stripe webhook; this file just collects the payment and reports success.
 *
 *   CardbitPay.mount(root, pay, hooks)
 *     root: element holding [data-cbx-express] > [data-cbx-express-el], [data-cbx-card] (with [data-cbx-loading])
 *           and the Pay button [data-cbx-pay]
 *     pay:  { clientSecret, publishableKey, returnUrl, mode? }  (mode 'setup' saves a card without charging)
 *     hooks: { active(), isBusy(), setBusy(on), setError(text), onPaid() }
 */
(() => {
  'use strict';
  if (window.CardbitPay) return;

  const STRIPE_JS = 'https://js.stripe.com/endive/stripe.js';
  let stripeJs = null;
  function loadStripe() {
    if (window.Stripe) return Promise.resolve(window.Stripe);
    if (!stripeJs) stripeJs = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = STRIPE_JS;
      s.async = true;
      s.onload = () => (window.Stripe ? resolve(window.Stripe) : reject(new Error('stripe')));
      s.onerror = () => { stripeJs = null; s.remove(); reject(new Error('stripe')); };
      document.head.append(s);
    });
    return stripeJs.catch(() => { throw new Error('The Secure Card Form Could Not Load. Check Your Connection and Try Again.'); });
  }

  const appearance = {
    theme: 'night',
    labels: 'above',
    variables: {
      colorPrimary: '#00e6e1',
      colorBackground: '#0d1416',
      colorText: '#f6faf9',
      colorTextSecondary: '#b6c4c5',
      colorTextPlaceholder: '#7d8e91',
      colorDanger: '#ffb3b3',
      colorIcon: '#b6c4c5',
      fontFamily: '"Atkinson Hyperlegible Next", system-ui, sans-serif',
      fontSizeBase: '16px',
      borderRadius: '10px',
      spacingUnit: '4px',
      focusBoxShadow: '0 0 0 2px #00e6e1',
    },
    rules: {
      '.Input': { border: '1px solid #2b383c', boxShadow: 'none' },
      '.Input:focus': { border: '1px solid #00e6e1' },
      '.Label': { fontWeight: '700', color: '#d4e0df' },
      '.Tab': { border: '1px solid #2b383c', backgroundColor: '#0d1416' },
      '.Tab--selected': { borderColor: '#00e6e1' },
    },
  };
  const fonts = [{ cssSrc: 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;700&display=swap' }];
  const checkout = (Stripe, key, clientSecret) => Stripe(key).initCheckoutElementsSdk({ clientSecret, elementsOptions: { appearance, fonts } });
  // Wallet buttons Stripe confirms for this device, stacked: Apple Pay (Safari/iOS), Google Pay (Chrome/Android), Link (Trevor, Dec 6 2026).
  const express = sdk => sdk.createExpressCheckoutElement({
    buttonHeight: 54, buttonType: { applePay: 'plain', googlePay: 'plain' }, buttonTheme: { applePay: 'white', googlePay: 'white' },
    // Never maxRows together with overflow 'never': Stripe then silently never draws the buttons or fires 'ready', so after the sheet went
    // live (Dec 6 1:09 PM CT) until this fix no one saw Apple Pay / Google Pay / Link and everyone waited out WALLET_WAIT_MS (checked live Dec 7 2026).
    layout: { maxColumns: 1, maxRows: 3 },
    paymentMethods: { applePay: 'always', googlePay: 'always', link: 'auto', klarna: 'never', amazonPay: 'never', paypal: 'never' },
  });
  const FAILED = 'Your Payment Didn’t Go Through. Please Try Again.';

  async function mount(root, pay, h) {
    const button = root.querySelector('[data-cbx-pay]');
    const express = root.querySelector('[data-cbx-express]');
    // Hidden until Stripe says this device has a wallet (bug check Dec 6 2026: an empty gap + "or Pay by Card" showed on devices with none).
    if (express) express.hidden = true;
    const loading = () => root.querySelector('[data-cbx-loading]')?.remove();
    let actions = null;
    const fail = text => { if (!h.active()) return; h.setError(text); h.setBusy(false); if (!actions) button.disabled = true; };
    let sdk;
    try {
      sdk = checkout(await loadStripe(), pay.publishableKey, pay.clientSecret);
      const loaded = await sdk.loadActions();
      if (loaded.type !== 'success') throw new Error(loaded.error?.message || 'Checkout Could Not Start. Please Try Again.');
      actions = loaded.actions;
    } catch (e) { loading(); fail(e.message); return; }
    if (!h.active()) return;
    // The session already has return_url: passing returnUrl to confirm() throws. Stripe also requires the
    // page to read the total before confirming.
    const confirm = opts => {
      const session = actions.getSession();
      // Setup mode (saving a new card on Manage Pack Pass) has a $0 total; payments must show a real one.
      if (pay.mode !== 'setup' && !session?.total?.total?.amount) throw new Error('Checkout total unavailable');
      return actions.confirm({ ...opts, redirect: 'if_required' });
    };
    const finish = result => {
      if (result?.type === 'success') { h.onPaid(); return; }
      fail(result?.error?.message || FAILED);
    };
    // Apple Pay / Google Pay / Link buttons, shown only when this device has one ready.
    const exp = sdk.createExpressCheckoutElement({ buttonHeight: 48, buttonTheme: { applePay: 'white', googlePay: 'white' }, layout: { maxColumns: 1, overflow: 'never' }, paymentMethods: { applePay: 'auto', googlePay: 'auto', link: 'auto', klarna: 'never', amazonPay: 'never', paypal: 'never' } });
    exp.on('ready', e => { express.hidden = !(e.availablePaymentMethods && Object.values(e.availablePaymentMethods).some(Boolean)); });
    exp.on('confirm', async event => {
      if (h.isBusy()) return;
      h.setError(''); h.setBusy(true);
      try { finish(await walletDone(exp, await confirm({ expressCheckoutConfirmEvent: event }))); }
      catch (err) { console.error('[CardbitPay]', err); fail(FAILED); }
    });
    exp.mount(root.querySelector('[data-cbx-express-el]'));
    const card = sdk.createPaymentElement({ layout: { type: 'accordion', radios: 'always', spacedAccordionItems: true, defaultCollapsed: false } }); // Stacked rows: nothing gets cut off at 460px or on phones.
    card.on('ready', () => { loading(); button.disabled = false; });
    card.on('loaderror', e => { loading(); actions = null; fail(e.error?.message || 'The Secure Card Form Could Not Load. Please Try Again.'); });
    card.mount(root.querySelector('[data-cbx-card]'));
    button.addEventListener('click', async e => {
      e.preventDefault();
      if (h.isBusy() || !actions) return;
      h.setError(''); h.setBusy(true);
      try { finish(await confirm({})); }
      catch (err) { console.error('[CardbitPay]', err); fail(FAILED); }
    });
  }

  // SITE_FAST_PAY (Trevor, Dec 26 2026: "I just opened checkout and it took a very long time to load"). Past buyers waited for three
  // things in a row: Stripe's script (fetched only after the tap), our server, then Stripe's own start.
  // fetchAhead() downloads the script while they browse, without running it (running it early costs phones more than it saves).
  function fetchAhead() {
    if (window.Stripe || stripeJs || document.querySelector('link[rel=preload][href="' + STRIPE_JS + '"]') || navigator.connection?.saveData) return;
    const l = document.createElement('link');
    l.rel = 'preload'; l.as = 'script'; l.href = STRIPE_JS; l.fetchPriority = 'low';
    document.head.append(l);
  }
  // begin(key, host) starts Stripe and its wallet buttons in `host` while our server is still answering; the next sheet() hands them the
  // client secret (Stripe takes a promise for it). Nothing is charged by it. If it goes wrong, sheet() starts over the usual way.
  let begun = null;
  const drop = b => { b.lost = true; try { b.exp?.unmount?.(); } catch {} try { b.exp?.destroy?.(); } catch {} };
  function begin(key, host) {
    if (begun) drop(begun);
    const b = begun = { key, host };
    const secret = new Promise(r => { b.give = r; });
    b.made = loadStripe().then(Stripe => {
      if (b.lost || !host.isConnected) throw new Error('closed');
      b.sdk = checkout(Stripe, key, secret);
      b.exp = express(b.sdk);
      b.exp.on('loaderror', () => { b.lost = true; });
      b.exp.mount(host);
    });
    b.made.catch(() => {});
  }

  /*
   * Buy Cardbits sheet (Dec 5 2026): Apple Pay / Google Pay first, card form only when the shopper picks Card.
   *   CardbitPay.sheet(root, pay, hooks) -> Promise<controller>
   *     root:  holds [data-cbs-express] (wallet button), [data-cbs-card] (card form) and the card Pay button [data-cbs-pay]
   *     hooks: { active(), isBusy(), setBusy(on), setError(text), onPaid(), onWallets(names[]), checkWallet(billing) -> error|null, onChange(session),
 *              onStep(name, detail) for staff reports: 'tap' (card|wallet), 'cancel' (wallet sheet closed), 'error' (text shown) }
   *     controller: { update(fn) runs fn (a server call that changes the Checkout Session) through runServerUpdate,
   *                   showCard() mounts the card form once, total() }
   * The amount can change while the buttons stay mounted: the server updates the same Checkout Session.
   */
  async function sheet(root, pay, h) {
    const button = root.querySelector('[data-cbs-pay]');
    let actions = null, sdk, exp = null, card = null;
    const step = (name, detail) => { try { h.onStep?.(name, detail); } catch {} };
    const fail = text => { if (!h.active()) return; step('error', text); h.setError(text); h.setBusy(false); };
    const confirm = opts => {
      const session = actions.getSession();
      if (!session?.total?.total?.amount) throw new Error('Checkout total unavailable');
      return actions.confirm({ ...opts, redirect: 'if_required' });
    };
    const finish = result => {
      if (result?.type === 'success') { h.onPaid(); return; }
      fail(result?.error?.message || FAILED);
    };
    // Only for the buttons in use: ones dropped after a failed early start say nothing.
    const listen = mine => {
      const when = (name, fn) => mine.on(name, e => { if (exp === mine) return fn(e); });
      when('ready', e => {
        const a = e.availablePaymentMethods || {};
        h.onWallets(['applePay', 'googlePay', 'link'].filter(k => a[k]));
      });
      when('loaderror', () => h.onWallets([]));
      // While Apple Pay / Google Pay is open the Buy window must step aside and nothing may restart the checkout under it
      // (Trevor, Dec 17 2026, iPhone Chrome: Google Pay's "Complete your payment" screen stuck under the Buy window, page frozen).
      const walletOpen = on => { try { h.onWalletOpen?.(on); } catch {} };
      when('click', event => { walletOpen(true); try { event.resolve(); } catch {} });
      when('cancel', () => { walletOpen(false); step('cancel'); });
      when('confirm', async event => {
        if (!h.active()) { event.paymentFailed?.({ reason: 'fail' }); walletOpen(false); return; }
        if (h.isBusy()) { event.paymentFailed?.({ reason: 'fail' }); walletOpen(false); return; }
        // The wallet's billing address must be in a state we sell to, and match the state the sheet priced (sales tax).
        const problem = h.checkWallet?.(event.billingDetails || null);
        step('tap', 'wallet');
        if (problem) { event.paymentFailed?.({ reason: 'fail' }); walletOpen(false); fail(problem); return; }
        h.setError(''); h.setBusy(true);
        try { const r = await walletDone(exp, await confirm({ expressCheckoutConfirmEvent: event })); walletOpen(false); finish(r); }
        catch (err) { console.error('[CardbitPay]', err); walletOpen(false); fail(FAILED); }
      });
    };
    const load = async () => {
      const loaded = await sdk.loadActions();
      if (loaded.type !== 'success') throw new Error(loaded.error?.message || 'Checkout Could Not Start. Please Try Again.');
      actions = loaded.actions;
    };
    const host = root.querySelector('[data-cbs-express]');
    const early = begun && begun.key === pay.publishableKey && begun.host === host ? begun : null;
    if (early) {
      begun = null;
      // The buttons can be ready any moment once they have the secret, so listen first.
      try {
        await early.made;
        if (early.lost) throw new Error('lost');
        ({ sdk, exp } = early);
        listen(exp); early.give(pay.clientSecret);
        await load();
      }
      catch { exp = null; drop(early); host.innerHTML = ''; }
    }
    try {
      if (!actions) { sdk = checkout(await loadStripe(), pay.publishableKey, pay.clientSecret); await load(); }
    } catch (e) { fail(e.message); h.onWallets([]); return null; }
    if (!h.active()) { if (exp) drop(early); return null; }
    try { sdk.on?.('change', s => { try { h.onChange?.(s); } catch {} }); } catch {}
    if (!exp) { exp = express(sdk); listen(exp); exp.mount(host); }
    button?.addEventListener('click', async e => {
      e.preventDefault();
      // The Pay button outlives a checkout restart (amount crossing $100 changes the 3-D Secure rule, a promo change, etc.):
      // each restart adds another click listener to it. An old listener must do nothing, or it marks the window busy,
      // confirms the dead session, and its error is dropped, leaving "Processing…" forever while the live listener sees
      // busy and never runs (Alec/Fossilad, Dec 16 2026: Cash App worked under $100, "crashed every attempt at 100").
      if (!h.active()) return;
      if (h.isBusy() || !actions || !card) return;
      step('tap', 'card');
      h.setError(''); h.setBusy(true);
      try { finish(await confirm({})); }
      catch (err) { console.error('[CardbitPay]', err); fail(FAILED); }
    });
    return {
      showCard() {
        if (card) return;
        const host = root.querySelector('[data-cbs-card]');
        card = sdk.createPaymentElement({ layout: { type: 'accordion', radios: 'always', spacedAccordionItems: true, defaultCollapsed: false } });
        card.on('ready', () => { host.querySelector('[data-cbx-loading]')?.remove(); if (button) button.disabled = false; });
        card.on('loaderror', e => { host.querySelector('[data-cbx-loading]')?.remove(); card = null; fail(e.error?.message || 'The Secure Card Form Could Not Load. Please Try Again.'); });
        card.mount(host);
      },
      async update(fn) {
        const r = await actions.runServerUpdate(fn);
        if (r?.type === 'error') throw new Error(r.error?.message || 'That Amount Couldn’t Be Set. Please Try Again.');
        return actions.getSession();
      },
      session: () => actions.getSession(),
      // Take Stripe's elements down properly (a wallet screen they opened goes with them) before the Buy window drops them.
      destroy() {
        try { exp.unmount?.(); } catch {} try { exp.destroy?.(); } catch {}
        if (card) { try { card.unmount?.(); } catch {} try { card.destroy?.(); } catch {} card = null; }
      },
    };
  }

  // After a wallet payment succeeds, Stripe still has to close its Link / wallet window. Our next step swaps the
  // Buy window for "Confirming Payment", which removed the wallet button mid-close and left Link's window spinning
  // over the page even though the payment went through (Trevor, Dec 16 2026 1:34 PM CT). Give Stripe a moment,
  // then take the wallet button down properly before the window changes.
  async function walletDone(exp, result) {
    if (result?.type !== 'success') return result;
    await new Promise(r => setTimeout(r, 700));
    try { exp.unmount?.(); exp.destroy?.(); } catch {}
    return result;
  }

  window.CardbitPay = Object.freeze({ mount, sheet, begin, fetchAhead, preload: () => { loadStripe().catch(() => {}); } });
})();
