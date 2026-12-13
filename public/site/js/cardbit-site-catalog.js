/*
 * Cardbit site: Search All Cards on Chase (Trevor, Dec 13 2026: "Is there a way for people to add cards to their Chase
 * or want list that don't exist in pools or binders/vaults" … "Okay let's add that").
 * Fills the [data-cb-allcards] box the Chase page draws (cardbit-collector-tools.js). Searches every English and
 * Japanese card in the catalog (GET /api/catalog?q=) and saves a printing to the Want List (POST /api/catalog want-add).
 * Saved cards get the same alerts as other Want List cards: in a pack, in the Card Shop, or up for trade.
 * The storefront redraws the Chase page often, so this keeps its state here and refills the box after each redraw.
 */
(() => {
  'use strict';
  if (window.CardbitAllCards) return;
  window.CardbitAllCards = true;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const lang = v => (/^ja|jp/i.test(String(v || '')) ? 'Japanese' : v || 'English');
  const S = { open: false, q: '', results: null, busy: false, err: '', msg: '', wants: null, signedIn: null };
  let seq = 0, timer = 0;

  async function api(path, body) {
    const r = await fetch(path, body ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) } : { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || 'Something Went Wrong. Try Again.'); e.status = r.status; throw e; }
    return d;
  }
  const savedKeys = () => new Set((S.wants || []).map(w => w.key));
  function row(c, i) {
    const saved = savedKeys().has(c.key);
    return '<li class="cbac-row">' + (c.image ? '<img src="' + esc(c.image) + '" alt="" width="46" height="64" loading="lazy" decoding="async">' : '<span class="cbac-noimg" aria-hidden="true"></span>') +
      '<span class="cbac-t"><b>' + esc(c.name) + '</b><small>' + esc(c.set) + (c.number ? ' · #' + esc(c.number) : '') + '</small><small>' + esc(c.finish) + (lang(c.language) !== 'English' ? ' · ' + esc(lang(c.language)) : '') + (c.rarity ? ' · ' + esc(c.rarity) : '') + '</small></span>' +
      '<button type="button" class="' + (saved ? 'cb-secondary is-saved' : 'cb-primary') + '" data-cbac-save="' + i + '" aria-pressed="' + saved + '">' + (saved ? 'Saved' : 'Save') + '</button></li>';
  }
  function html() {
    if (!S.open) return '<button type="button" class="cbac-open" data-cbac="open" aria-expanded="false"><b>Can’t Find a Card?</b><span>Search All Cards: every English and Japanese set</span></button>';
    const res = S.busy ? '<p class="cbac-muted" role="status">Searching…</p>'
      : S.results == null ? '<p class="cbac-muted">Type a card name, set or number, like “Umbreon VMAX Evolving Skies” or “Pikachu 151 jp”.</p>'
        : !S.results.length ? '<p class="cbac-muted" role="status">No cards found. Try fewer words.</p>'
          : '<ul class="cbac-list">' + S.results.map(row).join('') + '</ul>';
    const mine = (S.wants || []).length;
    return '<div class="cbac-box"><div class="cbac-head"><h2>Search All Cards</h2><button type="button" class="cbac-x" data-cbac="close" aria-label="Close Search All Cards">×</button></div>' +
      '<p class="cbac-muted">Save any card to your Want List, even one Cardbit doesn’t have yet. We alert you when it lands in a pack, the Card Shop or the Trade Market.</p>' +
      '<label class="cbac-search"><span class="cb-sr">Search all cards</span><input type="search" data-cbac-q value="' + esc(S.q) + '" placeholder="Search All Cards" autocomplete="off" enterkeyhint="search"></label>' +
      (S.err ? '<p class="cbac-err" role="alert">' + esc(S.err) + (S.signedIn === false ? ' <a href="/account">Sign In</a>' : '') + '</p>' : '') +
      (S.msg ? '<p class="cbac-ok" role="status">' + esc(S.msg) + '</p>' : '') + res +
      (mine ? '<p class="cbac-muted">' + mine + ' Card' + (mine === 1 ? '' : 's') + ' on Your Want List · <a href="/trade?tab=wanted">Post What You’re Looking For</a></p>' : '') + '</div>';
  }
  function fill(box) {
    const a = document.activeElement, typing = a && box.contains(a) && a.matches('[data-cbac-q]');
    const caret = typing ? a.selectionStart : 0;
    box.innerHTML = html();
    box.dataset.filled = '1';
    if (typing) { const i = box.querySelector('[data-cbac-q]'); if (i) { i.focus({ preventScroll: true }); try { i.setSelectionRange(caret, caret); } catch (e) { /* */ } } }
  }
  const redraw = () => document.querySelectorAll('[data-cb-allcards]').forEach(fill);
  async function loadWants() {
    try { S.wants = (await api('/api/catalog?wants=1')).wants; S.signedIn = true; } catch (e) { S.wants = []; S.signedIn = e.status === 401 ? false : S.signedIn; }
    redraw();
  }
  async function search(q) {
    const n = ++seq;
    if (q.trim().length < 2) { S.results = null; S.busy = false; return redraw(); }
    S.busy = true; redraw();
    try { const d = await api('/api/catalog?q=' + encodeURIComponent(q)); if (n === seq) { S.results = d.cards; S.err = ''; } }
    catch (e) { if (n === seq) { S.results = []; S.err = e.message; } }
    if (n === seq) { S.busy = false; redraw(); }
  }

  document.addEventListener('click', async e => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t || !t.closest('[data-cb-allcards]')) return;
    const b = t.closest('[data-cbac]');
    if (b && b.dataset.cbac === 'open') { S.open = true; redraw(); document.querySelector('[data-cbac-q]')?.focus(); if (S.wants == null) loadWants(); return; }
    if (b && b.dataset.cbac === 'close') { S.open = false; redraw(); document.querySelector('[data-cbac="open"]')?.focus(); return; }
    const sv = t.closest('[data-cbac-save]');
    if (sv && S.results) {
      const c = S.results[Number(sv.dataset.cbacSave)]; if (!c) return;
      const saved = savedKeys().has(c.key);
      sv.disabled = true; S.msg = ''; S.err = '';
      try {
        const d = saved ? await api('/api/catalog', { action: 'want-remove', key: c.key }) : await api('/api/catalog', { action: 'want-add', tcgplayerId: c.tcgplayerId, finish: c.finish });
        S.wants = d.wants; S.signedIn = true;
        S.msg = saved ? 'Removed from Your Want List.' : c.name + ' Saved to Your Want List.';
        // The storefront's own Want List (Chase filter) picks this up on its next state refresh.
        window.CardbitStoreContext?.refresh?.();
      } catch (er) { S.err = er.status === 401 ? 'Sign In to save cards to your Want List.' : er.message; if (er.status === 401) S.signedIn = false; }
      redraw();
      document.querySelector('[data-cbac-save="' + sv.dataset.cbacSave + '"]')?.focus({ preventScroll: true });
    }
  });
  document.addEventListener('input', e => {
    const i = e.target instanceof Element && e.target.closest('[data-cbac-q]');
    if (!i) return;
    S.q = i.value.slice(0, 80); S.msg = '';
    clearTimeout(timer); timer = setTimeout(() => search(S.q), 300);
  });
  // Fill the box whenever the Chase page (re)draws it.
  const mo = new MutationObserver(() => { for (const b of document.querySelectorAll('[data-cb-allcards]:not([data-filled])')) fill(b); });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  redraw();
})();
