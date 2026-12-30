/*
 * Cardbit site: My Vault card grid (Trevor, Nov 30 2026).
 *   - Filters (pack or shop, set, condition, language) and sort, 10 cards per page.
 *   - Sell Back on each held card, a checkbox on each card, Sell Selected and Sell All Matching.
 * Selling goes through window.CardbitSellBack (server buyback rules, exact offer, confirmation,
 * reconfirm on a changed offer, one request reference per confirmation).
 * The theme's collector pages call results() from vaultCards() on the site only.
 *   - Track Your Vault in Collectr: a CSV download for Collectr and other trackers (Dec 12 2026). Since Dec 15 2026 the
 *     collector picks My Vault or one of their shipments (waiting to ship, on the way or delivered).
 */
(() => {
  'use strict';
  const PER_PAGE = 10;
  // bonus: only cards with a Sell Back Bonus offer. The bell's "You Have a Special Offer" notice links to /vault?bonus=1.
  const F = { pack: '', set: '', condition: '', language: '', sort: 'newest', bonus: /[?&]bonus=1\b/.test(location.search) };
  const hasBonus = c => Number(c.promoBonusBits) > 0;
  let pageNo = 1;
  let lastKey = '';
  const selected = new Set();
  let note = '';
  let api = null;
  let seller = null;

  const fmt = n => Math.round(Number(n) || 0).toLocaleString('en-US');
  const lang = v => ({ en: 'English', ja: 'Japanese', jp: 'Japanese' })[v] || v || 'Unlisted';
  const offer = c => (seller ? seller.offer(c) : { status: 'off', amount: null });
  const origin = c => {
    if (!c.openingId) return 'shop';
    const o = (api.ctx.state()?.openings || []).find(x => String(x.id) === String(c.openingId));
    return o ? 'pack:' + o.packId : 'pack:';
  };
  const originLabel = key => key === 'shop' ? 'Bought From Cardbit' : api.packTitle({ id: key.slice(5) });
  const at = c => Date.parse(c.acquiredAt || c.at || '') || 0;
  const value = c => Number(c.buybackBits) || 0;
  const SORTS = [['newest', 'Newest First'], ['oldest', 'Oldest First'], ['value-high', 'Cardbits: High to Low'], ['value-low', 'Cardbits: Low to High'], ['name', 'Name A to Z']];

  function apply(cards) {
    const out = cards.filter(c => (!F.pack || origin(c) === F.pack) && (!F.set || c.set === F.set) &&
      (!F.condition || c.condition === F.condition) && (!F.language || lang(c.language) === F.language) && (!F.bonus || hasBonus(c)));
    const by = {
      newest: (a, b) => at(b) - at(a), oldest: (a, b) => at(a) - at(b),
      'value-high': (a, b) => value(b) - value(a), 'value-low': (a, b) => value(a) - value(b),
      name: (a, b) => String(a.name || '').localeCompare(String(b.name || '')),
    }[F.sort] || (() => 0);
    return out.sort(by);
  }

  function select(name, label, options, current) {
    const e = api.esc;
    return '<label class="sv-field"><span>' + e(label) + '</span><select data-sv-filter="' + name + '">' +
      options.map(([v, t]) => '<option value="' + e(v) + '"' + (v === current ? ' selected' : '') + '>' + e(t) + '</option>').join('') + '</select></label>';
  }

  function filterBar(all) {
    const uniq = list => [...new Set(list.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
    const packs = uniq(all.map(origin)).filter(k => k !== 'pack:');
    const active = F.pack || F.set || F.condition || F.language;
    return '<div class="sv-filters" role="group" aria-label="Filter Vault Cards">' +
      select('pack', 'Pack', [['', 'All Packs & Shop'], ...packs.map(k => [k, originLabel(k)])], F.pack) +
      select('set', 'Set', [['', 'All Sets'], ...uniq(all.map(c => c.set)).map(s => [s, s])], F.set) +
      select('condition', 'Condition', [['', 'All Conditions'], ...uniq(all.map(c => c.condition)).map(s => [s, s])], F.condition) +
      select('language', 'Language', [['', 'All Languages'], ...uniq(all.map(c => lang(c.language))).map(s => [s, s])], F.language) +
      select('sort', 'Sort', SORTS, F.sort) +
      (active ? '<button type="button" class="cb-textlink sv-clear" data-sv="clear">Clear Filters</button>' : '') + '</div>';
  }

  // Sealed stacks (Trevor, Dec 9 2026): copies of the same sealed product with the same offer show as one tile with a
  // count. The checkbox picks the whole stack; Sell Back sells one copy, Sell All N sells the stack.
  const stackKey = c => c.kind === 'sealed' ? ['s', c.name, c.set, c.language, c.condition, c.status, offer(c).status, offer(c).amount].join('|') : null;
  function stacked(list) {
    const out = [], at = new Map();
    for (const c of list) {
      const k = stackKey(c);
      if (k && at.has(k)) { at.get(k).stack.push(c); continue; }
      const t = { card: c, stack: [c] };
      if (k) at.set(k, t);
      out.push(t);
    }
    return out;
  }

  function tile(t) {
    const e = api.esc;
    const c = t.card, n = t.stack.length;
    const ids = t.stack.map(x => String(x.id));
    const o = offer(c);
    const can = o.status === 'sellable';
    const name = c.name || 'Card';
    const picked = ids.every(id => selected.has(id));
    const box = can ? '<label class="sv-check" title="Select ' + e(name) + '"><input type="checkbox" data-sv-pick="' + e(ids.join(',')) + '"' +
      (picked ? ' checked' : '') + ' aria-label="Select ' + (n > 1 ? 'All ' + n + ' ' : '') + e(name) + ' for Sell Back"></label>' : '';
    const count = n > 1 ? '<span class="sv-stack" aria-label="' + n + ' Copies">×' + n + '</span>' : '';
    const sellAll = can && n > 1 ? '<button type="button" class="sv-sell sv-sell-all" data-sv="sell-stack" data-ids="' + e(ids.join(',')) + '">Sell All ' + n + ' · <b>' + fmt(o.amount * n) + ' Cardbits</b></button>' : '';
    const promo = can && Number(c.promoBonusBits) > 0 ? ' <i class="sv-bonus">+' + fmt(c.promoBonusBits) + ' Bonus</i>' : '';
    const sell = can
      ? '<button type="button" class="sv-sell" data-sv="sell" data-id="' + e(c.id) + '" aria-label="Sell Back ' + e(name) + ' for ' + fmt(o.amount) + ' Cardbits"><span>Sell Back</span> <b>' + fmt(o.amount) + ' Cardbits</b>' + promo + '</button>'
      : (c.status === 'held' && o.status === 'no-offer' ? '<span class="sv-sell-off">No Cardbits Offer Right Now</span>' : '');
    // Slab value (Trevor, Dec 9 2026): a slab shows what it is worth in Cardbits (its listed price = Poke-Collect's graded value).
    const worth = c.kind === 'slab' && Number(c.priceBits) > 0 ? '<span class="sv-worth">Slab Value <b>' + fmt(c.priceBits) + ' Cardbits</b></span>' : '';
    // Add to Binder (Dec 12 2026): one small button on each held card; filled when the card is already in a binder.
    const inB = binderOf.get(String(c.id));
    const bind = window.CardbitBinders && c.status === 'held' && c.kind !== 'sealed' && n === 1
      ? '<button type="button" class="sv-binder' + (inB ? ' is-in' : '') + '" data-sv="binder" data-id="' + e(c.id) + '" aria-label="' + (inB ? 'In a Binder: ' : 'Add to Binder: ') + e(name) + '"><span aria-hidden="true">' + (inB ? '✓' : '+') + '</span><i aria-hidden="true">Binder</i></button>' : '';
    return '<div class="sv-tile' + (picked ? ' is-picked' : '') + (n > 1 ? ' is-stack' : '') + '">' + box + count + bind + api.tile(c) + worth + sell + sellAll + '</div>';
  }

  // Which shown cards sit in a binder: asked once per page of cards (GET /api/binders?lite=1&ids=...).
  const binderOf = new Map();
  const binderAsked = new Set();
  function askBinders(ids) {
    if (!window.CardbitBinders || !window.CardbitSiteSession?.signedIn) return;
    const want = ids.filter(id => !binderAsked.has(id));
    if (!want.length) return;
    want.forEach(id => binderAsked.add(id));
    fetch('/api/binders?lite=1&ids=' + encodeURIComponent(want.join(',')), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(r => (r.ok ? r.json() : null)).then(d => { if (d) paintBinders(d.inBinder || {}, want); }).catch(() => {});
  }
  function paintBinders(map, ids) {
    for (const id of ids) { if (map[id]) binderOf.set(id, map[id]); else binderOf.delete(id); }
    document.querySelectorAll('[data-vault-results] [data-sv="binder"]').forEach(b => {
      const on = binderOf.has(b.dataset.id); b.classList.toggle('is-in', on); b.firstElementChild.textContent = on ? '✓' : '+';
      b.setAttribute('aria-label', b.getAttribute('aria-label').replace(/^(In a Binder|Add to Binder): /, on ? 'In a Binder: ' : 'Add to Binder: '));
    });
  }

  function pager(pages) {
    if (pages < 2) return '';
    const b = (p, label, extra = '') => '<button type="button" class="sv-page" data-sv="page" data-page="' + p + '" ' + extra + '>' + label + '</button>';
    const nums = [];
    for (let p = 1; p <= pages; p++) {
      if (p === 1 || p === pages || Math.abs(p - pageNo) <= 1) nums.push(b(p, String(p), p === pageNo ? 'aria-current="page"' : 'aria-label="Page ' + p + '"'));
      else if (nums[nums.length - 1] !== '…') nums.push('…');
    }
    return '<nav class="sv-pager" aria-label="Vault Pages">' + b(pageNo - 1, '‹ Previous', pageNo === 1 ? 'disabled' : '') +
      nums.map(n => n === '…' ? '<span class="sv-gap" aria-hidden="true">…</span>' : n).join('') +
      b(pageNo + 1, 'Next ›', pageNo === pages ? 'disabled' : '') + '</nav>';
  }

  function results(a, scope, openingId, scoped, matches) {
    api = a;
    seller = seller || (window.CardbitSellBack ? window.CardbitSellBack.forVault(a.ctx) : null);
    seller?.onChange(msg => {
      note = msg || ''; for (const id of [...selected]) if (offer({ id }).status !== 'sellable') selected.delete(id); a.refresh();
      // The Vault Portfolio panel loads once; a fresh element reloads its value after a sale.
      if (/^Sold Back/.test(msg || '')) { const pf = a.ctx.root()?.querySelector('cardbit-vault-portfolio.sv-portfolio'); if (pf && typeof pf.load === 'function') pf.load(); }
    });
    const key = scope + '|' + openingId;
    if (key !== lastKey) { lastKey = key; pageNo = 1; }
    // Offer over, or every bonus card sold: show every card again.
    if (F.bonus && !(a.ctx.state()?.account?.sellBackBonus && scoped.some(c => hasBonus(c) && offer(c).status === 'sellable'))) F.bonus = false;
    const list = apply(matches);
    const tiles = stacked(list);
    const pages = Math.max(1, Math.ceil(tiles.length / PER_PAGE));
    pageNo = Math.min(Math.max(1, pageNo), pages);
    const shownTiles = tiles.slice((pageNo - 1) * PER_PAGE, pageNo * PER_PAGE);
    const shown = shownTiles.flatMap(t => t.stack);
    for (const id of [...selected]) if (offer({ id }).status !== 'sellable') selected.delete(id);
    const sellableAll = list.filter(c => offer(c).status === 'sellable');
    const sellablePage = shown.filter(c => offer(c).status === 'sellable');
    const pickedTotal = [...selected].reduce((s, id) => s + (offer({ id }).amount || 0), 0);
    const allTotal = sellableAll.reduce((s, c) => s + offer(c).amount, 0);
    const pageAllPicked = sellablePage.length > 0 && sellablePage.every(c => selected.has(String(c.id)));
    // Export to Collectr (Dec 12 2026): Trevor missed the old closed bar, then asked for it at the bottom. A visible row
    // under the cards (above Vault Portfolio) with an Export to Collectr button that opens the panel in place.
    const exportRow = openingId ? '' : exportRowHtml();
    // Binders & Trading (Trevor, Dec 13 2026: "in the vault there's really no easy way to set up binders or know how to
    // trade cards"): one row at the top of My Vault saying how, with My Binders and the Trade Market a tap away.
    const tradeRow = openingId || !window.CardbitBinders ? '' : '<div class="sv-trade-row"><span class="sv-trade-ic" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="#00E6E1" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.8" y="5" width="7.4" height="10.2" rx="1.4" fill="#00E6E1" fill-opacity=".16"/><rect x="13.8" y="8.8" width="7.4" height="10.2" rx="1.4" fill="#00E6E1" fill-opacity=".16"/><path d="M11.4 6.4h4.8l-1.7-1.7M12.6 17.6H7.8l1.7 1.7" stroke="#fff" stroke-width="1.6"/></svg></span>' +
      '<span class="sv-trade-t"><strong>Show Off or Trade Your Cards</strong><small>Tap <b>+ Binder</b> on a Card. Turn On <b>Open To Trades</b> and Collectors Can Offer You Cards for It.</small></span>' +
      '<span class="sv-trade-btns"><a class="cb-secondary sv-btn" href="/friends?tab=binders">My Binders</a><a class="cb-primary sv-btn" href="/trade">Trade Market</a></span></div>';
    const head = '<p class="ct-count" role="status">' + a.plural(list.length, 'copy') + (pages > 1 ? ' · Page ' + pageNo + ' of ' + pages : '') + '</p>';
    const sellBar = seller && sellableAll.length ? '<div class="sv-sellbar">' +
      '<label class="sv-pageall"><input type="checkbox" data-sv-pageall' + (pageAllPicked ? ' checked' : '') + '> Select This Page</label>' +
      '<span class="sv-picked">' + (selected.size ? selected.size + ' Selected · ' + fmt(pickedTotal) + ' Cardbits' : 'Tick Cards to Sell Them Together') + '</span>' +
      (selected.size ? '<button type="button" class="cb-primary sv-btn" data-sv="sell-selected">Sell Selected · ' + fmt(pickedTotal) + ' Cardbits</button>' +
        '<button type="button" class="cb-textlink" data-sv="unpick">Clear Selection</button>' : '') +
      '<button type="button" class="cb-secondary sv-btn" data-sv="sell-all">Sell All ' + sellableAll.length + (F.pack || F.set || F.condition || F.language ? ' Matching' : '') + ' · ' + fmt(allTotal) + ' Cardbits</button>' +
      '</div>' : '';
    // Pack Pass Ultimate (Trevor, Dec 1 2026): say the Sell Back offers already include the bonus.
    const passPct = Number(api.ctx.state()?.account?.buybackBonusPct) || 0;
    const passNote = seller && sellableAll.length && passPct > 0 ? '<p class="sv-passnote">Ultimate Pack Pass: Sell Back Offers Include +' + passPct + '% Cardbits.</p>' : '';
    // Sell Back Bonus event (Trevor, Dec 6 2026): say which held cards get the higher offer and let them pick those.
    const sbb = api.ctx.state()?.account?.sellBackBonus;
    const bonusCards = sbb ? scoped.filter(c => hasBonus(c) && offer(c).status === 'sellable') : [];
    const bonusExtra = bonusCards.reduce((s, c) => s + Number(c.promoBonusBits), 0);
    const sbbList = sbb && Array.isArray(sbb.packs) ? sbb.packs.map(t => String(t).replace(/\s+Pack$/i, '')) : [];
    const sbbPacks = sbbList.length ? (sbbList.length < 3 ? sbbList.join(' and ') : sbbList.slice(0, -1).join(', ') + ' and ' + sbbList[sbbList.length - 1]) : '';
    const ends = sbb ? new Date(sbb.endsAt).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) + ' CT' : '';
    const promoNote = seller && bonusCards.length ? '<div class="sv-promo" role="note"><strong>Sell Back Bonus · ' + Number(sbb.pct) + '%</strong>' +
      // Pack-need offers (Dec 10 2026): only cards the listed packs take; above 100%, only cards held when it started.
      '<span>' + (sbbPacks ? 'Cards Our ' + a.esc(sbbPacks) + ' Packs Need, Worth Up to ' : 'Cards Worth Up to ') + fmt(sbb.capBits) + ' Cardbits, Sell Back for ' + Number(sbb.pct) + '% of Their Price Until ' + a.esc(ends) + '. ' +
      (Number(sbb.pct) > 100 ? 'Only Cards in Your Vault When the Offer Started Qualify. ' : '') +
      a.plural(bonusCards.length, 'card') + ' in Your Vault ' + (bonusCards.length === 1 ? 'Qualifies' : 'Qualify') + ', +' + fmt(bonusExtra) + ' Extra Cardbits.</span>' +
      '<button type="button" class="cb-secondary sv-btn" data-sv="pick-bonus">Select Bonus Cards</button>' +
      '<button type="button" class="cb-textlink" data-sv="' + (F.bonus ? 'bonus-off">Show All Cards' : 'bonus-on">Show Only Bonus Cards') + '</button></div>' : '';
    const status = '<p class="sv-note" role="status" aria-live="polite">' + a.esc(note) + '</p>';
    note = '';
    const all = scoped;
    // F3: the Pokédex (every species ever collected) lives on its own page.
    const dex = openingId ? '' : dexTile();
    if (!list.length) {
      return dex + filterBar(all) + status + a.empty('No Matching Cards', 'Try a Different Filter or Search.') +
        '<button type="button" class="cb-secondary" data-sv="clear-all">Clear Filters & Search</button>';
    }
    setTimeout(() => askBinders(shown.filter(c => c.status === 'held').map(c => String(c.id))), 0);
    return dex + tradeRow + filterBar(all) + status + head + promoNote + sellBar + passNote + '<div class="cb-card-grid cc-vault-grid sv-grid">' + shownTiles.map(tile).join('') + '</div>' + pager(pages) + exportRow;
  }

  // Export for Collectr (Trevor, Dec 12 2026): Collectr has no way for another site to add cards, so My Vault offers a
  // TCGplayer-format CSV the collector sends to Collectr's import address. Email Me (POST /api/vault-export) is the main
  // option because most collectors are on phones, where forwarding an email beats attaching a downloaded file;
  // Download (GET /api/vault-export) stays as the backup. Other trackers that take TCGplayer or Collectr CSVs read the
  // same file. Counts come from /api/vault-export?summary=1 when the panel opens.
  // Which cards (Trevor, Dec 15 2026: "options for just vault or shipped cards per shipment"): 'vault' or a shipment id.
  // Counts are asked once per choice; the Vault answer also lists the shipments (GET ?summary=1).
  let exportInfo = null, exportAsked = false, exportOpen = false, exportNote = '', exportBusy = false;
  let exportSrc = 'vault', exportPicked = false;
  const exportBySrc = new Map();
  const srcQuery = () => exportSrc === 'vault' ? '' : 'shipment=' + encodeURIComponent(exportSrc);
  const exportShips = () => (exportInfo && Array.isArray(exportInfo.shipments) ? exportInfo.shipments : []);
  function exportCount() {
    const d = exportSrc === 'vault' ? exportInfo : exportBySrc.get(exportSrc);
    if (!d) return 'Counting Your Cards…';
    if (d.error) return 'Your Card Count Could Not Be Loaded. The File Still Works.';
    const left = [];
    if (d.skipped?.slabs) left.push(d.skipped.slabs + (d.skipped.slabs === 1 ? ' Slab' : ' Slabs'));
    if (d.skipped?.noId) left.push(d.skipped.noId + (d.skipped.noId === 1 ? ' Card' : ' Cards') + ' Without a TCGplayer Match');
    if (!d.included && exportSrc === 'vault') return 'No Cards in Your Vault to Export' + (exportShips().length ? '. Pick a Shipment Above.' : '.');
    return fmt(d.included) + (d.included === 1 ? ' Card' : ' Cards') + ' Ready to Export' + (left.length ? ' · Not Included: ' + left.join(', ') : '') + '.';
  }
  const paintExport = () => document.querySelectorAll('[data-sv-export-count]').forEach(el => { el.textContent = exportCount(); });
  function loadExportCount() {
    if (exportAsked) return;
    exportAsked = true;
    fetch('/api/vault-export?summary=1', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(r => (r.ok ? r.json() : { error: true })).catch(() => ({ error: true }))
      .then(j => {
        exportInfo = j;
        // Nothing left in the Vault but cards on a shipment: start on the newest shipment.
        if (!exportPicked && !j.error && !j.included && exportShips().length) { exportSrc = String(exportShips()[0].id); loadSourceCount(); }
        if (exportOpen) rerender(); else paintExport();
      });
  }
  function loadSourceCount() {
    if (exportSrc === 'vault' || exportBySrc.has(exportSrc)) return;
    const src = exportSrc;
    exportBySrc.set(src, null);
    fetch('/api/vault-export?summary=1&' + srcQuery(), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(r => (r.ok ? r.json() : { error: true })).catch(() => ({ error: true }))
      .then(j => { exportBySrc.set(src, j); paintExport(); });
  }
  function exportChooser() {
    const e = dexEsc, ships = exportShips();
    if (!ships.length) return '';
    const day = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' });
    const opt = (v, title, sub) => '<label class="sv-export-src' + (exportSrc === v ? ' is-on' : '') + '"><input type="radio" name="sv-export-src" data-sv-export-src value="' + e(v) + '"' +
      (exportSrc === v ? ' checked' : '') + '><span><strong>' + e(title) + '</strong><small>' + e(sub) + '</small></span></label>';
    const v = exportInfo && !exportInfo.error ? exportInfo.included : null;
    return '<fieldset class="sv-export-srcs"><legend>Which Cards?</legend><div class="sv-export-srclist">' +
      opt('vault', 'My Vault', v == null ? 'Cards Held in Your Vault' : fmt(v) + (v === 1 ? ' Card' : ' Cards') + ' Held in Your Vault') +
      ships.map(s => opt(String(s.id), s.name, fmt(s.cards) + (s.cards === 1 ? ' Card' : ' Cards') + ' · ' + s.status + ' · Requested ' + day(s.at))).join('') +
      '</div></fieldset>';
  }
  function sendExportEmail(btn) {
    if (exportBusy) return;
    exportBusy = true; btn.disabled = true; btn.textContent = 'Sending…';
    const say = msg => { exportNote = msg; document.querySelectorAll('[data-sv-export-note]').forEach(el => { el.textContent = msg; }); };
    fetch('/api/vault-export', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(exportSrc === 'vault' ? {} : { shipment: exportSrc }) })
      .then(r => r.json().catch(() => ({})).then(j => ({ ok: r.ok, j })))
      .then(({ ok, j }) => say(ok ? 'Sent to ' + (j.to || 'Your Email') + '. Forward It to import@getcollectr.com.' : (j.error || 'The Email Could Not Be Sent. Try Again or Use Download.')))
      .catch(() => say('The Email Could Not Be Sent. Try Again or Use Download.'))
      .finally(() => { exportBusy = false; btn.disabled = false; btn.textContent = 'Email Me the File'; });
  }
  function exportRowHtml() {
    return '<div class="sv-export-row"><span><strong>Track Your Cards in Collectr</strong><small>Export Your Vault or a Shipment as a File Collectr Can Import</small></span>' +
      '<button type="button" class="' + (exportOpen ? 'cb-secondary' : 'cb-primary') + ' sv-btn sv-export-open" data-sv="export-toggle" aria-expanded="' + exportOpen + '" aria-controls="sv-export">' +
      (exportOpen ? 'Hide' : 'Export to Collectr') + '</button></div>' + (exportOpen ? exportPanel() : '');
  }
  // The export also shows under an empty Held tab when cards sit on a shipment (no results() call there, so no api).
  const rerender = () => (api ? api.refresh() : window.CardbitSiteRefreshVault?.());
  const focusEl = sel => document.querySelector('[data-vault-results] ' + sel)?.focus({ preventScroll: true });
  function exportPanel() {
    const e = dexEsc;
    loadExportCount();
    loadSourceCount();
    const ship = exportSrc !== 'vault';
    return '<section class="sv-export" id="sv-export" aria-labelledby="sv-export-h">' +
      '<div class="sv-export-body">' + exportChooser() +
      '<p class="sv-export-count" id="sv-export-h" tabindex="-1" data-sv-export-count role="status" aria-live="polite">' + e(exportCount()) + '</p>' +
      '<ol class="sv-export-steps">' +
      '<li>Tap Email Me the File. It Goes to the Email on Your Cardbit Account.</li>' +
      '<li>Forward That Email to <a href="mailto:import@getcollectr.com">import@getcollectr.com</a> From the Email on Your Collectr Account.</li>' +
      '<li>Collectr Adds the Cards to Your Portfolio, Usually in 2 to 3 Business Days.</li>' +
      '</ol>' +
      '<div class="sv-export-acts">' +
      '<button type="button" class="cb-primary sv-btn sv-export-get" data-sv="export-email">Email Me the File</button>' +
      '<a class="cb-secondary sv-btn sv-export-get" href="/api/vault-export' + (ship ? '?' + e(srcQuery()) : '') + '" download>Download File (CSV)</a>' +
      '</div>' +
      '<p class="sv-export-sent" data-sv-export-note role="status" aria-live="polite">' + e(exportNote) + '</p>' +
      '<p class="sv-export-note">The File Lists Each Card\'s TCGplayer Product, Printing, Condition and Language. Graded Slabs Aren\'t Included. ' +
      'Other Trackers That Import TCGplayer or Collectr Files Can Use It Too. ' + (ship ? 'A Shipment File Lists Only That Shipment\'s Cards.' : 'Send a New One Any Time After New Pulls.') + '</p>' +
      '</div></section>';
  }

  // My Pokédex entry tile (Trevor, Dec 1 2026): big, themed, with live progress and the collector's newest card scans.
  // Data: GET /api/missions?summary=1 (fetched once per page view). Our own art only, never official Pokémon imagery.
  let dexInfo = null, dexAsked = false;
  // Own escaper: the tile also draws on an empty Vault, before results() has handed over the page helpers.
  const dexEsc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  function dexTile() {
    if (!dexAsked) {
      dexAsked = true;
      fetch('/api/missions?summary=1', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(r => (r.ok ? r.json() : null)).then(j => { if (!j) return; dexInfo = j; document.querySelectorAll('.sv-dex').forEach(el => { el.outerHTML = dexTile(); }); })
        .catch(() => {});
    }
    const d = dexInfo;
    const p = d && d.size ? Math.max(d.count ? 1.5 : 0, d.count / d.size * 100) : 0;
    const pics = d && d.recent && d.recent.length ? d.recent : null;
    const fan = '<span class="sv-dex-fan" aria-hidden="true">' + (pics
      ? pics.map((x, i) => '<span style="--i:' + i + '"><img src="' + dexEsc(x.image) + '" alt="" loading="lazy" decoding="async"></span>').join('')
      : '<span style="--i:1" class="is-blank">?</span>') + '</span>';
    const line = d ? fmt(d.count) + ' of ' + fmt(d.size) + ' Pokémon Registered · ' + fmt(d.badges) + (d.badges === 1 ? ' Badge' : ' Badges') : 'Every Pokémon You\'ve Collected, Themed Collections and Badges';
    return '<a class="sv-dex" href="/pokedex"><span class="sv-dex-ring" style="--p:' + p.toFixed(1) + '"><b>' + (d ? fmt(d.count) : '—') + '</b><small>Registered</small></span>' +
      '<span class="sv-dex-copy"><span class="sv-dex-kicker">Field Research</span><strong>My Pokédex</strong><span class="sv-dex-line">' + line + '</span></span>' +
      '<span class="sv-dex-shelf" aria-hidden="true">' + (d && d.badgeArt && d.badgeArt.length ? d.badgeArt.map(u => '<img src="' + dexEsc(u) + '" alt="" width="44" height="44" loading="lazy">').join('') : '') + '</span>' +
      fan + '<span class="sv-dex-go">Open Pokédex <span aria-hidden="true">→</span></span></a>';
  }

  function refocus(sel) {
    const el = api?.ctx.root()?.querySelector(sel);
    el?.focus({ preventScroll: true });
  }

  document.addEventListener('change', e => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.matches('[data-sv-export-src]') && t.closest('[data-vault-results]')) {
      exportSrc = t.value; exportPicked = true; exportNote = ''; rerender(); focusEl('[data-sv-export-src][value="' + CSS.escape(t.value) + '"]');
      return;
    }
    if (!api || !(t instanceof HTMLElement) || !t.closest('[data-vault-results]')) return;
    if (t.matches('[data-sv-filter]')) {
      F[t.dataset.svFilter] = t.value; pageNo = 1; api.refresh(); refocus('[data-sv-filter="' + t.dataset.svFilter + '"]');
    } else if (t.matches('[data-sv-pick]')) {
      const id = t.dataset.svPick; for (const x of id.split(',')) { if (t.checked) selected.add(x); else selected.delete(x); }
      api.refresh(); refocus('[data-sv-pick="' + CSS.escape(id) + '"]');
    } else if (t.matches('[data-sv-pageall]')) {
      const box = api.ctx.root().querySelector('[data-vault-results]');
      box.querySelectorAll('[data-sv-pick]').forEach(cb => { for (const x of cb.dataset.svPick.split(',')) { if (t.checked) selected.add(x); else selected.delete(x); } });
      api.refresh(); refocus('[data-sv-pageall]');
    }
  });

  document.addEventListener('click', e => {
    const el = e.target instanceof Element ? e.target.closest('[data-sv]') : null;
    if (el && el.closest('[data-vault-results]') && (el.dataset.sv === 'export-toggle' || el.dataset.sv === 'export-email')) {
      if (el.dataset.sv === 'export-email') sendExportEmail(el);
      else { exportOpen = !exportOpen; rerender(); focusEl(exportOpen ? '#sv-export-h' : '[data-sv="export-toggle"]'); }
      return;
    }
    if (!api || !el || !el.closest('[data-vault-results]') || api.ctx.busy()) return;
    const box = api.ctx.root().querySelector('[data-vault-results]');
    const visible = () => apply(api.matchesNow());
    switch (el.dataset.sv) {
      case 'page': pageNo = Number(el.dataset.page) || 1; api.refresh(); box?.scrollIntoView({ block: 'start', behavior: 'smooth' }); refocus('.sv-pager [aria-current]'); break;
      case 'clear': Object.assign(F, { pack: '', set: '', condition: '', language: '', bonus: false }); pageNo = 1; api.refresh(); break;
      case 'clear-all': Object.assign(F, { pack: '', set: '', condition: '', language: '', bonus: false }); pageNo = 1; api.clearSearch(); break;
      case 'unpick': selected.clear(); api.refresh(); break;
      case 'bonus-on': F.bonus = true; pageNo = 1; api.refresh(); break;
      case 'bonus-off': F.bonus = false; pageNo = 1; api.refresh(); break;
      case 'pick-bonus': for (const c of visible()) if (Number(c.promoBonusBits) > 0 && offer(c).status === 'sellable') selected.add(String(c.id)); api.refresh(); refocus('[data-sv="sell-selected"]'); break;
      case 'sell': seller?.sell({ id: el.dataset.id }); break;
      case 'binder': {
        const c = api.matchesNow().find(x => String(x.id) === el.dataset.id);
        window.CardbitBinders?.add({ ids: [el.dataset.id], label: c ? c.name : 'This Card', onChange: d => paintBinders(d.inBinder || {}, [el.dataset.id]) });
        break;
      }
      case 'sell-stack': seller?.sellMany(String(el.dataset.ids || '').split(',').filter(Boolean).map(id => ({ id }))); break;
      case 'sell-selected': seller?.sellMany([...selected].map(id => ({ id }))); break;
      case 'sell-all': seller?.sellMany(visible()); break;
    }
  });

  window.CardbitSiteVault = Object.freeze({ results, perPage: PER_PAGE, dexTile: () => dexTile(), exportRow: () => exportRowHtml() });
  // The storefront can draw My Vault before this file runs (all scripts are deferred, this one later), leaving plain
  // tiles with no filters, Sell Back or Collectr export on a fresh /vault load (seen on the draft, Dec 15 2026). Redraw once.
  window.CardbitSiteRefreshVault?.();
})();
