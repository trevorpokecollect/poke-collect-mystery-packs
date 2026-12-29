/*
 * Cardbit site: Add to Binder sheet + Share Binder (Trevor, Dec 12 2026: "build the add to binder, share binder ...
 * make sure it doesn't add too much clutter and works very well on mobile").
 *
 *   CardbitBinders.add({ ids, label })  — bottom sheet on phones, small dialog on desktop: pick a binder (one tap adds
 *                                          or moves the cards), or make a new one. Used by My Vault (binder button on
 *                                          each card) and pack results (one Add to Binder button).
 *   CardbitBinders.share({ url, title, owner, forTrade, theme, cards })
 *                                       — share sheet: a 1080x1350 picture of the binder's first page (no values ever),
 *                                          Share (phone share sheet), Copy Link, Save Image. Share or Save counts as the
 *                                          daily share reward (same click-only rule as Share This Pull).
 * Server: /api/binders (?lite=1, POST lite:true). Rules: app/site/engage/social/binders.server.ts.
 */
(() => {
  'use strict';
  if (window.CardbitBinders) return;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const THEME = { cyan: '#00e6e1', mythic: '#FF2BD6', legendary: '#FFB65C', epic: '#c77dff', rare: '#4f8bff', uncommon: '#3ad29f' };
  const TIER = { Mythic: '#FF2BD6', Legendary: '#FFB65C', Epic: '#c77dff', Rare: '#4f8bff', Uncommon: '#3ad29f', Common: '#9aa7b3' };

  async function api(path, body) {
    const r = await fetch(path, body
      ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }
      : { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || 'Something Went Wrong. Try Again.'); e.code = d.code; throw e; }
    return d;
  }

  // ---------- sheet (shared by both) ----------
  let open = null;
  function sheet(labelledby, html) {
    close();
    const back = document.createElement('div');
    back.className = 'cbbk-back';
    back.innerHTML = '<div class="cbbk" role="dialog" aria-modal="true" aria-labelledby="' + labelledby + '"><button type="button" class="cbbk-x" data-bk-close aria-label="Close">×</button><div class="cbbk-body">' + html + '</div></div>';
    const prev = document.activeElement;
    document.body.append(back);
    document.documentElement.classList.add('cbbk-lock');
    const box = back.querySelector('.cbbk');
    if (!reduced()) requestAnimationFrame(() => back.classList.add('is-in')); else back.classList.add('is-in', 'is-still');
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab') return;
      const f = [...box.querySelectorAll('button,a[href],input,[tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    back.addEventListener('click', e => { if (e.target === back || e.target.closest('[data-bk-close]')) close(); });
    document.addEventListener('keydown', onKey);
    open = { back, box, done() { document.removeEventListener('keydown', onKey); try { prev?.focus?.({ preventScroll: true }); } catch { /* gone */ } } };
    // Focus the heading (not a button) so phones don't show a focus ring on the first action; Tab moves on from there.
    setTimeout(() => { const h = box.querySelector('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }, 30);
    return open;
  }
  function close() {
    if (!open) return;
    const o = open; open = null;
    o.back.remove(); document.documentElement.classList.remove('cbbk-lock'); o.done();
  }

  // ---------- Add to Binder ----------
  const kinds = '<div class="cbbk-kinds" role="radiogroup" aria-label="Binder Type"><label><input type="radio" name="bk-kind" value="show" checked><span>Showcase</span></label><label><input type="radio" name="bk-kind" value="trade"><span>Open To Trades</span></label></div>';
  function add(opts) {
    const ids = [...new Set((opts?.ids || []).map(String).filter(Boolean))].slice(0, 60);
    if (!ids.length) return;
    const label = opts.label || (ids.length === 1 ? 'This Card' : ids.length + ' Cards');
    const o = sheet('cbbk-h', '<p class="cbbk-kicker">Add to Binder</p><h2 id="cbbk-h">' + esc(label) + '</h2><div data-bk-main aria-busy="true"><p class="cbbk-muted">Loading Your Binders…</p></div><p class="cbbk-note" role="status" aria-live="polite"></p>');
    const main = o.box.querySelector('[data-bk-main]'), note = o.box.querySelector('.cbbk-note');
    let D = null, busy = false, making = false;
    const say = (t, bad) => { note.textContent = t || ''; note.classList.toggle('is-bad', !!bad); };
    function draw() {
      main.removeAttribute('aria-busy');
      const where = D.inBinder || {};
      const holding = b => ids.every(id => where[id] === b.id);
      const one = ids.length === 1 && where[ids[0]] ? D.binders.find(b => b.id === where[ids[0]]) : null;
      const rows = D.binders.map(b => {
        const room = D.limits.cards - b.count, has = holding(b);
        return '<li><button type="button" class="cbbk-row' + (has ? ' is-in' : '') + '" data-bk-add="' + esc(b.id) + '" style="--bt:' + (THEME[b.theme] || THEME.cyan) + '"' + (has || room <= 0 ? ' disabled' : '') + '>' +
          '<span class="cbbk-cover">' + (b.cover ? '<img src="' + esc(b.cover) + '" alt="" loading="lazy" decoding="async">' : '') + '</span>' +
          '<span class="cbbk-sum"><b>' + esc(b.title) + '</b><small>' + (b.forTrade ? 'Open To Trades' : 'Showcase') + ' · ' + b.count + ' / ' + D.limits.cards + (b.public ? '' : ' · Only You') + '</small></span>' +
          '<span class="cbbk-go" aria-hidden="true">' + (has ? '✓' : room <= 0 ? 'Full' : '+') + '</span></button></li>';
      }).join('');
      const form = making || !D.binders.length
        ? '<form class="cbbk-new" data-bk-new><label for="cbbk-name"><b>' + (D.binders.length ? 'New Binder' : 'Name Your First Binder') + '</b></label>' +
          '<input id="cbbk-name" name="title" maxlength="40" required autocomplete="off" placeholder="Best Pulls">' + kinds +
          '<button type="submit" class="cb-primary">Create and Add</button></form>'
        : (D.binders.length < D.limits.binders ? '<button type="button" class="cbbk-row cbbk-plus" data-bk-make><span class="cbbk-cover" aria-hidden="true">+</span><span class="cbbk-sum"><b>New Binder</b></span></button>' : '');
      main.innerHTML = (one ? '<p class="cbbk-in">In <b>' + esc(one.title) + '</b> <button type="button" class="cb-textlink" data-bk-remove>Remove From Binder</button></p>' : '') +
        (D.binders.length ? '<ul class="cbbk-list">' + rows + '</ul>' : '') + form +
        '<p class="cbbk-foot"><a href="/friends?tab=binders">My Binders</a> · Binders never show card values.</p>';
      if (making) main.querySelector('#cbbk-name')?.focus();
    }
    function fail(e) {
      if (e.code === 'username') { main.innerHTML = '<p>Pick a username first. Binders show on your collector profile.</p><p><a class="cb-primary" href="/friends?tab=settings">Pick a Username</a></p>'; return; }
      if (e.code === 'sign_in') { main.innerHTML = '<p>Sign in to use binders.</p>'; return; }
      say(e.message, true);
    }
    async function act(body, done) {
      if (busy) return; busy = true; main.setAttribute('aria-busy', 'true');
      try { D = await api('/api/binders', { ...body, lite: true }); draw(); say(done(D)); opts.onChange?.(D); }
      catch (e) { fail(e); }
      finally { busy = false; main.removeAttribute('aria-busy'); }
    }
    const added = (d, title) => (d.added ? (d.added === 1 ? 'Added to ' : d.added + ' Cards Added to ') + title + '.' : '') + (d.skipped ? ' ' + d.skipped + ' Left Your Vault and Were Skipped.' : '');
    main.addEventListener('click', e => {
      const t = e.target instanceof Element ? e.target : null; if (!t) return;
      const row = t.closest('[data-bk-add]');
      if (row) { const b = D.binders.find(x => x.id === row.dataset.bkAdd); act({ action: 'add', id: row.dataset.bkAdd, copyIds: ids }, d => added(d, b ? b.title : 'Your Binder')); return; }
      if (t.closest('[data-bk-make]')) { making = true; draw(); return; }
      if (t.closest('[data-bk-remove]')) act({ action: 'remove', copyIds: ids }, () => 'Removed From the Binder. It’s Still in Your Vault.');
    });
    main.addEventListener('submit', async e => {
      e.preventDefault(); if (busy) return;
      const f = e.target, title = f.title.value.trim(); if (!title) return;
      busy = true; main.setAttribute('aria-busy', 'true');
      try {
        const forTrade = f.querySelector('input[name="bk-kind"]:checked')?.value === 'trade';
        const c = await api('/api/binders', { action: 'create', title, forTrade, theme: 'cyan', public: true, lite: true });
        making = false; busy = false;
        await act({ action: 'add', id: c.created, copyIds: ids }, d => added(d, title));
      } catch (err) { busy = false; main.removeAttribute('aria-busy'); fail(err); }
    });
    api('/api/binders?lite=1&ids=' + encodeURIComponent(ids.join(','))).then(d => { D = d; if (open === o) draw(); }).catch(e => { if (open === o) { main.innerHTML = ''; fail(e); } });
  }

  // ---------- Share Binder ----------
  const FONT = "'Cardbit Outfit','Cardbit Outfit Fallback',system-ui,sans-serif", BODY = "'Cardbit Atkinson','Cardbit Atkinson Fallback',system-ui,sans-serif";
  function photo(src) {
    if (!src) return Promise.resolve(null);
    if (/^https:\/\/(product-images|tcgplayer-cdn)\.tcgplayer\.com\//.test(src)) src = '/api/card-image?u=' + encodeURIComponent(src);
    return new Promise(res => {
      const im = new Image(); if (!/^(data:|blob:)/.test(src)) im.crossOrigin = 'anonymous';
      const t = setTimeout(() => res(null), 7000);
      im.onload = () => { clearTimeout(t); res(im); }; im.onerror = () => { clearTimeout(t); res(null); }; im.src = src;
    });
  }
  const fonts = () => Promise.race([Promise.all(["800 40px 'Cardbit Outfit'", "700 30px 'Cardbit Atkinson'"].map(f => document.fonts?.load?.(f) || null)).catch(() => null), new Promise(r => setTimeout(r, 2500))]);
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function fitText(g, s, x, y, size, weight, color, max, font) {
    g.fillStyle = color; g.font = weight + ' ' + size + 'px ' + font;
    while (size > 18 && g.measureText(s).width > max) { size--; g.font = weight + ' ' + size + 'px ' + font; }
    g.fillText(s, x, y, max);
  }
  function poster(b, pics, logo) {
    const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); if (!g) throw Error('no canvas');
    const accent = THEME[b.theme] || THEME.cyan, total = Number(b.count) || b.cards.length;
    g.fillStyle = '#101619'; g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(W / 2, 120, 40, W / 2, 300, 900); glow.addColorStop(0, accent + '55'); glow.addColorStop(1, '#10161900');
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    if (logo) { const h = 58, w = logo.naturalWidth * h / logo.naturalHeight; g.drawImage(logo, 64, 58, w, h); }
    g.textAlign = 'right'; g.fillStyle = accent; g.font = '800 30px ' + FONT; g.fillText(b.forTrade ? 'OPEN TO TRADES' : 'SHOWCASE BINDER', W - 64, 100); g.textAlign = 'left';
    fitText(g, b.title, 64, 200, 70, 800, '#ffffff', W - 128, FONT);
    fitText(g, (b.owner ? b.owner + '’s Binder' : 'Binder') + ' · ' + total + (total === 1 ? ' Card' : ' Cards'), 64, 252, 34, 700, '#b6c4c5', W - 128, BODY);
    // the binder page: 3x3 pockets
    const px = 64, py = 292, pw = W - 128, ph = 940;
    rr(g, px, py, pw, ph, 34); g.fillStyle = '#0b1114'; g.fill(); g.lineWidth = 6; g.strokeStyle = accent + 'aa'; g.stroke();
    const gap = 22, cw = (pw - gap * 4) / 3, ch = (ph - gap * 4) / 3;
    for (let i = 0; i < 9; i++) {
      const x = px + gap + (i % 3) * (cw + gap), y = py + gap + Math.floor(i / 3) * (ch + gap), card = b.cards[i], im = pics[i];
      rr(g, x, y, cw, ch, 16); g.fillStyle = '#ffffff0d'; g.fill();
      if (!card) { g.lineWidth = 2; g.strokeStyle = '#ffffff22'; g.stroke(); continue; }
      if (im) {
        const s = Math.min(cw / im.naturalWidth, ch / im.naturalHeight), iw = im.naturalWidth * s, ih = im.naturalHeight * s, ix = x + (cw - iw) / 2, iy = y + (ch - ih) / 2;
        g.save(); rr(g, ix, iy, iw, ih, 12); g.clip(); g.drawImage(im, ix, iy, iw, ih); g.restore();
        rr(g, ix, iy, iw, ih, 12); g.lineWidth = 5; g.strokeStyle = TIER[card.tier] || '#2a3b40'; g.stroke();
      } else {
        g.lineWidth = 4; g.strokeStyle = TIER[card.tier] || '#2a3b40'; g.stroke();
        g.save(); g.beginPath(); g.rect(x + 12, y, cw - 24, ch); g.clip(); fitText(g, card.name, x + 16, y + ch / 2, 28, 800, '#fff', cw - 32, FONT); g.restore();
      }
    }
    g.textAlign = 'center'; g.fillStyle = '#ffffff'; g.font = '800 34px ' + FONT;
    g.fillText(total > 9 ? 'See All ' + total + ' Cards on Cardbit' : 'See It on Cardbit', W / 2, 1290);
    g.fillStyle = accent; g.font = '700 26px ' + BODY; g.fillText(String(b.url).replace(/^https?:\/\//, ''), W / 2, 1326); g.textAlign = 'left';
    return c;
  }
  function share(b) {
    if (!b || !b.url) return;
    const url = new URL(b.url, location.origin).href;
    const data = { ...b, url, cards: b.cards || [] };
    const o = sheet('cbbk-sh', '<p class="cbbk-kicker">Share Binder</p><h2 id="cbbk-sh">' + esc(b.title) + '</h2>' +
      '<div class="cbbk-poster" data-bk-poster aria-busy="true"><p class="cbbk-muted">Preparing the Image…</p></div>' +
      (b.private ? '<p class="cbbk-muted">This binder is only shown to you. Turn on Show on My Profile in Binder Settings so others can see it.</p>' : b.friendsOnly ? '<p class="cbbk-muted">Your profile is private, so only friends can open this link.</p>' : '') +
      '<div class="cbbk-acts"><button type="button" class="cb-primary" data-bk-send hidden>Share</button><button type="button" class="cb-secondary" data-bk-copy >Copy Link</button><button type="button" class="cb-secondary" data-bk-save disabled>Save Image</button></div>' +
      '<p class="cbbk-note" role="status" aria-live="polite"></p>');
    const box = o.box, stage = box.querySelector('[data-bk-poster]'), note = box.querySelector('.cbbk-note');
    const send = box.querySelector('[data-bk-send]'), save = box.querySelector('[data-bk-save]');
    let file = null;
    const text = (b.forTrade ? 'My Open To Trades binder on Cardbit: ' : 'Check out my binder on Cardbit: ') + b.title;
    if (navigator.share) send.hidden = false;
    const reward = () => {
      if (!window.CardbitSiteSession?.signedIn && !document.documentElement.classList.contains('cb-member')) return;
      fetch('/api/share-reward', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'claim' }) })
        .then(r => (r.ok ? r.json() : null)).then(r => { if (r && !r.already && !r.off) window.CardbitSparks?.sync(); if (r && !r.already && !r.off && open === o) note.textContent = 'Daily Share Reward Added.'; }).catch(() => {});
    };
    send.onclick = async () => {
      try {
        const payload = file && navigator.canShare?.({ files: [file] }) ? { files: [file], title: b.title, text: text + ' ' + url } : { title: b.title, text, url };
        await navigator.share(payload); reward();
      } catch (e) { if (e.name !== 'AbortError') note.textContent = 'Sharing Is Unavailable Here. Use Copy Link.'; }
    };
    box.querySelector('[data-bk-copy]').onclick = async () => {
      try { await navigator.clipboard.writeText(url); note.textContent = 'Link Copied.'; } catch { note.textContent = url; }
    };
    save.onclick = () => {
      if (!file) return; reward();
      const u = URL.createObjectURL(file), a = document.createElement('a'); a.href = u; a.download = file.name; box.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    };
    Promise.all([fonts(), Promise.all(data.cards.slice(0, 9).map(c => photo(c.image))), photo('/site/assets/cardbit-brand-lockup.webp')]).then(async ([, pics, logo]) => {
      if (open !== o) return;
      try {
        const canvas = poster(data, pics, logo);
        canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'Share Image of ' + b.title);
        stage.replaceChildren(canvas); stage.removeAttribute('aria-busy');
        const blob = await new Promise((ok, no) => canvas.toBlob(x => (x ? ok(x) : no(Error('png'))), 'image/png'));
        const slug = String(b.title).normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'binder';
        file = new File([blob], 'cardbit-' + slug + '-binder.png', { type: 'image/png' });
        save.disabled = false;
      } catch { stage.innerHTML = '<p class="cbbk-muted">The Image Could Not Be Prepared. You Can Still Copy the Link.</p>'; stage.removeAttribute('aria-busy'); }
    });
  }

  window.CardbitBinders = Object.freeze({ add, share, close });
})();
