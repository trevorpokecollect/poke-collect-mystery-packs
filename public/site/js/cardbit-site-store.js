/*
 * Cardbit standalone site: the storefront's data connection.
 * Replaces the theme's Shopify-session and on-device stores with the site's own API
 * (same-origin session cookie). The server is the only source of balances, ownership and prices.
 *
 *   GET  /api/store/state   -> state
 *   POST /api/store/action  {action, requestId, id, amount, openLater, copyIds, destination} -> {...result, state}
 *   POST /api/store/logout  -> {state}
 *
 * The storefront already supports a server-held account ("shopper-test" code paths: per-card
 * retailBits, server orders and shipments). This store reports that mode plus `site: true`
 * for the few places the site differs (sign-in page, top-up checkout, API paths).
 */
(() => {
  'use strict';
  const root = document.getElementById('cardbit-store');

  // Card photos: if a TCGplayer photo fails, try TCGplayer's other image host, then a branded placeholder.
  // Capture phase, because image error events don't bubble.
  const photoPlaceholder = name => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 350"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#14323a"/><stop offset="1" stop-color="#0b1418"/></linearGradient></defs>' +
    '<rect width="250" height="350" rx="14" fill="url(#g)"/><rect x="8" y="8" width="234" height="334" rx="10" fill="none" stroke="#2dd4bf" stroke-opacity=".45" stroke-width="2"/>' +
    '<circle cx="125" cy="140" r="34" fill="none" stroke="#2dd4bf" stroke-width="5"/><path d="M91 140h68" stroke="#2dd4bf" stroke-width="5"/><circle cx="125" cy="140" r="9" fill="#0b1418" stroke="#2dd4bf" stroke-width="5"/>' +
    '<text x="125" y="215" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="17" fill="#e6fffb">Photo Coming Soon</text>' +
    '<text x="125" y="242" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" fill="#9fb8bd">' +
    String(name || '').slice(0, 30).replace(/[&<>"']/g, '') + '</text></svg>');
  document.addEventListener('error', event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || img.dataset.cbPhotoFallback === 'done') return;
    const src = img.currentSrc || img.src || '';
    const id = (src.match(/product-images\.tcgplayer\.com\/(?:fit-in\/\d+x\d+\/)?(\d+)\.jpg/) || [])[1];
    if (id && !img.dataset.cbPhotoFallback) {
      img.dataset.cbPhotoFallback = 'cdn';
      img.removeAttribute('srcset');
      img.src = 'https://tcgplayer-cdn.tcgplayer.com/product/' + id + '_in_1000x1000.jpg';
      return;
    }
    if (!id && !/tcgplayer/.test(src) && !img.closest('[class*="card"],[class*="pull"],[class*="vault"],[class*="single"]')) return;
    img.dataset.cbPhotoFallback = 'done';
    img.removeAttribute('srcset');
    img.src = photoPlaceholder(img.alt);
  }, true);
  const apiBase = (root && root.dataset.apiBase) || '/api';
  const sameOrigin = path => {
    const url = new URL(path, location.origin);
    return url.origin === location.origin ? url.pathname + url.search : '/';
  };
  const here = () => location.pathname + location.search;

  // Vault "TCGplayer Market" labels from /api/portfolio. Shown only when the server says market data is
  // approved; the Vault Portfolio panel (cardbit-portfolio.js) reads the same endpoint itself.
  let market = null, marketLoad = null;
  const norm = v => String(v ?? '').trim().toLowerCase();
  const marketKey = c => [c.name, c.number, c.finish ?? c.printing, c.condition, c.language].map(norm).join('|');
  const money = cents => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function loadMarket() {
    if (marketLoad) return marketLoad;
    marketLoad = fetch(apiBase + '/portfolio', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        market = new Map();
        if (data && data.marketApproved) for (const h of data.holdings || []) if (Number.isFinite(h.market) && h.market > 0) market.set(marketKey(h), h);
        if (market.size) window.CardbitSiteRefreshVault?.();
      })
      .catch(() => { market = new Map(); });
    return marketLoad;
  }

  window.CardbitSite = Object.freeze({
    marketLabel: card => {
      if (!market) { loadMarket(); return null; }
      const h = market.get(marketKey(card));
      return h ? { amount: money(h.market), date: h.marketDate ? 'Estimated Market Value as of ' + String(h.marketDate).slice(0, 10) : '' } : null;
    },
    api: path => apiBase + '/' + String(path).replace(/^\/+/, ''),
    signInURL: (returnTo = here()) => (root?.dataset.signIn || '/sign-in') + '?return_to=' + encodeURIComponent(sameOrigin(returnTo)),
    topupURL: amount => (root?.dataset.topupCheckout || '/checkout/cardbits') + '?amount=' + encodeURIComponent(amount) + '&return_to=' + encodeURIComponent(here()),
  });

  // Player card on pack pages: level, XP bar, what this pack earns, Cardbits and Sparks.
  // Mirrors app/lib/cardbit-levels.ts (XP_RULES, xpForLevel, RANKS, SPINNER_TIERS).
  const LEVEL_XP = [0, 10, 25, 50, 80, 120, 180, 250, 330, 420, 540, 670, 830, 1010, 1200, 1420, 1670, 1930, 2220, 2540, 2940, 3370, 3850, 4370, 4930, 5540, 6200, 6910, 7670, 8480, 9370, 10330, 11340, 12420, 13570, 14790, 16080, 17440, 18880, 20400, 22120, 23940, 25860, 27880, 30020, 32260, 34610, 37090, 39680, 42400];
  // Levels 51 to 100 (Dec 30 2026): 3,000 XP for 51, then 250 more each level. Open to this collector only when the server
  // sends a next level at 50 or above, so a level is never promised past what their account shows.
  for (let step = 3000; LEVEL_XP.length < 100; step += 250) LEVEL_XP.push(LEVEL_XP[LEVEL_XP.length - 1] + step);
  const xpForLevel = level => LEVEL_XP[Math.min(Math.max(Math.floor(level), 1), 100) - 1];
  const levelForXp = (xp, cap = 50) => { let l = 1; while (l < cap && xp >= xpForLevel(l + 1)) l++; return l; };
  const topLevel = lv => (lv.level >= 50 && lv.nextLevelXp != null ? 100 : 50);
  const starTag = lv => (lv.stars ? ' ★' + lv.stars : '');
  const packXp = bits => Math.round((Number(bits) || 0) * 0.01);
  const ranks = [[100, 'Infinite'], [90, 'Eternal'], [80, 'Immortal'], [70, 'Celestial'], [60, 'Titan'], [50, 'Mythic'], [40, 'Legend'], [30, 'Vaultkeeper'], [20, 'Archivist'], [10, 'Curator'], [5, 'Collector'], [1, 'Rookie']];
  const spins = [[5, 'Ember Spin'], [10, 'Frost Spin'], [20, 'Gold Rush Spin'], [30, 'Dragon Spin'], [40, 'Prism Spin']];
  const ppNum = n => Number(n || 0).toLocaleString('en-US');
  const escText = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  window.CardbitPlayerPanel = Object.freeze({
    html(pack) {
      const acct = lastAccount;
      // Pack Pass members earn their plan's XP bonus on paid packs (same math as subscriberBonusForOpening).
      const bonus = acct && acct.passBonus && acct.passBonus.xpPct > 0 ? acct.passBonus : null;
      const baseXp = packXp(pack?.priceBits);
      const gain = baseXp + (bonus ? Math.floor((baseXp * bonus.xpPct) / 100) : 0);
      if (!acct) {
        return '<section class="cbpp" aria-label="Your Player Card"><div class="cbpp-head"><b>Earn XP With Every Pack</b>' +
          '<span class="cbpp-gain">+' + ppNum(gain) + ' XP</span></div><p class="cbpp-note">Sign In to Level Up, Unlock Daily Spins and Collect Sparks.</p></section>';
      }
      const lv = acct.level;
      const bits = '<div><small>Cardbits</small><b>' + ppNum(acct.bits) + '</b></div>';
      const sparks = acct.sparks != null ? '<div><small>Sparks</small><b>' + ppNum(acct.sparks) + '</b></div>' : '';
      if (!lv) return '<section class="cbpp" aria-label="Your Player Card"><div class="cbpp-stats">' + bits + sparks + '</div></section>';
      const rank = (ranks.find(([min]) => lv.level >= min) || [1, 'Rookie'])[1];
      const pct = lv.nextLevelXp ? Math.min(100, Math.round(lv.levelXp / lv.nextLevelXp * 1000) / 10) : 100;
      const after = levelForXp(lv.xp + gain, topLevel(lv));
      const unlock = lv.unlock && lv.unlock.level ? [lv.unlock.level, lv.unlock.name] : spins.find(([min]) => min > lv.level);
      let note;
      if (lv.nextLevelXp == null) note = 'Max Level Reached.';
      else if (after > lv.level) note = 'Opening This Pack Takes You to Level ' + after + '.';
      else note = ppNum(lv.toNext) + ' XP to ' + (lv.nextLabel || 'Level ' + (lv.level + 1)) + '.';
      if (unlock) note += ' Level ' + unlock[0] + ' Unlocks ' + (/Spin$/.test(unlock[1]) ? 'the ' : '') + unlock[1] + ' (' + ppNum(Math.max(0, xpForLevel(unlock[0]) - lv.xp)) + ' XP Away).';
      const passNote = bonus ? '<p class="cbpp-pass">Includes Your ' + escText(bonus.name) + ' Pack Pass Bonus: +' + bonus.xpPct + '% XP and +' + bonus.sparksPct + '% Sparks.</p>' : '';
      return '<section class="cbpp" aria-label="Your Player Card"><div class="cbpp-head"><span class="cbpp-level"><small>Level</small>' + lv.level + starTag(lv) + '</span>' +
        '<div class="cbpp-who"><b>' + escText(acct.name) + '</b><small>' + rank + '</small></div></div>' +
        '<div class="cbpp-bar" role="progressbar" aria-label="Level progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pct) + '">' +
        '<i style="width:' + pct + '%"></i><i class="cbpp-bar-next" style="left:' + pct + '%;width:' +
        (lv.nextLevelXp ? Math.max(0, Math.min(100 - pct, gain / lv.nextLevelXp * 100)) : 0) + '%"></i></div>' +
        '<p class="cbpp-xp">' + ppNum(lv.levelXp) + (lv.nextLevelXp ? ' / ' + ppNum(lv.nextLevelXp) + ' XP · Lighter Bar Shows This Pack' : ' XP') + '</p>' +
        '<div class="cbpp-stats">' + bits + sparks + '<div><small>This Pack Earns</small><b>+' + ppNum(gain) + ' XP</b></div></div>' +
        '<p class="cbpp-note">' + note + '</p>' + passNote + '</section>';
    },
  });

  const codeError = (code, message) => Object.assign(new Error(message), { code });
  // Never show internal environment words to collectors.
  const publicText = text => /\b(?:demo|test|fixture|sandbox|preview|simulated|staging)\b/i.test(text) ? '' : text;

  /* Packed pack cards (Dec 14 2026, app/site/store/packed-state.ts): with ?packed=1 the server sends each pack's repeated
     card bodies once (the Booster Mystery Box alone was 3,355 copies of ~50 sealed products, 2.2 MB of the 4.3 MB state).
     Expanded here to the exact cards / cardIds the storefront always had, before anything reads them. */
  function unpackCards(p) {
    const k = p && p.cardsPacked;
    if (!k || k.v !== 1 || !Array.isArray(k.order)) return p;
    const cards = k.order.map((g, i) => ({ id: k.ids[i], ...k.groups[g], chanceInPack: k.chance[i] }));
    const { cardsPacked, cardIdsFromCards, ...rest } = p;
    return cardIdsFromCards ? { ...rest, cards, cardIds: cards.map(c => c.id) } : { ...rest, cards };
  }
  /* Shared card bodies (v2, Dec 18 2026): one cardBodies table for every pack, since Crown, Sapphire and Pixel list the
     same copies as their source packs. Each pack sends per copy: body index, id, chanceInPack and its own tier. */
  function unpackShared(bodies, p) {
    const k = p && p.cardsShared;
    if (!k || k.v !== 2 || !Array.isArray(k.order)) return p;
    const cards = k.order.map((g, i) => { const t = k.tierNames[k.tier[i]]; return t === undefined ? { id: k.ids[i], ...bodies[g], chanceInPack: k.chance[i] } : { id: k.ids[i], ...bodies[g], tier: t, chanceInPack: k.chance[i] }; });
    const { cardsShared, cardIdsFromCards, ...rest } = p;
    return cardIdsFromCards ? { ...rest, cards, cardIds: cards.map(c => c.id) } : { ...rest, cards };
  }
  /* Kept catalog (Dec 21 2026): after a pack opening or Sell Back the server sends only this collector's part (packs: null,
     catalogKept) and the page keeps the shop it already holds, so the pack opens without waiting for ~4.6 MB of pools and
     odds. The new pools load a few seconds later (freshenCatalog). lastBody = the newest full reply, still packed. */
  let lastBody = null, catalogTimer = 0, actionSeq = 0, savedAt = 0;
  const expanded = new WeakMap(); // packed packs array -> the packs as the storefront reads them
  const CATALOG_AFTER_MS = 6000;
  const fullBody = b => !!b && Array.isArray(b.packs) && Array.isArray(b.singles) && !!b.account;
  function freshenCatalog(wait = CATALOG_AFTER_MS) {
    clearTimeout(catalogTimer);
    catalogTimer = setTimeout(async () => {
      const ctx = window.CardbitStoreContext;
      if (document.hidden || ctx?.busy?.()) { freshenCatalog(2000); return; }
      const seq = actionSeq;
      try {
        const body = await call('state');
        // Another purchase started meanwhile: this reply may miss it, and that purchase loads the shop again itself.
        if (seq !== actionSeq || ctx?.busy?.()) { freshenCatalog(2000); return; }
        window.__cbStateAt = Date.now();
        keepSnap(body);
        window.CardbitStoreContext?.setState?.(shape(body)); // no redraw under the collector; the next page draws it
        setBalances(body);
      } catch (e) { /* the next page load reads it */ }
    }, wait);
  }
  const stateEndpoint = endpoint => endpoint === 'action' && fullBody(lastBody) ? 'action?packed=3' : endpoint === 'state' || endpoint === 'action' || endpoint === 'logout' ? endpoint + '?packed=2' : endpoint;

  function shape(state) {
    if (!state || typeof state !== 'object') throw codeError('CONNECTION', 'Cardbit could not load your account. Try again.');
    if (Array.isArray(state.packs) && Array.isArray(state.cardBodies)) {
      const { cardBodies, ...rest } = state;
      let packs = expanded.get(state.packs);
      if (!packs) { packs = state.packs.map(p => unpackShared(cardBodies, p)); expanded.set(state.packs, packs); }
      state = { ...rest, packs: packs.map(p => ({ ...p })) };
    }
    if (Array.isArray(state.packs) && state.packs.some(p => p && p.cardsPacked)) state = { ...state, packs: state.packs.map(unpackCards) };
    lastAccount = state.account || null;
    // Only N Left / Just Restocked chips on pack tiles (cardbit-site-events.js), from the same live pool counts.
    if (Array.isArray(state.packs)) window.CardbitPackStock = state.packs.map(p => ({ id: String(p.id), remaining: p.remaining, restocks: p.restocks || [], staffTest: !!p.staffTest }));
    // Buy Cardbits sheet "Opens 2 Wildcard Packs" line: packs in stock and their prices.
    // Header level badge (cardbit-rewards-nav.js) follows level-ups without a reload.
    if (state.account?.level?.level) window.CardbitRewardsNav?.update({ level: state.account.level.level });
    // For the Sign In / Buy Cardbits dialogs (cardbit-site-auth.js).
    window.CardbitSiteSession = Object.freeze({ signedIn: !!state.account, id: state.account ? String(state.account.id) : undefined, bits: state.account ? Number(state.account.bits) : undefined });
    // React button on Live Pulls and Biggest Hits Today (Dec 21 2026): the server says who has it.
    if ('pullReact' in state) {
      const el = document.documentElement, had = el.dataset.cbPullreact === '1', on = state.pullReact === true;
      if (had !== on) {
        if (on) el.dataset.cbPullreact = '1'; else delete el.dataset.cbPullreact;
        window.dispatchEvent(new CustomEvent('cardbit:pull-reacted', { detail: {} }));
      }
    }
    // Phones: the next page draws the signed-in header (compact logo, room for Sparks) from its first frame (Dec 5 2026).
    try { if (state.account) localStorage.setItem('cbMember', '1'); else localStorage.removeItem('cbMember'); } catch (e) { /* private mode */ }
    document.documentElement.classList.toggle('cb-member', !!state.account);
    // Initials for the header Rewards badge (cardbit-rewards-nav.js).
    if (root && state.account) {
      const parts = String(state.account.name || '').trim().split(/\s+/).filter(Boolean);
      root.dataset.initials = ((parts[0] || '')[0] || '' ) .toUpperCase() + ((parts.length > 1 ? parts[parts.length - 1] : '')[0] || '').toUpperCase() || '?';
    }
    return {
      ...state,
      mode: 'shopper-test',
      topupPromotions: state.topupPromotions !== false,
      packs: state.packs || [], singles: state.singles || [], binder: state.binder || [],
      openings: (state.openings || []).map(o => ({ createdAt: o.at, ...o, cards: o.cards || [] })),
      wants: state.wants || [], shipments: state.shipments || [], history: state.history || [], orders: state.orders || [],
    };
  }

  async function call(endpoint, payload) {
    const options = { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } };
    if (payload !== undefined) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(payload);
    }
    let response, body;
    try { response = await fetch(apiBase + '/store/' + stateEndpoint(endpoint), options); }
    catch { throw codeError('CONNECTION', 'Cardbit could not be reached. Check your connection and try again.'); }
    try { body = await response.json(); }
    catch { throw codeError('CONNECTION', 'Cardbit could not load your account. Try again.'); }
    if (!response.ok || body.error) {
      if (response.status === 401 || body.code === 'sign_in') throw codeError('sign_in', 'Sign In to Continue.');
      const error = codeError(body.code || 'REQUEST_FAILED', publicText(String(body.error || '')) || 'This Action Could Not Be Completed. Try Again.');
      if (Array.isArray(body.fields)) error.fields = body.fields.map(String);
      if (Array.isArray(body.unavailable)) error.unavailable = body.unavailable.map(String);
      throw error;
    }
    if (endpoint === 'state') lastBody = fullBody(body) ? body : null;
    else if (endpoint === 'logout') lastBody = null;
    else if (endpoint === 'action' && body.state) {
      if (body.state.catalogKept) {
        const { catalogKept, ...own } = body.state;
        // Same collector: put the shop back. Anything else (signed in as someone else in another tab): read it whole.
        if (fullBody(lastBody) && String(lastBody.account.id) === String(own.account?.id)) {
          body.state = { ...own, packs: lastBody.packs, singles: lastBody.singles, ...(lastBody.cardBodies ? { cardBodies: lastBody.cardBodies } : {}) };
          lastBody = body.state;
          savedAt = Date.now();
          freshenCatalog();
        } else body.state = await call('state');
      } else if (fullBody(body.state)) lastBody = body.state;
    }
    return body;
  }

  /* Pack rewards on the reveal: XP (with an animated level bar the first time) and Sparks.
     The server already credited both when the pack was bought (or, for staff demo packs, revealed);
     this only shows them. A replay shows the same numbers without animating or adding anything. */
  let lastAccount = null;
  const fresh = new Map();
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const pct = lv => (lv && lv.nextLevelXp ? Math.max(0, Math.min(100, (lv.levelXp / lv.nextLevelXp) * 100)) : 100);
  function rewardsNode(openingId, rewards, level, sparksOn, freeOpening) {
    const earnedXp = rewards?.xp || 0, earnedSparks = rewards?.sparks || 0;
    const orn = rewards?.ornament || null;
    const guarantee = rewards?.guarantee || 0, welcome = !!rewards?.welcome;
    const stk = rewards?.stocking || null;
    const pres = rewards?.present || null;
    const xm = rewards?.xmas || null;
    const srg = rewards?.surge || null;
    const ppr = window.CardbitParty && rewards?.popper || null;
    const fpk = rewards?.freePack || null, more = !fpk && freeOpening ? freeWaiting() : 0;
    if (!earnedXp && !earnedSparks && !level && !sparksOn && !orn && !guarantee && !welcome && !stk && !srg && !ppr && !pres && !xm && !fpk && !more) return null;
    const first = fresh.get(openingId);
    fresh.delete(openingId);
    const box = el('section', 'cbpr-rewards' + (first ? ' is-fresh' : ''));
    box.setAttribute('aria-label', 'Pack Rewards');
    box.append(el('p', 'cbpr-kicker', first ? 'Pack Rewards' : 'Earned From This Pack'));
    const row = el('div', 'cbpr-row');
    if (level && earnedXp) {
      const xp = el('div', 'cbpr-xp');
      const head = el('div', 'cbpr-xp-head');
      const gain = el('b', 'cbpr-xp-gain', '+' + fmt(earnedXp) + ' XP');
      const lvl = el('span', 'cbpr-level', 'Level ' + level.level + starTag(level));
      head.append(gain, lvl);
      const bar = el('div', 'cbpr-bar'); const fill = el('i'); bar.append(fill);
      bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', 'Level Progress');
      bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', String(level.nextLevelXp || 1)); bar.setAttribute('aria-valuenow', String(level.nextLevelXp ? level.levelXp : 1));
      const note = el('small', 'cbpr-note', level.nextLevelXp ? fmt(level.levelXp) + ' / ' + fmt(level.nextLevelXp) + ' XP to ' + (level.nextLabel || 'Level ' + (level.level + 1)) : 'Max Level');
      // Next Unlock (Dec 6 2026): the next level that unlocks something and how far away it is.
      const nextUp = level.unlock && level.unlock.level ? el('small', 'cbpr-unlock', 'Level ' + level.unlock.level + ' Unlocks ' + level.unlock.name + ' · ' + fmt(level.unlock.xpAway != null ? level.unlock.xpAway : Math.max(0, xpForLevel(level.unlock.level) - (level.xp || 0))) + ' XP Away') : null;
      // The member's icon (with any Pack Pass frame) beside the XP (Trevor, Nov 30).
      const faceHtml = window.CardbitRewardsNav?.face?.(40);
      if (faceHtml) {
        const face = el('span', 'cbpr-face'); face.setAttribute('aria-hidden', 'true'); face.innerHTML = faceHtml;
        const main = el('div', 'cbpr-xp-main'); main.append(head, bar, note); if (nextUp) main.append(nextUp);
        xp.classList.add('has-face'); xp.append(face, main);
      } else { xp.append(head, bar, note); if (nextUp) xp.append(nextUp); }
      row.append(xp);
      const before = first?.level;
      if (first && before && !reduced()) {
        const ups = Math.max(0, level.level + (level.stars || 0) - before.level - (before.stars || 0));
        fill.style.width = pct(before) + '%';
        gain.textContent = '+0 XP';
        lvl.textContent = 'Level ' + before.level + starTag(before);
        const t0 = performance.now(), dur = 1400;
        const tick = now => {
          const k = Math.min(1, (now - t0) / dur);
          gain.textContent = '+' + fmt(Math.round(earnedXp * (1 - Math.pow(1 - k, 3)))) + ' XP';
          if (k < 1) requestAnimationFrame(tick);
        };
        setTimeout(() => {
          requestAnimationFrame(tick);
          if (!ups) { fill.style.width = pct(level) + '%'; return; }
          fill.style.width = '100%';
          setTimeout(() => {
            fill.style.transition = 'none'; fill.style.width = '0%';
            lvl.textContent = 'Level ' + level.level + starTag(level);
            box.classList.add('is-level-up');
            const badge = el('span', 'cbpr-level-up', level.level > before.level ? 'Level Up!' : 'New Star!'); head.append(badge);
            void fill.offsetWidth; fill.style.transition = ''; fill.style.width = pct(level) + '%';
          }, 760);
        }, 350);
      } else fill.style.width = pct(level) + '%';
    }
    // First Pack Guarantee (Dec 5 2026): the gap the server already added back as Bonus Cardbits.
    if (guarantee) {
      const g = el('a', 'cbpr-guarantee'); g.href = '/cardbits';
      const icon = el('img'); icon.alt = ''; icon.width = 34; icon.height = 34; icon.src = window.cardbitAssets?.['bits-card-emblem.png'] || sparksIcon();
      const text = el('div');
      text.append(el('b', '', 'First Pack Guarantee: +' + fmt(guarantee) + ' Bonus Cardbits'), el('small', '', 'Under the Pack Price, So We Added the Difference'));
      g.append(icon, text);
      row.append(g);
    }
    // Free Welcome Pack: no note on results (Trevor, Dec 5 2026: it made the card too small); no Sparks either.
    if ((sparksOn || earnedSparks) && !welcome) {
      const sp = el('div', 'cbpr-sparks' + (earnedSparks ? '' : ' is-none'));
      const icon = el('img'); icon.alt = ''; icon.width = 34; icon.height = 34; icon.src = sparksIcon();
      const text = el('div');
      text.append(el('b', '', earnedSparks ? '+' + fmt(earnedSparks) + ' Sparks' : 'No Sparks This Time'),
        el('small', '', earnedSparks ? 'Added to Your Sparks. Spend Them in the Spark Shop.' : 'Sparks Are Earned When Your Pulls Come In Under the Pack Price.'));
      sp.append(icon, text);
      row.append(sp);
    }
    // Power Surge (Dec 30 2026): the multiplier the server already rolled and paid inside this pack's XP and Sparks.
    if (srg) { row.classList.add('has-surge'); row.append(surgeNode(srg, earnedXp, earnedSparks)); if (first) playSurge(srg, earnedXp, earnedSparks); }
    // Stocking Stuffers (Dec 21 2026): the surprise bonus the server already rolled and paid for this paid pack.
    if (stk) { row.append(stockingNode(stk)); if (first) playStocking(stk); }
    // New Year's Eve Party Poppers (Dec 31 2026): what this pack's popper held (cardbit-site-party.js).
    if (ppr) { row.append(window.CardbitParty.node(ppr)); if (window.CardbitParty.take(openingId)) window.CardbitParty.play(ppr); }
    // Pick a Present (Dec 22 2026): three hidden presents; the picker opens by itself the first time.
    if (pres) { row.append(presentNode(openingId, pres)); if (first) playPresent(openingId, pres, true); }
    // Christmas Eve (Dec 24 2026): a Golden Ticket and/or a Sealed Pack Drop this pack won (rolled once on the server).
    if (xm) { for (const n of xmasNodes(xm)) row.append(n); if (xmTake(openingId)) playXmas(xm); }
    // Free Pack Chance (Dec 26 2026): this pack came with a Free Pack; a Free Pack's own results point to the next one waiting.
    if (fpk) { row.append(freePackNode([fpk])); if (fpkTake(openingId) && fpk.state === 'waiting') playFreePacks(1, fpk.grail); }
    else if (more) row.append(freePackNode([{ state: 'waiting' }], more));
    // Holiday Tree (Dec 2026): the ornament this pack hung.
    if (orn) {
      const o = el('a', 'cbpr-ornament'); o.href = '/rewards';
      const pic = el('img'); pic.alt = ''; pic.width = 34; pic.height = 34; pic.src = orn.url;
      const text = el('div');
      text.append(el('b', '', orn.name + ' Ornament'),
        el('small', '', orn.n >= orn.goal ? 'Your Holiday Tree Is Full! Claim Baublebit in Rewards.' : 'Ornament ' + orn.n + ' of ' + orn.goal + ' on Your Holiday Tree.'));
      o.append(pic, text);
      row.append(o);
    }
    if (!row.children.length) return null;
    box.append(row);
    return box;
  }
  function sparksIcon() { return window.cardbitAssets?.['sparks.svg'] || '/site/assets/cardbit-sparks.svg'; }
  /* Power Surge reveal (Dec 30 2026): once the cards spread, the meter spins through the multipliers, lands on the one the
     server rolled when the pack was bought, and leaves by itself (tap anywhere to skip). Plays once per pack; more than
     three waiting (a big multi-buy) play as one with the best of them. Reduced motion shows the result right away. */
  const srgQueue = []; let srgBusy = false;
  const SURGE_STEPS = [2, 3, 5, 10];
  const surgeGain = (xp, sparks) => [xp ? '+' + fmt(xp) + ' XP' : '', sparks ? '+' + fmt(sparks) + ' Sparks' : ''].filter(Boolean).join(' · ');
  function playSurge(srg, xp, sparks) {
    srgQueue.push({ x: Number(srg.x) || 2, xp, sparks });
    if (!srgBusy) { srgBusy = true; setTimeout(nextSurge, 700); }
  }
  function nextSurge() {
    if (!srgQueue.length) { srgBusy = false; return; }
    const batch = srgQueue.length > 3 ? srgQueue.splice(0) : [srgQueue.shift()];
    const best = Math.max(...batch.map(b => b.x)), still = reduced();
    const ov = el('div', 'cbsg is-x' + best + (still ? ' is-still is-hit' : ''));
    const stage = el('div', 'cbsg-stage');
    const art = el('img', 'cbsg-art'); art.alt = ''; art.width = 512; art.height = 512; art.src = '/site/img/events/power-surge.webp';
    const num = el('b', 'cbsg-num', still ? best + '×' : '2×'); num.setAttribute('aria-hidden', 'true');
    const core = el('div', 'cbsg-core'); core.append(el('span', 'cbsg-ring'), art, num);
    const steps = el('div', 'cbsg-steps'); steps.setAttribute('aria-hidden', 'true');
    for (const x of SURGE_STEPS) steps.append(el('span', still && x === best ? 'is-on' : '', x + '×'));
    const out = el('div', 'cbsg-out'); out.setAttribute('role', 'status'); out.setAttribute('aria-live', 'polite');
    stage.append(el('small', 'cbsg-kicker', 'Power Surge'), core, steps, out);
    ov.append(stage);
    const timers = [];
    let done = false;
    const say = () => {
      num.textContent = best + '×';
      [...steps.children].forEach((c, i) => c.classList.toggle('is-on', SURGE_STEPS[i] === best));
      ov.classList.add('is-hit');
      out.append(el('b', '', batch.length > 1 ? 'Best Surge: ' + best + '×' : best + '× XP' + (batch[0].sparks ? ' and Sparks' : '')),
        el('small', '', (batch.length > 1 ? batch.length + ' Packs: ' : '') + surgeGain(batch.reduce((n, b) => n + b.xp, 0), batch.reduce((n, b) => n + b.sparks, 0))));
    };
    const onKey = e => { if (e.key === 'Escape') close(); };
    const close = () => {
      if (done) return; done = true;
      timers.forEach(clearTimeout);
      document.removeEventListener('keydown', onKey);
      ov.classList.add('is-out');
      setTimeout(() => { ov.remove(); nextSurge(); }, 300);
    };
    ov.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.append(ov);
    if (still) { say(); timers.push(setTimeout(close, 2600)); return; }
    // The steps light up in turn, slower and slower, and always end on the rolled one.
    const end = SURGE_STEPS.indexOf(best), hops = 8 + (end < 0 ? 0 : end);
    let at = 0, wait = 250;
    for (let i = 0; i <= hops; i++) {
      timers.push(setTimeout(() => {
        const x = SURGE_STEPS[i % 4];
        num.textContent = x + '×';
        [...steps.children].forEach((c, n) => c.classList.toggle('is-on', n === i % 4));
      }, at = (i ? at : 0) + wait));
      wait = 70 + i * i * 3;
    }
    timers.push(setTimeout(say, at + 380), setTimeout(close, at + 380 + (best >= 5 ? 2600 : 1900)));
  }
  function surgeNode(srg, xp, sparks) {
    const x = Number(srg.x) || 2, n = el('div', 'cbpr-stocking cbpr-surge is-x' + x);
    const icon = el('img'); icon.alt = ''; icon.width = 34; icon.height = 34; icon.src = '/site/img/events/power-surge.webp';
    const text = el('div');
    // Phones have no room for the words next to the XP bar: there the XP bar gets its own line and the tile is the bolt and "3×".
    const line = el('b', '', x + '×'); line.append(el('span', 'cbpr-surge-what', ' ' + (sparks ? 'XP and Sparks' : 'XP')));
    text.append(el('small', 'cbpr-stocking-kicker', 'Power Surge'), line,
      el('small', '', 'Already in the ' + (sparks ? 'XP and Sparks' : 'XP') + ' From This Pack.'));
    n.append(icon, text);
    return n;
  }
  /* Stocking Stuffers reveal (Trevor, Dec 21 2026: "a separate animation that happens after the card reveal. It doesnt
     need a separate click"): once the cards spread, a stocking drops in, shakes, bursts open and shows the bonus, then
     leaves by itself (tap anywhere to skip). Multi-pack orders play one after another; a long run shows one total. */
  const stkQueue = []; let stkBusy = false;
  function stockingLine(stk) {
    const amt = fmt(stk.amount);
    return stk.kind === 'sparks' ? '+' + amt + ' Bonus Sparks' : stk.kind === 'xp' ? '+' + amt + ' Bonus XP'
      : stk.kind === 'bits' || stk.kind === 'bits_big' ? '+' + amt + ' Bonus Cardbits' : 'A Free Pack!';
  }
  function playStocking(stk) {
    stkQueue.push(stk);
    if (!stkBusy) setTimeout(nextStocking, 700);
  }
  function nextStocking() {
    if (!stkQueue.length) { stkBusy = false; return; }
    stkBusy = true;
    // More than three waiting (a big multi-buy): one stocking with every bonus listed.
    const batch = stkQueue.length > 3 ? stkQueue.splice(0) : [stkQueue.shift()];
    const big = batch.some(x => x.kind === 'bits_big' || x.kind === 'free_pack');
    const ov = el('div', 'cbsk' + (big ? ' is-big' : '') + (reduced() ? ' is-still' : ''));
    ov.setAttribute('role', 'status'); ov.setAttribute('aria-live', 'polite');
    const stage = el('div', 'cbsk-stage');
    // ChatGPT-made reveal video (drop, shake, burst); the bonus card pops out above it.
    let sock;
    if (reduced()) { sock = el('img', 'cbsk-sock'); sock.alt = ''; sock.src = '/site/img/events/stocking.webp'; sock.width = 320; sock.height = 320; }
    else {
      sock = el('video', 'cbsk-vid');
      sock.muted = true; sock.defaultMuted = true; sock.playsInline = true; sock.autoplay = true; sock.preload = 'auto';
      sock.setAttribute('muted', ''); sock.setAttribute('playsinline', ''); sock.setAttribute('aria-hidden', 'true');
      for (const [src, type] of [['/site/img/events/stocking-reveal.webm', 'video/webm'], ['/site/img/events/stocking-reveal.mp4', 'video/mp4']]) {
        const so = document.createElement('source'); so.src = src; so.type = type; sock.append(so);
      }
    }
    const burst = el('span', 'cbsk-burst'); burst.setAttribute('aria-hidden', 'true');
    const prize = el('div', 'cbsk-prize');
    const icon = el('img'); icon.alt = ''; icon.width = 56; icon.height = 56;
    const k = batch.length === 1 ? batch[0].kind : 'bits';
    icon.src = k === 'sparks' ? sparksIcon() : (window.cardbitAssets?.['bits-card-emblem.png'] || sparksIcon());
    prize.append(el('small', 'cbsk-kicker', batch.length === 1 ? 'Stocking Stuffer' : batch.length + ' Stocking Stuffers'), icon);
    if (batch.length === 1) prize.append(el('b', '', stockingLine(batch[0])));
    else { const ul = el('ul'); for (const x of batch) ul.append(el('li', '', stockingLine(x))); prize.append(ul); }
    if (batch.some(x => x.kind === 'free_pack')) prize.append(el('small', 'cbsk-note', 'Your Free Pack Opens Next'));
    stage.append(burst, sock, prize);
    ov.append(stage);
    let done = false;
    const close = () => {
      if (done) return; done = true;
      ov.classList.add('is-out');
      setTimeout(() => { ov.remove(); nextStocking(); }, 350);
    };
    ov.addEventListener('click', close);
    document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { document.removeEventListener('keydown', esc); close(); } });
    document.body.append(ov);
    if (sock.tagName === 'VIDEO') { const p = sock.play(); if (p && p.catch) p.catch(() => {}); }
    setTimeout(close, reduced() ? 2600 : (batch.length > 1 ? 5000 : 4200));
  }
  function stockingNode(stk) {
    const free = stk.kind === 'free_pack';
    const n = el(free ? 'button' : 'div', 'cbpr-stocking is-' + String(stk.kind || '').replace(/[^a-z_]/g, ''));
    if (free) { n.type = 'button'; n.setAttribute('data-cbw-open', 'topup'); }
    const icon = el('img'); icon.alt = ''; icon.width = 34; icon.height = 34;
    icon.src = stk.kind === 'sparks' ? sparksIcon() : (window.cardbitAssets?.['bits-card-emblem.png'] || sparksIcon());
    const text = el('div');
    const amt = fmt(stk.amount);
    const head = stk.kind === 'sparks' ? '+' + amt + ' Bonus Sparks'
      : stk.kind === 'xp' ? '+' + amt + ' Bonus XP'
      : stk.kind === 'bits' || stk.kind === 'bits_big' ? '+' + amt + ' Bonus Cardbits'
      : 'A Free Pack!';
    const sub = free ? 'Tap to Open Your Free Pack. It Waits in Your Account for 7 Days.'
      : stk.kind === 'bits_big' ? 'Big Stocking! Added to Your Balance.'
      : stk.kind === 'bits' ? 'Added to Your Balance.'
      : stk.kind === 'xp' ? 'Added to Your Level.'
      : 'Added to Your Sparks.';
    text.append(el('small', 'cbpr-stocking-kicker', 'Stocking Stuffer'), el('b', '', head), el('small', '', sub));
    n.append(icon, text);
    return n;
  }
  /* Pick a Present (Trevor, Dec 21 2026: "It will work similarly to the stocking stuffer, just gives the player a
     choice (which is still random)"). After the cards spread, three wrapped presents drop in. The server filled all three
     when the pack was bought and keeps them hidden; tapping one asks the server to open it (once, under the account
     lock), then the other two open too so you see what they held. Escape or Pick Later leaves it on the pack results.
     Skip All goes straight to the combined summary, so the packs still waiting get one picker there: the present you
     tap is opened in every one (Dec 22 2026: that summary used to say nothing, and the presents sat unseen). */
  const presQueue = []; let presBusy = false;
  const presKnown = new Map(); // openingId -> the picked present, for pages still holding the opening from before the pick
  const presLater = new Set(); // Pick Later on this visit: keep the tile, don't open the picker again by itself
  const presNow = (id, pres) => presKnown.get(String(id)) || pres;
  const presLive = pres => !!pres && pres.picked == null && Date.parse(pres.expiresAt) > Date.now();
  const PRESENT_ART = '/site/img/events/present.webp';
  function presentVideo(clip) {
    const v = el('video', 'cbgp-vid');
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = 'auto';
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
    setVid(v, clip, false);
    return v;
  }
  // Reward card (ChatGPT-made card art per kind, Dec 21 2026); the amount is printed on the card's plaque.
  const REWARD_ART = { sparks: 'sparks', xp: 'xp', bits: 'cardbits', bits_big: 'cardbits-big', free_pack: 'free-pack' };
  function rewardCard(g) {
    const kind = REWARD_ART[g.kind] ? g.kind : 'bits';
    const card = el('span', 'cbgp-card is-' + REWARD_ART[kind]);
    const art = el('img'); art.alt = ''; art.src = '/site/img/events/reward-' + REWARD_ART[kind] + '.webp'; art.width = 300; art.height = 400; art.decoding = 'async';
    const plaque = el('span', 'cbgp-plaque');
    if (kind === 'free_pack') plaque.append(el('b', '', g.count > 1 ? g.count + ' Free Packs' : 'Free Pack'), el('small', '', g.count > 1 ? 'Random Packs' : 'Random Pack'));
    else plaque.append(el('b', '', '+' + fmt(g.amount)), el('small', '', kind === 'sparks' ? 'Bonus Sparks' : kind === 'xp' ? 'Bonus XP' : 'Bonus Cardbits'));
    card.append(art, plaque);
    card.setAttribute('aria-label', g.count ? sumLine(g) : stockingLine(g));
    return card;
  }
  function playVid(v) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
  // Swap a gift's clip; atEnd shows the drop clip's last frame (the present at rest) after a failed pick.
  function setVid(v, clip, play, atEnd) {
    v.textContent = '';
    for (const [ext, type] of [['webm', 'video/webm'], ['mp4', 'video/mp4']]) {
      const so = document.createElement('source'); so.src = '/site/img/events/present-' + clip + '.' + ext; so.type = type; v.append(so);
    }
    v.load();
    if (atEnd) v.addEventListener('loadedmetadata', () => { v.currentTime = Math.max(0, v.duration - 0.05); }, { once: true });
    if (play) playVid(v);
  }
  // auto = the picker opening by itself after the cards spread, not a tap on the tile.
  function playPresent(openingId, pres, auto) {
    if (!presLive(presNow(openingId, pres))) return;
    playPresents([{ openingId: String(openingId), pres }], auto);
  }
  function playPresents(packs, auto) {
    if (!packs.length || presQueue.some(q => q.packs.some(p => packs.some(x => x.openingId === p.openingId)))) return;
    presQueue.push({ packs, auto: !!auto });
    if (!presBusy) { presBusy = true; setTimeout(nextPresent, auto ? 700 : 0); }
  }
  // This account's openings with a present still to pick (all of them, or only `ids`), oldest first.
  function presentsWaiting(ids) {
    const want = ids ? new Set(ids.map(String)) : null;
    let list = [];
    try { list = window.CardbitStoreContext?.state?.()?.openings || []; } catch { /* */ }
    return list.filter(o => o && !o.sealed && !o.reversed && (!want || want.has(String(o.id))) && presLive(presNow(o.id, o.rewards?.present)))
      .map(o => ({ openingId: String(o.id), pres: o.rewards.present })).reverse();
  }
  const PICK_MANY_MAX = 40; // server cap per request
  const pickWaiting = ids => playPresents(presentsWaiting(ids).slice(0, PICK_MANY_MAX));
  function setBalances(state) {
    const a = state?.account; if (!a) return;
    if (a.bits != null) for (const n of document.querySelectorAll('[data-wallet-balance]')) n.textContent = fmt(a.bits);
    if (a.sparks != null && !heldNow()) {
      const v = fmt(a.sparks);
      for (const n of document.querySelectorAll('[data-sparks-balance]')) n.textContent = v;
      for (const x of document.querySelectorAll('.cb-sparks-link')) x.setAttribute('aria-label', 'Sparks, Balance ' + v);
    }
  }
  /* Christmas Eve Golden Ticket + Sealed Pack Drop (Trevor, Dec 22 2026). The server already rolled this pack (weighted
     by its price, fixed supply) and, for a drop, already put the sealed pack in the vault. After the cards spread, one
     still card fades in (ChatGPT art, no motion beyond a fade; tap or Escape to close). A ticket's card has Pick Your
     Slab, which opens the vault picker. Preview rolls (staff) say nothing moved. */
  const GOLDEN_ART = '/site/img/events/golden-ticket.webp', DROP_ART = '/site/img/events/sealed-drop.webp';
  const xmTitle = d => String(d.title || 'Sealed Booster Pack');
  const xmList = xm => ({ tickets: xm.tickets || (xm.ticket ? [xm.ticket] : []), drops: xm.drops || (xm.drop ? [xm.drop] : []) });
  // A ticket this account already used (from the saved state), so its tile stops asking for a pick.
  function ticketUsed(n) {
    try { return (window.CardbitStoreContext?.state?.()?.xmasEve?.ticket?.mine?.used || []).some(u => u.n === n); } catch { return false; }
  }
  function xmasNodes(xm) {
    const out = [], { tickets, drops } = xmList(xm);
    if (tickets.length) {
      const one = tickets[0], preview = !!one.preview, used = !preview && tickets.every(t => ticketUsed(t.n));
      const n = el(used ? 'div' : 'button', 'cbpr-stocking cbpr-golden');
      if (!used) { n.type = 'button'; n.setAttribute('data-cb-golden-pick', ''); }
      const icon = el('img'); icon.alt = ''; icon.width = 34; icon.height = 34; icon.src = GOLDEN_ART;
      const text = el('div');
      text.append(el('small', 'cbpr-stocking-kicker', preview ? 'Staff Preview' : used ? 'Slab Picked' : 'Tap to Pick Your Slab'),
        el('b', '', preview ? 'Golden Ticket (Preview)' : tickets.length > 1 ? tickets.length + ' Golden Tickets!' : 'Golden Ticket #' + one.n + '!'),
        el('small', '', preview ? 'Staff Preview: No Real Ticket Was Used.' : used ? 'Your Slab Is in Your Vault.' : 'Choose Any Slab From the Golden Ticket Vault.'));
      n.append(icon, text); out.push(n);
    }
    if (drops.length) {
      const one = drops[0], many = drops.length > 1;
      const n = el('a', 'cbpr-stocking cbpr-drop'); n.href = '/vault';
      const icon = el('img'); icon.alt = ''; icon.width = 34; icon.height = 34; icon.src = one.image || DROP_ART;
      const text = el('div');
      text.append(el('small', 'cbpr-stocking-kicker', 'Sealed Pack Drop'), el('b', '', many ? drops.length + ' Sealed Booster Packs' : xmTitle(one)),
        el('small', '', one.preview ? 'Staff Preview: Nothing Was Moved.' : many ? 'Added to Your Vault.' : 'A Sealed Booster Pack, Added to Your Vault.'));
      n.append(icon, text); out.push(n);
    }
    return out;
  }
  /* The windows below sit on <body>, and the shop changes pages without a reload, so a window closes itself once the
     page behind it changes (Dec 24 2026: "It's Yours!" stayed on top of My Vault after See My Vault). */
  function closeOnPageChange(ov, close) {
    const at = location.pathname;
    const check = () => { if (!ov.isConnected) off(); else if (location.pathname !== at) { off(); close(); } };
    const off = () => { window.removeEventListener('cardbit:storefront-rendered', check); window.removeEventListener('popstate', check); };
    window.addEventListener('cardbit:storefront-rendered', check); window.addEventListener('popstate', check);
  }
  const xmQueue = []; let xmBusy = false;
  // Packs whose win hasn't been shown yet. Kept in this browser (Dec 24 2026), so a refresh in the middle of several
  // packs, or opening them later, still shows the window once.
  function unshown(key) {
    const ids = new Set((() => { try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } })());
    const save = () => { try { if (ids.size) localStorage.setItem(key, JSON.stringify([...ids].slice(-200))); else localStorage.removeItem(key); } catch { /* private mode: this visit only */ } };
    return [id => { ids.add(String(id)); save(); }, id => { const had = ids.delete(String(id)); if (had) save(); return had; }];
  }
  const [xmAdd, xmTake] = unshown('cbXmasNew'), [fpkAdd, fpkTake] = unshown('cbFreePackNew');
  // A ticket already used from the "Use Your Golden Ticket" bar needs no window; a sealed pack won with it still does.
  const xmLeft = xm => { const { tickets, drops } = xmList(xm); return { tickets: tickets.filter(t => t.preview || !ticketUsed(t.n)), drops }; };
  function playXmas(xm) { const left = xmLeft(xm); if (!left.tickets.length && !left.drops.length) return; xmQueue.push(left); if (!xmBusy) { xmBusy = true; setTimeout(nextXmas, 900); } }
  function nextXmas() {
    const xm = xmQueue.shift();
    if (!xm) { xmBusy = false; return; }
    xmBusy = true;
    const { tickets, drops } = xm, ticket = tickets[0], drop = drops[0], many = drops.length > 1;
    const pick = !!ticket && !ticket.preview;
    const ov = el('div', 'cbxm' + (reduced() ? ' is-still' : ''));
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', ticket ? 'Golden Ticket' : 'Sealed Pack Drop');
    const card = el('div', 'cbxm-card');
    if (!ticket && many) {
      const pics = el('div', 'cbxm-pics');
      for (const d of drops.slice(0, 5)) { const i = el('img'); i.alt = xmTitle(d); i.src = d.image || DROP_ART; pics.append(i); }
      card.append(pics);
    } else {
      const pic = el('img', 'cbxm-art'); pic.alt = ''; pic.src = ticket ? GOLDEN_ART : (drop.image || DROP_ART);
      card.append(pic);
    }
    const h = el('h2', '', !ticket ? 'Sealed Pack Drop!' : ticket.preview ? 'Golden Ticket (Preview)' : tickets.length > 1 ? 'You Found ' + tickets.length + ' Golden Tickets!' : 'You Found Golden Ticket #' + ticket.n + '!');
    const p = el('p', '', ticket ? (tickets.length > 1 ? 'Pick a Slab From the Golden Ticket Vault for Each One. They Go Straight to Your Vault.' : 'Pick Any Slab From the Golden Ticket Vault. It Goes Straight to Your Vault.')
      : drop.preview ? xmTitle(drop) + ' (Staff Preview: Nothing Moved).'
      : many ? drops.length + ' Sealed Booster Packs Are in Your Vault Now. Keep Them, Ship Them or Sell Them Back.'
      : xmTitle(drop) + ' Is in Your Vault Now. Keep It, Ship It or Sell It Back.');
    card.append(h, p);
    if (ticket && drop) card.append(el('p', 'cbxm-also', many ? 'You Also Got ' + drops.length + ' Sealed Booster Packs. They\u2019re in Your Vault.' : 'You Also Got a ' + xmTitle(drop) + '. It\u2019s in Your Vault.'));
    const row = el('div', 'cbxm-row');
    const close = () => { if (!ov.isConnected) return; ov.remove(); document.removeEventListener('keydown', onKey); setTimeout(nextXmas, 250); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    if (pick) { const go = el('button', 'cb-primary', 'Pick Your Slab'); go.type = 'button'; go.addEventListener('click', () => { close(); openGoldenPicker(); }); row.append(go); }
    const later = el('button', pick ? 'cb-secondary' : 'cb-primary', pick ? 'Pick Later' : 'Nice!'); later.type = 'button'; later.addEventListener('click', close); row.append(later);
    if (!ticket && !drop.preview) { const see = el('a', 'cb-secondary', 'See My Vault'); see.href = '/vault'; row.append(see); }
    card.append(row); ov.append(card);
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
    document.addEventListener('keydown', onKey);
    document.body.append(ov);
    closeOnPageChange(ov, close);
    (row.querySelector('.cb-primary') || later).focus();
  }
  // Skip All and the back-to-back summary: every prize these packs won, in one place, and one window for the ones not
  // shown yet (Dec 24 2026: that summary said nothing, so a winner who skipped never saw the ticket).
  window.CardbitXmas = Object.freeze({
    summary(slot, openingIds) {
      const want = new Set(openingIds.map(String));
      let list = [];
      try { list = (window.CardbitStoreContext?.state?.()?.openings || []).filter(o => o && want.has(String(o.id)) && !o.sealed && !o.reversed && o.rewards?.xmas).reverse(); } catch { /* */ }
      if (!slot || !list.length) return;
      const merge = os => ({ tickets: os.map(o => o.rewards.xmas.ticket).filter(Boolean), drops: os.map(o => o.rewards.xmas.drop).filter(Boolean) });
      const box = el('div', 'cbm-xmas'); box.append(...xmasNodes(merge(list)));
      slot.replaceWith(box);
      const unseen = list.filter(o => xmTake(o.id));
      if (unseen.length) playXmas(merge(unseen));
    },
  });
  /* Free Pack Chance (Trevor, Dec 25 2026: "a chance to pull a free random pack with every pack"). The server rolled it with
     the paid pack and the Free Pack already waits on the account. This only shows it: a tile on the results, and once,
     after the cards show, a window that goes straight to the Free Pack. */
  const FREE_ART = '/site/img/events/free-packs.webp';
  // A Grail Ticket (Jan 2 2027) is a Free Pack that is always a Grail Pack: same tile and window, its own words and wrapper.
  const grailArt = () => window.cardbitPackThumbs?.grail || FREE_ART;
  const freeWaiting = () => { try { const r = window.CardbitStoreContext?.state?.()?.account?.topupSpin?.ready; return r ? Math.max(1, Number(r.left) || 1) : 0; } catch { return 0; } };
  function freePackNode(list, ready) {
    const left = list.filter(f => f.state === 'waiting').length, n = ready || left || list.length;
    const node = el(left ? 'button' : 'div', 'cbpr-stocking cbpr-freepack'), icon = el('img'), text = el('div');
    if (left) { node.type = 'button'; node.setAttribute('data-cbw-open', 'topup'); }
    icon.alt = ''; icon.width = 34; icon.height = 34; icon.src = list.some(f => f.grail) ? grailArt() : FREE_ART;
    text.append(el('small', 'cbpr-stocking-kicker', left ? 'Tap to Open' : 'Free Pack'),
      el('b', '', left ? (n > 1 ? n + ' Free Packs!' : 'You Won a Free Pack!') : n > 1 ? 'You Won ' + n + ' Free Packs' : 'You Won a Free Pack'),
      el('small', '', left ? (n > 1 ? 'They Wait in Your Account for 7 Days.' : 'It Waits in Your Account for 7 Days.') : list.every(f => f.state === 'opened') ? (n > 1 ? 'Already Opened. The Cards Are in Your Vault.' : 'Already Opened. The Card Is in Your Vault.') : 'The 7 Days to Open It Are Over.'));
    if (list.some(f => f.grail)) {
      text.querySelector('.cbpr-stocking-kicker').textContent = left ? 'Grail Ticket · Tap to Open' : 'Grail Ticket';
      if (n === 1) text.querySelector('b').textContent = left ? 'You Won a Free Grail Pack!' : 'You Won a Free Grail Pack';
    }
    if (ready) text.querySelector('b').textContent = n > 1 ? n + ' More Free Packs!' : 'Your Next Free Pack Is Ready';
    node.append(icon, text);
    return node;
  }
  // Moved on before it came up (Open Another, Skip to the next pack): never over the next opening. The banner, the account
  // menu and the window on the next page still have it.
  // While Pick a Prize is up for the same pack it waits its turn, never on top of the picker.
  function playFreePacks(n, grail, at = location.pathname) {
    setTimeout(() => {
      if (location.pathname !== at) return;
      if (presBusy) playFreePacks(n, grail, at); else showFreePacks(n, grail);
    }, 900);
  }
  function showFreePacks(n, grail) {
    // Opened from its tile already, or another window is up: the tile on the results still says it.
    if (!freeWaiting() || document.querySelector('dialog[open]')) return;
    const ov = el('div', 'cbxm cbxm-free' + (reduced() ? ' is-still' : ''));
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', n > 1 ? 'You Won ' + n + ' Free Packs' : grail ? 'You Found a Grail Ticket' : 'You Won a Free Pack');
    const card = el('div', 'cbxm-card'), pic = el('img', 'cbxm-art'), row = el('div', 'cbxm-row');
    pic.alt = ''; pic.src = grail ? grailArt() : FREE_ART;
    const go = el('button', 'cb-primary', n > 1 ? 'Open the First One' : grail ? 'Open My Grail Pack' : 'Open My Free Pack'), later = el('button', 'cb-secondary', 'Later');
    go.type = later.type = 'button'; row.append(go, later);
    card.append(pic, el('h2', '', grail ? 'You Found a Grail Ticket!' : n > 1 ? 'You Won ' + n + ' Free Packs!' : 'You Won a Free Pack!'),
      el('p', '', grail ? (n > 1 ? 'You Won ' + n + ' Free Packs, and the First One Is a Grail Pack. You Have 7 Days to Open Them.' : 'It Opens One Free Grail Pack. You Have 7 Days to Open It.') : (n > 1 ? 'Each One Is' : 'It’s') + ' Picked at Random From the Packs on Sale. You Have 7 Days to Open ' + (n > 1 ? 'Them.' : 'It.')), row);
    const close = () => { if (!ov.isConnected) return; ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') wait(); };
    const wait = () => { window.CardbitMultiPack?.laterFree?.(); close(); };
    go.addEventListener('click', () => { close(); window.CardbitMultiPack?.openFree?.(); });
    later.addEventListener('click', wait);
    ov.addEventListener('click', e => { if (e.target === ov) wait(); });
    document.addEventListener('keydown', onKey);
    ov.append(card); document.body.append(ov);
    closeOnPageChange(ov, close);
    go.focus();
  }
  // Skip All and the back-to-back summary: one tile for every Free Pack these packs won, one window for those not shown yet.
  window.CardbitFreePacks = Object.freeze({
    summary(slot, openingIds) {
      const want = new Set(openingIds.map(String));
      let won = [];
      try { won = (window.CardbitStoreContext?.state?.()?.openings || []).filter(o => o && want.has(String(o.id)) && !o.sealed && !o.reversed && o.rewards?.freePack); } catch { /* */ }
      if (!slot || !won.length) return;
      const box = el('div', 'cbm-xmas'); box.append(freePackNode(won.map(o => o.rewards.freePack)));
      slot.replaceWith(box);
      const unseen = won.filter(o => fpkTake(o.id) && o.rewards.freePack.state === 'waiting');
      if (unseen.length) playFreePacks(unseen.length, unseen.some(o => o.rewards.freePack.grail));
    },
  });
  /* The vault picker: every slab still in the Golden Ticket Vault (read fresh), most valuable first. The server move is
     conditional, so if two winners tap the same slab at once, the second gets "Someone just picked that slab". */
  let pickerOpen = false;
  async function openGoldenPicker() {
    if (pickerOpen) return; pickerOpen = true;
    const ov = el('div', 'cbxm cbxm-pick'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Pick Your Slab');
    const card = el('div', 'cbxm-card cbxm-wide');
    const h = el('h2', '', 'Pick Your Slab'), note = el('p', 'cbxm-note', 'Loading the Golden Ticket Vault…');
    const grid = el('div', 'cbxm-grid'), x = el('button', 'cbxm-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close');
    card.append(x, h, note, grid); ov.append(card); document.body.append(ov);
    const close = () => { ov.remove(); pickerOpen = false; document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey); x.addEventListener('click', close);
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
    closeOnPageChange(ov, close);
    let st = null;
    try { st = await readState(); } catch { /* */ }
    const t = st?.xmasEve?.ticket;
    if (!t || !t.mine || !t.mine.unused || !Array.isArray(t.vault)) { note.textContent = 'You Don\u2019t Have a Golden Ticket to Use Right Now.'; return; }
    note.textContent = 'You Have ' + t.mine.unused + ' Golden Ticket' + (t.mine.unused > 1 ? 's' : '') + '. Tap a Slab, Then Confirm. It Goes Straight to Your Vault.';
    for (const v of t.vault) {
      const b = el('button', 'cbxm-slab'); b.type = 'button';
      const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.src = v.image || '';
      b.append(img, el('b', '', v.name), el('small', '', v.grade));
      b.addEventListener('click', async () => {
        if (b.classList.contains('is-confirm')) {
          for (const o of grid.querySelectorAll('button')) o.disabled = true;
          note.textContent = 'Adding It to Your Vault…';
          try {
            const body = await action({ action: 'golden-pick', id: v.id, requestId: crypto.randomUUID() });
            const ctx = window.CardbitStoreContext;
            if (ctx && body.state) { try { ctx.setState(body.state); } catch { /* */ } }
            card.classList.remove('cbxm-wide'); card.scrollTop = 0;
            const pic = el('img', 'cbxm-won'); pic.alt = ''; pic.src = v.image || '';
            h.textContent = 'It\u2019s Yours!';
            note.textContent = (body.golden?.copy?.title || v.title) + ' Is in Your Vault Now. Keep It, Ship It or Sell It Back.';
            const row = el('div', 'cbxm-row'), left = body.state?.xmasEve?.ticket?.mine?.unused || 0;
            const go = el('a', 'cb-primary', 'See My Vault'); go.href = '/vault'; row.append(go);
            if (left) { const more = el('button', 'cb-secondary', 'Pick Another Slab'); more.type = 'button'; more.addEventListener('click', () => { close(); openGoldenPicker(); }); row.append(more); }
            card.insertBefore(pic, h); grid.replaceWith(row); go.focus();
            // The results tile stops asking for a pick once every ticket is used.
            if (!left) for (const t of document.querySelectorAll('[data-cb-golden-pick]')) {
              t.removeAttribute('data-cb-golden-pick'); t.disabled = true;
              const k = t.querySelector('.cbpr-stocking-kicker'), sm = t.querySelector('small:last-child');
              if (k) k.textContent = 'Slab Picked'; if (sm && sm !== k) sm.textContent = 'Your Slab Is in Your Vault.';
            }
          } catch (e) {
            note.textContent = (e && e.message) || 'That Didn\u2019t Work. Try Again.';
            pickerOpen = false; close(); setTimeout(openGoldenPicker, 1200);
          }
          return;
        }
        for (const o of grid.querySelectorAll('.is-confirm')) { o.classList.remove('is-confirm'); o.lastChild.textContent = o.dataset.grade || ''; }
        b.dataset.grade = v.grade; b.classList.add('is-confirm'); b.lastChild.textContent = 'Tap Again to Confirm';
      });
      grid.append(b);
    }
  }
  document.addEventListener('click', e => { const t = e.target && e.target.closest && e.target.closest('[data-cb-golden-pick]'); if (t) { e.preventDefault(); openGoldenPicker(); } });
  // Opens present `index` in every pack of the picker, in one request. Picking again returns the first pick.
  async function pickIn(packs, index) {
    const ids = packs.map(p => p.openingId);
    const body = await action({ action: 'present-pick', id: ids[0], ...(ids.length > 1 ? { copyIds: ids } : {}), amount: index, requestId: crypto.randomUUID() });
    const got = body.presents || { [ids[0]]: body.present };
    for (const [id, pv] of Object.entries(got)) if (pv) presKnown.set(id, pv);
    const ctx = window.CardbitStoreContext;
    if (ctx && body.state) { try { ctx.setState(body.state); } catch { /* */ } }
    lastAccount = body.state?.account || lastAccount;
    setBalances(body.state);
    // Refresh the results tiles, the summary line and the banner in place.
    for (const [id, pv] of Object.entries(got)) {
      if (pv) for (const n of document.querySelectorAll('[data-cbgp-tile="' + CSS.escape(id) + '"]')) n.replaceWith(presentNode(id, pv));
    }
    paintPresents();
    return ids.map(id => got[id]).filter(Boolean);
  }
  function nextPresent() {
    const item = presQueue.shift();
    if (!item) { presBusy = false; return; }
    presBusy = true;
    const batch = item.packs.filter(p => presLive(presNow(p.openingId, p.pres)));
    // Next Pack or Skip All tapped before the picker came up: don't cover the next opening. The summary offers it.
    const gone = item.auto && !batch.some(p => document.querySelector('[data-cbgp-tile="' + CSS.escape(p.openingId) + '"],[data-cbgp-group]'));
    if (!batch.length || gone) { nextPresent(); return; }
    const ov = el('div', 'cbgp' + (reduced() ? ' is-still' : ''));
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'cbgp-h');
    const box = el('div', 'cbgp-box');
    const kick = el('p', 'cbgp-kicker', batch.length > 1 ? 'Pick a Prize · ' + batch.length + ' Packs' : 'Pick a Prize');
    const h = el('h2', 'cbgp-h', batch.length > 1 ? 'Tap a Box for All ' + batch.length + ' Packs' : 'Tap a Box');
    h.id = 'cbgp-h';
    const status = el('p', 'cbgp-status'); status.setAttribute('aria-live', 'polite');
    const row = el('div', 'cbgp-row');
    const gifts = [];
    const still = reduced();
    if (!still) presentVideo('open'); // warm the open clip so a tap starts it at once
    for (let i = 0; i < 3; i++) {
      const b = el('button', 'cbgp-gift'); b.type = 'button'; b.style.setProperty('--i', i);
      b.setAttribute('aria-label', 'Prize Box ' + (i + 1));
      // ChatGPT-made clips (drop + open, Dec 21 2026); still picture for reduced motion.
      const art = still ? el('img', 'cbgp-img') : presentVideo('drop');
      if (still) { art.alt = ''; art.src = PRESENT_ART; art.width = 320; art.height = 320; art.decoding = 'async'; }
      else setTimeout(() => playVid(art), 150 + i * 220);
      const prize = el('span', 'cbgp-prize');
      b.append(art, prize);
      row.append(b); gifts.push(b);
    }
    const acts = el('div', 'cbgp-acts');
    const later = el('button', 'cb-secondary cbgp-later', 'Pick Later'); later.type = 'button';
    acts.append(later);
    const fine = el('p', 'cbgp-fine', 'Every Box Has a Prize Inside: Sparks, XP, Bonus Cardbits or a Free Pack.');
    const stage = el('div', 'cbgp-stage'); // the picked present's reward card rises here
    box.append(kick, h, stage, row, status, acts, fine);
    ov.append(box);
    let done = false, picking = false, opened = false;
    const close = () => {
      if (done) return; done = true;
      document.removeEventListener('keydown', onKey);
      if (!opened) for (const p of batch) presLater.add(p.openingId);
      ov.classList.add('is-out');
      setTimeout(() => { ov.remove(); nextPresent(); }, 300);
    };
    const onKey = e => { if (e.key === 'Escape' && !picking) close(); };
    document.addEventListener('keydown', onKey);
    later.addEventListener('click', close);
    // After the pick any tap closes it (Open My Free Pack also opens the Free Pack window via its data-cbw-open).
    ov.addEventListener('click', () => { if (opened) close(); });
    const fill = (b, g, mine) => {
      const pz = b.querySelector('.cbgp-prize'); pz.textContent = '';
      if (!g) return;
      pz.append(rewardCard(g));
      if (!mine) pz.append(el('small', 'cbgp-was', 'Was Inside'));
      b.classList.toggle('is-big', g.kind === 'bits_big' || g.kind === 'free_pack');
    };
    gifts.forEach((b, i) => b.addEventListener('click', async e => {
      e.stopPropagation();
      if (picking || opened) return;
      picking = true; ov.classList.add('is-picking'); b.classList.add('is-chosen');
      gifts.forEach(x => { x.disabled = true; });
      later.disabled = true;
      status.textContent = batch.length > 1 ? 'Opening Your Boxes…' : 'Opening Your Box…';
      // The open clip starts at once (shake, then burst at ~0.9 s); the prize labels pop when it bursts.
      const vid = b.querySelector('video.cbgp-vid'), t0 = performance.now();
      if (vid) setVid(vid, 'open', true);
      let results = [];
      try {
        results = await pickIn(batch, i);
      } catch (err) {
        if (vid) setVid(vid, 'drop', false, true);
        picking = false; ov.classList.remove('is-picking'); b.classList.remove('is-chosen');
        gifts.forEach(x => { x.disabled = false; }); later.disabled = false;
        status.textContent = (err && err.message) || 'That Box Didn\u2019t Open. Try Again.';
        return;
      }
      if (vid) { const wait = 1000 - (performance.now() - t0); if (wait > 0) await new Promise(r => setTimeout(r, wait)); }
      picking = false; opened = true; ov.classList.remove('is-picking'); ov.classList.add('is-open');
      h.textContent = batch.length > 1 ? 'Your Prizes' : 'Your Prize';
      if (batch.length === 1) {
        const pv = results[0];
        gifts.forEach((x, k) => { if (k !== pv?.picked) fill(x, pv?.gifts?.[k], false); });
        const g = pv?.gifts?.[pv.picked];
        if (g) { b.classList.toggle('is-big', g.kind === 'bits_big' || g.kind === 'free_pack'); stage.replaceChildren(rewardCard(g)); stage.classList.add('is-on'); }
        status.textContent = g ? 'You Got ' + stockingLine(g) : 'Box Opened.';
        if (g && g.kind === 'free_pack') {
          const go = el('button', 'cb-primary', 'Open My Free Pack'); go.type = 'button'; go.setAttribute('data-cbw-open', 'topup');
          acts.prepend(go);
        }
      } else {
        // Many packs: one reward card per kind with the total from every pack.
        const sums = presentSums(results);
        stage.replaceChildren(...sums.map(rewardCard)); stage.classList.add('is-on', 'is-many');
        status.textContent = 'You Opened ' + results.length + (results.length === 1 ? ' Box.' : ' Boxes.');
        if (sums.some(g => g.kind === 'free_pack')) {
          const go = el('button', 'cb-primary', 'Open My Free Pack'); go.type = 'button'; go.setAttribute('data-cbw-open', 'topup');
          acts.prepend(go);
        }
      }
      later.textContent = 'Done'; later.disabled = false; later.focus();
      setTimeout(close, batch.length > 1 ? 10000 : reduced() ? 6000 : 7000);
    }));
    // Inside the store root so the site's button styles apply (the overlay is fixed, full screen).
    document.body.append(ov);
    box.tabIndex = -1; setTimeout(() => box.focus({ preventScroll: true }), 50); // Tab reaches the presents; no ring until then
  }
  // Picked presents added up per kind (both Bonus Cardbits sizes together), for one picker over many packs.
  function presentSums(views) {
    const by = new Map();
    for (const pv of views) {
      const g = pv?.gifts?.[pv.picked]; if (!g) continue;
      const k = g.kind === 'bits_big' ? 'bits' : g.kind, s = by.get(k) || { kind: g.kind, amount: 0, count: 0 };
      if (g.kind === 'bits_big') s.kind = g.kind;
      s.amount += Number(g.amount) || 0; s.count++; by.set(k, s);
    }
    return ['free_pack', 'bits', 'sparks', 'xp'].map(k => by.get(k)).filter(Boolean);
  }
  const sumLine = g => g.kind === 'free_pack' ? (g.count > 1 ? g.count + ' Free Packs' : 'a Free Pack')
    : '+' + fmt(g.amount) + (g.kind === 'sparks' ? ' Bonus Sparks' : g.kind === 'xp' ? ' Bonus XP' : ' Bonus Cardbits');
  // The presents line on the combined summary of a multi-pack opening.
  function groupNode(ids) {
    const waiting = presentsWaiting(ids), want = new Set(ids);
    let list = [];
    try { list = window.CardbitStoreContext?.state?.()?.openings || []; } catch { /* */ }
    const picked = list.filter(o => want.has(String(o.id))).map(o => presNow(o.id, o.rewards?.present)).filter(p => p && p.picked != null);
    if (!waiting.length && !picked.length) return null;
    const sums = presentSums(picked), free = !waiting.length && sums.some(g => g.kind === 'free_pack');
    const n = el(waiting.length || free ? 'button' : 'div', 'cbpr-stocking cbpr-present cbgp-group' + (waiting.length ? ' is-waiting' : ''));
    n.setAttribute('data-cbgp-group', ids.join('.'));
    if (waiting.length) { n.type = 'button'; n.addEventListener('click', () => pickWaiting(ids)); }
    else if (free) { n.type = 'button'; n.setAttribute('data-cbw-open', 'topup'); }
    const icon = el('img'); icon.alt = ''; icon.width = 34; icon.height = 34; icon.src = PRESENT_ART;
    const text = el('div'), many = waiting.length > 1;
    text.append(el('small', 'cbpr-stocking-kicker', 'Pick a Prize'),
      el('b', '', waiting.length ? (many ? waiting.length + ' Prizes Are Waiting' : 'Your Prize Is Waiting') : 'You Got ' + sums.map(sumLine).join(', ')),
      el('small', '', waiting.length ? (many ? 'Tap to Pick One for All ' + waiting.length + ' Packs.' : 'Three Boxes, One Is Yours. Tap to Pick.')
        : free ? 'Tap to Open Your Free Pack. It Waits in Your Account for 7 Days.' : 'Added to Your Account.'));
    n.append(icon, text);
    return n;
  }
  // Presents Waiting banner (Home, the pack shelf, My Packs), the saved opening's tile and the summary line.
  function paintPresents() {
    for (const n of document.querySelectorAll('[data-cbgp-group]')) { const f = groupNode(n.getAttribute('data-cbgp-group').split('.')); if (f) n.replaceWith(f); else n.remove(); }
    const root = document.querySelector('#cardbit-store'), main = root?.querySelector('#cb-stage');
    for (const slot of root?.querySelectorAll('[data-cbgp-slot]') || []) {
      const id = slot.getAttribute('data-cbgp-slot');
      let o = null; try { o = (window.CardbitStoreContext?.state?.()?.openings || []).find(x => String(x.id) === id); } catch { /* */ }
      const pres = presNow(id, o?.rewards?.present);
      slot.replaceChildren(...(pres ? [presentNode(id, pres)] : []));
    }
    const old = root?.querySelector('[data-cbgp-banner]');
    const waiting = main && /^\/(packs|account\/openings)?\/?$/.test(location.pathname) ? presentsWaiting() : [];
    if (!waiting.length) { old?.remove(); return; }
    if (old && old.getAttribute('data-cbgp-banner') === String(waiting.length)) return;
    old?.remove();
    const many = waiting.length > 1, by = new Date(Math.min(...waiting.map(w => Date.parse(w.pres.expiresAt))));
    const box = el('section', 'cbw-pack cbgp-banner'); box.setAttribute('data-cbgp-banner', String(waiting.length)); box.setAttribute('aria-label', 'Prizes Waiting');
    const copy = el('div', 'cbw-pack-copy');
    copy.append(el('p', 'cbw-pack-kicker', 'Pick a Prize'), el('h2', '', many ? waiting.length + ' Prizes Are Waiting' : 'Your Prize Is Waiting'),
      el('p', '', (many ? 'Pick One Box and It Opens in All ' + Math.min(waiting.length, PICK_MANY_MAX) + ' Packs.' : 'Three Boxes, One Is Yours.') + ' Pick by ' + by.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) + '.'));
    const go = el('button', 'cb-primary', many ? 'Pick My Prizes' : 'Pick My Prize'); go.type = 'button'; go.addEventListener('click', () => pickWaiting());
    box.append(copy, go);
    main.prepend(box);
  }
  window.addEventListener('cardbit:storefront-rendered', () => requestAnimationFrame(paintPresents));
  // Mystery Bonus (Trevor, Dec 31 2026): one box after a $25+ top-up. The bonus is already on the account; opening the box
  // only shows it. A modal window of its own, because the Buy window under it is one. Resolves when it closes.
  function mysteryBox({ bits, pct }) {
    return new Promise(resolve => {
      const still = reduced(), from = document.activeElement;
      const ov = el('dialog', 'cbgp cbmyst' + (still ? ' is-still' : '')); ov.setAttribute('aria-labelledby', 'cbmyst-h');
      const box = el('div', 'cbgp-box'), h = el('h2', 'cbgp-h', 'Open Your Mystery Bonus'); h.id = 'cbmyst-h';
      const status = el('p', 'cbgp-status', 'Tap the Box.'); status.setAttribute('aria-live', 'polite');
      const row = el('div', 'cbgp-row cbmyst-row'), b = el('button', 'cbgp-gift'); b.type = 'button'; b.setAttribute('aria-label', 'Open the Box');
      const art = still ? el('img', 'cbgp-img') : presentVideo('drop');
      if (still) { art.alt = ''; art.src = PRESENT_ART; art.width = 320; art.height = 320; } else { presentVideo('open'); setTimeout(() => playVid(art), 150); }
      b.append(art); row.append(b);
      const stage = el('div', 'cbgp-stage'), acts = el('div', 'cbgp-acts'), go = el('button', 'cb-primary', 'Open It'); go.type = 'button';
      acts.append(go);
      box.append(el('p', 'cbgp-kicker', 'Mystery Bonus'), h, stage, row, status, acts); ov.append(box);
      let opened = false, done = false;
      const close = () => { if (done) return; done = true; if (ov.open) ov.close(); ov.remove(); from?.focus?.({ preventScroll: true }); resolve(); };
      const open = async () => {
        if (opened) return; opened = true; b.disabled = go.disabled = true; b.classList.add('is-chosen'); ov.classList.add('is-picking');
        if (!still) { setVid(art, 'open', true); await new Promise(r => setTimeout(r, 1000)); }
        if (done) return;
        const big = pct >= 30;
        ov.classList.remove('is-picking'); ov.classList.add('is-open'); b.classList.toggle('is-big', big);
        stage.replaceChildren(rewardCard({ kind: big ? 'bits_big' : 'bits', amount: bits })); stage.classList.add('is-on');
        h.textContent = pct ? '+' + pct + '% Bonus!' : 'Your Mystery Bonus';
        status.textContent = '+' + fmt(bits) + ' Bonus Cardbits Added to Your Account.';
        go.textContent = 'Continue'; go.disabled = false; go.focus();
      };
      b.addEventListener('click', open);
      go.addEventListener('click', () => opened ? close() : open());
      ov.addEventListener('cancel', e => { e.preventDefault(); close(); });
      (document.querySelector('#cardbit-store') || document.body).append(ov);
      ov.showModal(); go.focus({ preventScroll: true });
    });
  }
  window.CardbitPresents = Object.freeze({
    mystery: mysteryBox,
    // Fills `slot` on the combined summary; the picker opens by itself for packs that never showed theirs.
    summary(slot, openingIds) {
      const ids = openingIds.map(String), n = groupNode(ids);
      if (!n) return;
      slot.replaceWith(n);
      const unseen = presentsWaiting(ids).filter(p => !presLater.has(p.openingId));
      if (unseen.length) playPresents(unseen.slice(0, PICK_MANY_MAX), true);
    },
  });
  function presentNode(openingId, was) {
    const pres = presNow(openingId, was);
    const picked = pres && pres.picked != null ? pres.gifts?.[pres.picked] : null;
    const free = picked?.kind === 'free_pack';
    const live = !picked && pres && Date.parse(pres.expiresAt) > Date.now();
    const n = el(live || free ? 'button' : 'div', 'cbpr-stocking cbpr-present' + (picked ? ' is-' + String(picked.kind || '').replace(/[^a-z_]/g, '') : ' is-waiting'));
    n.setAttribute('data-cbgp-tile', String(openingId));
    if (live) { n.type = 'button'; n.addEventListener('click', () => playPresent(openingId, pres)); }
    if (free) { n.type = 'button'; n.setAttribute('data-cbw-open', 'topup'); }
    const icon = el('img'); icon.alt = ''; icon.width = 34; icon.height = 34; icon.src = PRESENT_ART;
    const text = el('div');
    const head = picked ? stockingLine(picked) : live ? 'Pick Your Prize' : 'Prize Expired';
    const sub = picked ? (free ? 'Tap to Open Your Free Pack. It Waits in Your Account for 7 Days.' : 'Box ' + (pres.picked + 1) + ' of ' + (pres.count || 3) + '. Added to Your Account.')
      : live ? 'Three Boxes, One Is Yours. Tap to Pick.' : 'This Prize Wasn\u2019t Picked in Time.';
    text.append(el('small', 'cbpr-stocking-kicker', 'Pick a Prize'), el('b', '', head), el('small', '', sub));
    n.append(icon, text);
    return n;
  }
  // While a just-opened pack is still face down, the header keeps the old Sparks balance so it can't
  // hint at the pull (Sparks only come when the pull is under the pack price).
  // `holding` = the packs from the newest purchase still face down. A pack left early (Dec 29 2026: "sparks balance
  // seems stuck") stops counting once the collector leaves the opening or buys again; before, it kept the header one
  // pack behind until a reload. A card page keeps the hold, because Back returns to the rest of the packs.
  let heldSparks = null, holdSeen = false;
  const holding = new Set();
  const OPENING_PATH = /^\/(openings\/[^/]+\/reveal|rip\/)/, CARD_PATH = /^\/binder\/[^/]+/;
  function holdSparks(ids, before) {
    if (before?.sparks == null) return;
    holding.clear();
    for (const id of ids) holding.add(String(id));
    heldSparks = before.sparks; holdSeen = false;
  }
  function letGo() { holding.clear(); heldSparks = null; holdSeen = false; }
  function heldNow() {
    if (heldSparks == null) return false;
    if (OPENING_PATH.test(location.pathname)) holdSeen = true;
    else if (holdSeen && !CARD_PATH.test(location.pathname)) letGo();
    return heldSparks != null;
  }
  // Packs whose cards this browser has shown (newest 120): unlock toasts wait for the others (cardbit-site-unlocks.js).
  function markShown(ids) {
    try {
      const now = ids.map(String);
      localStorage.setItem('cbu-shown', JSON.stringify([...now, ...(JSON.parse(localStorage.getItem('cbu-shown')) || []).filter(id => !now.includes(id))].slice(0, 120)));
    } catch { /* private mode */ }
  }
  // True from the tap on a buy until just after its reply, when the opening takes over the page.
  const BUYS = new Set(['open', 'open-many', 'reveal', 'welcome-open', 'topup-spin-open']);
  let buys = 0;
  window.CardbitRevealRewards = Object.freeze({
    buying: () => buys > 0,
    node(opening) {
      if (opening) markShown([opening.id]);
      const acct = lastAccount;
      if (!opening || !acct) return null;
      const box = rewardsNode(opening.id, opening.rewards, acct.level || null, acct.sparks != null, opening.free === true && !opening.welcome);
      holding.delete(String(opening.id));
      if (!holding.size && heldSparks != null) {
        letGo();
        const v = fmt(acct.sparks);
        for (const n of document.querySelectorAll('[data-sparks-balance]')) n.textContent = v;
        for (const a of document.querySelectorAll('.cb-sparks-link')) a.setAttribute('aria-label', 'Sparks, Balance ' + v);
      }
      return box;
    },
    shownSparks: n => (heldNow() ? heldSparks : n),
    // For CardbitSparks.sync() (cardbit-site-appnav.js). It takes a ticket before it asks the server; an answer that crossed
    // a purchase returns null (ask again later). Otherwise the page keeps the new balance and gets the number to show.
    sparksTicket: () => actionSeq,
    sparksNow(n, ticket) {
      if (buys > 0 || ticket !== actionSeq) return null;
      const own = window.CardbitStoreContext?.state?.()?.account;
      if (lastAccount) lastAccount.sparks = n;
      if (own) own.sparks = n;
      return heldNow() ? heldSparks : n;
    },
    // Skip All / combined summary: everything is face up, so stop holding the header Sparks balance.
    release(shownIds = []) {
      markShown(shownIds);
      fresh.clear();
      try { window.dispatchEvent(new CustomEvent('cardbit:opening-done')); } catch (e) { /* old browser */ } // unlock toasts after the combined summary
      if (heldSparks == null || !lastAccount) return;
      letGo();
      const v = fmt(lastAccount.sparks);
      for (const n of document.querySelectorAll('[data-sparks-balance]')) n.textContent = v;
      for (const a of document.querySelectorAll('.cb-sparks-link')) a.setAttribute('aria-label', 'Sparks, Balance ' + v);
    },
  });

  // Keep the original request if a response is lost, so a retry returns the saved result.
  const inFlight = new Map();
  async function action(input) {
    const key = 'cardbit:site-request:' + input.requestId;
    let original = inFlight.get(key);
    if (!original) { try { original = JSON.parse(sessionStorage.getItem(key)); } catch {} }
    if (!original) {
      original = { ...input, payment: undefined };
      inFlight.set(key, original);
      try { sessionStorage.setItem(key, JSON.stringify(original)); } catch {}
    }
    const forget = () => { inFlight.delete(key); try { sessionStorage.removeItem(key); } catch {} };
    const buy = BUYS.has(input.action);
    if (buy) buys++;
    try {
      const before = lastAccount;
      actionSeq++;
      const body = await call('action', original);
      actionSeq++;
      forget();
      if ((input.action === 'open' || input.action === 'reveal') && body.openingId && body.rewards && (body.rewards.xp || body.rewards.sparks))
      { fresh.set(body.openingId, { level: before?.level || null }); holdSparks([body.openingId], before); }
      else if ((input.action === 'open' || input.action === 'reveal') && body.openingId && (body.rewards?.stocking || body.rewards?.surge || body.rewards?.popper || body.rewards?.present || body.rewards?.xmas)) fresh.set(body.openingId, { level: before?.level || null });
      // Multi-pack buy: each pack animates its own XP and Sparks when its results show (the level bar starts from
      // the level before the whole order, which is what the collector saw last).
      if (input.action === 'open-many' && Array.isArray(body.openings) && !body.sealed) {
        let any = false;
        for (const o of body.openings) if (o && o.openingId && o.rewards && (o.rewards.xp || o.rewards.sparks || o.rewards.stocking || o.rewards.surge || o.rewards.popper || o.rewards.present || o.rewards.xmas)) { fresh.set(o.openingId, { level: before?.level || null }); any = true; }
        if (any) holdSparks(body.openings.filter(o => o && o.openingId && fresh.has(o.openingId)).map(o => o.openingId), before);
      }
      // Christmas Eve wins: remember them until their window has been shown once (results or the back-to-back summary).
      if (body.rewards?.xmas && body.openingId) xmAdd(body.openingId);
      for (const o of Array.isArray(body.openings) ? body.openings : []) if (o?.openingId && o.rewards?.xmas) xmAdd(o.openingId);
      // Free Pack Chance: the same, for its window.
      for (const o of [body, ...(Array.isArray(body.openings) ? body.openings : [])]) {
        if (o?.openingId && o.rewards?.freePack) fpkAdd(o.openingId);
        if (o?.openingId && o.rewards?.popper) window.CardbitParty?.add(o.openingId, o.rewards.popper);
      }
      keepSnap(body.state);
      return { ...body, state: shape(body.state) };
    } catch (error) {
      if (error.code !== 'CONNECTION') forget();
      throw error;
    } finally {
      if (buy) setTimeout(() => { buys--; }, 2000);
    }
  }


  // Instant Sell Back on the opening results screen (Trevor, Nov 30 2026): per card and Sell All. Uses the vault's
  // buyback rules on the server (same offer, Pack Pass bonus, shipment conflicts, owner check). The collector sees the
  // exact Cardbits before confirming; a changed offer is shown again for a new confirmation; one request reference
  // per confirmation, so a double tap or a lost response never credits twice.
  // My Vault uses the same seller for its per-card Sell Back, Sell Selected and Sell All (Trevor, Nov 30).
  const SELL_MAX = 100; // server cap per Sell All request
  function createSellBack(ctx, openingId) {
    const opening = () => (ctx.state()?.openings || []).find(o => String(o.id) === String(openingId)) || null;
    return makeSeller(ctx, () => opening()?.cards || [], 'opening:' + openingId);
  }
  function makeSeller(ctx, poolOf, refPrefix) {
    const fmt = n => Math.round(Number(n) || 0).toLocaleString('en-US');
    let listener = () => {};
    let busy = false;
    const copyOf = id => poolOf().find(c => String(c.id) === String(id))
      || (ctx.state()?.binder || []).find(c => String(c.id) === String(id))
      || (ctx.state()?.openings || []).flatMap(o => o.cards || []).find(c => String(c.id) === String(id)) || null;
    const offerFor = c => {
      if (!c) return { status: 'gone', amount: null };
      if (c.status !== 'held') return { status: c.status === 'shipping' || c.status === 'shipped' ? 'shipping' : 'sold', amount: null };
      const q = ctx.cardBuyback(c);
      return { status: q.amount ? 'sellable' : 'no-offer', amount: q.amount };
    };
    const sellable = () => poolOf().map(c => copyOf(c.id)).filter(c => offerFor(c).status === 'sellable');
    const setBalance = () => {
      const bits = ctx.state()?.account?.bits;
      if (bits == null) return;
      ctx.root()?.querySelectorAll('[data-wallet-balance]').forEach(n => { n.textContent = fmt(bits); });
    };
    async function reload() {
      try { ctx.setState(await window.CardbitStore.state()); setBalance(); } catch {}
    }
    function confirmDialog(copies, changed) {
      const many = copies.length > 1;
      const total = copies.reduce((sum, c) => sum + offerFor(c).amount, 0);
      const balance = Number(ctx.state()?.account?.bits) || 0;
      // Pack Pass Ultimate: the offers already include the bonus; show how much of the credit it is (Trevor, Dec 1 2026).
      const bonus = copies.reduce((sum, c) => sum + (Number(c.passBonusBits) > 0 ? Number(c.passBonusBits) : 0), 0);
      const bonusPct = Number(ctx.state()?.account?.buybackBonusPct) || 5;
      // Sell Back Bonus event (Dec 6 2026): the offers already include it; show it as its own line too.
      const promo = copies.reduce((sum, c) => sum + (Number(c.promoBonusBits) > 0 ? Number(c.promoBonusBits) : 0), 0);
      const promoPct = Number(ctx.state()?.account?.sellBackBonus?.pct) || 100;
      // Locked Cardbits (Dec 6 2026): same split as the server (the held part of each card's offer rounds down).
      const held = window.CardbitTopupLock?.locked() ? copies.reduce((sum, c) => sum + Math.floor(offerFor(c).amount / 2), 0) : 0;
      const rows = copies.slice(0, 8).map(c => [c.name || c.title || 'Card', fmt(offerFor(c).amount) + ' Cardbits']);
      if (copies.length > 8) rows.push(['+ ' + (copies.length - 8) + ' More ' + (copies.length - 8 === 1 ? 'Card' : 'Cards'), fmt(copies.slice(8).reduce((sum, c) => sum + offerFor(c).amount, 0)) + ' Cardbits']);
      const title = changed ? 'The Offer Changed' : many ? 'Sell ' + copies.length + ' Cards?' : 'Sell Back ' + (copies[0].name || 'This Card') + '?';
      const lead = changed
        ? 'Card prices moved since you looked. Review the current Cardbits offer before confirming.'
        : (many ? 'These Cards Will' : 'This Card Will') + ' Return to Cardbit and the Cardbits Will Be Added to Your Balance. Sold Cards Can’t Be Shipped, and Cardbits Can’t Be Cashed Out.';
      ctx.modal('<p class="cb-kicker">Instant Sell Back</p><h2>' + ctx.esc(title) + '</h2><p>' + ctx.esc(lead) + '</p>' +
        ctx.facts([...(many ? rows : []), ...(bonus > 0 ? [['Includes Ultimate Bonus (+' + bonusPct + '%)', '+' + fmt(bonus) + ' Cardbits']] : []), ...(promo > 0 ? [['Includes Sell Back Bonus (' + promoPct + '%)', '+' + fmt(promo) + ' Cardbits']] : []), ['Current Balance', fmt(balance) + ' Cardbits'],
          ...(held ? [['Added Now', '+' + fmt(total - held) + ' Cardbits'], ['Locked Until Your First Top-Up', '+' + fmt(held) + ' Cardbits']] : [['Credit', '+' + fmt(total) + ' Cardbits']]), ['Balance After', fmt(balance + total - held) + ' Cardbits']]) +
        (held ? '<p class="cb-sub cbx-sell-lock">Before your first top-up, part of each Sell Back is held as Locked Cardbits. Your first top-up adds them all to your balance.</p>' : '') +
        '<div data-dialog-error role="status"></div><div class="cb-dialog-actions">' + ctx.btn('cancel', 'Cancel', 'cb-secondary') +
        '<button type="button" class="cb-primary" data-sb-confirm>' + ctx.esc((many ? 'Sell ' + copies.length + ' for ' : 'Sell for ') + fmt(total)) + ' Cardbits</button></div>');
      const dialog = ctx.dialog();
      const button = dialog?.querySelector('[data-sb-confirm]');
      button?.focus({ preventScroll: true });
      button?.addEventListener('click', () => submit(copies, total, button));
    }
    async function submit(copies, total, button) {
      if (busy) return;
      busy = true; ctx.setBusy(true); button.disabled = true; button.textContent = 'Selling…';
      const many = copies.length > 1;
      const ids = copies.map(c => String(c.id));
      const action = many ? 'buyback-many' : 'buyback';
      const refId = many ? refPrefix + ':' + ids.slice().sort().join(',') : ids[0];
      const req = ctx.requestId(action, refId);
      try {
        const result = await window.CardbitStore.action(many ? { action, copyIds: ids, amount: total, requestId: req } : { action, id: ids[0], amount: total, requestId: req });
        if (!result?.state) throw Object.assign(Error('The Server Did Not Confirm This Sale. Retry to Check the Same Request.'), { code: 'CONNECTION' });
        ctx.requestId(action, refId, true);
        ctx.setState(result.state); setBalance();
        busy = false; ctx.setBusy(false); ctx.close();
        // Locked Cardbits (Dec 6 2026): before the first top-up, part of the offer waits for that top-up.
        listener('Sold Back. +' + fmt(result.credited ?? total) + ' Cardbits Added to Your Balance.' + (result.locked ? ' +' + fmt(result.locked) + ' Locked Cardbits Unlock With Your First Top-Up.' : ''));
      } catch (err) {
        busy = false; ctx.setBusy(false);
        const code = String(err?.code || '').toLowerCase();
        if (code === 'catalog_changed') {
          ctx.requestId(action, refId, true);
          await reload();
          const still = ids.map(copyOf).filter(c => offerFor(c).status === 'sellable');
          if (still.length) { confirmDialog(still, true); listener(''); return; }
          ctx.close(); listener('This Card No Longer Has a Cardbits Offer.'); return;
        }
        if (code === 'connection' || code === 'request_failed') {
          // Keep the same request reference: a retry returns the saved result if the first try went through.
          button.disabled = false; button.textContent = 'Retry';
          ctx.error(err); return;
        }
        ctx.requestId(action, refId, true);
        await reload();
        ctx.close();
        listener(String(err?.message || 'This Sale Could Not Be Completed. Review Your Cards Again.'));
      }
    }
    return {
      onChange(fn) { listener = typeof fn === 'function' ? fn : () => {}; },
      offer: card => offerFor(copyOf(card?.copyId || card?.id)),
      sellableCount: () => sellable().length,
      sellableTotal: () => sellable().reduce((sum, c) => sum + offerFor(c).amount, 0),
      sell(card) {
        if (busy || ctx.busy()) return;
        const c = copyOf(card?.copyId || card?.id);
        if (offerFor(c).status !== 'sellable') { listener('This Card Can’t Be Sold Back Right Now.'); return; }
        confirmDialog([c], false);
      },
      sellAll() { this.sellMany(sellable()); },
      // A chosen list (My Vault selection or every matching card). Cards without a current offer are skipped.
      sellMany(list) {
        if (busy || ctx.busy()) return;
        const ok = (list || []).map(c => copyOf(c?.id)).filter(c => offerFor(c).status === 'sellable');
        if (!ok.length) { listener('No Selected Cards Have a Cardbits Offer Right Now.'); return; }
        if (ok.length > SELL_MAX) { listener('Sell Up to ' + SELL_MAX + ' Cards at a Time. Narrow the Filter or Select Fewer.'); return; }
        confirmDialog(ok, false);
      },
    };
  }
  window.CardbitSellBack = Object.freeze({
    create: createSellBack,
    // Combined summary after back-to-back openings: every card from those packs.
    forOpenings: (ctx, ids) => {
      const set = new Set((ids || []).map(String));
      return makeSeller(ctx, () => (ctx.state()?.openings || []).filter(o => set.has(String(o.id))).flatMap(o => o.cards || []), 'openings:' + [...set].sort().join('.'));
    },
    forVault: ctx => makeSeller(ctx, () => (ctx.state()?.binder || []).filter(c => c.status === 'held'), 'vault'),
    max: SELL_MAX,
  });

  /* Quick first draw (Trevor, Dec 13 2026: switching pages felt slow). Every full page load waited ~1 s for the whole
     store state before drawing anything. The last state this tab saw is kept in sessionStorage (this tab only, max 10
     minutes, cleared on sign-in/sign-out); the next page draws from it at once while the live state loads, then the
     storefront redraws with the live one. Display only: every purchase, Sell Back and ship request is checked by the
     server against the live database, exactly as before. Not used on pages with a query string (checkout returns,
     Buy links) or on opening pages. Kill switch: SITE_FAST_NAV=off (<html data-fast-nav="off">). */
  const SNAP_KEY = 'cbStoreSnap', SNAP_MAX_MS = 10 * 60 * 1000;
  const SNAP_ROUTES = new Set(['', 'packs', 'chase', 'card', 'shop', 'ship-together', 'account', 'shipments', 'vault', 'binder', 'cardbits', 'help', 'collector-profiles']);
  let snapBody = null, snapAt = 0, snapTimer = 0, firstRead = true, liveFirst = null, snapText = '';
  const fastOff = () => document.documentElement.dataset.fastNav === 'off';
  function dropSnap() { snapBody = null; clearTimeout(snapTimer); try { sessionStorage.removeItem(SNAP_KEY); } catch (e) { /* private mode */ } }
  function keepSnap(body) {
    if (fastOff() || !body || typeof body !== 'object' || !body.site) return;
    if (!body.account) { dropSnap(); return; }
    snapBody = body; snapAt = Date.now();
    // Written when the browser is idle, not while the page is drawing.
    clearTimeout(snapTimer);
    snapTimer = setTimeout(() => {
      const write = () => { try { if (snapBody) sessionStorage.setItem(SNAP_KEY, JSON.stringify({ t: snapAt, body: snapBody })); } catch (e) { try { sessionStorage.removeItem(SNAP_KEY); } catch (e2) { /* */ } } };
      if (window.requestIdleCallback) requestIdleCallback(write, { timeout: 2000 }); else write();
    }, 400);
  }
  function readSnap() {
    if (fastOff() || location.search) return null;
    if (!SNAP_ROUTES.has(location.pathname.replace(/^\/+|\/+$/g, '').split('/')[0].toLowerCase())) return null;
    try {
      if (!localStorage.getItem('cbMember')) return null;
      const raw = sessionStorage.getItem(SNAP_KEY) || 'null', s = JSON.parse(raw);
      if (!s || !s.body || !s.body.account || !(Date.now() - s.t < SNAP_MAX_MS) || s.t > Date.now() + 60000) return null;
      // The saved body's own text ({"t":...,"body":<this>}), to tell whether the live state changed anything.
      const at = raw.indexOf('"body":');
      snapText = at > 0 && raw.endsWith('}') ? raw.slice(at + 7, -1) : '';
      return s.body;
    } catch (e) { return null; }
  }
  async function liveState() { const body = await call('state'); window.__cbStateAt = Date.now(); /* when the page last had live data (pack pages skip a re-check right after) */ try { performance.mark('cb-state-live'); } catch (e) { /* */ } keepSnap(body); return body; }
  async function readState() {
    if (liveFirst) { const p = liveFirst; liveFirst = null; return shape(await p); }
    if (firstRead) {
      firstRead = false;
      const snap = readSnap();
      // Load timing marks (Dec 14 2026 speed pass): read with performance.getEntriesByType('mark').
      try { performance.mark('cb-state-first:' + (snap ? 'snap' : 'live')); } catch (e) { /* old browsers */ }
      if (snap) {
        const live = liveFirst = liveState();
        // Once the live state is in, the storefront asks again (and gets this same reply, no second download) and redraws.
        // Speed pass (Dec 14 2026): a refresh within a few minutes usually gets back exactly the saved state; then the
        // page is already right, so skip the second full redraw (it rebuilt the whole page ~1 s after it appeared).
        const same = body => { try { return !!snapText && JSON.stringify(body) === snapText; } catch (e) { return false; } };
        const redraw = body => {
          if (body && same(body)) { if (liveFirst === live) liveFirst = null; try { performance.mark('cb-state-same'); } catch (e) { /* */ } return; }
          const ctx = window.CardbitStoreContext;
          if (!ctx || typeof ctx.refresh !== 'function') { liveFirst = null; return; }
          if (ctx.busy && ctx.busy()) { setTimeout(() => redraw(body), 250); return; }
          // Mid-opening or with a window open: swap in the live state without redrawing the page under the collector.
          const d = ctx.dialog && ctx.dialog();
          if ((root && root.querySelector('section.cbd, [data-cb-opening], .cb-opening')) || (d && d.open)) {
            if (liveFirst === live) { liveFirst = null; live.then(b => ctx.setState(shape(b)), () => {}); }
            return;
          }
          ctx.refresh();
        };
        live.then(redraw, () => redraw());
        if (fullBody(snap)) lastBody = snap;
        return shape(snap);
      }
    }
    return shape(await liveState());
  }

  window.CardbitStore = Object.freeze({
    mode: 'shopper-test', site: true,
    requestKey: () => crypto.randomUUID(),
    state: readState,
    action,
    // True for a few seconds after a kept-catalog reply: this collector's part is current, the pools load on their own.
    justSaved: () => Date.now() - savedAt < CATALOG_AFTER_MS,
    login: () => {
      if (window.CardbitSiteAuth) window.CardbitSiteAuth.signIn();
      else location.assign(window.CardbitSite.signInURL());
      return new Promise(() => {});
    },
    logout: async () => { dropSnap(); return { state: shape((await call('logout', {})).state) }; },
  });
})();
