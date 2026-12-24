/*
 * Pay to Ship (Trevor, Dec 23 2026: "it needs to calculate actual postage").
 * Adds a second way to pay on Review Your Shipment: the carrier's live postage by card, Apple Pay or Google Pay.
 * Loaded by cardbit-collector-tools.js only for accounts that have the option (account.payShip).
 *   choices(box, item, hooks)  draws the two choices and asks /api/ship/postage for the live price
 *   resume(payId)              after a bank or wallet page sent the shopper back to /vault?postage=...
 * The server decides everything: the price, what is paid and when the shipment exists (shipping/pay-ship.server.ts).
 */
(function () {
  'use strict';
  if (window.CardbitPostage) return;
  const ctx = window.CardbitStoreContext;
  if (!ctx) return;
  const esc = ctx.esc;
  const usd = c => '$' + (Number(c || 0) / 100).toFixed(2);
  const bits = n => Number(n || 0).toLocaleString('en-US') + ' Cardbits';
  const LOCK = '<svg class="cbpo-lock" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>';
  const emblem = () => document.querySelector('.cb-wallet-link .cb-balance img')?.getAttribute('src') || '/site/assets/cardbit-bits-card-emblem.png';
  const spin = text => '<span class="cbx-spin" aria-hidden="true"></span><span>' + esc(text) + '</span>';

  async function api(body) {
    let r;
    try {
      r = await fetch('/api/ship/postage', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    } catch { throw Object.assign(new Error('Check Your Connection and Try Again.'), { code: 'CONNECTION' }); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'Something Went Wrong. Please Try Again.'), { code: data.code, fields: data.fields });
    return data;
  }

  // "Ground Advantage" arrives in a few days: the carrier's own estimate, never a promise.
  const speed = q => (q.days ? ', About ' + q.days + (q.days === 1 ? ' Day' : ' Days') : '');
  const service = q => [q.carrier, q.service].filter(Boolean).join(' ');

  /** @param item {copyIds, address} @param hooks {feeBits, balance, locked, look, setConfirm(label, enabled), onFree()} */
  function choices(box, item, hooks) {
    const enough = hooks.balance >= hooks.feeBits;
    let pick = enough ? 'bits' : 'postage', quote = null, failed = '', gone = false;
    const alive = () => !gone && box.isConnected;
    const row = (id, icon, title, sub, off) =>
      '<label class="cbpo-choice' + (pick === id ? ' is-on' : '') + (off ? ' is-off' : '') + '"><input type="radio" name="cbpo-pay" value="' + id + '"' + (pick === id ? ' checked' : '') + (off ? ' disabled' : '') + '>' +
      '<span class="cbpo-icon" aria-hidden="true">' + icon + '</span><span class="cbpo-text"><b>' + title + '</b><small>' + sub + '</small></span></label>';
    const card = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2.6"/><path d="M2.5 9.8h19M6 15h4"/></svg>';
    function draw() {
      if (!alive()) return;
      const focus = document.activeElement?.name === 'cbpo-pay';
      box.innerHTML = '<fieldset class="cbpo"><legend>Pay for Shipping</legend>' +
        row('bits', '<img src="' + esc(emblem()) + '" alt="" width="26" height="26">', 'Pay With Cardbits', bits(hooks.feeBits) + (enough ? ' of Your ' : ', You Have ') + Number(hooks.balance).toLocaleString('en-US'), !enough) +
        row('postage', card,
          quote ? 'Pay ' + usd(quote.cents) + ' Postage' : failed ? 'Pay Postage by Card' : 'Pay Live Postage',
          quote ? esc(service(quote)) + esc(speed(quote)) : failed ? esc(failed) : '<span class="cbpo-wait">' + spin('Getting the Carrier’s Price…') + '</span>', Boolean(failed)) +
        '<p class="cbpo-note">' + (pick === 'postage' ? 'This Is the Carrier’s Price for Your Package. Cardbit Adds No Fee.' + (hooks.locked ? ' Postage Isn’t a Top-Up, So It Doesn’t Unlock Your Rewards.' : '') : 'Taken From Your Cardbits When You Confirm.') + '</p></fieldset>';
      if (focus) box.querySelector('input:checked')?.focus({ preventScroll: true });
      if (hooks.look) hooks.setConfirm('Preview Only', false); // staff looking at a shipment that is free: nothing to pay
      else hooks.setConfirm(pick === 'postage' ? 'Continue to Payment' : 'Confirm Shipment', pick === 'bits' ? enough : Boolean(quote));
    }
    box.addEventListener('change', e => { if (e.target.name === 'cbpo-pay') { pick = e.target.value; draw(); } });
    draw();
    api({ op: 'quote', copyIds: item.copyIds, address: item.address, ...(hooks.look ? { look: true } : {}) }).then(q => {
      if (!alive()) return;
      if (q.free) { gone = true; hooks.onFree(); return; }
      quote = q; draw();
    }).catch(e => {
      if (!alive()) return;
      failed = Array.isArray(e.fields) && e.fields.length ? e.fields.join(' ') : e.message;
      if (enough) pick = 'bits';
      draw();
    });
    return { method: () => pick, quote: () => quote, stop: () => { gone = true; } };
  }

  const errorIn = (d, text) => { const el = d.querySelector('[data-cbpo-error]'); if (el) { el.textContent = text || ''; el.hidden = !text; } };

  /** Card form in the same window, then wait for the shipment. */
  async function pay(quote, item, hooks) {
    const started = await api({ op: 'pay', payId: quote.payId });
    const total = usd(started.embedded.cents), n = item.copyIds.length;
    ctx.modal('<button type="button" class="cbx-link cbpo-back" data-cbpo-back>← Back to Review</button><h2>Pay ' + total + ' Postage</h2>' +
      '<p>' + esc(service(quote)) + ' for ' + n + (n === 1 ? ' Card' : ' Cards') + ' to ' + esc(item.address.city) + ', ' + esc(item.address.state) + '.</p>' +
      '<div class="cbx-pay cbpo-pay"><div class="cbx-express" data-cbx-express><div data-cbx-express-el></div><div class="cbx-or"><span>or Pay by Card</span></div></div>' +
      '<div class="cbx-card" data-cbx-card><p class="cbx-loading" data-cbx-loading role="status">' + spin('Loading Secure Card Form…') + '</p></div>' +
      '<p class="cb-error cbpo-error" data-cbpo-error role="alert" hidden></p>' +
      '<button type="button" class="cb-primary cbpo-wide" data-cbx-pay disabled>' + LOCK + '<span>Pay ' + total + '</span></button>' +
      '<p class="cbx-secure">' + LOCK + '<span>Card Details Go Straight to Stripe, Our Payment Processor. If This Shipment Is Canceled, Your Postage Is Refunded.</span></p></div>');
    const d = ctx.dialog(), button = d.querySelector('[data-cbx-pay]');
    d.setAttribute('aria-label', 'Pay for Postage');
    d.querySelector('[data-cbpo-back]').addEventListener('click', () => { if (!ctx.busy()) hooks.onBack(); });
    if (!window.CardbitPay) { errorIn(d, 'The Secure Card Form Could Not Load. Please Refresh and Try Again.'); return; }
    const label = button.innerHTML;
    window.CardbitPay.mount(d, { ...started.embedded, mode: 'payment' }, {
      active: () => ctx.dialog() === d,
      isBusy: () => ctx.busy(),
      setBusy: on => { ctx.setBusy(on); button.disabled = on; button.innerHTML = on ? spin('Processing…') : label; },
      setError: text => errorIn(d, text),
      onPaid: () => confirmed(quote.payId, hooks),
    });
  }

  const say = (title, text) => { ctx.setBusy(false); ctx.modal('<h2>' + esc(title) + '</h2><p>' + esc(text) + '</p><div class="cb-dialog-actions">' + ctx.btn('cancel', 'Close', 'cb-primary') + '</div>'); };

  async function confirmed(payId, hooks) {
    ctx.setBusy(false);
    ctx.modal('<h2>Payment Received</h2><p class="cbx-loading cbpo-loading" role="status">' + spin('Setting Up Your Shipment…') + '</p>');
    for (let i = 0; i < 12; i++) {
      let r = null;
      try { r = await api({ op: 'check', payId }); } catch { /* try again */ }
      if (r?.status === 'shipped') { hooks?.onShipped?.(); ctx.close(); await ctx.refresh(); ctx.go('shipments/' + ctx.enc(r.shipmentId)); return; }
      if (r?.status === 'refunded' || r?.status === 'refunding') {
        await ctx.refresh();
        say('Your Postage Was Refunded', 'Those Cards Couldn’t Be Shipped, So Nothing Was Sent and Your Money Is on Its Way Back to Your Card.');
        return;
      }
      await new Promise(ok => setTimeout(ok, i < 4 ? 900 : 2500));
    }
    say('Payment Received', 'Your Shipment Is Still Being Set Up. It Will Show Under Shipments in a Few Minutes.');
  }

  window.CardbitPostage = Object.freeze({ choices, pay, resume: payId => confirmed(payId, null) });
})();
