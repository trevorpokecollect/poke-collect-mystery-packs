/* Pulled Card sheet (Trevor, Dec 13 2026): "let people tap on the cards that show up in the live hits feed and the top
   hits of the day, that takes them to the card page which allows someone to notify the owner that they're interested
   in a trade." Tapping a real Live Pulls row or a Biggest Hits Today tile opens this sheet (bottom sheet on phones,
   dialog on desktop) instead of the pack page. "Ask to Trade" sends the owner an anonymous bell notice and saves
   the card to the asker's Want List. Sold-back and shipped cards say where the card went. Rules + API: /api/pull-card. */
(() => {
  'use strict';
  if (window.CardbitPullCard) return;
  const LABEL = 'Ask to Trade';
  const TIER = { Mythic: '#FF2BD6', Legendary: '#FFB65C', Epic: '#c77dff', Rare: '#4f8bff', Uncommon: '#3ad29f', Common: '#9aa7b3' };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeSrc = v => { try { const u = new URL(String(v || ''), location.href); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
  const isId = v => /^[a-z0-9_-]{10,60}$/i.test(String(v || '')) && !/[:/]/.test(v);
  const ago = iso => {
    const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (!isFinite(s)) return '';
    if (s < 60) return 'Just Now';
    if (s < 3600) return Math.floor(s / 60) + 'm Ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h Ago';
    return Math.floor(s / 86400) + 'd Ago';
  };
  let back = null, opener = null, seq = 0;

  function close() {
    if (!back) return;
    back.remove();
    back = null;
    document.documentElement.classList.remove('cbpc-lock');
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }

  function actions(d) {
    const c = d.card;
    const pack = '<a class="cb-secondary" href="/packs/' + encodeURIComponent(c.packId) + '">See ' + esc(c.packName || 'The Pack') + '</a>';
    if (d.status === 'vault' && d.mine) {
      return '<p class="cbpc-note">This is your card.' + (d.asks ? ' ' + d.asks + ' collector' + (d.asks === 1 ? ' wants' : 's want') + ' to trade for it.' : '') + ' Put it in an Open To Trades binder to get offers.</p>' +
        '<a class="cb-primary" href="/friends?tab=binders">Open My Binders</a>' + pack;
    }
    if (d.status === 'vault' && d.tradeHref) {
      return '<p class="cbpc-note">Good news: this card is up for trade right now.</p><a class="cb-primary" href="' + esc(d.tradeHref) + '">See It on the Trade Market</a>' + pack;
    }
    if (d.status === 'vault') {
      if (!d.signedIn) return '<p class="cbpc-note">Sign in to let the owner know you’d trade for this card.</p><a class="cb-primary" href="/account">Sign In to Ask</a>' + pack;
      if (d.asked) return askedNote() + '<a class="cb-secondary" href="/chase">See My Want List</a>' + pack;
      return '<p class="cbpc-note">We’ll let the owner know a collector wants to trade for it. We never tell them who asked.</p>' +
        '<button type="button" class="cb-primary" data-cbpc-ask>' + LABEL + '</button>' + pack;
    }
    if (d.status === 'sold') {
      return '<p class="cbpc-note"><b>Sold Back to Cardbit.</b> This card is back in our stock' + (d.shopHref ? ' and in the Card Shop.' : ', so it could turn up in a pack.') + '</p>' +
        (d.shopHref ? '<a class="cb-primary" href="' + esc(d.shopHref) + '">Browse the Card Shop</a>' : '<a class="cb-primary" href="/packs">Shop Packs</a>') + pack;
    }
    return '<p class="cbpc-note"><b>This Card Has Left Cardbit.</b> Its owner had it shipped home, so it can’t be traded here.</p><a class="cb-primary" href="/packs">Shop Packs</a>' + pack;
  }
  const askedNote = () => '<p class="cbpc-note cbpc-ok" role="status"><b>Asked.</b> We let the owner know. It’s on your Want List too, so we’ll alert you if it goes up for trade.</p>';

  function draw(d) {
    const c = d.card, t = TIER[c.tier] || '#2a3b40';
    const who = c.collector
      ? (c.collector.profile && /^\/collector\/[a-z0-9_-]+$/i.test(c.collector.profile) ? '<a href="' + esc(c.collector.profile) + '">' + esc(c.collector.name || 'Collector') + '</a>' : esc(c.collector.name || 'Collector'))
      : 'a Private Collector';
    const src = safeSrc(c.image);
    back.querySelector('.cbpc-sheet').style.setProperty('--t', t);
    back.querySelector('.cbpc-body').innerHTML =
      '<div class="cbpc-pic">' + (src ? '<img src="' + esc(src) + '" alt="' + esc(c.name) + '">' : '') + '</div>' +
      '<div class="cbpc-t">' + (c.tier ? '<i>' + esc(c.tier) + '</i>' : '') + '<h2 id="cbpc-h">' + esc(c.name) + '</h2>' +
      '<p>' + esc(c.set || '') + (c.number ? ' · #' + esc(c.number) : '') + '</p>' +
      '<p class="cbpc-tags">' + (c.condition ? '<span>' + esc(c.condition) + '</span>' : '') + (Number(c.value) > 0 ? '<span>' + Math.round(Number(c.value)).toLocaleString('en-US') + ' Cardbits</span>' : '') + '</p>' +
      '<p class="cbpc-who">Pulled ' + esc(ago(c.at)) + ' by ' + who + '</p></div>' +
      (window.CardbitEmotes?.pullReactOn?.() ? '<div class="cbpc-react"><h3>React to This Pull</h3><div></div></div>' : '') +
      '<div class="cbpc-acts">' + actions(d) + '</div><p class="cbpc-msg" role="alert"></p>';
    const rx = back.querySelector('.cbpc-react > div');
    if (rx) window.CardbitEmotes.pullPanel(rx, c.id);
  }

  async function open(id, from) {
    close();
    opener = from || null;
    const my = ++seq;
    back = document.createElement('div');
    back.className = 'cbpc-back';
    back.innerHTML = '<div class="cbpc-sheet" role="dialog" aria-modal="true" aria-labelledby="cbpc-h"><button type="button" class="cbpc-x" aria-label="Close">×</button>' +
      '<div class="cbpc-body"><p class="cbpc-load" id="cbpc-h">Loading Card…</p></div></div>';
    document.body.append(back);
    document.documentElement.classList.add('cbpc-lock');
    back.addEventListener('click', e => { if (e.target === back || e.target.closest('.cbpc-x')) close(); });
    back.querySelector('.cbpc-x').focus({ preventScroll: true });
    let d;
    try {
      const r = await fetch('/api/pull-card?id=' + encodeURIComponent(id), { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(String(r.status));
      d = await r.json();
    } catch {
      if (my !== seq) return;
      // Not a real pull any more (or offline): fall back to where the tile pointed before.
      const href = from?.getAttribute('href');
      close();
      if (href) location.href = href;
      return;
    }
    if (my !== seq || !back) return;
    back.dataset.id = id;
    back._d = d;
    draw(d);
  }

  async function ask(btn) {
    const d = back?._d, id = back?.dataset.id;
    if (!d || !id) return;
    btn.disabled = true;
    btn.textContent = 'Sending…';
    const msg = back.querySelector('.cbpc-msg');
    try {
      const r = await fetch('/api/pull-card', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'ask', id }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { location.href = '/account'; return; }
      if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.');
      d.asked = true;
      draw(d);
      back.querySelector('.cbpc-acts a')?.focus({ preventScroll: true });
    } catch (e) {
      btn.disabled = false;
      btn.textContent = LABEL;
      if (msg) msg.textContent = e.message;
    }
  }

  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const ask_ = e.target.closest?.('[data-cbpc-ask]');
    if (ask_ && back?.contains(ask_)) { e.preventDefault(); ask(ask_); return; }
    const feed = e.target.closest?.('li[data-feed-ref] > a.cb-feed-card');
    const bht = e.target.closest?.('.cbx-bht-item[data-bht] > a.cbx-bht-card');
    const a = feed || bht;
    if (!a) return;
    const id = feed ? a.parentElement.dataset.feedRef : a.parentElement.dataset.bht;
    if (!isId(id)) return; // sample feed (pool cards before any real pulls) keeps its pack/card links
    e.preventDefault();
    e.stopPropagation();
    open(id, a);
  }, true);

  document.addEventListener('keydown', e => {
    if (!back) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Tab') {
      const f = [...back.querySelectorAll('a[href],button:not([disabled])')];
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });
  window.CardbitPullCard = { open, close, label: LABEL };
})();
