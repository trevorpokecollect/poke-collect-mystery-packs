/*
 * Cardbit standalone site: One-step Exchange on Card Shop singles (F8, Trevor Nov 30 2026).
 * Pick vault cards to sell back toward a single and confirm once: the sell-backs (at each card's normal offer) and
 * the purchase (at the normal Card Shop price) happen together or not at all (store action "exchange").
 * Uses the storefront's own dialog helpers (window.CardbitStoreContext) and window.CardbitStore.action.
 */
(function () {
  'use strict';
  if (window.CardbitExchange) return;
  const fmt = n => Math.round(Number(n) || 0).toLocaleString('en-US');
  const MAX = 50;
  let busy = false;

  const ctx = () => window.CardbitStoreContext || null;
  const held = c => (c.state()?.binder || []).filter(x => x.status === 'held');
  const offerOf = (c, card) => { const q = c.cardBuyback(card); return q && q.amount > 0 ? q.amount : 0; };

  function open(single, picked, note) {
    const c = ctx();
    if (!c) return;
    const cards = held(c).map(card => ({ card, offer: offerOf(c, card) })).filter(x => x.offer > 0).sort((a, b) => b.offer - a.offer);
    const balance = Number(c.state()?.account?.bits) || 0;
    const sel = new Set(picked || []);
    for (const id of [...sel]) if (!cards.some(x => String(x.card.id) === id)) sel.delete(id);
    const total = cards.filter(x => sel.has(String(x.card.id))).reduce((s, x) => s + x.offer, 0);
    const net = single.price - total;
    // Locked Cardbits (Dec 6 2026): before the first top-up, half of any Cardbits left over after the single waits.
    const locked = net < 0 && window.CardbitTopupLock?.locked?.() ? Math.floor(-net / 2) : 0;
    const after = balance - net - locked;
    const list = cards.length
      ? '<ul class="cbx-list">' + cards.slice(0, 200).map(x => {
        const id = String(x.card.id);
        return '<li><label><input type="checkbox" data-cbx-pick="' + c.esc(id) + '"' + (sel.has(id) ? ' checked' : '') + '><span class="cbx-name">' + c.esc(x.card.name || x.card.title || 'Card') +
          '<small>' + c.esc([x.card.set, x.card.condition].filter(Boolean).join(' · ')) + '</small></span><span class="cbx-offer">' + fmt(x.offer) + ' Cardbits</span></label></li>';
      }).join('') + '</ul>'
      : '<p class="cbx-empty">No cards in your vault have a Cardbits offer right now.</p>';
    const facts = [['Card Shop Price', fmt(single.price) + ' Cardbits'], ['Sell-Back Credit', fmt(total) + ' Cardbits'],
      [net >= 0 ? 'You Pay' : 'You Get Back', fmt(Math.abs(net)) + ' Cardbits']].concat(locked ? [['Locked Until Your First Top-Up', fmt(locked) + ' Cardbits']] : [], [['Balance After', fmt(after) + ' Cardbits']]);
    const short = after < 0;
    c.modal('<p class="cb-kicker">One-Step Exchange</p><h2>Trade In Toward ' + c.esc(single.name) + '</h2>' +
      '<p>Pick cards from your vault. They sell back at their current offers and this card is bought at its Card Shop price, together in one step. Sold cards return to Cardbit and can’t be shipped.</p>' +
      (note ? '<p class="cbx-note" role="status">' + c.esc(note) + '</p>' : '') + list + c.facts(facts) +
      '<div data-dialog-error role="status">' + (short ? '<p class="cbx-note">Pick more cards or add Cardbits to cover the difference.</p>' : '') + '</div>' +
      '<div class="cb-dialog-actions">' + c.btn('cancel', 'Cancel', 'cb-secondary') +
      '<button type="button" class="cb-primary" data-cbx-confirm' + (!sel.size || short ? ' disabled' : '') + '>' +
      (sel.size ? 'Exchange ' + sel.size + (sel.size === 1 ? ' Card' : ' Cards') + (net > 0 ? ' + ' + fmt(net) + ' Cardbits' : '') : 'Pick Cards to Trade In') + '</button></div>');
    const d = c.dialog();
    if (!d) return;
    d.classList.add('cbx-dialog');
    d.addEventListener('change', e => {
      const t = e.target;
      if (!(t instanceof HTMLInputElement) || !t.matches('[data-cbx-pick]')) return;
      const id = t.dataset.cbxPick;
      if (t.checked) { if (sel.size >= MAX) { t.checked = false; return; } sel.add(id); } else sel.delete(id);
      open(single, [...sel]);
      c.dialog()?.querySelector('[data-cbx-pick="' + CSS.escape(id) + '"]')?.focus({ preventScroll: true });
    });
    const btn = d.querySelector('[data-cbx-confirm]');
    btn?.addEventListener('click', () => submit(single, cards.filter(x => sel.has(String(x.card.id))), total, btn));
  }

  async function submit(single, picks, total, button) {
    const c = ctx();
    if (!c || busy || !picks.length) return;
    busy = true; c.setBusy(true); button.disabled = true; button.textContent = 'Exchanging…';
    const ids = picks.map(x => String(x.card.id));
    const ref = single.id + ':' + ids.slice().sort().join(',');
    const req = c.requestId('exchange', ref);
    try {
      const r = await window.CardbitStore.action({ action: 'exchange', id: single.id, copyIds: ids, amount: total, price: single.price, requestId: req });
      if (!r?.state) throw Object.assign(Error('The Server Did Not Confirm This Exchange. Retry to Check the Same Request.'), { code: 'CONNECTION' });
      c.requestId('exchange', ref, true);
      c.setState(r.state);
      busy = false; c.setBusy(false); c.close();
      c.root()?.querySelectorAll('[data-wallet-balance]').forEach(n => { n.textContent = fmt(r.state?.account?.bits); });
      if (r.copyId) c.go('binder/' + encodeURIComponent(r.copyId)); else c.render();
    } catch (err) {
      busy = false; c.setBusy(false);
      const code = String(err?.code || '').toLowerCase();
      if (code === 'connection' || code === 'request_failed') { button.disabled = false; button.textContent = 'Retry'; c.error(err); return; }
      c.requestId('exchange', ref, true);
      try { c.setState(await window.CardbitStore.state()); } catch (e) { /* keep the old state */ }
      const msg = code === 'catalog_changed' ? 'Prices moved since you looked. Review the new totals and confirm again.'
        : code === 'insufficient_bits' ? 'Pick more cards or add Cardbits to cover the difference.'
        : code === 'sold_out' ? 'This card just sold out.' : String(err?.message || 'This exchange could not be completed.');
      if (code === 'sold_out') { c.close(); c.render(); return; }
      open(single, ids, msg);
    }
  }

  document.addEventListener('click', e => {
    const b = e.target instanceof Element ? e.target.closest('[data-exchange]') : null;
    if (!b || !ctx()) return;
    e.preventDefault();
    open({ id: b.dataset.exchange, price: Number(b.dataset.price) || 0, name: b.dataset.name || 'This Card' }, []);
  });
  window.CardbitExchange = Object.freeze({ open });
})();
