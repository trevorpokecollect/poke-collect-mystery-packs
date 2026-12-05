/*
 * Cardbit site: multi-pack buying and back-to-back openings (Trevor, Nov 30 2026).
 *
 *   Pack page:  quick 3x / 5x / 10x buttons and a quantity stepper above Buy Pack, with the total in Cardbits.
 *   Confirm:    one dialog shows packs x price, total, balance and balance after, and asks Rip Now or Rip Later.
 *               The server (action "open-many") buys every pack or none: one opening, ledger row and fair draw per pack.
 *   Rip Now:    route rip/<id.id.id>/<n> plays each stored opening back to back: "Next Pack (2 of 5)", Skip All.
 *   Summary:    rip/<ids>/summary lists every pull with instant Sell Back per card and Sell All.
 *   Rip Later:  the packs stay sealed in My Packs, where "Open All N Packs Back to Back" starts the same flow.
 *
 * Everything here replays stored results. Next, Skip All, Back and refresh never ask the server for a new draw;
 * a sealed pack in the list is revealed with the normal "reveal" action, which never awards twice.
 * Demo openings stay single and free (they never come through here).
 */
(() => {
  'use strict';
  const MAX = 20; // same as MAX_PACKS_PER_ORDER on the server (20 Booster packs = 100 cards = the Sell All cap)
  const QUICK = [3, 5, 10];
  const fmt = n => Math.round(Number(n) || 0).toLocaleString('en-US');
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bitsIcon = () => window.cardbitAssets?.['bits-card-emblem.png'] || document.querySelector('script[data-bits]')?.dataset.bits || '';
  const bitsHtml = n => '<span class="cbm-bits">' + (bitsIcon() ? '<img alt="" src="' + esc(bitsIcon()) + '">' : '') + fmt(n) + '<span class="cbm-unit"> Cardbits</span></span>';

  // Chosen quantity per pack. Kept for this tab so a top-up round trip returns to the same quantity.
  const qtyKey = id => 'cardbit:pack-qty:' + id;
  const qtys = new Map();
  function getQty(id) {
    if (qtys.has(String(id))) return qtys.get(String(id));
    let n = 1;
    try { n = Number(sessionStorage.getItem(qtyKey(id))) || 1; } catch {}
    qtys.set(String(id), n);
    return n;
  }
  function setQty(id, n) {
    qtys.set(String(id), n);
    try { n > 1 ? sessionStorage.setItem(qtyKey(id), String(n)) : sessionStorage.removeItem(qtyKey(id)); } catch {}
  }
  const store = () => document.getElementById('cardbit-store');
  const liveState = () => window.CardbitMultiPack._ctx?.state?.() || window.CardbitStoreContext?.state?.() || null;
  const seen = new Map(); // pack rows as the pack page last rendered them (fresh on every storefront render)
  const packOf = id => (liveState()?.packs || []).find(p => String(p.id) === String(id)) || seen.get(String(id)) || null;
  const balanceNow = () => { const s = liveState(); if (s?.account) return Number(s.account.bits) || 0; const v = window.CardbitSiteSession; return v?.signedIn ? Number(v.bits) || 0 : null; };
  const maxFor = pack => Math.max(0, Math.min(MAX, Math.floor(Number(pack?.remaining) || 0)));
  const clampQty = (pack, n) => Math.max(1, Math.min(maxFor(pack) || 1, Math.floor(Number(n) || 1)));

  /* ---------- quantity picker ---------- */
  function picker(pack) {
    seen.set(String(pack.id), pack);
    const max = maxFor(pack);
    if (max < 2) return '';
    const n = clampQty(pack, getQty(pack.id));
    setQty(pack.id, n);
    const quick = QUICK.map(q => '<button type="button" class="cbm-quick" data-cbm-set="' + q + '" aria-pressed="' + (n === q) + '"' + (q > max ? ' disabled title="Only ' + max + ' Left"' : '') + '>' + q + 'x</button>').join('');
    return '<div class="cbm-qty" data-cbm-qty="' + esc(pack.id) + '">' +
      '<div class="cbm-qty-row"><span class="cbm-qty-label" id="cbm-ql-' + esc(pack.id) + '">Quantity</span>' +
      '<div class="cbm-quicks" role="group" aria-label="Quick Quantity">' + quick + '</div>' +
      '<div class="cbm-step" role="group" aria-labelledby="cbm-ql-' + esc(pack.id) + '">' +
      '<button type="button" data-cbm-step="-1" aria-label="One Fewer Pack">−</button>' +
      '<input type="number" inputmode="numeric" min="1" max="' + max + '" value="' + n + '" data-cbm-input aria-label="Number of Packs">' +
      '<button type="button" data-cbm-step="1" aria-label="One More Pack">+</button></div></div>' +
      '<p class="cbm-total" aria-live="polite" data-cbm-total></p></div>';
  }
  function paint(box) {
    const id = box.dataset.cbmQty, pack = packOf(id);
    if (!pack) return;
    const n = clampQty(pack, getQty(id)), max = maxFor(pack), price = Number(pack.priceBits) || 0, total = price * n;
    box.querySelectorAll('[data-cbm-set]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.cbmSet) === n)));
    const input = box.querySelector('[data-cbm-input]');
    if (input && document.activeElement !== input) input.value = String(n);
    box.querySelector('[data-cbm-step="-1"]').disabled = n <= 1;
    box.querySelector('[data-cbm-step="1"]').disabled = n >= max;
    const bal = balanceNow();
    const note = n > 1 ? '<small>' + n + ' × ' + fmt(price) + (max < MAX && n >= max ? ' · Only ' + max + ' Left' : '') + (bal != null && total > bal ? ' · You’ll Add ' + fmt(total - bal) + ' Cardbits First' : '') + '</small>' : '';
    box.querySelector('[data-cbm-total]').innerHTML = '<span>Total</span> ' + bitsHtml(total) + note;
    // The page's Buy Pack button follows the quantity.
    const buy = store()?.querySelector('[data-cb-do="review"][data-action="open"][data-id="' + CSS.escape(id) + '"]');
    if (buy && !/Check Previous Request/i.test(buy.textContent)) {
      // Buy & Open (Dec 5 2026): signed in and short on Cardbits -> the button names the dollars it takes.
      const cover = bal != null && total > bal && window.CardbitSiteAuth?.coverFor ? window.CardbitSiteAuth.coverFor(total - bal) : 0;
      const label = (n > 1 ? 'Buy ' + n + ' Packs' : cover ? 'Buy & Open' : 'Buy Pack') + (cover ? ' · $' + fmt(cover / 100) : '');
      const txt = [...buy.childNodes].find(x => x.nodeType === 3);
      if (txt) txt.nodeValue = label; else buy.prepend(document.createTextNode(label));
      buy.setAttribute('aria-label', cover ? label.replace(' · ', ' for ') : label + ' for ' + fmt(total) + ' Cardbits');
    }
    guaranteeLine(box);
  }
  // First Pack Guarantee line under the total (Dec 5 2026): shown to signed-out visitors and to members whose
  // next pack is still protected (account.firstPack from the store state).
  function guaranteeLine(box) {
    const s = liveState();
    const fp = s?.account ? s.account.firstPack : { capBits: 1200 };
    let line = box.querySelector('[data-cbm-guarantee]');
    if (!fp) { line?.remove(); return; }
    if (!line) { line = document.createElement('p'); line.className = 'cbm-guarantee'; line.setAttribute('data-cbm-guarantee', ''); box.append(line); }
    line.innerHTML = '<b>First Pack Guarantee</b> Your First Pack After Buying Cardbits Is Protected: Cards Worth Less Than the Pack Price? We Add the Difference Back in Bonus Cardbits. <a href="/how-it-works#first-pack">How It Works</a>';
  }
  const paintAll = () => document.querySelectorAll('[data-cbm-qty]').forEach(paint);
  document.addEventListener('click', e => {
    const set = e.target.closest?.('[data-cbm-set],[data-cbm-step]');
    if (!set) return;
    const box = set.closest('[data-cbm-qty]'), pack = box && packOf(box.dataset.cbmQty);
    if (!pack) return;
    const cur = clampQty(pack, getQty(pack.id));
    const next = set.dataset.cbmSet ? (cur === Number(set.dataset.cbmSet) ? 1 : Number(set.dataset.cbmSet)) : cur + Number(set.dataset.cbmStep);
    setQty(pack.id, clampQty(pack, next));
    paint(box);
  });
  document.addEventListener('change', e => {
    if (!e.target.matches?.('[data-cbm-input]')) return;
    const box = e.target.closest('[data-cbm-qty]'), pack = box && packOf(box.dataset.cbmQty);
    if (!pack) return;
    setQty(pack.id, clampQty(pack, e.target.value));
    e.target.value = String(getQty(pack.id));
    paint(box);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches?.('[data-cbm-input]')) { e.preventDefault(); e.target.blur(); e.target.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  window.addEventListener('cardbit:storefront-rendered', () => requestAnimationFrame(paintAll));

  /* ---------- confirm + buy ---------- */
  let busy = false;
  function review(ctx, id, note) {
    window.CardbitMultiPack._ctx = ctx;
    const pack = packOf(id);
    if (!pack) return;
    const n = clampQty(pack, getQty(id));
    if (n < 2) return;
    const price = Number(pack.priceBits) || 0, total = price * n;
    const balance = Number(ctx.state()?.account?.bits) || 0;
    const title = ctx.packTitle(pack);
    if (total > balance) {
      const short = total - balance;
      // Straight to the Buy Cardbits window (Dec 4 2026). The full-page checkout only takes package amounts.
      // Buy & Open (Dec 5 2026): pay for exactly these packs, then this confirm comes back with the Cardbits in place.
      if (window.CardbitSiteAuth?.buy) {
        ctx.close?.();
        window.CardbitSiteAuth.buy(short, { need: short, pack: { title, count: n }, then: async () => {
          try { const next = await window.CardbitStore.state(); if (next) ctx.setState(next); } catch {}
          review(ctx, id, 'Cardbits Added. Confirm Your Packs Below.');
        } });
        return;
      }
      ctx.modal('<p class="cb-kicker">Cardbits Balance</p><h2>Add ' + esc(fmt(short)) + ' Cardbits?</h2><p>' + n + ' ' + esc(title) + ' Packs Cost ' + esc(fmt(total)) + ' Cardbits. Your Balance Is ' + esc(fmt(balance)) + ' Cardbits. Add the Difference, Then Confirm Your Packs.</p>' +
        ctx.facts([['Packs', n + ' × ' + fmt(price) + ' Cardbits'], ['Total', fmt(total) + ' Cardbits'], ['Add Cardbits', '+' + fmt(short) + ' Cardbits']]) +
        '<div data-dialog-error role="status"></div><div class="cb-dialog-actions">' + ctx.btn('cancel', 'Cancel', 'cb-secondary') +
        '<button type="button" class="cb-primary" data-cbm-topup>Add ' + esc(fmt(short)) + ' Cardbits</button></div>');
      ctx.dialog()?.querySelector('[data-cbm-topup]')?.addEventListener('click', () => location.assign(window.CardbitSite.topupURL(short)));
      return;
    }
    const cards = n * (Number(pack.cardsPerPack) || 1);
    const ref = id + ':x' + n;
    const retry = !!ctx.state() && sessionPending(ctx, ref);
    ctx.modal('<p class="cb-kicker">' + (retry ? 'Previous Request' : 'Multi-Pack') + '</p><h2>Open ' + n + ' ' + esc(title) + ' Packs?</h2>' +
      (note ? '<p class="cbm-note">' + esc(note) + '</p>' : '') +
      '<p>Each Pack Is Drawn Separately From the Live Pool. All ' + fmt(cards) + ' ' + (cards === 1 ? 'Card' : 'Cards') + ' Will Be Saved to Your Vault. If Any Pack Can’t Be Filled, Nothing Is Charged.</p>' +
      ctx.facts([['Packs', n + ' × ' + fmt(price) + ' Cardbits'], ['Total', fmt(total) + ' Cardbits'], ['Current Balance', fmt(balance) + ' Cardbits'], ['Balance After', fmt(balance - total) + ' Cardbits']]) +
      '<fieldset class="cbm-when"><legend>When Do You Want to Rip Them?</legend>' +
      '<label><input type="radio" name="cbm-when" value="now" checked><span><b>Rip Now</b><small>Open All ' + n + ' Back to Back</small></span></label>' +
      '<label><input type="radio" name="cbm-when" value="later"><span><b>Rip Later</b><small>Save Them Sealed in My Packs</small></span></label></fieldset>' +
      '<div data-dialog-error role="status"></div><div class="cb-dialog-actions">' + ctx.btn('cancel', 'Cancel', 'cb-secondary') +
      '<button type="button" class="cb-primary" data-cbm-confirm>' + (retry ? 'Check Request' : 'Confirm & Pay ' + esc(fmt(total)) + ' Cardbits') + '</button></div>');
    const dialog = ctx.dialog();
    const button = dialog?.querySelector('[data-cbm-confirm]');
    button?.focus({ preventScroll: true });
    button?.addEventListener('click', () => submit(ctx, pack, n, total, ref, button));
  }
  function sessionPending(ctx, ref) {
    // requestId() creates a reference if none exists, so look for an existing one the same way the storefront does.
    try { return Object.keys(sessionStorage).some(k => k.startsWith('cardbit:pending:v1:') && k.includes('"open-many"') && k.includes(JSON.stringify(ref))); } catch { return false; }
  }
  async function submit(ctx, pack, n, total, ref, button) {
    if (busy || ctx.busy()) return;
    const later = ctx.dialog()?.querySelector('input[name="cbm-when"]:checked')?.value === 'later';
    busy = true; ctx.setBusy(true); button.disabled = true; button.textContent = 'Processing…';
    const req = ctx.requestId('open-many', ref);
    const done = () => { busy = false; ctx.setBusy(false); };
    try {
      const result = await window.CardbitStore.action({ action: 'open-many', id: pack.id, quantity: n, amount: total, openLater: later, requestId: req });
      if (!result?.state || !Array.isArray(result.openingIds)) throw Object.assign(Error('The Server Did Not Confirm This Purchase. Retry to Check the Same Request.'), { code: 'CONNECTION' });
      ctx.requestId('open-many', ref, true);
      ctx.setState(result.state);
      setQty(pack.id, 1);
      done(); ctx.close();
      if (result.sealed) { ctx.go('account/openings'); return; }
      ctx.go('rip/' + result.openingIds.map(encodeURIComponent).join('.'));
    } catch (err) {
      done();
      const code = String(err?.code || '').toLowerCase();
      if (code === 'connection' || code === 'request_failed' || code === 'retry') {
        // Same request reference on retry: if the first try went through, the saved result comes back.
        button.disabled = false; button.textContent = 'Retry';
        ctx.error(err); return;
      }
      ctx.requestId('open-many', ref, true);
      try { ctx.setState(await window.CardbitStore.state()); } catch {}
      if (code === 'short_stock' || code === 'catalog_changed') {
        const live = packOf(pack.id);
        if (live && maxFor(live) >= 2) {
          setQty(pack.id, clampQty(live, n));
          paintAll();
          review(ctx, pack.id, code === 'short_stock' ? 'Fewer Packs Are Left Now. Review the New Quantity and Total.' : 'The Pack Price Changed. Review the New Total.');
          return;
        }
      }
      button.disabled = true;
      button.textContent = 'Not Charged';
      ctx.error(err);
      if (code === 'sold_out') paintAll();
    }
  }

  /* ---------- back-to-back openings ---------- */
  function parseIds(raw) {
    return [...new Set(String(raw || '').split('.').map(s => { try { return decodeURIComponent(s); } catch { return ''; } }).filter(Boolean))].slice(0, MAX);
  }
  function mount(host, ctx, opts) {
    window.CardbitMultiPack._ctx = ctx;
    let player = null, dead = false;
    const destroy = () => { dead = true; try { player?.destroy?.(); } catch {} player = null; };
    const st = ctx.state();
    const ids = parseIds(opts.ids);
    const base = 'rip/' + ids.map(encodeURIComponent).join('.');
    if (!st?.account) { host.innerHTML = ctx.loginForm('Sign In to See Your Packs'); return { destroy }; }
    const all = ids.map(id => (st.openings || []).find(o => String(o.id) === id)).filter(Boolean);
    const list = all.filter(o => !o.reversed);
    if (!list.length) { host.innerHTML = ctx.empty('Packs Unavailable', 'These Packs Belong to a Different Collector or Are No Longer Available.', 'My Packs', 'account/openings', 'pack'); return { destroy }; }
    const total = list.length;
    if (opts.step === 'summary') { summary(host, ctx, list, opts, all.length - list.length); return { destroy }; }
    const i = Math.max(1, Math.min(total, parseInt(opts.step, 10) || 1));
    const o = list[i - 1];
    const next = () => ctx.go(i < total ? base + '/' + (i + 1) : base + '/summary');
    const skipAll = async () => {
      // Reveal any still-sealed packs (the same reveal action as My Packs), then show every pull together.
      const rest = list.slice(i).filter(x => x.sealed);
      if (rest.length) {
        host.querySelectorAll('[data-cbd=skipall],.cbd-skipall').forEach(b => { b.disabled = true; b.textContent = 'Opening…'; });
        try { for (const x of rest) await reveal(ctx, x); }
        catch (err) { if (!dead) { host.querySelectorAll('[data-cbd=skipall],.cbd-skipall').forEach(b => { b.disabled = false; b.textContent = 'Skip All'; }); alertIn(host, err); } return; }
      }
      if (!dead) ctx.go(base + '/summary');
    };
    if (total === 1) { /* nothing to sequence */ }
    if (o.sealed) {
      host.innerHTML = '<div class="cbm-wait" role="status"><b>Opening Pack ' + i + ' of ' + total + '…</b></div>';
      reveal(ctx, o).then(() => { if (!dead) ctx.render(); }).catch(err => {
        if (dead) return;
        host.innerHTML = '<div class="cbm-wait" role="alert"><b>This Pack Could Not Be Opened.</b><p>' + esc(err?.message || 'Try Again.') + '</p><button type="button" class="cb-primary" data-cbm-again>Try Again</button></div>';
        host.querySelector('[data-cbm-again]')?.addEventListener('click', () => ctx.render());
      });
      return { destroy };
    }
    player = opts.play(host, o, {
      finishLabel: i < total ? 'Next Pack (' + (i + 1) + ' of ' + total + ')' : 'See All ' + total + ' Packs',
      onFinish: next,
      sequence: { index: i, total, onSkipAll: skipAll },
    });
    if (!player) next();
    return { destroy };
  }
  async function reveal(ctx, o) {
    const req = ctx.requestId('reveal', o.id);
    const r = await window.CardbitStore.action({ action: 'reveal', id: o.id, requestId: req });
    ctx.requestId('reveal', o.id, true);
    if (r?.state) ctx.setState(r.state);
  }
  function alertIn(host, err) {
    let n = host.querySelector('.cbm-alert');
    if (!n) { n = document.createElement('p'); n.className = 'cbm-alert'; n.setAttribute('role', 'alert'); host.prepend(n); }
    n.textContent = String(err?.message || 'Something Went Wrong. Try Again.');
  }

  /* ---------- combined summary ---------- */
  function summary(host, ctx, list, opts, reversedCount) {
    window.CardbitRevealRewards?.release?.();
    const st = ctx.state();
    const fresh = id => (st.openings || []).find(o => String(o.id) === String(id)) || null;
    const openings = list.map(o => fresh(o.id) || o);
    const sealed = openings.filter(o => o.sealed);
    const cards = openings.flatMap(o => (o.cards || []).map(c => ({ ...c, _pack: o.packId })))
      .sort((a, b) => (Number(b.buybackBits) || 0) - (Number(a.buybackBits) || 0));
    const packIds = [...new Set(openings.map(o => o.packId))];
    const one = packIds.length === 1 ? (st.packs || []).find(p => String(p.id) === String(packIds[0])) || { id: packIds[0] } : null;
    const name = one ? ctx.packTitle(one) : 'Pack';
    const value = cards.reduce((s, c) => s + (Number(c.buybackBits) > 0 ? Number(c.buybackBits) : 0), 0);
    const xp = openings.reduce((s, o) => s + (Number(o.rewards?.xp) || 0), 0);
    const sparks = openings.reduce((s, o) => s + (Number(o.rewards?.sparks) || 0), 0);
    const stat = (label, v) => '<div><small>' + esc(label) + '</small><b>' + v + '</b></div>';
    const seller = window.CardbitSellBack?.forOpenings ? window.CardbitSellBack.forOpenings(ctx, openings.map(o => o.id)) : null;
    const tile = (c, i) => {
      // Shared product card (Trevor, Nov 30): tier outline, NM/LP tag, name without the repeated number, Sell pinned to the bottom.
      if (ctx.productCard) {
        const color = c.tier && ctx.tierColor ? ctx.tierColor(c.tier) : '';
        return '<div class="sv-tile cbm-tile"' + (color ? ' style="--pc-tier:' + esc(color) + '"' : '') + '>' +
          ctx.productCard(c, { tier: true, value: Number(c.buybackBits) > 0 ? Number(c.buybackBits) : null, valueNote: 'No Offer Right Now', route: 'binder/' + encodeURIComponent(c.id) }) +
          (seller ? '<button type="button" class="sv-sell cbm-sell" data-cbm-sell="' + i + '"></button>' : '') + '</div>';
      }
      const meta = [c.set, c.number, c.condition].filter(Boolean).join(' · ');
      return '<div class="cbm-cell"><button type="button" class="cbm-card" data-cbm-inspect="' + esc(c.id) + '">' +
        '<span class="cbm-art"><img alt="" loading="lazy" src="' + esc(ctx.artURL(c)) + '"></span>' +
        '<span class="cbm-info">' + (ctx.tierMarkup(c) || '') + '<b>' + esc(c.name || c.title || 'Card') + '</b><small>' + esc(meta) + '</small>' +
        (Number(c.buybackBits) > 0 ? bitsHtml(c.buybackBits) : '') + '</span></button>' +
        (seller ? '<button type="button" class="cbm-sell" data-cbm-sell="' + i + '"></button>' : '') + '</div>';
    };
    const again = one && one.remaining >= openings.length && openings.length >= 2 && openings.length <= MAX;
    host.innerHTML = '<section class="cbm-summary" aria-labelledby="cbm-sum-h">' +
      '<p class="cb-kicker">Back-to-Back Openings</p><h1 id="cbm-sum-h">Your ' + (openings.length > 1 ? openings.length + ' ' : '') + esc(name) + ' Pulls</h1>' +
      '<div class="cbm-stats">' + stat('Packs', fmt(openings.length)) + stat('Cards', fmt(cards.length)) + stat('Total Cardbit Value', bitsHtml(value)) +
      (xp ? stat('XP Earned', '+' + fmt(xp)) : '') + (sparks ? stat('Sparks Earned', '+' + fmt(sparks)) : '') + '</div>' +
      (sealed.length ? '<p class="cbm-note">' + sealed.length + ' ' + (sealed.length === 1 ? 'Pack Is' : 'Packs Are') + ' Still Sealed. ' + ctx.link('account/openings', 'Open Them From My Packs', 'cb-textlink') + '</p>' : '') +
      (reversedCount ? '<p class="cbm-note">' + reversedCount + ' ' + (reversedCount === 1 ? 'Pack Was' : 'Packs Were') + ' Reversed by Support and Are Not Shown.</p>' : '') +
      (seller ? '<div class="cbm-sellrow"><button type="button" class="cb-secondary cbm-sellall" data-cbm-sellall></button><p class="cbm-sellnote" role="status" aria-live="polite"></p></div>' : '') +
      '<div class="cbm-grid' + (ctx.productCard ? ' cbm-pgrid' : '') + '">' + cards.map(tile).join('') + '</div>' +
      '<div class="cbm-acts">' + ctx.link('vault', 'View in My Vault', 'cb-primary') +
      (again ? '<button type="button" class="cb-secondary" data-cbm-again-buy>Buy ' + openings.length + ' More · ' + bitsHtml(openings.length * one.priceBits) + '</button>' : '') +
      ctx.link(one ? 'packs/' + encodeURIComponent(one.id) : 'packs', one ? 'Back to ' + esc(name) : 'Browse Packs', 'cb-secondary') + '</div></section>';
    fitGrid(host);
    host.querySelectorAll('[data-cbm-inspect]').forEach(b => b.addEventListener('click', () => ctx.go('binder/' + encodeURIComponent(b.dataset.cbmInspect))));
    host.querySelector('[data-cbm-again-buy]')?.addEventListener('click', () => { setQty(one.id, openings.length); ctx.go('packs/' + encodeURIComponent(one.id)); });
    if (!seller) return;
    const icon = bitsIcon() ? '<img alt="" src="' + esc(bitsIcon()) + '">' : '';
    const all = host.querySelector('[data-cbm-sellall]'), note = host.querySelector('.cbm-sellnote');
    const paintSell = msg => {
      if (!host.isConnected) return;
      host.querySelectorAll('[data-cbm-sell]').forEach(btn => {
        const c = cards[Number(btn.dataset.cbmSell)], o = seller.offer(c);
        btn.classList.remove('is-sold', 'is-off');
        if (o.status === 'sellable') { btn.disabled = false; btn.innerHTML = '<span>Sell Back</span> <b>' + icon + fmt(o.amount) + '</b>'; btn.setAttribute('aria-label', 'Sell Back ' + (c.name || 'Card') + ' for ' + fmt(o.amount) + ' Cardbits'); }
        else { btn.disabled = true; btn.classList.add(o.status === 'sold' ? 'is-sold' : 'is-off'); btn.textContent = o.status === 'sold' ? 'Sold Back' : o.status === 'shipping' ? 'Shipping' : o.status === 'no-offer' ? 'No Offer' : 'Unavailable'; btn.removeAttribute('aria-label'); }
      });
      const n = seller.sellableCount(), tot = seller.sellableTotal();
      all.hidden = n < 2;
      all.innerHTML = 'Sell All ' + n + ' <span class="cbm-price">' + icon + fmt(tot) + '</span>';
      all.setAttribute('aria-label', 'Sell All ' + n + ' Cards for ' + fmt(tot) + ' Cardbits');
      if (msg != null) note.textContent = msg;
    };
    seller.onChange(paintSell);
    host.querySelectorAll('[data-cbm-sell]').forEach(btn => btn.addEventListener('click', () => seller.sell(cards[Number(btn.dataset.cbmSell)])));
    all.addEventListener('click', () => seller.sellAll());
    paintSell('');
  }

  // No scrolling when the cards can fit (Trevor, Nov 30): pick the biggest card width (down to 112px) that keeps the
  // summary's buttons on screen under the header. Ten Boosters (50 cards) can't fit, so long lists still scroll.
  function fitGrid(host) {
    const grid = host.querySelector('.cbm-pgrid'), acts = host.querySelector('.cbm-acts');
    if (!grid || !acts) return;
    const bars = () => { let h = 0; document.querySelectorAll('.cb-tabbar,.cb-dockbar').forEach(n => { const r = n.getBoundingClientRect(); if (r.height && getComputedStyle(n).display !== 'none') h = Math.max(h, innerHeight - r.top); }); return Math.min(h, innerHeight / 3); };
    const fits = w => { grid.style.setProperty('--cbm-cw', w + 'px'); return acts.getBoundingClientRect().bottom + scrollY <= innerHeight - bars() - 12; };
    let queued = false;
    const fit = () => {
      queued = false;
      if (!grid.isConnected) { ro.disconnect(); return; }
      const cap = 200; let lo = 112, hi = cap;
      if (fits(hi)) return;
      if (!fits(lo)) return;
      while (hi - lo > 2) { const mid = (lo + hi) >> 1; if (fits(mid)) lo = mid; else hi = mid; }
      fits(lo);
    };
    const later = () => { if (!queued) { queued = true; requestAnimationFrame(fit); } };
    const ro = new ResizeObserver(later); ro.observe(document.documentElement);
    fit(); requestAnimationFrame(later); document.fonts?.ready?.then(later);
  }

  /* ---------- My Packs: Open All sealed ---------- */
  function openAllLink(openings, link) {
    const sealed = (openings || []).filter(o => o.sealed && !o.reversed).slice().reverse(); // oldest first, the order they were bought
    if (sealed.length < 2) return '';
    const take = sealed.slice(0, MAX);
    const label = sealed.length > MAX ? 'Open ' + MAX + ' Packs Back to Back' : 'Open All ' + sealed.length + ' Packs Back to Back';
    return '<div class="cbm-openall">' + link('rip/' + take.map(o => encodeURIComponent(o.id)).join('.'), label, 'cb-secondary') + '</div>';
  }

  /* ---------- Free Welcome Pack (Dec 5 2026, preview; server switch SITE_WELCOME_PACK) ---------- */
  // A banner at the top of the storefront while the signed-in account still has its free pack. The server picks a
  // random pack from the lineup (store action "welcome-open") and it opens like any other pack.
  let welcomeBusy = false;
  function welcomeBanner() {
    const root = store(), s = liveState();
    const old = root?.querySelector('[data-cbw-pack]');
    const wp = s?.account?.welcomePack;
    // Home and the pack shelf only, so a pack page still opens on the pack itself.
    const shelf = /^\/(packs\/?)?$/.test(location.pathname);
    if (!root || !wp || !shelf) { old?.remove(); return; }
    const main = root.querySelector('#cb-stage');
    if (!main || old) return;
    const box = document.createElement('section');
    box.className = 'cbw-pack'; box.setAttribute('data-cbw-pack', ''); box.setAttribute('aria-label', 'Free Welcome Pack');
    box.innerHTML = '<div class="cbw-pack-copy"><p class="cbw-pack-kicker">Free Welcome Pack</p><h2>Your Free Pack Is Waiting</h2>' +
      '<p>Open One Free Pack on Us. We Pick It at Random From the Packs on Sale: Usually an Everyday Pack, Now and Then a Premium One Like Gold. The Cards Are Real and Go Straight to Your Vault.</p>' +
      '<p class="cbw-pack-err" role="status" data-cbw-err></p></div>' +
      '<button type="button" class="cb-primary" data-cbw-open>Open My Free Pack</button>';
    main.prepend(box);
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest?.('[data-cbw-open]');
    if (!b || welcomeBusy) return;
    const ctx = window.CardbitStoreContext;
    welcomeBusy = true; b.disabled = true; b.textContent = 'Opening…';
    const err = b.closest('[data-cbw-pack]')?.querySelector('[data-cbw-err]');
    let req; try { req = crypto.randomUUID(); } catch { req = ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, c => (c ^ (Math.random() * 16) >> (c / 4)).toString(16)); }
    try {
      const r = await window.CardbitStore.action({ action: 'welcome-open', requestId: req });
      if (r?.state) ctx?.setState?.(r.state);
      welcomeBusy = false;
      if (r?.openingId) { ctx?.go?.('openings/' + encodeURIComponent(r.openingId) + '/reveal'); return; }
      ctx?.render?.();
    } catch (x) {
      welcomeBusy = false; b.disabled = false; b.textContent = 'Open My Free Pack';
      if (err) err.textContent = x?.message || 'This Could Not Be Opened. Try Again.';
    }
  });
  window.addEventListener('cardbit:storefront-rendered', () => requestAnimationFrame(welcomeBanner));

  window.CardbitMultiPack = {
    max: MAX,
    _ctx: null,
    picker,
    wants: id => getQty(id) > 1 && maxFor(packOf(id)) >= 2,
    review,
    mount,
    openAllLink,
  };
})();
