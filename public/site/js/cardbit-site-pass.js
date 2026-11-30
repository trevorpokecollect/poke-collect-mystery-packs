/* Pack Pass portrait frames and the Rewards page emote picker (site only).
   window.cardbitPass = { frames, framesSm } comes from the server (app/site/play/pass-icons.ts).
   - CardbitPass.frame(node, tier): puts the member's frame around an avatar element (any size).
   - CardbitPass.html(tier, small): frame <img> markup for code that builds HTML strings (chat, header).
   - CardbitPass.picker(root, data, choose): the "Pack Pass Emotes" panel on the Rewards page, followed by
     "My Opening Style" (card sleeve + reveal effect for the member's own openings; data.style from /api/rewards). */
(() => {
  if (window.CardbitPass) return;
  const cfg = window.cardbitPass || { frames: {}, framesSm: {} };
  const plan = () => window.cardbitPlan || { name: 'Pack Pass', short: 'Pass', path: '/pass' };
  const TIER_NAME = { plus: 'Plus', pro: 'Pro', ultimate: 'Ultimate' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const css = document.createElement('style');
  css.textContent = [
    // Frames: the ring image is 148.8% of the avatar and sits so the avatar fills its round hole (see
    // scripts/site/emotes/make-frames.mjs). Host pages style avatar <img>s (width:100%, border-radius,
    // box-shadow rings), so the frame's geometry is !important and the framed avatar is made round.
    '.cbpf-host{position:relative!important;overflow:visible!important;border-radius:50%!important;box-shadow:none!important;outline-offset:6px}',
    '.cbpf-host>:not(.cbpf-ring):not(.cbpf-sr){border-radius:50%!important}',
    // Big frames (Rewards hero, podium) get room for the ring and the tier plate below it, sized from the
    // avatar's own width (--cbpf-w, kept current by a ResizeObserver) so nothing overlaps the text beside it.
    '.cbpf-host.cbpf-sm{margin-inline:5px!important}',
    '.cbpf-host.cbpf-lg{margin:calc(var(--cbpf-w,96px)*.2) calc(var(--cbpf-w,96px)*.25) calc(var(--cbpf-w,96px)*.3)!important}',
    'img.cbpf-ring{position:absolute!important;inset:auto!important;left:-24.4%!important;top:-19.8%!important;width:148.8%!important;height:148.8%!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;background:none!important;box-shadow:none!important;outline:0!important;filter:none!important;opacity:1!important;transform:none!important;object-fit:fill!important;pointer-events:none;z-index:2}',
    // Small (plate-less) frames: room for the ring so it never covers neighbours.
    '.cbpf-mini{position:relative;display:inline-grid;place-items:center;flex:none;margin:4px;line-height:0;vertical-align:middle}',
    '.cbpf-sr{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;clip:rect(0 0 0 0)!important;white-space:nowrap!important}',
    '.cbp-panel{margin-top:22px;padding:18px;border:1px solid #2b3d42;border-radius:16px;background:linear-gradient(160deg,#10262b,#0c1a1e)}',
    '.cbp-panel h3{margin:0;font:800 1.15rem "Cardbit Outfit",system-ui,sans-serif}',
    '.cbp-panel>p{margin:4px 0 14px;color:#a8b3c7}',
    '.cbp-chars{display:flex;gap:8px;overflow-x:auto;padding:4px 2px 10px;scrollbar-width:thin}',
    '.cbp-char{flex:none;display:grid;justify-items:center;gap:4px;width:74px;padding:6px 4px;border:1px solid transparent;border-radius:12px;background:none;color:#cfe0e2;font:600 .74rem "Cardbit Outfit",system-ui,sans-serif;cursor:pointer}',
    '.cbp-char img{width:48px;height:48px;border-radius:50%;display:block}',
    '.cbp-char[aria-pressed="true"]{border-color:#2EE6F0;background:#0f3138;color:#fff}',
    '.cbp-char:focus-visible,.cbp-emote:focus-visible{outline:2px solid #2EE6F0;outline-offset:2px}',
    '.cbp-emotes{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}',
    '.cbp-emote{position:relative;display:grid;justify-items:center;gap:6px;padding:10px 6px;border:1px solid #2b3d42;border-radius:14px;background:#0b1719;color:#e8f4f3;font:700 .86rem "Cardbit Outfit",system-ui,sans-serif;cursor:pointer}',
    '.cbp-emote img{width:84px;height:84px;border-radius:50%}',
    '.cbp-emote small{font:600 .7rem "Cardbit Outfit",system-ui,sans-serif;color:#a8b3c7}',
    '.cbp-emote.is-ult small{color:#FFC94D}',
    '.cbp-emote[aria-pressed="true"]{border-color:#2EE6F0;box-shadow:0 0 0 2px #2EE6F0 inset}',
    
    '.cbp-join{display:inline-flex;margin-top:14px}',
    '.cbp-panel h4{margin:16px 0 8px;font:800 .95rem "Cardbit Outfit",system-ui,sans-serif;color:#cfe0e2}',
    '.cbp-sleeves{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px}',
    '.cbp-sleeve{display:grid;justify-items:center;gap:5px;padding:8px 6px;border:1px solid #2b3d42;border-radius:14px;background:#0b1719;color:#e8f4f3;font:700 .8rem "Cardbit Outfit",system-ui,sans-serif;cursor:pointer}',
    '.cbp-sleeve img{width:72px;aspect-ratio:600/837;border-radius:6px}',
    '.cbp-sleeve .cbp-none{width:72px;aspect-ratio:600/837;border-radius:6px;border:1px dashed #3a5257;display:grid;place-items:center;color:#a8b3c7;font-size:.7rem}',
    '.cbp-sleeve small{font:600 .68rem "Cardbit Outfit",system-ui,sans-serif;color:#a8b3c7}.cbp-sleeve.is-ult small{color:#FFC94D}',
    ':is(#cardbit-store,body) .cbp-panel button.cbp-sleeve[aria-pressed="true"],:is(#cardbit-store,body) .cbp-panel button.cbp-fx[aria-pressed="true"]{border-color:#2EE6F0;background:#0f3138;box-shadow:0 0 0 2px #2EE6F0 inset}',
    '.cbp-sleeve:disabled,.cbp-fx:disabled{cursor:not-allowed;opacity:.5}',
    '.cbp-fxs{display:flex;flex-wrap:wrap;gap:6px}',':is(#cardbit-store,body) .cbp-panel button.cbp-fx,:is(#cardbit-store,body) .cbp-panel button.cbp-sleeve{border:1px solid #2b3d42}',':is(#cardbit-store,body) .cbp-panel button.cbp-fx{padding:6px 11px;background:#0b1719}',':is(#cardbit-store,body) .cbp-panel button.cbp-sleeve{padding:8px 6px;background:#0b1719}',
    '.cbp-fx{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border:1px solid #2b3d42;border-radius:999px;background:#0b1719;color:#e8f4f3;font:600 .8rem "Cardbit Outfit",system-ui,sans-serif;cursor:pointer}',
    '.cbp-fx img{width:22px;height:22px;border-radius:50%}',
    '.cbp-sleeve:focus-visible,.cbp-fx:focus-visible{outline:2px solid #2EE6F0;outline-offset:2px}',
    '.cbp-note{margin:8px 0 0;color:#a8b3c7;font-size:.85rem}.cbp-err{color:#ff8a8a}',
    '.cbp-char-art{position:relative;display:block}.cbp-char.is-locked img{filter:grayscale(.85) brightness(.55)}',
    '.cbp-char-lock{position:absolute;left:50%;bottom:-4px;transform:translateX(-50%);display:inline-flex;align-items:center;gap:2px;padding:2px 5px;border-radius:999px;background:#2a1e0e;color:#FFB65C;font:800 .62rem/1 "Cardbit Outfit",system-ui,sans-serif;font-style:normal;white-space:nowrap}',
    '.cbp-char-lock svg{width:10px;height:10px}',
    '.cbp-charnote,.cbp-current{display:flex;align-items:center;gap:6px;margin:0 0 10px;font-size:.88rem}',
    '.cbp-charnote{padding:8px 10px;border-radius:10px;background:#2a1e0e;color:#FFD59A}.cbp-current{color:#a5f5ed}.cbp-current b{color:#fff}',
    '.cbp-emote-art,.cbp-sleeve-art{position:relative;display:block}',
    '.cbp-lock,.cbp-on{position:absolute;right:-2px;bottom:-2px;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;font-style:normal}',
    '.cbp-lock{background:#2a1e0e;color:#FFB65C;border:2px solid #0b1719}.cbp-on{background:#2EE6F0;color:#06272b;border:2px solid #0b1719}',
    '.cbp-sleeve-art .cbp-lock{right:-6px;bottom:-6px}',
    ':is(#cardbit-store,body) .cbp-panel button.is-locked{cursor:not-allowed}',
    '.cbp-emote.is-locked img,.cbp-sleeve.is-locked img,.cbp-fx.is-locked img{filter:grayscale(.85) brightness(.55)}',
    '.cbp-emote.is-locked small{color:#FFB65C}',
    '.cbp-fx.is-locked,.cbp-sleeve.is-locked{opacity:.72}',
    '.cbp-status{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-height:1.4em;margin:12px 0 0;font:700 .9rem "Cardbit Outfit",system-ui,sans-serif;color:#a8b3c7}',
    '.cbp-status:empty{margin:0;min-height:0}.cbp-status>span{flex:1 1 14em;min-width:0}.cbp-status>svg{flex:none}',
    '.cbp-status.is-ok{color:#7df3a8}.cbp-status.is-lock{color:#FFD59A}.cbp-status.is-err{color:#ff8a8a}',
    '.cbp-status a{color:#2EE6F0;text-decoration:underline}',
    '.cbp-msg.is-ok{color:#7df3a8}.cbp-msg.is-lock{color:#FFD59A}.cbp-msg.is-err{color:#ff8a8a}',
    // Regular icon grid (theme CSS styles only :disabled; locked icons stay focusable so they can say why).
    '.cbr .cbr-icon.is-locked{cursor:not-allowed}.cbr .cbr-icon.is-locked img{filter:grayscale(1) brightness(.45)}',
    '.cbp-shake{animation:cbp-shake .35s}@keyframes cbp-shake{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}',
    '.cbp-emote[aria-busy="true"]{opacity:.7}',
    '.cbp-pv{display:flex;gap:16px;align-items:center;margin:4px 0 6px;padding:12px;border:1px solid #2b3d42;border-radius:14px;background:#081214}',
    '.cbp-pv-stage{position:relative;flex:none;width:200px;height:220px;display:grid;place-items:center;border-radius:12px;background:radial-gradient(circle at 50% 55%,#12343a,#081214 70%);overflow:hidden}',
    '.cbp-pv-stage canvas{position:absolute;inset:0;width:100%;height:100%}',
    '.cbp-pv-card{position:relative;z-index:1;width:112px;aspect-ratio:600/837;border-radius:8px;overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,.5)}',
    '.cbp-pv-face{position:absolute;inset:0;display:grid;place-items:center;align-content:center;gap:6px;background:linear-gradient(160deg,#17213B,#0f3138 60%,#17213B);border:2px solid #2EE6F0;border-radius:8px}',
    '.cbp-pv-face img{width:64px;height:64px;border-radius:50%}.cbp-pv-face b{font:800 .72rem "Cardbit Outfit",system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#a5f5ed}',
    '.cbp-pv-sleeve{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;clip-path:inset(0 0 0 0)}',
    '.cbp-pv-line{position:absolute;left:-4px;right:-4px;top:0;height:3px;background:#2EE6F0;box-shadow:0 0 12px #2EE6F0;opacity:0}',
    '.cbp-pv-card.is-printing .cbp-pv-sleeve{transition:clip-path .7s linear;clip-path:inset(100% 0 0 0)}',
    '.cbp-pv-card.is-printing .cbp-pv-line{opacity:1;transition:top .7s linear;top:100%}',
    '.cbp-pv-card.is-shown .cbp-pv-line{opacity:0}.cbp-pv-card.is-shown .cbp-pv-sleeve{clip-path:inset(100% 0 0 0)}',
    '.cbp-pv-card.is-shown{animation:cbp-pop .35s ease-out}@keyframes cbp-pop{50%{transform:scale(1.06)}}',
    '.cbp-pv-side{display:grid;gap:10px;min-width:0}',
    '.cbp-pv-title{margin:0;font:800 1rem "Cardbit Outfit",system-ui,sans-serif;color:#fff}',
    '.cbp-pv-rk{display:flex;flex-wrap:wrap;gap:6px}',
    ':is(#cardbit-store,body) .cbp-panel .cbp-pv-rk button{padding:6px 10px;border:1px solid #2b3d42;border-radius:999px;background:#0b1719;color:#cfe0e2;font:700 .78rem "Cardbit Outfit",system-ui,sans-serif;cursor:pointer}',
    ':is(#cardbit-store,body) .cbp-panel .cbp-pv-rk button[aria-pressed="true"]{border-color:#2EE6F0;background:#0f3138;color:#fff}',
    ':is(#cardbit-store,body) .cbp-panel .cbp-pv-play{justify-self:start;padding:10px 16px;border:0;border-radius:10px;background:#2EE6F0;color:#06272b;font:800 .9rem "Cardbit Outfit",system-ui,sans-serif;cursor:pointer}',
    '.cbp-pv-rk button:focus-visible,.cbp-pv-play:focus-visible{outline:2px solid #fff;outline-offset:2px}',
    '.cbp-pv-fine{margin:0;color:#8796a0;font-size:.78rem}',
    '@media (max-width:560px){.cbp-pv{flex-direction:column;align-items:stretch}.cbp-pv-stage{width:100%;height:210px}}',
    '@media (prefers-reduced-motion:reduce){.cbp-shake,.cbp-pv-card.is-shown{animation:none}.cbp-pv-card.is-printing .cbp-pv-sleeve,.cbp-pv-card.is-printing .cbp-pv-line{transition:none}}',
  ].join('');
  document.head.append(css);

  const frameUrl = (tier, small) => (small ? cfg.framesSm : cfg.frames)[tier] || null;
  const label = (tier) => plan().name + ' ' + TIER_NAME[tier] + ' Member';
  function frame(node, tier, opts) {
    if (!node) return;
    node.querySelectorAll(':scope > .cbpf-ring, :scope > .cbpf-sr').forEach((n) => n.remove());
    node.classList.remove('cbpf-host', 'cbpf-lg', 'cbpf-sm');
    node.removeAttribute('data-pass-tier');
    const small = opts && 'small' in opts ? opts.small : node.getBoundingClientRect().width < 48;
    const url = tier && frameUrl(tier, small);
    if (!url) return;
    node.classList.add('cbpf-host');
    node.setAttribute('data-pass-tier', tier);
    if (small) node.classList.add('cbpf-sm');
    if (!small && !(opts && opts.room === false)) {
      node.classList.add('cbpf-lg');
      const size = () => node.style.setProperty('--cbpf-w', node.offsetWidth + 'px');
      size();
      if (!node.cbpfRo && window.ResizeObserver) { node.cbpfRo = new ResizeObserver(size); node.cbpfRo.observe(node); }
    }
    const img = new Image(); img.className = 'cbpf-ring'; img.alt = ''; img.src = url; img.decoding = 'async';
    img.setAttribute('aria-hidden', 'true');
    const sr = document.createElement('span'); sr.className = 'cbpf-sr'; sr.textContent = label(tier);
    node.append(img, sr);
  }
  /** Frame markup for code that builds HTML strings (chat, header). Put it inside a .cbpf-mini wrapper with the face. */
  function html(tier, small) {
    const url = tier && frameUrl(tier, small);
    return url ? '<img class="cbpf-ring" alt="" aria-hidden="true" src="' + esc(url) + '"><span class="cbpf-sr">' + esc(label(tier)) + '</span>' : '';
  }
  /** A face (img or initials markup) wrapped with its frame; returns the face unchanged without a plan. */
  function wrap(faceHtml, tier, small) {
    const f = html(tier, small);
    return f ? '<span class="cbpf-mini cbpf-host" data-pass-tier="' + esc(tier) + '">' + faceHtml + f + '</span>' : faceHtml;
  }

  // Rewards page: emotes grouped by character, after the regular icon grid.
  // Every tile stays focusable. A locked one says why (character level, Pro or Ultimate) when picked, and a
  // pick shows Saving / Saved / the error right under the grid (Trevor, Nov 30).
  const LOCK_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M12 2a5 5 0 0 1 5 5v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v3h6V7a3 3 0 0 0-3-3z"/></svg>';
  const CHECK_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>';
  let current = null, status = null, focusId = null;
  function emoteLock(c, e, tier) {
    if (!e.planUnlocked && e.ultimate) return { short: 'Ultimate Only', why: 'Legendary Emotes Are for ' + plan().name + ' Ultimate Members.', join: true };
    if (!e.planUnlocked) return { short: 'Pro and Ultimate', why: plan().name + ' Pro or Ultimate Unlocks Emotes.' + (tier === 'plus' ? ' Your Plus Plan Includes the Frame Only.' : ''), join: true };
    if (!c.levelUnlocked) return { short: 'Unlock ' + c.name + ' First', why: 'Unlock ' + c.name + ' First. Reach Level ' + c.minLevel + ' to Use Its Emotes.' };
    return null;
  }
  function setStatus(panel, st) {
    status = st;
    const n = panel.querySelector('.cbp-status'); if (!n) return;
    n.className = 'cbp-status' + (st ? ' is-' + st.kind : '');
    n.innerHTML = st ? (st.kind === 'ok' ? CHECK_SVG : st.kind === 'lock' ? LOCK_SVG : '') + '<span>' + esc(st.text) + '</span>' + (st.join ? ' <a href="' + esc(plan().path) + '">See ' + esc(plan().name) + '</a>' : '') : '';
  }
  function picker(root, data, choose) {
    const grid = root.querySelector('[data-rw-icons]');
    const pass = data && data.pass;
    if (!grid || !pass) return;
    const icons = JSON.parse(root.dataset.icons || '{}');
    let panel = root.querySelector('.cbp-panel');
    if (!panel) { panel = document.createElement('section'); panel.className = 'cbp-panel'; panel.setAttribute('aria-labelledby', 'cbp-title'); (root.querySelector('[data-rw-icon-status]') || grid).after(panel); } // under the regular icons' status line, so that line stays next to its grid
    const chosen = pass.characters.find((c) => c.emotes.some((e) => e.id === data.avatar.iconId));
    if (!current || !pass.characters.some((c) => c.id === current)) current = chosen ? chosen.id : pass.characters[0].id;
    const p = plan();
    const unlocked = pass.tier === 'pro' || pass.tier === 'ultimate';
    const intro = unlocked
      ? 'Pick an Animated Emote as Your Icon. It Shows in Chat, on the Leaderboard and in the Header. Each BitBot\'s Emotes Unlock With the BitBot.' + (pass.tier === 'ultimate' ? ' Legendary Emotes Are Yours as an Ultimate Member.' : ' Legendary Emotes Are for Ultimate Members.')
      : p.name + ' Pro Unlocks 4 Animated Emotes for Each BitBot You\'ve Unlocked. Ultimate Adds Legendary Emotes.' + (pass.tier ? ' Your Plus Frame Already Shows Around Your Icon.' : ' Every Plan Puts a Frame Around Your Icon.');
    const now = pass.characters.flatMap((c) => c.emotes.map((e) => [e.id, c.name + ' ' + e.name])).find(([id]) => id === data.avatar.iconId);
    panel.innerHTML = '<h3 id="cbp-title">' + esc(p.name) + ' Emotes</h3><p>' + esc(intro) + '</p>' +
      (now ? '<p class="cbp-current">' + CHECK_SVG + '<span>Your Icon: <b>' + esc(now[1]) + '</b></span></p>' : '') +
      '<div class="cbp-chars" role="group" aria-label="BitBots"></div><p class="cbp-charnote" hidden></p><div class="cbp-emotes" role="group" aria-label="Emotes"></div>' +
      '<p class="cbp-status" role="status" aria-live="polite"></p>' +
      (unlocked ? '' : '<a class="cb-primary cbp-join" href="' + esc(p.path) + '">See ' + esc(p.name) + '</a>');
    setStatus(panel, status);
    const chars = panel.querySelector('.cbp-chars');
    for (const c of pass.characters) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'cbp-char' + (c.levelUnlocked === false ? ' is-locked' : '');
      b.dataset.char = c.id;
      b.setAttribute('aria-pressed', String(c.id === current));
      b.setAttribute('aria-label', c.name + (c.levelUnlocked === false ? ', Unlocks at Level ' + c.minLevel : ''));
      b.innerHTML = '<span class="cbp-char-art"><img alt="" src="' + esc(icons[c.id + '-hype'] || '') + '" loading="lazy">' + (c.levelUnlocked === false ? '<i class="cbp-char-lock">' + LOCK_SVG + 'Lv ' + c.minLevel + '</i>' : '') + '</span><span>' + esc(c.name) + '</span>';
      b.addEventListener('click', () => { current = c.id; focusId = 'char:' + c.id; status = null; picker(root, data, choose); });
      chars.append(b);
    }
    const char = pass.characters.find((c) => c.id === current);
    const cn = panel.querySelector('.cbp-charnote');
    if (char.levelUnlocked === false) { cn.hidden = false; cn.innerHTML = LOCK_SVG + '<span>Unlock ' + esc(char.name) + ' at Level ' + char.minLevel + ' to Use Its Emotes. You\'re Level ' + esc(data.level) + '.</span>'; }
    const list = panel.querySelector('.cbp-emotes');
    for (const e of char.emotes) {
      const on = data.avatar.iconId === e.id;
      // An icon picked before this rule (or before a level change) stays theirs; it just shows as current.
      const lock = on ? null : emoteLock(char, e, pass.tier);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'cbp-emote' + (e.ultimate ? ' is-ult' : '') + (lock ? ' is-locked' : '');
      b.dataset.id = e.id;
      if (lock) b.setAttribute('aria-disabled', 'true');
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', char.name + ' ' + e.name + (lock ? ', Locked: ' + lock.short : on ? ', Your Icon' : ''));
      b.innerHTML = '<span class="cbp-emote-art"><img alt="" src="' + esc(icons[e.id] || '') + '" loading="lazy">' + (lock ? '<i class="cbp-lock">' + LOCK_SVG + '</i>' : on ? '<i class="cbp-on">' + CHECK_SVG + '</i>' : '') + '</span><span>' + esc(e.name) + '</span><small>' + esc(lock ? lock.short : on ? 'Your Icon' : e.ultimate ? 'Ultimate' : '') + '</small>';
      b.addEventListener('click', async () => {
        focusId = e.id;
        if (lock) { setStatus(panel, { kind: 'lock', text: lock.why, join: lock.join }); b.classList.remove('cbp-shake'); void b.offsetWidth; b.classList.add('cbp-shake'); return; }
        if (on) { setStatus(panel, { kind: 'ok', text: char.name + ' ' + e.name + ' Is Already Your Icon.' }); return; }
        setStatus(panel, { kind: 'wait', text: 'Saving…' });
        b.setAttribute('aria-busy', 'true');
        const r = await choose(e.id);
        // choose() re-renders this panel on success; on failure it doesn't, so write to whichever panel is live.
        const live = root.querySelector('.cbp-panel') || panel;
        if (r && r.ok) setStatus(live, { kind: 'ok', text: 'Saved. ' + char.name + ' ' + e.name + ' Is Now Your Icon.' });
        else if (r && r.busy) setStatus(live, { kind: 'wait', text: 'Still Saving Your Last Pick…' });
        else setStatus(live, { kind: 'err', text: (r && r.error) || 'We Couldn\'t Save Your Icon. Please Try Again.' });
        b.removeAttribute('aria-busy');
      });
      list.append(b);
    }
    if (focusId) {
      const f = focusId.startsWith('char:') ? panel.querySelector('.cbp-char[data-char="' + focusId.slice(5) + '"]') : panel.querySelector('.cbp-emote[data-id="' + focusId + '"]');
      if (f) f.focus({ preventScroll: true });
      focusId = null;
    }
    if (data.style) stylePanel(panel, data.style, icons, data.avatar.iconId);
  }

  // My Opening Style: sleeve + reveal effect, with a live preview of both. Saves straight to /api/rewards
  // and redraws this part only. Locked choices still preview (preview only, nothing saved).
  const ELEMENT = { card: 'Card Sparks', gold: 'Gold Coins', holo: 'Holo Prisms', fire: 'Flames', water: 'Splash', grass: 'Leaves', electric: 'Bolts', ice: 'Snowflakes', crystal: 'Crystal Shards', ghost: 'Ghost Wisps', wind: 'Gusts', dragon: 'Dragon Fire' };
  const RARITIES = [['Common', 0], ['Rare', 2], ['Epic', 3], ['Legendary', 4]];
  const pv = { sleeve: undefined, reveal: undefined, rk: 2, player: null };
  function stylePanel(panel, st, icons, iconId) {
    let box = panel.querySelector('.cbp-style');
    if (!box) { box = document.createElement('div'); box.className = 'cbp-style'; }
    panel.append(box);
    const p = plan();
    const charOf = (id) => st.characters.find((c) => c.id === id) || null;
    // What the preview shows: the last thing picked or previewed, else what's saved.
    if (pv.sleeve === undefined) pv.sleeve = st.sleeve;
    if (pv.reveal === undefined) pv.reveal = st.reveal;
    box.innerHTML = '<h3 style="margin-top:22px">My Opening Style</h3><p class="cbp-note">' + esc(st.unlocked
      ? 'Your sleeve covers each card until it prints, and your reveal effect plays behind the card. Only in your own openings, and it never changes what you pull.'
      : p.name + ' Pro and Ultimate Members Pick a Card Sleeve and Reveal Effect for Their Openings. Ultimate Adds the Gold Legendary Sleeve. Tap Any Style to Preview It.') + '</p>' +
      '<div class="cbp-pv" aria-label="Opening Preview" role="group"><div class="cbp-pv-stage"><canvas aria-hidden="true"></canvas><div class="cbp-pv-card"><div class="cbp-pv-face"><img alt="" hidden><b>Preview</b></div><img class="cbp-pv-sleeve" alt="" hidden><i class="cbp-pv-line"></i></div></div>' +
      '<div class="cbp-pv-side"><p class="cbp-pv-title"></p><div class="cbp-pv-rk" role="group" aria-label="Preview Rarity"></div>' +
      '<button type="button" class="cbp-pv-play">Play Preview</button><p class="cbp-pv-fine">Preview Only. It Spends No Cardbits and Awards No Card.' + (reduce() ? ' Your Device Asks for Reduced Motion, So This Shows a Still and Your Openings Skip the Effect.' : '') + '</p></div></div>' +
      '<h4>Card Sleeve</h4><div class="cbp-sleeves" role="group" aria-label="Card sleeve"></div>' +
      '<h4>Reveal Effect</h4><div class="cbp-fxs" role="group" aria-label="Reveal effect"></div><p class="cbp-note cbp-msg" role="status" aria-live="polite"></p>';
    const msg = box.querySelector('.cbp-msg');
    const say = (text, kind) => { msg.textContent = text; msg.className = 'cbp-note cbp-msg' + (kind ? ' is-' + kind : ''); };
    const lockText = (ult) => ult ? 'The Gold Legendary Sleeve Is for ' + p.name + ' Ultimate Members.' : 'Opening Styles Are for ' + p.name + ' Pro and Ultimate Members.';

    // Preview
    const stage = box.querySelector('.cbp-pv-stage');
    const autoId = st.autoReveal;
    const shownReveal = () => (pv.reveal === 'off' ? null : charOf(pv.reveal || autoId));
    function describe() {
      const sl = pv.sleeve ? (st.sleeves.find((s) => s.id === pv.sleeve) || {}).name + ' Sleeve' : 'No Sleeve';
      const c = shownReveal();
      box.querySelector('.cbp-pv-title').textContent = sl + ' · ' + (c ? c.name + ' ' + (ELEMENT[c.element] || '') : 'No Reveal Effect');
    }
    const rkBox = box.querySelector('.cbp-pv-rk');
    for (const [name, rk] of RARITIES) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.setAttribute('aria-pressed', String(pv.rk === rk));
      b.addEventListener('click', () => { pv.rk = rk; rkBox.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); play(); });
      rkBox.append(b);
    }
    const current = (rest) => {
      const c = shownReveal();
      const s = pv.sleeve && st.sleeves.find((x) => x.id === pv.sleeve);
      return { rest, sleeve: s ? s.url : null, reveal: c ? { element: c.element, colors: c.colors || [] } : null, rk: pv.rk, face: icons[(c ? c.id : 'latch') + '-hype'] || icons.latch || '' };
    };
    function play() {
      describe();
      if (pv.player) pv.player.stop();
      pv.player = previewPlayer(stage, current(false));
    }
    box.querySelector('.cbp-pv-play').addEventListener('click', play);

    async function save(body, okText) {
      say('Saving…', 'wait');
      try {
        const r = await fetch('/api/rewards', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(Object.assign({ action: 'style' }, body)) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.style) throw new Error(d.error || 'Could Not Save. Try Again.');
        const keep = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.styleKey : null;
        stylePanel(panel, d.style, icons, iconId);
        const m = panel.querySelector('.cbp-msg'); if (m) { m.textContent = okText; m.className = 'cbp-note cbp-msg is-ok'; }
        if (keep) panel.querySelector('[data-style-key="' + keep + '"]')?.focus({ preventScroll: true });
      } catch (e) { say(e.message, 'err'); }
    }
    const opt = (key, label, inner, lock, pressed, cls) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = cls + (lock ? ' is-locked' : ''); b.dataset.styleKey = key;
      if (lock) b.setAttribute('aria-disabled', 'true');
      b.setAttribute('aria-pressed', String(pressed)); b.innerHTML = inner;
      b.setAttribute('aria-label', label + (lock ? ', Locked, Tap to Preview' : pressed ? ', Selected' : ''));
      return b;
    };
    const pick = (b, lock, apply, body, okText) => b.addEventListener('click', () => {
      apply(); play();
      if (lock) { say('Preview Only. ' + lock, 'lock'); return; }
      if (b.getAttribute('aria-pressed') === 'true') { say('Already Selected.', 'ok'); return; }
      save(body, okText);
    });
    const sl = box.querySelector('.cbp-sleeves');
    const noLock = st.unlocked ? '' : lockText(false);
    const none = opt('sleeve:none', 'Standard', '<span class="cbp-none">None</span><span>Standard</span><small>' + (st.unlocked ? '' : 'Pro and Ultimate') + '</small>', noLock, st.unlocked && !st.sleeve, 'cbp-sleeve');
    pick(none, noLock, () => { pv.sleeve = null; }, { sleeve: null }, 'Saved. No Sleeve on Your Openings.'); sl.append(none);
    for (const s of st.sleeves) {
      const lock = s.unlocked ? '' : lockText(s.ultimate && st.unlocked);
      const tag = s.unlocked ? (st.sleeve === s.id ? 'Selected' : s.ultimate ? 'Ultimate' : '') : s.ultimate ? 'Ultimate Only' : 'Pro and Ultimate';
      const b = opt('sleeve:' + s.id, s.name + ' sleeve', '<span class="cbp-sleeve-art"><img alt="" src="' + esc(s.url) + '" loading="lazy">' + (lock ? '<i class="cbp-lock">' + LOCK_SVG + '</i>' : '') + '</span><span>' + esc(s.name) + '</span><small>' + esc(tag) + '</small>', lock, st.sleeve === s.id, 'cbp-sleeve' + (s.ultimate ? ' is-ult' : ''));
      pick(b, lock, () => { pv.sleeve = s.id; }, { sleeve: s.id }, 'Saved. Your Openings Use the ' + s.name + ' Sleeve.');
      sl.append(b);
    }
    const fx = box.querySelector('.cbp-fxs');
    const fxLock = st.unlocked ? '' : lockText(false);
    const autoName = autoId && (charOf(autoId) || {}).name;
    const auto = opt('fx:auto', 'Match My Icon', 'Match My Icon' + (autoName ? ' (' + esc(autoName) + ')' : ''), fxLock, st.unlocked && st.reveal === null, 'cbp-fx');
    pick(auto, fxLock, () => { pv.reveal = null; }, { reveal: null }, 'Saved. Your Reveal Effect Matches Your Icon.'); fx.append(auto);
    for (const c of st.characters) {
      const b = opt('fx:' + c.id, c.name + ' ' + (ELEMENT[c.element] || ''), '<img alt="" src="' + esc(icons[c.id + '-hype'] || '') + '" loading="lazy">' + esc(c.name) + ' · ' + esc(ELEMENT[c.element] || ''), fxLock, st.unlocked && st.reveal === c.id, 'cbp-fx');
      pick(b, fxLock, () => { pv.reveal = c.id; }, { reveal: c.id }, 'Saved. Your Reveal Effect Is ' + c.name + ' ' + (ELEMENT[c.element] || '') + '.'); fx.append(b);
    }
    const off = opt('fx:off', 'Off', 'Off', fxLock, st.unlocked && st.reveal === 'off', 'cbp-fx');
    pick(off, fxLock, () => { pv.reveal = 'off'; }, { reveal: 'off' }, 'Saved. Reveal Effect Off.'); fx.append(off);
    describe();
    if (pv.player) pv.player.stop();
    pv.player = previewPlayer(stage, current(true)); // resting state (sleeve on the card); Play Preview or a pick starts it
  }

  /* Reveal preview: the same element bursts as Signal Decode (public/site/js/cardbit-site-decode.js,
     revealBurst/drawFx), on a small stage. The sleeve covers the sample card, a print line wipes it off,
     then the burst plays behind the card. Reduced motion: no animation, a still of the burst instead. */
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function previewPlayer(stage, o) {
    const cv = stage.querySelector('canvas'), card = stage.querySelector('.cbp-pv-card');
    const sleeve = card.querySelector('.cbp-pv-sleeve'), face = card.querySelector('.cbp-pv-face img');
    const g = cv.getContext('2d'); const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = stage.clientWidth, H = stage.clientHeight; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    let stopped = false, raf = 0; const timers = [];
    card.classList.remove('is-printing', 'is-shown');
    if (face && o.face) { face.src = o.face; face.hidden = false; }
    sleeve.hidden = !o.sleeve; if (o.sleeve) sleeve.src = o.sleeve;
    if (o.rest) return { stop() {} };
    const L = { cx: W / 2, cy: H / 2, cw: card.offsetWidth, ch: card.offsetHeight };
    const rnd = (a, b) => a + Math.random() * (b - a), fx = [], waves = [];
    function burst(rk) {
      const rv = o.reveal; if (!rv) return;
      const el = rv.element, cols = rv.colors.length ? rv.colors : ['#2EE6F0', '#2EE6F0', '#fff'], n = [16, 26, 40, 70, 110][rk] || 26;
      for (let i = 0; i < n; i++) {
        const a = rnd(0, Math.PI * 2), sp = rnd(1.2, 4.5) * (1 + rk * .12);
        const p = { el, x: L.cx + Math.cos(a) * L.cw * .4, y: L.cy + Math.sin(a) * L.ch * .4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(50, 90), age: 0, r: rnd(2.5, 6) * (L.ch / 400 + .5), rot: rnd(0, 6), vr: rnd(-.2, .2), col: cols[i % cols.length] };
        if (el === 'fire' || el === 'dragon') { p.vy = -rnd(1.2, 4); p.vx = rnd(-2, 2); }
        if (el === 'ghost') { p.vy = -rnd(.4, 1.4); p.vx = rnd(-1, 1); p.r *= 3; p.life = rnd(70, 110); }
        if (el === 'ice') { p.vx *= .5; p.vy = rnd(-1, 1.5); p.life = rnd(80, 120); }
        if (el === 'grass') { p.vx *= .7; p.vy = rnd(-3, 1); }
        if (el === 'wind') { p.ang = a; p.rad = L.ch * rnd(.3, .5); p.spd = rnd(.05, .1); p.len = rnd(.3, .8); }
        if (el === 'electric' && i % 4 === 0) { p.bolt = 1; p.life = rnd(10, 18); }
        fx.push(p);
      }
      if (el === 'water' || el === 'crystal' || el === 'holo') waves.push({ r: 10, max: L.ch * 1.2, a: .9, c: cols[0] });
      if (el === 'dragon' || el === 'electric') waves.push({ r: 10, max: L.ch * 1.1, a: .9, c: cols[2] || cols[0] });
    }
    function step(draw) {
      if (draw) g.clearRect(0, 0, W, H);
      for (let i = waves.length - 1; i >= 0; i--) { const r = waves[i]; r.r += (r.max - r.r) * .07 + 2; r.a -= .022; if (r.a <= 0) { waves.splice(i, 1); continue; } if (draw) { g.globalAlpha = r.a; g.strokeStyle = r.c; g.lineWidth = 3 * r.a + 1; g.beginPath(); g.arc(L.cx, L.cy, r.r, 0, 7); g.stroke(); } }
      for (let i = fx.length - 1; i >= 0; i--) {
        const p = fx[i]; p.age++; if (p.age >= p.life) { fx.splice(i, 1); continue; }
        const k = p.age / p.life, al = 1 - k, el = p.el;
        if (el === 'wind') p.ang += p.spd; else { p.x += p.vx; p.y += p.vy; p.rot += p.vr; }
        if (el === 'gold' || el === 'water' || el === 'card' || el === 'holo' || el === 'crystal') p.vy += .12;
        if (el === 'grass') { p.vy += .05; p.vx += Math.sin(p.age * .1) * .15; }
        if (el === 'ice') p.vy += .02;
        if (el === 'fire' || el === 'dragon') p.vx *= .98;
        if (!draw) continue;
        g.globalAlpha = al; g.fillStyle = g.strokeStyle = p.col;
        if (el === 'wind') { g.lineWidth = 2.5; g.lineCap = 'round'; g.beginPath(); g.arc(L.cx, L.cy, p.rad + p.age * 1.6, p.ang, p.ang + p.len); g.stroke(); continue; }
        if (p.bolt) { g.lineWidth = 2.5; g.beginPath(); let x = L.cx, y = L.cy; g.moveTo(x, y); for (let j = 0; j < 6; j++) { x += Math.cos(p.rot) * L.ch * .08 + rnd(-8, 8); y += Math.sin(p.rot) * L.ch * .08 + rnd(-8, 8); g.lineTo(x, y); } g.stroke(); continue; }
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot); const r = p.r;
        switch (el) {
          case 'card': g.fillRect(-r * .7, -r, r * 1.4, r * 2); break;
          case 'gold': g.beginPath(); g.ellipse(0, 0, r, Math.max(.5, r * Math.abs(Math.cos(p.age * .2))), 0, 0, 7); g.fill(); break;
          case 'holo': g.fillStyle = 'hsl(' + ((p.age * 8 + p.x) % 360) + ' 90% 72%)'; g.beginPath(); g.moveTo(0, -r); g.lineTo(r * .7, 0); g.lineTo(0, r); g.lineTo(-r * .7, 0); g.fill(); break;
          case 'water': g.beginPath(); g.moveTo(0, -r * 1.4); g.quadraticCurveTo(r, r * .4, 0, r); g.quadraticCurveTo(-r, r * .4, 0, -r * 1.4); g.fill(); break;
          case 'grass': g.beginPath(); g.ellipse(0, 0, r * 1.3, r * .55, 0, 0, 7); g.fill(); break;
          case 'ice': g.lineWidth = 1.8; for (let j = 0; j < 3; j++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(-r, 0); g.lineTo(r, 0); g.stroke(); } break;
          case 'crystal': g.beginPath(); g.moveTo(0, -r * 1.5); g.lineTo(r * .6, r); g.lineTo(-r * .6, r); g.fill(); break;
          case 'ghost': { g.globalAlpha = al * .35; const gr = g.createRadialGradient(0, 0, 0, 0, 0, r); gr.addColorStop(0, p.col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); break; }
          case 'electric': g.fillRect(-2, -2, 4, 4); break;
          default: g.beginPath(); g.arc(0, 0, r * (1 - k * .6), 0, 7); g.fill();
        }
        g.restore();
      }
      g.globalAlpha = 1;
    }
    if (reduce()) {
      // Still frame: the card face up with the burst about a third of the way through.
      card.classList.add('is-shown'); sleeve.hidden = true;
      burst(o.rk); for (let i = 0; i < 18; i++) step(false); step(true);
      return { stop() {} };
    }
    const loop = () => { if (stopped) return; step(true); if (fx.length || waves.length) raf = requestAnimationFrame(loop); };
    timers.push(setTimeout(() => { if (stopped) return; card.classList.add('is-printing'); }, o.sleeve ? 450 : 80));
    timers.push(setTimeout(() => { if (stopped) return; card.classList.add('is-shown'); burst(o.rk); if (o.rk >= 3) timers.push(setTimeout(() => { if (!stopped) burst(Math.max(0, o.rk - 2)); }, 260)); loop(); }, o.sleeve ? 1150 : 500));
    return { stop() { stopped = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf); g.clearRect(0, 0, W, H); } };
  }

  window.CardbitPass = { frame, html, wrap, picker, frames: cfg.frames, framesSm: cfg.framesSm };
})();
