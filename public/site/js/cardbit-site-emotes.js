/* Cardbit site: emote reactions (Trevor, Dec 1 2026).
   "It doesn't make sense to have your character emote 100% of the time. I'd rather it be an unlock to have reactions
   you can use in chat, or during pack openings."
   - Icons are always the still character. An emote is your BitBot reacting: it plays once (about 2.4s twice), then
     rests on its still pose. Tap any emote to play it again. Reduced motion: still pose only, never animated.
   - window.CardbitEmotes = { load, setTray, tray, img, play, burst, pickerHtml, pillsHtml, resultsBar, lockText }
     load() fetches the viewer's Emote Tray from /api/emotes (cached); chat hands its copy in with setTray().
   - resultsBar(box, {cards, sample}) adds the "React" button + menu to the pack results (cardbit-site-decode.js). A reaction on a
     paid opening is saved on its pulls (POST /api/emotes {action:"pull"}) and shows in Live Pulls and chat's big-pull
     cards. Demo Openings play the emote locally and post nothing. */
(() => {
  'use strict';
  if (window.CardbitEmotes) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PLAY_MS = 4800; // two loops of every emote
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const url = (art) => '/site/img/pass/emotes/' + art + '.svg';
  const still = (art) => '/site/img/pass/emotes/still/' + art + '.svg';
  const LOCK = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M12 2a5 5 0 0 1 5 5v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v3h6V7a3 3 0 0 0-3-3z"/></svg>';

  const css = document.createElement('style');
  css.textContent = [
    '.cbem-img{display:block;border-radius:50%;background:#10262b;flex:none}',
    'button.cbem-replay{padding:0;border:0;background:none;cursor:pointer;border-radius:50%;line-height:0}',
    'button.cbem-replay:focus-visible{outline:2px solid #2EE6F0;outline-offset:2px}',
    // picker grid (chat composer, reaction menus, results "more")
    '.cbem-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}',
    '.cbem-opt{position:relative;display:grid;justify-items:center;gap:3px;padding:6px 2px;border:1px solid #23383d;border-radius:12px;background:#0b1719;color:#e8f4f3;font:700 .7rem/1.1 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;cursor:pointer}',
    '.cbem-opt img{width:44px;height:44px;border-radius:50%}',
    '.cbem-opt:hover{border-color:#2EE6F0}.cbem-opt:focus-visible{outline:2px solid #2EE6F0;outline-offset:1px}',
    '.cbem-opt.is-locked{cursor:help;color:#8796a0}.cbem-opt.is-locked img{filter:grayscale(.9) brightness(.5)}',
    '.cbem-opt i{position:absolute;top:4px;right:4px;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:#2a1e0e;color:#FFB65C}',
    '.cbem-opt[aria-pressed="true"]{border-color:#2EE6F0;box-shadow:0 0 0 2px #2EE6F0 inset}',
    // reaction pills
    '.cbem-pills{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}',
    '.cbem-pill{display:inline-flex;align-items:center;gap:3px;padding:1px 7px 1px 2px;border:1px solid #23383d;border-radius:999px;background:#0b1719;color:#cfe0e2;font:800 .72rem/1 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;cursor:pointer}',
    '.cbem-pill img{width:20px;height:20px;border-radius:50%}',
    '.cbem-pill[aria-pressed="true"]{border-color:#2EE6F0;background:#0f3138;color:#fff}',
    '.cbem-pill:disabled{cursor:default}',
    '.cbem-pill:focus-visible{outline:2px solid #2EE6F0;outline-offset:1px}',
    // big pop over the results screen
    '.cbem-pop{position:absolute;z-index:30;left:50%;top:14%;width:min(34cqw,34vw,200px);aspect-ratio:1;transform:translate(-50%,0) scale(.3);opacity:0;pointer-events:none;transition:transform .35s cubic-bezier(.2,1.5,.4,1),opacity .25s}',
    '.cbem-pop.on{transform:translate(-50%,0) scale(1);opacity:1}',
    '.cbem-pop.out{transform:translate(-50%,-30%) scale(.5);opacity:0;transition:transform .45s ease-in,opacity .45s}',
    '.cbem-pop img{width:100%;height:100%;border-radius:50%;box-shadow:0 0 0 4px rgba(46,230,240,.55),0 18px 50px rgba(0,0,0,.6)}',
    '.cbem-pop b{position:absolute;left:50%;bottom:-14px;transform:translateX(-50%);padding:4px 12px;border-radius:999px;background:#2EE6F0;color:#06272b;font:800 .85rem/1 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;white-space:nowrap}',
    // results: one React button + its menu
    '.cbem-bar{display:contents}.cbem-bar[hidden]{display:none}',
    ':is(#cardbit-store,html) .cbd-btn.cbem-react{display:inline-flex;align-items:center;gap:6px}',
    ':is(#cardbit-store,html) .cbd-btn.cbem-react img{width:22px;height:22px;margin:-4px 0;border-radius:50%;flex:none}',
    ':is(#cardbit-store,html) .cbd-btn.cbem-react[aria-expanded="true"],:is(#cardbit-store,html) .cbd-btn.cbem-react.is-set{border-color:#2EE6F0}',
    '.cbem-menu{position:absolute;z-index:25;left:50%;transform:translateX(-50%);width:max-content;max-width:calc(100% - 20px);padding:10px;border:1px solid #2EE6F0;border-radius:14px;background:rgba(6,16,19,.97);box-shadow:0 14px 40px rgba(0,0,0,.6)}',
    '.cbem-menu[hidden]{display:none}',
    '.cbem-menu .cbem-row{display:grid;grid-template-columns:repeat(5,40px);gap:8px;justify-content:center}',
    ':is(#cardbit-store,html) .cbem-menu button.cbem-btn{position:relative;width:40px;height:40px;padding:0;border:1px solid #23383d;border-radius:50%;background:#0b1719;cursor:pointer;line-height:0;transition:transform .15s}',
    ':is(#cardbit-store,html) .cbem-menu button.cbem-btn img{width:100%;height:100%;border-radius:50%}',
    ':is(#cardbit-store,html) .cbem-menu button.cbem-btn:hover{transform:translateY(-2px);border-color:#2EE6F0}',
    ':is(#cardbit-store,html) .cbem-menu button.cbem-btn[aria-pressed="true"]{border-color:#2EE6F0;box-shadow:0 0 0 2px #2EE6F0}',
    ':is(#cardbit-store,html) .cbem-menu button.cbem-btn.is-locked img{filter:grayscale(.9) brightness(.45)}',
    ':is(#cardbit-store,html) .cbem-menu button.cbem-btn.is-locked i{position:absolute;right:-3px;bottom:-3px;display:grid;place-items:center;width:17px;height:17px;border-radius:50%;background:#2a1e0e;color:#FFB65C}',
    ':is(#cardbit-store,html) .cbem-menu button.cbem-btn:focus-visible{outline:2px solid #2EE6F0;outline-offset:2px}',
    '.cbem-menu p{margin:0;max-width:240px;text-align:center;color:#a8b3c7;font:600 .8rem/1.3 "Atkinson Hyperlegible Next","Cardbit Atkinson","Cardbit Atkinson Fallback",system-ui,sans-serif}',
    '.cbem-menu p:not(:empty){margin-top:8px}',
    '.cbem-menu p.is-ok{color:#7df3a8}.cbem-menu p.is-lock{color:#FFD59A}.cbem-menu p.is-err{color:#ff8a8a}.cbem-menu p a{color:#2EE6F0}',
    '@media (prefers-reduced-motion:reduce){.cbem-pop,.cbem-pop.on,.cbem-pop.out{transition:none}}',
  ].join('');
  document.head.append(css);

  let tray = null, loading = null;
  function setTray(t) { if (t && Array.isArray(t.emotes)) tray = t; return tray; }
  function load(force) {
    if (tray && !force) return Promise.resolve(tray);
    if (loading && !force) return loading;
    loading = fetch('/api/emotes', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null)).then((d) => setTray(d && d.tray)).catch(() => null).finally(() => { loading = null; });
    return loading;
  }
  const lockText = (e) => (e.how ? e.how + ' to Unlock ' + e.name + '.' : '');

  /** Emote image markup. o.play = start animated (settles to still by itself once inserted and play()ed). */
  function img(art, size, o) {
    o = o || {};
    return '<img class="cbem-img' + (o.cls ? ' ' + esc(o.cls) : '') + '" alt="' + esc(o.alt || '') + '" width="' + size + '" height="' + size + '" src="' + esc(o.play && !reduce() ? url(art) : still(art)) + '" data-cbem-art="' + esc(art) + '"' + (o.key ? ' data-cbem-key="' + esc(o.key) + '"' : '') + ' loading="lazy" decoding="async">';
  }
  /** Play an emote image once, then rest on the still pose. */
  function play(el, ms) {
    if (!el || !el.dataset || !el.dataset.cbemArt || reduce()) return;
    clearTimeout(el.cbeT);
    const art = el.dataset.cbemArt;
    el.src = url(art) + '#p' + Date.now(); // new fragment restarts the SVG's animation
    el.cbeT = setTimeout(() => { el.src = still(art); }, ms || PLAY_MS);
  }
  /** Big pop of an emote over a host (results screen), then it floats away. */
  function burst(host, art, label) {
    if (!host) return;
    host.querySelectorAll(':scope > .cbem-pop').forEach((n) => n.remove());
    const p = document.createElement('div'); p.className = 'cbem-pop'; p.setAttribute('aria-hidden', 'true');
    p.innerHTML = '<img alt="" src="' + esc(reduce() ? still(art) : url(art) + '#p' + Date.now()) + '">' + (label ? '<b>' + esc(label) + '</b>' : '');
    host.append(p); void p.offsetWidth; p.classList.add('on');
    setTimeout(() => { p.classList.add('out'); setTimeout(() => p.remove(), 500); }, reduce() ? 1600 : 2600);
  }
  /** Picker grid markup. attr = data attribute name for picks (unlocked) and locks. */
  function pickerHtml(t, attr, extra) {
    if (!t) return '<p class="cbem-note">Loading Emotes…</p>';
    return '<div class="cbem-grid" role="group" aria-label="Emotes">' + t.emotes.map((e) =>
      '<button type="button" class="cbem-opt' + (e.unlocked ? '' : ' is-locked') + '" data-' + attr + '="' + esc(e.id) + '"' + (e.unlocked ? '' : ' data-cbem-locked="1" aria-disabled="true"') + (extra || '') +
      ' aria-label="' + esc(e.name + (e.unlocked ? '' : ', Locked: ' + e.how)) + '" title="' + esc(e.unlocked ? e.name : e.how) + '">' +
      '<img alt="" src="' + esc(e.still) + '" width="44" height="44" loading="lazy">' + (e.unlocked ? '' : '<i>' + LOCK + '</i>') + '<span>' + esc(e.name) + '</span></button>').join('') + '</div>';
  }
  /** Reaction pills. attrs(p) returns extra attribute markup per pill (e.g. the target id). disabled = read-only. */
  function pillsHtml(list, attr, target, disabled) {
    if (!list || !list.length) return '';
    return '<div class="cbem-pills">' + list.map((p) => '<button type="button" class="cbem-pill" data-' + attr + '="' + esc(p.emote) + '" data-cbem-target="' + esc(target) + '" aria-pressed="' + !!p.mine + '"' + (disabled ? ' disabled' : '') +
      ' aria-label="' + esc(p.n + ' ' + nameOf(p.emote) + (p.mine ? ', including you' : '')) + '"><img alt="" src="' + esc(p.still || still(p.art)) + '" width="20" height="20" loading="lazy">' + p.n + '</button>').join('') + '</div>';
  }
  const NAMES = { hype: 'Hype', love: 'Love', sad: 'Unlucky', think: 'Hmm', lol: 'LOL', cool: 'Cool', shock: 'Shocked', legend: 'Legendary', snowball: 'Snowball', cozy: 'Cozy', brr: 'Brr' };
  const nameOf = (id) => (tray && (tray.emotes.find((e) => e.id === id) || {}).name) || NAMES[id] || 'Emote';

  // Any emote image a person taps plays again (chat messages, the tray, Live Pulls badges).
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('button.cbem-replay');
    if (b) play(b.querySelector('img[data-cbem-art]'));
  });

  /* Pack results: one "React" button beside the other result buttons; it opens a small menu of emotes (Trevor, Dec 5
     2026: "The react button should just be one button that opens a react menu"). Unlocked emotes first; locked ones say
     how to unlock. */
  function resultsBar(box, o) {
    if (!box || box.querySelector('.cbem-bar')) return;
    const cards = (o && o.cards) || [];
    const ids = cards.map((c) => c && c.copyId).filter((x) => typeof x === 'string' && x);
    const bar = document.createElement('div'); bar.className = 'cbem-bar'; bar.hidden = true;
    const place = () => {
      const ab = box.querySelector('.cbd-actbar');
      if (ab) { ab.append(bar); return; }
      const acts = box.querySelector(':scope > .cbd-acts');
      if (acts) acts.append(bar); else box.append(bar);
    };
    place();
    let chosen = null, busy = false;
    load().then((t) => {
      if (!t || !bar.isConnected) return;
      place(); // the results may have moved their buttons into one bar meanwhile
      const list = t.emotes.filter((e) => e.unlocked).concat(t.emotes.filter((e) => !e.unlocked && e.lockCode !== 'ultimate'));
      const first = list.find((e) => e.unlocked) || list[0];
      const stage = box.parentNode;
      bar.innerHTML = '<button type="button" class="cbd-btn cbem-react" aria-haspopup="true" aria-expanded="false" aria-label="React" title="React">' +
        (first ? '<img alt="" src="' + esc(first.still) + '" width="22" height="22">' : '') + '<span>React</span></button>';
      const btn = bar.querySelector('.cbem-react');
      const menu = document.createElement('div'); menu.className = 'cbem-menu'; menu.hidden = true;
      menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', 'React to Your Pulls');
      menu.innerHTML = '<div class="cbem-row" role="group" aria-label="Emotes"></div><p role="status" aria-live="polite"></p>';
      stage.append(menu);
      const row = menu.querySelector('.cbem-row'), note = menu.querySelector('p');
      const say = (text, kind, link) => { note.className = kind ? 'is-' + kind : ''; note.innerHTML = esc(text) + (link ? ' <a href="' + esc(link[0]) + '">' + esc(link[1]) + '</a>' : ''); };
      let closeT = 0;
      const position = () => {
        const sr = stage.getBoundingClientRect(), br = btn.getBoundingClientRect();
        menu.style.bottom = Math.max(8, sr.bottom - br.top + 8) + 'px';
      };
      const open = (on) => {
        clearTimeout(closeT);
        menu.hidden = !on; btn.setAttribute('aria-expanded', String(on));
        if (on) { say('', ''); position(); (row.querySelector('[aria-pressed="true"]') || row.querySelector('.cbem-btn:not(.is-locked)') || row.querySelector('.cbem-btn'))?.focus({ preventScroll: true }); }
      };
      btn.addEventListener('click', () => open(menu.hidden));
      const away = (ev) => {
        if (!menu.isConnected || !box.isConnected) { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc_, true); menu.remove(); return; }
        if (!menu.hidden && !menu.contains(ev.target) && !btn.contains(ev.target)) open(false);
      };
      const esc_ = (ev) => { if (ev.key === 'Escape' && !menu.hidden) { ev.stopPropagation(); open(false); btn.focus({ preventScroll: true }); } };
      document.addEventListener('pointerdown', away, true);
      document.addEventListener('keydown', esc_, true);
      new MutationObserver((m, mo) => { if (!box.isConnected) { menu.remove(); mo.disconnect(); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc_, true); } }).observe(stage, { childList: true });
      const showChosen = (e) => {
        const im = btn.querySelector('img'); if (im && e) im.src = e.still;
        btn.querySelector('span').textContent = e ? e.name : 'React'; btn.setAttribute('aria-label', e ? 'Reaction: ' + e.name : 'React');
        btn.classList.toggle('is-set', !!e);
      };
      for (const e of list) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'cbem-btn' + (e.unlocked ? '' : ' is-locked');
        b.dataset.emote = e.id; b.setAttribute('aria-pressed', 'false');
        b.setAttribute('aria-label', e.name + (e.unlocked ? '' : ', Locked: ' + e.how)); b.title = e.unlocked ? e.name : e.how;
        if (!e.unlocked) b.setAttribute('aria-disabled', 'true');
        b.innerHTML = '<img alt="" src="' + esc(e.still) + '" width="40" height="40">' + (e.unlocked ? '' : '<i>' + LOCK + '</i>');
        b.addEventListener('click', async () => {
          if (!e.unlocked) { say(lockText(e), 'lock', ['/rewards?tab=emote', 'See Emote Tray']); return; }
          if (busy) return;
          burst(stage, e.art, e.name);
          row.querySelectorAll('.cbem-btn').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          if (o && o.sample) { showChosen(e); say('Demo Opening: Your Reaction Plays Here but Isn’t Posted.', ''); closeT = setTimeout(() => open(false), 1600); return; }
          if (!ids.length) { open(false); return; }
          const clear = chosen === e.id;
          busy = true;
          try {
            const r = await fetch('/api/emotes', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'pull', ids, emote: clear ? null : e.id }) });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(d.error || 'We Couldn’t Save Your Reaction.');
            chosen = clear ? null : e.id;
            if (clear) { b.setAttribute('aria-pressed', 'false'); showChosen(null); say('Reaction Removed.', ''); }
            else { showChosen(e); say('Shows on ' + (ids.length > 1 ? 'These Pulls' : 'This Pull') + ' in Live Pulls.', 'ok'); }
            closeT = setTimeout(() => open(false), 1600);
          } catch (err) { say(err.message, 'err'); b.setAttribute('aria-pressed', 'false'); }
          finally { busy = false; }
        });
        row.append(b);
      }
      bar.hidden = false;
    });
    return bar;
  }

  window.CardbitEmotes = { load, setTray, tray: () => tray, img, play, burst, pickerHtml, pillsHtml, resultsBar, lockText, url, still, nameOf, PLAY_MS };
})();
