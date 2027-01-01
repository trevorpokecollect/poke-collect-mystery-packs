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
  const SPIN_KIT = document.currentScript?.dataset?.spin || ''; // Daily Spin v2 sound kit (Dec 7 2026), loaded on first Free Pack spin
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
    const note = n > 1 ? '<small>' + n + ' × ' + fmt(price) + (max < MAX && n >= max ? (pack && pack.style === 'box' ? ' · Most You Can Buy Now' : ' · Only ' + max + ' Left') : '') + (bal != null && total > bal ? ' · You’ll Add ' + fmt(total - bal) + ' Cardbits First' : '') + '</small>' : '';
    box.querySelector('[data-cbm-total]').innerHTML = '<span>Total</span> ' + bitsHtml(total) + note;
    // The page's Buy Pack button follows the quantity.
    const buy = store()?.querySelector('[data-cb-do="review"][data-action="open"][data-id="' + CSS.escape(id) + '"]');
    if (buy && !/Check Previous Request/i.test(buy.textContent)) {
      // Buy & Open (Dec 5 2026): signed in and short on Cardbits -> the button names the dollars it takes.
      const cover = bal != null && total > bal && total >= DIRECT_BUY_MIN && window.CardbitSiteAuth?.coverFor ? window.CardbitSiteAuth.coverFor(total - bal) : 0;
      const unit = pack && pack.style === 'box' ? 'Box' : 'Pack';
      const label = (n > 1 ? 'Buy ' + n + (unit === 'Box' ? ' Boxes' : ' Packs') : cover ? 'Buy & Open' : 'Buy ' + unit) + (cover ? ' · $' + fmt(cover / 100) : '');
      const txt = [...buy.childNodes].find(x => x.nodeType === 3);
      if (txt) txt.nodeValue = label; else buy.prepend(document.createTextNode(label));
      buy.setAttribute('aria-label', cover ? label.replace(' · ', ' for ') : label + ' for ' + fmt(total) + ' Cardbits');
      // Phone pack page (Dec 11 2026): the price on the button follows the order total; Buy & Open names dollars instead.
      const tot = buy.querySelector('[data-cb-buy-total]');
      if (tot) {
        if (tot.dataset.total !== String(total)) {
          tot.dataset.total = String(total);
          // Pack Sale (Dec 13 2026): the normal price for the same quantity stays struck out beside the sale total.
          const was = Number(tot.dataset.wasUnit) > 0 ? '<s class="cb-buy-was"><span class="cb-sr-only">Normally </span>' + fmt(Number(tot.dataset.wasUnit) * n) + '</s>' : '';
          tot.innerHTML = was + fmt(total) + ' Cardbits';
        }
        tot.hidden = !!cover;
      }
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
    // Phones show the one-line version (Dec 11 2026); the full sentence stays for larger screens and screen readers.
    line.innerHTML = '<b>First Pack Guarantee</b> <span class="cbm-g-long">Your First Pack After Buying Cardbits Is Protected: Cards Worth Less Than the Pack Price? We Add the Difference Back: Up to ' + Number(fp.capBits || 1200).toLocaleString('en-US') + ' Bonus Cardbits.</span><span class="cbm-g-short" aria-hidden="true">Worth Less Than the Pack Price? We Add the Difference Back.</span> <a href="/how-it-works#first-pack">How It Works</a>';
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

  /* ---------- buy ---------- */
  // Trevor, Dec 5 2026: one click. With enough Cardbits the packs are bought and ripped right away (no confirm window,
  // no Rip Later). Short on Cardbits: orders of 1,000 Cardbits or more pay the covering dollars and then rip; smaller
  // orders are paid from Cardbits only (card fees on small charges), so the Buy Cardbits window opens instead.
  const DIRECT_BUY_MIN = 1000;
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
        if (total < DIRECT_BUY_MIN) { window.CardbitSiteAuth.buy(short, { need: short }); return; }
        window.CardbitSiteAuth.buy(short, { need: short, pack: { title, count: n, image: wrapperOf(pack) }, then: async () => {
          try { const next = await window.CardbitStore.state(); if (next) ctx.setState(next); } catch {}
          review(ctx, id);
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
    if (!retry && !note) {
      const pageBtns = [...(store() || document).querySelectorAll('[data-cb-do="review"][data-action="open"][data-id="' + CSS.escape(String(id)) + '"]')];
      const shim = { set disabled(v) { pageBtns.forEach(b => { b.disabled = v; }); }, set textContent(t) { pageBtns.forEach(b => { if (!b.dataset.cbmLabel) b.dataset.cbmLabel = b.textContent; b.textContent = t === 'Processing…' ? 'Opening…' : t; }); } };
      ctx.close?.();
      submit(ctx, pack, n, total, ref, shim).finally(() => pageBtns.forEach(b => { if (b.isConnected && b.dataset.cbmLabel) { b.disabled = false; b.textContent = b.dataset.cbmLabel; delete b.dataset.cbmLabel; } }));
      return;
    }
    ctx.modal('<p class="cb-kicker">' + (retry ? 'Previous Request' : 'Multi-Pack') + '</p><h2>Open ' + n + ' ' + esc(title) + ' Packs?</h2>' +
      (note ? '<p class="cbm-note">' + esc(note) + '</p>' : '') +
      '<p>Each Pack Is Drawn Separately From the Live Pool. All ' + fmt(cards) + ' ' + (cards === 1 ? 'Card' : 'Cards') + ' Will Be Saved to Your Vault. If Any Pack Can’t Be Filled, Nothing Is Charged.</p>' +
      ctx.facts([['Packs', n + ' × ' + fmt(price) + ' Cardbits'], ['Total', fmt(total) + ' Cardbits'], ['Current Balance', fmt(balance) + ' Cardbits'], ['Balance After', fmt(balance - total) + ' Cardbits']]) +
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
    const later = false; // Rip Later removed (Trevor, Dec 5 2026)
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
    return [...new Set(String(raw || '').split('.').map(s => { try { return decodeURIComponent(s); } catch { return ''; } }).filter(Boolean))].slice(0, MAX * 2); // room for Free Packs found on the way (withFreePack)
  }
  // A Free Pack opened in the middle of a back-to-back run (Dec 21 2026, one customer: a Stocking Stuffer Free Pack on
  // pack 3 of 8 left the run, and packs 4 to 8 never played). The Free Pack joins the run as the next pack, so the rest
  // still follow and the summary shows every pull. The route keeps the place, so a refresh or Back does too.
  function withFreePack(path, openingId) {
    const m = /\/rip\/([^/?#]+)(?:\/([^/?#]+))?\/?$/.exec(String(path || ''));
    if (!m || !openingId) return null;
    const ids = parseIds(m[1]), id = String(openingId);
    if (!ids.length || ids.includes(id) || ids.length >= MAX * 2) return null;
    const at = m[2] === 'summary' ? ids.length : Math.max(1, Math.min(ids.length, parseInt(m[2], 10) || 1));
    ids.splice(at, 0, id);
    return 'rip/' + ids.map(encodeURIComponent).join('.') + '/' + (at + 1);
  }
  // Refreshing /rip/ can draw the page before this script or the opening player's script has run (deferred scripts
  // finish by DOMContentLoaded). The page shows a loading line until then, then the packs draw with the real player.
  let scriptsReady = document.readyState === 'complete';
  for (const ev of ['DOMContentLoaded', 'load']) window.addEventListener(ev, () => {
    if (scriptsReady) return;
    scriptsReady = true;
    // A pack page drawn that early has no quantity picker (Dec 22 2026), so draw it once more.
    const noPicker = /^\/packs\/[^/]+\/?$/.test(location.pathname) && !store()?.querySelector('[data-cbm-qty]') && !!store()?.querySelector('[data-cb-do="review"][data-action="open"]');
    if (/^\/rip\//.test(location.pathname) || noPicker) window.CardbitStoreContext?.render?.();
  }, { once: true });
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
    if (!scriptsReady) {
      host.innerHTML = '<div class="cbm-wait" role="status"><b>Loading Your Packs…</b></div>';
      return { destroy };
    }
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
    window.CardbitRevealRewards?.release?.(list.filter(o => !o.sealed).map(o => o.id));
    const st = ctx.state();
    const fresh = id => (st.openings || []).find(o => String(o.id) === String(id)) || null;
    const openings = list.map(o => fresh(o.id) || o);
    const sealed = openings.filter(o => o.sealed);
    // Card Shop price per card (Dec 5 2026), Sell Back offer as the second line and on the Sell buttons.
    const shop = c => { const p = Number(c?.priceBits); if (Number.isSafeInteger(p) && p > 0) return p; const v = Number(c?.buybackBits); return v > 0 ? v : 0; };
    const cards = openings.flatMap(o => (o.cards || []).map(c => ({ ...c, _pack: o.packId })))
      .sort((a, b) => shop(b) - shop(a));
    const packIds = [...new Set(openings.map(o => o.packId))];
    const one = packIds.length === 1 ? (st.packs || []).find(p => String(p.id) === String(packIds[0])) || { id: packIds[0] } : null;
    const name = one ? ctx.packTitle(one) : 'Pack';
    // Boxes hold booster packs, or (Madness Box, Dec 27 2026) singles, slabs and booster packs together.
    const unit = cards.some(c => c.kind === 'sealed' || c.kind === 'slab') ? (cards.every(c => c.kind === 'sealed') ? 'Sealed Items' : 'Items') : 'Cards';
    const value = cards.reduce((s, c) => s + shop(c), 0);
    const xp = openings.reduce((s, o) => s + (Number(o.rewards?.xp) || 0), 0);
    const sparks = openings.reduce((s, o) => s + (Number(o.rewards?.sparks) || 0), 0);
    // Power Surge (Dec 30 2026): the best multiplier in the run (each pack's own is already in its XP and Sparks).
    const surge = Math.max(0, ...openings.map(o => Number(o.rewards?.surge?.x) || 0));
    const stat = (label, v) => '<div><small>' + esc(label) + '</small><b>' + v + '</b></div>';
    const seller = window.CardbitSellBack?.forOpenings ? window.CardbitSellBack.forOpenings(ctx, openings.map(o => o.id)) : null;
    const tile = (c, i) => {
      // Shared product card (Trevor, Nov 30): tier outline, NM/LP tag, name without the repeated number, Sell pinned to the bottom.
      if (ctx.productCard) {
        const color = c.tier && ctx.tierColor ? ctx.tierColor(c.tier) : '';
        return '<div class="sv-tile cbm-tile"' + (color ? ' style="--pc-tier:' + esc(color) + '"' : '') + '>' +
          ctx.productCard(c, { tier: true, value: shop(c) || null, sellBack: Number(c.buybackBits) > 0 ? Number(c.buybackBits) : undefined, valueNote: 'No Offer Right Now', route: 'binder/' + encodeURIComponent(c.id) }) +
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
      '<div class="cbm-stats">' + stat(one?.style === 'box' ? 'Boxes' : 'Packs', fmt(openings.length)) + stat(unit, fmt(cards.length)) + stat('Total Cardbit Value', bitsHtml(value)) +
      (xp ? stat('XP Earned', '+' + fmt(xp)) : '') + (sparks ? stat('Sparks Earned', '+' + fmt(sparks)) : '') + (surge ? stat('Best Power Surge', surge + '×') : '') + '</div>' +
      '<div data-cbm-xmas></div>' +
      '<div data-cbm-poppers></div>' +
      '<div data-cbm-freepacks></div>' +
      '<div data-cbm-presents></div>' +
      (sealed.length ? '<p class="cbm-note">' + sealed.length + ' ' + (sealed.length === 1 ? 'Pack Is' : 'Packs Are') + ' Still Sealed. ' + ctx.link('account/openings', 'Open Them From My Packs', 'cb-textlink') + '</p>' : '') +
      (reversedCount ? '<p class="cbm-note">' + reversedCount + ' ' + (reversedCount === 1 ? 'Pack Was' : 'Packs Were') + ' Reversed by Support and Are Not Shown.</p>' : '') +
      (seller ? '<div class="cbm-sellrow"><button type="button" class="cb-secondary cbm-sellall" data-cbm-sellall></button><p class="cbm-sellnote" role="status" aria-live="polite"></p></div>' : '') +
      '<div class="cbm-grid' + (ctx.productCard ? ' cbm-pgrid' : '') + '">' + cards.map(tile).join('') + '</div>' +
      '<div data-cbm-roundtwo></div>' +
      '<div class="cbm-acts">' + ctx.link('vault', 'View in My Vault', 'cb-primary') +
      (window.CardbitBinders && cards.some(c => c.kind !== 'sealed') ? '<button type="button" class="cb-secondary" data-cbm-binder>Add to Binder</button>' : '') +
      (again ? '<button type="button" class="cb-secondary" data-cbm-again-buy>Buy ' + openings.length + ' More · ' + bitsHtml(openings.length * one.priceBits) + '</button>' : '') +
      ctx.link(one ? 'packs/' + encodeURIComponent(one.id) : 'packs', one ? 'Back to ' + esc(name) : 'Browse Packs', 'cb-secondary') + '</div></section>';
    // Christmas Eve (Dec 24 2026): Golden Tickets and sealed packs these packs won, first.
    window.CardbitXmas?.summary?.(host.querySelector('[data-cbm-xmas]'), openings.map(o => o.id));
    window.CardbitParty?.summary?.(host.querySelector('[data-cbm-poppers]'), openings.map(o => o.id));
    window.CardbitFreePacks?.summary?.(host.querySelector('[data-cbm-freepacks]'), openings.map(o => o.id));
    window.CardbitPresents?.summary?.(host.querySelector('[data-cbm-presents]'), openings.map(o => o.id));
    // Round Two Bonus (Dec 23 2026): one card when the balance can't cover this pack again (cardbit-site-auth.js).
    const r2 = one && window.CardbitSiteAuth?.roundTwoCard?.({ title: name.replace(/ Edition$/, ''), image: wrapperOf(one), priceBits: one.priceBits });
    if (r2) host.querySelector('[data-cbm-roundtwo]').replaceWith(r2);
    fitGrid(host);
    host.querySelectorAll('[data-cbm-inspect]').forEach(b => b.addEventListener('click', () => ctx.go('binder/' + encodeURIComponent(b.dataset.cbmInspect))));
    host.querySelector('[data-cbm-binder]')?.addEventListener('click', () => {
      const ids = cards.filter(c => c.kind !== 'sealed' && (!seller || seller.offer(c).status === 'sellable' || seller.offer(c).status === 'no-offer')).map(c => String(c.id));
      if (ids.length) window.CardbitBinders.add({ ids, label: 'Your ' + ids.length + (ids.length === 1 ? ' Card' : ' Cards') });
    });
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
  // First visit (Dec 24 2026, first-visit.ts): the banner shows three of the packs the free one is picked from.
  const FV = document.documentElement.dataset.fv === '1';
  function packFan(s) {
    if (!FV) return '';
    const can = (s?.packs || []).filter(p => Number(p.remaining) > 0 && Number(p.priceBits) > 0 && p.freeSpin !== false);
    const pick = ['mystery', 'sapphire', 'pixel', 'booster', 'japanese', 'wildcard'].map(k => can.find(p => slugOf(p) === k && wrapperOf(p))).filter(Boolean).slice(0, 3);
    return pick.length < 3 ? '' : '<span class="cbw-fan" aria-hidden="true">' + [1, 0, 2].map(i => '<img alt="" width="96" height="173" src="' + esc(wrapperOf(pick[i])) + '" decoding="async">').join('') + '</span>';
  }
  const CHECK_NOTE = 'It’s One Free Pack per Person, so We Look at Some New Accounts First. We’ll Send a Notification to Your Account When It’s Ready. Everything Else on Cardbit Is Open to You Now.';
  function welcomeBanner() {
    const root = store(), s = liveState();
    let old = root?.querySelector('[data-cbw-pack]');
    const wp = s?.account?.welcomePack;
    // Home and the pack shelf only, so a pack page still opens on the pack itself.
    const shelf = /^\/(packs\/?)?$/.test(location.pathname);
    // Signed out (bug test Dec 6 2026, item 5): visitors never heard about the free pack before signing in.
    // Free Pack Spin earned with a $20+ top-up (Dec 16 2026): its banner comes first, until it's spun.
    const tr = s?.account?.topupSpin?.ready;
    if (root && shelf && tr) {
      const at = tr.eventId + ':' + (Number(tr.left) || 1);
      if (old?.dataset.cbwPack === 'topup' && old.dataset.free === at) return;
      const main = root.querySelector('#cb-stage');
      if (!main) return;
      old?.remove();
      const box = document.createElement('section');
      box.className = 'cbw-pack'; box.setAttribute('data-cbw-pack', 'topup'); box.dataset.free = at; box.setAttribute('aria-label', 'Free Pack');
      box.innerHTML = '<div class="cbw-pack-copy"><p class="cbw-pack-kicker">' + freeKicker(tr) + '</p><h2>' + (Number(tr.left) > 1 ? 'Your ' + Number(tr.left) + ' Free Packs Are Ready' : tr.source === 'grail' ? 'Your Free Grail Pack Is Ready' : 'Your Free Pack Is Ready') + '</h2>' +
        '<p>' + (tr.source === 'grail' ? 'You Found a Grail Ticket. It Opens a Free Grail Pack' + (Number(tr.left) > 1 ? ', and Your Other Free Packs Are Next.' : '.') : tr.source === 'chance' ? 'You Won It With a Pack You Opened. ' + (Number(tr.left) > 1 ? 'Each One Is' : 'It&rsquo;s') + ' Picked at Random From the Packs on Sale.' : tr.source === 'present' ? 'Your Prize Box Held a Free Pack. It&rsquo;s Picked at Random From the Packs on Sale.' : tr.source === 'stocking' ? 'You Found a Free Pack in Your Stocking. It&rsquo;s Picked at Random From the Packs on Sale.' : tr.source === 'popper' ? 'Your Party Popper Held a Free Pack. It&rsquo;s Picked at Random From the Packs on Sale.' : tr.source === 'midnight' ? 'Happy New Year! One Free Pack on Us, Picked at Random From the Packs on Sale.' : 'Thanks for Topping Up. One Free Pack on Us, Picked at Random From the Packs on Sale.') + ' The Cards Go Straight to Your Vault.</p></div>' +
        '<button type="button" class="cb-primary" data-cbw-open="topup">Get My Free Pack</button>';
      main.prepend(box);
      return;
    }
    if (old?.dataset.cbwPack === 'topup') { old.remove(); old = null; }
    const guest = !!window.cardbitWelcomeOn && !!s && !s.account;
    let guestHidden = false; try { guestHidden = !!sessionStorage.getItem('cardbit:free-pack-guest-hidden'); } catch {}
    if (root && shelf && guest && !guestHidden) {
      const main = root.querySelector('#cb-stage');
      if (!main || old) return;
      const box = document.createElement('section');
      const fan = packFan(s);
      box.className = 'cbw-pack' + (fan ? ' has-fan' : ''); box.setAttribute('data-cbw-pack', 'guest'); box.setAttribute('aria-label', 'Free Welcome Pack');
      box.innerHTML = fan + '<div class="cbw-pack-copy"><p class="cbw-pack-kicker">Free Welcome Pack</p><h2>Open a Free Pokémon Pack When You Join</h2>' +
        (fan ? '<p class="cbw-pack-s">Join Our Emails and Text Alerts, Then Spin. No Purchase Needed.</p>' : '') +
        '<p>Create Your Account, Join Cardbit Email News and Text Alerts, Then Spin for One Free Pack on Us. The Cards Go Straight to Your Vault. No Purchase Needed.</p></div>' +
        '<a class="cb-primary" href="/sign-in?return_to=' + encodeURIComponent('/packs?free-pack=1') + '" data-cbw-join>Join and Get My Free Pack</a>' +
        '<button type="button" class="cbw-pack-x" data-cbw-hide aria-label="Hide Free Pack Banner" title="Hide">×</button>';
      main.prepend(box);
      return;
    }
    if (old?.dataset.cbwPack === 'guest' && !guest) old.remove();
    if (!root || !wp || !shelf || hidden()) { old?.remove(); return; }
    const main = root.querySelector('#cb-stage');
    // Free pack check (Dec 28 2026): the pack waits for a quick look by staff, so there is nothing to spin yet.
    if (main && wp.check) {
      if (old?.dataset.cbwPack === 'check') return;
      old?.remove();
      const box = document.createElement('section');
      box.className = 'cbw-pack'; box.setAttribute('data-cbw-pack', 'check'); box.setAttribute('aria-label', 'Free Welcome Pack');
      box.innerHTML = '<div class="cbw-pack-copy"><p class="cbw-pack-kicker">Free Welcome Pack</p><h2>Your Free Pack Is Getting a Quick Check</h2><p>' + CHECK_NOTE + '</p></div>' +
        '<button type="button" class="cbw-pack-x" data-cbw-hide aria-label="Hide Free Pack Banner" title="Hide">×</button>';
      main.prepend(box);
      return;
    }
    if (old?.dataset.cbwPack === 'check') { old.remove(); old = null; }
    if (!main || old) return;
    const box = document.createElement('section');
    const fan = packFan(s);
    box.className = 'cbw-pack' + (fan ? ' has-fan' : ''); box.setAttribute('data-cbw-pack', ''); box.setAttribute('aria-label', 'Free Welcome Pack');
    box.innerHTML = fan + '<div class="cbw-pack-copy"><p class="cbw-pack-kicker">Free Welcome Pack</p><h2>Your Free Pack Is Waiting</h2>' +
      (fan ? '<p class="cbw-pack-s">Join Our Emails and Text Alerts, Then Spin. No Purchase Needed.</p>' : '') +
      '<p>Join Cardbit Email News and Text Alerts, Then Spin for One Free Pack on Us. The Reel Lands on a Random Pack From the Packs on Sale: Usually an Everyday Pack, Now and Then a Premium One Like Gold. The Cards Go Straight to Your Vault.</p>' +
      '<p class="cbw-pack-err" role="status" data-cbw-err></p></div>' +
      '<button type="button" class="cb-primary" data-cbw-open>Spin For My Free Pack</button>' +
      '<button type="button" class="cbw-pack-x" data-cbw-hide aria-label="Hide Free Pack Banner" title="Hide">×</button>';
    main.prepend(box);
  }
  /* ---------- Spin For Your Free Pack (Trevor, Dec 5 2026: "It should be a spinner when someone signs up") ----------
   * A window with a reel of every pack on sale. Spin asks the server FIRST (action "welcome-open": it picks the pack,
   * draws the cards and stores the opening), and the reel then slows onto the pack the server picked. The reel is only
   * a picture of that stored result: closing, refreshing or spinning again can never pick again or give a second pack.
   * It opens by itself once per visit while the account still has its free pack (after any age or claim window), and
   * the banner's button opens it any time. Reduced motion: no spin, the pack just appears. */
  // Every pack with a picture (shell.server.ts PACK_THUMB_IDS). A list kept here fell behind: Sapphire, Pixel and Crown spun and
  // landed on the Mystery Pack's picture until Dec 24 2026.
  const slugOf = p => { const w = String(p?.title || '').trim().split(/\s+/)[0].toLowerCase(); return window.cardbitPackThumbs?.[w] ? w : 'mystery'; };
  const wrapperOf = p => window.cardbitPackThumbs?.[slugOf(p)] || '';
  const TINT = { mystery: '#b67cff', booster: '#5aa8ff', gold: '#ffd36b', japanese: '#ff5a6e', wildcard: '#c6ff4d', grail: '#b58cff', chase: '#ff4d6a', collector: '#3dff9a', emerald: '#1fe06a', bit: '#ffa53d', sapphire: '#4f8dff', pixel: '#ff4fb4', crown: '#ffc94d', vintage: '#e0a052', friday: '#ff7a1a' }; // same as the free pack ad
  const stillMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const laterKey = () => 'cardbit:welcome-spin-later:' + (window.CardbitSiteSession?.id || '');
  const autoKey = () => 'cardbit:welcome-spin-auto:' + (window.CardbitSiteSession?.id || '');
  // The banner's X hides the banner and stops the window opening by itself on this account (Dec 5 2026). The free pack
  // still waits under the account menu (Free Pack) until it's claimed.
  const hideKey = () => 'cardbit:welcome-hidden:' + (window.CardbitSiteSession?.id || '');
  // Saved on the account (server: welcomeHiddenAt), so it holds on every device; the local copy covers the moment before the state reloads.
  const hidden = () => { if (window.cardbitWelcomeRetest) return false; if (liveState()?.account?.welcomePack?.hidden) return true; try { return !!localStorage.getItem(hideKey()); } catch { return false; } };
  let spinDlg = null;
  // Where a waiting Free Pack came from (server: topupSpin.ready.source; none = a top-up).
  const freeKicker = tr => ({ grail: 'Grail Ticket', chance: 'Free Pack Win', present: 'Pick a Prize', stocking: 'Stocking Stuffer', popper: 'Party Popper', midnight: 'Happy New Year' })[tr.source] || 'Top-Up Bonus';

  // Trevor, Dec 8 2026: after winning the free pack his phone stayed zoomed in and he had to pinch out to re-centre the
  // site. If the page is zoomed when the window lands or closes, snap it back: iPhone Safari resets to 1x when the
  // viewport tag briefly caps the zoom, then the cap comes off again so pinch zoom still works.
  function unzoom() {
    const vv = window.visualViewport; if (!vv || !(vv.scale > 1.01)) return;
    const m = document.querySelector('meta[name=viewport]'); if (!m) return;
    const was = m.getAttribute('content') || 'width=device-width, initial-scale=1, viewport-fit=cover';
    m.setAttribute('content', was.replace(/,?\s*maximum-scale=[^,]*/i, '') + ', maximum-scale=1');
    setTimeout(() => { m.setAttribute('content', was); }, 300);
  }
  function closeSpin(go) {
    if (!spinDlg || spinDlg.dataset.busy === '1') return;
    const d = spinDlg; spinDlg = null;
    if (d._raf) cancelAnimationFrame(d._raf);
    if (d._bgRaf) cancelAnimationFrame(d._bgRaf); d._bgRaf = 0;
    try { d._audio?.stopAll(); } catch {}
    try { d._ro?.disconnect(); } catch {}
    try { if (window.turnstile && d._tsId !== undefined) window.turnstile.remove(d._tsId); } catch {}
    if (d.open) d.close();
    d.remove();
    document.documentElement.classList.remove('cbws-lock');
    unzoom();
    if (go && d._url) location.assign(d._url);
    else if (go) window.CardbitStoreContext?.go?.(go);
    else if (d._dirty) window.CardbitStoreContext?.refresh?.();
    // Not Now during an opening: leave the results on screen (a redraw would play the pack again).
    else if (!document.querySelector('.cbd-stage,.cbd-root')) window.CardbitStoreContext?.render?.();
  }

  // Free Pack Spin on a $20+ top-up (Trevor, Dec 16 2026, $5 average): the same window in "topup" mode. The spin was
  // earned by paying, so there is no sign-up step or bot check; the server action is "topup-spin-open".
  // Staff preview of the first visit (/new-buyer-offers, account.welcomePack.sample): nothing is sent, saved or awarded. The reel
  // lands on a Sapphire Pack and Open It plays that pack's Demo Opening.
  const isSample = () => liveState()?.account?.welcomePack?.sample === true;
  const topupReady = s => s?.account?.topupSpin?.ready || null;
  function openSpin(mode) {
    const s = liveState();
    const topup = mode === 'topup';
    if (spinDlg || (topup ? !topupReady(s) : !s?.account?.welcomePack)) return;
    // Only packs the server can land on (freeSpin, Dec 18 2026): no Mystery Boxes or slab packs on the reel.
    // A Grail Ticket always opens its own pack, so that's the only one on its reel.
    const only = topup && topupReady(s).packId;
    const packs = (s.packs || []).filter(p => Number(p.priceBits) > 0 && (only ? p.id === only : Number(p.remaining) > 0 && p.freeSpin !== false));
    if (!packs.length) return;
    const d = spinDlg = document.createElement('dialog');
    d.className = 'cbws' + (FV ? ' cbws-fv' : ''); d.setAttribute('aria-labelledby', 'cbws-title');
    d._packs = packs.slice(); d._mode = topup ? 'topup' : 'welcome';
    if (topup && topupReady(s).source === 'grail') d.dataset.go = 'Open My Grail Pack'; else delete d.dataset.go;
    d.innerHTML = '<canvas class="cbws-bg" aria-hidden="true"></canvas>' +
      '<button type="button" class="cbws-x" data-cbws="close" aria-label="Close">×</button>' +
      '<p class="cbws-kicker">' + (topup ? freeKicker(topupReady(s)) + (Number(topupReady(s).left) > 1 ? ' · ' + Number(topupReady(s).left) + ' Free Packs Left' : '') : 'Free Welcome Pack') + '</p>' +
      '<h2 id="cbws-title" class="cbws-h"><span>' + (topup ? 'Here&rsquo;s Your' : 'Spin For Your') + '</span><b>' + (topup && topupReady(s).source === 'grail' ? 'Free Grail Pack' : 'Free Pack') + '</b></h2>' +
      '<div class="cbws-stage" aria-hidden="true"><div class="cbws-grid"></div><div class="cbws-rays"></div><div class="cbws-win"><div class="cbws-strip"></div></div>' +
      '<div class="cbws-frame"></div><i class="cbws-tri cbws-tri-t"></i><i class="cbws-tri cbws-tri-b"></i><canvas class="cbws-fx"></canvas></div>' +
      '<p class="cbws-name"><span data-cbws-name></span></p>' +
      '<div class="cbws-msg"><p class="cbws-got" role="status" aria-live="polite" data-cbws-got></p>' +
      '<p class="cbws-err" role="alert" data-cbws-err></p></div>' +
      '<div class="cbws-ts" data-cbws-ts></div>' + (topup ? '' : gateHtml(s)) +
      '<div class="cbws-acts"><button type="button" class="cb-primary cbws-spin" data-cbws="spin">' + (topup ? d.dataset.go || 'Get My Free Pack' : 'Spin') + '</button>' +
      '<button type="button" class="cb-secondary cbws-later" data-cbws="later">Not Now</button></div>' +
      (topup && topupReady(s).source === 'grail' ? '<p class="cbws-fine">Your Grail Ticket Opens One Free Grail Pack. Cards Go Straight to Your Vault.</p>' : '') +
      (topup && topupReady(s).source === 'chance' ? '<p class="cbws-fine">You Won This Free Pack With a Pack You Opened. The Pack Is Picked at Random From the Packs on Sale; Premium Packs Like Gold Are Rare. Cards Go Straight to Your Vault.</p>' : '') +
      (topup && topupReady(s).source === 'present' ? '<p class="cbws-fine">Your Prize Box Held a Free Pack. The Pack Is Picked at Random From the Packs on Sale; Premium Packs Like Gold Are Rare. Cards Go Straight to Your Vault.</p>' : '') +
      (topup && topupReady(s).source === 'stocking' ? '<p class="cbws-fine">You Found a Free Pack in Your Stocking. The Pack Is Picked at Random From the Packs on Sale; Premium Packs Like Gold Are Rare. Cards Go Straight to Your Vault.</p>' : '') +
      (topup && /^(popper|midnight)$/.test(topupReady(s).source || '') ? '<p class="cbws-fine">' + (topupReady(s).source === 'popper' ? 'Your Party Popper Held a Free Pack.' : 'Happy New Year From Cardbit.') + ' The Pack Is Picked at Random From the Packs on Sale; Premium Packs Like Gold Are Rare. Cards Go Straight to Your Vault.</p>' : '') +
      (topup && !topupReady(s).source ? '<p class="cbws-fine">' + (/\bevery\b/i.test(topupReady(s).title || '') ? 'One Free Pack for Every $' + esc(Number(topupReady(s).minDollars) || 50) + ' Topped Up During the Event.' : 'One Free Pack per Account for a Top-Up of $' + esc(Number(topupReady(s).minDollars) || 20) + ' or More During the Event.') + ' The Pack Is Picked at Random From the Packs on Sale; Premium Packs Like Gold Are Rare. Cards Go Straight to Your Vault.</p>' : '') +
      (topup ? '' : (FV ? '<p class="cbws-fine cbws-fine-gate">One Free Pack per Person, Picked at Random. Premium Packs Like Gold Are Rare. You Can Unsubscribe Any Time and Keep Your Cards.</p>' : '') + '<p class="cbws-fine">One Free Pack per Person. Needs Cardbit Email News and Text Alerts (You Can Unsubscribe Any Time and Keep Your Cards). The Pack Is Picked at Random From the Packs on Sale; Premium Packs Like Gold Are Rare. Cards Go Straight to Your Vault: Keep, Ship or Sell Back.</p>');
    (store() || document.body).append(d);
    gateMode(d, topup ? { email: false, sms: false } : needsOf(s));
    if (!topup && s.account.welcomePack.check) checkView(d);
    d.addEventListener('cancel', e => { e.preventDefault(); closeSpin(d._done); });
    buildReel(d);
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
    // The reel's stage takes the room left over in the window, so it changes size when the bot check, an error or the
    // "You Got" line appears (Trevor's Dec 5 2026 screenshot: packs and pointers spilled over the headline). Re-measure
    // the reel whenever the stage changes size.
    if (typeof ResizeObserver === 'function') {
      let q = 0;
      d._ro = new ResizeObserver(() => { if (q) return; q = requestAnimationFrame(() => { q = 0; if (d.isConnected) placeReel(d); }); });
      d._ro.observe(d.querySelector('.cbws-win'));
    }
    document.documentElement.classList.add('cbws-lock');
    sky(d); kit(d);
    (d.querySelector('[data-cbws-gate] input') || d.querySelector('[data-cbws=spin]'))?.focus({ preventScroll: true });
    if (!topup && !isSample() && !d.classList.contains('is-check')) botCheck(d);
  }

  /* Trevor, Dec 5 2026 7:25 PM CT: the free pack is locked behind Cardbit email news + text alerts sign-up. The server
   * enforces it ("welcome-open" refuses with welcome_signup); this step collects both consents first, through the same
   * /api/welcome actions and wording as Welcome Rewards (boxes start unchecked; consent is not a condition of purchase). */
  const SMS_LEGAL = 'Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not a condition of purchase. US numbers only. See our <a href="/policies#sms-terms" target="_blank" rel="noopener">Text Message Terms</a> and <a href="/policies#privacy-policy" target="_blank" rel="noopener">Privacy Policy</a>.';
  const needsOf = s => { const n = s?.account?.welcomePack?.needs || {}; return { email: !!n.email, sms: !!n.sms }; };
  function gateHtml(s) {
    const n = needsOf(s);
    if (!n.email && !n.sms) return '';
    return '<form class="cbws-gate" data-cbws-gate novalidate><p class="cbws-gate-h">Join Cardbit News to Unlock Your Spin</p>' +
      (n.email ? '<label class="cbws-opt"><input type="checkbox" name="email"><span><b>Email News</b>Email Me Cardbit News and Offers' + (s?.account?.email ? '. Sent to ' + esc(s.account.email) : '') + '.</span></label>' : '') +
      (n.sms ? '<div class="cbws-opt cbws-opt-sms"><label><input type="checkbox" name="sms"><span><b>Text Alerts</b>I Agree to Recurring Automated Marketing Texts from Cardbit at This Number.</span></label>' +
        '<label class="cbws-sr" for="cbws-phone">Mobile Number</label><input id="cbws-phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="Mobile Number (555) 555-0123">' +
        '<p class="cbws-legal">' + SMS_LEGAL + '</p></div>' : '') +
      '</form>';
  }
  function gateMode(d, n) {
    const on = n.email || n.sms, btn = d.querySelector('[data-cbws=spin]');
    d.classList.toggle('is-gate', on);
    if (btn) btn.textContent = on ? (n.email && n.sms ? 'Join & Unlock My Spin' : 'Unlock My Spin') : d.dataset.go || 'Spin';
    if (!on) d.querySelector('[data-cbws-gate]')?.remove();
  }
  /** The window while a free pack waits for its check: what happens next, and one button to close. */
  function checkView(d) {
    d.classList.add('is-check');
    const h = d.querySelector('#cbws-title'); if (h) h.innerHTML = '<span>Your Free Pack Is</span><b>Getting a Quick Check</b>';
    const got = d.querySelector('[data-cbws-got]'); if (got) got.textContent = CHECK_NOTE;
    const err = d.querySelector('[data-cbws-err]'); if (err) err.textContent = '';
    d.querySelectorAll('.cbws-fine,[data-cbws-gate],[data-cbws-ts]').forEach(x => x.remove());
    const btn = d.querySelector('[data-cbws=spin]'), later = d.querySelector('[data-cbws=later]');
    if (btn) { btn.textContent = 'Got It'; btn.dataset.cbws = 'later'; }
    if (later && later !== btn) later.hidden = true;
  }
  async function welcomePost(payload) {
    let res, data;
    try { res = await fetch('/api/welcome', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) }); }
    catch { throw new Error('Cardbit Could Not Be Reached. Check Your Connection and Try Again.'); }
    try { data = await res.json(); } catch { data = {}; }
    if (!res.ok || data.error) throw new Error(data.error || 'That Didn’t Save. Please Try Again.');
    return data;
  }
  async function unlock(d) {
    const f = d.querySelector('[data-cbws-gate]'), err = d.querySelector('[data-cbws-err]'), btn = d.querySelector('[data-cbws=spin]');
    if (!f || d.dataset.busy === '1') return;
    const em = f.querySelector('[name=email]'), sm = f.querySelector('[name=sms]'), ph = f.querySelector('[name=phone]');
    const phone = String(ph?.value || '').trim();
    err.textContent = '';
    if (em && !em.checked) { err.textContent = 'Check the Email News Box to Unlock Your Spin.'; em.focus(); return; }
    if (sm && !sm.checked) { err.textContent = 'Check the Text Alerts Box to Unlock Your Spin.'; sm.focus(); return; }
    if (sm && !phone) { err.textContent = 'Enter Your Mobile Number for Text Alerts.'; ph.focus(); return; }
    d.dataset.busy = '1'; btn.disabled = true; const label = btn.textContent; btn.textContent = 'Saving…';
    let added = 0;
    const post = isSample() ? async () => ({}) : welcomePost;
    try {
      if (em) { const r = await post({ action: 'email', consent: true }); if (/^\d+ Cardbits/.test(r.message || '')) added += parseInt(r.message, 10); em.closest('.cbws-opt')?.remove(); }
      if (sm) { const r = await post({ action: 'sms', consent: true, phone }); if (/^\d+ Cardbits/.test(r.message || '')) added += parseInt(r.message, 10); }
    } catch (x) {
      d.dataset.busy = '0'; btn.disabled = false; btn.textContent = label; err.textContent = x.message; return;
    }
    d.dataset.busy = '0'; btn.disabled = false;
    const s = liveState(); if (s?.account?.welcomePack) s.account.welcomePack.needs = { email: false, sms: false };
    gateMode(d, { email: false, sms: false });
    const got = d.querySelector('[data-cbws-got]');
    if (got) got.innerHTML = added ? 'You’re In! <b>+' + added.toLocaleString('en-US') + ' Bonus Cardbits</b> Added. Now Spin!' : 'You’re In! Now Spin!';
    requestAnimationFrame(() => placeReel(d));
    btn.focus({ preventScroll: true });
    d._dirty = true; // balance changed: refresh the page state when the window closes (a refresh now would redraw under it)
  }

  // Cloudflare Turnstile bot check (server: SITE_TURNSTILE_*). Usually invisible; it asks for a click only when unsure.
  let tsLoad = null;
  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!tsLoad) tsLoad = new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; sc.async = true;
      sc.onload = () => res(window.turnstile); sc.onerror = () => { tsLoad = null; rej(Error('turnstile')); };
      document.head.append(sc);
    });
    return tsLoad;
  }
  // Dec 6 2026 support email: a founder saw "Finish the Quick Check Over the Packs" with no check in sight and was stuck.
  // The check is invisible unless Cloudflare wants a tap, so when no token arrives the window now swaps to the always
  // visible checkbox and waits for it, and a check that errors (content blocker, VPN, strict privacy) says so plainly.
  function botCheck(d, visible) {
    const key = window.cardbitTurnstileKey; if (!key) return;
    d._ts = null; d._tsErr = '';
    loadTurnstile().then(ts => {
      if (!d.isConnected) return;
      const box = d.querySelector('[data-cbws-ts]');
      if (d._tsId !== undefined) { try { ts.remove(d._tsId); } catch {} d._tsId = undefined; box.innerHTML = ''; }
      d._tsVisible = !!visible;
      d._tsId = ts.render(box, {
        sitekey: key, action: 'welcome-spin', appearance: visible ? 'always' : 'interaction-only', theme: 'dark',
        callback: t => { d._ts = t; d._tsErr = ''; }, 'expired-callback': () => { d._ts = null; },
        'error-callback': c => { d._ts = null; d._tsErr = String(c || 'error').slice(0, 12); },
      });
    }).catch(() => { d._tsErr = 'load'; const e = d.querySelector('[data-cbws-err]'); if (e) e.textContent = 'The Security Check Didn’t Load. Turn Off Any Content Blocker or VPN, Then Reopen This Window.'; });
  }
  async function botToken(d, ms = 8000) {
    if (!window.cardbitTurnstileKey) return undefined;
    for (let i = 0; i < ms / 100 && !d._ts && d.isConnected; i++) await new Promise(r => setTimeout(r, 100));
    return d._ts || null;
  }
  function botReset(d) { d._ts = null; try { if (window.turnstile && d._tsId !== undefined) window.turnstile.reset(d._tsId); } catch {} }

  /* Spin overhaul (Trevor, Dec 7 2026: "the sound effect is bad ... and the background effects"). The window gets the
   * same Nebula Vault sky + glass floor as the pack opening (CardbitStage.backdrop), tinted to the pack in the frame and
   * speeding up with the reel, plus the Daily Spin sound kit (ticks per pack, rushing air, a riser timed to the stop,
   * a landing hit). The server still picks the pack; none of this changes what is awarded. */
  let kitLoad = null;
  function kit(d) {
    if (!SPIN_KIT) return Promise.resolve(null);
    if (!kitLoad) kitLoad = window.CardbitSpin ? Promise.resolve(window.CardbitSpin) : new Promise(res => {
      const sc = document.createElement('script'); sc.src = SPIN_KIT; sc.async = true;
      sc.onload = () => res(window.CardbitSpin || null); sc.onerror = () => { kitLoad = null; res(null); };
      document.head.append(sc);
    });
    return kitLoad.then(K => {
      if (K?.makeAudio && d && !d._audio) d._audio = K.makeAudio(() => { try { return (window.CardbitMedia?.soundChoice?.() || localStorage.getItem('cardbit.sound.v1')) !== 'off'; } catch { return true; } });
      return d?._audio || null;
    });
  }
  function sky(d) {
    const cv = d.querySelector('.cbws-bg'), g = cv?.getContext?.('2d');
    if (!g || !window.CardbitStage?.backdrop) return;
    d.classList.add('has-bg');
    const st = {}, lite = LITE, cmix = { r: 0, g: 230, b: 225 };
    const hex = h => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(h || ''); return m ? { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) } : { r: 0, g: 230, b: 225 }; };
    let energy = 0, last = 0;
    const draw = now => {
      d._bgRaf = 0; if (!d.isConnected) return;
      const W = d.clientWidth, H = d.clientHeight, dpr = Math.min(lite ? 1.5 : 2, devicePixelRatio || 1);
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const dt = Math.min(48, now - (last || now)); last = now;
      const win = d.querySelector('.cbws-win'), dr = d.getBoundingClientRect(), wr = win.getBoundingClientRect();
      const cx = W / 2, cy = wr.top - dr.top + wr.height / 2, ph = parseFloat(d.style.getPropertyValue('--cbws-ph')) || wr.height * .6;
      const speed = Math.min(1, Math.abs(d._vel || 0) / 24);
      energy += (speed - energy) * (1 - Math.pow(.9, dt / 16));
      d._burst = (d._burst || 0) * Math.pow(.955, dt / 16);
      // colour eases toward the pack in the frame (or the landed pack)
      const tc = hex(getComputedStyle(d).getPropertyValue('--cbws-c').trim() || d.querySelector('[data-cbws-name]')?.style.color);
      const k = 1 - Math.pow(.92, dt / 16); cmix.r += (tc.r - cmix.r) * k; cmix.g += (tc.g - cmix.g) * k; cmix.b += (tc.b - cmix.b) * k;
      const col = '#' + [cmix.r, cmix.g, cmix.b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      let ok = false;
      try { ok = window.CardbitStage.backdrop(g, now, { Wd: W, Ht: H, cx, cy, platY: Math.min(H - 8, cy + ph / 2 + 10), ratio: .2, color: col, energy: Math.min(1, .25 + energy * .75 + d._burst * .5), burst: d._burst, reduced: stillMotion(), state: st, res: lite ? 700 : 1100 }); } catch { ok = false; }
      if (!ok) { d.classList.remove('has-bg'); g.clearRect(0, 0, W, H); return; }
      // keep the headline, buttons and fine print readable over the bright sky
      const sc = g.createLinearGradient(0, 0, 0, H);
      sc.addColorStop(0, 'rgba(4,8,11,.78)'); const top = Math.min(.9, Math.max(.05, (cy - wr.height / 2) / H - .02)); // the window scrolls, so the reel can be off either end
      sc.addColorStop(top, 'rgba(4,8,11,.15)'); sc.addColorStop(Math.min(.95, Math.max(top, (cy + wr.height / 2) / H)), 'rgba(4,8,11,.2)'); sc.addColorStop(1, 'rgba(4,8,11,.82)');
      g.fillStyle = sc; g.fillRect(0, 0, W, H);
      d._bgRaf = requestAnimationFrame(draw);
    };
    d._bgRaf = requestAnimationFrame(draw);
  }

  // Same reel as the free pack ad: the pack in the frame is big and bright, neighbours shrink, fade and sit lower,
  // and everything motion-blurs with speed. A cyan frame with pointers top and bottom; the pill names the pack in it.
  function buildReel(d) {
    const strip = d.querySelector('.cbws-strip'), packs = d._packs, REP = 9;
    let html = '';
    for (let r = 0; r < REP; r++) for (const p of packs) html += '<div class="cbws-it"><img alt="" src="' + esc(wrapperOf(p)) + '" decoding="async"></div>';
    strip.innerHTML = html;
    d._items = [...strip.children];
    d._pos = packs.length * 2; d._vel = 0;
    placeReel(d);
  }
  const LITE = matchMedia('(pointer:coarse)').matches || /iPhone|iPad|iPod/.test(navigator.userAgent);
  function placeReel(d) {
    const win = d.querySelector('.cbws-win'), W = win.clientWidth, H = win.clientHeight;
    const pw = Math.max(40, Math.min((H - (d.matches('.cbws-fv.is-gate') ? 34 : 84)) / 2.02, W * 0.34)) /* frame + pointers always fit inside the stage */, slot = pw * 1.1, ph = pw * 1.805, N = d._packs.length;
    const blur = Math.min(10, Math.abs(d._vel || 0) * 0.32);
    const M = d._items.length;
    d._items.forEach((it, i) => {
      // The strip is a ring (it repeats every N packs), so the reel never runs off its end, however far it spins.
      let rel = ((i - d._pos) % M + M) % M; if (rel > M / 2) rel -= M;
      const dx = rel * slot;
      if (Math.abs(dx) > W * 0.75) { if (it.style.display !== 'none') it.style.display = 'none'; return; }
      const nd = Math.min(1, Math.abs(dx) / (slot * 2.2));
      const sc = 1.12 - 0.38 * nd, op = 1 - 0.55 * nd, y = nd * 18;
      if (it.style.display) it.style.display = '';
      it.style.width = pw + 'px'; it.style.height = ph + 'px';
      it.style.transform = 'translate3d(' + (W / 2 + dx - pw / 2) + 'px,' + (H / 2 - ph / 2 + y) + 'px,0) scale(' + sc.toFixed(3) + ')';
      it.style.opacity = op.toFixed(3);
      it.style.zIndex = String(100 - Math.round(Math.abs(dx) / slot));
      // Motion blur on desktop only: on iPhone Safari a blur per pack every frame ran the GPU out of memory (Dec 5 2026).
      if (!LITE) it.style.filter = blur > 0.3 ? 'blur(' + blur.toFixed(1) + 'px)' : '';
    });
    const st = d.querySelector('.cbws-stage'); if (st) d.style.setProperty('--cbws-mid', (st.offsetTop + st.offsetHeight / 2) + 'px');
    const f = d.querySelector('.cbws-frame');
    f.style.width = (pw * 1.12 + 24) + 'px'; f.style.height = (ph * 1.12 + 24) + 'px';
    d.style.setProperty('--cbws-ph', (ph * 1.12) + 'px');
    const ri = Math.round(d._pos);
    if (d._tickAt !== undefined && ri !== d._tickAt && d.dataset.busy === '1') d._audio?.tick(Math.min(1, Math.abs(d._vel || 0) / 24));
    d._tickAt = ri;
    const p = d._packs[((ri % N) + N) % N];
    const pill = d.querySelector('[data-cbws-name]');
    if (pill && !d.classList.contains('is-land')) { pill.textContent = String(p?.title || '').replace(/\s+Edition$/i, ''); pill.style.color = TINT[slugOf(p)] || '#00e6e1'; }
  }
  function tint(d, p) { d.style.setProperty('--cbws-c', TINT[slugOf(p)] || '#00e6e1'); }

  async function spin(d) {
    if (d.dataset.busy === '1' || d._done) return;
    if (d.classList.contains('is-gate')) { unlock(d); return; }
    const gotLine = d.querySelector('[data-cbws-got]'); if (gotLine) gotLine.textContent = '';
    const btn = d.querySelector('[data-cbws=spin]'), later = d.querySelector('[data-cbws=later]'), err = d.querySelector('[data-cbws-err]');
    d.dataset.busy = '1'; btn.disabled = true; later.hidden = true; err.textContent = '';
    const au = d._audio; if (au) { au.wake(); au.load(); }
    const topup = d._mode === 'topup';
    btn.textContent = !topup && window.cardbitTurnstileKey && !d._ts ? 'Checking…' : topup ? 'Picking Your Pack…' : 'Spinning…';
    const sample = !topup && isSample();
    let tsToken = topup || sample ? undefined : await botToken(d);
    if (tsToken === null && !d._tsVisible) {
      // No token yet: show the visible checkbox over the packs and keep waiting, so there's always something to tap.
      botCheck(d, true);
      btn.textContent = 'Checking…';
      err.textContent = 'Tap the Security Check Box Over the Packs. Your Spin Starts Right After.';
      tsToken = await botToken(d, 45000);
    }
    if (tsToken === null) {
      d.dataset.busy = '0'; btn.disabled = false; btn.textContent = topup ? d.dataset.go || 'Get My Free Pack' : 'Spin'; later.hidden = false;
      err.textContent = d._tsErr
        ? 'The Security Check Couldn’t Finish on This Browser. Turn Off Any VPN or Content Blocker, or Try Another Browser, Then Spin Again.'
        : 'Tap the Security Check Box Over the Packs, Then Spin Again.';
      // Tell the server (no spin happens without a token) so these show in the logs.
      welcomePost({ action: 'bot-check', code: d._tsErr || 'none' }).catch(() => {});
      return;
    }
    err.textContent = '';
    btn.textContent = topup ? 'Picking Your Pack…' : 'Spinning…';
    d.classList.remove('is-land'); d._hit = false;
    const N = d._packs.length, still = stillMotion();
    // Phase 1: spin at full speed while the server picks (it decides; the reel never does).
    const v = 0.024; // items per ms
    let last = performance.now(), result = null, failure = null, t0 = last;
    const ask = (async () => {
      if (sample) { await new Promise(res => setTimeout(res, 700)); result = { packId: (d._packs.find(p => slugOf(p) === 'sapphire') || d._packs[0]).id, openingId: 'sample' }; return; }
      let req; try { req = crypto.randomUUID(); } catch { req = ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, c => (c ^ (Math.random() * 16) >> (c / 4)).toString(16)); }
      // One free pack per browser (Dec 6 2026): a random id kept in this browser goes with the spin.
      let browser = '';
      try { browser = localStorage.getItem('cardbit:browser-id') || ''; if (!/^[A-Za-z0-9_-]{8,64}$/.test(browser)) { browser = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, ''); localStorage.setItem('cardbit:browser-id', browser); } } catch { browser = ''; }
      const body = topup ? { action: 'topup-spin-open', requestId: req } : { action: 'welcome-open', requestId: req, ...(tsToken ? { turnstile: tsToken } : {}), ...(browser ? { browser } : {}) };
      try { result = await window.CardbitStore.action(body); }
      catch (x) { failure = x; }
    })();
    if (!still) {
      d._audio?.airStart();
      await new Promise(res => {
        const step = now => {
          const dt = Math.min(48, now - last); last = now;
          d._pos += v * dt; d._vel = v * 1000; d._audio?.airSpeed(Math.min(1, (now - t0) / 500));
          if (d._pos > N * 6) d._pos -= N * 3;
          placeReel(d);
          if ((result || failure) && now - t0 > 900) { res(); return; }
          d._raf = requestAnimationFrame(step);
        };
        d._raf = requestAnimationFrame(step);
      });
    }
    await ask;
    if (failure || !result?.openingId) {
      d.dataset.busy = '0'; btn.disabled = false; btn.textContent = topup ? d.dataset.go || 'Get My Free Pack' : 'Spin'; later.hidden = false;
      d._vel = 0; d._pos = Math.round(d._pos); placeReel(d); botReset(d); d._audio?.stopAll();
      const code = failure?.code || failure?.data?.code;
      err.textContent = failure?.message || 'This Could Not Be Opened. Try Again.';
      if (code === 'welcome_check') {
        const wp = liveState()?.account?.welcomePack; if (wp) { wp.check = true; wp.ready = false; }
        checkView(d); requestAnimationFrame(() => placeReel(d)); welcomeBanner();
        d.querySelector('[data-cbws=later]')?.focus({ preventScroll: true });
        return;
      }
      if (code === 'welcome_signup') { // Bug check Dec 5: keep the window open and show the sign-up step instead of closing silently.
        const ls = liveState(), known = needsOf(ls), n = known.email || known.sms ? known : { email: true, sms: true };
        if (ls?.account?.welcomePack) ls.account.welcomePack.needs = n;
        if (!d.querySelector('[data-cbws-gate]')) d.querySelector('.cbws-acts')?.insertAdjacentHTML('beforebegin', gateHtml(ls && ls.account ? ls : { account: { welcomePack: { needs: n } } }));
        gateMode(d, n);
        err.textContent = 'Join Cardbit Email News and Text Alerts to Unlock Your Spin.';
        requestAnimationFrame(() => placeReel(d));
        (d.querySelector('[data-cbws-gate] input') || btn).focus({ preventScroll: true });
        return;
      }
      if (code === 'welcome_used' || code === 'topup_spin_none' || code === 'not_found' || failure?.status === 409 || failure?.status === 404) { btn.textContent = 'Close'; btn.dataset.cbws = 'later'; later.hidden = true; }
      return;
    }
    if (result.state) window.CardbitStoreContext?.setState?.(result.state);
    // The server's pick. Make sure it's on the reel (a pack can appear between renders).
    let k = d._packs.findIndex(p => String(p.id) === String(result.packId));
    const picked = (result.state?.packs || []).find(p => String(p.id) === String(result.packId)) || packOf(result.packId) || d._packs[0];
    if (k < 0) { k = 0; d._packs[0] = picked; const strip = d.querySelector('.cbws-strip'); d._items.forEach((it, i) => { if (i % N === 0) it.querySelector('img').src = wrapperOf(picked); }); void strip; }
    const land = () => {
      d._done = withFreePack(location.pathname, result.openingId) || 'openings/' + encodeURIComponent(result.openingId) + '/reveal';
      if (sample) d._done = d._url = '/new-buyer-offers?show=visit&pack=' + encodeURIComponent(result.packId);
      d.dataset.busy = '0';
      tint(d, picked); d._vel = 0; d._pos = Math.round(d._pos); placeReel(d); d.classList.add('is-land'); requestAnimationFrame(() => placeReel(d));
      const pill = d.querySelector('[data-cbws-name]'); if (pill) { pill.textContent = String(picked?.title || 'Pack').replace(/\s+(?:Pack|Edition)$/i, '') + ' Pack!'; pill.style.color = TINT[slugOf(picked)] || '#00e6e1'; }
      const M = d._items.length, wi = ((Math.round(d._pos) % M) + M) % M; d._items.forEach((it, i) => it.classList.toggle('is-win', i === wi));
      if (!d._hit) hit(d);
      sparks(d);
      const name = String(picked?.title || 'Pack');
      d.querySelector('[data-cbws-got]').innerHTML = 'You Got A <b>' + esc(name) + '</b>!';
      btn.textContent = 'Open It'; btn.disabled = false; btn.dataset.cbws = 'open'; btn.focus({ preventScroll: true });
      d.querySelector('.cbws-x').setAttribute('aria-label', 'Open It');
      unzoom();
    };
    if (still) { d._pos = N * 2 + k; placeReel(d); land(); return; }
    // Phase 2: a long, smooth slow-down from the current speed onto the picked pack (ease-out cubic starts at the
    // reel's speed, so there's no jump), then a small settle past the pack and back, like the ad.
    const from = d._pos, base = Math.floor(from / N) * N + k;
    let to = base; while (to - from < N * 2 || 3 * (to - from) / v < 3800) to += N;
    const D = to - from, T = Math.min(6500, 3 * D / v), SETTLE = 420;
    const s0 = performance.now();
    if (T > 2700) d._audio?.riserEndIn(T / 1000);
    await new Promise(res => {
      const step = now => {
        const el = now - s0, prev = d._pos;
        if (el < T) d._audio?.airSpeed(Math.pow(1 - el / T, 2)); else if (!d._hit) hit(d); // the hit lands as the pack stops, not after the settle
        if (el < T) { const u = el / T; d._pos = from + D * (1 - Math.pow(1 - u, 3)); }
        else { const u = Math.min(1, (el - T) / SETTLE); d._pos = to + Math.sin(u * Math.PI) * 0.06 * (1 - u); }
        d._vel = (d._pos - prev) * 60; placeReel(d);
        if (el < T + SETTLE) d._raf = requestAnimationFrame(step); else { d._pos = to; d._vel = 0; placeReel(d); res(); }
      };
      d._raf = requestAnimationFrame(step);
    });
    land();
  }

  function hit(d) {
    d._hit = true; d._audio?.airStop(.2); d._audio?.land(true); d._burst = 1;
    if (stillMotion()) return;
    const st = d.querySelector('.cbws-stage'); st?.classList.remove('is-hit'); void st?.offsetWidth; st?.classList.add('is-hit');
  }
  function sparks(d) {
    if (stillMotion()) return;
    const cv = d.querySelector('.cbws-fx'), cx = cv?.getContext?.('2d'); if (!cx) return;
    const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = getComputedStyle(d).getPropertyValue('--cbws-c').trim() || '#5ff0f2', parts = [];
    for (let i = 0; i < (LITE ? 90 : 140); i++) { const a = Math.random() * 6.283, sp = 2 + Math.random() * 4.5; parts.push({ x: r.width / 2, y: r.height / 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, l: 1, c: Math.random() < .35 ? '#fff' : (Math.random() < .5 ? c : '#ffd27e'), s: 1.2 + Math.random() * 2.2 }); }
    const t0 = performance.now(), ox = r.width / 2, oy = r.height / 2;
    const draw = () => {
      cx.clearRect(0, 0, r.width, r.height); cx.globalCompositeOperation = 'lighter';
      const e = (performance.now() - t0) / 1000;
      if (e < .45) { const fl = cx.createRadialGradient(ox, oy, 0, ox, oy, r.width * .55); fl.addColorStop(0, 'rgba(255,255,255,' + (.55 * (1 - e / .45)).toFixed(3) + ')'); fl.addColorStop(1, 'rgba(255,255,255,0)'); cx.fillStyle = fl; cx.fillRect(0, 0, r.width, r.height); }
      for (const [d0, sp, w] of [[0, 1, 3], [.12, .8, 2]]) { const u = (e - d0) / .9; if (u <= 0 || u >= 1) continue; cx.globalAlpha = (1 - u) * .9; cx.strokeStyle = c; cx.lineWidth = w * (1 - u) + .5; cx.beginPath(); cx.ellipse(ox, oy, (40 + r.width * .5 * sp) * (1 - Math.pow(1 - u, 3)), (30 + r.height * .45 * sp) * (1 - Math.pow(1 - u, 3)), 0, 0, 6.283); cx.stroke(); }
      cx.globalAlpha = 1;
      for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.x += p.vx; p.y += p.vy; p.vy += .07; p.vx *= .97; p.vy *= .97; p.l -= .018; if (p.l <= 0) { parts.splice(i, 1); continue; } cx.globalAlpha = p.l; cx.fillStyle = p.c; cx.beginPath(); cx.arc(p.x, p.y, p.s, 0, 6.283); cx.fill(); }
      cx.globalAlpha = 1; if ((parts.length || performance.now() - t0 < 1100) && d.isConnected) requestAnimationFrame(draw); else cx.clearRect(0, 0, r.width, r.height);
    };
    requestAnimationFrame(draw);
  }

  document.addEventListener('click', e => {
    const opener = e.target.closest?.('[data-cbw-open]');
    if (opener) { e.preventDefault(); if (opener.closest('.cbb-panel')) document.querySelector('.cbb-panel [data-cbb-close]')?.click(); openSpin(opener.dataset.cbwOpen === 'topup' ? 'topup' : undefined); return; }
    if (e.target.closest?.('a[href="/packs?free-pack=1"]') && liveState()?.account?.welcomePack && !e.metaKey && !e.ctrlKey) {
      e.preventDefault(); e.stopPropagation();
      document.querySelector('.cbb-panel [data-cbb-close]')?.click();
      setTimeout(openSpin, 50); return;
    }
    const join = e.target.closest?.('[data-cbw-join]');
    if (join && window.CardbitSiteAuth?.signIn && !e.metaKey && !e.ctrlKey) { e.preventDefault(); window.CardbitSiteAuth.signIn({ returnTo: '/packs?free-pack=1' }); return; }
    const gx = e.target.closest?.('[data-cbw-pack="guest"] [data-cbw-hide]');
    if (gx) { try { sessionStorage.setItem('cardbit:free-pack-guest-hidden', '1'); } catch {} gx.closest('[data-cbw-pack]')?.remove(); return; }
    if (e.target.closest?.('[data-cbw-hide]')) {
      e.preventDefault();
      try { localStorage.setItem(hideKey(), String(Date.now())); } catch {}
      const wp = liveState()?.account?.welcomePack; if (wp) wp.hidden = true;
      fetch('/api/welcome', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'hide-pack' }) }).catch(() => {});
      const box = document.querySelector('[data-cbw-pack]');
      if (box) { box.innerHTML = '<p class="cbw-pack-gone" role="status">Hidden. Your Free Pack Still Waits in Your Account Menu Under <b>Free Pack</b>.</p>'; setTimeout(() => box.remove(), 5000); }
      return;
    }
    const a = e.target.closest?.('[data-cbws]'); if (!a || !spinDlg) return;
    const k = a.dataset.cbws;
    if (k === 'spin') spin(spinDlg);
    else if (k === 'open') closeSpin(spinDlg._done);
    else if (k === 'later') { try { sessionStorage.setItem(spinDlg._mode === 'topup' ? topupSeenKey() : laterKey(), '1'); } catch {} closeSpin(); }
    else if (k === 'close') { if (!spinDlg._done) { try { sessionStorage.setItem(spinDlg._mode === 'topup' ? topupSeenKey() : laterKey(), '1'); } catch {} } closeSpin(spinDlg._done); }
  });
  window.addEventListener('resize', () => { if (spinDlg && spinDlg.dataset.busy !== '1') placeReel(spinDlg); }, { passive: true });

  // Opens by itself once per visit, after any age or Welcome Rewards window, never over another window or a pack opening.
  let autoTries = 0, autoTimer = 0;
  // Landed to buy (/cardbits?cb_buy=, Dec 6 2026): the Buy sheet opens by itself, so the spin must not pop up over it.
  const buyLanding = /[?&]cb_buy=/.test(location.search);
  function autoSpin() {
    clearTimeout(autoTimer);
    const s = liveState();
    if (!s?.account?.welcomePack || spinDlg) return;
    if (topupReady(s)) { let seen = false; try { seen = !!sessionStorage.getItem(topupSeenKey()); } catch {} if (!seen) return; }
    // Opened from the account menu's Free Pack link (works even after the banner's X).
    if (/[?&]free-pack=1\b/.test(location.search)) { try { history.replaceState(history.state, '', location.pathname + location.hash); } catch {} if (!document.querySelector('dialog[open]')) { openSpin(); return; } }
    if (hidden() || isSample() || s.account.welcomePack.check) return;
    // Draft site test mode: the window comes back on every page load, even after Not Now.
    try { if (!window.cardbitWelcomeRetest && sessionStorage.getItem(laterKey())) return; } catch {}
    // At most once a day per account on this browser, however it was closed (Trevor, Dec 6 2026: it popped up too often
    // when people didn't dismiss it). The banner button and the account menu's Free Pack still open it any time.
    const today = new Date().toDateString();
    try { if (!window.cardbitWelcomeRetest && localStorage.getItem(autoKey()) === today) return; } catch {}
    const busyPage = /^\/(?:welcome|sign-in|checkout|early|opening|openings|rip)(?:[/?#]|$)/.test(location.pathname) || /\/(?:reveal|rip)\b/.test(location.pathname) || document.querySelector('.cbd-stage,.cbd-root');
    if (busyPage || buyLanding) return;
    if (document.querySelector('dialog[open], dialog.cbx')) { if (autoTries++ < 40) autoTimer = setTimeout(autoSpin, 1500); return; }
    try { localStorage.setItem(autoKey(), today); } catch {}
    openSpin();
  }
  // Free Pack Spin (Dec 16 2026): opens by itself once a qualifying top-up is credited (on the next page draw), once per
  // visit per event; Not Now leaves it under the banner on Home and Packs.
  // The count is part of it: a second win after Not Now on the first one opens the window again.
  const topupSeenKey = () => { const r = topupReady(liveState()); return 'cardbit:topup-spin-seen:' + (r?.eventId || '') + ':' + (Number(r?.left) || 1) + ':' + (window.CardbitSiteSession?.id || ''); };
  const laterFree = () => { try { sessionStorage.setItem(topupSeenKey(), '1'); } catch {} };
  let topupTries = 0, topupTimer = 0;
  function autoTopupSpin() {
    clearTimeout(topupTimer);
    const s = liveState();
    if (!topupReady(s) || spinDlg) return;
    try { if (sessionStorage.getItem(topupSeenKey())) return; } catch {}
    const busyPage = /^\/(?:welcome|sign-in|checkout|early|opening|openings|rip)(?:[/?#]|$)/.test(location.pathname) || /\/(?:reveal|rip)\b/.test(location.pathname) || document.querySelector('.cbd-stage,.cbd-root');
    if (busyPage) return;
    // Waits behind any open window (the Cardbits Added window stays up until it's closed, Dec 19 2026), up to 10 minutes.
    if (document.querySelector('dialog[open]')) { if (topupTries++ < 400) topupTimer = setTimeout(autoTopupSpin, 1500); return; }
    try { sessionStorage.setItem(topupSeenKey(), '1'); } catch {}
    openSpin('topup');
  }
  // Dec 19 2026 (customer pennychu: "I topped up and didn't see a popup for free card. Was 50"): nothing re-read the
  // account after a top-up was credited, so the Free Pack only appeared on the next page change. Now a credited top-up
  // drops the saved page state and re-reads the live account at once, which earns the window (above). Mid-opening or with
  // a storefront window open, the live state is swapped in without redrawing under the collector; the next draw shows it.
  document.addEventListener('cardbit:topup-credited', e => {
    try { sessionStorage.removeItem('cbStoreSnap'); } catch {}
    if (e?.detail?.opening) return; // Buy & Open: the paid pack opens now; the Free Pack waits for the next page
    let tries = 0;
    const go = () => {
      const ctx = window.CardbitStoreContext;
      if (!ctx || typeof ctx.refresh !== 'function') return;
      if (ctx.busy?.()) { if (tries++ < 40) setTimeout(go, 500); return; }
      const root = ctx.root?.(), d = ctx.dialog?.();
      if (root?.querySelector('section.cbd, [data-cb-opening], .cb-opening, .cbd-stage, .cbd-root') || d?.open) {
        Promise.resolve(window.CardbitStore?.state?.()).then(b => { if (b) ctx.setState(b); }, () => {});
        return;
      }
      ctx.refresh();
    };
    setTimeout(go, 300);
  });
  const armTopup = () => { if (topupReady(liveState()) && !spinDlg) { topupTries = 0; clearTimeout(topupTimer); topupTimer = setTimeout(autoTopupSpin, 1200); } };
  window.addEventListener('cardbit:storefront-rendered', armTopup);
  let autoArmed = false;
  window.addEventListener('cardbit:storefront-rendered', () => { if (!autoArmed) { autoArmed = true; autoTimer = setTimeout(autoSpin, /[?&]free-pack=1\b/.test(location.search) ? 400 : 3800); } });
  // First visit: drawn with the page itself, so it doesn't push the page down a moment later; and once now, in case the page was
  // drawn before this script ran (the banner was missing altogether then).
  window.addEventListener('cardbit:storefront-rendered', () => { if (FV) welcomeBanner(); else requestAnimationFrame(welcomeBanner); });

  window.CardbitMultiPack = {
    max: MAX,
    _ctx: null,
    picker,
    setQty,
    wants: id => getQty(id) > 1 && maxFor(packOf(id)) >= 2,
    review,
    mount,
    openAllLink,
    withFreePack,
    // The "You Won a Free Pack" window (cardbit-site-store.js): open it now, or leave it on Home and Packs without popping up again.
    openFree: () => openSpin('topup'),
    laterFree,
  };
  if (FV) welcomeBanner();
  // Drawn before this script ran (a saved page draws at once): nothing redraws it, so a waiting Free Pack showed neither its
  // window nor its banner on that page (found Dec 25 2026, half of the quick page changes in a phone test).
  if (topupReady(liveState())) { armTopup(); welcomeBanner(); }
})();
