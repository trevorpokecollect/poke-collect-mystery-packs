/*
 * Cardbit site: every card in the Chase search (Trevor, Dec 13 2026: "Instead of this being a separate search, let's
 * just have it in the normal search and if a card isn't there yet it can be grayed out and say No Listings" and "a Save
 * button on each card to add it to the want list").
 * The Chase page (cardbit-collector-tools.js) draws [data-cb-allcards data-q data-have] under its own results whenever
 * the search has 2+ characters. This fills it with catalog cards (GET /api/catalog?q=) that aren't already in the
 * results, grayed out with "No Listings" and a Save button (POST /api/catalog want-add / want-remove). Saved cards get
 * the same alerts as other Want List cards: in a pack, in the Card Shop, or up for trade.
 */
(() => {
  'use strict';
  if (window.CardbitAllCards) return;
  window.CardbitAllCards = true;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const lang = v => (/^ja|jp/i.test(String(v || '')) ? 'Japanese' : v || 'English');
  const norm = v => window.CardbitCollectorRules?.normalize ? window.CardbitCollectorRules.normalize(v) : String(v || '').toLowerCase().trim();
  const cache = new Map(); // q -> { cards } | { err }
  const S = { wants: null, signedIn: null, msg: '', err: '', pending: '' };
  let timer = 0;

  async function api(path, body) {
    const r = await fetch(path, body ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) } : { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || 'Something Went Wrong. Try Again.'); e.status = r.status; throw e; }
    return d;
  }
  const savedKeys = () => new Set((S.wants || []).map(w => w.key));
  const shown = new Map(); // tile index -> card, for the box on screen

  function tile(c, i) {
    const saved = savedKeys().has(c.key);
    const meta = [c.set, c.number ? '#' + c.number : '', c.finish, lang(c.language) !== 'English' ? lang(c.language) : ''].filter(Boolean).join(' · ');
    return '<li class="cbac-tile">' +
      '<span class="cbac-pic">' + (c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async">' : '<span class="cbac-noimg" aria-hidden="true"></span>') + '<span class="cbac-none">No Listings</span></span>' +
      '<b>' + esc(c.name) + '</b><small>' + esc(meta) + '</small>' +
      '<button type="button" class="ct-save' + (saved ? ' is-saved' : '') + '" data-cbac-save="' + i + '" aria-pressed="' + saved + '" aria-label="' + (saved ? 'Saved to Want List: ' : 'Save to Want List: ') + esc(c.name) + '">' + (saved ? 'Saved' : 'Save') + '</button></li>';
  }
  function html(box) {
    const q = box.dataset.q || '';
    const res = cache.get(q.toLowerCase());
    if (!res) return '<p class="cbac-muted" role="status">Searching every card…</p>';
    if (res.err) return '<p class="cbac-err" role="alert">' + esc(res.err) + '</p>';
    const have = new Set(String(box.dataset.have || '').split('~').filter(Boolean));
    const list = res.cards.filter(c => !have.has(norm(c.name) + '|' + String(c.number || '').split('/')[0].replace(/^0+/, '').toLowerCase()));
    if (!list.length) return '';
    shown.clear();
    list.forEach((c, i) => shown.set(i, c));
    return '<h2 class="cbac-h">Not on Cardbit Yet</h2><p class="cbac-muted">These have no listings right now. Tap <b>Save</b> and we’ll alert you when one lands in a pack, goes on sale from Cardbit or the Trade Market.</p>' +
      (S.err ? '<p class="cbac-err" role="alert">' + esc(S.err) + (S.signedIn === false ? ' <a href="/account">Sign In</a>' : '') + '</p>' : '') +
      (S.msg ? '<p class="cbac-ok" role="status">' + esc(S.msg) + '</p>' : '') +
      '<ul class="cbac-grid">' + list.map(tile).join('') + '</ul>';
  }
  function fill(box) {
    box.innerHTML = html(box);
    box.dataset.filled = box.dataset.q || '';
  }
  const redraw = () => document.querySelectorAll('[data-cb-allcards]').forEach(fill);
  async function loadWants() {
    if (S.wants) return;
    try { S.wants = (await api('/api/catalog?wants=1')).wants; S.signedIn = true; } catch (e) { S.wants = []; S.signedIn = e.status === 401 ? false : S.signedIn; }
    redraw();
  }
  async function search(q) {
    const k = q.toLowerCase();
    if (cache.has(k) || S.pending === k) return;
    S.pending = k;
    try { cache.set(k, { cards: (await api('/api/catalog?q=' + encodeURIComponent(q))).cards || [] }); }
    catch (e) { cache.set(k, { err: e.message }); setTimeout(() => cache.get(k)?.err && cache.delete(k), 15000); }
    if (S.pending === k) S.pending = '';
    redraw();
  }
  function wake() {
    for (const b of document.querySelectorAll('[data-cb-allcards]')) {
      if (b.dataset.filled === (b.dataset.q || '') && b.hasAttribute('data-filled')) continue;
      fill(b);
      const q = b.dataset.q || '';
      if (q.length >= 2 && !cache.has(q.toLowerCase())) { clearTimeout(timer); timer = setTimeout(() => search(q), 350); }
      loadWants();
    }
  }

  document.addEventListener('click', async e => {
    const sv = e.target instanceof Element ? e.target.closest('[data-cbac-save]') : null;
    if (!sv) return;
    const c = shown.get(Number(sv.dataset.cbacSave));
    if (!c) return;
    const saved = savedKeys().has(c.key);
    sv.disabled = true; S.msg = ''; S.err = '';
    try {
      const d = saved ? await api('/api/catalog', { action: 'want-remove', key: c.key }) : await api('/api/catalog', { action: 'want-add', tcgplayerId: c.tcgplayerId, finish: c.finish });
      S.wants = d.wants; S.signedIn = true;
      S.msg = saved ? 'Removed from Your Want List.' : c.name + ' Saved to Your Want List.';
      window.CardbitStoreContext?.refresh?.();
    } catch (er) { S.err = er.status === 401 ? 'Sign In to save cards Cardbit doesn’t have yet.' : er.message; if (er.status === 401) S.signedIn = false; }
    const i = sv.dataset.cbacSave;
    redraw();
    document.querySelector('[data-cbac-save="' + i + '"]')?.focus({ preventScroll: true });
  });
  new MutationObserver(wake).observe(document.documentElement, { childList: true, subtree: true });
  wake();
})();
