/* Cardbit Rewards page: level, streak, Daily Spins with a prize carousel, and icons.
   The Mystery Packs app (apps/packs/api/rewards) rolls and stores every result. This page only
   shows what the server returns; the carousel lands on the prize the server already chose. */
(() => {
  const root = document.querySelector('[data-cb-rewards][data-cb-authenticated]');
  if (!root) return;
  const $ = (s, el = root) => el.querySelector(s);
  const endpoint = root.dataset.endpoint;
  const iconUrls = JSON.parse(root.dataset.icons || '{}');
  const spinArt = JSON.parse(root.dataset.spinArt || '{}');
  /* SITE */ const spinStill = JSON.parse(root.dataset.spinStill || '{}'); // locked spins show the still character; the happy animation unlocks with the spin
  const sparksArt = root.dataset.sparksArt;
  const first = root.dataset.first || '', last = root.dataset.last || '';
  const initials = ((first.trim()[0] || '') + (last.trim()[0] || '')).toUpperCase() || '?';
  const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const status = $('[data-rw-status]'), content = $('[data-rw-content]');
  let state = null, busy = false;

  const TIERS = [['basic', 'Sprout Spin', 1], ['bronze', 'Ember Spin', 5], ['silver', 'Frost Spin', 10],
    ['gold', 'Gold Rush Spin', 20], ['cobalt', 'Dragon Spin', 30], ['holo', 'Prism Spin', 40]];
  const BASE_ODDS = { basic: [5, 50, 2], bronze: [7, 75, 3], silver: [10, 100, 4], gold: [15, 150, 8], cobalt: [20, 250, 15], holo: [30, 400, 22] };
  const ICONS = [['latch', 'Latch', 1], ['blazebit', 'Blazebit', 1], ['driplink', 'Driplink', 1], ['mossbit', 'Mossbit', 1], ['bouldrive', 'Bouldrive', 1], ['chirpix', 'Chirpix', 1], ['zappix', 'Zappix', 5], ['cryobyte', 'Cryobyte', 5], ['gloopix', 'Gloopix', 5], ['glitchog', 'Glitchog', 10], ['phantab', 'Phantab', 10], ['clickbug', 'Clickbug', 10], ['nimbyte', 'Nimbyte', 15], ['wyrmware', 'Wyrmware', 15], ['punchkard', 'Punchkard', 15], ['latch-gold', 'Latch Gold', 20], ['gearbit', 'Gearbit', 25], ['latch-holo', 'Latch Holo', 30], ['noctix', 'Noctix', 35], ['mindloop', 'Mindloop', 40], ['latch-shadow', 'Latch Shadow', 45], ['latch-mythic', 'Latch Mythic', 50], ['baublebit', 'Baublebit', 1, 'tree']];
  const COLORS = [['cobalt', '#4057F5', '#FAF8F3'], ['apricot', '#FFB65C', '#17213B'], ['navy', '#17213B', '#FAF8F3'], ['mint', '#3DD6A3', '#17213B'],
    ['berry', '#C2417A', '#FAF8F3'], ['sky', '#5FC3F2', '#17213B'], ['violet', '#7A52E0', '#FAF8F3'], ['ember', '#E8553B', '#FAF8F3']];
  /** A brand-new account's view, used until the app returns this customer's own rewards. */
  const START = {
    level: 1, xp: 0, levelXp: 0, nextLevelXp: 20, toNext: 20, rank: 'Rookie', monthXp: 0, checkedInToday: false, streak: 0,
    avatar: { iconId: null, color: 'cobalt', idle: 'aura' },
    idles: [{ id: 'aura', name: 'Aura' }, { id: 'play', name: 'Playful' }, { id: 'hype', name: 'Hyped' }, { id: 'still', name: 'Still' }],
    colors: COLORS.map(([id, bg, fg]) => ({ id, bg, fg })),
    icons: ICONS.map(([id, name, minLevel, mission]) => ({ id, name, minLevel, mission: mission || null, unlocked: !mission && minLevel <= 1 })),
    rules: { perCardbitsSpent: 0.02, perPackOpened: 0, dailyCheckIn: 5 },
    streakBonus: { perDay: 0.1, maxDays: 7 },
    spins: TIERS.map(([id, name, minLevel]) => {
      const [xp, sp] = BASE_ODDS[id];
      return { id, name, minLevel, unlocked: minLevel <= 1, result: null, cards: [],
        odds: [{ kind: 'xp', amount: xp, percent: 55 }, { kind: 'sparks', amount: Math.round(sp / 2), percent: 30 }, { kind: 'sparks', amount: sp, percent: 15 }] };
    }),
  };
  const friendly = (e, fallback) => (e && (e.status === 403 || /* SITE */ e.status === 409) && e.message ? e.message : fallback);

  /* SITE: one-time 18+ confirmation before a Daily Spin (the server stores it, like Shopify's age gate). */
  function siteConfirmAge() {
    return new Promise((resolve) => {
      const d = document.createElement('dialog');
      d.className = 'cbr-age';
      d.innerHTML = '<form method="dialog"><h2>Confirm Your Age</h2><p>Cardbit Is for Collectors 18 or Older.</p>' +
        '<label><input type="checkbox" name="age" required> I\'m 18 or Older</label>' +
        '<p class="cbr-age-error" role="alert"></p><div class="cbr-age-actions"><button type="button" class="cb-secondary" value="cancel">Cancel</button>' +
        '<button type="submit" class="cb-primary" value="ok">Continue</button></div></form>';
      root.append(d);
      const done = (ok) => { d.close(); d.remove(); resolve(ok); };
      d.querySelector('[value=cancel]').addEventListener('click', () => done(false));
      d.addEventListener('cancel', (e) => { e.preventDefault(); done(false); });
      d.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try { await call({ action: 'confirm-age' }); done(true); }
        catch (err) { d.querySelector('.cbr-age-error').textContent = err.message || 'Try Again.'; }
      });
      d.showModal();
    });
  }

  async function call(body) {
    const res = await fetch(endpoint, {
      method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {}, ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    /* SITE */ if (!res.ok && data.code === 'AGE_REQUIRED' && body && body.action !== 'confirm-age' && await siteConfirmAge()) return call(body);
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something Went Wrong.'), { status: res.status });
    return data;
  }
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const img = (src, w, h, cls) => { const i = new Image(); i.src = src; i.alt = ''; i.width = w; i.height = h; i.decoding = 'async'; if (cls) i.className = cls; return i; };

  /* SITE */ // BitBot idle animations (Dec 4 2026): the animated file for an icon + style, else its still icon.
  const idleUrl = (id, style, hat) => (hat && id && iconUrls[(style && style !== 'still' ? id + '~' + style : id) + '^hat']) || (id && iconUrls[id] && style && style !== 'still' ? '/site/img/idles/' + id + '-' + style + '.svg' : iconUrls[id]); // + Santa Hat (Dec 2026)
  function avatar(node, data) {
    const color = data.colors.find((c) => c.id === data.avatar.color) || data.colors[0];
    node.replaceChildren();
    if (data.avatar.iconId && iconUrls[data.avatar.iconId]) { node.append(img(idleUrl(data.avatar.iconId, data.avatar.idle || 'aura', data.hat), 112, 112)); node.style.background = '#17213B'; node.style.color = ''; }
    else { node.textContent = initials; node.style.background = color.bg; node.style.color = color.fg; }
  }

  /* SITE */ // Holiday Look (Dec 2026, Trevor: earned looks go on automatically, but nobody is forced to wear one).
  // Switches for the Santa Hat (once earned) and the Winter Scarf frame (while the winter theme is on). data.looks: /api/rewards.
  function looksPicker(data) {
    const L = data.looks || {};
    const items = [
      L.hat && { look: 'santa-hat', on: L.hat.on, name: 'Santa Hat', note: 'Your BitBot wears it everywhere your icon shows.' },
      L.scarf && { look: 'winter-scarf', on: L.scarf.on, name: 'Winter Scarf', note: 'The winter frame around your icon, unless you pick a ring in the Ring tab.' },
    ].filter(Boolean);
    let set = root.querySelector('.cbr-looks');
    if (!items.length) { if (set) set.hidden = true; return; }
    if (!set) {
      const after = root.querySelector('.cbr-idles') || root.querySelector('.cbr-icons'); if (!after) return;
      set = el('fieldset', 'cbr-icons cbr-looks'); set.append(el('legend', null, 'Holiday Look'), el('div', 'cbr-looks-list'));
      after.after(set);
    }
    set.hidden = false;
    set.querySelector('.cbr-looks-list').replaceChildren(...items.map((it) => {
      const b = el('button', 'cbr-look'); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(it.on));
      b.append(el('span', 'cbr-look-knob'), el('span', 'cbr-look-name', it.name), el('small', null, it.note));
      b.addEventListener('click', async () => {
        b.disabled = true; const note = $('[data-rw-icon-status]');
        try {
          const saved = await call({ action: 'look', look: it.look, show: !it.on });
          render(saved); if (note) note.textContent = it.name + (it.on ? ' Hidden' : ' On');
          window.CardbitRewardsNav?.update({ hat: saved.hat, noScarf: saved.noScarf, avatar: saved.avatar, pass: saved.pass });
        } catch (e) { if (note) note.textContent = (e && e.message) || 'Could Not Save. Try Again.'; b.disabled = false; }
      });
      return b;
    }));
  }
  /* SITE */ // Holiday Tree (Dec 2026): every paid pack hangs the next of 12 ornaments; a full tree unlocks Baublebit.
  const TREE_SPOTS = [[62, 206], [102, 214], [142, 214], [180, 204], [80, 156], [122, 162], [162, 154], [94, 106], [148, 108], [120, 122], [120, 70], [120, 24]];
  function treePanel(data) {
    let sec = root.querySelector('.cbr-tree');
    const t = data.tree;
    if (!t) { if (sec) sec.hidden = true; return; }
    if (!sec) {
      const after = root.querySelector('.cbr-streak') || root.querySelector('.cbr-hero'); if (!after) return;
      sec = el('section', 'cbr-card cbr-tree'); sec.setAttribute('aria-labelledby', 'rw-tree'); after.after(sec);
    }
    sec.hidden = false;
    const prev = Number(sec.dataset.hung || t.hung);
    sec.dataset.hung = String(t.hung);
    const NS = 'http://www.w3.org/2000/svg';
    const spots = t.ornaments.map((o, i) => {
      const [x, y] = TREE_SPOTS[i]; const star = i === t.ornaments.length - 1; const size = star ? 40 : 30;
      if (!o.on) return `<g class="cbr-tree-empty"><circle cx="${x}" cy="${y}" r="${star ? 15 : 11}"/><title>${o.name}</title></g>`;
      const pop = i >= prev && i < t.hung ? ' is-new' : '';
      return `<g class="cbr-tree-orn${pop}" style="transform-origin:${x}px ${y}px"><image href="${o.url}" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}"/><title>${o.name}</title></g>`;
    }).join('');
    const svg = `<svg xmlns="${NS}" viewBox="0 0 240 262" class="cbr-tree-art" role="img" aria-label="Holiday Tree with ${t.hung} of ${t.goal} ornaments">` +
      `<defs><linearGradient id="cbr-tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3FBF6A"/><stop offset="1" stop-color="#1F7A44"/></linearGradient></defs>` +
      `<rect x="108" y="234" width="24" height="22" rx="3" fill="#7A4E25"/>` +
      `<path d="M120,122 L30,236 H210 Z" fill="url(#cbr-tg)"/><path d="M120,72 L48,180 H192 Z" fill="url(#cbr-tg)"/><path d="M120,28 L68,122 H172 Z" fill="url(#cbr-tg)"/>` +
      `<path d="M58,196 Q120,226 186,190 M76,142 Q122,168 170,136 M90,96 Q122,114 154,92" fill="none" stroke="#FFD36B" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round" opacity=".8"/>` +
      spots + `</svg>`;
    const icon = iconUrls.baublebit;
    let note, cta = null;
    if (t.claimed) note = 'Baublebit Is Yours. Pick It in Your Icon Below.';
    else if (t.full) { note = 'Your Tree Is Full! Claim Full Tree in Missions to Unlock Baublebit.'; cta = el('a', 'cb-primary cbr-tree-cta', 'Claim in Missions'); cta.href = '#missions'; }
    else note = 'Every Paid Pack, Any Pack, Hangs the Next Ornament. Next Up: ' + t.next + '. Fill All ' + t.goal + ' to Unlock Baublebit, Only Here.';
    const head = el('div', 'cbr-tree-head');
    const h = el('h2', null, 'Holiday Tree'); h.id = 'rw-tree';
    head.append(h, el('span', 'cbr-tree-count', t.hung + ' of ' + t.goal + ' Ornaments'));
    if (t.open && !t.claimed) head.append(el('span', 'cbr-tree-limited', 'Limited · Ends Dec 31'));
    const body = el('div', 'cbr-tree-body');
    const art = el('div', 'cbr-tree-wrap'); art.innerHTML = svg;
    const side = el('div', 'cbr-tree-side');
    const reward = el('div', 'cbr-tree-reward' + (t.claimed ? ' is-owned' : ''));
    if (icon) reward.append(img(icon, 64, 64));
    reward.append(el('div', null), el('span', null, ''));
    reward.children[icon ? 1 : 0].append(el('strong', null, 'Baublebit'), el('small', null, t.claimed ? 'Unlocked' : 'Full Tree Reward'));
    const list = el('ol', 'cbr-tree-list');
    t.ornaments.forEach((o) => { const li = el('li', o.on ? 'is-on' : ''); li.append(img(o.url, 24, 24), el('span', null, o.name)); list.append(li); });
    side.append(reward, el('p', 'cbr-muted cbr-tree-note', note));
    if (cta) side.append(cta);
    side.append(list);
    body.append(art, side);
    sec.replaceChildren(head, body);
  }
  /* SITE */ // Idle Animation picker: shown under the BitBots once a BitBot is the icon. Each choice previews that BitBot.
  function idlePicker(data) {
    let set = root.querySelector('.cbr-idles');
    if (!set) {
      const icons = root.querySelector('.cbr-icons'); if (!icons) return;
      set = el('fieldset', 'cbr-icons cbr-idles'); set.append(el('legend', null, 'Idle Animation'), el('div', null)); set.lastChild.setAttribute('data-rw-idles', '');
      icons.after(set);
    }
    const id = data.avatar.iconId;
    set.hidden = !id || !iconUrls[id];
    if (set.hidden) return;
    const cur = data.avatar.idle || 'aura';
    set.querySelector('[data-rw-idles]').replaceChildren(...(data.idles || START.idles).map((s) => {
      const b = el('button', 'cbr-icon'); b.type = 'button'; b.setAttribute('aria-pressed', String(cur === s.id));
      b.append(img(idleUrl(id, s.id, data.hat), 64, 64), el('span', null, s.name), el('small', null, ''));
      b.addEventListener('click', () => (cur === s.id ? ($('[data-rw-icon-status]').textContent = s.name + ' Is Already On.') : save({ idle: s.id })));
      return b;
    }));
  }

  /* ---------- Prize tiles (carousel, odds and reveal) ---------- */
  const RARITY = { common: 'c', uncommon: 'u', rare: 'r', epic: 'e', master: 'l', legendary: 'l', mythic: 'l' };
  const rarityClass = (r) => 'is-' + (RARITY[String(r || '').toLowerCase()] || 'r');
  function tile(prize) {
    const t = el('div', 'cbr-tile');
    if (prize.kind === 'card') {
      t.classList.add('is-card', rarityClass(prize.rarity));
      if (prize.imageUrl) t.append(img(prize.imageUrl, 120, 168, 'cbr-tile-card'));
      else t.append(el('span', 'cbr-tile-blank', 'Card'));
      t.append(el('span', 'cbr-tile-label', prize.rarity ? prize.rarity : 'Card'));
    } else if (prize.kind === 'sparks') {
      t.classList.add('is-sparks');
      t.append(img(sparksArt, 64, 64, 'cbr-tile-icon'), el('b', 'cbr-tile-amount', fmt(prize.amount)), el('span', 'cbr-tile-label', 'Sparks'));
    } else {
      t.classList.add('is-xp');
      t.append(el('span', 'cbr-tile-xp', 'XP'), el('b', 'cbr-tile-amount', '+' + fmt(prize.amount)), el('span', 'cbr-tile-label', 'XP'));
    }
    return t;
  }
  /** The prizes a tier can land on, weighted by its odds, for filling the carousel. */
  function pool(tier) {
    const out = [];
    for (const o of tier.odds) {
      const n = Math.max(1, Math.round(o.percent / 4));
      if (o.kind === 'card') {
        const cards = tier.cards.length ? tier.cards : [{ title: 'Mystery Card', imageUrl: null, rarity: 'Rare' }];
        for (let i = 0; i < Math.max(n, 8); i++) { const c = cards[i % cards.length]; out.push({ kind: 'card', title: c.title, imageUrl: c.imageUrl, rarity: c.rarity }); }
      } else for (let i = 0; i < n; i++) out.push({ kind: o.kind, amount: o.max ? o.amount + Math.floor(Math.random() * (o.max - o.amount + 1)) : o.amount });
    }
    return out.length ? out : [{ kind: 'xp', amount: 25 }];
  }
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const resultPrize = (r) => (r.prizeKind === 'card'
    ? { kind: 'card', title: r.card?.title || 'Card', imageUrl: r.card?.imageUrl || null, rarity: r.card?.tier || 'Rare' }
    : { kind: r.prizeKind, amount: r.amount });
  const prizeName = (p) => (p.kind === 'card' ? p.title : p.kind === 'sparks' ? fmt(p.amount) + ' Sparks' : fmt(p.amount) + ' XP');

  /* ---------- Page render ---------- */
  /* SITE */ // Header Sparks pill (Dec 5 2026 bug check): every Rewards answer carries the Sparks balance, so the header
  // follows a spin, check-in or mission claim without a page reload.
  function paintSparks(data) {
    const b = data && data.sparks && data.sparks.balance;
    if (!Number.isFinite(b)) return;
    const v = b.toLocaleString('en-US');
    for (const n of document.querySelectorAll('[data-sparks-balance]')) n.textContent = v;
    for (const a of document.querySelectorAll('.cb-sparks-link')) a.setAttribute('aria-label', 'Sparks, Balance ' + v);
  }
  function render(data) {
    state = data;
    /* SITE */ if (data && data.signedIn) paintSparks(data);
    avatar($('[data-rw-avatar]'), data);
    /* SITE */ window.CardbitPass?.frame($('[data-rw-avatar]'), data.ring || (data.pass && data.pass.tier), { small: false, noScarf: !!data.noScarf });
    $('[data-rw-rank]').textContent = data.rank || 'Rookie';
    $('[data-rw-level]').textContent = 'Level ' + data.level;
    const bar = $('[data-rw-bar]'), pct = data.nextLevelXp ? Math.min(100, (data.levelXp / data.nextLevelXp) * 100) : 100;
    bar.setAttribute('aria-valuemax', String(data.nextLevelXp || data.levelXp || 1));
    bar.setAttribute('aria-valuenow', String(data.levelXp));
    bar.setAttribute('aria-valuetext', fmt(data.xp) + ' XP');
    $('[data-rw-fill]').style.width = pct + '%';
    $('[data-rw-xp]').textContent = data.nextLevelXp ? fmt(data.levelXp) + ' / ' + fmt(data.nextLevelXp) + ' XP' : fmt(data.xp) + ' XP';
    $('[data-rw-next]').textContent = data.nextLevelXp ? /* SITE */ fmt(Math.max(0, data.nextLevelXp - data.levelXp)) + ' XP to Level ' + (data.level + 1) : 'Max Level';
    /* SITE */ // Next Unlock (Dec 6 2026): a showcase of the next level reward in the level card (art, name, XP away).
    { const main = root.querySelector('.cbr-hero-main'); let nu = root.querySelector('[data-rw-unlock]');
      if (!nu && main) { nu = el('div', 'cbr-next'); nu.setAttribute('data-rw-unlock', ''); main.append(nu); }
      const u = data.unlock;
      if (nu) { nu.hidden = !(u && u.level); nu.textContent = '';
        if (u && u.level) {
          let src = u.kind === 'spin' ? spinArt[u.id] : u.kind === 'icon' ? iconUrls[u.id] : '';
          const art = el('span', 'cbr-next-art is-' + u.kind);
          if (!src) src = u.kind === 'saver' ? '/site/img/badges/streak-7.webp' : '/site/img/badges/level-10.webp';
          art.append(img(src, 72, 72));
          const away = Math.max(0, u.xpAway || 0), pct = Math.max(4, Math.min(100, Math.round(100 * (1 - away / Math.max(1, away + (data.levelXp || 0))))));
          const copy = el('span', 'cbr-next-copy');
          copy.append(el('span', 'cbr-next-k', 'Next Unlock'), el('b', 'cbr-next-n', u.name), el('span', 'cbr-next-m', 'Level ' + u.level + ' · ' + fmt(away) + ' XP Away'));
          const bar = el('span', 'cbr-next-bar'); const fill = el('i'); fill.style.width = pct + '%'; bar.append(fill); copy.append(bar);
          nu.setAttribute('aria-label', 'Next unlock: ' + u.name + ' at Level ' + u.level + ', ' + fmt(away) + ' XP away');
          nu.append(art, copy);
        } } }
    $('[data-rw-total]').textContent = fmt(data.xp);
    $('[data-rw-month]').textContent = fmt(data.monthXp);
    const spins = data.spins || START.spins.map((t) => ({ ...t, unlocked: data.level >= t.minLevel }));
    $('[data-rw-left]').textContent = String(spins.filter((t) => t.unlocked && !t.result).length);

    // Streak
    const sb = data.streakBonus || START.streakBonus, days = Math.min(data.streak || 0, sb.maxDays);
    $('[data-rw-streak-count]').textContent = String(data.streak || 0);
    $('[data-rw-flames]').replaceChildren(...Array.from({ length: sb.maxDays }, (_, i) => { const li = el('li'); if (i < days) li.className = 'is-lit'; return li; }));
    $('[data-rw-bonus]').textContent = /* SITE */ days ? 'Daily Spin Card Prizes ' + Math.round(days * sb.perDay * 100) + '% More Likely' : 'No Streak Boost Yet';
    const btn = $('[data-rw-checkin]');
    btn.disabled = data.checkedInToday;
    btn.textContent = data.checkedInToday ? 'Checked In Today' : 'Check In · +' + data.rules.dailyCheckIn + ' XP';
    $('[data-rw-streak-note]').textContent = data.checkedInToday
      ? 'Come Back Tomorrow to Keep Your Streak Going.'
      : /* SITE */ 'Check In Every Day. Each Day in a Row Makes Card Prizes on Your Daily Spins ' + Math.round(sb.perDay * 100) + '% More Likely, Up to ' + sb.maxDays + ' Days. Packs Aren\'t Affected.';

    /* SITE */ // Spin Streaks (Trevor, Dec 4 2026): bonus Sparks on day 3 and day 7 of spinning in a row, every week.
    const ssEl = $('[data-rw-spinstreak]'), ss = data.spinStreak;
    if (ssEl) {
      ssEl.hidden = !ss;
      if (ss) {
        const inWeek = ss.days ? ((ss.days - 1) % 7) + 1 : 0;
        const pips = el('ol', 'cbr-ss-pips');
        pips.setAttribute('aria-hidden', 'true');
        for (let i = 1; i <= 7; i++) {
          const b = ss.bonuses.find((x) => x.day === i);
          const li = el('li', (i <= inWeek ? 'is-lit' : '') + (b ? ' is-bonus' : ''), b ? '+' + fmt(b.sparks) : String(i));
          pips.append(li);
        }
        const copy = el('div', 'cbr-ss-copy');
        copy.append(el('h3', null, 'Spin Streak: ' + ss.days + ' Day' + (ss.days === 1 ? '' : 's')),
          el('p', 'cbr-muted', (ss.spunToday ? 'Spun Today. ' : ss.days ? 'Spin Today to Keep It Going. ' : 'Spin on Back-to-Back Days for Bonus Sparks. ') +
            '+' + fmt(ss.nextSparks) + ' Sparks on Day ' + ss.nextDay + ((n) => n <= 0 ? '' : ss.spunToday ? ' (Spin ' + n + ' More Day' + (n === 1 ? '' : 's') + ' in a Row, Starting Tomorrow)' : n === 1 ? ' (Spin Today)' : ' (Spin ' + n + ' Days in a Row, Starting Today)')(ss.nextDay - ss.days) + '.'));
        ssEl.replaceChildren(copy, pips);
      }
    }

    // Daily Spins grid
    $('[data-rw-spins]').replaceChildren(...spins.map((t) => {
      const card = el('article', 'cbr-spin-card is-' + t.id + (t.unlocked ? '' : ' is-locked') + (t.result ? ' is-done' : ''));
      const art = el('div', 'cbr-spin-art'); art.append(img((t.unlocked ? spinArt[t.id] : spinStill[t.id]) || spinArt[t.id], 160, 160));
      if (!t.unlocked) art.append(el('span', 'cbr-lock', 'Lv ' + t.minLevel));
      const copy = el('div', 'cbr-spin-copy');
      copy.append(el('h3', null, t.name), el('p', 'cbr-muted', t.result ? 'Won ' + prizeName(resultPrize(t.result)) : t.unlocked ? (t.cards.length ? t.cards.length + ' Cards in the Spin' : 'Free Once a Day') : 'Unlocks at Level ' + t.minLevel));
      const b = el('button', t.unlocked && !t.result ? 'cb-primary cbr-cta' : 'cb-secondary');
      b.type = 'button';
      if (!t.unlocked) { b.disabled = true; b.append(el('span', 'cbr-lg', 'Level ' + t.minLevel), el('span', 'cbr-sm', 'Lv ' + t.minLevel)); b.setAttribute('aria-label', 'Unlocks at Level ' + t.minLevel); }
      else { b.textContent = t.result ? 'View Spin' : 'Spin'; b.addEventListener('click', () => openSpin(t.id)); }
      card.append(art, copy, b);
      return card;
    }));

    // Icons
    const colors = $('[data-rw-colors]');
    colors.replaceChildren(...data.colors.map((c) => {
      const b = el('button', 'cbr-swatch'); b.type = 'button'; b.style.background = c.bg;
      b.setAttribute('aria-label', c.id[0].toUpperCase() + c.id.slice(1));
      b.setAttribute('aria-pressed', String(!data.avatar.iconId && data.avatar.color === c.id));
      b.addEventListener('click', () => save({ color: c.id, iconId: null }));
      return b;
    }));
    $('[data-rw-icons]').replaceChildren(...data.icons.filter((i) => /* SITE */ !i.mission || i.unlocked || data.tree).map((i) => {
      const b = el('button', 'cbr-icon' + (i.unlocked ? '' : ' is-locked')); b.type = 'button'; /* SITE */ if (!i.unlocked) b.setAttribute('aria-disabled', 'true');
      b.setAttribute('aria-pressed', String(data.avatar.iconId === i.id));
      b.append(img(iconUrls[i.id], 64, 64), el('span', null, i.name), el('small', null, i.unlocked ? '' : /* SITE */ i.mission ? 'Holiday Tree' : i.club ? ((window.cardbitPlan || {}).short || 'Pass') : 'Level ' + i.minLevel));
      b.setAttribute('aria-label', i.unlocked ? i.name : i.name + (/* SITE */ i.mission ? ', Unlocks When You Fill Your Holiday Tree' : i.club ? ', For ' + ((window.cardbitPlan || {}).name || 'Pack Pass') + ' Members' : ', Unlocks at Level ' + i.minLevel));
      if (i.unlocked) b.addEventListener('click', () => (data.avatar.iconId === i.id ? ($('[data-rw-icon-status]').textContent = i.name + ' Is Already Your Icon.') : save({ iconId: i.id })));
      /* SITE */ else b.addEventListener('click', () => { $('[data-rw-icon-status]').textContent = i.mission ? 'Fill Your Holiday Tree to Unlock ' + i.name + '. Every Paid Pack Hangs an Ornament.' : i.club ? i.name + ' Is for ' + ((window.cardbitPlan || {}).name || 'Pack Pass') + ' Members.' : 'Reach Level ' + i.minLevel + ' to Unlock ' + i.name + '. You\'re Level ' + data.level + '.'; });
      return b;
    }));
    /* SITE */ idlePicker(data);
    /* SITE */ looksPicker(data);
    /* SITE */ treePanel(data);
    /* SITE */ window.CardbitPass?.picker(root, data, (iconId) => save({ iconId }));
    const r = data.rules;
    $('[data-rw-earn]').replaceChildren(...[
      [Math.round(r.perCardbitsSpent * 100) + ' XP', 'For Every 100 Cardbits Spent on Packs'],
      r.perPackOpened ? [r.perPackOpened + ' XP', 'For Every Pack You Open'] : null,
      r.dailyCheckIn ? [r.dailyCheckIn + ' XP', 'For Your Daily Check-In'] : null,
      ['Free', 'A Daily Spin for Every Spin Tier You Unlock'],
    ].filter(Boolean).map(([a, b]) => { const li = el('li'); li.append(el('b', null, a), ' ' + b); return li; }));
  }

  /* SITE */ function savedFlash(note) {
    const picked = root.querySelector('[data-rw-icons] [aria-pressed="true"], [data-rw-colors] [aria-pressed="true"]');
    for (const n of [picked, note, root.querySelector('.cbr-hero-avatar, [data-rw-avatar]')]) { if (!n) continue; n.classList.remove('cbr-saved'); void n.offsetWidth; n.classList.add('cbr-saved'); }
  }
  async function save(body) {
    if (busy) return { ok: false, busy: true }; busy = true;
    const note = $('[data-rw-icon-status]'); note.textContent = 'Saving…';
    try { const saved = await call({ action: 'avatar', ...body }); render(saved); note.textContent = 'Icon Saved'; /* SITE */ savedFlash(note); window.CardbitRewardsNav?.update({ level: saved.level, avatar: saved.avatar, pass: saved.pass, ring: saved.ring }); return { ok: true }; }
    catch (e) { const msg = friendly(e, "We Couldn't Save Your Icon. Please Try Again."); note.textContent = msg; /* SITE */ return { ok: false, error: msg }; }
    finally { busy = false; }
  }
  $('[data-rw-open-icons]').addEventListener('click', () => $('[data-rw-icon-panel]').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }));

  $('[data-rw-checkin]').addEventListener('click', async (ev) => {
    if (busy || state?.checkedInToday) return; busy = true; const b = ev.currentTarget; b.disabled = true;
    try {
      const data = await call({ action: 'checkin' }); render(data);
      const note = $('[data-rw-streak-note]'); note.textContent = data.checkIn.already ? 'You Already Checked In Today.' : '+' + data.checkIn.xp + ' XP. Streak Saved!';
      if (!data.checkIn.already && window.CardbitFlair?.confetti) window.CardbitFlair.confetti('#00e6e1');
      /* SITE */ if (!data.checkIn.already) window.CardbitMissions?.refresh?.();
    } catch (e) { $('[data-rw-streak-note]').textContent = friendly(e, "Check-In Isn't Available Right Now. Please Try Again Later."); b.disabled = false; }
    finally { busy = false; }
  });

  /* ---------- Reset countdown (midnight Central) ---------- */
  function untilMidnightCentral() {
    const now = new Date();
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(now).map((p) => [p.type, p.value]));
    const secs = 86400 - ((+parts.hour % 24) * 3600 + +parts.minute * 60 + +parts.second);
    const p2 = (n) => String(n).padStart(2, '0');
    return p2(Math.floor(secs / 3600)) + ':' + p2(Math.floor((secs % 3600) / 60)) + ':' + p2(secs % 60);
  }
  const reset = $('[data-rw-reset]');
  setInterval(() => { reset.textContent = untilMidnightCentral(); }, 1000); reset.textContent = untilMidnightCentral();

  /* ---------- Spin modal with the prize carousel ----------
     Dec 1 2026 (Trevor): each spin plays on its own themed GPU scene (cardbit-spin-fx.js) with a JS-driven reel:
     it creeps while the server rolls, speeds up once the stored result is back, then eases out with marker ticks and
     lands on that result with a themed burst. The reel only displays data.result; nothing here picks or changes a prize,
     and View Spin, Skip, replay and refresh show the saved result without another award.
     Dec 7 2026 overhaul (Trevor: spins looked and sounded low quality): the reel is a curved 3D strip (tiles turn and
     shrink away from the pointer, smear with speed), the pointer is a physical flapper that the tiles knock as they pass,
     the last stretch slows into a tense crawl (camera push, vignette, riser), the landing hits (flash, shake, impact),
     and a card prize flies out of the reel and spins round from a Cardbit card back to its face with a holo sheen.
     Sound: cardbit-spin-sfx.js. Reduced motion: no 3D, no shake, no sound effects; the result shows directly. */
  const modal = $('[data-rw-modal]'), track = $('[data-rw-reel]'), wrap = $('[data-rw-reel-wrap]');
  const go = $('[data-rw-go]'), skip = $('[data-rw-skip]'), done = $('[data-rw-done]'), vault = $('[data-rw-vault]');
  const reveal = $('[data-rw-reveal]'), mstatus = $('[data-rw-modal-status]'), hero = $('[data-rw-hero]'), sky = $('[data-rw-sky]');
  const pointer = wrap.querySelector('.cbr-marker-top'), pointerB = wrap.querySelector('.cbr-marker-bottom');
  vault.href = root.dataset.vault || '#';
  wrap.classList.add('cbr-reel3d');
  let tier = null, finish = null, lastFocus = null, spin = null;
  const TILE = () => (track.firstElementChild ? track.firstElementChild.offsetWidth + 12 : 132);
  const THEME_IDS = ['basic', 'bronze', 'silver', 'gold', 'cobalt', 'holo'];
  const themeColor = (id) => (window.CardbitSpinFx?.colors?.[id] || ['#00e6e1', '#ffb65c']);
  const sfx = () => (reduce ? null : window.CardbitSpinSfx || null);
  let fx; // themed GPU scene; null when WebGL2 is unavailable (the modal keeps its themed CSS gradient)
  const scene = () => {
    if (fx === undefined) {
      fx = null;
      try { fx = window.CardbitSpinFx?.mount(sky, { anchor: () => (wrap.hidden ? reveal : wrap).getBoundingClientRect(), onLost: () => { fx = null; modal.classList.remove('has-sky'); } }) || null; } catch { fx = null; }
    }
    return fx;
  };
  const setX = (x) => { track.style.transform = 'translate3d(' + x + 'px,0,0)'; curve(x); };

  /* Curved strip: each tile near the window turns away from the pointer and recedes, so the reel reads as a drum. */
  let half = 0;
  function curve(x) {
    if (reduce) return;
    const kids = track.children, w = TILE(); half = half || Math.max(300, wrap.clientWidth / 2) || 1; const mid = wrap.clientWidth / 2;
    const first = Math.max(0, Math.floor((-x) / w) - 1), last = Math.min(kids.length - 1, Math.ceil((wrap.clientWidth - x) / w) + 1);
    for (let i = first; i <= last; i++) {
      const c = x + i * w + (w - 12) / 2, n = Math.max(-1.25, Math.min(1.25, (c - mid) / half)), a = Math.abs(n);
      const s = kids[i].style;
      s.setProperty('--ry', (-n * 34).toFixed(2) + 'deg');
      s.setProperty('--sc', (1.06 - Math.min(1, a) * .26).toFixed(3));
      s.setProperty('--tz', (-a * a * 70).toFixed(1) + 'px');
      s.setProperty('--dim', (Math.min(1, a * 1.15)).toFixed(3));
      s.setProperty('--hot', Math.max(0, 1 - a * 5).toFixed(3));
    }
  }

  /* Pointer flapper: a damped spring; every tile edge that passes knocks it back, harder when slow. */
  const flap = { a: 0, v: 0, raf: 0, last: 0 };
  function flapLoop(now) {
    const dt = Math.min(40, now - (flap.last || now)) / 1000; flap.last = now;
    flap.v += (-420 * flap.a - 15 * flap.v) * dt; flap.a += flap.v * dt;
    const deg = Math.max(-38, Math.min(38, flap.a));
    if (pointer) pointer.style.setProperty('--flap', deg.toFixed(2) + 'deg');
    if (pointerB) pointerB.style.setProperty('--flap', (-deg).toFixed(2) + 'deg');
    if (Math.abs(flap.a) < .05 && Math.abs(flap.v) < .05 && !spin) { flap.raf = 0; flap.a = flap.v = 0; return; }
    flap.raf = requestAnimationFrame(flapLoop);
  }
  const knock = (speed) => { if (reduce) return; flap.v -= 260 + (1 - Math.min(1, speed)) * 420; if (!flap.raf) { flap.last = 0; flap.raf = requestAnimationFrame(flapLoop); } };

  let lastTick = 0;
  const tick = (speed) => {
    knock(speed);
    const now = performance.now(); if (now - lastTick < 45) return; lastTick = now;
    sfx()?.tick(Math.min(1, speed));
  };

  function idleReel(t) {
    const items = shuffle(pool(t)).slice(0, 24);
    while (items.length < 24) items.push(...pool(t));
    track.replaceChildren(...items.slice(0, 24).map(tile));
    half = 0;
    requestAnimationFrame(() => setX(wrap.clientWidth / 2 - TILE() * 12 + 6 - TILE() / 2));
  }
  function oddsList(t) {
    const amt = (o) => (o.max ? fmt(o.amount) + '–' + fmt(o.max) : fmt(o.amount));
    const label = (o) => (o.kind === 'card' ? 'A Real Card' : o.kind === 'sparks' ? amt(o) + ' Sparks' : amt(o) + ' XP');
    $('[data-rw-odds]').replaceChildren(...t.odds.map((o) => { const li = el('li', 'is-' + o.kind); li.append(el('span', null, label(o)), el('b', null, o.percent + '%')); return li; }));
    const box = $('[data-rw-contents]');
    box.replaceChildren(...t.cards.slice(0, 18).map((c) => { const f = el('figure'); if (c.imageUrl) f.append(img(c.imageUrl, 72, 100)); f.append(el('figcaption', null, c.title)); return f; }));
    box.hidden = !t.cards.length;
  }

  /* The prize on the reveal: a card is a two-sided 3D card (Cardbit back, card face) that spins round; Sparks and XP
     are a large badge whose number counts up. */
  const rarityKey = (p) => (RARITY[String(p.rarity || '').toLowerCase()] || 'r');
  function prizeStage(prize) {
    const box = el('div', 'cbr-prize is-' + prize.kind + (prize.kind === 'card' ? ' is-' + rarityKey(prize) : ''));
    box.append(el('span', 'cbr-prize-rays'), el('span', 'cbr-prize-glow'));
    if (prize.kind === 'card') {
      const card = el('div', 'cbr-p3d'), spinEl = el('div', 'cbr-p3d-spin');
      const back = el('div', 'cbr-p3d-face cbr-p3d-back'); back.append(img('/site/assets/cardbit-brand-emblem.png', 96, 96, 'cbr-p3d-emblem'));
      const front = el('div', 'cbr-p3d-face cbr-p3d-front');
      if (prize.imageUrl) {
        const face = img(prize.imageUrl, 300, 418, 'cbr-p3d-img'); front.append(face);
        const fit = () => { const ar = face.naturalWidth / face.naturalHeight; if (ar > .5 && ar < 1.1) box.style.setProperty('--ar', ar.toFixed(4)); };
        if (face.complete) fit(); else face.addEventListener('load', fit, { once: true });
      } else front.append(el('span', 'cbr-tile-blank', 'Card'));
      front.append(el('span', 'cbr-p3d-sheen'));
      spinEl.append(back, front); card.append(spinEl); box.append(card);
      box.append(el('span', 'cbr-prize-badge', prize.rarity || 'Card'));
      // Holo sheen and tilt follow the pointer (or a finger) once the card has landed.
      if (!reduce) {
        const move = (e) => {
          const r = card.getBoundingClientRect(), x = ((e.clientX ?? r.left + r.width / 2) - r.left) / r.width - .5, y = ((e.clientY ?? r.top + r.height / 2) - r.top) / r.height - .5;
          card.style.setProperty('--tx', (x * 2).toFixed(3)); card.style.setProperty('--ty', (y * 2).toFixed(3)); card.classList.add('is-hover');
        };
        card.addEventListener('pointermove', move); card.addEventListener('pointerleave', () => card.classList.remove('is-hover'));
      }
    } else {
      const badge = el('div', 'cbr-prize-chip');
      if (prize.kind === 'sparks') badge.append(img(sparksArt, 120, 120, 'cbr-prize-icon')); else badge.append(el('span', 'cbr-prize-xp', 'XP'));
      const num = el('b', 'cbr-prize-num', prize.kind === 'xp' ? '+' + fmt(prize.amount) : fmt(prize.amount));
      badge.append(num, el('span', 'cbr-prize-unit', prize.kind === 'sparks' ? 'Sparks' : 'XP'));
      box.append(badge);
    }
    return box;
  }
  function countUp(node, to, prefix, ms) {
    const t0 = performance.now();
    const stepFn = (now) => { const u = Math.min(1, (now - t0) / ms), v = Math.round(to * (1 - Math.pow(1 - u, 3))); node.textContent = prefix + fmt(v); if (u < 1) requestAnimationFrame(stepFn); };
    node.textContent = prefix + '0'; requestAnimationFrame(stepFn);
  }
  function showResult(prize, replay) {
    wrap.classList.remove('is-spinning', 'is-landed', 'is-tense', 'is-impact');
    modal.classList.remove('is-rolling');
    wrap.hidden = true;
    reveal.hidden = false;
    reveal.classList.toggle('is-card', prize.kind === 'card');
    const stage = prizeStage(prize), animate = !replay && !reduce;
    $('[data-rw-reveal-tile]').replaceChildren(stage);
    $('[data-rw-reveal-name]').textContent = prizeName(prize);
    $('[data-rw-reveal-note]').textContent = (prize.kind === 'card' ? 'It’s in Your Vault. Ship It or Keep It.' : replay ? 'You Already Spun This One Today.' : 'Added to Your Account.') +
      /* SITE */ (!replay && state?.lastSpinStreak?.sparks ? ' Plus ' + fmt(state.lastSpinStreak.sparks) + ' Bonus Sparks for a ' + state.lastSpinStreak.days + '-Day Spin Streak!' : '');
    go.hidden = true; skip.hidden = true; done.hidden = false; vault.hidden = prize.kind !== 'card';
    reveal.classList.toggle('is-animate', animate);
    if (animate) {
      reveal.classList.remove('is-settled'); void reveal.offsetWidth;
      const rar = prize.kind === 'card' ? (prize.rarity || 'Rare') : '';
      if (prize.kind === 'card') {
        sfx()?.flip(); setTimeout(() => sfx()?.flip(), 420); setTimeout(() => sfx()?.flip(), 820);
        setTimeout(() => {
          reveal.classList.add('is-settled'); sfx()?.reveal(rar); fx?.burst(true, true);
          if (window.CardbitFlair?.confetti) window.CardbitFlair.confetti(themeColor(tier?.id)[1]);
        }, 1250);
      } else {
        const num = stage.querySelector('.cbr-prize-num'); if (num) countUp(num, prize.amount, prize.kind === 'xp' ? '+' : '', 900);
        if (prize.kind === 'sparks') sfx()?.coins(Math.min(12, 5 + Math.round((prize.amount || 0) / 60))); else sfx()?.xp();
        setTimeout(() => reveal.classList.add('is-settled'), 450);
        if (window.CardbitFlair?.confetti) window.CardbitFlair.confetti(themeColor(tier?.id)[0]);
      }
    } else reveal.classList.add('is-settled');
    done.focus({ preventScroll: true });
  }
  function openSpin(id) {
    tier = (state.spins || START.spins).find((t) => t.id === id);
    if (!tier) return;
    lastFocus = document.activeElement;
    $('[data-rw-modal-title]').textContent = tier.name;
    $('[data-rw-modal-kicker]').textContent = tier.result ? "Today's Spin" : 'Free Daily Spin';
    THEME_IDS.forEach((k) => modal.classList.toggle('is-theme-' + k, k === tier.id));
    hero.src = spinArt[tier.id] || ''; hero.hidden = !spinArt[tier.id]; hero.classList.remove('is-cheer');
    reveal.hidden = true; wrap.hidden = false; mstatus.textContent = '';
    wrap.classList.remove('is-spinning', 'is-landed', 'is-tense', 'is-impact'); modal.classList.remove('is-rolling');
    go.hidden = !!tier.result; go.disabled = false; go.textContent = 'Spin'; skip.hidden = true; done.hidden = !tier.result; vault.hidden = true;
    modal.hidden = false; document.documentElement.classList.add('cbr-lock-scroll');
    window.CardbitSpinSfx?.theme(tier.id);
    const f = scene(); modal.classList.toggle('has-sky', !!f);
    if (f) { f.theme(tier.id); f.motion(0, 0); f.start(); }
    oddsList(tier); idleReel(tier);
    if (tier.result) showResult(resultPrize(tier.result), true);
    else go.focus();
  }
  function closeSpin() {
    if (busy || wrap.classList.contains('is-spinning')) return;
    modal.hidden = true; document.documentElement.classList.remove('cbr-lock-scroll');
    fx?.stop(); window.CardbitSpinSfx?.stopAll();
    if (lastFocus) lastFocus.focus();
  }
  $('[data-rw-close]').addEventListener('click', closeSpin);
  done.addEventListener('click', closeSpin);
  modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSpin(); });
  modal.addEventListener('click', (e) => { if (e.target === modal) closeSpin(); });

  /* Reel motion. Phase "creep": a slow start while the server rolls. Phase "push": a short push to top speed. Phase
     "ease": a long ease-out (velocity-matched, so there is no jerk) whose last ~1.6 s is a tense crawl, to a resting
     point inside the winning tile; then a settle onto its centre. Every frame reports speed to the GPU scene and the
     sound bed, and knocks the pointer as tiles pass it. */
  const EASE_POW = 5; // quintic ease-out: fast run, long slow tail
  function runReel(r) {
    const now = performance.now(), dt = Math.min(50, now - (r.last || now)); r.last = now;
    const x0 = r.x;
    if (r.phase === 'creep') {
      const target = r.travelled > 900 ? 0 : .55; // px/ms; slows to a stop if the server is unusually slow
      r.v += (target - r.v) * (1 - Math.pow(.92, dt / 16)); r.x -= r.v * dt; r.travelled += r.v * dt;
    } else if (r.phase === 'push') {
      const k = Math.min(1, (now - r.t0) / r.pushMs); r.v = r.v0 + (r.vmax - r.v0) * (k * k * (3 - 2 * k));
      r.x -= r.v * dt;
      if (k >= 1) { r.phase = 'ease'; r.t0 = now; r.xs = r.x; r.dist = r.x - r.end; r.ms = Math.max(1600, EASE_POW * r.dist / r.vmax); }
    } else if (r.phase === 'ease') {
      const u = Math.min(1, (now - r.t0) / r.ms), g = 1 - Math.pow(1 - u, EASE_POW);
      r.x = r.xs - r.dist * g; r.v = EASE_POW * r.dist / r.ms * Math.pow(1 - u, EASE_POW - 1);
      const left = r.ms * (1 - u);
      if (!r.tense && left < 1700) { r.tense = true; wrap.classList.add('is-tense'); sfx()?.tension(left / 1000); }
      if (r.tense) fx?.tension(Math.min(1, 1.15 - left / 1700));
      if (u >= 1) { r.phase = 'land'; }
    }
    setX(r.x);
    const speed = Math.min(1, r.v / 4.5);
    wrap.style.setProperty('--blur', (speed * 3.2).toFixed(2) + 'px');
    wrap.style.setProperty('--smear', (1 + speed * .22).toFixed(3));
    const w = r.w, idx = Math.floor((r.center - r.x) / w), moved = x0 - r.x;
    if (idx !== r.idx) { r.idx = idx; if (r.phase !== 'creep' || r.v > .2) tick(r.v / 5); }
    r.total += Math.max(0, moved);
    fx?.motion(speed, r.total / 1000);
    sfx()?.bed(speed);
    if (r.phase === 'land') { land(r); return; }
    r.raf = requestAnimationFrame(() => runReel(r));
  }
  function land(r) {
    cancelAnimationFrame(r.raf); finish = null;
    fx?.motion(0); fx?.tension(0);
    wrap.style.setProperty('--blur', '0px'); wrap.style.setProperty('--smear', '1');
    const exact = r.center - (r.w * r.win + (r.w - 12) / 2);
    const big = r.prize.kind === 'card';
    const instant = reduce || r.skipped;
    track.children[r.win]?.classList.add('is-winner');
    wrap.classList.remove('is-spinning', 'is-tense'); wrap.classList.add('is-landed'); skip.hidden = true;
    sfx()?.land(big, r.prize.rarity);
    if (!reduce) { fx?.burst(big); hero.classList.remove('is-cheer'); void hero.offsetWidth; hero.classList.add('is-cheer'); wrap.classList.remove('is-impact'); void wrap.offsetWidth; wrap.classList.add('is-impact'); }
    // Settle onto the winning tile's centre (a small overshoot), re-curving the strip as it moves.
    if (instant) setX(exact);
    else {
      const from = r.x, t0 = performance.now(), ms = 520;
      const settle = (now) => { const u = Math.min(1, (now - t0) / ms), k = 1 - Math.pow(1 - u, 3) * Math.cos(u * 4.2); setX(from + (exact - from) * k); if (u < 1) requestAnimationFrame(settle); };
      requestAnimationFrame(settle);
    }
    setTimeout(() => {
      render(r.data); /* SITE */ state.lastSpinStreak = r.data.result && r.data.result.spinStreak; tier = (r.data.spins || []).find((t) => t.id === tier.id) || tier;
      showResult(r.prize, r.data.result.replay); busy = false; spin = null; if (!r.data.result.replay) { try { window.dispatchEvent(new CustomEvent('cardbit:spin-done')); } catch (e) { /* old browser */ } /* SITE */ setTimeout(() => window.CardbitMissions?.refresh?.(), 2200); }
    }, instant ? 0 : big ? 1150 : 850);
  }
  function startRun(r) {
    const { data } = r; const prize = resultPrize(data.result);
    r.prize = prize; r.data = data;
    // The stored result goes in the winning slot (well ahead of the visible window, so the swap is never seen).
    r.items[r.win] = prize;
    const near = pool(tier).find((p) => p.kind === 'card');
    if (near && prize.kind !== 'card') r.items[r.win + (Math.random() < 0.5 ? 1 : -1)] = near;
    [r.win - 1, r.win, r.win + 1].forEach((i) => { const n = track.children[i]; if (n) n.replaceWith(tile(r.items[i])); });
    const jitter = (Math.random() - 0.5) * (r.w - 44);
    r.end = r.center - (r.w * r.win + (r.w - 12) / 2) + jitter;
    if (reduce || r.skipped) { r.phase = 'land'; r.x = r.end; setX(r.end); land(r); return; }
    r.phase = 'push'; r.t0 = performance.now(); r.v0 = r.v; r.pushMs = 420;
    // Pick a top speed so the push + ease-out lasts about 6 s whatever the distance left.
    const left = r.x - r.end; r.vmax = Math.max(1.8, Math.min(7, (left * EASE_POW) / 6000));
  }

  go.addEventListener('click', async () => {
    if (busy || !tier) return; busy = true;
    go.disabled = true; go.textContent = 'Spinning…'; mstatus.textContent = '';
    window.CardbitSpinSfx?.prime();
    const items = shuffle(pool(tier).concat(pool(tier), pool(tier), pool(tier), pool(tier))).slice(0, 64);
    while (items.length < 64) items.push(...pool(tier));
    track.style.transition = 'none';
    track.replaceChildren(...items.slice(0, 64).map(tile));
    half = 0;
    const w = TILE(), center = wrap.clientWidth / 2;
    const r = spin = { items, win: 56, w, center, x: center - w * 2, v: 0, travelled: 0, total: 0, idx: null, phase: 'creep', last: 0, skipped: false, tense: false };
    setX(r.x); void track.offsetWidth;
    wrap.classList.add('is-spinning'); modal.classList.add('is-rolling'); go.hidden = true; skip.hidden = false;
    sfx()?.start();
    finish = () => { r.skipped = true; if (r.phase !== 'creep') { cancelAnimationFrame(r.raf); r.x = r.end; setX(r.end); land(r); } };
    if (!reduce) r.raf = requestAnimationFrame(() => runReel(r));
    let data;
    try { data = await call({ action: 'spin', tier: tier.id }); }
    catch (e) {
      cancelAnimationFrame(r.raf); spin = null; finish = null; fx?.motion(0); window.CardbitSpinSfx?.stopAll();
      wrap.classList.remove('is-spinning', 'is-tense'); modal.classList.remove('is-rolling'); skip.hidden = true; go.hidden = false;
      mstatus.textContent = friendly(e, "Spins Aren't Available Right Now. Please Try Again Later."); go.disabled = false; go.textContent = 'Spin'; busy = false; idleReel(tier); return;
    }
    r.data = data;
    startRun(r);
  });
  skip.addEventListener('click', () => { if (finish) finish(); });

  /* ---------- Load ---------- */
  async function load() {
    status.hidden = false; status.textContent = 'Loading Your Rewards…';
    let data = null;
    try { data = await call(); } catch { data = null; }
    render(data && data.enabled && data.signedIn ? data : START);
    content.hidden = false; status.hidden = true;
  }
  load();
  /* SITE */ // A mission claim (on this page or a toast) changes XP and Sparks: re-read the Rewards view.
  window.addEventListener('cardbit:missions-changed', () => {
    if (busy || spin) return;
    call().then((d) => { if (d && d.enabled && d.signedIn) render(d); }).catch(() => {});
  });
})();
