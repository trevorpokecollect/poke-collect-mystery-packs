/* Cardbit private storefront. All prices, inventory and ownership come from CardbitStore. */
(() => {
  'use strict';
  const editions = {
    cobalt: { name: 'Mystery Edition', slug: 'mystery', hue: '#42d8ef', line: 'English Singles', detail: 'Latch Grips an Iridescent Question-Mark Pack Against Violet and Cyan Foil.' },
    prism: { name: 'Booster Edition', slug: 'booster', hue: '#60baff', line: 'Five Modern English Cards', detail: 'Latch Holds a Fan of Blue Cards Framed by Orange and Cobalt Streaks.' },
    gold: { name: 'Gold Edition', slug: 'gold', hue: '#e6b650', line: 'One Premium English or Japanese Single', detail: 'Latch Presents a Gold Card Against Faceted Black and Gold Foil.' },
    ember: { name: 'Japanese Edition', slug: 'japanese', hue: '#f07477', line: 'One Modern Japanese Single', detail: 'Latch Holds a Crimson Card Against a Red Sun on Silver Foil.' },
    amethyst: { name: 'Wildcard Edition', slug: 'wildcard', hue: '#c5e368', line: 'One English or Japanese Single', detail: 'Latch Grips the Magenta and Lime Cards While a Cyan Card Floats Between Them.' },
    /* SITE: limited Chase Pack (Trevor, Dec 3 2026): one high-value English or Japanese single. */
    chase: { name: 'Chase Edition', slug: 'chase', hue: '#ff4d6a', line: 'One Chase English or Japanese Single', detail: 'Latch Clamps a Ruby Card Overhead in a Red Spotlight on Crimson and Black Foil.' },
    /* SITE: limited Grail Pack (Trevor, Dec 10 2026): replaces the Chase Pack Dec 11-25 with bigger grails. */
    grail: { name: 'Grail Edition', slug: 'grail', hue: '#b58cff', line: 'One Grail English or Japanese Single', detail: 'Latch Holds a Glowing Card Overhead on a Violet Crystal Summit in White-Gold Light.' },
    /* SITE: Collector + Bit packs (Trevor, Dec 3 2026), built from Card Shop singles no pack took. */
    collector: { name: 'Collector Edition', slug: 'collector', hue: '#3ee0a5', line: 'One English or Japanese Single', detail: 'Latch Stands Heart-Eyed Holding Open a Card Binder on Emerald Foil.' },
    /* SITE: shared-pool pack (Trevor, Dec 14 2026): draws from Bit, Wildcard and Booster pools + its own chases. Named Pixel Pack by Trevor (Dec 14 2026, 10:25 PM CT). */
    pixel: { name: 'Pixel Edition', slug: 'pixel', hue: '#ff4fb4', line: 'One English or Japanese Single', detail: 'Latch Leaps Mid-Air With a Glowing Pixel Card on Hot Pink Pixel Foil.' },
    /* SITE: shared-pool packs taking over from Collector + Bit (Trevor, Dec 15 2026): Gold + Collector + Japanese pools (Japanese at most 40%), and English cards of the Bit, Wildcard and Booster pools. */
    crown: { name: 'Crown Edition', slug: 'crown', hue: '#ffc94d', line: 'One Premium English or Japanese Single', detail: 'Latch Holds Up a Glowing Gold Card Under a Crown.' },
    /* SITE: Emerald Pack (Trevor, Jan 1 2027), in Collector's place: any era, English and Japanese. */
    emerald: { name: 'Emerald Edition', slug: 'emerald', hue: '#1fe06a', line: 'One English or Japanese Single', detail: 'Latch Winks With a Giant Emerald Under One Arm and a Fist in the Air.' },
    sapphire: { name: 'Sapphire Edition', slug: 'sapphire', hue: '#4f8dff', line: 'One English Single', detail: 'Latch Holds Up a Glowing Blue Card on Sapphire Foil.' },
    /* SITE: shared-pool Vintage Pack (Trevor, Dec 17 2026): WOTC through Black & White cards of the Gold, Grail, Collector, Mystery and Japanese pools + its own chases. */
    vintage: { name: 'Vintage Edition', slug: 'vintage', hue: '#e0a052', line: 'One Vintage English or Japanese Single', detail: 'Latch Inspects a Worn Vintage Card With a Magnifying Glass on Antique Copper Foil.' },
    bit: { name: 'Bit Edition', slug: 'bit', hue: '#ffb65c', line: 'One English or Japanese Single', detail: 'Latch Rides a Rolling Gold Coin on Tangerine Pixel Foil.' },
    /* SITE: Holiday Mystery Box (Trevor, Dec 6 2026): one slab, sealed product or single per box. */
    'holiday-box': { name: 'Holiday Mystery Box', slug: 'holiday-box', hue: '#ff5a5f', line: 'One Slab, Sealed Product or Single', detail: 'Latch Lifts the Lid of a Wrapped Gift Box With Both Clamps, Eyes Glinting.' },
    /* SITE: Slab Pack (Trevor, Dec 8 2026): one graded slab per pack; the reveal spins the slab in 3D. */
    slab: { name: 'Slab Edition', slug: 'slab', hue: '#8fd8ff', line: 'One Graded Slab', detail: 'Latch Holds Up a Graded Slab on Icy Silver Foil.' },
    /* SITE: Booster Mystery Box (Trevor, Dec 8 2026): five different sealed booster packs per box. */
    'booster-box': { name: 'Booster Mystery Box', slug: 'booster-box', hue: '#45e3ec', line: 'Five Sealed Booster Packs', detail: 'A Cardbit Box Holding Five Sealed Booster Packs.' },
    /* SITE: Monday Madness (Trevor, Dec 27 2026): Mondays only; five items drawn from singles, slabs and booster packs across the site. */
    'madness-box': { name: 'Monday Madness', slug: 'madness-box', hue: '#a855ff', line: 'Five Slabs, Singles or Sealed Products', detail: 'A Violet Cardbit Box With a Slab, Two Singles and Two Booster Packs Fanned Out of the Top.' },
    /* SITE: Friday Five (Trevor, Dec 30 2026): Fridays only; five singles drawn from every pack. */
    'friday-five': { name: 'Friday Five', slug: 'friday-five', hue: '#ff7a1a', line: 'Five English or Japanese Singles', detail: 'Latch Raises Both Arms Under Five Glowing Cards on Hot Orange Foil.' }
  };
  const poolBySlug = new Map(Object.entries(editions).map(([pool, edition]) => [edition.slug, pool]));
  const editionProducts = {cobalt:'10414094975138',prism:'10414095007906',gold:'10414095040674',ember:'10414095073442',amethyst:'10414095106210'};
  const nativeEdition = product => Object.keys(editionProducts).find(id => editionProducts[id] === String(product)) || '';
  function poolKey(value) {
    const key = String(value || '').trim().toLowerCase().replace(/(?:[- ]edition)$/, '');
    return poolBySlug.get(key) || key;
  }
  // Card categories shown in place of pack subtext. Every edition holds Pokémon cards.
  const categoryDefs = {
    pokemon:{label:'Pokémon',path:'M12 3l2.2 4.6 5 .7-3.6 3.5.9 5L12 14.4 7.5 16.8l.9-5L4.8 8.3l5-.7z'},
    modern:{label:'Modern',path:'M12 3v4m0 10v4M3 12h4m10 0h4M6.3 6.3l2.4 2.4m6.6 6.6 2.4 2.4m0-11.4-2.4 2.4m-6.6 6.6-2.4 2.4'},
    vintage:{label:'Vintage',path:'M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9'},
    english:{label:'English',code:'EN'},
    japanese:{label:'Japanese',code:'JP'},
    // Pack tags (Trevor, Dec 9 2026): staff pick these per pack in Card Broker Pool Rules (pack.tags). Graders show their
    // name as a text badge; card types and sealed product types are text-only chips. Same keys/order as pack-tags.ts.
    psa:{label:'PSA',group:'grader'},
    cgc:{label:'CGC',group:'grader'},
    bgs:{label:'BGS',group:'grader'},
    tag:{label:'TAG',group:'grader'},
    sgc:{label:'SGC',group:'grader'},
    ace:{label:'ACE',group:'grader'},
    holo:{label:'Holo',group:'type'},
    'reverse-holo':{label:'Reverse Holo',group:'type'},
    'full-art':{label:'Full Art',group:'type'},
    'alt-art':{label:'Alt Art',group:'type'},
    'illustration-rare':{label:'Illustration Rare',group:'type'},
    'special-illustration-rare':{label:'Special Illustration Rare',group:'type'},
    'secret-rare':{label:'Secret Rare',group:'type'},
    'first-edition':{label:'1st Edition',group:'type'},
    promo:{label:'Promo',group:'type'},
    'booster-packs':{label:'Booster Packs',group:'sealed'},
    'booster-boxes':{label:'Booster Boxes',group:'sealed'},
    'elite-trainer-boxes':{label:'Elite Trainer Boxes',group:'sealed'},
    'booster-bundles':{label:'Booster Bundles',group:'sealed'},
    'collection-boxes':{label:'Collection Boxes',group:'sealed'},
    tins:{label:'Tins',group:'sealed'},
    'blister-packs':{label:'Blister Packs',group:'sealed'}
  };
  const packCategories = {
    cobalt:['pokemon','modern','vintage','english'],
    prism:['pokemon','modern','english','japanese'],
    ember:['pokemon','modern','japanese'],
    gold:['pokemon','modern','vintage','english','japanese'],
    amethyst:['pokemon','modern','vintage','english','japanese'],
    chase:['pokemon','modern','vintage','english','japanese'],
    grail:['pokemon','modern','vintage','english','japanese'],
    collector:['pokemon','modern','vintage','english','japanese'],
    bit:['pokemon','modern','vintage','english','japanese'],
    pixel:['pokemon','modern','vintage','english','japanese'],
    crown:['pokemon','modern','vintage','english','japanese'],
    emerald:['pokemon','modern','vintage','english','japanese'],
    sapphire:['pokemon','modern','vintage','english'],
    vintage:['pokemon','vintage','english','japanese'],
    'holiday-box':['pokemon','modern','vintage','english','japanese'],
    slab:['pokemon','psa','cgc','bgs','tag','modern','vintage','english','japanese'],
    'booster-box':['pokemon','booster-packs','modern','vintage','english','japanese'],
    'madness-box':['pokemon','booster-packs','psa','cgc','tag','modern','vintage','english','japanese'],
    'friday-five':['pokemon','modern','vintage','english','japanese']
  };
  // Staff-picked pack.tags win; a pack with none (or not loaded) shows its default chips.
  function categoryTags(id, compact=false) {
    /* SITE: Monday Madness has its own three tags (Trevor, Dec 28 2026) */
    if (site() && id === MADNESS && !compact) return madnessTags;
    const pack = (state?.packs || []).find(p => p.id === id);
    const picked = Array.isArray(pack?.tags) ? pack.tags.filter(key => categoryDefs[key]) : [];
    const keys = picked.length ? picked : (packCategories[poolKey(id)] || ['pokemon']);
    return '<ul class="cb-cats'+(compact?' cb-cats-compact':'')+'" aria-label="Pack Tags">'+keys.map(key => {
      const c = categoryDefs[key];
      const mark = c.path ? '<svg aria-hidden="true" focusable="false" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+c.path+'"/></svg>' :
        c.code ? '<span class="cb-cat-code" aria-hidden="true">'+c.code+'</span>' : '';
      return '<li class="cb-cat cb-cat-'+key+(c.group?' cb-cat-'+c.group:'')+(mark?'':' cb-cat-text')+'">'+mark+'<span>'+esc(c.label)+'</span></li>';
    }).join('')+'</ul>';
  }
  function editionRoute(route, publicLink) {
    const parts = route.split('/');
    if (parts[0] === 'latch') parts[0] = 'demo';
    if (parts[0] === 'bits') parts[0] = 'cardbits';
    if (parts[0] === 'demo' || parts[0] === 'open') parts[0] = publicLink ? 'open' : 'demo';
    if (parts[0] === 'packs' && ['walkthrough', 'with-cardbits'].includes(parts[2])) {
      parts[2] = publicLink ? 'with-cardbits' : 'walkthrough';
    }
    if (parts[0] === 'binder') parts[0] = 'vault';
    if (parts[0] === 'ship-together' && parts[1] && parts[1] !== 'select') parts[0] = 'shipments';
    if(parts[0]==='marketplace' || parts[0]==='market')parts[0]='shop';
    if ((['packs', 'demo', 'open'].includes(parts[0])) && parts[1]) {
      const key = poolKey(parts[1]);
      if (editions[key]) parts[1] = publicLink ? editions[key].slug : key;
    }
    /* SITE U12 */ if (site() && parts[1] && parts[0] === 'chase' && publicLink) { cardSlugs(); let k = ''; try { k = decodeURIComponent(parts[1]); } catch {} const s = slugByKey.get(k); if (s) return 'card/' + s; }
    /* SITE U12 */ if (site() && parts[1] && parts[0] === 'card' && !publicLink) { cardSlugs(); const k = keyBySlug.get(parts[1]); if (k) return 'chase/' + encodeURIComponent(k); }
    return parts.join('/');
  }
  /* SITE U12 (Trevor, Dec 1 2026): readable card links. Public links read /card/<set>-<name>-<number>-<finish>
     [-<language>]; the app still routes on the exact printing key, so card/<slug> maps back to chase/<key> once
     the store state is loaded, and an old /chase/<key> address is swapped for the readable one in place. */
  let slugState, slugByKey = new Map(), keyBySlug = new Map();
  const slugify = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  function cardSlugs() {
    if (!state || slugState === state || !window.CardbitCollectorRules) return;
    slugState = state; slugByKey = new Map(); keyBySlug = new Map();
    for (const c of [...(state.packs || []).flatMap(p => p.cards || []), ...(state.singles || [])]) {
      if (c.kind === 'slab') { // a slab's own page: /card/<name>-<grader>-<grade>-<cert>
        const k = 'slab:' + c.id; if (slugByKey.has(k)) continue;
        let s = [String(c.name || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+[-·]\s+.*$/, ''), c.grader, c.grade, c.certNumber || c.id].map(slugify).filter(Boolean).join('-').slice(0, 120) || 'slab';
        if (keyBySlug.has(s)) s += '-' + slugify(c.id);
        slugByKey.set(k, s); keyBySlug.set(s, k); continue;
      }
      const key = window.CardbitCollectorRules.printingKey(c);
      if (slugByKey.has(key)) continue;
      const lang = String(c.language || '').toLowerCase();
      const name = String(c.name || c.title || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+[-·]\s+.*$/, '');
      let s = [c.set || c.setName, name, c.number, c.printing, lang && lang !== 'english' ? lang : ''].map(slugify).filter(Boolean).join('-').slice(0, 120) || 'card';
      let extra = 0; try { extra = JSON.parse(key).length > 4; } catch {}
      if (extra || keyBySlug.has(s)) s += '-' + slugify(c.tcgplayerId || c.catalogId || keyBySlug.size);
      slugByKey.set(key, s); keyBySlug.set(s, key);
    }
  }
  const iconPaths = {
    arrow:'M5 12h14m-5-5 5 5-5 5',back:'M19 12H5m5-5-5 5 5 5',chevron:'m9 5 7 7-7 7',
    bits:'M5 8.5 12 4l7 4.5v7L12 20l-7-4.5zM12 4v8m7-3.5L12 12 5 8.5m7 3.5v8',
    binder:'M5 3h13a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm2 0v18m3-13h6v5h-6z',
    pack:'M6 3h12v18H6zM6 6h12M6 18h12m-6-9 2 3-2 3-2-3z',
    search:'m20 20-5-5m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
    single:'M7 3h11v16H7zM4 6v16h11',ship:'m3 8 9-5 9 5-9 5-9-5zm0 0v9l9 5 9-5V8m-9 5v9m-5-17 9 5',
    check:'m4 12 5 5L20 6',close:'m6 6 12 12m0-12L6 18',play:'m8 4 12 8-12 8z',
    pause:'M8 5v14m8-14v14',user:'M3 21c1-5 5-7 9-7s8 2 9 7m-5-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    plus:'M5 12h14m-7-7v14',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0m-9-5v5l3 2',
    angle:'m8 4 8 8-8 8',expand:'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5'
  };
  const icon = (name,size=18) => name==='bits' && window.cardbitValueIcon ? '<img alt="" width="'+size+'" height="'+size+'" style="object-fit:contain" src="'+esc(window.cardbitValueIcon)+'">' : '<svg aria-hidden="true" focusable="false" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+(iconPaths[name]||iconPaths.arrow)+'"/></svg>';
  const esc = value => String(value ?? '').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const number = n => Number.isFinite(+n) ? Math.round(+n).toLocaleString('en-US') : '—';
  const plural = (n,s) => {
    const word=Number(n)===1?s:s.endsWith('copy')?s.slice(0,-1)+'ies':s+'s';
    return number(n)+' '+word.replace(/\b[a-z]/g,letter=>letter.toUpperCase());
  };
  const enc = value => encodeURIComponent(String(value));
  const money = n => number(n)+' Cardbits';
  /* SITE Pack Sale (Trevor, Dec 13 2026): priceBits is the sale price while a sale runs; listPriceBits is the normal price.
     The normal price shows crossed out before the sale price, and a "5% Off + 2× XP" tag sits under the title. */
  const onSale = p => Number(p?.salePct) > 0 && Number(p?.listPriceBits) > Number(p?.priceBits);
  const wasPrice = p => onSale(p) ? '<s class="cb-sale-was" aria-hidden="true">'+number(p.listPriceBits)+'</s>' : '';
  const saleDeal = p => Number(p.salePct)+'% Off'+(Number(p.saleXp) > 1 ? ' + '+(Number(p.saleXp) === 2 ? '2×' : Number(p.saleXp)+'×')+' XP' : '');
  function saleTag(p, clock=true) {
    if (!onSale(p)) return '';
    const ms = Date.parse(p.saleEndsAt) - Date.now(), h = Math.floor(ms/3600000), m = Math.max(1, Math.floor(ms%3600000/60000));
    return '<p class="cb-sale-tags"><span class="cb-sale-deal">'+esc(saleDeal(p))+'</span>'+(clock && p.saleEndsAt ? '<span class="cb-sale-clock" data-cb-sale-end="'+esc(p.saleEndsAt)+'">'+(h ? h+'h '+m+'m' : m+'m')+' Left</span>' : '')+'</p>';
  }
  const saleLeft = p => { const ms = Date.parse(p.saleEndsAt) - Date.now(), h = Math.floor(ms/3600000), m = Math.max(1, Math.floor(ms%3600000/60000)); return '<span class="cb-sale-left" data-cb-sale-end="'+esc(p.saleEndsAt)+'">'+(h ? h+'h '+m+'m' : m+'m')+' Left</span>'; };
  /* SITE (Trevor, Dec 13 2026: "Need to put the sale here too on the product page"): the pack page shows the sale like
     the box banner, a cyan deal line with time left, and the normal price struck out on the Buy button. */
  /* SITE (Trevor, Dec 13 2026 6:26 PM CT: "Just put a 2x XP on the product image itself in a clean way"): the sale stickers on
     the box picture (banner + pack page): "5% Off", plus "2× XP" when a pack-only Double XP runs with the sale. */
  const saleStickers = p => {
    if (!onSale(p)) return '';
    const xp = Number(p.saleXp) > 1 ? (Number(p.saleXp) === 2 ? '2×' : Number(p.saleXp) + '×') : '';
    return '<span class="cb-sale-stickers" aria-hidden="true"><span class="cb-sale-sticker"><b>' + Number(p.salePct) + '%</b>Off</span>' +
      (xp ? '<span class="cb-sale-sticker cb-xp-sticker"><b>' + xp + '</b>XP</span>' : '') + '</span>';
  };
  /* SITE: the pack page's sale line also carries the Slab Invasion line (Dec 14 2026). */
  const saleLine = p => (onSale(p) ? '<p class="cb-sale-kicker cb-detail-sale"><span class="cb-sale-dot" aria-hidden="true"></span><span>'+esc(saleDeal(p))+' ·</span>'+saleLeft(p)+'</p>' : '') ;
  /* SITE Slab Invasion (Trevor, Dec 14 2026: "add slabs into the current packs ... a slab invasion event"): while the
     event runs, a pack holding graded slabs gets a "Slabs Inside" pill on its art and, on the pack page, a line with
     the slab count, the chance one pack holds a slab and the time left. Text only (no icons). */
  function invasionNote(pack, compact=false) {
    const v = site() && pack && pack.slabInvasion;
    if (!v || !(v.slabs > 0) || !(Date.parse(v.endsAt) > Date.now())) return '';
    if (compact) return '<span class="cb-spotlight cb-spotlight-tile cb-invasion-tile"><b>Slabs Inside</b></span>';
    const ms = Date.parse(v.endsAt) - Date.now(), h = Math.floor(ms/3600000), m = Math.max(1, Math.floor(ms%3600000/60000));
    const oneIn = v.chance > 0 ? Math.max(1, Math.round(1 / v.chance)) : 0;
    return '<p class="cb-spotlight cb-invasion"><b>Slab Invasion</b><span> · '+plural(v.slabs,'Graded Slab')+' Inside'+(oneIn ? ' · 1 In '+number(oneIn)+' Packs' : '')+' · </span><span class="cb-sale-left" data-cb-sale-end="'+esc(v.endsAt)+'">'+(h ? h+'h '+m+'m' : m+'m')+' Left</span></p>';
  }
  /* SITE permanent slabs (Trevor, Dec 21 2026): a regular pack that always holds graded slabs says how many and the
     chance one pack holds a slab. A pack in a live Slab Invasion shows the same line with the event's numbers. */
  function slabsInsideNote(pack) {
    const v = site() && pack && (pack.slabInvasion || pack.slabsInside);
    if (!v || !(v.slabs > 0)) return '';
    const oneIn = v.chance > 0 ? Math.max(1, Math.round(1 / v.chance)) : 0;
    return '<p class="cb-spotlight cb-invasion"><b>'+plural(v.slabs,'Graded Slab')+' Inside</b>'+(oneIn ? '<span> · 1 In '+number(oneIn)+' Packs</span>' : '')+'</p>';
  }
  const valueLine = card => window.CardbitValueView ? '<span class="cb-art-value">'+window.CardbitValueView.html(card)+'</span>' : '';
  const titleCase = s => s ? s.charAt(0).toUpperCase()+s.slice(1) : '';
  const describeDate = value => {const d=new Date(value);return Number.isNaN(d.getTime())?'':d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});};
  const safeImage = value => {
    if (!value) return '';
    try {const u=new URL(String(value),location.href);return ['http:','https:','file:'].includes(u.protocol)||/^data:image\/(?:png|jpe?g|webp|avif);base64,/i.test(String(value))?String(value):'';} catch{return '';}
  };
  let walletBalanceLive=null;
  const topupBonus=n=>n===50000?2500:0; /* SITE */ // only the $500 package has a bonus, capped at 5% (Trevor, Dec 1 2026)
  let root, state, dialog, lastFocus, destroyOpening, activeMount, lastRoute, version=0, working=false, message='', pendingAction=null;
  const memoryRequests = new Map();
  const asset = file => {
    const value=window.cardbitAssets?.[file];
    if(file==='card-back-ja-old.webp' && !value) return '';
    // Portable builds carry the film and foley inline. Hosted themes use CDN URLs.
    if (typeof value==='string' && ((file.endsWith('.mp4') && value.startsWith('data:video/mp4;base64,')) ||
        (file.endsWith('.wav') && /^data:audio\/(?:wav|wave|x-wav|vnd\.wave);base64,/i.test(value)))) return value;
    return safeImage(value || ((root?.dataset.routing==='path')?'/assets/':'assets/')+file);
  };
  const artURL = card => card.localImage ? asset(card.localImage) : safeImage(card.image || card.imageUrl || card.thumbnail);
  const cardName = card => card.name || card.title || 'Card';
  const cardSet = card => card.set || card.setName || '';
  /* SITE: played cards (Nov 29 2026, Gold + Wildcard pools). Every card shows a short tag (NM, LP, MP, HP, DMG; NM added Nov 30 2026). */
  const COND_SHORT = {'near mint':'NM','lightly played':'LP','moderately played':'MP','heavily played':'HP','damaged':'DMG'};
  /* SITE (Dec 6 2026, Holiday Mystery Box): a graded slab's tag is its grade ("PSA 10"); sealed product says Sealed. */
  const condShort = card => card?.kind === 'slab' ? String((card.grader || '') + ' ' + (card.grade || '')).trim() || 'Slab' :
    card?.kind === 'sealed' ? 'Sealed' : COND_SHORT[String(card?.condition || '').trim().toLowerCase()] || '';
  const condBadge = card => { const s = condShort(card); return s ? '<span class="cb-cond-badge" title="'+esc(card.condition)+'"><span class="cb-sr">Condition: '+esc(card.condition)+'</span><span aria-hidden="true">'+s+'</span></span>' : ''; };
  function scanMarkup(src, label, eager, fallback='', kind='single') {
    const sources = !eager && src && window.CardbitMedia?.gridSources?.(src);
    const retry = fallback && fallback !== src ? ' data-scan-fallback="' + esc(fallback) + '"' : '';
    const image = src ? '<span class="cb-scan-hit"' + (kind === 'slab' ? ' data-slab' : ' data-cb-scan') +
      '><span class="cb-scan-face"><img alt="' + esc(label) + '" loading="' + (eager ? 'eager' : 'lazy') +
      '" decoding="async"' + (sources ? ' srcset="' + esc(sources) + '"' : '') + retry +
      ' src="' + esc(src) + '"></span></span>' : '';
    return '<span class="cb-card-image cb-scan-mount"><span class="cb-art-fallback" aria-hidden="true">' +
      icon('single',32) + '</span>' + (image || '<small class="cc-art-missing">Artwork Unavailable</small>') + '</span>';
  }
  const frontScan = (c, eager) => scanMarkup(artURL(c), cardName(c), eager, safeImage(c.thumbnail), c.kind);
  const art = (c, eager=false) => frontScan(c, eager) + valueLine(c);

  function scanError(event) {
    const image = event.target;
    if (image.matches?.('.cb-mini-scan img[srcset], .cbcr-card-art img[srcset], .cbi-frenzy img[srcset]')) {
      image.removeAttribute('srcset');
      return;
    }
    if (image.matches?.('.cb-mini-scan img')) {
      if (image.dataset.scanFallback) {
        const fallback = image.dataset.scanFallback;
        delete image.dataset.scanFallback;
        image.src = fallback;
      } else image.remove();
      return;
    }
    if (!image.matches?.('.cb-scan-face > img')) return;
    if (image.hasAttribute('srcset')) {
      const retryOriginal = image.currentSrc !== image.src;
      image.removeAttribute('srcset');
      if (retryOriginal) return;
    }
    if (image.dataset.scanFallback) {
      const fallback = image.dataset.scanFallback;
      delete image.dataset.scanFallback;
      image.src = fallback;
      return;
    }
    const mount = image.closest('.cb-scan-mount');
    image.closest('.cb-scan-hit').remove();
    const note = document.createElement('small');
    note.className = 'cc-art-missing';
    note.textContent = 'Artwork Unavailable';
    mount.append(note);
  }
  const skin = id => editions[poolKey(id)] || {name:titleCase(id),hue:'#7391d2',line:'Foil Edition',detail:''};
  const wrapper = p => asset('latch-pack-' + (skin(p.id).art || skin(p.id).slug || 'mystery') + '.webp');
  /* SITE */ const wrapperThumb = p => window.cardbitPackThumbs?.[skin(p.id).art || skin(p.id).slug || 'mystery'] || wrapper(p); // 480 px copy for shelves and the pack page (speed pass Dec 4 2026)
  const packTitle = p => skin(p.id).name;
  /* SITE Box Hunt (Trevor, Dec 15 2026: boxes "should have a special border like the slabs but remain in the tiers they
     would qualify for based on value"): a whole sealed booster box gets the pink box border everywhere it's listed. */
  const isBigBox = c => !!c && c.kind === 'sealed' && /booster box|elite trainer box|ultra[\s-]*premium/i.test((c.sealedType || '')+' '+(c.name || ''));
  // An ETB or UPC gets the same border, but its pill can't say "Booster Box".
  const otherBox = c => /booster box/i.test((c.sealedType || '')+' '+(c.name || '')) ? '' : ' is-other-box';
  const demoOpeningLabel = 'Demo Opening';
  const isDemoShopper = () => window.CardbitStore?.mode === 'shopper-test';
  /* SITE */ const site = () => window.CardbitStore?.site === true;
  const retailAmount = card => isDemoShopper() ? (card?.retailBits > 0 ? card.retailBits : null) : window.CardbitRetail?.amount(card);
  const inBrowser = () => state?.mode==='device-test';
  const account = () => inBrowser() && root?.hasAttribute('data-member-signed-in') ? null : state?.account;
  const isHeld = c => c.status==='held';
  /* SITE */ const inVault = c => c.status==='held'||c.status==='shipping'||c.status==='shipped';
  const vaultStatusIcon = c => window.CardbitValueView.statusIcon(c.status,copyStatus(c) || 'Status Unavailable').outerHTML;
  const copyStatus = c => ({held:'Held in Vault',shipping:'Shipping Requested',returned:'Sold Back',sold:'Sold Back'})[c.status] || titleCase(c.status);
  function readRoute(){
    const u=new URL(location.href);
    let route=root?.dataset.routing==='path'?u.pathname:u.searchParams.get('cb')||'';
    if(location.protocol==='file:' && location.hash.startsWith('#/')) route=location.hash.slice(1);
    if(!route && /^#(home|pack|packs|cards|market|account|collection|bits|cardbits|policies|guide)(?:\/|$)/.test(u.hash)){
      const legacy=u.hash.slice(1).split('/'),aliases={home:'',pack:'packs',market:'shop',cards:'shop',account:'account',collection:'vault',guide:'help'};
      legacy[0]=aliases[legacy[0]]??legacy[0];route=legacy.join('/');
    }
    if (!route && root?.dataset.productId) route = 'packs/'+(nativeEdition(root.dataset.productId) || 'cobalt');
    if (!route && window.CardbitWelcome?.isSample) route = 'welcome';
    if (!route && root?.dataset.defaultRoute) route = root.dataset.defaultRoute;
    return editionRoute(route.replace(/^\/+|\/+$/g,''), false);
  }
  function href(route){
    route = editionRoute(route, true);
    // The How It Works page lives at its own URL; every other route goes back to the storefront root.
    const ownPage = root?.dataset.defaultRoute;
    if (route === 'help' && root?.dataset.howPage && !ownPage) return new URL(root.dataset.howPage, location.origin).href;
    if (ownPage && route === ownPage) return location.href.split('#')[0];
    if (ownPage) { const home = new URL(root.dataset.storeRoot || '/', location.origin); if (route) home.searchParams.set('cb', route); if (root.dataset.previewTheme) home.searchParams.set('preview_theme_id', root.dataset.previewTheme); return home.href; }
    if (!route && window.CardbitWelcome?.isSample) return window.CardbitWelcome.exit;
    if (route === 'welcome' && window.CardbitWelcome && !site()) return window.CardbitWelcome.entry;
    let u=new URL(location.href);u.hash='';
    const nativeSlug = editions[nativeEdition(root?.dataset.productId)]?.slug;
    if (nativeSlug && !['packs/'+nativeSlug,'packs/'+nativeSlug+'/pool','open/'+nativeSlug].includes(route)) {
      u = new URL(root.dataset.storeRoot || '/', u.origin);
    }
    if(root?.dataset.routing==='path'){ u.pathname='/'+route;u.searchParams.delete('cb'); }
    else if(location.protocol==='file:'){u.hash='/'+route;}
    else { if(route)u.searchParams.set('cb',route);else u.searchParams.delete('cb');if(root?.dataset.previewTheme && !u.searchParams.has('preview_theme_id'))u.searchParams.set('preview_theme_id',root.dataset.previewTheme); }
    return u.href;
  }
  const link = (route,html,cls='',extra='') => '<a data-cb-route="'+esc(route)+'" class="'+cls+'" href="'+esc(href(route))+'" '+extra+'>'+html+'</a>';
  const btn = (action,html,cls='cb-secondary',attrs='') => '<button type="button" class="'+cls+'" data-cb-do="'+action+'" '+attrs+'>'+html+'</button>';
  const chip = (value,s='') => '<span class="cb-chip '+s+'">'+esc(value)+'</span>';
  const sectionHd = (title,route='',label='') => '<div class="cb-section-head"><h2>'+esc(title)+'</h2>'+(label?link(route,esc(label)+icon('arrow'),'cb-textlink'):'')+'</div>';
  const bread = (parent,title) => '<div class="cb-crumb">'+link(parent,icon('back',15)+esc(title))+'</div>';
  const empty = (title,note,label='',route='',glyph='binder') => '<section class="cb-empty">'+icon(glyph,30)+'<h2>'+esc(title)+'</h2><p>'+esc(note)+'</p>'+(label?link(route,esc(label)+icon('arrow'),'cb-secondary'):'')+'</section>';
  const known = (array,id) => (array||[]).find(x=>String(x.id)===String(id));
  const context = {
    root:()=>root, state:()=>state, setState:next=>{state=next;}, busy:()=>working, setBusy:value=>{working=value;},
    esc, enc, link, btn, art, /* SITE */ frontScan, productCard, displayName, setLine, tierColor, languageName, condBadge, wrapper, cardViewer, money, plural, asset, artURL, icon, tierMarkup, cardBuyback, /* SITE */ shelfPrice, poolValue, bread, empty, packTitle, facts, loginForm, vaultStatusIcon,
    date:describeDate, shipmentStatus:p=>pages.parcelState(p), modal, dialog:()=>dialog, close:closeDialog, render, refresh, go:navigate, error:errorNote, requestId
  };
  const collectors = window.CardbitCollectors.create(context);/* SITE F8 */if (site()) window.CardbitStoreContext = context;
  const pages = window.CardbitCollectorPages.create({...context, skin, wrapper, plural, money, cardViewer, cardTile, sectionHd,
    shelf:shelfOrder, tierName, tierSymbol, compareTiers, cardBuyback, /* SITE */ shelfPrice, poolValue, option:(...args)=>option(...args), purchaseControl,
    welcomeAccount:()=>window.CardbitWelcome?.teaser('account') || ''});
  function accountLink() {
    const label = icon('user',18) + '<span>My Account</span>';
    if (isDemoShopper() || (account() && !root.hasAttribute('data-member-signed-in'))) return link('account',label,'cb-binder-link','aria-label="My Account"');
    const target = new URL(root.dataset.storeRoot || '/',location.origin);
    target.searchParams.set('view','account');
    if (root.dataset.previewTheme) target.searchParams.set('preview_theme_id',root.dataset.previewTheme);
    return '<a class="cb-binder-link" aria-label="My Account" href="' + esc(target.href) + '">' + label + '</a>';
  }
  function shelfOrder(){
    const ordered=(root.dataset.order||'grail,chase,cobalt,prism,collector,gold,ember,amethyst,bit').split(',').map(poolKey);
    return [...(state.packs||[])].sort((a,b)=>(ordered.includes(a.id)?ordered.indexOf(a.id):99)-(ordered.includes(b.id)?ordered.indexOf(b.id):99));
  }
  /* SITE */ function sparksPill(){const raw=site()?account()?.sparks:null;if(raw==null)return '';const n=window.CardbitRevealRewards?.shownSparks?.(raw)??raw;const v=number(n);return '<a class="cb-sparks-link" href="/sparks" aria-label="Sparks, Balance '+v+'"><img alt="" width="20" height="20" src="'+esc(asset('sparks.svg'))+'"><span data-sparks-balance>'+v+'</span></a>';}
  function header(route){
    const nav=(to,label)=>link(to,'<span class="cb-nav-icon cb-nav-'+to+'" aria-hidden="true"></span><span>'+label+'</span>','cb-navlink',route===to||route.startsWith(to+'/')?'aria-current="page"':'');
    const walletBalance=account()?.bits ?? walletBalanceLive ?? (/* SITE */ site() && state && !account() ? 0 : root.hasAttribute('data-member-signed-in') || isDemoShopper() ? null : 0);
    const shownBalance=walletBalance == null ? '—' : number(walletBalance);
    const wallet=link('cardbits','<span class="cb-buy-label">Buy Cardbits</span><span class="cb-balance">'+icon('bits',19)+'<span data-wallet-balance>'+shownBalance+'</span></span>',
      'cb-wallet-link','aria-label="Buy Cardbits'+(walletBalance == null ? '' : ', Balance '+shownBalance+' Cardbits')+'"');
    const skipHref=new URL(location.href);skipHref.hash='cb-stage';
    return '<a href="'+esc(skipHref.href)+'" data-cb-skip class="cb-skip">Skip to Content</a><header class="cb-header"><div class="cb-wrap cb-head">'+link('',window.CardbitBrand?.lockup(asset,esc) || '<span class="cb-lockup"><img class="cb-logo-exact" alt="" src="'+esc(asset('brand-lockup.webp'))+'"></span>','cb-brand','aria-label="Cardbit Home"')+'<nav aria-label="Shop" class="cb-nav">'+nav('packs','Packs')+/* SITE */(site() ? '<a class="cb-navlink" href="/pokedex"><span class="cb-nav-icon cb-nav-pokedex" aria-hidden="true"></span><span>Pokédex</span></a>' : nav('chase','Chase'))+/* SITE */(site() ? '<a class="cb-navlink" href="/trade"><span class="cb-nav-icon cb-nav-shop" aria-hidden="true"></span><span>Cards</span></a>' : nav('shop','Card Shop'))+nav('help','How It Works')+/* SITE */(site() ? '<a class="cb-navlink" href="/partners"><span class="cb-nav-icon cb-nav-partners" aria-hidden="true"></span><span>Partners</span></a>' : '')+/* SITE */(site() ? '<a class="cb-navlink cb-nav-passlink" href="/pass"><span class="cb-nav-icon cb-nav-pass" aria-hidden="true"></span><span>Pack Pass</span></a>' : '')+'</nav><nav aria-label="Account" class="cb-account">'+wallet+/* SITE */ sparksPill()+accountLink()+'</nav></div></header>';
  }
  function policyLink(label, newTab=false){
    const target=root.dataset.policyView;
    if (!target) return link('policies',esc(label),'cb-textlink');
    return '<a class="cb-textlink" href="'+esc(target)+'"'+(newTab?' target="_blank" rel="noopener"':'')+'>'+esc(label)+'</a>';
  }
  function footer(){
    const welcomeLink = window.CardbitWelcome ? link('welcome','Welcome Rewards') : '';
    return '<footer class="cb-footer"><div class="cb-wrap"><div class="cb-foot-main"><div><img alt="cardbit" width="135" height="27" src="'+esc(asset('brand-lockup.webp'))+'"><p>Hosted by Poke-Collect</p></div>'+/* SITE */(site() ? '<nav class="cb-foot-groups" aria-label="Footer"><div class="cb-foot-col"><h2 class="cb-foot-h">Shop</h2><a href="/packs">Browse Packs</a><a href="/chase">Chase</a><a href="/trade">Trade Market</a><a href="/ship-together">Ship Together</a><a href="/pass">Pack Pass</a><a href="/cardbits">Buy Cardbits</a><a href="/gift-cards">Gift Cards</a><a href="/help#hiw-sell-own">Sell Your Cards</a></div><div class="cb-foot-col"><h2 class="cb-foot-h">Rewards</h2><a href="/rewards">Rewards</a><a href="/sparks">Spark Shop</a><a href="/leaderboard">Leaderboard</a><a href="/bitbots">BitBots</a>'+welcomeLink+'</div><div class="cb-foot-col"><h2 class="cb-foot-h">Help &amp; Trust</h2><a href="/help">How It Works</a><a href="/verified-shuffle">Verified Shuffle</a><a href="/policies">Policies</a><a href="/account/limits">Limits &amp; Breaks</a><a href="/partners">Partners</a><a href="mailto:Support@cardbit.com">Contact Us</a></div></nav>' : '<nav aria-label="Footer">'+link('packs','Browse Packs')+link('chase','Chase')+link('ship-together','Ship Together')+link('shop','Card Shop')+link('help','How It Works')+/* SITE */(site() ? '<a href="/pass">Pack Pass</a>' : '')+welcomeLink+/* SITE */(site() ? '<a href="'+esc(root.dataset.policyView || '/policies')+'">Policies</a>' : policyLink('Policies'))+'<a href="mailto:Support@cardbit.com">Contact Us</a></nav>')+'</div><div class="cb-foot-end"><span>Cardbit, LLC · Madison, Alabama</span>'+/* SITE */(site() ? '<div class="cb-foot-socials"><a class="cb-foot-social" href="https://discord.gg/F9Z6jbgj4Y" target="_blank" rel="noopener" aria-label="Join Our Discord (opens in a new tab)"><svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18.2 18.2 0 0 0-5.6 0L8.6 3a19.5 19.5 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.7 19.7 0 0 0 6 3l1.3-2.1a12.8 12.8 0 0 1-2-1l.5-.4a14 14 0 0 0 12.2 0l.5.4a12.8 12.8 0 0 1-2 1l1.3 2.1a19.6 19.6 0 0 0 6-3c.5-5.2-.9-9.7-3.6-13.7ZM8 15.4c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.6 8 10.6s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg><span>Join Our Discord</span></a><a class="cb-foot-social cb-foot-facebook" href="https://www.facebook.com/cardbitshop" target="_blank" rel="noopener" aria-label="Follow Cardbit on Facebook (opens in a new tab)"><svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12Z"/></svg><span>Facebook</span></a><a class="cb-foot-social cb-foot-instagram" href="https://www.instagram.com/cardbitshop" target="_blank" rel="noopener" aria-label="Follow Cardbit on Instagram (opens in a new tab)"><svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".6" fill="currentColor"/></svg><span>Instagram</span></a><a class="cb-foot-social cb-foot-whatnot" href="/whatnot-bonus" aria-label="Whatnot Welcome Bonus: Get 2,000 Bonus Cardbits"><img class="cb-foot-logo" alt="" width="18" height="18" src="'+esc(asset('giveaway-whatnot.png'))+'"><span>Whatnot</span><b class="cb-foot-badge">+2,000 Cardbits</b></a></div>' : '')+'</div></div></footer>';
  }
  function displayTitle(value) {
    const minor = /^(?:a|an|the|and|as|at|but|by|for|from|in|into|nor|of|on|or|per|to|via|with|without)$/i;
    return String(value || '').trim().replace(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu,(word,index,line)=>{
      const first = index===0 || /[.!?]\s+$/.test(line.slice(0,index));
      if (!first && minor.test(word)) return word.toLowerCase();
      return word === 'cardbit' ? word : word.charAt(0).toUpperCase()+word.slice(1);
    });
  }

  function shelfTitle() {
    return displayTitle(root.dataset.shelfTitle) || 'Shop Packs';
  }

  function ownChases(pack, limit = 3) {
    if (!(pack.remaining > 0)) return [];
    const printings = new Map();
    for (const card of pack.cards || []) {
      if (!(card.remaining > 0)) continue;
      const key = window.CardbitCollectorRules.printingKey(card);
      const value = retailAmount(card);
      if (value == null) continue;
      // SITE (Dec 14 2026): a graded slab shares its printing key with the raw card, so each slab is its own entry and
      // a printing keeps its most valuable copy (the Grail Latios PSA 8 was hidden behind the raw Latios).
      const slot = card.kind === 'slab' ? 'slab:' + card.id : key, v = /* SITE */ poolValue(card) ?? value;
      if (printings.has(slot) && printings.get(slot).value >= v) continue;
      printings.set(slot, {card, key, value: v});
    }
    /* SITE (Trevor, Dec 23 2026: "Some of the packs aren't showing their real top chases in the top 3"): the top chases are
       the pack's highest-value cards, biggest first. Slabs and singles rank the same way, during a Slab Invasion too, and
       fan favorites only break a tie (they used to go ahead of bigger cards). LEGEND halves, BREAK and Energy cards (chase
       appeal 0) still wait until nothing else is left. */
    const appeal = x => Number.isFinite(x.card.appeal) ? x.card.appeal : 1;
    return [...printings.values()].sort((a,b) => (appeal(b) > 0) - (appeal(a) > 0) || b.value - a.value || appeal(b) - appeal(a) || a.key.localeCompare(b.key)).slice(0,limit);
  }
  /* SITE (Trevor, Dec 15 2026: "the top 3 chases of a pack cannot share the same card as another pack"): a card (same
     printing, any condition) headlines only one pack's top chases. When two packs would show it, the pack where it's the
     bigger hit for the price (card Cardbits / pack price) keeps it; the other pack shows its next chase. Every card stays
     in its pools and odds; only which cards are shown as top chases changes. */
  const CHASE_SLOTS = 3;
  let chaseClaims = null;
  /* SITE (Dec 28 2026): Monday Madness draws from every pack, so it sits outside this rule. Its own five are the box's real
     biggest hits (Gold held the 40,500 Umbreon ex, so the box led with a 10,697 card), and it never takes one off a pack.
     Friday Five the same (Dec 30 2026). */
  function sharedChases() {
    const all = state?.packs || [], packs = all.filter(p => p.id !== MADNESS && p.id !== 'friday-five');
    const sig = packs.map(p => p.id + ':' + p.remaining + ':' + (p.cards || []).length + ':' + p.priceBits).join('|');
    if (chaseClaims && chaseClaims.packs === all && chaseClaims.sig === sig) return chaseClaims.byPack;
    const lists = new Map(packs.map(p => [p.id, ownChases(p, Infinity)]));
    const ratio = (p, x) => x.value / Math.max(Number(p.priceBits) || 1, 1);
    /* SITE (Trevor, Dec 19 2026: "Wildcard isn't showing its mythic"): a shared-pool pack (Pixel, Sapphire, Crown) draws
       from other packs' pools, so it holds their chases too. When a shared-pool pack and a pack it draws from would both
       show the same card, the pack the card lives in keeps it; the shared-pool pack shows its next chase. */
    const byId = new Map(packs.map(p => [p.id, p]));
    const lendsTo = (a, b) => !!a && !!b && Array.isArray(b.blend?.sources) && b.blend.sources.includes(a.id);
    const homeFirst = (p, otherId) => { const o = byId.get(otherId); return Number(lendsTo(p, o)) - Number(lendsTo(o, p)); };
    /* SITE (Trevor, Dec 29 2026: Crown's Mythics and Legendaries "not displaying correctly, and it's because of the chase
       pack"): the pack where the card is the higher tier shows it, before the home rule above. Pikachu ex 132/106 is a
       Mythic in Crown and a Legendary in Chase, so Crown shows it and Chase shows its next chase. */
    const tierOf = x => ['Common','Uncommon','Rare','Epic','Legendary','Mythic'].indexOf(x.card.tier);
    const beats = (p, x, b) => (tierOf(x) - b.t || homeFirst(p, b.id) || ratio(p, x) - b.r || (p.id < b.id ? 1 : -1)) > 0;
    // Settle which pack shows each shared card: each pack shows its first CHASE_SLOTS cards that no other pack owns;
    // a card two packs would both show goes to one of them (beats); repeat until nothing changes.
    let owner = new Map(), shown = new Map();
    for (let pass = 0; pass < 12; pass++) {
      shown = new Map(packs.map(p => [p.id, lists.get(p.id).filter(x => !owner.has(x.key) || owner.get(x.key) === p.id).slice(0, CHASE_SLOTS)]));
      const best = new Map();
      for (const p of packs) for (const x of shown.get(p.id)) {
        const b = best.get(x.key);
        if (!b || beats(p, x, b)) best.set(x.key, {id: p.id, r: ratio(p, x), t: tierOf(x)});
      }
      const nextOwner = new Map([...owner].filter(([k, id]) => best.get(k)?.id === id || !best.has(k) && [...shown.get(id) || []].some(x => x.key === k)));
      for (const [k, b] of best) nextOwner.set(k, b.id);
      const same = nextOwner.size === owner.size && [...nextOwner].every(([k, id]) => owner.get(k) === id);
      owner = nextOwner;
      if (same) break;
    }
    const picked = new Map(packs.map(p => [p.id, lists.get(p.id).filter(x => !owner.has(x.key) || owner.get(x.key) === p.id).slice(0, CHASE_SLOTS)]));
    const byPack = new Map(packs.map(p => [p.id, {picked: picked.get(p.id), rest: lists.get(p.id).filter(x => !owner.has(x.key))}]));
    chaseClaims = {packs: all, sig, byPack};
    return byPack;
  }
  function chaseCards(pack, limit = 3) {
    const own = sharedChases().get(pack.id);
    if (!own) return ownChases(pack, limit);
    return [...own.picked, ...own.rest].slice(0, limit);
  }

  function shortName(card) {
    return cardName(card).replace(/\s*[-–]\s*#?\d+[A-Z]?\s*\/\s*\d+[A-Z]?\s*$/i, '').trim();
  }

  // Thumbnails about 50 px wide: a 200px TCGplayer copy instead of the 1000px one (Dec 14 2026 speed).
  // Small tiles: TCGplayer's 200 px size; Card Broker Unlimited copies (727 px, ~167 KB) through /api/card-image at 200 px (Dec 17 2026).
  function smallArt(src) {
    if (!src) return src;
    const s = String(src);
    if (/^https:\/\/(app|cardbit)\.cardbroker\.app\/card-image\/unlimited\/\d{1,10}\.jpg$/.test(s)) return '/api/card-image?w=200&u=' + encodeURIComponent(s);
    return s.replace(/(product-images\.tcgplayer\.com\/fit-in\/)1000x1000\//, '$1200x200/');
  }
  // Slab photos (~411 px wide) also come 220 px wide. src stays the full photo, so the browser takes the small one only where
  // the tile is small enough for that screen, and scanError falls back to the full one.
  function slabSizes(src, sizes) {
    const slab = /^(.*\/media\/slab\/[a-z0-9]+\/v\d+\/still)\.webp$/i.exec(String(src || ''));
    return slab ? ' srcset="'+esc(slab[1])+'-220.webp 220w, '+esc(src)+' 411w" sizes="'+sizes+'"' : '';
  }
  const CHASE_TILE = '(max-width:440px) 73px, (max-width:760px) 110px, 50px', FEED_TILE = '104px', REEL_TILE = '50px', BAR_ART = '58px', BAR_TILE = '42px';
  function miniature(card, sizes) {
    const original = artURL(card);
    const src = smallArt(safeImage(card.thumbnail) || original);
    const retry = original && original !== src ? ' data-scan-fallback="'+esc(original)+'"' : '';
    return '<span class="cb-mini-scan" aria-hidden="true">'+icon('single',17)+
      (src ? '<img alt="" loading="lazy" decoding="async"'+slabSizes(src, sizes)+retry+' src="'+esc(src)+'">' : '')+'</span>';
  }

  function cardBuyback(card, available = true) {
    const amount = card.buybackBits;
    if (!available) return {amount:null, label:'Buyback Unavailable'};
    if (card.canBuyback === false || amount === 0 || amount === null) return {amount:null, label:'No Buyback Offer'};
    if (Number.isSafeInteger(amount) && amount > 0) return {amount, label:money(amount)};
    return {amount:null, label:'Buyback Unavailable'};
  }

  /* SITE (Trevor, Dec 5 2026): a card still in a pack shows its Card Shop price (the Cardbits price the Singles shop
     charges for that exact card and condition), with the Sell Back offer as a second line. Cards you own (Vault) keep
     showing the Sell Back offer, since that is the number you act on there. */
  function shelfPrice(card) { const v = Number(card?.priceBits); return Number.isSafeInteger(v) && v > 0 ? v : null; }
  function poolValue(card) { return site() ? (shelfPrice(card) ?? cardBuyback(card).amount) : cardBuyback(card).amount; }
  const slabSeen = new Map(); // slab id -> card, for Slab Details from Top Chases / feeds
  // A slab is its own entry (never grouped with, or linked to, the raw card of the same printing).
  const entryKey = c => c && c.kind === 'slab' ? 'slab:' + c.id : window.CardbitCollectorRules.printingKey(c);
  function pullCardLink(card, key, pack, isChase, available = true) {
    const {amount, label:quote} = /* SITE */ isChase && site() && available && shelfPrice(card) ? {amount:shelfPrice(card), label:money(shelfPrice(card))} : cardBuyback(card, available);
    const hasOffer = amount !== null;
    const tier = window.CardbitOpening?.tierFor(card);
    const tierLabel = tier?.name || (typeof card.tier === 'string' ? card.tier.trim() : '');
    const color = /^#[\da-f]{6}$/i.test(tier?.color || '') ? tier.color : '';
    const meta = (/* SITE U11: pack first, tier only as the outline */ site() && !isChase ? [esc(packTitle(pack)), condBadge(card)] : [tierMarkup(card), condBadge(card), (isChase ? '<span class="cb-pull-num">'+esc(card.number || cardSet(card))+'</span>' : esc(packTitle(pack)))])
      .filter(Boolean).join('<span aria-hidden="true"> · </span>');
    const content = miniature(card, isChase ? CHASE_TILE : FEED_TILE)+'<span class="cb-pull-copy"><strong class="cb-pull-name">'+esc(shortName(card))+
      '</strong><span class="cb-pull-meta">'+meta+'</span></span><span class="cb-pull-quote">'+
      (hasOffer ? '<strong class="cb-pull-amount">'+esc(quote)+'</strong>' :
        '<span class="cb-offer-unavailable">'+esc(quote)+'</span>')+'</span>';
    const description = [cardName(card), isChase ? cardSet(card) : packTitle(pack), isChase ? card.printing : '', condShort(card) ? card.condition : '', tierLabel,
      quote].filter(Boolean).join(' · ');
    const attributes = 'aria-label="'+esc(description)+'"'+(color ? ' style="--cb-pull-tier:'+color+'"' : '');
    /* SITE Slab Invasion (Trevor, Dec 14 2026): slabs get the platinum slab border everywhere they're listed. */
    /* SITE (Trevor, Dec 14 2026: "When I click on a slab it takes me to the card and not the slab"): a slab shares its
       printing with the raw card, so its tap opens Slab Details (handleClick, data-cb-slab) and its link points at its pack. */
    if (card.kind === 'slab') { slabSeen.set(String(card.id), card); return link('chase/'+enc('slab:'+card.id),content,(isChase ? 'cb-chase-link'+(color?' cb-tier-glow':'') : 'cb-feed-card')+' cb-is-slab',attributes+' data-cb-slab="'+esc(card.id)+'"'); }
    return link('chase/'+enc(key),content,(isChase ? 'cb-chase-link'+(color?' cb-tier-glow':'') : 'cb-feed-card')+(isBigBox(card)?' cb-is-box':''),attributes);
  }

  /* SITE (Trevor, Dec 9 2026): "it needs to be clear that those boxes contain 5 packs or 5 cards". Multi-item packs carry a
     count badge on the shelf tile's pack art (top right; stock and Limited tags sit top left) ("5 Packs" / "5 Cards") and a line under the pack page title. One-item packs show none. */
  function countText(pack, long) {
    const n = Number(pack.cardsPerPack);
    if (!site() || !Number.isInteger(n) || n < 2) return '';
    if (pack.boosterOnly) return long ? n + ' Sealed Booster Packs In Every Box' : n + ' Packs Inside';
    if (pack.style === 'box') return long ? n + ' Items In Every Box' : n + ' Items Inside';
    return long ? n + ' Cards In Every Pack' : n + ' Cards Per Pack';
  }
  function countChip(pack) { const t = countText(pack); return t ? '<span class="cb-count-chip">'+esc(t)+'</span>' : ''; }
  /* SITE (Trevor, Dec 11 2026): "a little note that it's the best pack for Aura Seeker". Worked out from the live
     pools: the one-card or multi-card pack where the most cards (per card pulled) come from the spotlight set gets
     "Best Odds For Aura Seeker" + "1 In N Cards". It moves on its own if another pack overtakes it, and hides when
     no pack has at least 15% of its cards from the set. Boxes, Staff Test and sold-out packs don't count. */
  const SPOTLIGHT_SET = 'Aura Seeker', SPOTLIGHT_MIN = 0.15;
  function setSpotlight(pack) {
    if (!site() || !pack) return null;
    const match = c => c && (c.kind == null || c.kind === 'card') && String(cardSet(c)).toLowerCase().includes(SPOTLIGHT_SET.toLowerCase());
    let best = null;
    for (const p of state?.packs || []) {
      if (p.style === 'box' || p.boosterOnly || p.staffTest || !(Number(p.remaining) > 0) || !p.cards?.length) continue;
      const per = Math.max(1, Number(p.cardsPerPack) || 1);
      const share = p.cards.reduce((sum, c) => sum + (match(c) ? Number(c.chanceInPack) || 0 : 0), 0) / per;
      if (share > (best?.share || 0)) best = {id: p.id, share};
    }
    if (!best || best.id !== pack.id || best.share < SPOTLIGHT_MIN) return null;
    return {set: SPOTLIGHT_SET, oneIn: Math.max(1, Math.round(1 / best.share))};
  }
  function spotlightNote(pack, compact=false) {
    const s = setSpotlight(pack);
    if (!s) return '';
    /* Tile: a pill on the pack art (Trevor: under the name it pushed the Top Chases down). */
    /* Short so it fits on phones (Trevor, Dec 11 2026: "NEW Aura Seeker"); the pack page keeps the full Best Odds line. */
    if (compact) return '<span class="cb-spotlight cb-spotlight-tile" title="Best Odds For '+esc(s.set)+'"><b>NEW '+esc(s.set)+'</b></span>';
    return '<p class="cb-spotlight"><b>Best Odds For '+esc(s.set)+'</b><span> · 1 In '+number(s.oneIn)+' Cards</span></p>';
  }
  // EV hard stop (Dec 16 2026): a pack paused while restocks bring its pool back into range reads "Restocking", not "Sold Out".
  const RESTOCKING_NOTE = 'New Packs Are Being Added. Check Back in a Few Minutes.';
  function outWord(pack) { return pack && pack.restocking ? 'Restocking' : 'Sold Out'; }
  function packInfo(pack) {
    const name = packTitle(pack);
    const price = Number.isSafeInteger(pack.priceBits) && pack.priceBits > 0 ? wasPrice(pack)+money(pack.priceBits) : 'Price Pending';
    const chases = chaseCards(pack);
    const list = chases.length ? '<p class="cb-chase-heading">Top Chases</p><ul class="cb-chase-list">'+
      chases.map(({card,key}) => '<li>'+pullCardLink(card,key,pack,true)+'</li>').join('')+'</ul>' :
      '<p class="cb-chase-empty">'+(pack.restocking ? 'Back in a Few Minutes' : pack.remaining === 0 ? 'Sold Out' : 'Chases Unavailable')+'</p>';
    /* SITE */ if (site()) return '<div class="cb-edition-name cb-edition-buy">'+link('packs/'+enc(pack.id),'<div class="cb-tile-head"><h3>'+esc(name).replace(/ Edition$/,'<span class="cb-ed-word"> Edition</span>')/* SITE (Dec 15 2026): the 5-across desktop shelf shows "Mystery Box" */.replace(/^Booster (Mystery Box)$/,'<span class="cb-tile-pre">Booster </span>$1')+'</h3>'+icon('arrow',16)+'</div>','cb-edition-link')+tileBuy(pack,price)+'</div>'+list;
    return link('packs/'+enc(pack.id),'<div class="cb-tile-head"><h3>'+esc(name)+'</h3>'+icon('arrow',16)+'</div>'+
      '<span class="cb-tile-price">'+price+'</span>','cb-edition-name')+/* SITE */(site() ? '' : categoryTags(pack.id,true))+list;
  }

  /* SITE (Trevor, Dec 9 2026: "feature the box too in it's own section at the top of the page"): the Booster Mystery Box
     gets its own banner above the pack shelf on Home and Packs (and leaves the shelf grid). Shown only when the box is
     visible to this visitor (switched on, or Staff Test for test accounts), like any pack. */
  function featuredBox() {
    if (!site()) return null;
    return (state.packs || []).find(p => p.boosterOnly && p.style === 'box') || null;
  }
  /* SITE: Monday Madness (Trevor, Dec 27 2026: "Madness pack, only shows up on Monday"; "rename it Monday Madness", "explain what
     the box is better", then "make it cleaner and easier to understand"): while it's on sale it leads the shelf with its own
     full-width banner, on phones and computers. Three tags say what a box can hold, the same on the banner and the box page
     (Trevor, Dec 28 2026: 'just be like tags that say "Slabs - Sealed - Singles"'). On computers the banner is one low row. */
  const MADNESS = 'madness-box';
  /* SITE: Friday Five (Trevor, Dec 30 2026: "make it friday exclusive"): a normal five-card pack tile, first on the shelf, Fridays only. */
  const FRIDAY = 'friday-five';
  const madnessTags = '<ul class="cb-mad-tags" aria-label="What Can Be Inside"><li>Slabs</li><li>Sealed</li><li>Singles</li></ul>';
  const madnessBox = () => site() ? (state.packs || []).find(p => p.id === MADNESS) || null : null;
  const BOX_COPY = {
    [MADNESS]: {kicker:'Mystery Box', tags:madnessTags, /* phones: "5 Items" joins the tags, so the card is lower */ first:t => t.replace(/ In .*$/, ''), top:' Hits In The Box', short:t => t},
    '': {kicker:'Mystery Box', lead:'Five different booster packs, factory sealed. Keep them in your Vault, ship them home to open yourself, or sell them back.', top:'', short:t => t.replace(/ Booster Packs /, ' Packs ')}
  };
  function featureBox(pack = featuredBox()) {
    if (!pack) return '';
    const copy = BOX_COPY[pack.id] || BOX_COPY[''], titleId = 'cb-feature-box-title' + (pack.id === MADNESS ? '-madness' : '');
    /* SITE (Pack Sale look, Trevor Dec 13 2026: "doesn't look good"): on sale the banner keeps its layout. The kicker
       becomes the deal + time left, a "5% Off" sticker sits on the box, and the normal price is struck out beside Buy. */
    const sale = onSale(pack);
    const price = Number.isSafeInteger(pack.priceBits) && pack.priceBits > 0 ? money(pack.priceBits) : 'Price Pending';
    /* SITE (Trevor, Dec 13 2026: "add the top 5 packs to this section on mobile"): the five priciest different
       sealed packs still in the box, under the box on phones and under the copy on desktop. */
    const chases = chaseCards(pack, 5);
    const art = '<div class="cb-niche" style="--foil:'+skin(pack.id).hue+'"><span class="cb-niche-line"></span><span class="cb-shelf-wrapper">'+
      '<img alt="'+esc(packTitle(pack))+'" src="'+esc(wrapperThumb(pack))+'" srcset="'+esc(wrapperThumb(pack))+' 480w, '+esc(wrapper(pack))+' 842w" sizes="(min-width: 700px) 360px, 70vw" decoding="async"><i aria-hidden="true"></i>'+saleStickers(pack)+'</span>'+countChip(pack)+'</div>';
    return '<section class="cb-feature-box'+(sale ? ' cb-on-sale' : '')+(pack.id === MADNESS ? ' cb-feature-madness' : '')+(/* SITE Box Hunt glow (Trevor, Dec 15 2026) */ pack.boxHunt ? ' cb-hunt-glow' : '')+'" aria-labelledby="'+titleId+'" data-edition-info="'+esc(pack.id)+'">'+
      link('packs/'+enc(pack.id), art, 'cb-pack-art cb-feature-art', 'tabindex="-1" aria-hidden="true"')+
      '<div class="cb-feature-copy"><p class="cb-feature-kicker'+(sale ? ' cb-sale-kicker' : '')+'">'+(sale ? '<span class="cb-sale-dot" aria-hidden="true"></span><span>'+esc(saleDeal(pack))+' ·</span>'+saleLeft(pack) : esc(copy.kicker))+'</p>'+
      '<h2 id="'+titleId+'">'+link('packs/'+enc(pack.id), esc(packTitle(pack)), 'cb-feature-title')+'</h2>'+
      /* SITE (Trevor, Dec 13 2026: one line each on phones): phones show the shorter "5 Sealed Packs In Every Box". */
      '<p class="cb-count-line"><span class="cb-count-long">'+esc(countText(pack, true))+'</span><span class="cb-count-short" aria-hidden="true">'+esc(copy.short(countText(pack, true)))+'</span></p>'+
      (copy.tags ? copy.tags.replace('<li>', '<li class="cb-mad-n">'+esc(copy.first(countText(pack, true)))+'</li><li>') : '<p class="cb-feature-lead">'+esc(copy.lead)+'</p>')+
      '<div class="cb-feature-actions cb-edition-name">'+tileBuy(pack, price)+(sale ? '<s class="cb-feature-was"><span class="cb-sr-only">Normally </span>'+number(pack.listPriceBits)+'</s>' : '')+link('packs/'+enc(pack.id), '<span>View Box<span class="cb-feature-odds-word"> &amp; Odds</span></span>'+icon('arrow',15), 'cb-secondary')+'</div></div>'+
      /* SITE (Trevor, Dec 28 2026: "it needs to be condensed"): the hits sit beside the copy on computers, and keep their places while the box's items are still loading. */
      (!chases.length && pack.id === MADNESS && !(pack.cards || []).length && pack.remaining > 0 ? '<div class="cb-feature-top cb-feature-wait" aria-hidden="true"><p class="cb-chase-heading">Top <span class="cb-feature-n">5</span>'+copy.top+'</p><ul class="cb-chase-list cb-feature-chases">'+'<li><i></i></li>'.repeat(5)+'</ul></div>' : '')+
      (chases.length ? '<div class="cb-feature-top"><p class="cb-chase-heading" id="'+titleId+'-top">Top <span class="cb-feature-n">'+chases.length+'</span>'+(copy.top || (chases.some(({card}) => card.kind === 'sealed' && /\bbox\b/i.test(card.sealedType || '')) ? ' Hits' : ' Packs')+' In The Box')+'</p><ul class="cb-chase-list cb-feature-chases" aria-labelledby="'+titleId+'-top">'+chases.map(({card,key}) => '<li>'+pullCardLink(card,key,pack,true)+'</li>').join('')+'</ul></div>' : '')+'</section>';
  }
  /* SITE (Trevor, Dec 15 2026, Pixel Pack): on desktop the Mystery Box joins the pack rows as a normal pack card (two rows
     of 5); on phones it keeps its banner, which sits right under the first pack (Pixel leads the page). Both are drawn and
     CSS shows the right one (.cb-box-tile on desktop, the banner inside the shelf on phones). */
  const shelfPacks = () => shelfOrder();
  function shelfTiles(list) {
    const mad = madnessBox(), rest = mad ? list.filter(p => p !== mad) : list, tiles = rest.map(packTile);
    const fb = featureBox();
    if (fb) tiles.splice(rest[0] && rest[0] !== featuredBox() ? 1 : 0, 0, fb);
    return (mad ? featureBox(mad) : '')+tiles.join('');
  }
  /* SITE: the dark countdown (Trevor, Dec 28 2026: "a little ominous countdown timer", "it should pique your interest ... and look
     very ominous", then "move the timer to the banner area"). Before the first opening a shut box sits in the dark in the banner
     row above the packs: light leaks from under its lid, something looks out, and the time glows on its front. No words on it
     ("Just remove the text entirely"). The last hour, ten minutes and minute each get worse (data-stage). A knock shakes it.
     When the time is up it shakes until the store has the real box (state.packs); then the Monday Madness banner takes its place
     and the box joins the shelf, without a reload. state.lurk = {at}, from madnessTeaser on the server; null at any other time. */
  const lurkNow = () => window.CardbitEvents?.now?.() ?? Date.now();
  const lurkStage = ms => ms <= 0 ? 4 : ms <= 60000 ? 3 : ms <= 600000 ? 2 : ms <= 3600000 ? 1 : 0;
  const lurkDigits = ms => [Math.floor(ms/3600000), Math.floor(ms%3600000/60000), Math.floor(ms%60000/1000)].map(n => String(n).padStart(2,'0')).join('');
  function lurkBar() {
    const at = Date.parse(state?.lurk?.at || ''), ms = at - lurkNow();
    if (!site() || !Number.isFinite(at) || window.CardbitBarsPaused || (madnessBox() && ((ms <= 0 && madnessOnSale()) || madnessPreview()))) return '';
    const d = lurkDigits(Math.max(0, ms)), pic = (name, w, h, cls) => '<img class="'+cls+'" src="/site/img/lurk/'+name+'-v1.webp" alt="" width="'+w+'" height="'+h+'" decoding="async">';
    const hour = new Date(at).toLocaleTimeString('en-US', {hour:'numeric', minute:'2-digit', timeZone:'America/Chicago'}).replace(':00','')+' CT';
    const pair = (i, word) => '<span><b>'+d[i]+'</b><b>'+d[i+1]+'</b><small>'+word+'</small></span>';
    return '<section class="cb-lurk" data-lurk="'+at+'" data-stage="'+lurkStage(ms)+'" aria-label="Countdown to '+esc(hour)+'">'+
      '<div class="cb-lurk-scene" aria-hidden="true">'+pic('scene',1536,1024,'cb-lurk-room')+'<i class="cb-lurk-leak"></i><i class="cb-lurk-leak"></i>'+
        '<span class="cb-lurk-eyes">'+pic('eyes',364,48,'')+'</span>'+pic('lid',694,137,'cb-lurk-lid')+'</div><span class="cb-lurk-fog" aria-hidden="true"><i></i></span>'+
      '<button type="button" class="cb-lurk-knock" data-lurk-knock aria-label="Knock on the Box"></button>'+
      '<div class="cb-lurk-clock" role="timer" aria-label="Time Left">'+pair(0,'Hrs')+'<em aria-hidden="true">:</em>'+pair(2,'Min')+'<em aria-hidden="true">:</em>'+pair(4,'Sec')+'</div></section>';
  }
  let lurkTry = 0, lurkBusy = false;
  function lurkTick() {
    const el = root?.querySelector('.cb-lurk'); if (!el) return;
    if (window.CardbitBarsPaused) { el.remove(); return; } // Pause Bars staff switch
    const ms = Number(el.dataset.lurk) - lurkNow(), d = lurkDigits(Math.max(0, ms)), stage = String(lurkStage(ms));
    el.querySelectorAll('.cb-lurk-clock b').forEach((b,i) => { if (b.textContent !== d[i]) b.textContent = d[i]; });
    if (el.dataset.stage !== stage) el.dataset.stage = stage;
    if (ms > 0) return;
    if (madnessOnSale()) { lurkOut(el); return; }
    if (ms < -300000) { el.remove(); return; }
    /* The store puts the box on sale within about 25 seconds of the hour. Open pages ask at their own moment, not all at once. */
    if (!lurkTry) lurkTry = Date.now() + Math.max(0, 14000 + ms) + Math.random()*14000;
    if (Date.now() < lurkTry || lurkBusy || document.hidden || working || dialog) return;
    lurkBusy = true;
    window.CardbitStore.state().then(next => {
      if (working || dialog || !(next.packs || []).some(p => p.id === MADNESS && !p.staffTest)) return;
      state = next; const now = root?.querySelector('.cb-lurk'); if (now) lurkOut(now);
    }).catch(() => {}).finally(() => { lurkBusy = false; lurkTry = Date.now() + 9000 + Math.random()*9000; });
  }
  /* It got out: a flash, then the box's banner in the same place, and the box on the shelf (staff have it there already, as a test). */
  function lurkOut(el) {
    if (el.classList.contains('is-out')) return;
    el.classList.add('is-out');
    setTimeout(() => {
      const mad = madnessBox(), make = html => document.createRange().createContextualFragment(html).firstElementChild;
      const bar = mad && make(madnessBar()), tile = root?.querySelector('.cb-feature-madness'), shelf = root?.querySelector('.cb-shelf');
      if (mad && tile) tile.replaceWith(make(featureBox(mad))); else if (mad && shelf) shelf.prepend(make(featureBox(mad)));
      if (bar) { bar.classList.add('cb-lurk-freed'); el.replaceWith(bar); } else el.remove();
    }, 520);
  }
  /* SITE: the Monday Madness banner (Trevor, Dec 28 2026: "create a banner that goes live at 4pm CT for this"): in the banner row
     above the packs for as long as the box is on sale, every Monday. It comes and goes with the box itself (state.packs), so it
     can never show without it, and hides itself at midnight. Before the box opens, staff can look at it with ?banner=madness. */
  const madnessOnSale = () => { const p = madnessBox(); return !!p && !p.staffTest; };
  const madnessPreview = () => /[?&]banner=madness\b/.test(location.search);
  function madnessBar() {
    const p = madnessBox(); if (!p || window.CardbitBarsPaused || (p.staffTest && !madnessPreview())) return '';
    const to = p.limited?.until, ms = Date.parse(to || '') - lurkNow(), v = lurkDigits(Math.max(0, ms || 0));
    if (to && !(ms > 0)) return '';
    const unit = (i, word) => '<span class="cbi-u"><b>'+v.slice(i, i+2)+'</b><small>'+word+'</small></span>', href = 'packs/'+enc(p.id);
    return '<section class="cbi-madness cbi-bar" aria-label="Monday Madness">'+link(href, '<img alt="" src="'+esc(wrapperThumb(p))+'" width="480" height="536" decoding="async">', 'cbi-art', 'tabindex="-1" aria-hidden="true"')+
      '<div class="cbi-copy"><p class="cbi-kicker">'+(p.staffTest ? 'Staff Preview' : 'Live Now · Until Midnight CT')+'</p><h2>Monday <em>Madness</em></h2>'+madnessTags+'</div>'+
      '<div class="cbi-side">'+(to ? '<div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(to)+'">'+unit(0,'Hrs')+unit(2,'Min')+unit(4,'Sec')+'</div>' : '')+
      link(href, 'Open the Box'+icon('arrow',16), 'cb-primary cbi-go')+'</div></section>';
  }
  setInterval(lurkTick, 1000);
  document.addEventListener('click', event => {
    const el = event.target.closest?.('[data-lurk-knock]')?.closest('.cb-lurk'); if (!el) return;
    el.classList.remove('is-knocked'); void el.offsetWidth; el.classList.add('is-knocked');
    clearTimeout(el.lurkTimer); el.lurkTimer = setTimeout(() => el.classList.remove('is-knocked'), 1900);
  });
  /* Its eyes follow the pointer on computers. */
  document.addEventListener('pointermove', event => {
    const el = event.pointerType === 'mouse' && root?.querySelector('.cb-lurk'); if (!el) return;
    const r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return;
    el.style.setProperty('--look', Math.max(-1, Math.min(1, (event.clientX - r.left - r.width/2) / (r.width/2))).toFixed(2));
  }, {passive:true});

  function packTile(pack) {
    const art = '<div class="cb-niche" style="--foil:'+skin(pack.id).hue+'"><span class="cb-niche-line"></span>'+
      '<span class="cb-shelf-wrapper"><img alt="'+esc(packTitle(pack))+' foil wrapper" src="'+esc(wrapperThumb(pack))+'" loading="lazy" decoding="async"><i aria-hidden="true"></i>'+/* SITE (Dec 14 2026 Collector sale): pack cards show the approved round sale stickers on the wrapper instead of the pill row, so Top Chases stay level with the other cards. */saleStickers(pack)+'</span>'+countChip(pack)+/* SITE */spotlightNote(pack,true)+'</div>';
    return '<article class="cb-pack-tile'+(/* SITE */ pack === featuredBox() ? ' cb-box-tile'+(pack.boxHunt ? ' cb-hunt-glow' : '') : '')+'">'+link('packs/'+enc(pack.id),art,'cb-pack-art','tabindex="-1" aria-hidden="true"')+
      '<div class="cb-pack-info" data-edition-info="'+esc(pack.id)+'">'+packInfo(pack)+'</div></article>';
  }
  /* SITE: the price pill on each pack card is the Buy button, "Buy" + the Cardbits price, in cyan (Trevor, Dec 5
     2026), so the card doesn't grow. One tap with enough Cardbits buys and opens the pack (no confirm window); short
     on Cardbits it opens Buy & Open (1,000+ Cardbits) or Buy Cardbits (smaller packs). */
  function tileBuy(pack, price) {
    if (!(Number(pack.remaining) > 0)) return '<button type="button" class="cb-tile-price cb-tile-buy" disabled>'+outWord(pack)+'</button>';
    return '<button type="button" class="cb-tile-price cb-tile-buy" data-cb-do="review" data-action="open" data-id="'+esc(pack.id)+'" aria-label="'+esc('Buy '+packTitle(pack)+(Number(pack.priceBits) > 0 ? ' for '+Number(pack.priceBits).toLocaleString('en-US')+' Cardbits' : '')+(onSale(pack) ? ', on sale, normally '+Number(pack.listPriceBits).toLocaleString('en-US') : ''))+'"><span class="cb-tile-buy-word">Buy</span>'+price+'</button>';
  }

  /* SITE: Top Chases (Trevor, Dec 5 2026): the top chase still in each pack, with a quick buy right under it.
     Amounts are the same Cardbits Sell Back offers the pack tiles show (no retail values). Open runs the normal
     review; when the balance is short it becomes Buy & Open (pay the covering whole dollars, then the pack opens). */
  function topChases() {
    const items = shelfOrder().map(pack => ({pack, top: chaseCards(pack)[0]})).filter(x => x.top);
    if (!items.length) return '';
    const acct = account(), bal = Number(acct?.bits);
    const cover = n => window.CardbitSiteAuth?.coverFor ? window.CardbitSiteAuth.coverFor(n) : Math.max(1000, Math.ceil(n / 100) * 100);
    return '<section class="cbtc" aria-labelledby="cbtc-title"><div class="cbtc-head"><h2 id="cbtc-title">Top Chases</h2><p>The Biggest Hit Still in Each Pack.</p></div><ul class="cbtc-list">'+
      items.map(({pack, top}) => {
        const card = top.card, src = safeImage(card.thumbnail) || artURL(card);
        const tier = window.CardbitOpening?.tierFor(card), color = /^#[\da-f]{6}$/i.test(tier?.color || '') ? tier.color : '';
        const offer = /* SITE */ poolValue(card);
        const price = Number(pack.priceBits) || 0;
        const short = acct && Number.isFinite(bal) && price > bal ? price - bal : 0;
        const label = short ? 'Buy & Open · $'+(cover(short) / 100).toLocaleString('en-US') : 'Open'+(price ? ' · '+money(price) : '');
        const slab = card.kind === 'slab'; if (slab) slabSeen.set(String(card.id), card);
        return '<li class="cbtc-item"'+(color ? ' style="--cbtc-tier:'+color+'"' : '')+'>'+
          link(slab ? 'chase/'+enc('slab:'+card.id) : 'chase/'+enc(top.key), '<span class="cbtc-art">'+(src ? '<img alt="" loading="lazy" decoding="async" src="'+esc(src)+'">' : icon('single',28))+'</span>'+
            '<span class="cbtc-copy"><em>'+esc(packTitle(pack))+'</em><strong>'+esc(shortName(card))+'</strong><span class="cbtc-meta">'+tierMarkup(card)+'</span>'+
            (offer ? '<span class="cbtc-offer">'+money(offer)+'</span>' : '')+'</span>', 'cbtc-card', 'aria-label="'+esc([cardName(card), packTitle(pack), tier?.name || ''].filter(Boolean).join(' · '))+'"'+(slab ? ' data-cb-slab="'+esc(card.id)+'"' : ''))+
          '<div class="cbtc-buy"><button type="button" class="cb-primary" data-cb-do="review" data-action="open" data-id="'+esc(pack.id)+'">'+esc(label)+'</button>'+
          '<button type="button" class="cb-secondary" data-cb-buy-cardbits>Buy Cardbits</button></div></li>';
      }).join('')+'</ul></section>';
  }

  function pullFeed() {
    if (!site() && (root.dataset.mode !== 'demo' || !(inBrowser() || isDemoShopper()))) return '';
    return '<section class="cb-pull-feed" aria-labelledby="cb-feed-title"><div class="cb-feed-heading">'+
      '<h2 id="cb-feed-title">'+(/* SITE */ site() ? 'Live Pulls' : 'Just Pulled')+'</h2>'+
      '<button type="button" class="cb-feed-control" data-feed-toggle aria-label="Pause Just Pulled">'+icon('pause',15)+'</button></div>'+
      /* SITE */(site() ? '' : '<div class="cbf-ticker" data-pull-ticker hidden><span class="cbf-ticker-live" data-ticker-label>Live</span><div class="cbf-ticker-track" data-ticker-track aria-live="polite"></div></div>')+
      '<ul class="cb-feed-items" data-feed-items aria-live="off"></ul></section>';
  }

  // Booster holds five cards, so Just Pulled shows only its Uncommon or higher pulls.
  const feedFloor = {prism:'Uncommon'};
  const tierRanks = ['Common','Uncommon','Rare','Epic','Legendary','Mythic'];
  function feedEligible(pack, card) {
    const floor = feedFloor[poolKey(pack.id)];
    if (!floor) return true;
    const tier = String(window.CardbitOpening?.tierFor(card)?.name || card.tier || '').trim().toLowerCase();
    const rank = tierRanks.findIndex(name => name.toLowerCase() === tier);
    return rank >= tierRanks.indexOf(floor);
  }

  // Live ticker: newest real pulls from /apps/packs/api/recent. Unopened packs never appear there.
  // Without a live feed (local preview), it cycles the sample cards and says Demo.
  const tickerTierColor = {uncommon:'#62e987', rare:'#538fff', epic:'#b47aff', legendary:'#ffb65c', master:'#ffb65c', mythic:'#ff2bd6'};
  function timeAgo(iso) {
    const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (!Number.isFinite(s)) return '';
    if (s < 60) return 'Just Now';
    if (s < 3600) return Math.floor(s/60) + 'm Ago';
    if (s < 86400) return Math.floor(s/3600) + 'h Ago';
    return Math.floor(s/86400) + 'd Ago';
  }
  function mountTicker(signal) {
    const box = root.querySelector('[data-pull-ticker]');
    if (!box) return;
    const track = box.querySelector('[data-ticker-track]'), tag = box.querySelector('[data-ticker-label]');
    const hosted = Boolean((root.dataset.previewTheme || root.dataset.memberPath) && /^https?:$/.test(location.protocol));
    let items = [], at = 0, seen = new Set(), first = true, demo = false;
    function show() {
      if (!items.length) items = sample();
      if (!items.length) { box.hidden = true; return; }
      box.hidden = false;
      const p = items[at % items.length]; at++;
      const tier = String(p.tier || '');
      const row = document.createElement('span');
      row.className = 'cbf-ticker-item';
      row.style.setProperty('--cbf-glow', tickerTierColor[tier.toLowerCase()] || '#d7deed');
      row.innerHTML = '<span class="cbf-ticker-tier">' + esc(tier) + '</span><span>' + esc(p.card) + '</span><span class="cbf-ticker-when">· ' +
        esc(p.packId ? packTitle({id:p.packId}) : String(p.pack || '').replace(/\s+Test Series(?:\s+\d+)?$/i,'')) + (p.pulledAt ? ' · ' + esc(timeAgo(p.pulledAt)) : '') + '</span>';
      track.replaceChildren(row);
    }
    function sample() {
      const out = [];
      for (const pack of state.packs || []) for (const card of pack.cards || []) {
        if (!feedEligible(pack, card)) continue;
        const tier = window.CardbitOpening?.tierFor(card)?.name || card.tier;
        if (tier) out.push({card:card.name || card.title, tier, packId:pack.id});
      }
      return out.sort(() => Math.random() - .5).slice(0, 12);
    }
    async function read() {
      if (signal.aborted || document.hidden) return;
      if (!hosted) { if (!items.length) { items = sample(); demo = true; } }
      else try {
        const res = await fetch('/apps/packs/api/recent?limit=12', {headers:{Accept:'application/json'}, credentials:'same-origin', cache:'no-store', signal});
        if (!res.ok) throw Error('Recent pulls unavailable');
        const data = await res.json();
        const pulls = (Array.isArray(data?.pulls) ? data.pulls : []).map(p => ({...p, packId:nativeEdition(p.productId)}))
          .filter(p => typeof p.card === 'string' && feedEligible({id:p.packId}, {tier:p.tier}));
        if (pulls.length) {
          const fresh = pulls.filter(p => !seen.has(p.id));
          pulls.forEach(p => seen.add(p.id));
          items = pulls; demo = false;
          if (!first && fresh.length) {
            at = 0;
            const big = fresh.find(p => p.topTier || /legendary|master/i.test(p.tier));
            if (big) { const r = box.getBoundingClientRect(); window.CardbitFlair?.confetti(tickerTierColor[String(big.tier).toLowerCase()] || '#ffb65c', {x:r.left + r.width/2, y:r.top}); }
          }
        } else if (!items.length) { items = sample(); demo = true; }
      } catch { if (signal.aborted) return; if (!items.length) { items = sample(); demo = true; } }
      first = false;
      tag.textContent = 'Live';
      if (!track.firstChild) show();
    }
    read();
    const poll = setInterval(read, 30000), spin = setInterval(() => { if (!document.hidden) show(); }, 4500);
    signal.addEventListener('abort', () => { clearInterval(poll); clearInterval(spin); }, {once:true});
  }

  function mountSampleFeed(feed, signal) {
    if (!feed) return () => {};
    const toggle = root.querySelector('[data-feed-toggle]');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let source = new Map(), visible = [], previousMarkup = null;
    let paused = motion.matches, hover = false, available = true;
    /* SITE */ let live = null, liveEmpty = false;

    function draw() {
      /* SITE */ if (live) return drawLive();
      /* SITE (Trevor, Dec 14 2026: a fresh visit showed Gold's Togepi Mythic as "just pulled" when nobody had pulled it):
         Live Pulls never shows pool cards. Until real pulls load it shows empty placeholder tiles (no card, no name),
         or "No Pulls Yet" when the server answers with none. Pool cards in this row read as real pulls. */
      if (site()) {
        const markup = liveEmpty
          ? '<li class="cb-feed-empty">No Pulls Yet. Open a Pack and Be the First.</li>'
          : Array.from({length:5},()=>'<li class="cb-feed-skel" aria-hidden="true"><span></span></li>').join('');
        if (markup === previousMarkup) return;
        feed.innerHTML = markup; previousMarkup = markup;
        feed.setAttribute('aria-busy', String(!liveEmpty));
        return;
      }
      const markup = visible.map(ref => {
        const {card, key, pack} = source.get(ref);
        return '<li data-feed-ref="'+esc(ref)+'">'+pullCardLink(card,key,pack,false,available)+'</li>';
      }).join('') || '<li class="cb-feed-empty">No featured cards available.</li>';
      if (markup === previousMarkup) return;
      const focused = feed.contains(document.activeElement) ? document.activeElement.closest('[data-feed-ref]')?.dataset.feedRef : null;
      const scroll = feed.scrollLeft;
      feed.innerHTML = markup;
      feed.scrollLeft = scroll;
      if (focused) {
        const same = [...feed.children].find(row => row.dataset.feedRef === focused);
        (same?.querySelector('a') || feed.querySelector('a'))?.focus({preventScroll:true});
      }
      previousMarkup = markup;
    }

    function nextPull() {
      const showing = new Set(visible.map(ref => source.get(ref).key));
      const choices = [...source.values()].filter(entry => !showing.has(entry.key));
      if (!choices.length) return;
      const quoted = choices.filter(({card}) => cardBuyback(card).amount !== null);
      const candidates = quoted.length ? quoted : choices;
      const chosen = candidates[Math.floor(Math.random()*candidates.length)];
      visible = [chosen.ref, ...visible].slice(0,5);
    }

    function syncControl() {
      toggle.innerHTML = icon(paused?'play':'pause',15);
      toggle.setAttribute('aria-label',(paused?'Play':'Pause')+(/* SITE */ site() ? ' Live Pulls' : ' Just Pulled'));
      toggle.title = toggle.getAttribute('aria-label');
    }

    function update(packs) {
      available = Array.isArray(packs);
      if (available) {
        source = new Map();
        const printings = new Set();
        for (const pack of packs) for (const card of pack.cards || []) {
          if (!feedEligible(pack, card)) continue;
          const key = entryKey(card);
          const ref = pack.id+'/'+key;
          if (!source.has(ref)) source.set(ref,{card,key,pack,ref});
          printings.add(key);
        }
        visible = visible.filter(ref => source.has(ref));
        const count = Math.min(5,printings.size);
        while (visible.length < count) nextPull();
        toggle.hidden = live ? true : printings.size <= 5;
      }
      draw();
    }

    /* SITE: Live Pulls. Real revealed pulls from /api/recent only; until they load the row shows empty placeholders
       (Dec 14 2026; it used to cycle pool cards, which looked like real pulls). Booster Edition commons never show (feedEligible). */
    function livePullLink(p){
      const pack=(state.packs||[]).find(x=>x.id===p.packId);
      const match=pack&&(pack.cards||[]).find(c=>cardName(c)===p.name&&String(c.number||'')===String(p.number||''));
      const route=match?'chase/'+enc(window.CardbitCollectorRules.printingKey(match)):'packs/'+enc(p.packId);
      const tier=typeof p.tier==='string'?p.tier:'';
      const color=window.CardbitOpening?.tierFor?.({tier})?.color;
      const when=timeAgo(p.at);
      const meta=[/* SITE */ esc(packTitle({id:p.packId})),condBadge(p)].filter(Boolean).join('<span aria-hidden="true"> · </span>');
      return link(route,miniature({image:p.image,name:p.name}, FEED_TILE)+'<span class="cb-pull-copy"><strong class="cb-pull-name">'+esc(shortName({name:p.name}))+
        '</strong><span class="cb-pull-meta">'+meta+'</span></span><span class="cb-pull-quote">'+(Number(p.value)>0?'<strong class="cb-pull-amount">'+esc(Math.round(Number(p.value)).toLocaleString('en-US'))+' Cardbits</strong><br>':'')+'<span class="cb-offer-unavailable">'+esc(when)+'</span></span>',
        'cb-feed-card','aria-label="'+esc([p.name,p.set,condShort(p)?p.condition:'',tier,Number(p.value)>0?Math.round(Number(p.value)).toLocaleString('en-US')+' Cardbits':'',when].filter(Boolean).join(' · '))+'"'+(/^#[\da-f]{6}$/i.test(color||'')?' style="--cb-pull-tier:'+color+'"':''));
    }
    function drawLive(){
      /* SITE (Trevor, Dec 11 2026: smaller Live Pulls that shows more cards): up to 12 of the newest pulls (the read asks for 12). */
      const rows=live.slice(0,site()?12:5);
      const markup=rows.map(p=>'<li data-feed-ref="'+esc(p.id)+'">'+livePullLink(p)+'</li>').join('');
      if(markup===previousMarkup)return;
      previousMarkup=markup;
      /* SITE (Trevor, Dec 12 2026: cards blinked out for a frame): every read used to rebuild the whole row, so each card
         picture was thrown away and decoded again (a blank frame) and every shine restarted together. Rows already on
         screen now stay put: only their "4m Ago" text is updated, new pulls are slotted in and old ones removed. */
      const old=new Map([...feed.children].filter(li=>li.dataset.feedRef).map(li=>[li.dataset.feedRef,li]));
      if(!old.size){feed.innerHTML=markup;[...feed.children].forEach((li,i)=>{if(rows[i])li.dataset.feedHtml=livePullLink(rows[i]);});return;}
      const stable=h=>h.replace(/<span class="cb-offer-unavailable">[^<]*<\/span>/,'').replace(/ aria-label="[^"]*"/,'');
      const want=rows.map(p=>{
        const html=livePullLink(p),li=old.get(p.id);
        if(li&&li.dataset.feedHtml&&stable(li.dataset.feedHtml)===stable(html)){
          const t=document.createElement('template');t.innerHTML=html;
          const fresh=t.content.firstElementChild,a=li.querySelector('.cb-feed-card');
          const when=fresh?.querySelector('.cb-offer-unavailable')?.textContent,label=fresh?.getAttribute('aria-label');
          const w=a?.querySelector('.cb-offer-unavailable');
          if(w&&when!=null&&w.textContent!==when)w.textContent=when;
          if(a&&label!=null&&a.getAttribute('aria-label')!==label)a.setAttribute('aria-label',label);
          li.dataset.feedHtml=html;old.delete(p.id);return li;
        }
        const t=document.createElement('template');t.innerHTML='<li data-feed-ref="'+esc(p.id)+'">'+html+'</li>';
        const n=t.content.firstElementChild;n.dataset.feedHtml=html;return n;
      });
      old.forEach(li=>li.remove());
      [...feed.children].forEach(li=>{if(!want.includes(li))li.remove();});
      want.forEach((li,i)=>{if(feed.children[i]!==li)feed.insertBefore(li,feed.children[i]||null);});
    }
    if(site()){
      const title=root.querySelector('#cb-feed-title');
      if(title)title.textContent='Live Pulls';
      /* A failed read (deploy restart, slow moment) retries in 3 s, then 6, 12 and 24 s, until real pulls load;
         after that the regular 30 s poll takes over and a failed poll keeps the pulls already on screen. */
      let retry=0,retryWait=3000;
      const again=()=>{if(live||signal.aborted)return;clearTimeout(retry);retry=setTimeout(readLive,retryWait);retryWait=Math.min(retryWait*2,24000);};
      const readLive=async()=>{
        if(signal.aborted||document.hidden)return;
        try{
          const res=await fetch(window.CardbitSite.api('recent?limit=12&hits=1'),{headers:{Accept:'application/json'},credentials:'same-origin',signal});
          if(!res.ok)return again();
          const data=await res.json();
          const pulls=(Array.isArray(data?.pulls)?data.pulls:[]).filter(p=>p&&typeof p.id==='string'&&typeof p.name==='string'&&feedEligible({id:p.packId},{tier:p.tier}));
          if(!pulls.length){if(!live&&Array.isArray(data?.pulls)){liveEmpty=true;draw();}return;}
          clearTimeout(retry);
          live=pulls;liveEmpty=false;feed.removeAttribute('aria-busy');
          /* Collector badges for the same rows (cardbit-site-live-pulls.js), so names never wait on a second read. */
          try{window.dispatchEvent(new CustomEvent('cardbit:live-pulls',{detail:pulls}));}catch{}
          toggle.hidden=true;previousMarkup=null;draw();
        }catch{again();}
      };
      readLive();
      const livePoll=setInterval(readLive,30000);
      signal.addEventListener('abort',()=>{clearInterval(livePoll);clearTimeout(retry);},{once:true});
    }
    toggle.addEventListener('click',()=>{paused=!paused;syncControl();},{signal});
    motion.addEventListener('change',event=>{if(event.matches){paused=true;syncControl();}},{signal});
    feed.addEventListener('pointerenter',event=>{hover=event.pointerType==='mouse';},{signal});
    feed.addEventListener('pointerleave',()=>{hover=false;},{signal});
    const timer = setInterval(()=>{
      if (/* SITE: real pulls only */ site() || !available || paused || hover || document.hidden || feed.contains(document.activeElement) || feed.scrollLeft > 1) return;
      nextPull();draw();
    },8000);
    signal.addEventListener('abort',()=>clearInterval(timer),{once:true});
    syncControl();
    update(state.packs || []);
    return update;
  }

  function mountShelf() {
    const controller = new AbortController();
    const signal = controller.signal;
    /* Read each time: Monday Madness can take its place on an open page when it opens (Dec 28 2026). */
    const panels = () => [...root.querySelectorAll('[data-edition-info]')];
    const signatures = new Map();
    const updateFeed = mountSampleFeed(root.querySelector('[data-feed-items]'),signal);
    mountTicker(signal);
    mountHero(signal);
    /* SITE */ if (site()) mountReel(signal);
    function signature(pack) {
      return JSON.stringify([pack.priceBits, pack.remaining === 0, chaseCards(pack, /* SITE */ pack === featuredBox() || pack.id === MADNESS ? 5 : 3).map(({key,value,card}) => [key,value,card.tier,cardBuyback(card).label])]);
    }
    /* SITE: the box has two panels now (banner + shelf card), so each kind keeps its own signature. */
    const sigKey = panel => panel.dataset.editionInfo + (panel.classList.contains('cb-feature-box') ? ':banner' : '');
    for (const pack of state.packs || []) { signatures.set(pack.id, signature(pack)); signatures.set(pack.id+':banner', signature(pack)); }
    async function read() {
      if (working || dialog || signal.aborted) return;
      try {
        const next = await window.CardbitStore.state();
        if (working || dialog || signal.aborted) return;
        state = next;
        updateFeed(next.packs || []);
        /* SITE */ if (site()) refreshReel();
        for (const panel of panels()) {
          const pack = known(next.packs, panel.dataset.editionInfo);
          const key = pack ? signature(pack) : null;
          if (signatures.get(sigKey(panel)) === key) continue;
          signatures.set(sigKey(panel),key);
          const focused = panel.contains(document.activeElement) ? document.activeElement.dataset.cbRoute : null;
          /* SITE (Dec 13 2026): the featured box banner redraws as a banner (its own layout + Top 5 Packs), never as a shelf tile. */
          if (panel.classList.contains('cb-feature-box')) {
            if (!pack && panel.classList.contains('cb-feature-madness')) { panel.remove(); continue; } // its Monday is over
            const fb = pack && (pack === featuredBox() || pack.id === MADNESS) ? document.createRange().createContextualFragment(featureBox(pack)) : null;
            const top = panel.querySelector('.cb-feature-top'), fresh = fb?.querySelector('.cb-feature-top');
            if (fresh && top) top.replaceWith(fresh); else if (fresh) panel.append(fresh); else top?.remove();
            const buy = panel.querySelector('.cb-feature-actions'), freshBuy = fb?.querySelector('.cb-feature-actions');
            if (buy && freshBuy) buy.replaceWith(freshBuy);
            if (focused) ([...panel.querySelectorAll('a,button')].find(a => a.dataset.cbRoute === focused) || null)?.focus({preventScroll:true});
            continue;
          }
          panel.innerHTML = pack ? packInfo(pack) : '<p class="cb-chase-empty">Edition Unavailable</p>';
          if (focused) ([...panel.querySelectorAll('a')].find(a => a.dataset.cbRoute === focused) || panel.querySelector('a'))?.focus({preventScroll:true});
        }
      } catch {
        if (signal.aborted) return;
        updateFeed(null);
        for (const panel of panels()) {
          /* SITE */ if (panel.classList.contains('cb-feature-box')) { panel.querySelector('.cb-feature-top')?.remove(); continue; }
          panel.querySelector('.cb-chase-list')?.remove();
          const heading=panel.querySelector('.cb-chase-heading');
          if (heading) heading.textContent='Chases Unavailable';
        }
        signatures.clear();
      }
    }
    watchPoolPage(read,signal);
    return () => controller.abort();
  }


  function cardTile(c,route,meta,tail='',eager=false){
    /* SITE */ if (site()) return productCard(c,{route,tier:!route.startsWith('vault/'),value:Number.isFinite(c.buybackBits)&&c.buybackBits>0?c.buybackBits:null,tail,tailTop:route.startsWith('vault/'),eager});
    return link(route,art(c,eager)+'<div class="cb-card-title"><h3>'+esc(cardName(c))+'</h3></div>'+(route.startsWith('vault/')?'':tierMarkup(c))+condBadge(c)+'<small>'+esc(meta||cardSet(c))+'</small>'+(tail?'<div class="cb-card-tail">'+tail+'</div>':''),'cb-card-tile');
  }
  /* SITE */ // Product cards (Trevor, Nov 30 2026): one card design everywhere a card shows on cardbit.com (pack pools,
  // Vault, Chase, Card Shop, demo results). Picture, then Cardbits value (+ pull odds in pools), name, one set line,
  // and the tier where tiers belong (pools and pulls). A tier outlines the whole card in that tier's color.
  var LANGUAGE = {en:'English',ja:'Japanese',jp:'Japanese'};
  function languageName(c) { return LANGUAGE[String(c.language||'').toLowerCase()] || c.language || ''; }
  function displayName(c) {
    // Catalog names repeat the card number ("Mega Golurk ex - 047/103"); the set line already shows it.
    const name = cardName(c), num = String(c.number || '').split('/')[0].trim();
    if (!num) return name;
    const safe = num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const out = name.replace(new RegExp('\\s+[-\u2013]\\s+#?' + safe + '(?:/[A-Za-z0-9-]+)?(?=\\s*(?:\\(|$))'), '').trim();
    return out || name;
  }
  function setLine(c, lang = true) {
    /* SITE (Dec 6 2026): sealed product shows its type; a slab adds its cert number. */
    if (c.kind === 'sealed') return [c.sealedType, cardSet(c), lang && languageName(c) && languageName(c) !== 'English' ? languageName(c) : ''].filter(Boolean).join(' · ');
    if (c.kind === 'slab' && c.certNumber) return [cardSet(c), c.number ? String(c.number).replace(/^#/, '') : '', 'Cert ' + c.certNumber].filter(Boolean).join(' · ');
    return [cardSet(c), c.number ? String(c.number).replace(/^#/, '') : '', c.printing,
      lang && languageName(c) && languageName(c) !== 'English' ? languageName(c) : ''].filter(Boolean).join(' · ');
  }
  function tierColor(name) {
    const color = window.CardbitOpening?.tierFor?.({tier:name})?.color || window.CardbitLatchScene?.tiers?.[name]?.color || '';
    return /^#[\da-f]{6}$/i.test(color) ? color : '';
  }
  function productCard(c, o = {}) {
    const tier = o.tier ? tierName(c) : '';
    const color = tier ? tierColor(tier) : '';
    const amount = o.value !== undefined ? o.value : cardBuyback(c).amount;
    const value = '<span class="cb-pcard-value' + (amount == null ? ' is-off' : '') + '">' + (amount == null ? esc(o.valueNote || 'No Offer Right Now') : money(amount)) + '</span>';
    const odds = o.odds ? '<span class="cb-pcard-odds"><span class="cb-sr">Pull Odds </span>' + o.odds + '</span>' : '';
    /* SITE: Sell Back line under a pool card's Card Shop price (Dec 5 2026). */
    const sell = Number.isSafeInteger(o.sellBack) && o.sellBack > 0 && o.sellBack !== amount ? '<small class="cb-pcard-sell">Sell Back ' + number(o.sellBack) + '</small>' : '';
    const body = '<span class="cb-pcard-art">' + frontScan(c, !!o.eager) + condBadge(c) + '</span><span class="cb-pcard-body">' +
      '<span class="cb-pcard-top">' + value + odds + sell + (o.tailTop && o.tail ? '<span class="cb-pcard-status">' + o.tail + '</span>' : '') + '</span><h3 class="cb-pcard-name">' + esc(displayName(c)) + '</h3>' +
      '<small class="cb-pcard-meta">' + esc(setLine(c)) + '</small>' + (tier ? '<span class="cb-pcard-tier">' + tierMarkup(c) + '</span>' : '') +
      (o.tail && !o.tailTop ? '<span class="cb-pcard-tail">' + o.tail + '</span>' : '') + '</span>';
    const cls = 'cb-card-tile cb-pcard' + (color ? ' has-tier' : '') + (o.cls ? ' ' + o.cls : '');
    const attrs = (color ? ' style="--pc-tier:' + color + '"' : '') + (tier ? ' data-tier="' + esc(tier) + '"' : '') + (o.attrs ? ' ' + o.attrs : '');
    return o.route ? link(o.route, body, cls, attrs.trim()) : '<article class="' + cls + '"' + attrs + '>' + body + '</article>';
  }
  // A pool card opens its printing's card page; remember the pack so that page's back link returns there.
  const printingRoute = c => 'chase/' + enc(c && c.kind === 'slab' ? 'slab:' + c.id : window.CardbitCollectorRules.printingKey(c));
  function rememberCardOrigin(event) {
    const a = event.target.closest?.('a[data-card-from]');
    if (!a) return;
    try { sessionStorage.setItem('cardbit:card-from', JSON.stringify({route:a.dataset.cbRoute, from:a.dataset.cardFrom, label:a.dataset.cardFromLabel || ''})); } catch {}
  }
  document.addEventListener('click', rememberCardOrigin, true);
  /* SITE (Trevor, Dec 21 2026: "Clicking on a slab on mobile takes a very long time to load the 360 spin"): phones play
     the light copy of the turntable (spin.lite, ~4x smaller), and a page redraw keeps the turning slab that is already
     loading instead of starting its video over. */
  const phone = () => window.matchMedia('(max-width: 760px)').matches || /iP(hone|od)/.test(navigator.userAgent);
  const slabVideo = box => box?.querySelector('.cb-slab-pane.is-spin video');
  function keepSlabSpin(old) {
    const was=slabVideo(old), now=was && [...root.querySelectorAll('[data-slab-spin]')].find(b=>slabVideo(b)?.getAttribute('src')===was.getAttribute('src'));
    if (!now) return;
    for (const part of ['.cb-slab-panes','.cb-slab-tabs']) now.querySelector(part).replaceWith(old.querySelector(part));
    now.dataset.view=old.dataset.view;
    if (now.dataset.view==='spin') { was.loop=true; try { was.playbackRate=1; } catch {} was.play()?.catch?.(()=>{}); }
  }
  function cardViewer(card, extraControl='', spin=false) {
    /* SITE: a rendered slab's 360° turntable plays on the Vault copy page (Trevor, Dec 8 2026); other pages show the
       render's front and back stills. Hovering turns it back to the front. Reduce Motion shows the stills. */
    /* SITE (Dec 8 2026 later): Vault page = 360° / Front / Back switch; the slab fills the picture area; the turntable
       is the stacked-alpha MP4 drawn transparent through WebGL (cardbit-site-alphavid.js), WebM / dark MP4 as fallbacks. */
    /* SITE (Trevor, Dec 17 2026: "the 3D spin needs to happen in the vault, and every product page for the slab", and
       tapping a slab in a pool): every slab viewer spins, not only the Vault copy page. Later Dec 17 (Trevor: "the 360
       spin on phones looks really bad, we need to have the full spin"): phones play the full 360° turntable too. It
       loads only on the slab's own page or popup (never on pool/home tiles or the pack reveal's phone path). Only a
       slab with no turntable rendered yet turns its front and back stills in CSS 3D. */
    if (card.kind==='slab' && site()) {
      const hasVid=!!(card.spin && (safeImage(card.spin.alpha) || safeImage(card.spin.video)));
      if (hasVid) spin=true;
      else if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const front=safeImage(card.image)||safeImage(card.photos?.[0]), back=safeImage(card.backImageUrl)||safeImage(card.photos?.[1])||front;
        if (front) {
          const tab=(v,label,on)=>'<button type="button" class="cb-slab-tab" data-cb-do="slab-view" data-view="'+v+'" aria-pressed="'+on+'">'+label+'</button>';
          const side=(cls,src,alt)=>'<div class="cb-slab-side '+cls+'"><img alt="'+esc(alt)+'" src="'+esc(src)+'" decoding="async"></div>';
          return '<div class="cb-card-view cb-slab-spin is-css" data-slab-spin data-view="spin"><div class="cb-slab-panes">'+
            '<div class="cb-slab-pane is-spin" role="img" aria-label="'+esc(cardName(card))+', turning slab"><div class="cb-slab3d">'+side('is-f',front,'')+side('is-b',back,'')+'</div></div>'+
            '<div class="cb-slab-pane is-front" hidden><img alt="'+esc(cardName(card))+', front" src="'+esc(front)+'"></div>'+
            (back!==front?'<div class="cb-slab-pane is-back" hidden><img alt="'+esc(cardName(card))+', back" src="'+esc(back)+'"></div>':'')+
            '</div><div class="cb-slab-tabs" role="group" aria-label="Slab View">'+tab('spin','360°',true)+tab('front','Front',false)+(back!==front?tab('back','Back',false):'')+'</div>'+
            '<div class="cb-scan-actions">'+(extraControl || valueLine(card))+'</div></div>';
        }
      }
    }
    const ua=navigator.userAgent, webmAlpha=!(/^((?!chrome|android|crios|fxios|edg).)*safari/i.test(ua) || /iP(hone|ad|od)/.test(ua)) && !!document.createElement('video').canPlayType?.('video/webm; codecs="vp9"');
    const stacked=spin && card.kind==='slab' && card.spin && window.CardbitAlphaVideo?.ok() ? (state?.slabLite && phone() && safeImage(card.spin.lite)) || safeImage(card.spin.alpha) : '';
    const vid=spin && card.kind==='slab' && card.spin && (stacked || (webmAlpha && safeImage(card.spin.webm)) || safeImage(card.spin.video));
    if (vid && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const poster=stacked?'':safeImage(card.spin.poster), front=safeImage(card.image), back=safeImage(card.backImageUrl);
      const tab=(v,label,on)=>'<button type="button" class="cb-slab-tab" data-cb-do="slab-view" data-view="'+v+'" aria-pressed="'+on+'">'+label+'</button>';
      return '<div class="cb-card-view cb-slab-spin" data-slab-spin data-view="spin"><div class="cb-slab-panes">'+
        '<div class="cb-slab-pane is-spin">'+(stacked&&safeImage(card.spin.poster)?'<img class="cb-slab-poster" alt="" aria-hidden="true" fetchpriority="high" src="'+esc(safeImage(card.spin.poster))+'">':'')+'<video muted playsinline loop autoplay preload="auto"'+(stacked?' data-alpha':'')+' aria-label="'+esc(cardName(card))+', turning slab"'+(poster?' poster="'+esc(poster)+'"':'')+' src="'+esc(vid)+'"></video></div>'+
        (front?'<div class="cb-slab-pane is-front" hidden><img alt="'+esc(cardName(card))+', front" src="'+esc(front)+'"></div>':'')+
        (back?'<div class="cb-slab-pane is-back" hidden><img loading="lazy" alt="'+esc(cardName(card))+', back" src="'+esc(back)+'"></div>':'')+
        '</div><div class="cb-slab-tabs" role="group" aria-label="Slab View">'+tab('spin','360°',true)+(front?tab('front','Front',false):'')+(back?tab('back','Back',false):'')+'</div>'+
        '<div class="cb-scan-actions">'+(extraControl || valueLine(card))+'</div></div>';
    }
    /* SITE: sealed product (Trevor, Dec 8 2026: "a new product card that is better suited for a booster pack, static and
       better quality"): the product picture alone, trimmed to its own edges, big and still. No card frame, tilt or Show Back. */
    if (card.kind==='sealed') {
      const src=artURL(card);
      return '<div class="cb-card-view cb-sealed-view" data-sealed-view><div class="cb-sealed-stage">'+(src?'<img class="cb-sealed-product" alt="'+esc(cardName(card))+'" src="'+esc(src)+'" decoding="async" fetchpriority="high">':'')+'</div><div class="cb-scan-actions">'+(extraControl || valueLine(card))+'</div></div>';
    }
    const design=window.CardbitMedia?.backFor(card);
    const reverse=design && (design.url ? safeImage(design.url) : asset(design.file));
    const front = frontScan(card, true);
    const tools = extraControl || valueLine(card);
    if (!reverse) return '<div class="cb-card-view cb-unverified"'+/* SITE */(site()?' data-printing="'+esc(card.printing||'')+'"':'')+'>'+front+'<div class="cb-scan-actions">'+/* SITE */(site() ? '' : '<small>'+ (design?.file==='card-back-ja-old.webp'?'Vintage Japanese Back · Scan Pending':'Back Unverified')+'</small>')+tools+'</div></div>';
    return '<div class="cb-card-view" data-card-view'+/* SITE */(site()?' data-printing="'+esc(card.printing||'')+'"':'')+'><div class="cb-inspect-perspective"><div class="cb-inspect-turn">'+
      '<div class="cb-inspect-front">'+front+'</div><div class="cb-inspect-back" aria-hidden="true">'+scanMarkup(reverse,design.label,true,'',card.kind)+'</div>'+
      '</div></div><div class="cb-scan-actions">'+btn('flip-copy','Show Back','cb-ghost','aria-pressed="false"')+tools+'</div></div>';
  }
  /* SITE: hover a turning slab and it spins quickly forward to its front, then holds until the pointer leaves. */
  document.addEventListener('pointerover', e => {
    const box=e.target.closest?.('[data-slab-spin]'); const v=box?.querySelector('video');
    if (!v || box.dataset.view!=='spin' || box.contains(e.relatedTarget) || !isFinite(v.duration) || v.duration<=0) return;
    box.dataset.held='1'; v.loop=false;
    try { v.playbackRate=Math.max(1,Math.min(5,(v.duration-v.currentTime)/.6)); } catch {}
    v.play()?.catch?.(()=>{});
    const f=()=>{ if (!v.isConnected || box.dataset.held!=='1') return; if (v.ended || v.currentTime>=v.duration-.05) { v.pause(); try { v.currentTime=0; } catch {} return; } requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
  document.addEventListener('pointerout', e => {
    const box=e.target.closest?.('[data-slab-spin]'); const v=box?.querySelector('video');
    if (!v || box.dataset.view!=='spin' || box.contains(e.relatedTarget)) return;
    delete box.dataset.held; v.loop=true; try { v.playbackRate=1; } catch {} v.play()?.catch?.(()=>{});
  });
  function flipCopy(control) {
    const viewer=control.closest('[data-card-view]');
    const back=viewer.classList.toggle('cb-show-back');
    control.setAttribute('aria-pressed',String(back));
    control.textContent=back?'Show Front':'Show Back';
    viewer.querySelector('.cb-inspect-back').setAttribute('aria-hidden',String(!back));
    viewer.querySelector('.cb-inspect-front').setAttribute('aria-hidden',String(back));
  }
  // Home hero: four rotating banners at half the old hero height. Copy stays truthful while features are off.
  /* SITE: Slab Invasion announcement (Trevor, Dec 14 2026: "We also need an event announcement somewhere on the website" and
     show the 360° spin to people who haven't pulled a slab). While the event runs it is the first home slide: the biggest
     invading slab turns in its 360° video (stacked-alpha MP4 drawn transparent by cardbit-site-alphavid.js; WebM/MP4 as
     fallbacks; Reduce Motion shows the still). */
  // One slab can sit in several packs at once (shared pools, the Collector and Chase lists): count and show it once.
  const invasionSlabs = packs => [...new Map(packs.flatMap(p=>(p.cards||[]).filter(c=>c.kind==='slab').map(c=>[c.id,{c,p}]))).values()].sort((a,b)=>(Number(b.c.cardbitValue)||0)-(Number(a.c.cardbitValue)||0));
  const invasionCount = packs => invasionSlabs(packs).length || packs.reduce((n,p)=>n+(Number(p.slabInvasion.slabs)||0),0); // staff preview: an estimate, no slabs in the pools yet
  function invasionSlide() {
    if (window.CardbitBarsPaused) return []; // Pause Bars staff switch (Dec 17 2026)
    if (!site()) return [];
    // Phones: no home slide tonight, the Slab Invasion bar above Shop Packs carries it (Trevor, Dec 14 2026 5:36 PM CT).
    if (window.matchMedia('(max-width: 760px)').matches) return [];
    const packs=(state.packs||[]).filter(p=>p.slabInvasion);
    if (!packs.length) return [];
    const ev=packs[0].slabInvasion, slabs=invasionCount(packs);
    if (!(Date.parse(ev.endsAt)>Date.now())) return [];
    const top=invasionSlabs(packs).find(x=>x.c.spin);
    const names=packs.map(p=>esc(packTitle(p).replace(/ Edition$| Pack$/,''))), list=names.length>1?names.slice(0,-1).join(', ')+' &amp; '+names[names.length-1]:names[0];
    let art='';
    if (top) {
      const c=top.c, ua=navigator.userAgent, webmAlpha=!(/^((?!chrome|android|crios|fxios|edg).)*safari/i.test(ua) || /iP(hone|ad|od)/.test(ua)) && !!document.createElement('video').canPlayType?.('video/webm; codecs="vp9"');
      const stacked=window.CardbitAlphaVideo?.ok()?safeImage(c.spin.alpha):'', vid=stacked||(webmAlpha&&safeImage(c.spin.webm))||'';
      const still=safeImage(c.image)||safeImage(c.spin.poster), label=esc(cardName(c)+(c.grader?' · '+c.grader+' '+(c.grade||''):''));
      // Phones show the still render (Trevor, Dec 14 2026 5:15 PM CT: the spinning slab lagged on iPhone).
      const reduced=window.matchMedia('(prefers-reduced-motion: reduce), (max-width: 760px)').matches;
      art='<a class="cbh-slabshow" href="/packs/'+esc(enc(top.p.id))+'" aria-label="'+label+', in the '+esc(packTitle(top.p))+'">'+
        (vid&&!reduced?'<video muted playsinline loop autoplay preload="metadata"'+(stacked?' data-alpha':'')+' src="'+esc(vid)+'" aria-hidden="true"></video>':(still?'<img alt="" src="'+esc(still)+'" decoding="async">':''))+
        '<span class="cbh-slabcap">'+label+'</span></a>';
    }
    return [{name:'Slab Invasion', kind:'invasion', html:
      '<div class="cbh-copy" data-sub="'+(slabs?slabs.toLocaleString('en-US')+' ':'')+'Graded Slabs Hiding in '+list+' Packs">'+'<p class="cbh-kicker">Limited Event · '+saleLeft({saleEndsAt:ev.endsAt})+'</p><h2>Slab <em>Invasion</em></h2>'+
      '<p>'+(slabs?slabs.toLocaleString('en-US')+' ':'')+'Graded Slabs Are Hiding in the '+list+' Packs. Pull One and It Spins Out in 3D.</p>'+
      '<div class="cb-actions">'+link('packs','Open Packs'+icon('arrow',17),'cb-primary')+'</div></div>'+art}];
  }
  /* SITE: Slab Invasion bar above the packs (Trevor, Dec 14 2026: "a new bar above the pack section that shows a slab and
     says 'Slab Invasion' then explains that slabs can be found in the packs, and a countdown timer"). The countdown ticks
     every second (cardbit-site-events.js, data-cb-countdown). */
  function invasionBar() {
    if (window.CardbitBarsPaused) return ''; // Pause Bars staff switch (Dec 17 2026)
    const packs=(state.packs||[]).filter(p=>p.slabInvasion);
    if (!packs.length) return '';
    const ev=packs[0].slabInvasion, slabs=invasionCount(packs);
    // Dec 17 2026 8 PM CT: right at the end the page could still hold the event with its slabs already back in Drafts,
    // so the bar flashed with no art and vanished. Never draw it once the clock is out or with no slab art.
    if (!(Date.parse(ev.endsAt)>Date.now())) return '';
    const all=invasionSlabs(packs).map(x=>x.c).filter(c=>safeImage(c.image));
    // Staff preview (Dec 17 2026): before the event starts the pools hold no slabs yet; the server sends the art.
    if (!all.length && Array.isArray(ev.pics)) ev.pics.forEach(u=>all.push({image:u}));
    if (!all.length) return '';
    const pics=all.slice(0,3).map((c,i)=>'<img class="cbi-slab cbi-slab-'+i+'" alt="" src="'+esc(safeImage(c.image))+'" decoding="async"'+(i?' loading="lazy"':'')+'>').join('');
    // Name only packs that really hold slabs (a cheap pack can end up with none under its EV ceiling); never "every pack".
    const named=packs.filter(p=>Number(p.slabInvasion.slabs)>0);
    const names=(named.length?named:packs).map(p=>esc(packTitle(p).replace(/ Edition$| Pack$/,''))), list=names.length>1?names.slice(0,-1).join(', ')+' &amp; '+names[names.length-1]:names[0];
    const ms=Math.max(0,Date.parse(ev.endsAt)-Date.now()), two=n=>String(n).padStart(2,'0');
    const unit=(v,l)=>'<span class="cbi-u"><b>'+two(v)+'</b><small>'+l+'</small></span>';
    // Banner redo (Trevor, Dec 17 2026): keep the real slab photos; the bar's design and text are ChatGPT-made (.cbi-inv).
    return '<section class="cbi-bar cbi-inv" aria-label="Slab Invasion"><div class="cbi-art" aria-hidden="true">'+pics+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">The Hunt Is On</p><h2><img class="cbi-title" src="/site/img/events/slab-invasion-title.webp" width="760" height="80" alt="Slab Invasion" decoding="async"></h2>'+
      '<p class="cbi-text">Find One of '+(slabs?'<b>'+slabs.toLocaleString('en-US')+' Graded Slabs</b>':'the <b>Graded Slabs</b>')+' Hiding in '+(names.length>=5?'Our Card Packs':'the '+list+' Packs')+'.</p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(ev.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      link('packs','Open Packs'+icon('arrow',16),'cb-primary cbi-go')+'</div></section>';
  }
  /* SITE: Box Hunt bar above the packs (Trevor, Dec 15 2026: "let's make a banner above the packs section like we did
     yesterday for the booster box hunt"). Same bar as Slab Invasion: the boxes fanned on the left, what the event is, a
     countdown and a button straight to the pack. Shows only while a box is still in the pack (pack.boxHunt from the server). */
  function boxHuntBar() {
    if (window.CardbitBarsPaused) return ''; // Pause Bars staff switch (Dec 17 2026)
    const p=(state.packs||[]).find(x=>x.boxHunt&&x.boxHunt.bar!==false&&x.boxHunt.boxes?.length);
    if (!p) return '';
    const h=p.boxHunt, n=h.boxes.length, ms=Math.max(0,Date.parse(h.endsAt)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const seen=new Set(), pics=h.boxes.filter(b=>safeImage(b.image)&&!seen.has(b.image)&&seen.add(b.image)).slice(0,3); // one of each product
    const order=pics.length===3?[1,0,2]:pics.map((_,i)=>i); // biggest box in the middle, in front
    const art=order.map((k,slot)=>pics[k]?'<img class="cbi-slab cbi-box cbi-box-'+(pics.length===3?slot:(pics.length===1?1:slot*2))+(/ultra[\s-]*premium/i.test(String(pics[k].name||''))?' cbi-wide':'')+'" alt="" src="'+esc(safeImage(pics[k].image))+'" decoding="async">':'').join('');
    const unit=(v,l)=>'<span class="cbi-u"><b>'+two(v)+'</b><small>'+l+'</small></span>';
    const word=n===1?'A Sealed Booster Box':'Sealed Booster Boxes'; /* Trevor 6:03 PM CT Dec 15: no box count */
    const odds=''; /* Trevor 6:32 PM CT Dec 15: odds are on the pack page; no "1 in N" here */
    /* Pack Chase (Trevor, Dec 18 2026: "a base set booster pack chase in the Booster Mystery Box"): same bar, a sealed
       booster PACK instead of whole boxes, titled with the event's own name. */
    const chase=h.allBoxes===false&&String(h.label||'')!=='Box Hunt', title=chase?String(h.label||'Pack Chase'):'Box Hunt', item=String(h.boxes[0].name||'').replace(/\s*\[[^\]]*\]\s*/g,' ').trim();
    /* ETBs and UPCs in the hunt are named first (Trevor, Dec 28 2026: "Change the banners for those too"). */
    const others=new Map(); for (const b of h.boxes) if (!/booster box/i.test(String(b.name||''))) {
      const s=String(b.name||'').replace(/\s*[\[(][^\])]*[\])]/g,'').replace(/Pokemon/g,'Pok\u00e9mon').replace(/Elite Trainer Box/i,'ETB').replace(/Ultra[\s-]*Premium Collection/i,'UPC').replace(/\s+/g,' ').trim();
      others.set(s,(others.get(s)||0)+1);
    }
    const parts=[...others].slice(0,3).map(([s,k])=>'<b>'+esc(s)+(k>1?'s':'')+'</b>'); if (h.boxes.some(b=>/booster box/i.test(String(b.name||'')))) parts.push('<b>Sealed Booster Boxes</b>');
    const text=!chase&&others.size?'Chase the '+(parts.length>1?parts.slice(0,-1).join(', ')+(parts.length>2?',':'')+' and '+parts[parts.length-1]:parts[0])+' in the '+esc(packTitle(p))+'. Pull One and It\u2019s Yours.':chase?'<b>A Sealed '+esc(item)+'</b> Is Hiding in the '+esc(packTitle(p))+'. Pull It and It\u2019s Yours.':'<b>'+word+'</b> '+(n===1?'Is':'Are')+' Hiding in the '+esc(packTitle(p))+'. Pull One and the Whole Box Is Yours.'+esc(odds);
    /* Slim Box Hunt (Trevor, Dec 29 2026: "Make the box hunt and restock slimmer, and more appealing"): one row, a lineup of
       the boxes that are in right now, the kinds of box by name. The Massive Restock bar has the same shape. */
    if (!chase) {
      const kind=b=>{const t=String(b.name||'');return /elite trainer/i.test(t)?'etb':/ultra[\s-]*premium/i.test(t)?'upc':/booster box/i.test(t)?'box':'more';};
      const seenPic=new Set(), all=h.boxes.filter(b=>safeImage(b.image)&&!seenPic.has(b.image)&&seenPic.add(b.image)), of=k=>all.filter(b=>kind(b)===k);
      const kinds=new Set(h.boxes.map(kind)), said=[kinds.has('etb')&&'ETBs',kinds.has('upc')&&'UPCs',kinds.has('box')&&'Booster Boxes'].filter(Boolean);
      const what=!said.length?'Sealed Boxes':said.length===1?said[0]+(kinds.has('more')?' & More':''):kinds.has('more')?said.join(', ')+' & More':said.slice(0,-1).join(', ')+' & '+said[said.length-1];
      const boxes=of('box'), lineup=[of('etb')[0],boxes[0],boxes[1],of('upc')[0],boxes[2],of('etb')[1],...boxes.slice(3),...of('more'),...of('upc').slice(1)].filter(Boolean).slice(0,6);
      return '<section class="cbi-bar cbi-hunt cbi-slim" aria-label="Box Hunt">'+
        link('packs/'+enc(p.id),lineup.map((b,k)=>'<img style="--i:'+k+'" alt="" src="'+esc(safeImage(b.image))+'" decoding="async">').join(''),'cbs-art cbs-boxes','tabindex="-1" aria-hidden="true"')+
        '<div class="cbi-copy"><h2>Box Hunt</h2><p class="cbi-text"><b>'+esc(what)+'</b> <span>Hiding in the '+esc(packTitle(p))+'</span></p></div>'+
        '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(h.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
        link('packs/'+enc(p.id),'Open the Box'+icon('arrow',16),'cb-primary cbi-go')+'</div></section>';
    }
    return '<section class="cbi-bar cbi-hunt'+(chase?' cbi-chase':'')+'" aria-label="'+esc(title)+'">'+link('packs/'+enc(p.id),art,'cbi-art','tabindex="-1" aria-hidden="true"')+
      '<div class="cbi-copy"><p class="cbi-kicker">Limited Event</p><h2>'+esc(title)+'</h2>'+
      '<p class="cbi-text">'+text+'</p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(h.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      link('packs/'+enc(p.id),'Open the Box'+icon('arrow',16),'cb-primary cbi-go')+'</div></section>';
  }
  /* SITE: the Friday Five banner above the packs (Trevor, Dec 30 2026: "banners on the website"): the slim row Box Hunt has, in the
     pack's orange. It comes and goes with the pack itself (state.packs), so it can never show without it, and hides itself at
     midnight. While only staff see the pack, staff can look at it with ?banner=friday. */
  function fridayBar() {
    const p = site() ? (state.packs || []).find(x => x.id === FRIDAY) : null;
    if (!p || window.CardbitBarsPaused || (p.staffTest && !/[?&]banner=friday\b/.test(location.search))) return '';
    const to = p.limited?.until, ms = Date.parse(to || '') - Date.now(), two = v => String(Math.floor(v)).padStart(2,'0'), href = 'packs/'+enc(p.id);
    if (!(ms > 0)) return '';
    const unit = (v, l) => '<span class="cbi-u"><b>'+two(v)+'</b><small>'+l+'</small></span>';
    return '<section class="cbi-bar cbi-friday cbi-slim" aria-label="Friday Five">'+link(href, '<img alt="" src="'+esc(wrapperThumb(p))+'" width="480" height="536" decoding="async">', 'cbs-art', 'tabindex="-1" aria-hidden="true"')+
      '<div class="cbi-copy"><h2>Friday Five</h2><p class="cbi-text"><b>5 Cards for '+Number(p.priceBits).toLocaleString('en-US')+' Cardbits</b> <span>'+(p.staffTest ? 'Staff Preview' : 'Fridays Only, Until Midnight CT')+'</span></p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(to)+'">'+unit(ms/3600000,'Hrs')+unit(ms%3600000/60000,'Min')+unit(ms%60000/1000,'Sec')+'</div>'+
      link(href, 'Open the Pack'+icon('arrow',16), 'cb-primary cbi-go')+'</div></section>';
  }
  /* SITE: Massive Restock banner above the packs (Trevor, Dec 29 2026: "Let's make a banner on the website for massive
     restocks"). state.bigRestock lists the best new cards and slabs that are in a pack right now, so a pulled card drops
     off by itself. Each card opens the pack it is in. No countdown: the cards don't leave when the banner does. */
  function restockBar() {
    if (window.CardbitBarsPaused) return ''; // Pause Bars staff switch (Dec 17 2026)
    const r=state.bigRestock; if (!r||!(Date.parse(r.endsAt)>Date.now())) return '';
    const cards=(r.cards||[]).filter(c=>safeImage(c.image)); if (cards.length<3) return '';
    const label=c=>c.name+(c.grade?' '+c.grade:'');
    const packName=id=>{const p=(state.packs||[]).find(x=>x.id===id);return p?packTitle(p):'';};
    const strip=cards.slice(0,6).map((c,k)=>link('packs/'+enc(c.packId),'<img alt="" src="'+esc(safeImage(c.image))+'" decoding="async">',c.slab?'is-slab':'','style="--i:'+k+'" aria-label="'+esc(label(c)+(packName(c.packId)?', in the '+packName(c.packId):''))+'" title="'+esc(label(c))+'"')).join('');
    return '<section class="cbi-bar cbi-restock cbi-slim" aria-label="'+esc(r.title||'Massive Restock')+'"><div class="cbs-art cbs-cards">'+strip+'</div>'+
      '<div class="cbi-copy"><h2>'+esc(r.title||'Massive Restock')+'</h2><p class="cbi-text"><b>New Chase Cards'+(cards.some(c=>c.slab)?' &amp; Slabs':'')+'</b> <span>in Packs Now</span></p></div>'+
      '<div class="cbi-side"><a class="cb-primary cbi-go" href="#cb-pack-counter">Open a Pack'+icon('arrow',16)+'</a></div></section>';
  }
  /* SITE: Top-Up Bonus bar above the packs (Trevor, Dec 17 2026: "a 15% Top up bonus from 12pm-6pm ... make a big banner
     for it like the other events ... with a countdown"). Same bar as Slab Invasion, in its cyan: the Cardbits emblem with
     the bonus percent, what it is, a countdown and a Buy Cardbits button. state.topupBonus comes from the live SiteEvent. */
  function topupBonusBar() {
    if (window.CardbitBarsPaused) return ''; // Pause Bars staff switch (Dec 17 2026)
    const t=state.topupBonus, pct=Math.round(Number(t?.pct)||0);
    if (!t||!pct) return '';
    if (Number(t.minDollars)>0&&Number(state.nightDeals?.freePackMin)===Number(t.minDollars)) return ''; // said in the Free Pack bar (Dec 19 2026)
    // Someone who never bought sees their own first top-up in it (Trevor, Dec 26 2026: "Let's try a new buyer bonus for
    // tomorrow too"): Double Cardbits, or their +20% (One-Hour +50%) and the event as one number.
    let f=state.account?.firstTopup; if (f?.endsAt&&Date.parse(f.endsAt)<=Date.now()) f=f.boost?{pct:f.basePct}:null;
    const live=!!f, dbl=live&&f.boost&&!f.stacks;
    const mine=dbl?Number(f.pct):live&&pct<20&&!Number(t.capBits)&&!Number(t.minDollars)?Number(f.pct)+pct:0;
    const until=mine&&f.endsAt&&(dbl||Date.parse(f.endsAt)<Date.parse(t.endsAt))?f.endsAt:t.endsAt;
    const ms=Math.max(0,Date.parse(until)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const unit=(v,l)=>'<span class="cbi-u"><b>'+two(v)+'</b><small>'+l+'</small></span>';
    if (mine) return '<section class="cbi-bar cbi-topup" aria-label="First Top-Up Bonus"><div class="cbi-art" aria-hidden="true"><span class="cbi-stack"><img alt="" src="/site/img/events/topup-stack.webp" width="400" height="329" decoding="async"></span><span class="cbt-pct">+'+mine+'%</span></div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">'+(dbl?'Limited Time':'Today Only')+' · One Time</p><h2>'+(dbl&&mine===100?'Double Cardbits':'+'+mine+'% First Top-Up')+'</h2>'+
      '<p class="cbi-text">'+(dbl?'<b>+'+mine+'%</b> on Your First Top-Up, Up to '+Number(f.capBits).toLocaleString('en-US')+' Extra. ':'Your <b>+'+Number(f.pct)+'%</b> First Top-Up Bonus and <b>+'+pct+'%</b> Today. ')+'$10 = <b>'+(1000+10*mine).toLocaleString('en-US')+' Cardbits</b></p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(until)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<button type="button" class="cb-primary cbi-go" data-cb-buy-cardbits>Buy Cardbits'+icon('arrow',16)+'</button></div></section>';
    const cap=Number(t.capBits)>0?'Up to '+Number(t.capBits).toLocaleString('en-US')+' Bonus Cardbits Per Top-Up.':'No Cap.';
    // Big bonus days (Trevor, Dec 20 2026: "make it stand out more than other banners ... yellow/gold border and text"):
    // 15%+ gets the gold, full-size bar with the ChatGPT Cardbit-burst art and a worked example. Cardbits are never drawn as coins (Trevor, Dec 23 2026).
    const big=pct>=15&&!(Number(t.minDollars)>0);
    const art=big?'<span class="cbt-burst"><img alt="" src="/site/img/events/topup-cardbits.webp" width="512" height="512" decoding="async"></span><span class="cbt-pct">+'+pct+'%</span>'
      :'<span class="cbi-stack"><img alt="" src="/site/img/events/topup-stack.webp" width="400" height="329" decoding="async"></span><span class="cbt-pct">+'+pct+'%</span>';
    const ex=big&&!(Number(t.capBits)>0)?' <span class="cbt-ex">Top Up $100 = <b>'+(10000+Math.floor(10000*pct/100)).toLocaleString('en-US')+' Cardbits</b></span>':'';
    return '<section class="cbi-bar cbi-topup'+(big?' cbi-gold':'')+'" aria-label="Top-Up Bonus"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">Today Only · Limited Event</p><h2>+'+pct+'% Top-Up Bonus</h2>'+
      '<p class="cbi-text">Get <b>'+pct+'% Bonus Cardbits</b> on Every Top-Up. '+cap+ex+'</p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(t.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<button type="button" class="cb-primary cbi-go" data-cb-buy-cardbits>Buy Cardbits'+icon('arrow',16)+'</button></div></section>';
  }
  /* SITE: Double XP + Double Sparks bar under the Top-Up Bonus (Trevor, Dec 27 2026: "Make a separate banner for the double
     sparks and XP"). state.topupBonus.also names the ones that run on every paid pack until the bonus ends. Phones get one
     slim row without the timer and button (the packs sit right below); the kicker says when it ends. */
  function doubleBar() {
    if (window.CardbitBarsPaused) return '';
    if (state.surge&&Date.parse(state.surge.endsAt)>Date.now()) return ''; // Power Surge says it (2x is the least)
    const t=state.topupBonus?.also?.length?state.topupBonus:state.doubleDay, also=t?.also||[], ms=Math.max(0,Date.parse(t?.endsAt)-Date.now())||0, two=x=>String(x).padStart(2,'0');
    if (!also.length||!ms) return '';
    const unit=(v,l)=>'<span class="cbi-u"><b>'+two(v)+'</b><small>'+l+'</small></span>';
    const art='<span class="cbt-double">'+also.map(n=>'<img alt="" src="/site/img/events/'+(n==='Double XP'?'double-xp':'double-sparks')+'.webp" width="200" height="200" decoding="async">').join('')+'<span class="cbt-pct">2×</span></span>';
    return '<section class="cbi-bar cbi-topup cbi-double" aria-label="'+esc(also.join(' and '))+'"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">Today Only · Ends at Midnight CT</p><h2>'+esc(also.join(' + '))+'</h2>'+
      '<p class="cbi-text">Every Paid Pack Earns '+also.map(n=>'<b>2× '+esc(n.replace('Double ',''))+'</b>').join(' and ')+'.</p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(t.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      link('packs','Open Packs'+icon('arrow',16),'cb-primary cbi-go')+'</div></section>';
  }
  /* SITE: Free Pack + Bonus Cardbits Back bar above the packs (Trevor, Dec 19 2026: "We should make sure there's one for
     the top up bonuses"). Same look as the Top-Up Bonus bar. state.nightDeals comes from the live topup_spin and
     site-wide bits_back SiteEvents. Never shows the free pack's average value. */
  function nightDealsBar() {
    if (window.CardbitBarsPaused) return '';
    const n=state.nightDeals; if (!n) return '';
    const ms=Math.max(0,Date.parse(n.endsAt)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const fp=Number(n.freePackMin)>0, back=Number(n.backPct)>0, t=state.topupBonus, tp=Math.round(Number(t?.pct)||0), tmin=Number(t?.minDollars)||0;
    if (!fp&&!back) return '';
    const unit=(x,l)=>'<span class="cbi-u"><b>'+two(x)+'</b><small>'+l+'</small></span>';
    const cap=Number(n.backCap)>0?' (Up to '+Number(n.backCap).toLocaleString('en-US')+')':'';
    // Trevor, Dec 19 2026 3:34 PM CT: "Should say free pack & 5% Bonus on $50+".
    const same=fp&&tp&&tmin===Number(n.freePackMin);
    // Unlimited Free Packs (Trevor, Dec 21 2026): one for every $N topped up.
    const every=fp&&!!n.freePackEvery, fmin=Number(n.freePackMin);
    const h=every&&!back&&!same?'A Free Pack for Every $'+fmin+' Topped Up':same?'Free Pack &amp; '+tp+'% Bonus on $'+tmin+'+':fp&&back?'Free Pack on $'+Number(n.freePackMin)+'+ &amp; '+Number(n.backPct)+'% Back':fp?'Free Pack on $'+Number(n.freePackMin)+'+ Top-Ups':Number(n.backPct)+'% Back on Every Pack';
    const parts=[];
    if (same) parts.push('Top Up $'+tmin+' or More: Get <b>'+tp+'% Bonus Cardbits</b> + a <b>Free Pack</b> (Random Pack, One per Account)');
    else if (every) parts.push('No Limit: Every <b>$'+fmin+'</b> You Top Up '+(n.allDay?'Today':'Tonight')+' = <b>1 Free Pack</b> ($'+fmin*2+' = 2, $'+fmin*10+' = 10). Random Pack From the Packs on Sale');
    else if (fp) parts.push('Get a <b>Free Pack</b> (Random Pack) With Your First $'+Number(n.freePackMin)+'+ Top-Up');
    if (back) parts.push((fp?'Plus ':'Get ')+'<b>'+Number(n.backPct)+'% Back</b> in Bonus Cardbits on Every Pack'+cap);
    // "Instead of the cardbit logo it should be an animation that changes packs" (Trevor, Dec 19 2026): the wrappers of
    // packs a free pack can land on, cross-fading in turn.
    const pk=(state.packs||[]).filter(p=>p.freeSpin!==false&&!p.staffTest&&Number(p.priceBits)>0).slice(0,6);
    const art=pk.length?'<span class="cbd-cycle" style="--n:'+pk.length+'">'+pk.map((p,i)=>'<img alt="" src="'+esc(wrapperThumb(p))+'" style="--i:'+i+'" decoding="async"'+(i?' loading="lazy"':'')+'>').join('')+'</span><span class="cbt-pct">FREE</span>'
      :'<span class="cbi-stack"><img alt="" src="/site/fast/brand-emblem.webp" width="109" height="128" decoding="async"></span><span class="cbt-pct">FREE</span>';
    return '<section class="cbi-bar cbi-topup cbi-deals" aria-label="'+(n.allDay?'Today':'Tonight')+'\'s Bonuses"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">'+(n.allDay?'Today':'Tonight')+' Only · Ends at Midnight CT</p><h2>'+h+'</h2>'+
      '<p class="cbi-text">'+parts.join('. ')+'.</p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(n.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<button type="button" class="cb-primary cbi-go" data-cb-buy-cardbits>Buy Cardbits'+icon('arrow',16)+'</button></div></section>';
  }
  /* SITE: Stocking Stuffers bar above the packs (Trevor, Dec 21 2026: "after every pack opening, you get a bonus of some
     sort ... bonus cardbits, sparks, XP, or even a free pack"). state.stocking comes from the live pack_bonus SiteEvent
     (odds as percents). Same look as the Free Pack bar: the wrappers of the packs on sale cross-fade behind "BONUS". */
  function stockingBar() {
    if (window.CardbitBarsPaused) return '';
    const st=state.stocking; if (!st) return '';
    const ms=Math.max(0,Date.parse(st.endsAt)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const unit=(x,l)=>'<span class="cbi-u"><b>'+two(x)+'</b><small>'+l+'</small></span>';
    // ChatGPT-made stocking art (Cardbit project, Dec 21 2026), the same one that drops in after each paid pack.
    const art='<span class="cbt-burst cbt-stocking"><img alt="" src="/site/img/events/stocking.webp" width="640" height="640" decoding="async"></span>';
    return '<section class="cbi-bar cbi-topup cbi-stocking" aria-label="Stocking Stuffers"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">Tonight Only · Ends at Midnight CT</p><h2>Stocking Stuffers</h2>'+
      '<p class="cbi-text">Every Paid Pack Comes With a <b>Surprise Bonus</b>: Sparks, XP, Bonus Cardbits or a <b>Free Pack</b>.</p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(st.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<a class="cb-primary cbi-go" href="#cb-pack-counter">Open a Pack'+icon('arrow',16)+'</a></div></section>';
  }
  /* SITE: Power Surge bar above the packs (Trevor's pick, Dec 29 2026, on top of Double XP + Double Sparks). state.surge
     comes from the live power_surge SiteEvent. It takes the Double bar's place: 2x is the least a pack gets. */
  function surgeBar() {
    if (window.CardbitBarsPaused) return '';
    const st=state.surge; if (!st) return '';
    const ms=Math.max(0,Date.parse(st.endsAt)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const unit=(x,l)=>'<span class="cbi-u"><b>'+two(x)+'</b><small>'+l+'</small></span>';
    const hour=new Date(st.endsAt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'}).replace(':00','');
    const art='<span class="cbt-burst cbt-surge"><img alt="" src="/site/img/events/power-surge.webp" width="512" height="512" decoding="async"></span>';
    return '<section class="cbi-bar cbi-topup cbi-surge" aria-label="'+esc(st.title)+'"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">Today Only · Ends at '+(hour==='12 AM'?'Midnight':hour)+' CT</p><h2>'+esc(st.title)+'</h2>'+
      '<p class="cbi-text">Every Paid Pack Spins for <b>2×, 3×, 5× or 10×</b> XP and Sparks.</p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(st.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<a class="cb-primary cbi-go" href="#cb-pack-counter">Open a Pack'+icon('arrow',16)+'</a></div></section>';
  }
  /* SITE: Free Pack Chance bar above the packs (Trevor, Dec 25 2026: "a chance to pull a free random pack with every pack").
     state.freePackChance = the live free_pack_chance event with each pack's "1 in N". The bar says no odds (Trevor took them
     off the stocking bar); every pack's own page does (freePackNote).
     Art: the normal pack wrappers (Trevor, Dec 26 2026: "just show the normal packs instead of the mockup you made"). */
  function freePackBar() {
    if (window.CardbitBarsPaused) return '';
    const f=state.freePackChance; if (!f) return '';
    const ms=Math.max(0,Date.parse(f.endsAt)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const unit=(x,l)=>'<span class="cbi-u"><b>'+two(x)+'</b><small>'+l+'</small></span>';
    const hour=new Date(f.endsAt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'}).replace(':00','');
    const art='<span class="cbt-burst cbt-freepack"><img alt="" src="/site/img/events/free-packs.webp" width="512" height="512" decoding="async"></span>';
    return '<section class="cbi-bar cbi-topup cbi-freepack" aria-label="'+esc(f.title)+'"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">Today Only · Ends at '+(hour==='12 AM'?'Midnight':hour)+' CT</p><h2>Win a Free Pack</h2>'+
      '<p class="cbi-text">Every Paid Pack Has a Chance to Come With a <b>Free Random Pack</b>.</p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(f.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<a class="cb-primary cbi-go" href="#cb-pack-counter">Open a Pack'+icon('arrow',16)+'</a></div></section>';
  }
  /* SITE: Grail Tickets bar above the packs (Trevor, Dec 31 2026: "Yeah I like the grail ticket"), for the day the Grail Pack
     returns. state.grailTickets = the live grail_ticket event: what's left and each pack's odds are exactly what the server
     rolls. It hides itself once every ticket is found. Art: the live Grail wrapper. */
  function grailTicketBar() {
    if (window.CardbitBarsPaused) return '';
    const f=state.grailTickets; if (!f) return '';
    const ms=Math.max(0,Date.parse(f.endsAt)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const unit=(x,l)=>'<span class="cbi-u"><b>'+two(x)+'</b><small>'+l+'</small></span>';
    const art='<span class="cbt-burst cbt-grailticket"><img alt="" src="'+esc(wrapperThumb({id:'grail'}))+'" decoding="async"></span>';
    const odds=(state.packs||[]).filter(p=>f.oneIn?.[p.id]&&!p.staffTest).sort((a,b)=>f.oneIn[a.id]-f.oneIn[b.id]).map(p=>esc(packTitle(p).replace(/ Edition$| Pack$/,''))+' 1 in '+number(f.oneIn[p.id])).join(' · ');
    return '<section class="cbi-bar cbi-topup cbi-grailticket" aria-label="'+esc(f.title)+'"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">Today Only · Ends at Midnight CT</p><h2>'+esc(f.title)+'</h2>'+
      '<p class="cbi-text"><b>'+number(f.total)+' Free Grail Packs</b> Are Hidden in Paid Packs. <b>'+number(f.left)+' Left</b>.</p>'+
      '<div class="cbx-row"><details class="cbx-odds"><summary>Odds</summary><p>'+odds+'</p><p>Bigger Packs Have Better Odds. Each Pack Rolls Once, on Our Server. When They\'re Gone, They\'re Gone.</p></details></div></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(f.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<a class="cb-primary cbi-go" href="#cb-pack-counter">Open a Pack'+icon('arrow',16)+'</a></div></section>';
  }
  /* The pack page's line for it, with this pack's odds. */
  function freePackNote(pack) {
    const f=site()&&state?.freePackChance, n=f&&Date.parse(f.endsAt)>Date.now()&&Number(f.oneIn?.[pack.id]);
    return n ? '<p class="cb-spotlight cb-freepack"><b>Free Pack Chance</b> <span>1 in '+number(n)+' Comes With a Free Random Pack</span></p>' : '';
  }
  function grailTicketNote(pack) {
    const f=site()&&state?.grailTickets, n=f&&Date.parse(f.endsAt)>Date.now()&&Number(f.oneIn?.[pack.id]);
    return n ? '<p class="cb-spotlight cb-freepack"><b>Grail Ticket</b> <span>1 in '+number(n)+' Hides a Free Grail Pack</span></p>' : '';
  }
  /* SITE: Mystery Bonus bar (Trevor, Dec 31 2026, for Sun Jan 3). state.mysteryBonus carries the exact odds the server rolls. */
  function mysteryBar() {
    if (window.CardbitBarsPaused) return '';
    const m=state.mysteryBonus; if (!m) return '';
    const f=state.account?.firstTopup; if (f?.boost&&!f.stacks&&!(Date.parse(f.endsAt)<=Date.now())) return ''; // Double Cardbits takes its place
    const ms=Math.max(0,Date.parse(m.endsAt)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const unit=(x,l)=>'<span class="cbi-u"><b>'+two(x)+'</b><small>'+l+'</small></span>';
    const art='<span class="cbt-burst cbt-mystery"><img alt="" src="/site/img/events/present.webp" width="640" height="640" decoding="async"><b>?</b></span>';
    return '<section class="cbi-bar cbi-topup cbi-mystery" aria-label="Mystery Bonus"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">'+(m.allDay?'Today':'Tonight')+' Only · Ends at Midnight CT</p><h2>Mystery Bonus</h2>'+
      '<p class="cbi-text">Top Up $'+number(m.minDollars)+'+ and Open a Box With <b>10% to 50% Bonus Cardbits</b>.</p>'+
      '<div class="cbx-row"><details class="cbx-odds"><summary>Odds</summary><p>'+m.odds.map(o=>'+'+o.pct+'%: '+o.chance+'% Chance').join(' · ')+'</p><p>Every Top-Up Gets Its Own Roll, on Our Server. No Limit.</p></details></div></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(m.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<button type="button" class="cb-primary cbi-go" data-cb-buy-cardbits>Buy Cardbits'+icon('arrow',16)+'</button></div></section>';
  }
  /* SITE: 12 Days of Cardbit deal bar above the packs (Trevor, Dec 21 2026: "change the holiday event banner that
     currently says 2x XP to a slim banner like the event banners that explains today's bonus"). state.holidayDeal comes
     from the live 12 Days SiteEvent (holidayDealView). Gift art is the ChatGPT-made holiday gift icon. */
  function holidayBar() {
    if (window.CardbitBarsPaused) return '';
    const h=state.holidayDeal; if (!h) return '';
    const ms=Math.max(0,Date.parse(h.endsAt)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const unit=(x,l)=>'<span class="cbi-u"><b>'+two(x)+'</b><small>'+l+'</small></span>';
    /* Trevor, Dec 21 2026: the gift "doesn't make sense" for Double XP -> a ChatGPT-made 2X XP boost icon for that deal. */
    /* Trevor, Dec 22 2026: Mega Giveaway entries deals show the ChatGPT-made entry ticket (same one as the Holiday page). */
    const artSrc='/site/img/holiday/v2/'+({double_xp:'icon-2x-xp',mega_entries:'icon-ticket'}[h.kind]||'icon-gift')+'.webp';
    const art='<span class="cbt-burst cbt-holiday"><img alt="" src="'+artSrc+'" width="256" height="256" decoding="async"></span>';
    return '<section class="cbi-bar cbi-topup cbi-holiday" aria-label="Today\'s Holiday Deal"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">12 Days of Cardbit'+(h.day?' · Day '+esc(h.day):'')+' · Today Only</p><h2>'+esc(h.title)+'</h2>'+
      '<p class="cbi-text"><b>'+esc(h.deal)+'.</b> '+esc(h.how)+'</p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(h.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<a class="cb-primary cbi-go" href="/holiday">All Deals'+icon('arrow',16)+'</a></div></section>';
  }
  /* SITE: Pack Pass first month off bar above the packs (Trevor, Dec 21 2026: "one more banner for the pack pass
     discount"). state.passDiscount comes from the live pass_discount SiteEvent, only for visitors who can still use it. */
  function passOffBar() {
    if (window.CardbitBarsPaused) return '';
    const d=state.passDiscount; if (!d) return '';
    const ms=Math.max(0,Date.parse(d.endsAt)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const unit=(x,l)=>'<span class="cbi-u"><b>'+two(x)+'</b><small>'+l+'</small></span>';
    const usd=c=>'$'+(c/100).toFixed(2);
    const p=(d.prices||[]).map(x=>esc(x.name)+' <b>'+usd(x.off)+'</b>').join(' · ');
    const art='<span class="cbt-burst cbt-pass"><img alt="" src="/site/img/pass/emotes/latch-gold-legend.svg" width="128" height="128" decoding="async"></span>';
    return '<section class="cbi-bar cbi-topup cbi-passoff" aria-label="Pack Pass First Month Off"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">'+(d.allDay?'Today':'Tonight')+' Only · Ends at Midnight CT</p><h2>'+esc(d.pct)+'% Off Your First Pack Pass Month</h2>'+
      '<p class="cbi-text">'+p+' for your first month, with every monthly Cardbit and up to <b>+25% Bonus Cardbits</b>.</p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(d.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<a class="cb-primary cbi-go" href="/pass">Join Pack Pass'+icon('arrow',16)+'</a></div></section>';
  }
  /* SITE: New Year's Eve Party Poppers bar (Dec 31 2026). state.party comes from partyView: the prizes, who holds what and
     the odds are exactly what the server rolls. */
  function partyBar() {
    if (window.CardbitBarsPaused) return '';
    const p=state.party; if (!p) return '';
    const live=!!p.live, to=live?p.endsAt:p.startsAt, ms=Math.max(0,Date.parse(to)-Date.now()), two=v=>String(v).padStart(2,'0');
    if (!ms) return '';
    const unit=(v,l)=>'<span class="cbi-u"><b>'+two(v)+'</b><small>'+l+'</small></span>';
    const hour=t=>new Date(t).toLocaleTimeString('en-US',{hour:'numeric',timeZone:'America/Chicago'});
    const prizes=p.prizes||[], ins=prizes.filter(x=>x.state==='in'), next=prizes.find(x=>x.state==='next'), show=ins.length?ins:next?[next]:[];
    const chip=show.slice(0,2).map(x=>'<span class="cbpb-prize'+(x.state==='in'?' is-in':'')+'">'+(x.image?'<img alt="" src="'+esc(x.image)+'" loading="lazy" decoding="async">':'')+'<span><small>'+(x.state==='in'?'In Now':'Next at '+hour(x.at))+'</small><b>'+esc(x.title)+'</b></span></span>').join('')+(ins.length>2?'<span class="cbpb-more">+'+(ins.length-2)+' More In</span>':'');
    const done=prizes.length&&!show.length?'<span class="cbpb-more"><b>Every Big Prize Was Found.</b> Poppers Go Until Midnight.</span>':'';
    const odds='<details class="cbx-odds"><summary>Odds</summary><p>'+(p.odds||[]).map(o=>'<span><b>'+esc(o.name)+':</b> '+esc(o.text)+'</span>').join('<br>')+'</p><p>Each Popper Holds One Thing, Picked Once by Our Server. A Big Prize That Isn\'t Found Stays In With the Next One.</p></details>';
    return '<section class="cbi-bar cbi-topup cbi-party" aria-label="New Year\'s Eve Party Poppers"><div class="cbi-art" aria-hidden="true"><span class="cbt-burst cbt-popper"><img alt="" src="/site/img/events/popped.webp" width="512" height="512" decoding="async"></span></div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">New Year\'s Eve · '+(live?'Ends at Midnight CT':'Starts at '+hour(p.startsAt)+' CT')+'</p><h2>Party Poppers</h2>'+
      '<p class="cbi-text">Every Paid Pack Comes With a <b>Party Popper</b>'+(show.length?', and a <b>Big Prize</b> Goes In Every Hour':'')+'.</p><div class="cbpb-row">'+chip+done+odds+'</div></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="'+(live?'Time Left':'Starts In')+'" data-cb-countdown="'+esc(to)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<a class="cb-primary cbi-go" href="#cb-pack-counter">Open a Pack'+icon('arrow',16)+'</a></div></section>';
  }
  /* SITE: Christmas Eve bar above the packs (Trevor, Dec 22 2026: Golden Ticket "we can display 5 prizes, and the golden
     ticket can be used to pick any slab"; Sealed Pack Drop on every pack; both weighted by the pack's price).
     state.xmasEve comes from xmasView: what's left and each pack's odds are exactly what the server rolls. */
  function xmasBar() {
    if (window.CardbitBarsPaused) return '';
    const x=state.xmasEve; if (!x) return '';
    const t=x.ticket, d=x.drop, mine=t&&t.mine&&t.mine.unused>0;
    const live=!!x.live, to=live?x.endsAt:x.startsAt;
    const ms=Math.max(0,Date.parse(to)-Date.now()), two=v=>String(v).padStart(2,'0');
    if (!ms&&!mine) return '';
    const unit=(v,l)=>'<span class="cbi-u"><b>'+two(v)+'</b><small>'+l+'</small></span>';
    const n=v=>Number(v||0).toLocaleString('en-US');
    const packName=id=>{ const p=(state.packs||[]).find(q=>q.id===id); return p?String(p.title||'').replace(/ Pack$/,''):id; };
    const oddsOf=o=>(o||[]).slice().sort((a,b)=>a.oneIn-b.oneIn).map(r=>esc(packName(r.packId))+' 1 in '+n(r.oneIn)).join(' · ');
    const slabs=(t&&t.featured||[]).map(f=>'<span class="cbx-slab" title="'+esc(f.title)+'"><img alt="" src="'+esc(f.image||'')+'" loading="lazy" decoding="async"></span>').join('');
    const art='<span class="cbt-burst cbt-golden"><img alt="" src="/site/img/events/golden-ticket.webp" width="512" height="512" decoding="async"></span>';
    const left=[t?(t.left>0?'<b>'+n(t.left)+' of '+n(t.total)+' Tickets Left</b>':'<b>All Tickets Found</b>'):'',d?(d.left>0?'<b>'+n(d.left)+' Packs Left</b>':'<b>All Packs Dropped</b>'):''].filter(Boolean).join(' · ');
    const text=mine?'You Have <b>'+n(t.mine.unused)+' Golden Ticket'+(t.mine.unused>1?'s':'')+'</b>. Pick Any Slab by '+esc(new Date(Date.parse(t.claimEndsAt)-1).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'America/Chicago'}))+'.'
      :'Any Paid Pack Can Hide a <b>Golden Ticket</b> or a <b>Sealed Pack</b>. '+left+'.';
    const odds=(t||d)?'<details class="cbx-odds"><summary>Odds</summary>'+(t?'<p><b>Golden Ticket:</b> '+oddsOf(t.odds)+'</p>':'')+(d?'<p><b>Sealed Pack:</b> '+oddsOf(d.odds)+'</p>':'')+'<p>Bigger Packs Have Better Odds. Each Pack Rolls Once, on Our Server. When They\'re Gone, They\'re Gone.</p></details>':'';
    const cta=mine?'<button type="button" class="cb-primary cbi-go" data-cb-golden-pick>Use Your Golden Ticket'+icon('arrow',16)+'</button>':'<a class="cb-primary cbi-go" href="#cb-pack-counter">Open a Pack'+icon('arrow',16)+'</a>';
    return '<section class="cbi-bar cbi-topup cbi-xmas" aria-label="Golden Tickets"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">'+(mine?'Golden Ticket':(live?'Today Only · Ends at Midnight CT':'Staff Preview · Starts at '+new Date(x.startsAt).toLocaleTimeString('en-US',{hour:'numeric',timeZone:'America/Chicago'}).replace('12 AM','Midnight')+' CT'))+'</p><h2>'+(mine?'Pick Your Slab':'Golden Tickets & Sealed Pack Drops')+'</h2>'+
      '<p class="cbi-text">'+text+'</p>'+((slabs||!mine)?'<div class="cbx-row">'+(slabs?'<div class="cbx-slabs" aria-label="Golden Ticket Vault">'+slabs+'</div><span class="cbx-pick"><b>'+n(t.vaultCount)+' Slab'+(t.vaultCount===1?'':'s')+'</b> to Pick From</span>':'')+(mine?'':odds)+'</div>':'')+'</div>'+
      '<div class="cbi-side">'+(ms&&!mine?'<div class="cbi-clock" role="timer" aria-label="'+(live?'Time Left':'Starts In')+'" data-cb-countdown="'+esc(to)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>':'')+cta+'</div></section>';
  }
  /* SITE: Chase Frenzy bar above the packs (Trevor, Dec 23 2026: "Is there a banner for the chase frenzy?" -> "Yeah"). In the
     approved Golden Ticket bar's compact shape: one line of text, then the chases by round as small pictures that open
     their pack. state.frenzy comes from frenzyView (SITE_BOX_HUNT), so it only ever shows chases that are loaded. The bar
     moves itself from "Starts at" to each round (frenzyTick), and a pulled chase is marked from the 30 s chase poll. */
  let frenzyFloor=0; // the bar's clock runs on server time: once it hits zero, a slow device clock can't hold the round back
  function frenzyNow() {
    const f=state?.frenzy; if (!f||!f.chases?.length) return null;
    const t=Math.max(Date.now(),frenzyFloor), at=x=>Date.parse(x), polled=window.CardbitDrop?.spotlights?.()||[];
    const chases=f.chases.map(c=>({...c, found:c.state==='found'||polled.some(s=>s.id===c.id&&s.state==='found')}));
    const edges=[...new Set(chases.flatMap(c=>[at(c.startsAt),at(c.endsAt)]))].sort((a,b)=>a-b);
    const rounds=edges.slice(0,-1).map((from,i)=>({from, to:edges[i+1], items:chases.filter(c=>at(c.startsAt)<=from&&at(c.endsAt)>=edges[i+1]).sort((a,b)=>at(b.startsAt)-at(a.startsAt)||at(a.endsAt)-at(b.endsAt))})).filter(r=>r.items.length);
    const next=rounds.findIndex(r=>t<r.to); // the round running now, or the first one still to come
    if (next<0) return null;
    const live=t>=rounds[next].from;
    if (live&&next===rounds.length-1&&rounds[next].items.every(c=>c.found)) return null; // everything was pulled
    return {title:f.title, rounds, next, live, key:next+(live?'L':'S')+chases.filter(c=>c.found).map(c=>c.id).join()};
  }
  function frenzyBar() {
    if (window.CardbitBarsPaused) return '';
    const z=frenzyNow(); if (!z) return '';
    const {rounds,next,live}=z, cur=rounds[next], single=rounds.every(r=>r.items.length===1), to=live?cur.to:cur.from, ms=Math.max(0,to-Date.now()), two=v=>String(v).padStart(2,'0');
    const unit=(v,l)=>'<span class="cbi-u"><b>'+two(v)+'</b><small>'+l+'</small></span>';
    const hour=x=>new Date(x).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'}).replace(':00','');
    const packOf=c=>(state.packs||[]).find(p=>p.id===c.packId), shortPack=c=>{ const p=packOf(c); return p?packTitle(p).replace(/ Edition$| Pack$/,''):''; };
    const join=a=>a.length>1?a.slice(0,-1).join(', ')+' + '+a[a.length-1]:a[0]||'';
    const left=[...new Map(rounds.slice(next).flatMap(r=>r.items).filter(c=>!c.found).map(c=>[c.id,c])).values()];
    const open=cur.items.filter(c=>!c.found), pics=(live&&open.length?open:left).map(c=>safeImage(c.image)).filter(Boolean);
    const cycle=pics.length===2||pics.length===3?[...pics,...pics,...pics].slice(0,6):pics;
    const art='<span class="cbd-cycle'+(cycle.length<2?' cbf-one':'')+'" style="--n:'+cycle.length+'">'+cycle.map((u,i)=>'<img alt=""'+slabSizes(u,BAR_ART)+' src="'+esc(u)+'" style="--i:'+i+'" decoding="async">').join('')+'</span>';
    const word=['No','One','Two','Three','Four','Five','Six','Seven','Eight'][left.length]||left.length;
    const packs=[...new Set(left.map(shortPack).filter(Boolean))].sort((a,b)=>/Box$/.test(a)-/Box$/.test(b)).map(n=>/Box$/.test(n)?'the '+n:n);
    const day=Number(new Date(cur.from).toLocaleTimeString('en-US',{hour:'numeric',hourCycle:'h23',timeZone:'America/Chicago'}))<17?'Today':'Tonight';
    const gone=live&&single&&!open.length&&rounds[next+1]; // pulled early: the clock already runs to the next chase
    const text=!live?'<b>'+word+' Big Chase'+(left.length===1?'':'s')+'</b> in '+esc(join(packs))+'.'
      :open.length?(single?'<b>'+esc(open[0].label)+'</b> Is in '+esc(shortPack(open[0])||'Its')+' Packs.':'<b>In Packs Now:</b> '+esc(join(open.map(c=>c.label)))+'.')
      :single?'<b>'+esc(cur.items[0].label)+'</b> Was Pulled.'+(gone?' <b>'+esc(rounds[next+1].items[0].label)+'</b> Is Next.':'')
      :'<b>Every Chase This Round Was Pulled.</b>'+(rounds[next+1]?' The Next Round Starts at '+hour(rounds[next+1].from)+' CT.':'');
    const kicker=!live?day+' · Starts at '+hour(cur.from)+' CT':gone?'Pulled · Next Chase at '+hour(rounds[next+1].from)+' CT':next===rounds.length-1?'Live Now · Final '+(single?'Chase':'Round'):'Live Now · '+(single?'Chase':'Round')+' '+(next+1)+' of '+rounds.length;
    const row=rounds.slice(next,next+4).map((r,i)=>'<span class="cbf-round'+(live&&!i&&!gone?' is-live':'')+'"><b>'+(live&&!i?(gone?'Pulled':'Now'):hour(r.from))+'</b>'+r.items.filter(c=>safeImage(c.image)).map(c=>
      link('packs/'+enc(c.packId),'<img alt="" loading="lazy" decoding="async"'+slabSizes(safeImage(c.image),BAR_TILE)+' src="'+esc(safeImage(c.image))+'">','cbf-item'+(c.found?' is-found':''),'title="'+esc(c.label)+'" aria-label="'+esc(c.label+(c.found?', Already Pulled':'')+' in '+(shortPack(c)||'Its Pack'))+'"')).join('')+'</span>').join('');
    return '<section class="cbi-bar cbi-topup cbi-frenzy" data-frenzy="'+esc(z.key)+'" aria-label="'+esc(z.title)+'"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">'+esc(kicker)+'</p><h2>'+esc(z.title)+'</h2><p class="cbi-text">'+text+'</p><div class="cbf-row">'+row+'</div></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="'+(gone?'Next Chase In':live?'Round Ends In':'Starts In')+'" data-cb-countdown="'+new Date(to).toISOString()+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<a class="cb-primary cbi-go" href="#cb-pack-counter">Open a Pack'+icon('arrow',16)+'</a></div></section>';
  }
  function frenzyTick() {
    const el=!document.hidden&&root?.querySelector('.cbi-frenzy'); if (!el) return;
    if (el.classList.contains('is-over')) frenzyFloor=Math.max(frenzyFloor,Date.parse(el.querySelector('[data-cb-countdown]')?.dataset.cbCountdown)||0);
    const z=frenzyNow(); if (z&&z.key===el.dataset.frenzy) return;
    const box=document.createElement('div'); box.innerHTML=z?half(frenzyBar()):'';
    if (box.firstElementChild) el.replaceWith(box.firstElementChild); else el.remove();
  }
  const half=html=>html.replace('<section class="cbi-bar ','<section class="cbi-bar cbi-half ');
  setInterval(frenzyTick,1000);
  /* SITE: Pick a Present bar above the packs (Trevor, Dec 21 2026, for Dec 22: "pick a present. It will work similarly
     to the stocking stuffer, just gives the player a choice"). state.present comes from the live pack_present SiteEvent. */
  function presentBar() {
    if (window.CardbitBarsPaused) return '';
    const st=state.present; if (!st) return '';
    const ms=Math.max(0,Date.parse(st.endsAt)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const unit=(x,l)=>'<span class="cbi-u"><b>'+two(x)+'</b><small>'+l+'</small></span>';
    // ChatGPT-made present art (Cardbit project, Dec 21 2026), the same one in the picker after each paid pack.
    const art='<span class="cbt-burst cbt-present"><img alt="" src="/site/img/events/present.webp" width="640" height="640" decoding="async"></span>';
    return '<section class="cbi-bar cbi-topup cbi-present" aria-label="Pick a Prize"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">'+(st.allDay?'Today':'Tonight')+' Only · Ends at Midnight CT</p><h2>Pick a Prize</h2>'+
      '<p class="cbi-text">After Every Paid Pack, <b>Pick 1 of 3 Boxes</b>: Sparks, XP, Bonus Cardbits or a <b>Free Pack</b>.</p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="Time Left" data-cb-countdown="'+esc(st.endsAt)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<a class="cb-primary cbi-go" href="#cb-pack-counter">Open a Pack'+icon('arrow',16)+'</a></div></section>';
  }
  /* SITE: Double Giveaway Entries bar above the packs (Trevor, Dec 17 2026: "a promotion on bonus giveaway entries on
     Cardbits since we have better giveaways"). Same bar as the Top-Up Bonus: the Cardbits emblem with "2x", what it is,
     a countdown, Buy Cardbits and See the Prize (opens the Daily Giveaway window). state.giveawayBoost comes from the
     SiteEvent (giveaway_entries); staff and test accounts see it up to 36 h early, marked Staff Preview. */
  function giveawayBoostBar() {
    if (window.CardbitBarsPaused) return ''; // Pause Bars staff switch (Dec 17 2026)
    const g=state.giveawayBoost, x=Math.round(Number(g?.multiplier)||0);
    if (!g||x<2) return '';
    if (g.all) return doubleAllBar(g);
    const to=g.live?g.endsAt:g.startsAt, ms=Math.max(0,Date.parse(to)-Date.now()), two=v=>String(v).padStart(2,'0');
    if (!ms&&!g.live) return '';
    const unit=(v,l)=>'<span class="cbi-u"><b>'+two(v)+'</b><small>'+l+'</small></span>';
    const name=x===3?'Triple':'Double', ct=iso=>new Date(iso).toLocaleString('en-US',{weekday:'long',hour:'numeric',timeZone:'America/Chicago'})+' CT';
    // Trevor, Dec 19 2026: "the giveaway entry banner should have the current giveaway not the cardbit logo".
    const pz=safeImage(g.prize?.image);
    const art=pz?'<span class="cbt-prize cbt-prize-'+esc(g.prize.item||'card')+'"><img alt="" src="'+esc(pz)+'" decoding="async"></span><span class="cbt-pct">'+x+'×</span>'
      :'<span class="cbi-stack"><img alt="" src="/site/fast/brand-emblem.webp" width="109" height="128" decoding="async"></span><span class="cbt-pct">'+x+'×</span>';
    const kicker=g.live?'Limited Event · Ends '+ct(g.endsAt):'Staff Preview · Starts '+ct(g.startsAt);
    // Compact text (Trevor, Dec 18 2026: "about half the size in order to make room for crown rush"); every bar is half size now.
    const compact=true;
    return '<section class="cbi-bar cbi-topup cbi-entries'+(compact?' cbi-compact':'')+'" aria-label="'+name+' Giveaway Entries"><div class="cbi-art" aria-hidden="true">'+art+'</div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">'+esc(kicker)+'</p><h2>'+name+' Giveaway Entries</h2>'+
      (compact?'<p class="cbi-text">Every $1 of Cardbits = <b>'+(10*x)+' Entries</b> (Normally 10). Mail-In Counts '+x+'× Too.</p></div>':'<p class="cbi-text">Every $1 of Cardbits You Buy Earns <b>'+(10*x)+' Daily Giveaway Entries</b> (Normally 10). Free Mail-In Entries Count '+x+'× Too.</p></div>')+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="'+(g.live?'Time Left':'Starts In')+'" data-cb-countdown="'+esc(to)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<div class="cbi-btns"><button type="button" class="cb-primary cbi-go" data-cb-buy-cardbits>Buy Cardbits'+icon('arrow',16)+'</button>'+
      '<button type="button" class="cb-secondary cbi-go2" data-giveaway-open aria-controls="cb-daily-giveaway">See the Prize</button></div></div></section>';
  }
  /* SITE: every action counts twice in both giveaways (Trevor, Dec 30 2026: "double daily giveaway entries and double mew
     entries, but for all actions", "create a banner for that", "Emphasize that buying cardbits is still the focus"). Buying
     leads: the headline number is what $1 adds, Buy Cardbits is the bright button, and the free ways are the last line.
     Burst art made in ChatGPT (Cardbit project). */
  function doubleAllBar(g) {
    const to=g.live?g.endsAt:g.startsAt, ms=Math.max(0,Date.parse(to)-Date.now()), two=v=>String(v).padStart(2,'0');
    if (!ms) return '';
    const unit=(v,l)=>'<span class="cbi-u"><b>'+two(v)+'</b><small>'+l+'</small></span>', mew=!!state.mew;
    return '<section class="cbi-bar cbi-twice" aria-label="Double Giveaway Entries"><div class="cbi-art" aria-hidden="true">'+
      (mew?'<img class="cbtw-mew" alt="" src="https://product-images.tcgplayer.com/fit-in/400x400/717608.jpg" decoding="async">':'')+
      '<img class="cbtw-stack" alt="" src="/site/img/events/topup-stack.webp" decoding="async"><span class="cbtw-x">2×</span></div>'+
      '<div class="cbi-copy"><p class="cbi-kicker">'+(g.live?'Today Only · Ends at Midnight CT':'Staff Preview · Starts at Noon CT')+'</p><h2>Buy Cardbits, Get <em>2× Entries</em></h2>'+
      '<p class="cbi-text"><b>Every $1 = 20 Daily Giveaway'+(mew?' + 20 RGB Mew':'')+' Entries.</b> <span>Every Free Way to Enter Counts 2× Too.</span></p></div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="'+(g.live?'Time Left':'Starts In')+'" data-cb-countdown="'+esc(to)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      '<button type="button" class="cb-primary cbi-go" data-cb-buy-cardbits>Buy Cardbits'+icon('arrow',16)+'</button></div></section>';
  }
  /* SITE: Gold Rush bar above the packs (Trevor, Dec 16 2026: "make a gold rush banner like we did for the other events
     like the box hunt. Showing the new bitbot and the other gold rush promos"). The Box Hunt bar's shape in gold: Prospix
     (animated Hyped idle) in front of the Gold wrapper, the mission, the signed-in customer's progress, tonight's other
     deals as chips (each only while its event is live, from state.goldRush.deals), a countdown and a button to Gold. */
  function goldRushBar() {
    if (window.CardbitBarsPaused) return ''; // Pause Bars staff switch (Dec 17 2026)
    // Crown Rush (Dec 18 2026) reuses this bar: name, pack, BitBot and theme come from state.goldRush. Staff preview before
    // the Crown launch: the pack isn't on the shelf yet, so a bare {id} stub draws the wrapper.
    const g=state.goldRush, p=g&&((state.packs||[]).find(x=>x.id===g.packId)||(g.preview?{id:g.packId}:null));
    if (!g||!p) return '';
    const to=g.preview?g.startsAt:g.endsAt, ms=Math.max(0,Date.parse(to)-Date.now()), two=x=>String(x).padStart(2,'0');
    if (!ms) return '';
    const unit=(v,l)=>'<span class="cbi-u"><b>'+two(v)+'</b><small>'+l+'</small></span>';
    const name=g.name||'Gold Rush', pk=g.packName||'Gold', bot=g.bitbot?.name||'Prospix';
    // Short chips (Trevor, Dec 16 2026 12:38 PM CT: "clean up the banner"), each only while its deal is live.
    const d=g.deals||{}, x=n=>String(Number(n))+'×';
    const chips=[d.salePct?d.salePct+'% Off '+pk:'', d.xp?x(d.xp)+' XP':'', d.sparks?x(d.sparks)+' Sparks':''/* no spin chip: it read like a free Gold Pack (Trevor, Dec 16 2026 1:01 PM CT) */]
      .filter(Boolean).map(t=>'<span class="cbr-chip">'+esc(t)+'</span>').join('');
    const goal=Number(g.goal)||5, have=Math.min(goal,Number(g.progress)||0), done=state.account&&have>=goal;
    const prog=state.account&&g.progress!=null?'<div class="cbr-prog" role="progressbar" aria-label="'+esc(name)+' Progress" aria-valuemin="0" aria-valuemax="'+goal+'" aria-valuenow="'+have+'">'+
      '<span class="cbr-steps">'+Array.from({length:goal},(_,i)=>'<i'+(i<have?' class="on"':'')+'></i>').join('')+'</span>'+
      '<b>'+(done?esc(bot)+' Unlocked! Claim It in Missions':have+' of '+goal+' Opened')+'</b></div>':'';
    const art='<img class="cbr-pack" alt="" src="'+esc(wrapperThumb(p))+'" decoding="async"><span class="cbr-medal"><img class="cbr-bot" alt="" src="'+esc(safeImage(g.bitbot?.art)||'')+'" decoding="async"></span>';
    const kicker=g.preview?'Staff Preview · Starts '+new Date(g.startsAt).toLocaleString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'})+' CT':'Tonight Only · Limited Event';
    return '<section class="cbi-bar cbi-rush'+(g.theme==='crown'?' cbi-rush-crown':'')+'" aria-label="'+esc(name)+'">'+link('packs/'+enc(p.id),art,'cbi-art','tabindex="-1" aria-hidden="true"')+
      '<div class="cbi-copy"><p class="cbi-kicker">'+esc(kicker)+'</p><h2>'+esc(name)+'</h2>'+
      '<p class="cbi-text">Open <b>'+goal+' Paid '+esc(pk)+' Packs</b> to Unlock <b>'+esc(bot)+'</b>, a BitBot Exclusive to This Event.</p>'+
      (chips?'<div class="cbr-chips">'+chips+'</div>':'')+prog+'</div>'+
      '<div class="cbi-side"><div class="cbi-clock" role="timer" aria-label="'+(g.preview?'Starts In':'Time Left')+'" data-cb-countdown="'+esc(to)+'">'+unit(Math.floor(ms/3600000),'Hrs')+unit(Math.floor(ms%3600000/60000),'Min')+unit(Math.floor(ms%60000/1000),'Sec')+'</div>'+
      link('packs/'+enc(p.id),'Open '+esc(pk)+' Packs'+icon('arrow',16),'cb-primary cbi-go cbr-go')+'</div></section>';
  }
  /* SITE: the event bars above the packs (Trevor, Dec 18 2026 8:51 AM CT: "All of these banners should be half the size ...
     we may need to figure out a way to only show two at a time, maybe drop the giveaway entries one while this is running").
     Every bar is half size (.cbi-half), except Slab Invasion, which keeps its full-size bar (Trevor, Dec 19 2026 3:52 PM CT:
     "the slim one doesnt look good just use the old one"). At most two show: Double Giveaway Entries steps aside first, then the lowest of
     Rush > Pack Chase/Box Hunt > Slab Invasion > Top-Up Bonus. Page order stays as before. */
  function eventBars() {
    const bars=[['xmas',xmasBar()],['grail',grailTicketBar()],['mystery',mysteryBar()],['party',partyBar()],['frenzy',frenzyBar()],['topup',topupBonusBar()],['stock',stockingBar()],['surge',surgeBar()],['freepack',freePackBar()],['present',presentBar()],['deals',nightDealsBar()],['entries',giveawayBoostBar()],['rush',goldRushBar()],['inv',invasionBar()],['hunt',boxHuntBar()]].filter(b=>b[1]);
    let show=bars;
    if (show.length>2) show=show.filter(b=>b[0]!=='entries');
    // Trevor, Dec 20 2026 10:23 AM CT: "make sure that either bar replaces the double giveaway bar while they're live":
    // the gold (15%+) Top-Up Bonus bar or a Box Hunt bar hides Double Giveaway Entries.
    if (show.some(b=>b[0]==='hunt'||(b[0]==='topup'&&b[1].includes(' cbi-gold"')))) show=show.filter(b=>b[0]!=='entries');
    if (show.length>2) { const rank=['xmas','grail','mystery','party','frenzy','rush','hunt','freepack','present','stock','surge','deals','inv','topup'], keep=new Set(show.map(b=>b[0]).sort((a,b)=>rank.indexOf(a)-rank.indexOf(b)).slice(0,2)); show=show.filter(b=>keep.has(b[0])); }
    // Double XP + Double Sparks (Dec 27 2026): Trevor asked for its own bar, so it doesn't count toward the two either.
    const db=state.giveawayBoost?.all&&state.bigRestock&&show.length>1?'':doubleBar(); if (db) { // never four bars: Massive Restock, Power Surge and the entries bar leave no room
      const i=show.findIndex(b=>b[0]==='topup'); show=[...show.slice(0,i+1),['double',db],...show.slice(i+1)]; }
    if (state.giveawayBoost?.all) show=[...show.filter(b=>b[0]==='entries'),...show.filter(b=>b[0]!=='entries')]; // first in the row: buying Cardbits is the focus (Trevor, Dec 30 2026)
    // One wrapper (Trevor, Dec 18 2026 10:55 AM CT: "too much empty space between the two banners"): the home stack is a
    // grid with a 72px row gap, so two loose bars sat 82px apart; inside one item they sit 10px apart.
    // The 12 Days deal bar (Dec 21 2026) took over from the top holiday ribbon, so it doesn't count toward the two.
    // Pack Pass first month off (Dec 21 2026): Trevor asked for its own bar tonight, on top of the others.
    // Massive Restock (Trevor, Dec 29 2026: "So it will have 3 tonight"): on top of the two, closest to the packs.
    // Friday Five (Dec 30 2026): under the Top-Up Bonus, never counted toward the two. Massive Restock waits when that would make four.
    const ff=fridayBar(); if (ff) { const i=show.findIndex(b=>b[0]==='topup'); show=[...show.slice(0,i+1),['friday',ff],...show.slice(i+1)].map(b=>b[0]==='topup'?[b[0],b[1].replace(' cbi-gold"',' cbi-gold cbi-gold-low"')]:b); } // three bars: the gold one is low on phones
    const rb=ff&&show.length>2?'':restockBar(); if (rb) show=show.concat([['restock',rb]]);
    const pb=passOffBar(); if (pb) show=show.concat([['passoff',pb]]);
    const hb=holidayBar(); if (hb) show=show.concat([['holiday',hb]]);
    // Monday Madness (Dec 28 2026): the countdown to it, then its own banner. First in the row, never counted toward the two, so no
    // other bar steps aside for it.
    const mb=lurkBar()||madnessBar(); if (mb) show=[['madness',mb],...show];
    return show.length?'<div class="cbi-bars">'+show.map(b=>b[0]==='madness'||b[0]==='inv'||/ cbi-gold[" ]/.test(b[1])?b[1]:half(b[1])).join('')+'</div>':'';
  }
  const heroLitePhone = (() => {
    let full = false;
    try { const q = new URLSearchParams(location.search).get('hero'); if (q === 'full') localStorage.setItem('cbHeroFull', '1'); else if (q === 'lite') localStorage.removeItem('cbHeroFull'); full = localStorage.getItem('cbHeroFull') === '1'; } catch (e) {}
    const phone = !!(window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches);
    return () => phone && !full;
  })();
  const HERO_LITE_SLIDE = 7, HERO_LITE_HOLD = 6.5;
  // Phones: a slide moves on 0.3 s after its scene holds, so no frozen second or two at the end (Trevor, Dec 16 2026 6:21 PM).
  const heroSlideSecs = sc => heroLitePhone() ? Math.min(sc?.duration || 8, sc?.holdAt ? sc.holdAt + .3 : HERO_LITE_SLIDE) : (sc?.duration || 8);
  function heroSlides() {
    const giveawayButton = document.querySelector('script[data-cardbit-entry]')
      ? '<button type="button" class="cb-primary" data-giveaway-open aria-controls="cb-daily-giveaway" aria-expanded="false">Enter Now'+icon('arrow',17)+'</button>' : '';
    const title = root.dataset.headline?.trim();
    const custom = title && !['meet your next pull.', 'digital packs. real cards.', 'digital packs real cards'].includes(title.toLowerCase());
    const headline = custom ? esc(displayTitle(title)) : 'Digital Packs<br><em>Cards You Own</em>';
    const howURL = (root.dataset.howUrl || '').trim();
    const external = /^https:\/\//i.test(howURL);
    const rewards = root.dataset.rewardsView ? '<a class="cb-primary" href="'+esc(root.dataset.rewardsView)+'">See Your Level'+icon('arrow',17)+'</a>' : '';
    const step = (n, label, short) => '<button type="button" class="cbh-how-step" data-how-step aria-pressed="'+(n===1)+'"><b>'+n+'</b><span>'+label+'</span><span class="cbh-how-short" aria-hidden="true">'+short+'</span></button>';
    return [
      /* SITE (Trevor, Dec 14 2026 5:05 PM CT: first banner) */...invasionSlide(),
      {name:'Digital Packs, Cards You Own', kind:'packs', html:
        '<div class="cbh-copy"><h1>'+headline+'</h1><p>Ship Your Favorites or Sell Eligible Cards for Cardbits.</p>'+
        '<div class="cb-actions"><a class="cb-primary" href="#cb-pack-counter">Explore Packs'+icon('arrow',17)+'</a></div></div>'},
      /* SITE */...(site() && root.dataset.whatnotBonus ? [{name:'Whatnot Welcome Bonus', kind:'whatnot', html:
        '<div class="cbh-copy"><p class="cbh-kicker">Poke-Collect\'s Whatnot Shop</p><h2>Get <span class="cbh-count" data-count-to="2000">2,000</span> Bonus Cardbits</h2>'+
        '<p>Join Whatnot With Poke-Collect\'s $25 Invite, Buy Anything From Poke-Collect\'s Whatnot Shop, Then Claim Your Bonus Here.</p>'+
        '<div class="cb-actions"><a class="cb-primary" href="'+esc(root.dataset.whatnotBonus)+'">Claim Your Bonus'+icon('arrow',17)+'</a></div>'+
        '<p class="cbh-fine">New Whatnot Buyers. One Per Account. 18+. Staff Confirm Each Order.</p></div>'}] : []),
      {name:'Daily Giveaway', kind:'giveaway', html:
        '<div class="cbh-copy"><p class="cbh-kicker">Daily Giveaway</p><h2 data-giveaway-prize-head>Win <span class="cbh-bits">'+(asset('brand-emblem.png') ? '<img src="'+esc(asset('brand-emblem.png'))+'" alt="" width="22" height="26">' : '')+'<span class="cbh-count" data-count-to="10000">10,000</span></span> Cardbits</h2>'+
        '<p class="cbh-clock">Next Draw In <b data-draw-clock>--:--:--</b></p><div class="cb-actions">'+giveawayButton+'</div>'+
        '<p class="cbh-fine">No Purchase Necessary. <a href="/official-rules">Official Rules</a>.</p></div>'},
      {name:'Levels and Rewards', kind:'levels', html:
        '<div class="cbh-copy"><p class="cbh-kicker">Levels &amp; Rewards</p><h2>Level Up as You Collect</h2>'+
        '<p>Earn XP From Every Pack and Daily Check-In. Each Tier Unlocks a Bigger Daily Spin.</p><div class="cb-actions">'+rewards+'</div></div>'},
      {name:'How It Works', kind:'how', html:
        '<div class="cbh-copy"><p class="cbh-kicker">New Here?</p><h2>How Cardbit Works</h2>'+
        '<div class="cb-actions">'+link('demo/mystery','Try a Demo Opening'+icon('arrow',17),'cb-primary')+'</div>'+
        (external ? '<p class="cbh-fine"><a href="'+esc(howURL)+'" target="_blank" rel="noopener">Watch the Video</a></p>' : '')+'</div>'+
        '<div class="cbh-how-steps" role="group" aria-label="How It Works Steps">'+step(1,'Get Cardbits','Cardbits')+step(2,'Open a Pack','Open')+step(3,'Keep or Sell','Keep/Sell')+step(4,'Ship Home','Ship')+'</div>'+
        '<div class="cbh-how-toggle" data-how-toggle hidden><button type="button" data-mode="keep" aria-pressed="true">Keep in Vault</button><button type="button" data-mode="sell" aria-pressed="false">Sell for Cardbits</button></div>'}
    ];
  }
  function heroCarousel() {
    /* Lighter phone banner (Trevor, Dec 16 2026 5:36 PM: "make a significantly lighter version of that banner, potentially
       cut some of the slides, and shorten the duration of the animation"). Touch phones skip the two longest scenes (Levels
       and How It Works, 10 s and 18 s of drawing), and each remaining scene plays its opening (to its composed moment) and
       then holds that frame, moving on after ~7 s. Computers keep every slide at full length. ?hero=full shows phones the
       full banner (remembered in this browser; ?hero=lite goes back). */
    const slides = heroSlides().filter(sl => !heroLitePhone() || !/^(levels|how)$/.test(sl.kind));
    const artBack = safeImage(root.dataset.art);
    const background = artBack ? ' style="--cb-showroom:url(&quot;'+esc(artBack)+'&quot;)"' : '';
    return '<section class="cbh" aria-roledescription="carousel" aria-label="Cardbit Highlights" data-hero-carousel'+background+'>'+
      '<div class="cbh-track">'+slides.map((slide,i)=>'<div class="cbh-slide cbh-'+slide.kind+(i===0?' is-active':'')+'" role="group" aria-roledescription="slide" aria-label="'+(i+1)+' of '+slides.length+': '+esc(slide.name)+'" data-slide="'+i+'"'+(i?' inert':'')+'><div class="cb-wrap cbh-inner">'+slide.html+'</div></div>').join('')+'</div>'+
      '<div class="cbh-controls"><button type="button" class="cbh-arrow" data-hero-prev aria-label="Previous Slide">'+icon('arrow',16)+'</button>'+
      '<div class="cbh-dots">'+slides.map((slide,i)=>'<button type="button" class="cbh-dot" data-hero-dot="'+i+'" aria-label="Show Slide '+(i+1)+': '+esc(slide.name)+'"'+(i===0?' aria-current="true"':'')+'><i></i></button>').join('')+'</div>'+
      '<button type="button" class="cbh-arrow cbh-next" data-hero-next aria-label="Next Slide">'+icon('arrow',16)+'</button>'+
      '<button type="button" class="cbh-pause" data-hero-pause aria-label="Pause Slides">'+icon('pause',14)+'</button></div>'+
      '<div class="cbh-hint" aria-hidden="true">'+icon('back',16)+'<span>Swipe for More</span></div></section>';
  }
  function mountHero(signal) {
    const box = root.querySelector('[data-hero-carousel]');
    if (!box) return;
    const track = box.querySelector('.cbh-track');
    const slides = [...box.querySelectorAll('.cbh-slide')], dots = [...box.querySelectorAll('[data-hero-dot]')];
    const pauseBtn = box.querySelector('[data-hero-pause]'), hint = box.querySelector('.cbh-hint'), nextBtn = box.querySelector('[data-hero-next]');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let index = 0, userPaused = motion.matches, hovering = false, focused = false, countTimer = 0, onScreen = true;
    let elapsed = 0, last = 0, raf = 0, preloaded = -1, dragging = false;
    // Scenes download their art on first start(), so only the slide on screen (plus the next one, just before it slides in) loads anything.
    window.CardbitHeroStill = window.CardbitHeroStill || (() => {
        /* Still hero banners on touch phones (Trevor, Dec 16 2026: "I don't necessarily want to get rid of the animated hero
           banners, but we may need a still option"). Trevor 5:00 PM: the still banner "looks bad", so phones animate again;
           the still version (finished frame, no snowfall) is only a test switch now;
           ?hero=still (remembered in this browser) / ?hero=live. */
        let still = false;
        try { const q = new URLSearchParams(location.search).get('hero'); if (q === 'still') localStorage.setItem('cbHeroStill', '1'); else if (q === 'live') localStorage.removeItem('cbHeroStill'); localStorage.removeItem('cbHeroLive'); still = localStorage.getItem('cbHeroStill') === '1'; } catch (e) {}
        return () => still;
      })();
    const heroReduced = () => motion.matches || window.CardbitHeroStill();
    const scenes = slides.map(slide => {
      const kind = (/\bcbh-(packs|giveaway|levels|how|whatnot)\b/.exec(slide.className) || [])[1];
      try { return kind && window.CardbitHeroScenes ? window.CardbitHeroScenes.mount(slide, kind, {asset, signal, root, reduced: heroReduced, holdAfter: heroLitePhone() ? HERO_LITE_HOLD : 0}) : null; } catch (e) { console.warn('[cardbit hero]', e); return null; }
    });
    box._scenes = scenes;
    const clock = box.querySelector('[data-draw-clock]');
    if (clock && window.CardbitHeroScenes) { const tick = () => window.CardbitHeroScenes.drawClock(clock); tick(); const ct = setInterval(tick, 1000); signal.addEventListener('abort', () => clearInterval(ct), {once:true}); }
    const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
    function countUp(slide) {
      clearInterval(countTimer);
      const node = slide.querySelector('[data-count-to]');
      if (!node) return;
      const to = Number(node.dataset.countTo);
      // Reserve the final number's width so "Cardbits" doesn't jump to the next line at 10,000 (Trevor, Dec 4 2026).
      node.style.minWidth = ''; node.textContent = to.toLocaleString('en-US');
      if (motion.matches) return;
      node.style.display = 'inline-block'; node.style.minWidth = Math.ceil(node.getBoundingClientRect().width) + 'px';
      let i = 0; const steps = 28;
      countTimer = setInterval(() => { i++; node.textContent = Math.round(to * (1 - Math.pow(1 - i/steps, 3))).toLocaleString('en-US'); if (i >= steps) clearInterval(countTimer); }, 40);
    }
    const place = (px = 0) => { track.style.transform = 'translateX(calc(' + (-index * 100) + '% + ' + px + 'px))'; };
    function show(next, fromUser) {
      const prev = index;
      index = (next + slides.length) % slides.length; elapsed = 0;
      place();
      slides.forEach((slide, i) => {
        const on = i === index;
        slide.classList.toggle('is-active', on);
        slide.toggleAttribute('inert', !on);
        if (!on) slide.querySelectorAll('video').forEach(v => { try { v.pause(); } catch {} });
      });
      // The incoming scene restarts from its first frame; the outgoing one stops once the slide has moved away.
      if (onScreen && !document.hidden) scenes[index]?.restart();
      if (prev !== index) setTimeout(() => { if (index !== prev) scenes[prev]?.stop(); }, 650);
      dots.forEach((dot, i) => on(dot, i === index)); bar(0);
      countUp(slides[index]);
      if (fromUser) dismissHint();
    }
    /* Progress bar under the active dot (Dec 9 2026, Trevor: mobile site still lags). It used to set a CSS variable on the
       dot every frame, which made Safari restyle and re-lay out the whole home page 60 times a second (measured in the
       iOS Simulator). Now each dot's bar is one compositor animation (transform only): JS starts, pauses and resumes it
       and nudges its clock only when it drifts, so the page is not restyled while it fills. */
    let barAnim = null, barDot = null;
    function bar(k, go) {
      const dot = dots[index], el = dot && dot.querySelector('i'); if (!el) return;
      const sc = scenes[index], ms = heroSlideSecs(sc) * 1000;
      if (barDot !== el || !barAnim || barAnim.effect?.getTiming?.().duration !== ms) {
        try { barAnim?.cancel(); } catch {}
        barDot = el; barAnim = null;
        try { barAnim = el.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: ms, fill: 'forwards', easing: 'linear' }); barAnim.pause(); } catch { barAnim = null; }
      }
      if (!barAnim) { dot.style.setProperty('--p', Math.min(1, k)); return; } // no Web Animations: old path
      const want = Math.min(1, Math.max(0, k)) * ms, cur = Number(barAnim.currentTime) || 0;
      if (Math.abs(cur - want) > 250 || (!go && cur !== want)) barAnim.currentTime = want;
      if (go && want < ms && barAnim.playState !== 'running') barAnim.play(); else if (!go && barAnim.playState === 'running') barAnim.pause();
    }
    function on(dot, active) { if (active) dot.setAttribute('aria-current','true'); else dot.removeAttribute('aria-current'); }
    // A window over the page stops the banner art (cardbit-hero-scenes.js), so the slide clock waits too: the dots and the art
    // stay in step instead of the slides moving on under a still picture (Dec 19 2026, Trevor: "the banner keeps freezing").
    function running() { return !userPaused && !hovering && !focused && !document.hidden && onScreen && !dragging && !window.CardbitPageCovered?.(); }
    // Autoplay waits for each banner's animation to play through (scene time), then moves on.
    function tick(now) {
      raf = requestAnimationFrame(tick);
      const dt = last ? Math.min(.1, (now - last) / 1000) : 0; last = now;
      const sc = scenes[index], dur = heroSlideSecs(sc);
      const go = running() && (!sc || sc.ready);
      if (go) elapsed += dt;
      bar(elapsed / dur, go);
      if (dur - elapsed < 2 && preloaded !== index) { preloaded = index; scenes[(index + 1) % slides.length]?.load?.(); }
      if (sc?.kick && sc.running && onScreen && !document.hidden && !window.CardbitPageCovered?.() && now - sc.drawnAt > 1500) sc.kick();
      if (elapsed >= dur) show(index + 1);
    }
    function syncPause() {
      pauseBtn.innerHTML = icon(userPaused ? 'play' : 'pause', 14);
      pauseBtn.setAttribute('aria-label', userPaused ? 'Play Slides' : 'Pause Slides');
      box.classList.toggle('is-paused', userPaused);
    }
    // First visit: the next slide peeks in and a "Swipe for More" chip shows, so people know there is more to see.
    function showHint() {
      if (dragging || motion.matches) return;
      hint.classList.add('is-on'); nextBtn.classList.add('is-hinting');
      place(-56); setTimeout(() => { if (!dragging) place(); }, 700);
      setTimeout(() => hint.classList.remove('is-on'), 3200);
      store.set('cbh-hinted', '1');
    }
    function dismissHint() { hint.classList.remove('is-on'); nextBtn.classList.remove('is-hinting'); store.set('cbh-hinted', '1'); }
    if (!store.get('cbh-hinted')) { const ht = setTimeout(showHint, 3500); signal.addEventListener('abort', () => clearTimeout(ht), {once:true}); }
    box.querySelector('[data-hero-prev]').addEventListener('click', () => show(index - 1, true), {signal});
    nextBtn.addEventListener('click', () => show(index + 1, true), {signal});
    dots.forEach((dot, i) => dot.addEventListener('click', () => show(i, true), {signal}));
    pauseBtn.addEventListener('click', () => { userPaused = !userPaused; syncPause(); }, {signal});
    box.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hovering = true; }, {signal});
    box.addEventListener('pointerleave', () => { hovering = false; }, {signal});
    box.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) focused = true; }, {signal});
    box.addEventListener('focusout', e => { if (!box.contains(e.relatedTarget)) focused = false; }, {signal});
    box.addEventListener('keydown', e => {
      if (e.target.closest('input,textarea,select')) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); show(index + 1, true); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); show(index - 1, true); }
    }, {signal});
    // Drag or swipe: the track follows the finger (or mouse) and snaps to the next or previous slide.
    let pid = null, sx = 0, sy = 0, dx = 0, t0 = 0, moved = false;
    box.addEventListener('pointerdown', e => { if (e.button !== 0 || e.target.closest('.cbh-controls,input,textarea,select')) return; pid = e.pointerId; sx = e.clientX; sy = e.clientY; dx = 0; t0 = performance.now(); moved = false; }, {signal});
    box.addEventListener('pointermove', e => {
      if (e.pointerId !== pid) return;
      const mx = e.clientX - sx, my = e.clientY - sy;
      if (!dragging) {
        if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my)) { dragging = moved = true; box.classList.add('is-dragging'); try { box.setPointerCapture(pid); } catch {} dismissHint(); }
        else if (Math.abs(my) > 10) pid = null;
        return;
      }
      dx = mx; place(dx);
    }, {signal});
    const end = e => {
      if (e.pointerId !== pid) return; pid = null;
      if (!dragging) return; dragging = false; box.classList.remove('is-dragging');
      const w = box.clientWidth, v = dx / Math.max(1, performance.now() - t0);
      if (dx < -w * .18 || v < -.45) show(index + 1, true); else if (dx > w * .18 || v > .45) show(index - 1, true); else place();
    };
    box.addEventListener('pointerup', end, {signal}); box.addEventListener('pointercancel', end, {signal});
    box.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, {capture:true, signal});
    // Only draw while the banner is on screen and the tab is visible.
    const io = new IntersectionObserver(es => es.forEach(en => { onScreen = en.isIntersecting; if (onScreen && !document.hidden) scenes[index]?.start(); else scenes[index]?.stop(); }), {threshold:.15});
    io.observe(box);
    document.addEventListener('visibilitychange', () => { if (document.hidden) scenes[index]?.stop(); else if (onScreen) scenes[index]?.start(); }, {signal});
    motion.addEventListener('change', e => { if (e.matches) { userPaused = true; syncPause(); } }, {signal});
    signal.addEventListener('abort', () => { cancelAnimationFrame(raf); clearInterval(countTimer); io.disconnect(); scenes.forEach(sc => sc?.stop()); }, {once:true});
    /* Still banners on phones: no autoplay and no per-frame progress loop; swipe, arrows and dots still change slides. */
    if (window.CardbitHeroStill()) { userPaused = true; pauseBtn.hidden = true; box.classList.add('is-still'); }
    syncPause(); place(); scenes[0]?.start(); if (!window.CardbitHeroStill()) raf = requestAnimationFrame(tick);
  }
  /* SITE U7 (Trevor, Nov 30): signed-in members get a slim Welcome strip under the header (streak and spins filled by cardbit-site-play.js). */
  function memberStrip() {
    const acct = site() && state && state.account;
    if (!acct) return '';
    const first = esc(String(acct.name||'Collector').trim().split(/\s+/)[0]);
    const lvl = acct.level && acct.level.level ? '<li class="cbm-chip"><b>'+esc(acct.level.level)+'</b><span>Level</span></li>' : '';
    return '<section class="cbm-strip" aria-label="Welcome Back"><div class="cb-wrap cbm-inner"><p class="cbm-hi">Welcome back, <strong>'+first+'</strong></p>'+
      '<ul class="cbm-chips"><li class="cbm-chip"><b data-member-streak>0</b><span data-member-streak-label>Day Streak</span></li><li class="cbm-chip cbm-spins"><b data-member-spins>0</b><span>Spins Ready</span></li>'+lvl+'</ul>'+
      '<a class="cbm-go" href="/rewards">Daily Rewards'+icon('arrow',14)+'</a></div></section>';
  }
  /* SITE: Promotions strip between Live Pulls and Shop Packs (Trevor, Dec 4 2026). Tiles come from the server
     (data-promos on #cardbit-store, app/site/promos/strip.ts) so a promo shows or hides with its own switch. */
  function promoStrip() {
    if (!site()) return '';
    let list = [];
    try { list = JSON.parse(root.dataset.promos || '[]'); } catch { list = []; }
    list = (Array.isArray(list) ? list : []).filter(p => p && p.title).slice(0, 4);
    /* SITE: Daily Giveaway bar under the promo bar (Trevor, Dec 9 2026): today's prize card floating like the giveaway
       window, the collector's entries and the draw countdown. cardbit-giveaway-entry.js fills it and opens the window. */
    const gw = mewBar()+(document.querySelector('dialog[data-cbg-dialog]') ? giveawayBar() : '');
    if (!list.length && !gw) return '';
    if (!list.length) return '<section class="cbx-promos" aria-label="Promotions">'+gw+'</section>';
    return '<section class="cbx-promos" aria-label="Promotions"><ul class="cbx-promo-list" style="--cbx-count:'+list.length+'">'+list.map(p => {
      const art = '<span class="cbx-promo-art" aria-hidden="true">'+(p.art ? '<img src="'+esc(p.art)+'" alt="" loading="lazy" decoding="async">' : '')+
        (p.badge ? '<b class="cbx-promo-badge">'+esc(p.badge)+'</b>' : '')+'</span>';
      const copy = '<span class="cbx-promo-copy">'+(p.kicker ? '<em>'+esc(p.kicker)+'</em>' : '')+'<strong>'+esc(p.title)+'</strong><b class="cbx-promo-short">'+esc(p.short || p.title)+'</b><small>'+esc(p.text || '')+'</small></span>';
      const tail = p.href ? '<span class="cbx-promo-go">'+esc(p.cta || 'Learn More')+icon('arrow',14)+'</span>' : '<span class="cbx-promo-soon">'+esc(p.cta || 'Coming Soon')+'</span>';
      const kind = String(p.kind || '').replace(/[^a-z0-9-]/gi, '');
      return '<li class="cbx-promo cbx-promo-'+kind+'">'+(p.href ? '<a href="'+esc(p.href)+'">'+art+copy+tail+'</a>' : '<div>'+art+copy+tail+'</div>')+'</li>';
    }).join('')+'</ul>'+gw+'</section>';
  }
  /* SITE: Chase Reel (Trevor, Dec 11 2026): "a constantly moving bar of legendaries or higher in packs" above Shop Packs.
     Each stop shows the card on the left, then the pack it is still in and an Open Pack button (the same one-tap buy as the
     pack card's Buy pill: enough Cardbits buys and opens, short opens Buy & Open / Buy Cardbits). Only unclaimed copies in
     packs that are on sale count; packs take turns so one pack never fills the bar. The loop pauses on hover, keyboard
     focus or the pause button, and swipes left/right (reelSwipe); reduced motion shows a still row you can scroll. Amounts = Card Shop Cardbits (no retail). */
  /* Phones and tablets hold 12 (Dec 11 2026, banner lag on iPhone): half as wide a moving layer next to the banner canvas. */
  const REEL_MAX_WIDE = 24, REEL_MAX_TOUCH = 12;
  const reelMax = () => (window.matchMedia?.('(hover: none), (pointer: coarse)').matches ? REEL_MAX_TOUCH : REEL_MAX_WIDE);
  function reelItems() {
    const rank = n => tierRanks.indexOf(n), floor = rank('Legendary');
    /* Staff Test packs (shown only to test accounts, e.g. the Slab Pack before launch) never ride the bar (Trevor, Dec 11 2026). */
    const lists = shelfOrder().filter(p => !p.staffTest && Number(p.remaining) > 0 && Number(p.priceBits) > 0).map(pack => {
      const seen = new Set(), list = [];
      for (const card of pack.cards || []) {
        if (!(card.remaining > 0)) continue;
        const tier = tierName(card);
        if (rank(tier) < floor) continue;
        const key = entryKey(card);
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({pack, card, key, tier, value: poolValue(card) ?? 0});
      }
      return list.sort((a,b) => rank(b.tier) - rank(a.tier) || b.value - a.value || a.key.localeCompare(b.key));
    }).filter(l => l.length);
    const out = [];
    const max = reelMax();
    for (let i = 0; out.length < max && lists.some(l => l[i]); i++) for (const l of lists) if (l[i] && out.length < max) out.push(l[i]);
    return out;
  }
  const reelSignature = items => items.map(x => x.pack.id+'|'+x.key+'|'+x.value+'|'+x.pack.priceBits).join(',');
  function reelStop({pack, card, tier, value}, copy, lazy) {
    /* SITE (Dec 14 2026, slow home load): stops past the first four, and the loop's copy, load their pictures as they slide in. */
    const ld = lazy || copy ? ' loading="lazy"' : '';
    const color = tierColor(tier), src = smallArt(safeImage(card.thumbnail) || artURL(card));
    const name = displayName(card), packName = packTitle(pack), price = Number(pack.priceBits);
    const hide = copy ? ' tabindex="-1"' : '';
    const art = '<span class="cbcr-card-art">'+(src ? '<img alt="" decoding="async"'+ld+slabSizes(src, REEL_TILE)+' src="'+esc(src)+'">' : icon('single',24))+'</span>'+
      '<span class="cbcr-card-copy"><em class="cbcr-tier">'+esc(tier)+'</em><strong>'+esc(name)+'</strong>'+(value ? '<span class="cbcr-value">'+money(value)+'</span>' : '')+'</span>';
    const label = esc(name+', '+tier+(value ? ', '+number(value)+' Cardbits' : '')+', in the '+packName);
    const cardLink = card.kind === 'slab' ?
      '<button type="button" class="cbcr-card" data-cb-do="slab-detail" data-pack="'+esc(pack.id)+'" data-id="'+esc(card.id)+'" aria-label="'+label+'"'+hide+'>'+art+'</button>' :
      link(printingRoute(card), art, 'cbcr-card', 'aria-label="'+label+'"'+hide);
    const packArt = link('packs/'+enc(pack.id), '<img alt="" decoding="async"'+ld+' src="'+esc(wrapperThumb(pack))+'">', 'cbcr-pack-art', 'tabindex="-1" aria-hidden="true"');
    const buy = '<span class="cbcr-buy"><small><b>'+esc(packName)+'</b>'+(price > 0 ? '<span>'+money(price)+'</span>' : '')+'</small><button type="button" class="cb-primary cbcr-open" data-cb-do="chase-open" data-id="'+esc(pack.id)+'" aria-label="'+esc('Go to the '+packName+(price > 0 ? ', '+price.toLocaleString('en-US')+' Cardbits' : ''))+'"'+hide+'>'+(pack.style === 'box' ? 'Open Box' : 'Open Pack')+'</button></span>';
    return '<li class="cbcr-stop'+(tier === 'Mythic' ? ' is-mythic' : '')+'"'+(color ? ' style="--cbcr-tier:'+color+'"' : '')+(copy ? ' aria-hidden="true" inert' : '')+'>'+cardLink+packArt+buy+'</li>';
  }
  /* Big Chases is off on touch phones (Trevor, Dec 16 2026: "the big chase banner is not working right on iphone"). */
  const touchPhone = () => !!(window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches);
  function chaseReel(items = reelItems()) {
    if (!site() || !items.length || touchPhone()) return '';
    /* The loop scrolls one full set, then shows the copy, so a short list repeats until a set is wide enough. */
    let set = items;
    while (set.length < 8) set = set.concat(items);
    const stops = set.map((x, i) => reelStop(x, false, i >= 4)).join(''), copy = set.map(x => reelStop(x, true)).join('');
    const legend = items.some(x => x.tier === 'Mythic') ? 'Legendary &amp; Mythic Cards Still in Packs' : 'Legendary Cards Still in Packs';
    return '<section class="cbcr" aria-labelledby="cbcr-title" data-cbcr data-cbcr-sig="'+esc(reelSignature(items))+'">'+
      '<div class="cbcr-head"><h2 id="cbcr-title"><span class="cbcr-live" aria-hidden="true"></span>Big Chases</h2><p>'+legend+'</p>'+
      '<button type="button" class="cbcr-pause" data-cbcr-pause aria-pressed="false" aria-label="Pause Big Chases">'+icon('pause',14)+'</button></div>'+
      '<div class="cbcr-view"><ul class="cbcr-track" style="--cbcr-dur:'+(set.length * 7)+'s">'+stops+copy+'</ul></div></section>';
  }
  function mountReel(signal) {
    root.addEventListener('click', event => {
      const btn = event.target.closest?.('[data-cbcr-pause]');
      if (!btn) return;
      const reel = btn.closest('[data-cbcr]'), paused = !reel.classList.contains('is-paused');
      reel.classList.toggle('is-paused', paused);
      btn.setAttribute('aria-pressed', String(paused));
      btn.setAttribute('aria-label', paused ? 'Play Big Chases' : 'Pause Big Chases');
      btn.innerHTML = icon(paused ? 'play' : 'pause', 14);
    }, {signal});
    reelSwipe(signal);
  }
  /* SITE: swipe the Big Chases bar left and right (Trevor, Dec 11 2026: "I cannot swipe left and right on mobile").
     The roll stays a CSS animation on the compositor (smooth next to the home banner). A sideways drag reads where the
     roll is, hands the track to the finger (one transform per move), glides a little on release, holds a beat, then
     restarts the CSS roll from that exact spot with a negative animation-delay. Up/down drags still scroll the page
     (touch-action: pan-y), taps still open the card or the pack, and the tap that ends a swipe opens nothing.
     Reduced motion keeps the plain scrollable row. */
  function reelSwipe(signal) {
    const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const half = t => t.scrollWidth / 2;
    const wrap = (x, h) => h > 0 ? ((x % h) + h) % h : 0;
    const place = (t, x) => { t.style.transform = 'translate3d(' + (-x).toFixed(1) + 'px,0,0)'; };
    const offsetOf = t => { try { return -new DOMMatrixReadOnly(getComputedStyle(t).transform).m41 || 0; } catch { return 0; } };
    let drag = null, swipedAt = 0;
    root.addEventListener('pointerdown', e => {
      const view = e.target.closest?.('[data-cbcr] .cbcr-view');
      if (!view || (e.pointerType === 'mouse' && e.button !== 0) || still()) return;
      const track = view.querySelector('.cbcr-track');
      if (!track) return;
      /* A touch during the glide or the hold stops them; remember that the CSS roll was off so a tap or an up/down
         scroll restarts it from here instead of leaving the bar frozen (Dec 11 2026 fix). */
      const frozen = track.style.animationName === 'none'; // style.animation reads back expanded, never 'none'
      clearTimeout(track._cbcrHold); cancelAnimationFrame(track._cbcrGlide || 0);
      drag = {view, track, id:e.pointerId, x0:e.clientX, y0:e.clientY, start:offsetOf(track), off:null, moved:false, frozen, last:e.clientX, t:e.timeStamp, v:0};
    }, {signal});
    root.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.moved) {
        if (Math.abs(dx) < 8) return;
        if (Math.abs(dy) > Math.abs(dx)) { const d = drag; drag = null; if (d.frozen) resume(d.track, d.start); return; }
        drag.moved = true;
        /* Mouse/pen only. A finger is already held by the element it touched (implicit capture), and on iPhone Safari moving
           the capture to the bar fires lostpointercapture on that card, which ended the swipe after ~8px: "it moves slightly
           then freezes" (Trevor, Dec 13 2026). */
        if (e.pointerType !== 'touch') { try { drag.view.setPointerCapture(e.pointerId); drag.captured = true; } catch {} }
        drag.track.style.animation = 'none';
        drag.track.closest('[data-cbcr]')?.classList.add('is-dragging');
      }
      const dt = Math.max(8, e.timeStamp - drag.t);
      drag.v = 0.7 * drag.v + 0.3 * ((e.clientX - drag.last) / dt);
      drag.last = e.clientX; drag.t = e.timeStamp;
      drag.off = wrap(drag.start - dx, half(drag.track));
      place(drag.track, drag.off);
    }, {signal});
    const resume = (track, off) => {
      track.closest('[data-cbcr]')?.classList.remove('is-dragging');
      const h = half(track), dur = parseFloat(track.style.getPropertyValue('--cbcr-dur')) || 120;
      track.style.transform = '';
      track.style.animation = '';
      track.style.animationDelay = h > 0 ? (-(wrap(off, h) / h) * dur).toFixed(3) + 's' : '';
    };
    const end = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null;
      if (!d.moved) { if (d.frozen && d.track.isConnected) resume(d.track, d.start); return; }
      swipedAt = performance.now();
      const track = d.track, h = half(track);
      let off = d.off ?? d.start, v = -d.v * 1000, prev = performance.now();
      if (e.type === 'pointercancel') v = 0;
      const glide = now => {
        const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
        v *= Math.pow(0.03, dt);
        off = wrap(off + v * dt, h);
        place(track, off);
        if (Math.abs(v) > 25 && track.isConnected) track._cbcrGlide = requestAnimationFrame(glide);
        else track._cbcrHold = setTimeout(() => { if (track.isConnected && drag?.track !== track) resume(track, off); }, 900);
      };
      track._cbcrGlide = requestAnimationFrame(glide);
    };
    root.addEventListener('pointerup', end, {signal});
    root.addEventListener('pointercancel', end, {signal});
    /* Only the bar losing a capture it was given ends the swipe; a card handing its implicit touch capture over does not. */
    root.addEventListener('lostpointercapture', e => { if (drag && drag.captured && e.pointerId === drag.id && e.target === drag.view) end({type:'pointercancel', pointerId:e.pointerId}); }, {capture:true, signal});
    root.addEventListener('click', e => {
      if (performance.now() - swipedAt < 400 && e.target.closest?.('[data-cbcr] .cbcr-view')) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, {capture:true, signal});
    root.addEventListener('dragstart', e => { if (e.target.closest?.('[data-cbcr] .cbcr-view')) e.preventDefault(); }, {signal});
  }
  /* Polls refresh the reel only when its cards change (a hit pulled, a restock), keeping the pause choice. */
  function refreshReel() {
    const old = root.querySelector('[data-cbcr]');
    const items = reelItems();
    if (old && old.dataset.cbcrSig === reelSignature(items)) return;
    if (!old) return;
    if (old.contains(document.activeElement)) return;
    /* Never swap the bar out under a finger: wait while it is dragged, gliding or holding (the next poll catches up). */
    const tr = old.querySelector('.cbcr-track');
    if (old.classList.contains('is-dragging') || (tr && (tr.style.animationName === 'none' || tr.style.transform))) return;
    const paused = old.classList.contains('is-paused');
    const tmp = document.createElement('div');
    tmp.innerHTML = chaseReel(items);
    const next = tmp.firstElementChild;
    if (!next) { old.remove(); return; }
    if (paused) { next.classList.add('is-paused'); const b = next.querySelector('[data-cbcr-pause]'); b.setAttribute('aria-pressed','true'); b.setAttribute('aria-label','Play Big Chases'); b.innerHTML = icon('play',14); }
    old.replaceWith(next);
  }
  /* SITE: Green RGB Mew Giveaway bar above the Daily Giveaway bar (Dec 23 2026): the same bar in green, linking to /mew.
     state.mew comes only while the giveaway is public, or on a staff device previewing it (app/site/promos/mew.server.ts). */
  function mewBar() {
    const m=state?.mew;
    if (!m) return '';
    const open=m.phase==='open', left=Math.max(0,Date.parse(open?m.closesAt:m.drawAt)-Date.now()), hrs=Math.ceil(left/3600000), days=Math.floor(left/86400000);
    const until=Date.parse(m.boostEndsAt||m.closesAt), two=open&&m.boost>1&&until>Date.now(), hours=n=>n+(n===1?' Hour':' Hours');
    const when=!left?'Done':days>1?days+' Days':hours(hrs);
    const cta=m.phase==='draw'?'See the Result':!open?'See the Drawing':m.claimed?'\u2713 Claimed':'Enter Free';
    if (two&&m.push) return mewDoubleBar(m,hours(Math.ceil((until-Date.now())/3600000)));
    return '<div class="cbx-gw cbx-gw-mew"'+(open&&m.claimed?' data-entered':'')+'><a class="cbx-gw-in" href="/mew">'+
      '<span class="cbx-gw-stage" aria-hidden="true"><span class="cbx-gw-float"><img src="https://product-images.tcgplayer.com/fit-in/400x400/717608.jpg" alt="" decoding="async" data-item="card"></span></span>'+
      '<span class="cbx-gw-copy"><em>'+(m.preview?'Staff Preview':two?'Double Entry Day':'Mew Giveaway')+'</em><strong>Win an RGB Mew</strong><small>'+(two?'Every $1 of Cardbits = '+m.per100*m.boost+' Entries Today':open?m.daily+' Free Entries Every Day':'Live Drawing Fri, Jan 29 at 8 PM CT')+'</small></span>'+
      '<span class="cbx-gw-stats"><span class="cbx-gw-stat"><small>Your Entries</small><b>'+(state.account?Number(m.entries).toLocaleString('en-US'):'\u2014')+'</b></span>'+
      '<span class="cbx-gw-stat cbx-gw-clock"><small>'+(open?'Closes In':'Draw In')+'</small><b>'+when+'</b></span></span>'+
      '<span class="cbx-gw-go">'+cta+'</span></a></div>';
  }
  /* A Double Entry Day (Trevor, Dec 26 2026: "make it more clear that today you get bonus entries when buying cardbits"): what $1
     adds shows on phones too, the clock counts down to midnight, and Buy Cardbits opens the Buy window. The free entry stays
     beside it on phones until it is claimed. SITE_MEW_PUSH decides who gets it. */
  function mewDoubleBar(m,ends) {
    const rate=m.per100*m.boost;
    return '<div class="cbx-gw cbx-gw-mew cbx-gw-two"'+(m.claimed?' data-entered':'')+'><div class="cbx-gw-in">'+
      '<a class="cbx-gw-link" href="/mew" aria-label="RGB Mew Giveaway: '+m.boost+' Times the Entries Today"></a>'+
      '<span class="cbx-gw-stage" aria-hidden="true"><span class="cbx-gw-float"><img src="https://product-images.tcgplayer.com/fit-in/400x400/717608.jpg" alt="" decoding="async" data-item="card"></span></span>'+
      '<span class="cbx-gw-copy"><em>Win an RGB Mew<i> \u00b7 Ends at Midnight CT</i><u> \u00b7 Ends in '+ends+'</u></em><strong><b class="cbx-gw-x2">'+m.boost+'\u00d7</b> Entries Today</strong><small>On Cardbit Top-Ups: $1 = <b>'+rate+' Entries</b><i> (Normally '+m.per100+')</i></small></span>'+
      '<span class="cbx-gw-stats"><span class="cbx-gw-stat"><small>Your Entries</small><b>'+(state.account?Number(m.entries).toLocaleString('en-US'):'\u2014')+'</b></span>'+
      '<span class="cbx-gw-stat cbx-gw-clock"><small>'+m.boost+'\u00d7 Ends In</small><b>'+ends+'</b></span></span>'+
      '<span class="cbx-gw-acts"><button type="button" class="cbx-gw-go cbx-gw-buy" data-cb-buy-cardbits>Buy Cardbits</button><a class="cbx-gw-go cbx-gw-free" href="/mew">'+(m.claimed?'\u2713 Free Entry Claimed':'Enter Free')+'</a></span></div></div>';
  }
  /* Shop Packs has no promotions strip, so on a Double Entry Day the same bar sits right above the packs there. */
  function mewPacksBar() {
    const m=state?.mew;
    if (state.giveawayBoost?.all) return ''; // its own bar above the packs says it for both giveaways (Dec 30 2026)
    if (state.bigRestock) return ''; // three banners above the packs is the most (Trevor, Dec 29 2026); the Buy window still says 2\u00d7
    return m?.push&&m.phase==='open'&&m.boost>1&&Date.parse(m.boostEndsAt)>Date.now()&&!window.CardbitBarsPaused?'<div class="cbx-gw-packs">'+mewBar()+'</div>':'';
  }
  function giveawayBar() {
    return '<div class="cbx-gw" data-cbx-gw><button type="button" class="cbx-gw-in" data-giveaway-open aria-controls="cb-daily-giveaway">'+
      '<span class="cbx-gw-stage" aria-hidden="true"><span class="cbx-gw-float"><img data-cbx-gw-img src="/site/assets/cardbit-bits-card-emblem.png" alt="" decoding="async" data-kind="bits"></span></span>'+
      '<span class="cbx-gw-copy"><em>Daily Giveaway</em><strong data-cbx-gw-title>Today\u2019s Prize</strong><small data-cbx-gw-sub>Enter Free Every Day</small></span>'+
      '<span class="cbx-gw-stats"><span class="cbx-gw-stat"><small>Your Entries</small><b data-cbx-gw-entries>\u2014</b></span>'+
      '<span class="cbx-gw-stat cbx-gw-clock"><small>Draw In</small><b data-cbx-gw-clock>--:--:--</b></span></span>'+
      '<span class="cbx-gw-go" data-cbx-gw-cta>Enter Now</span></button></div>';
  }
  function home() {
    const counter = /* SITE: featured box sits above the shelf */ shelfPacks();
    const shelf = counter.length ? '<div class="cb-shelf">'+shelfTiles(counter)+'</div>' :
      empty('No Packs Available','Check Back for the Next Release.');
    return /* SITE U7 */memberStrip()+heroCarousel()+'<div class="cb-wrap cb-stack cb-home-stack">'+/* SITE: Live Pulls under the packs; Top Chases shelved for now, Buy buttons on the pack cards instead (Trevor, Dec 5 2026) */(site() ? promoStrip() : '')+/* SITE: Chase Reel above Shop Packs (Dec 11 2026) */(site() ? chaseReel() : '')+
      /* SITE */(site() ? eventBars() : '')+'<section id="cb-pack-counter" tabindex="-1">'+(account()?.moreDemos&&demoPacks().length?'<div class="cb-section-head"><h2>'+esc(shelfTitle())+'</h2>'+btn('demos',icon('play',14)+'Demo Openings','cb-textlink cb-demos-link')+'</div>':sectionHd(shelfTitle()))+shelf+'</section>'+(site() ? pullFeed() : '')+
      (root.dataset.welcomeShelf !== 'false' ? window.CardbitWelcome?.teaser('home') || '' : '')+/* SITE: Shop Singles row removed from the home page (Trevor, Dec 18 2026); singles are in the Trade Market */'</div>';
  }

  function shopTile(card, meta, eager=false) {
    const price = retailAmount(card);
    /* SITE */ if (site()) return productCard(card,{route:'shop/'+enc(card.id),value:price,valueNote:'Price Pending',eager,tail:!card.available?'<span class="cb-pcard-flag">Sold Out</span>':''});
    return link('shop/'+enc(card.id),frontScan(card,eager)+'<div class="cb-card-title"><h3>'+esc(cardName(card))+'</h3></div>'+tierMarkup(card)+
      '<small>'+esc(meta)+'</small><div class="cb-card-tail"><strong>'+ (price == null?'Price Pending':money(price))+
      '</strong>'+(!card.available?'<span>Sold Out</span>':'')+'</div>','cb-card-tile');
  }

  function packsPage() {
    return '<div class="cb-wrap cb-page"><div class="cb-section-head cb-pack-page-head"><h1>'+esc(shelfTitle())+'</h1>'+
      link('packs/compare/mystery/gold','Compare Editions'+icon('arrow',15),'cb-textlink')+'</div>'+
      (state.packs?.length ? /* SITE */(site() ? eventBars()+mewPacksBar() : '')+'<div class="cb-shelf cb-page-shelf">'+shelfTiles(shelfPacks())+'</div>' :
        empty('No Packs Available','Check Back for the Next Release.'))+'</div>';
  }


  function percentage(hits, total) {
    const scaled = hits * 10000n;
    const rounded = (scaled * 2n + total) / (total * 2n);
    if (hits && !rounded) return '<0.01%';
    if (hits < total && rounded === 10000n) return '>99.99%';
    return (Number(rounded) / 100).toLocaleString('en-US') + '%';
  }

  function countedOdds(hits, total) {
    if (!Number.isSafeInteger(hits) || !Number.isSafeInteger(total) || hits < 0 || total < 1 || hits > total) return null;
    return percentage(BigInt(hits), BigInt(total));
  }

  // Only the device walkthrough draws individual copies uniformly without replacement.
  function uniformOdds(copies, total, size) {
    if (![copies,total,size].every(Number.isSafeInteger) || size < 1 || total < size || copies < 0 || copies > total) return null;
    let all = 1n;
    let miss = copies + size > total ? 0n : 1n;
    for (let i = 0; i < size; i++) {
      all *= BigInt(total - i);
      if (miss) miss *= BigInt(total - copies - i);
    }
    return percentage(all - miss, all);
  }

  function poolOdds(pool, cards, uniform = false) {
    const size = pool.cardsPerPack;
    const copies = cards.reduce((sum, card) => sum + card.remaining, 0);
    const complete = Math.floor(copies / size);
    if (pool.status === 'CLOSED') return {message:'This Series Is Closed.'};
    if (!Number.isSafeInteger(size) || size < 1 || !Number.isSafeInteger(copies)) return {message:'Per-Pack Odds Are Unavailable.'};
    if (!complete || pool.packsRemaining === 0 || pool.completePacks === 0) return {message:'There Are No Complete Packs Left.'};
    if ((pool.packsRemaining != null && pool.packsRemaining !== complete) ||
        (pool.completePacks != null && pool.completePacks !== complete)) return {message:'Pool Counts Are Updating.'};
    const counted = pool.completePacks === complete;
    if (size > 1 && !uniform && !counted) return {message:'This Series Has Not Supplied per-Pack Odds.'};

    const byTier = new Map();
    const tierCounts = new Map();
    const cardTier = card => tierName(card) || 'Unassigned';
    for (const card of cards) {
      const name = cardTier(card);
      byTier.set(name, (byTier.get(name) || 0) + card.remaining);
    }
    for (const row of pool.tiers || []) {
      const name = cardTier({tier:row.name});
      // Two distinct server labels can share a display name. Their pack memberships may overlap.
      tierCounts.set(name,tierCounts.has(name) ? null : row.packsContaining);
      if (!byTier.has(name)) byTier.set(name,0);
    }
    const assigned = [...byTier.keys()].some(name => name !== 'Unassigned');
    const standard = Object.keys(window.CardbitLatchScene?.tiers || {});
    const names = new Set([...standard.filter(name => byTier.has(name) ||
      (assigned && !byTier.has('Unassigned') && [...byTier.keys()].every(t => standard.includes(t)))), ...byTier.keys()]);
    const copyOdds = count => uniform ? uniformOdds(count,copies,size) : countedOdds(count,complete);
    const fromCopies = uniform || size === 1;
    const tiers = assigned ? [...names].map(name => {
      const count = byTier.get(name) || 0;
      const hits = tierCounts.get(name);
      const odds = fromCopies ? copyOdds(count) : countedOdds(!byTier.has(name) ? 0 : hits,complete);
      return {name, odds};
    }) : [];
    return {tiers, card:card => fromCopies ? copyOdds(card.remaining) : countedOdds(card.packsContaining,complete),
      multi:size > 1, uniform};
  }

  function oddsValue(odds) {
    return odds == null ? '<span class="cb-odds-unavailable">Unavailable</span>' : '<strong>' + esc(odds) + '</strong>';
  }
  function tierSymbol(name) { return window.CardbitOpening?.tierSymbol(name) || ''; }
  function tierOddsContent(model, poolPath) {
    if (model.message || !model.tiers?.length) return '<p class="cb-odds-note">' +
      esc(model.message || 'Tiers Are Unavailable for This Pool.') + '</p>';
    const shortNames = {Common:'Com', Uncommon:'Unc', Rare:'Rare', Epic:'Epic', Legendary:'Leg', Mythic:'Myth'};
    const label = /* SITE */ model.perCard ? (model.mixed ? 'Tier Odds for Each of the '+model.cards+' Items in a Box' : model.box ? 'Tier Odds for Each of the '+model.cards+' Booster Packs in a Box' : 'Tier Odds for Each of the '+model.cards+' Cards in a Pack') : model.multi ? 'Chance per Pack of at Least One Card of Each Tier. A Pack May Contain Several Tiers.' : 'Tier Odds per Pack';
    const sorted = model.tiers.slice().sort((a,b) => compareTiers(a.name,b.name));
    const grid = (rows, aria, what) => '<nav class="cb-odds-scroll" aria-label="'+esc(aria)+'"><div class="cb-odds-grid">' +
      rows.map(({name,odds}) => {
        const short = Object.hasOwn(shortNames,name) ? shortNames[name] : '';
        const color = window.CardbitLatchScene?.tiers?.[name]?.color;
        const style = /^#[0-9a-f]{6}$/i.test(color || '') ? ' style="--cb-tier-color:'+color+'"' : '';
        const term = '<span class="cg-tier-full">'+esc(name)+'</span>'+(short ? '<abbr class="cg-tier-short" title="'+esc(name)+'">'+esc(short)+'</abbr>' : '');
        return link(poolPath+'/'+enc(name),tierSymbol(name)+oddsValue(odds)+'<span class="cg-tier-label">'+term+'</span>',
          'cb-odds-link',style+' title="'+esc(name)+'" aria-label="'+esc(name+' · '+(odds ?? 'odds unavailable')+(what ? ' '+what : '')+' · view available cards')+'"');
      }).join('')+'</div></nav>';
    /* SITE (Trevor, Dec 10 2026): multi-item packs show two labeled rows: odds for each pack/card (adds up to 100%)
       and the chance of at least one of each tier in the whole box/pack. Either alone was confusing. */
    if (model.perCard && model.atLeast) {
      const slot = model.mixed ? 'Item' : model.box ? 'Pack' : 'Card', whole = model.box ? 'Box' : 'Pack';
      const head = (title, sub) => '<p class="cb-odds-rowhead"><strong>'+title+'</strong><span>'+sub+'</span></p>';
      return '<div class="cb-odds-rows">' +
        '<div class="cb-odds-row">'+head('Each '+slot,'Odds for Each of the '+model.cards+' '+slot+'s · Adds Up to 100%')+
          grid(sorted,label,'for each '+slot.toLowerCase())+'</div>' +
        '<div class="cb-odds-row cb-odds-row-whole">'+head('Per '+whole,'Chance of at Least One in a '+whole)+
          grid(sorted.map(t => ({name:t.name, odds:model.atLeast[t.name] ?? null})),'Chance of at Least One of Each Tier in a '+whole,'chance of at least one per '+whole.toLowerCase())+'</div>' +
        '</div>' + (model.hit ? '<p class="cb-odds-note cb-odds-percard"><strong>Rare or Better in '+esc(model.hit)+' of '+(model.box ? 'Boxes' : 'Packs')+'</strong></p>' : '');
    }
    const hitLine = /* SITE */ model.perCard ? '<p class="cb-odds-note cb-odds-percard">'+(model.mixed ? 'Odds for Each Item' : model.box ? 'Odds for Each Booster Pack' : 'Odds for Each Card')+(model.hit ? ' · <strong>Rare or Better in '+esc(model.hit)+' of '+(model.box ? 'Boxes' : 'Packs')+'</strong>' : '')+'</p>' : '';
    return grid(sorted,label,'')+hitLine;
  }
  function tierOddsPanel(content) {
    return '<section class="cb-tier-odds" aria-labelledby="cb-tier-odds-title"><h2 id="cb-tier-odds-title">Tier Pull Odds</h2>' +
      '<div data-tier-odds>' + (content || '<p class="cb-odds-note">Loading Odds…</p>') + '</div></section>';
  }
  function appSeriesEnabled(pack) {
    if (!root.dataset.memberPath && window.CardbitPackStage && !window.CardbitPackStage.initial(pack.id)?.cardIds.length) return false;
    return !isDemoShopper() && (root.dataset.mode === 'demo' || !!root.dataset.memberPath) && Object.hasOwn(editionProducts,pack.id) &&
      (pack.id === 'cobalt' || Boolean(root.dataset.previewTheme || root.dataset.memberPath));
  }

  function isMysteryRoute(route) {
    const [page,id,sub] = route.split('/');
    return (page==='packs'||page==='demo') && (!sub || sub==='pool') && appSeriesEnabled({id});
  }

  function tierName(card) {
    return window.CardbitOpening?.tierFor?.(card)?.name || (typeof card.tier === 'string' ? card.tier.trim() : '');
  }
  function tierMarkup(card) {
    const name = tierName(card);
    if (!name) return '';
    return window.CardbitOpening?.tierBadgeHtml?.(card) || '<span class="cb-tier-badge">'+esc(name)+'</span>';
  }
  function compareTiers(a, b) {
    const tiers = window.CardbitPackStage?.tiers || ['Common','Uncommon','Rare','Epic','Legendary','Mythic']; /* SITE: Mythic above Legendary (Dec 9 2026) */
    return tiers.indexOf(b) - tiers.indexOf(a) || a.localeCompare(b);
  }
  function availableRows(cards) {
    /* SITE: highest Cardbits first on pack and pool pages (Trevor, Dec 5 2026). */
    if (site()) return cards.filter(card => card.remaining > 0)
      .sort((a,b) => (poolValue(b) ?? -1) - (poolValue(a) ?? -1) || compareTiers(tierName(a),tierName(b)) || cardName(a).localeCompare(cardName(b)));
    return cards.filter(card => card.remaining > 0)
      .sort((a,b) => compareTiers(tierName(a),tierName(b)) || cardName(a).localeCompare(cardName(b)));
  }
  function poolQuote(card) {
    const {amount} = cardBuyback(card);
    return '<span class="cb-art-value">'+(amount === null ? 'Offer Unavailable' : money(amount))+'</span>';
  }
  function seriesCardTiles(cards, odds, /* SITE */ pack, hideOdds) {
    /* SITE: pool cards show the Card Shop price + Sell Back; per-card odds stay on the full pool page and card page,
       not the pack page (tier odds stay at the top of every pack page) (Trevor, Dec 5 2026). */
    /* SITE */ if (site()) return cards.map(card => card.kind==='slab' && pack ?
      // A slab opens its own Card Details (its render, front and back), not the raw card's printing page (Dec 8 2026).
      productCard(card,{tier:true,value:poolValue(card),sellBack:cardBuyback(card).amount,odds:odds && !hideOdds ? oddsValue(odds.card?.(card)) : '',cls:'cb-pcard-slab',
        attrs:'role="button" tabindex="0" data-cb-do="slab-detail" data-pack="'+esc(pack.id)+'" data-id="'+esc(card.id)+'" aria-label="'+esc(cardName(card))+', Slab Details"'}) :
      productCard(card,{route:printingRoute(card),tier:true,value:poolValue(card),sellBack:cardBuyback(card).amount,odds:odds && !hideOdds ? oddsValue(odds.card?.(card)) : '',cls:isBigBox(card)?'cb-pcard-box'+otherBox(card):'',
      attrs:pack ? 'data-card-from="packs/'+esc(enc(pack.id))+'" data-card-from-label="'+esc(packTitle(pack))+'"' : ''})).join('');
    return cards.map(card => {
      const details = [cardSet(card), card.number, card.printing].filter(Boolean).join(' · ');
      const tier = tierMarkup(card) + /* SITE */ condBadge(card);
      const meta = odds ? '<div class="cb-card-odds">' + tier +
        '<span class="cb-odds-sr">Pull Odds </span>' + oddsValue(odds.card?.(card)) + '</div>' : tier;
      return '<article class="cb-card-tile">' + (odds ? frontScan(card,false) + poolQuote(card) : art(card)) + '<h3>' + esc(cardName(card)) +
        '</h3>' + meta + '<small>' + esc(details) + '</small></article>';
    }).join('');
  }

  function seriesGallery() {
    return '<section class="cb-pool" id="cb-product-pool" aria-labelledby="cb-pool-heading">' +
      '<div class="cb-section-head"><h2 id="cb-pool-heading" tabindex="-1">Cards and Pull Odds</h2></div>' +
      '<p class="cb-sub" data-card-odds-basis hidden></p>' +
      '<div class="ct-search"><label for="cb-series-search">Search the Card Pool</label><div>' + icon('search',20) +
      '<input id="cb-series-search" type="search" placeholder="Card Name, Set, Number, or Finish"></div></div>' +
      '<fieldset class="cb-tier-filters" hidden><legend>Filter by Tier</legend><div class="cb-tier-options"></div></fieldset>' +
      '<p class="ct-count" data-series-count role="status"></p><div class="cb-card-grid" data-series-cards></div></section>';
  }

  function seriesPoolPage(id, tier = '') {
    return '<div class="cb-wrap cb-page" data-series-pool="'+esc(tier)+'">' + bread('packs/'+id,packTitle({id})) +
      '<h1>'+esc(tier ? tier+' Cards · '+packTitle({id}) : packTitle({id})+' Card Pool')+'</h1><p class="cb-sub" data-series-source role="status">Loading the Card Pool…</p>' +
      tierOddsPanel() + seriesGallery() + '</div>';
  }

  // "Odds Left" meters: copies of each tier still sealed in unclaimed packs, against the pool's starting count.
  // Only drawn from real remaining/total counts; nothing is shown when the pool does not supply both.
  const meterColor = {common:'#aeb8d8', uncommon:'#62e987', rare:'#538fff', epic:'#b47aff', legendary:'#ffb65c', master:'#ffb65c', mythic:'#ff2bd6'};
  function oddsLeftMeter(series, cards) {
    let rows = Array.isArray(series?.tiers) && series.tiers.every(t => t && typeof t.name === 'string' &&
      Number.isSafeInteger(t.remaining) && Number.isSafeInteger(t.total) && t.total > 0 && t.remaining <= t.total)
      ? series.tiers.map(t => ({name:t.name, left:t.remaining, total:t.total})) : null;
    if (!rows?.length && (cards || []).length && cards.every(c => Number.isSafeInteger(c.quantity) && c.quantity > 0 && c.remaining <= c.quantity)) {
      const by = new Map();
      for (const c of cards) { const name = tierName(c) || 'Unassigned'; const row = by.get(name) || {name, left:0, total:0}; row.left += c.remaining; row.total += c.quantity; by.set(name,row); }
      const order = Object.keys(window.CardbitLatchScene?.tiers || {});
      rows = [...by.values()].sort((a,b) => (order.indexOf(b.name) - order.indexOf(a.name)));
    }
    if (!rows?.length) return '';
    const items = rows.map(r => {
      const share = Math.round(r.left / r.total * 1000) / 10;
      const color = meterColor[String(r.name).toLowerCase()] || '#9fb0ff';
      return '<li><span>' + esc(r.name) + '</span><span class="cbf-odds-bar" role="meter" aria-valuemin="0" aria-valuemax="' + r.total +
        '" aria-valuenow="' + r.left + '" aria-label="' + esc(r.name + ': ' + r.left + ' of ' + r.total + ' left') + '"><i style="--cbf-left:' + share +
        '%;--cbf-glow:' + color + '"></i></span><span class="cbf-odds-count">' + number(r.left) + ' / ' + number(r.total) + '</span></li>';
    }).join('');
    const packs = Number.isSafeInteger(series.packsRemaining) && Number.isSafeInteger(series.totalPacks)
      ? '<p>' + number(series.packsRemaining) + ' of ' + number(series.totalPacks) + ' Packs Left. Meters Drain as Packs Are Opened.</p>'
      : '<p>Meters Drain as Packs Are Opened.</p>';
    return '<section class="cbf-odds" aria-label="Odds Left"><h3>Odds Left</h3><ul>' + items + '</ul>' + packs + '</section>';
  }
  function mysteryProduct(pack, portrait) {
    return '<div class="cb-wrap cb-page" data-series-pool>' + bread('packs','All Packs') + '<div class="cb-detail cb-detail-with-odds">' +
      portrait + '<div class="cb-detail-copy"><h1>' +
      esc(packTitle(pack)) + '</h1>' + categoryTags(pack.id) + tierOddsPanel() + '<div data-odds-left hidden></div>' +
      '<p class="cb-detail-desc" data-series-source role="status">Loading This Product’s Card Pool…</p>' +
      '<div class="cb-actions"><span data-series-buy></span><button class="cb-secondary" type="button" data-series-demo disabled>' + icon('play',15) +
      demoOpeningLabel + '</button>' + link('packs/' + enc(pack.id) + '/pool','View Card Pool','cb-secondary') + '</div>' +
      '<p class="cb-micro">Demo openings use no Cardbits and add no cards to your vault.</p>' + (/* SITE */ site() && window.CardbitPlayerPanel ? window.CardbitPlayerPanel.html(pack) : '') + '</div></div>' + seriesGallery() + pages.detailsForPack(pack,null) + '</div>';
  }

  /* SITE */ // Demo Openings follow the live draw exactly (Trevor, Dec 9 2026: "all demo openings follow the live rules
  // for all products"). Same as fair.server.ts distinctDraw (rules 2 and 3): every possible pack of different printings
  // (and, with maxJapanese, no more than that many Japanese items; and, with minBits, worth at least that many Cardbits
  // together: rule 4 picks again until it is) is equally likely; one is picked at random. The pool
  // is the pack view's own copies (the same POOLED copies a paid opening draws from). Demos write and award nothing.
  function pickSeriesSample(cards, size, maxJapanese, minBits) {
    // DRAFT SITE ONLY (test host, never cardbit.com): ?slab=1 makes every Demo Opening land on a graded slab so the slab reveal can be checked on a phone.
    if (/site-draft/.test(location.hostname) && size === 1) {
      const qs = new URLSearchParams(location.search);
      if (qs.has('slab')) try { sessionStorage.setItem('cbDemoSlab', qs.get('slab') === '0' ? '0' : '1'); } catch {}
      let on = false; try { on = sessionStorage.getItem('cbDemoSlab') === '1'; } catch {}
      const slabs = on ? cards.filter(c => c.kind === 'slab' && c.spin && Number(c.remaining) > 0) : [];
      if (slabs.length) return [{...slabs[Math.floor(Math.random()*slabs.length)], copyId:'sample-mystery-1'}];
    }
    const printing = card => card.sameCard ? card.sameCard : window.CardbitCollectorRules?.printingKey ? window.CardbitCollectorRules.printingKey(card) : String(card.id);
    const groups = new Map();
    for (const card of cards) {
      const n = Math.max(0, Math.floor(Number(card.remaining) || 0));
      if (!n) continue;
      const k = printing(card);
      const g = groups.get(k) || groups.set(k, {copies:[], japanese:false}).get(k);
      for (let c = 0; c < n; c++) g.copies.push(card);
      if (String(card.language || '').toLowerCase() === 'japanese') g.japanese = true;
    }
    const lists = [...groups.values()];
    if (size < 1 || !lists.length) return [];
    const binds = Number.isInteger(maxJapanese) && maxJapanese < size && lists.some(g => g.japanese);
    const max = binds ? maxJapanese : size;
    // suffix[j][r][a] = packs of r different printings from j.. (end) with at most a capped ones
    const zero = () => Array.from({length:size+1}, () => new Array(max+1).fill(0n));
    const suffix = new Array(lists.length+1);
    suffix[lists.length] = zero();
    for (let a = 0; a <= max; a++) suffix[lists.length][0][a] = 1n;
    for (let j = lists.length-1; j >= 0; j--) {
      const w = BigInt(lists[j].copies.length), f = binds && lists[j].japanese ? 1 : 0, next = suffix[j+1];
      suffix[j] = next.map((row, r) => row.map((v, a) => (r === 0 || a < f ? v : v + w * next[r-1][a-f])));
    }
    const total = suffix[0][size][max];
    if (total === 0n) return [];
    const draw = () => {
      let R = randomBig() % total, r = size, a = max;
      const sample = [];
      for (let j = 0; j < lists.length && r > 0; j++) {
        const f = binds && lists[j].japanese ? 1 : 0;
        if (a < f) continue;
        const w = BigInt(lists[j].copies.length), rest = suffix[j+1][r-1][a-f];
        if (R < w * rest) {
          sample.push({...lists[j].copies[Number(R / rest)], copyId:'sample-mystery-' + (sample.length+1)});
          R %= rest; r--; a -= f;
        } else R -= w * rest;
      }
      return sample;
    };
    const short = picks => Number(minBits) > 0 && picks.reduce((t, c) => t + (Number(c.retailBits) || 0), 0) < Number(minBits);
    let sample = draw();
    for (let i = 0; i < 20000 && short(sample); i++) sample = draw();
    if (short(sample)) return [];
    if (sample.length !== size) return [];
    // Shuffle first so equal values don't always land in pool order, then lowest value first like a paid pack.
    for (let i = sample.length-1; i > 0; i--) { const k = Math.floor(Math.random()*(i+1)); [sample[i],sample[k]] = [sample[k],sample[i]]; }
    sample.forEach((c, i) => { c.copyId = 'sample-mystery-' + (i+1); });
    const ranks=window.CardbitPackStage?.tiers;
    return ranks ? sample.sort((a,b)=>(a.cardbitValue??0)-(b.cardbitValue??0) || ranks.indexOf(a.tier)-ranks.indexOf(b.tier)) : sample;
  }
  function randomBig() {
    const bytes = new Uint8Array(64);
    if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random()*256);
    return BigInt('0x' + Array.from(bytes, b => b.toString(16).padStart(2,'0')).join(''));
  }

  // Keep read-only pool views current. An opening has its own fixed result.
  function watchPoolPage(read, signal) {
    let timer, pending = false;
    function schedule() {
      clearTimeout(timer);
      /* Touch phones re-read every 2 minutes instead of 30 s (Dec 16 2026: iPhone Simulator showed the whole ~3 MB store
         state downloaded and re-parsed twice a minute on home and /packs). Coming back to the tab still refreshes at once;
         every purchase is checked against the live pool on the server either way. */
      if (!signal.aborted && !document.hidden) timer = setTimeout(refresh, matchMedia('(hover: none) and (pointer: coarse)').matches ? 120000 : 30000);
    }
    async function refresh() {
      clearTimeout(timer);
      if (document.hidden || pending || signal.aborted) return;
      pending = true;
      try { await read(); } finally { pending = false; schedule(); }
    }
    document.addEventListener('visibilitychange',refresh,{signal});
    window.addEventListener('focus',refresh,{signal});
    window.addEventListener('pageshow',event => { if (event.persisted) refresh(); },{signal});
    signal.addEventListener('abort',() => clearTimeout(timer),{once:true});
    schedule();
  }

  function mountFixtureOdds(panel, id) {
    const controller = new AbortController();
    const signal = controller.signal;
    let unavailable = false, reading = false;
    async function refreshFixture(fromMount) {
      if (working || windowOpen() || signal.aborted || reading) return;
      /* SITE (Dec 16 2026, Pixel odds jumped ~8 times on refresh): each redraw mounts this again, and an immediate re-check
         could get a slightly different count from another server copy (a shared pool settles over a few seconds), redraw,
         mount, check again... Right after live data arrived the page has nothing newer to ask for: wait for the 30 s check. */
      if (fromMount === true && Date.now() - (window.__cbStateAt || 0) < 15000) return;
      reading = true;
      try {
        const next = await window.CardbitStore.state();
        if (signal.aborted || working || windowOpen()) return;
        const poolState = packs => id === 'compare' ? packs : known(packs,id);
        if (!unavailable && JSON.stringify(poolState(next.packs)) === JSON.stringify(poolState(state?.packs))) return;
        const guideOpen = panel.querySelector('details.cg-guide:not(.cb-restocks):not(.cb-cond-guide)')?.open;
        /* SITE */ const restocksOpen = panel.querySelector('.cb-restocks')?.open, condOpen = panel.querySelector('.cb-cond-guide')?.open;
        const focused = document.activeElement?.dataset.compare;
        state = next;
        render();
        const guide = root.querySelector('details.cg-guide:not(.cb-restocks):not(.cb-cond-guide)');
        if (guide && guideOpen) guide.open = true;
        /* SITE */ const restocks = root.querySelector('.cb-restocks'); if (restocks && restocksOpen) restocks.open = true;
        /* SITE */ const condGuide = root.querySelector('.cb-cond-guide'); if (condGuide && condOpen) condGuide.open = true;
        if (focused !== undefined) root.querySelector('[data-compare="'+focused+'"]')?.focus({preventScroll:true});
      } catch {
        if (signal.aborted || unavailable) return;
        unavailable = true;
        const guide = panel.querySelector('[data-guide-body]');
        if (guide) guide.innerHTML = pages.guideBody({id},null);
        if (id === 'compare') panel.innerHTML = '<p role="status">The current pools could not be loaded. Checking again automatically.</p>';
        const summary = panel.querySelector('[data-tier-odds]');
        if (summary) summary.innerHTML = tierOddsContent({message:'Current Pull Odds Are Unavailable.'});
        panel.querySelectorAll('.cb-card-odds strong').forEach(node => { node.textContent = 'Unavailable'; });
      } finally { reading = false; }
    }
    watchPoolPage(refreshFixture,signal);
    refreshFixture(true);
    return () => controller.abort();
  }

  function mountSeriesPool(panel) {
    const controller = new AbortController();
    const signal = controller.signal;
    const snapshot = window.CardbitMysteryPool;
    const id = readRoute().split('/')[1] || 'cobalt';
    const product = editionProducts[id];
    const saved = String(snapshot?.product) === product && Array.isArray(snapshot?.cards) ? snapshot.cards : [];
    const byTitle = new Map(saved.map(card => [card.title,card]));
    const search = panel.querySelector('input');
    const status = panel.querySelector('[data-series-source]');
    const demo = panel.querySelector('[data-series-demo]');
    const theater = panel.querySelector('[data-series-opening]');
    const count = panel.querySelector('[data-series-count]');
    const grid = panel.querySelector('[data-series-cards]');
    const filters = panel.querySelector('.cb-tier-filters');
    const poolPath = 'packs/'+enc(id)+'/pool';
    const selectedTier = panel.dataset.seriesPool || '';
    const hosted = Boolean((root.dataset.previewTheme || root.dataset.memberPath) && /^https?:$/.test(location.protocol));
    const stage = window.CardbitPackStage;
    const staged = Boolean(stage && (!window.CardbitStore || window.CardbitStore.mode === 'device-test'));
    const watchOdds = (hosted || staged) && Boolean(grid) && !theater;
    let request, lastResponse;
    let filterKey = '';
    let cards = [];
    let current = false;
    let odds = {message:'Pull Odds Are Unavailable.'};
    let player;

    function showOdds(model) {
      odds = model;
      const summary = panel.querySelector('[data-tier-odds]');
      if (summary) {
        const scroll = summary.querySelector('.cb-odds-scroll');
        const left = scroll?.scrollLeft || 0;
        const focused = scroll?.contains(document.activeElement) ? document.activeElement.dataset.cbRoute : null;
        summary.innerHTML = tierOddsContent(model,poolPath);
        const replacement = summary.querySelector('.cb-odds-scroll');
        if (replacement && left) replacement.scrollLeft = left;
        if (focused) [...replacement?.querySelectorAll('a') || []].find(a => a.dataset.cbRoute === focused)?.focus({preventScroll:true});
      }
      const basis = panel.querySelector('[data-card-odds-basis]');
      if (basis) {
        basis.hidden = !model.message;
        basis.textContent = model.message || '';
      }
    }

    function clearBuy() {
      panel.querySelector('[data-series-buy]')?.replaceChildren();
      const guide = panel.querySelector('[data-guide-body]');
      if (guide) guide.innerHTML = pages.guideBody({id},null);
    }
    function showTierFilters() {
      if (!filters) return;
      const names = [...new Set(cards.map(card => tierName(card) || 'Unassigned'))].sort(compareTiers);
      if (selectedTier && !names.includes(selectedTier)) names.push(selectedTier);
      filters.hidden = !names.length;
      const key = JSON.stringify(names);
      if (filterKey === key) return;
      filterKey = key;
      filters.querySelector('.cb-tier-options').innerHTML = ['', ...names].map(name =>
        link(poolPath+(name ? '/'+enc(name) : ''),name ? tierMarkup({tier:name}) : 'All Tiers',
          'cb-tier-choice',name === selectedTier ? 'aria-current="page"' : '')).join('');
    }
    function showCards() {
      if (!grid) return;
      const normalize = window.CardbitCollectorRules.normalize;
      const terms = normalize(search.value).split(/\s+/).filter(Boolean);
      const available = availableRows(cards);
      const matches = available.filter(card => {
        const text = normalize([card.title,card.name,card.set,card.number,card.printing,card.tier].join(' '));
        return (!selectedTier || selectedTier === (tierName(card) || 'Unassigned')) && terms.every(term => text.includes(term));
      });
      count.textContent = terms.length || selectedTier ? matches.length + ' of ' + plural(available.length,'printing') : plural(available.length,'printing');
      grid.innerHTML = matches.length ? seriesCardTiles(matches,odds) :
        '<p class="cb-sub">' + (terms.length ? 'No matching printings. Try another name or set number.' : selectedTier ? 'No cards are available in this tier.' : 'No cards are available in this pool.') + '</p>';
    }

    // The shared player’s demo option controls its badge. The sample flag controls free-opening behavior.
    function showDemoResult(sample) {
      const pack = {id};
      const edition = {...skin(pack.id),id:pack.id,presentation:'storefront',image:wrapper(pack),color:skin(pack.id).hue};
      if (window.CardbitOpening?.mount) {
        try {
          player = window.CardbitOpening.mount(theater,{edition,cards:sample,demo:false,sample:true,asset,
            finishLabel:'Back to '+packTitle(pack),onFinish:()=>navigate('packs/'+id),onInspect:sampleInspect,
            onShare:()=>collectors.share(edition.name,sample,edition.image)});
          return;
        } catch { player?.destroy?.(); }
      }
      theater.innerHTML = '<h2>Opening Results</h2><div class="cb-card-grid">' + seriesCardTiles(sample) + '</div>';
    }

    function display(series) {
      if (!Array.isArray(series.cards) || !Number.isInteger(series.cardsPerPack) || series.cardsPerPack < 1 ||
          !(series.preview && window.CardbitPackStage || ['LIVE','CLOSED'].includes(series.status)) || !series.cards.every(c => c && typeof c.title === 'string' &&
            c.title.trim() && Number.isSafeInteger(c.remaining) && c.remaining >= 0)) throw Error('Invalid Product Pool');
      cards = series.cards.map(card => {
        const labels = byTitle.get(card.title);
        return {...labels,...card,tier:card.tier,name:card.name || labels?.name || card.title,image:card.imageUrl || card.image || labels?.image};
      });
      const title = panel.querySelector('[data-series-title]');
      if (title) title.textContent = (series.title || packTitle({id})).replace(/\s+Test Series(?:\s+\d+)?$/i,'');
      const copies = cards.reduce((sum,card)=>sum+card.remaining,0);
      const available = (series.status === 'LIVE' || series.preview) && series.packsRemaining !== 0 && copies >= series.cardsPerPack;
      showOdds(poolOdds(series,cards,Boolean(series.preview)));
      const leftNode = panel.querySelector('[data-odds-left]');
      if (leftNode) { const meter = oddsLeftMeter(series, cards); leftNode.innerHTML = meter; leftNode.hidden = !meter; }
      const guide = panel.querySelector('[data-guide-body]');
      if (guide) guide.innerHTML = pages.guideBody({id},current ? {...series,cards} : null,odds,poolPath);
      const stock = current ? plural(copies,'copy') + ' Remaining. ' : '';
      status.textContent = (current ? '' : 'Archived Card Pool. ') + plural(series.cardsPerPack,'card') + ' per Pack. ' + stock +
        (available ? '' : series.status === 'CLOSED' ? 'This Series Is Closed.' : 'There Are No Complete Packs Left.');
      if (theater && available && series.cardsPerPack > 1) status.textContent +=
        ' Demo Openings Use the Same Draw and Odds as Paid Packs.';
      showTierFilters();
      if (series.preview) {
        status.textContent = plural(series.cardsPerPack,'card')+' per Pack · Pool Size: '+plural(series.packsRemaining,'pack')+'.';
        if (series.startingOnly) status.textContent += ' Showing the Starting Pool. Progress Cannot Be Saved in This Browser.';
      }
      showCards();
      if (demo) demo.disabled = !available;
      const buy = panel.querySelector('[data-series-buy]');
      if (buy) {
        if (series.walletOnly && !isDemoShopper()) buy.innerHTML=available ? link('cardbits/'+id,'Buy With Cardbits','cb-primary') : '';
        else if (staged) buy.innerHTML = purchaseControl('open',id,series.priceBits,available,'Buy Pack',outWord(series));
        else if (available && (stage || id !== 'cobalt')) buy.innerHTML = link('packs/'+id+'/walkthrough','Buy Pack','cb-primary');
        else buy.replaceChildren();
      }
      if (theater && available) showDemoResult(pickSeriesSample(cards,series.cardsPerPack,series.maxJapanese,series.minBoxBits));
    }

    function displayIfChanged(series) {
      const key = JSON.stringify([series.handle,series.title,series.status,series.cardsPerPack,series.packsRemaining,
        series.completePacks,series.tiers,series.cards,series.asOf,series.startingOnly]);
      if (key === lastResponse) return;
      current = true;
      display(series);
      lastResponse = key;
    }

    async function readProductPool() {
      if (signal.aborted || request) return;
      const active = new AbortController();
      request = active;
      const timeout = setTimeout(() => active.abort(),10000);
      try {
        if (staged && hosted && /^\d+$/.test(product || '')) {
          const live = await fetch(window.CardbitSite.api('pool?product='+enc(product)),{credentials:'same-origin',cache:'no-store',signal:active.signal});
          if(live.ok){
            const actual=await live.json();
            if(actual.walletOnly && !signal.aborted){displayIfChanged(actual);return;}
          } else if(live.status!==404)throw Error('Pool Availability Could Not Be Verified');
        }
        if (staged) {
          const cancelled = new Promise((_,reject) => active.signal.addEventListener('abort',
            () => reject(Error('Pool Read Interrupted')),{once:true}));
          const ledger = await Promise.race([window.CardbitStore?.state(),cancelled]);
          if (signal.aborted || active.signal.aborted) return;
          if (ledger) state = ledger;
          const pack = ledger ? known(ledger.packs,id) : stage.initial(id);
          if (!pack) throw Error('Pool Unavailable');
          displayIfChanged({...stage.series(pack),startingOnly:!ledger || Boolean(ledger.storageUnavailable)});
          return;
        }
        if (!/^\d+$/.test(product || '')) throw Error('Missing Product');
        if (!hosted) {
          if (!snapshot?.cardsPerPack || !saved.length) throw Error('Missing Saved Pool');
          display({...snapshot,cards:saved});
          return;
        }
        const response = await fetch(window.CardbitSite.api('pool?product=' + enc(product)), {
          headers:{Accept:'application/json'},credentials:'same-origin',cache:'no-store',signal:active.signal
        });
        if (signal.aborted) return;
        if (response.status === 404) {
          if (lastResponse === 'missing') return;
          lastResponse = 'missing';
          current = false;
          cards = [];
          if (demo) demo.disabled = true;
          clearBuy();
          const title = panel.querySelector('[data-series-title]');
          if (title) title.textContent = '';
          status.textContent = 'This Product Has No Visible Card Pool in Mystery Packs.';
          showOdds({message:'Odds Will Appear When a Pool Is Linked to This Edition.'});
          showTierFilters();
          showCards();
          return;
        }
        if (!response.ok) throw Error('Pool Unavailable');
        const series = await response.json();
        if (signal.aborted) return;
        displayIfChanged(series);
      } catch {
        if (signal.aborted || lastResponse === 'unavailable') return;
        lastResponse = 'unavailable';
        current = false;
        if (!cards.length && !staged) cards = saved;
        showOdds({message:'Current Pull Odds Are Unavailable.'});
        if (demo) demo.disabled = true;
        clearBuy();
        status.textContent = 'The Current Pool Could Not Be Loaded. ' +
          (!theater && cards.length ? 'Showing the Last Available Card List. ' : '') +
          (watchOdds ? 'Checking Again Automatically.' : 'Reload to Try Again.');
        showTierFilters();
        showCards();
      } finally {
        clearTimeout(timeout);
        request = null;
      }
    }

    search?.addEventListener('input',showCards,{signal});
    demo?.addEventListener('click',()=>navigate('demo/'+id),{signal});
    if (watchOdds) watchPoolPage(readProductPool,signal);
    readProductPool();
    return () => {
      controller.abort();
      request?.abort();
      player?.destroy?.();
    };
  }

  /* SITE */ function chanceText(x) {
    if (!Number.isFinite(x) || x < 0) return null;
    if (x > 0 && x < 0.00005) return '<0.01%';
    if (x < 1 && x > 0.99995) return '>99.99%';
    return (Math.round(x * 10000) / 100).toLocaleString('en-US') + '%';
  }
  /* SITE */ function distinctOdds(pack) {
    // Rule 2 (different cards in every pack): the server counts every possible pack exactly and sends each
    // tier's chance of at least one card and each copy's chance; a merged tile adds its copies' chances.
    if (!(pack.remaining > 0)) return {message:pack.restocking?'Odds Show Again When Restocking Finishes.':'There Are No Complete Packs Left.'};
    /* SITE (Trevor, Dec 5 2026): a multi-card pack (Booster) shows each tier's odds for every card in it (sums to
       100%, like the one-card packs) plus the chance of at least one Rare or better card per pack. */
    const multi = pack.cardsPerPack > 1 && pack.tierPerCard && Object.keys(pack.tierPerCard).length;
    const chance = (multi ? pack.tierPerCard : pack.tierChance) || {};
    const names = new Map();
    for (const [name, x] of Object.entries(chance)) names.set(tierName({tier:name}) || 'Unassigned', x);
    const assigned = [...names.keys()].some(name => name !== 'Unassigned');
    const tiers = assigned ? [...names].map(([name, x]) => ({name, odds:chanceText(x)})) : [];
    /* SITE (Trevor, Dec 10 2026): show both views for multi-item packs: each slot's tier odds (add up to 100%) and the
       chance of at least one of each tier in the whole pack/box (the server's exact tierChance, same count as the draw). */
    const whole = new Map();
    if (multi) for (const [name, x] of Object.entries(pack.tierChance || {})) whole.set(tierName({tier:name}) || 'Unassigned', chanceText(x));
    const atLeast = multi && assigned && whole.size ? Object.fromEntries(tiers.map(t => [t.name, whole.get(t.name) ?? null])) : null;
    return {tiers, atLeast, card:card => chanceText(card.chanceInPack), multi:pack.cardsPerPack > 1, perCard:!!multi, cards:pack.cardsPerPack, hit:multi && pack.hitChance > 0 ? chanceText(pack.hitChance) : null, uniform:false, /* SITE: Booster Mystery Box, and Monday Madness's mixed items (Dec 27 2026) */ box:!!pack.boosterOnly || pack.style === 'box', mixed:pack.style === 'box' && !pack.boosterOnly};
  }
  function fixtureOdds(pack) {
    if (/* SITE */ pack.drawModel === 'distinct-printings') return distinctOdds(pack);
    return poolOdds({...pack,packsRemaining:pack.remaining}, pack.cards || [], pack.drawModel === 'uniform-without-replacement');
  }
  /* SITE */ function mergeCopies(cards) {
    const groups = new Map();
    for (const card of cards || []) {
      const key = [entryKey(card), card.condition || '', tierName(card)].join('|');
      const group = groups.get(key);
      if (!group) { groups.set(key, {...card}); continue; }
      group.remaining = (Number(group.remaining) || 0) + (Number(card.remaining) || 0);
      if (Number.isFinite(group.chanceInPack) && Number.isFinite(card.chanceInPack)) group.chanceInPack += card.chanceInPack;
      group.packsContaining = Number.isSafeInteger(group.packsContaining) && Number.isSafeInteger(card.packsContaining) ? group.packsContaining + card.packsContaining : undefined;
    }
    return [...groups.values()];
  }
  function fixturePoolPage(pack, walkthrough, tier = '') {
    const rows = /* SITE */ site() ? mergeCopies(pack.cards) : window.CardbitPackStage && pack.cards ? window.CardbitPackStage.aggregate(pack.cards, pack.cardsPerPack) : (pack.cards || []);
    const model = fixtureOdds(pack);
    const path = 'packs/' + enc(pack.id) + (walkthrough ? '/walkthrough' : '');
    const available = availableRows(rows).filter(card => !tier || (tierName(card) || 'Unassigned') === tier);
    const poolPath = path+'/pool';
    const pg = /* SITE */ poolPageFor(poolPath+'|'+tier, available.length);
    return '<div class="cb-wrap cb-page" data-fixture-odds>' + bread(path,packTitle(pack)) + '<h1>' +
      esc(tier ? tier+(pack.style === 'box' ? ' Items · ' : ' Cards · ')+packTitle(pack) : packTitle(pack)+(pack.style === 'box' ? ' Contents' : ' Card Pool')) + '</h1>'+
      tierOddsPanel(tierOddsContent(model,poolPath)) + (site() && pack.style === 'box' ? kindOdds(pack) : '') + (tier ? link(poolPath,'All Tiers','cb-textlink') : '')+
      '<p class="ct-count" id="cb-pool-count" tabindex="-1">'+plural(available.length,'printing')+(pg.pages > 1 ? ' · Page '+pg.no+' of '+pg.pages : '')+'</p>'+
      (available.length ? '<div class="cb-card-grid">'+seriesCardTiles(available.slice((pg.no - 1) * POOL_PER_PAGE, pg.no * POOL_PER_PAGE),model,/* SITE */ pack)+'</div>' + poolPager(pg) :
        '<p>No cards are available '+(tier ? 'in this tier.' : 'in this pool.')+'</p>')+'</div>';
  }
  /* SITE (Trevor, Dec 28 2026: "The pool for the monday madness box is very big so it takes a long time to load, we may need
     to make pages for large pools"): the full pool page drew every printing at once (Monday Madness: 642 tiles, ~19,000
     elements, a 0.8 s freeze on a desktop and several seconds on a phone). It now draws one page of POOL_PER_PAGE tiles,
     highest Cardbits first as before, with the Vault's page buttons under the grid. The page number belongs to one pack and
     tier: another pool, or another tier, starts on page 1; a refresh of the shop keeps the page (fewer pages = the last one). */
  const POOL_PER_PAGE = 60;
  let poolPage = {key:'', no:1};
  function poolPageFor(key, count) {
    const pages = Math.max(1, Math.ceil(count / POOL_PER_PAGE));
    if (poolPage.key !== key) poolPage = {key, no:1};
    poolPage.no = Math.min(Math.max(1, poolPage.no), pages);
    return {no:poolPage.no, pages};
  }
  function poolPager({no, pages}) {
    if (pages < 2) return '';
    const b = (p, label, extra = '') => '<button type="button" class="sv-page" data-cb-do="pool-page" data-page="' + p + '" ' + extra + '>' + label + '</button>';
    const nums = [];
    for (let p = 1; p <= pages; p++) {
      if (p === 1 || p === pages || Math.abs(p - no) <= 1) nums.push(b(p, String(p), p === no ? 'aria-current="page"' : 'aria-label="Page ' + p + '"'));
      else if (nums[nums.length - 1] !== '…') nums.push('…');
    }
    return '<nav class="sv-pager" aria-label="Card Pool Pages">' + b(no - 1, '‹ Previous', no === 1 ? 'disabled' : '') +
      nums.map(n => n === '…' ? '<span class="sv-gap" aria-hidden="true">…</span>' : n).join('') +
      b(no + 1, 'Next ›', no === pages ? 'disabled' : '') + '</nav>';
  }
  /* SITE */ const LOW_STOCK = 100;
  /* SITE (Trevor, Dec 6 2026): a Mystery Box shows the chance its item is a graded slab, a sealed product or a single,
     from the same count the draw uses (kindChance from the server). */
  const KIND_LABEL = {slab:'Graded Slab', sealed:'Sealed Product', card:'Single Card'};
  function kindOdds(pack) {
    /* SITE: Booster Mystery Box (Dec 8 2026): every item is a sealed booster pack, so there's no kind split to show. */
    if (pack.boosterOnly) return '';
    const chance = pack.kindChance || {};
    /* SITE: Monday Madness (Dec 27 2026): five items per box, so each row is the chance a box holds at least one of that kind. */
    const many = pack.cardsPerPack > 1, label = many ? {slab:'Graded Slab', sealed:'Sealed Product', card:'Single'} : KIND_LABEL;
    const rows = ['slab','sealed','card'].filter(k => (pack.itemKinds || []).includes(k) || chance[k] > 0)
      .map(k => '<li><span>' + label[k] + '</span><b>' + (chanceText(chance[k] || 0) || '0%') + '</b></li>');
    return rows.length ? '<div class="cb-kind-odds"><small>' + (many ? 'Chance of at Least One per Box' : 'What\'s In the Box') + '</small><ul>' + rows.join('') + '</ul></div>' : '';
  }
  /* SITE: Monday Madness (Trevor, Dec 27 2026: "explain what the box is better", then "cleaner and easier to understand. It's a lot
     of text"): three tags under the name (in place of the category list), and under the Buy buttons a picture of each kind of item
     with the chance that a box holds at least one. */
  function madnessKinds(pack) {
    const chance = pack.kindChance || {};
    // Tins, bundles and Elite Trainer Boxes in the box right now: their picture shows more than a booster pack.
    const more = (pack.cards || []).some(c => c.kind === 'sealed' && /bundle|tin|blister|collection|elite|box/i.test(c.sealedType || ''));
    const kinds = [['slab','Graded Slab'],['sealed','Sealed Product'],['card','Single']].filter(([k]) => (pack.itemKinds || []).includes(k) || chance[k] > 0);
    return !kinds.length ? '' : '<section class="cb-mad-kinds" aria-labelledby="cb-mad-kinds-title"><h2 id="cb-mad-kinds-title">What Can Be Inside</h2><small>Chance of at Least One in a Box</small><ul>'+
      kinds.map(([k, name]) => '<li><img alt="" src="/site/img/madness-box/kind-'+k+(k==='sealed' && more ? '-v2' : '-v1')+'.webp" height="150" loading="lazy" decoding="async"><span>'+name+'</span><b>'+(chanceText(chance[k] || 0) || '0%')+'</b></li>').join('')+
      '</ul><p>Keep them, ship them home or sell them back.</p></section>';
  }
  function packDetail(pack, walkthrough=false) {
    const edition = skin(pack.id);
    const portrait = '<div class="cb-detail-stage" style="--foil:' + edition.hue + '"><div class="cb-stage-ring"></div>' +
      '<img class="cb-pack-portrait" alt="' + esc(edition.name) + (pack.style === 'box' ? '' : ' foil pack') + '" src="' + esc(wrapperThumb(pack)) + '" srcset="' + esc(wrapperThumb(pack)) + ' 480w, ' + esc(wrapper(pack)) + ' 842w" sizes="(min-width: 700px) 410px, 45vw" fetchpriority="high">' + /* SITE */ (site() ? saleStickers(pack) : '') + '</div>';
    if (pack.remaining === 0 && (!pack.cards || !pack.cards.length)) {
      return '<div class="cb-wrap cb-page">'+bread('packs','All Packs')+'<div class="cb-detail">'+portrait+
        '<div class="cb-detail-copy"><h1>'+esc(edition.name)+'</h1><p class="cb-lead">'+outWord(pack)+'</p>'+(pack.restocking?'<p class="cb-sub">'+RESTOCKING_NOTE+'</p>':'')+
        link('packs','Browse Packs','cb-secondary')+'</div></div>'+pages.detailsForPack(pack)+'</div>';
    }
    if (!walkthrough && appSeriesEnabled(pack)) return mysteryProduct(pack, portrait);
    const count = pack.cardsPerPack || 5;
    const rows = /* SITE */ site() ? mergeCopies(pack.cards) : window.CardbitPackStage && pack.cards ? window.CardbitPackStage.aggregate(pack.cards, pack.cardsPerPack) : (pack.cards || []);
    const available = pack.remaining > 0;
    const inStock = availableRows(rows);
    const odds = fixtureOdds(pack);
    /* SITE (Trevor, Dec 6 2026): a Mystery Box (style "box") says Box and Item instead of Pack and Card. */
    const isBox = site() && pack.style === 'box';
    /* SITE: Slab Pack (Dec 8 2026): a pack that only holds graded slabs counts slabs, not cards. */
    const slabOnly = site() && !isBox && Array.isArray(pack.itemKinds) && pack.itemKinds.length === 1 && pack.itemKinds[0] === 'slab';
    let checkout = purchaseControl('open', pack.id, pack.priceBits, available, isBox ? 'Buy Box' : 'Buy Pack', outWord(pack));
    /* SITE (Trevor, Dec 11 2026: phone pack page): the price rides on the Buy button (phones only, via CSS); the
       quantity picker keeps it equal to the order total. */
    if (site() && available && !readRequest('open', pack.id) && Number(pack.priceBits) > 0) checkout = checkout.replace(/(<svg[^]*<\/svg>)?<\/button>$/, '<span class="cb-buy-total" data-cb-buy-total' + (onSale(pack) ? ' data-was-unit="' + Number(pack.listPriceBits) + '"><s class="cb-buy-was"><span class="cb-sr-only">Normally </span>' + number(pack.listPriceBits) + '</s>' : '>') + money(pack.priceBits) + '</span>$1</button>');
    const controls = /* SITE: quantity picker, Trevor Nov 30 2026 */ (site() && available && window.CardbitMultiPack ? window.CardbitMultiPack.picker(pack) : '') + checkout + (available ? link('demo/' + enc(pack.id), icon('play',15) + demoOpeningLabel,'cb-secondary') : '');
    const factLabels = [isBox ? 'Box Size' : 'Pack Size','Pool Size','Price'];
    /* SITE: the pack count shows only once it is low, as "Only N Left" (under 100 packs) (Trevor, Dec 5 2026). */
    const lowStock = site() && pack.id !== MADNESS /* no box counts (Trevor, Dec 25 2026) */ && pack.id !== FRIDAY /* its list refills all day */ && Number(pack.remaining) > 0 && Number(pack.remaining) < LOW_STOCK;
    const poolFact = !site() ? '<div><small>' + factLabels[1] + '</small><b>' + plural(pack.remaining, 'pack') + '</b></div>' :
      lowStock ? '<div class="cb-fact-low"><small>' + (isBox ? 'Boxes' : 'Packs') + ' Left</small><b>Only ' + number(pack.remaining) + ' Left</b></div>' : '';
    const factsMarkup = (isBox && pack.id !== MADNESS ? kindOdds(pack) : '') + '<div class="cb-facts' + (site() && !poolFact ? ' cb-facts-2' : '') + '"><div><small>' + factLabels[0] + '</small><b>' + plural(count, isBox ? (pack.boosterOnly ? 'booster pack' : 'item') : slabOnly ? 'slab' : 'card') +
      '</b></div>' + poolFact + '<div><small>' + factLabels[2] + '</small><b>' + /* SITE */ wasPrice(pack) + money(pack.priceBits) + '</b></div></div>';

    const path = 'packs/' + enc(pack.id) + (walkthrough ? '/walkthrough' : '');
    const intro = '<div class="cb-detail-copy"><h1>' + esc(edition.name) +
      '</h1>' + (countText(pack, true) ? '<p class="cb-count-line">' + esc(countText(pack, true)) + '</p>' : '') + /* SITE */ (site() ? saleLine(pack) : '') + categoryTags(pack.id) + (/* SITE */ site() && !walkthrough ? fairBadge(pack) : '') + tierOddsPanel(tierOddsContent(odds,path+'/pool')) + factsMarkup + (/* SITE */ !walkthrough ? slabsInsideNote(pack) + freePackNote(pack) + grailTicketNote(pack) + spotlightNote(pack) : '') + '<div class="cb-actions">' + controls + link(path+'/pool',isBox ? 'View Box Contents' : slabOnly ? 'View Slab Pool' : 'View Card Pool','cb-secondary') + '</div>' + (site() && pack.id === MADNESS ? madnessKinds(pack) : '') + (/* SITE */ site() && window.CardbitPlayerPanel ? window.CardbitPlayerPanel.html(pack) : '') + '</div>';

    const remaining = available ? (pack.remainingCards ?? rows.reduce((sum, card) => sum + (Number(card.remaining) || 0), 0)) : 0;
    const poolNote = odds.message ? '<p class="cb-sub">' + esc(odds.message) + '</p>' : '';
    const visibleCards = inStock;
    const tiles = visibleCards.length ? '<div class="cb-card-grid">' + seriesCardTiles(visibleCards.slice(0,10),odds,/* SITE */ pack, site()) +
      '</div>' : empty('Pool Unavailable', 'No Eligible Card Records Were Returned.', '', '', 'pack');
    const fullList = inStock.length > 10 ? link(path+'/pool','View All ' + number(inStock.length) + ' Printings','cb-secondary') : '';

    return '<div class="cb-wrap cb-page" data-fixture-odds>' + bread('packs', 'All Packs') + '<div class="cb-detail cb-detail-with-odds">' + portrait + intro +
      '</div>' + (/* SITE */ site() && !walkthrough ? topChaseSpot(pack, inStock) : '') + '<section class="cb-pool"><div class="cb-section-head"><div>' +
      '<h2>' + (isBox ? 'Inside This Box' : 'Inside This Edition') + '</h2></div>' + (/* SITE */ site() && (pack.id === MADNESS || pack.id === FRIDAY || !(remaining > 0 && remaining < LOW_STOCK)) ? '' : '<span>' + plural(remaining, 'eligible copy') + '</span>') + '</div>' +
      poolNote + tiles + fullList + (/* SITE: sealed boosters have no card condition */ site() && !pack.boosterOnly ? conditionGuide(pack) : '') + '</section>' + pages.detailsForPack(pack,pack,odds,path+'/pool') + (/* SITE */ site() ? restockHistory(pack) : '') + '</div>';
  }
  /* SITE (Trevor, Dec 6 2026): Top Chase bar on one-card pack pages: a slim bar with the highest Card Shop price card
     still in the pool, its Cardbits and its multiplier of the pack price ("6.2x Pack Value"). Not on multi-card packs
     (Booster). The "X% Chance of 2x+" line was removed (Trevor, Dec 6 2026): just the chase, Cardbits and multiplier. */
  function topChaseSpot(pack, rows) {
    if (!(pack.cardsPerPack === 1) || !(pack.remaining > 0) || !rows?.length || !(pack.priceBits > 0)) return '';
    /* SITE (Dec 14 2026): the biggest card that isn't a LEGEND half, BREAK or Energy card (chase appeal 0). */
    const pickable = rows.filter(c => c.appeal !== 0);
    const pool = pickable.length ? pickable : rows;
    const top = pool.reduce((best, c) => (poolValue(c) ?? -1) > (poolValue(best) ?? -1) ? c : best, pool[0]);
    const value = poolValue(top);
    if (!(value > 0)) return '';
    const mult = Math.floor((value / pack.priceBits) * 10) / 10;
    /* Dec 9 2026 cleanup (Trevor: "looks really bad"): bigger frameless card picture, name on up to two lines, the set
       line, and the Cardbits + multiplier on their own row, tinted with the card's tier color. */
    const tier = tierName(top), color = tier ? tierColor(tier) : '';
    const set = setLine(top);
    const inner = '<span class="cb-topchase-art" aria-hidden="true">' + frontScan(top, true) + '</span>' +
      '<span class="cb-topchase-copy"><span class="cb-topchase-kicker">Top Chase' + (tier ? '<span class="cb-topchase-tier"> · ' + esc(tier) + '</span>' : '') + '</span>' +
      '<span class="cb-topchase-name">' + esc(displayName(top)) + '</span>' +
      (set ? '<span class="cb-topchase-set">' + esc(set) + '</span>' : '') +
      '<span class="cb-topchase-stats"><span class="cb-topchase-value">' + money(value) + '</span>' +
      (mult >= 1 ? '<span class="cb-topchase-pill">' + mult.toFixed(1) + 'x ' + (pack.style === 'box' ? 'Box' : 'Pack') + ' Value</span>' : '') + '</span></span>';
    const label = esc('Top Chase: ' + displayName(top) + ', ' + number(value) + ' Cardbits' + (mult >= 1 ? ', ' + mult.toFixed(1) + 'x the pack price' : ''));
    const style = color ? ' style="--tc:' + color + '"' : '';
    /* SITE: a slab opens its Slab Details, not the raw card's page (Dec 8 2026). */
    if (top.kind === 'slab') return '<button type="button" class="cb-topchase is-slab" data-cb-do="slab-detail" data-pack="' + esc(pack.id) + '" data-id="' + esc(top.id) + '" aria-label="' + label + '"' + style + '>' + inner + '</button>';
    return link(printingRoute(top), inner, 'cb-topchase'+(isBigBox(top)?' is-box'+otherBox(top):''), ('aria-label="' + label + '"' + style).trim());
  }
  /* SITE */ // Condition Guide (Trevor, Nov 30 2026): closed dropdown in the pool area of every pack page. Shows what each grade means and which ones this pack takes.
  const CONDITION_GUIDE = [
    ['Near Mint','NM','Looks fresh from the pack. At most a tiny edge or corner nick or a light scratch you only see up close.'],
    ['Lightly Played','LP','Light wear: small border or corner whitening, light scuffs or scratches. No creases, bends or water damage.'],
    ['Moderately Played','MP','Clear wear: border and corner whitening, scratches or scuffing across the card, and possibly a small crease.'],
    ['Heavily Played','HP','Heavy wear: strong whitening, creases, scratches or scuffing. Still in one piece with nothing missing.'],
    ['Damaged','DMG','Damage beyond wear, such as a tear, a bend, water damage, writing or a missing piece.']
  ];
  function conditionGuide(pack){
    const raw = Array.isArray(pack.conditions) ? pack.conditions.map(c => String(c).trim().toLowerCase()) : null;
    const takes = name => !raw || raw.includes(name.toLowerCase());
    const allowed = CONDITION_GUIDE.filter(([name]) => takes(name));
    const list = allowed.map(([name]) => name);
    const summary = !raw ? 'Any Condition' : list.length === 1 ? list[0] + ' only' : list.slice(0,-1).join(', ') + ' or ' + list[list.length-1];
    const lead = !raw ? 'This pack can include cards in any condition, from Near Mint down to Damaged.' :
      allowed.length === 1 ? 'Every card in this pack is ' + list[0] + '.' : 'Cards in this pack are ' + summary + '.';
    const rows = CONDITION_GUIDE.map(([name,code,text]) => '<li class="' + (takes(name) ? 'is-in' : 'is-out') + '"><div><b>' + esc(name) +
      '</b><span class="cb-cond-code">' + code + '</span><small>' + (takes(name) ? 'In This Pack' : 'Not in This Pack') + '</small></div><p>' + esc(text) + '</p></li>').join('');
    return '<details class="cg-guide cb-cond-guide"><summary><span>Condition Guide <small class="cb-cond-summary">' + esc(summary) + '</small></span>' + icon('chevron',18) + '</summary><div>' +
      '<p class="cb-sub">' + esc(lead) + ' Every card shows its condition tag (NM, LP, MP, HP or DMG) on its card in the pool, when you pull it and in My Vault. Each card\'s Cardbit value and sell-back offer use the price for its condition.</p>' +
      '<ul class="cb-cond-list">' + rows + '</ul></div></details>';
  }
  /* SITE */ // Provably Fair badge (Trevor, Nov 30 2026): every pack page links to this pack's proof on Verified Shuffle
  // (draw rule, published pool version + SHA-256, browser hash check, and the customer's own openings of this pack).
  function fairBadge(pack){
    return '<a class="cb-fair-badge" href="/verified-shuffle?pack=' + enc(pack.id) + '#pack-proof" aria-label="Provably Fair: see the proof for this pack">' +
      '<svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>' +
      '<span>Provably Fair</span><small>See the Proof</small>' + icon('arrow',14) + '</a>';
  }
  /* SITE */ // Verified restocks: every published pool version, newest first. Odds above already use what's left now.
  function restockHistory(pack){
    const list = Array.isArray(pack.restocks) ? pack.restocks : [];
    if (!list.length) return '';
    const day = iso => { try { return new Date(iso).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}); } catch { return ''; } };
    const tierLine = t => Object.entries(t || {}).filter(([k,n]) => k !== 'Unpriced' && n > 0).map(([k,n]) => number(n) + ' ' + esc(k)).join(', ');
    const rows = list.slice(0,8).map(r => {
      const changes = r.starting ? 'Starting Pool' : [r.added ? '+' + plural(r.added,'Card') : '', r.removed ? '−' + plural(r.removed,'Card') : ''].filter(Boolean).join(' · ');
      const tiers = !r.starting && r.added ? tierLine(r.addedTiers) : '';
      return '<li><div><b>Version ' + number(r.version) + '</b><span>' + esc(day(r.at)) + '</span></div><p>' + esc(changes) + ' · ' + plural(r.poolSize,'Card') + ' in Pool' +
        (tiers ? '<br><small>Added: ' + tiers + '</small>' : '') + (r.note && !r.starting ? '<br><small>' + esc(r.note) + '</small>' : '') + '</p>' +
        '<a class="cb-textlink" href="/api/pool-version?pack=' + enc(pack.id) + '&amp;v=' + enc(r.version) + '" target="_blank" rel="noopener">Card List</a>' +
        '<code title="SHA-256 of every card ID in this version">' + esc(String(r.poolHash || '').slice(0,16)) + '…</code></li>';
    }).join('');
    // Bottom of the pack page, closed until opened (Trevor, Nov 27 2026).
    return '<details class="cg-guide cb-restocks"><summary><span>Restock History <small class="cb-restock-version">Pool Version ' + number(list[0].version) + '</small></span>' + icon('chevron',18) + '</summary><div>' +
      '<p class="cb-sub">Cards Join or Leave This Pool Only in a Published Restock. Each Version Lists Every Card With a SHA-256 Hash, and Verified Shuffle Shows Which Version Each Opening Drew From.</p>' +
      '<ol class="cb-restock-list">' + rows + '</ol></div></details>';
  }
  function purchaseControl(action,id,price,available,label,out='Sold Out'){
    if(!available && !readRequest(action,id))return out==='Restocking'?'<button class="cb-primary cb-restocking-btn" type="button" disabled>Restocking</button><p class="cb-restocking-note">'+RESTOCKING_NOTE+'</p>':'<button class="cb-primary" type="button" disabled>'+esc(out)+'</button>';
    return btn('review',(readRequest(action,id)?'Check Previous Request':label)+icon('arrow'),'cb-primary','data-action="'+action+'" data-id="'+esc(id)+'"');
  }
  let shopPosition=0, restoreShopOnLoad=true;
  const positionKey='cardbit:singles-position:v2';
  function saveShopPosition(){
    shopPosition=window.scrollY || 0;
    try{sessionStorage.setItem(positionKey,String(shopPosition));}catch{}
  }
  function restoreShopPosition(){
    requestAnimationFrame(()=>{if(readRoute()==='shop')window.scrollTo(0,shopPosition);});
  }
  function loadShopSearch(){
    try{
      const previous=JSON.parse(sessionStorage.getItem('cardbit:singles-search:v1')||'null');
      shopPosition=Math.max(0,Number(sessionStorage.getItem(positionKey) ?? previous?.shopPosition)||0);
    }catch{}
  }
  const catalog=window.CardbitCatalogFilters;
  const singlesFilters=catalog.create(context,'shop',()=> (state.singles||[]).map(card=>({
    key:card.id,name:cardName(card),variants:[catalog.listing(card,retailAmount(card),{
      availability:card.available>0?'In Stock':'Sold Out'
    })]
  })),({variants},index)=>shopTile(variants[0].card,pages.metadata(variants[0].card),/* SITE */ site() && index<15));
  const option=(v,l,current)=>'<option value="'+esc(v)+'" '+(current===v?'selected':'')+'>'+esc(l)+'</option>';
  function shop(){return singlesFilters.page();}
  function single(c) {
    const zoom = btn('inspect-single',icon('expand',16)+'Inspect Card','cb-secondary','data-id="'+esc(c.id)+'"');
    const retail = retailAmount(c);
    const canBuy = retail != null && c.priceBits === retail;
    const price = retail == null ? 'Price Pending' : money(retail);
    const buy = canBuy ? purchaseControl('buy',c.id,retail,c.available>0,/* SITE */ c.kind==='slab'?'Buy This Slab':'Buy This Card') :
      '<button class="cb-primary" type="button" disabled>Price Unavailable</button>';
    /* SITE card page (Trevor, Dec 1 2026): Buy and Trade side by side, chips, stock, sell-back offer, what you get, card details, more from the set. */
    if (site()) {
      const num = String(c.number || '').split('/')[0].trim();
      const safe = num.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const full = cardName(c);
      const title = (num && full.replace(new RegExp('\\s+[-\u2013]\\s+#?'+safe+'(?:/[A-Za-z0-9-]+)?(?=\\s*(?:\\(|$))'),'').trim()) || full;
      const condShort = {'near mint':'NM','lightly played':'LP','moderately played':'MP','heavily played':'HP','damaged':'DMG'}[String(c.condition||'').toLowerCase()];
      const chip = (t,cls='') => t ? '<span class="cbs-chip'+cls+'">'+esc(t)+'</span>' : '';
      /* SITE (Trevor, Dec 31 2026): a graded slab for sale. Its own pictures, grade and cert; there is one of each. */
      const slab = c.kind==='slab', grade = slab ? [c.grader,c.grade].filter(Boolean).join(' ') || 'Graded Slab' : '';
      const chips = '<div class="cbs-chips">'+(c.tier?'<span class="cbs-chip cbs-tier" data-tier="'+esc(c.tier)+'">'+esc(c.tier)+'</span>':'')+(slab?chip(grade)+chip('Graded Slab'):chip(condShort?condShort+' · '+c.condition:c.condition))+chip(c.printing)+chip(pages.language(c.language))+chip(c.rarity)+'</div>';
      const left = Number(c.available)||0;
      const stock = left<=0 ? '<span class="cbs-stock out">Sold Out</span>' : '<span class="cbs-stock">'+(left===1?'Only 1 Left':number(left)+' In Stock')+'</span>';
      const trade = canBuy&&left>0&&account() ? '<button type="button" class="cb-secondary cbx-open" data-exchange="'+esc(c.id)+'" data-price="'+retail+'" data-name="'+esc(full)+'">Trade In Vault Cards</button>' : '';
      const sell = c.canBuyback && c.buybackBits>0 ? '<p class="cbs-sell">'+icon('check',16)+'<span>Sell It Back Anytime. <b>Today\u2019s Offer: '+money(c.buybackBits)+'</b>. Offers Change Daily With the Market.</span></p>' : '';
      const perks = '<ul class="cbs-perks">'+
        '<li>'+icon('binder',20)+'<div><b>Goes Straight to My Vault</b><span>Hold it, sell it back or ship it whenever you like.</span></div></li>'+
        '<li>'+icon('ship',20)+'<div><b>Ships From Our Vault</b><span>600 Cardbits per shipment, free with 30+ cards or 10,000+ Cardbits of cards. US only, processed within 48 hours.</span></div></li>'+
        '<li>'+icon('single',20)+(slab?'<div><b>This Exact Slab</b><span>The picture shows the slab you get, with the same grade and cert number.</span></div>':'<div><b>Condition Checked by Our Team</b><span>Your copy is graded '+esc(c.condition||'Near Mint')+'. The picture is a stock image, so centering and wear on your copy may differ.</span></div>')+'</li></ul>';
      const more = (state.singles||[]).filter(x=>String(x.id)!==String(c.id)&&x.available>0&&x.name!==c.name);
      const fromSet = more.filter(x=>x.set&&x.set===c.set);
      const picks = (fromSet.length?fromSet:more).slice(0,5);
      const related = picks.length ? '<section class="cb-separated cbs-more">'+sectionHd(fromSet.length?'More From '+c.set:'More From Cardbit','shop','View All')+'<div class="cb-card-grid cb-featured">'+picks.map(x=>shopTile(x,cardSet(x))).join('')+'</div></section>' : '';
      return '<div class="cb-wrap cb-page cbs-page">'+bread('shop','Trade Market')+'<div class="cb-detail"><div class="cb-detail-stage cb-single-stage">'+
        cardViewer(c,zoom)+'</div><div class="cb-detail-copy cbs-copy">'+chips+'<h1>'+esc(title)+'</h1><p class="cb-edition-line">'+esc(cardSet(c))+(c.number?' <span>· #'+esc(c.number)+'</span>':'')+'</p>'+
        '<div class="cbs-buy"><div class="cbs-price-row"><h2 class="cb-price">'+price+'</h2>'+stock+'</div>'+
        '<div class="cbs-actions'+(trade?'':' solo')+'">'+buy+trade+'</div>'+(trade?'<p class="cbx-hint">Trade In Vault Cards sells back cards from your vault toward this '+(slab?'slab':'card')+' in one step.</p>':'')+sell+'</div>'+
        perks+'<h2 class="cbs-h">'+(slab?'Slab Details':'Card Details')+'</h2>'+facts([['Grade',grade],['Cert Number',slab?c.certNumber:''],['Set',c.set],['Card Number',c.number],['Printing',c.printing],['Language',pages.language(c.language)],['Condition',slab?'':c.condition],['Rarity',c.rarity]])+
        '</div></div>'+pages.variantList(c)+related+'</div>';
    }
    return '<div class="cb-wrap cb-page">'+bread('shop','Shop Singles')+'<div class="cb-detail"><div class="cb-detail-stage cb-single-stage">'+
      cardViewer(c,zoom)+'</div><div class="cb-detail-copy"><h1>'+esc(cardName(c))+'</h1><p class="cb-edition-line">'+esc(cardSet(c))+'</p>'+
      '<h2 class="cb-price">'+price+'</h2>'+facts([['Printing',c.printing],['Language',pages.language(c.language)],['Condition',c.condition],['Card Number',c.number]])+
      buy+'</div></div>'+pages.variantList(c)+'</div>';
  }
  function facts(pairs){return '<dl class="cb-data">'+pairs.filter(([,v])=>v!=null&&v!=='').map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>';}
  function memberEntry(forWallet=false) {
    const signedIn = root.hasAttribute('data-member-signed-in');
    const destination = root.dataset.memberPath + (forWallet ? '#cbp-cardbits' : '');
    const target = new URL(signedIn ? destination : root.dataset.memberSignIn, location.href);
    if (!signedIn && forWallet) target.searchParams.set('return_to',destination);
    const label = signedIn ? (forWallet ? 'Open My Wallet' : 'Open My Packs') : 'Sign In to Cardbit';
    return '<a class="cb-primary" href="'+esc(target)+'">'+label+icon('arrow')+'</a>';
  }
  function loginForm(context='Your Collector Account', localProfiles=false){
    /* SITE */ if (site()) return '<div class="cb-login"><p class="cb-kicker">Collector Account</p><h2>'+esc(context)+'</h2><p>Sign In With Google or an Email Code to Open Packs, Hold Cards in Your Vault and Buy Cardbits.</p><a class="cb-primary" href="'+esc(window.CardbitSite.signInURL())+'">Sign In'+icon('arrow')+'</a></div>';
    if (root.dataset.memberPath && inBrowser() && !localProfiles) {
      return '<div class="cb-login"><h2>'+esc(context)+'</h2>'+memberEntry()+'</div>';
    }
    const demo=inBrowser();return '<div class="cb-login"><p class="cb-kicker">'+(demo?'On This Device':'Collector Account')+'</p><h2>'+esc(context)+'</h2><p>'+(demo?'Choose a Profile to Keep Your Collection on This Device.':'Sign In to View Your Packs and Vault.')+'</p><form data-cb-form="login">'+(demo?'<label>Collector Profile<select name="name"><option value="new-riley">Riley · Start with a Sealed Pack</option><option value="new-casey">Casey · Start with an Empty Vault</option><option value="resume-tour">Resume My Collection</option><option value="avery">Avery</option><option value="morgan">Morgan</option></select></label>':'<label>Username<input name="name" required autocomplete="username" autocapitalize="none" spellcheck="false"></label><label>Passphrase<input name="password" required type="password" autocomplete="current-password"></label>')+'<div data-dialog-error aria-live="polite"></div><button type="submit" class="cb-primary">'+(demo?'Continue as Collector':'Sign In')+icon('arrow')+'</button></form></div>';
  }
  function copyDetail(c){
    const held=isHeld(c);
    // No TCGplayer market or retail values on customer pages (Trevor, Nov 30 2026); only the Vault total shows market value.
    return '<div class="cb-wrap cb-page">'+bread('binder','My Vault')+'<div class="cb-detail"><div class="cb-detail-stage cb-single-stage">'+cardViewer(c,'',true)+'</div><div class="cb-detail-copy"><p class="cb-kicker">'+(/* SITE */ c.status==='shipped'?'Shipped Copy':inVault(c)?'Vault Copy':'Sold Back Copy')+'</p><h1>'+esc(cardName(c))+'</h1><p class="cb-edition-line">'+esc(cardSet(c))+'</p>'+vaultStatusIcon(c)+valueLine(c)+facts(/* SITE slab value (Dec 9 2026) */ c.kind==='slab'?[['Slab Value',Number(c.priceBits)>0?money(c.priceBits):''],['Grade',String((c.grader||'')+' '+(c.grade||'')).trim()],['Cert Number',c.certNumber],['Origin',c.openingId?'Pack Opening':/* SITE: slabs can be bought too (Dec 31 2026) */ (c.kind==='slab'&&!c.bought)||c.kind==='sealed'?'Prize':'Cardbit Shop'],['Copy Reference',c.id]]:[['Condition',c.condition],['Printing',c.printing],['Origin',c.openingId?'Pack Opening':/* SITE: slabs can be bought too (Dec 31 2026) */ (c.kind==='slab'&&!c.bought)||c.kind==='sealed'?'Prize':'Cardbit Shop'],['Copy Reference',c.id]])+(held?'<p class="cb-detail-desc">This Copy Is Already in Your Vault. Keep It Here, Accept an Available Buyback Offer, or Request Shipping.</p><div class="cb-copy-actions">'+link('binder',icon('check',16)+'Keep in My Vault','cb-primary')+(Number.isFinite(c.buybackBits)&&c.buybackBits>0?btn('review','Sell Back · '+money(c.buybackBits),'cb-secondary','data-action="buyback" data-id="'+esc(c.id)+'"'):'')+link('ship-together/select/'+enc(c.id),icon('ship',16)+'Request Shipping','cb-secondary')+'</div>':'<p class="cb-detail-desc">'+(c.status==='shipping'?'Your Shipping Selection Is Saved. No Postage Has Been Purchased.':/* SITE */ c.status==='shipped'?'This Copy Has Shipped to You.':'You Sold This Copy Back for Cardbits. It Is No Longer in Your Vault.')+'</p>')+/* SITE Share Your Pull from My Vault (Dec 4 2026) */(site()&&c.openingId?'<div class="cb-actions cb-share-copy">'+btn('share-copy','Share This Card','cb-secondary','data-id="'+esc(c.id)+'"')+'</div>':'')+(c.status==='shipping'?link('shipments/'+enc(c.shipRequestId||'copy-'+c.id),'View Shipment '+icon('arrow',15),'cb-textlink'):'')+(c.openingId?link('openings/'+enc(c.openingId),'View Original Opening '+icon('arrow',15),'cb-textlink'):'')+'</div></div></div>';
  }
  function topupControl(amount){
    const demo=isDemoShopper(),bonus=demo ? topupBonus(amount) : 0;
    const best=demo && amount===50000;
    const blocked=bonus && !state?.topupPromotions;
    const action=blocked ? '<button type="button" class="cb-secondary" disabled>Unavailable</button>' :
      btn('review',icon('plus',16)+'Add to Wallet',best?'cb-primary':'cb-secondary','data-action="topup" data-amount="'+amount+'"');
    return '<article class="cb-package'+(bonus?' cb-package-bonus':'')+(best?' cb-package-best':'')+'">'+(best?'<span class="cb-package-flag">Best Value</span>':'')+
      (window.cardbitValueIcon?'<img class="cb-package-coin" alt="" width="44" height="48" src="'+esc(window.cardbitValueIcon)+'">':'')+
      '<div class="cb-package-total"><strong class="cb-package-number">'+number(amount+bonus)+'</strong><span class="cb-package-unit">Cardbits</span></div>'+
      '<p class="cb-package-math">'+(bonus?number(amount)+' + '+number(bonus)+' Bonus':'No Bonus')+'</p>'+
      (bonus?'<span class="cb-package-chip">+'+Math.round(bonus*100/amount)+'% Bonus</span>':'')+
      (demo?'<p class="cb-package-price">$'+number(amount/100)+'</p>':'')+action+'</article>';
  }
  function bitsPage(){
    if(root.dataset.memberPath && !isDemoShopper() && root.hasAttribute('data-member-signed-in')){
      return '<div class="cb-wrap cb-page cb-wallet"><h1>My Cardbits</h1><section data-real-wallet><div data-wallet-body aria-live="polite">Loading Your Wallet…</div></section></div>';
    }
    if (root.dataset.memberPath && !isDemoShopper()) {
      return '<div class="cb-wrap cb-page cb-wallet"><h1>My Cardbits</h1><div data-wallet-catalog></div><p class="cb-sub">Sign In to View Your Balance and Purchase Options.</p>'+memberEntry(true)+'</div>';
    }
    if(!account())return '<div class="cb-wrap cb-page cb-narrow">'+loginForm('My Cardbits')+'</div>';
    const records=state.history||[];
    return '<div class="cb-wrap cb-page cb-wallet"><p class="cb-kicker">Collector Account</p><h1>My Cardbits</h1><div class="cb-wallet-card"><span class="cb-bit-emblem">'+icon('bits',46)+'</span><div><small>Available Balance</small><h2>'+number(account().bits)+' <em>Cardbits</em></h2></div></div><section class="cb-topups cb-wallet-packages"><div class="cb-package-head"><h2>Add Cardbits</h2><p>'+(isDemoShopper()?'100 Cardbits = $1.00. The $500 Package Includes 5% Bonus Cardbits.':'Choose an Amount to Add to This Collector Profile.')+'</p></div><div class="cb-package-grid">'+(isDemoShopper()?[1000,5000,10000,50000]:[100,500,1000]).map(topupControl).join('')+'</div></section><section>'+sectionHd('Balance History')+(records.length?'<div class="cb-history">'+records.slice().sort((a,b)=>new Date(b.at)-new Date(a.at)).map(t=>'<div class="cb-history-row"><div>'+icon(t.delta>0?'plus':'bits')+'<span><b>'+esc(String(t.label || '').replace(/^Starting test balance$/i,'Opening Balance').replace(/\b(?:test |demo )?(?:Cardbits|Bits?)\b/gi,'Cardbits').replace(/^Demo top-up$/i,'Cardbits Added'))+'</b><small>'+esc(describeDate(t.at))+'</small></span></div><strong class="'+(t.delta>0?'cb-credit':'')+'">'+(t.delta>0?'+':'')+number(t.delta)+' Cardbits</strong></div>').join('')+'</div>':'<p class="cb-sub">Your First Cardbits Transaction Will Appear Here.</p>')+'</section></div>';
  }
  function resultPage(o){
    const pack=known(state.packs,o.packId),label=pack?packTitle(pack):skin(o.packId).name;
    return '<div class="cb-wrap cb-page">'+bread('binder','My Vault')+'<div class="cb-section-head"><div><p class="cb-kicker">Saved Opening</p><h1>'+esc(label)+' Spread</h1></div>'+btn('replay',icon('play',16)+'Replay Opening','cb-secondary','data-id="'+esc(o.id)+'"')+'</div><p class="cb-lead">'+plural(o.cards.length,'assigned card')+' · '+esc(describeDate(o.at))+'</p>'+(/* SITE */ site()?'<div data-cbgp-slot="'+esc(o.id)+'"></div>':'')+'<div class="cb-card-grid cb-spread">'+o.cards.map((c,i)=>cardTile(c,'binder/'+enc(c.id),cardSet(c),'<span>Pull '+(i+1)+'</span>'+chip(copyStatus(c)))).join('')+'</div><div class="cb-actions">'+btn('share-saved','Share This Pull','cb-secondary','data-id="'+esc(o.id)+'"')+(/* SITE */ o.cards.some(inVault)?link('vault/opening/'+enc(o.id),'View These '+o.cards.filter(inVault).length+' in My Vault'+icon('arrow'),'cb-primary'):'')+link('packs','Browse Packs','cb-secondary')+'</div></div>';
  }
  let lastSample=null; // the demo pull on screen, so Share This Pull shares those cards (not a new draw)
  function demoCards(pack){
    if(window.CardbitPackStage || isDemoShopper())return pickSeriesSample(pack.cards || [],pack.cardsPerPack,pack.maxJapanese,pack.minBoxBits);
    const reference=window.CardbitStock;
    const definition=known(reference?.packs,pack.id),rows=definition?.cardIds?.length?
      definition.cardIds.slice(0,5).map(id=>known(reference.cards,id)).filter(Boolean):[...(pack.cards||[])].sort((a,b)=>String(a.id).localeCompare(String(b.id))).slice(0,5);
    return rows.map((c,i)=>({...c,copyId:'sample-'+pack.id+'-'+(i+1),image:artURL(c)}));
  }
  function demoSpread(pack,cards){
    return '<div class="cb-wrap cb-page">'+bread('packs/'+enc(pack.id),packTitle(pack)+' pack')+'<p class="cb-kicker">'+'Demo — No Purchase'+'</p><h1>Your Pulls</h1><p class="cb-lead">Replay to See the Same Cards. Demo Openings Stay Outside Your Vault.</p><div class="cb-card-grid">'+cards.map(c=>/* SITE */ site() ? productCard(c,{tier:true,value:poolValue(c),sellBack:cardBuyback(c).amount}) : '<article class="cb-card-tile">'+art(c)+'<h3>'+esc(cardName(c))+'</h3>'+tierMarkup(c)+'<small>'+esc(cardSet(c))+'</small></article>').join('')+'</div>'+btn('share-sample','Share This Pull','cb-primary','data-id="'+esc(pack.id)+'"')+'</div>';
  }
  /* SITE: a slab in a pack pool (Dec 8 2026): its render front and back with the grade and cert. */
  function slabInspect(card){
    /* SITE (Trevor, Dec 14 2026: tapping a card brings up the card page but a slab "brings up a different type of product
       page"): a slab still in a pack opens its own full product page (chase/slab:<id>, same layout as a card page). */
    if(site()&&(state?.packs||[]).some(p=>(p.cards||[]).some(x=>String(x.id)===String(card.id)))){
      const r='chase/'+enc('slab:'+card.id), here=readRoute();
      if(here!==r){try{sessionStorage.setItem('cardbit:card-from',JSON.stringify({route:r,from:here,label:'Back'}));}catch{}}
      document.querySelector('dialog[open].cb-modal, .cb-modal dialog[open]')?.close?.();
      navigate(r);return;
    }
    const grade=[card.grader,card.grade].filter(Boolean).join(' ');
    modal('<p class="cb-kicker">Slab Details</p><h2>'+esc(cardName(card))+'</h2>'+tierMarkup(card)+'<p>'+esc(cardSet(card))+'</p><div class="cb-sample-image cb-slab-image">'+cardViewer(card)+'</div>'+
      facts([['Grade',grade],['Cert Number',card.certNumber],['Card Number',card.number],['Printing',card.printing]]));
  }
  function sampleInspect(card){
    /* SITE */ if(card.kind==='slab')return slabInspect(card);
    modal('<p class="cb-kicker">Card Details</p><h2>'+esc(cardName(card))+'</h2>'+tierMarkup(card)+'<p>'+esc(cardSet(card))+'</p><div class="cb-sample-image">'+cardViewer(card)+'</div>'+facts([['Card Number',card.number],['Printing',card.printing]])+'');
  }
  function helpPage(isPolicy=false){
    const portablePolicies=document.getElementById('cb-portable-policies');
    if (isPolicy && portablePolicies) return portablePolicies.innerHTML;
    const how = !isPolicy && document.getElementById('cb-portable-how');
    if (how) { window.cardbitHowContext = {packs: state?.packs || [], href, slug: p => skin(p.id).slug}; return how.innerHTML; }
    const faq = [
      ['How Do I Open a Pack?','Choose an Edition to See Its Cards, Pull Odds and Price in Cardbits. Open the Pack, Skip to the Results or Replay the Reveal from My Vault.'],
      ['Where Are My Cards?','My Vault Shows Your Individual Copies, Their Current Status, and the Openings They Came from. A Bought Single Goes Straight to Your Vault.'],
      ['Can I Sell Back a Single?', 'Yes. Shop Singles Charges Full Poke-Collect Retail. Open the Card in My Vault to See Its Buyback Offer in Cardbits and Choose Sell Back.'],
      ['What Can I Do with a Pull?','Keep the Card in My Vault, Request Delivery or Accept an Available Buyback Offer in Cardbits.'],
      ['How Does Shipping Work?','In My Vault, Choose the Cards You Want Delivered Together. Review the Destination, Shipping Charge and Any Applicable Tax Before Confirming.'],
      ['What Happens If I Replay?','The Opening Displays Your Previously Assigned Copies in the Same Order. Replays Carry No Cardbits Charge.']
    ];
    if(root.dataset.question && root.dataset.answer)faq.push([displayTitle(root.dataset.question),displayTitle(root.dataset.answer)]);
    const policy=[
      ['Cardbits','Pack and single prices are shown in Cardbits. Review the price and your balance before confirming.'],
      ['Custody and Shipping','Revealed physical cards stay in My Vault until you request delivery or accept a buyback. Contact Support@cardbit.com for current storage terms.'],
      ['Sales, Cancellations and Refunds','Confirmed purchases are final for a change of mind. Orders cannot be cancelled for a change of mind or dissatisfaction with a pull. Missing inventory, an incorrect card, or damage on arrival may qualify for a refund or another remedy. Email Support@cardbit.com with your order reference and a description so Cardbit can review the issue. Applicable legal rights remain available.'],
      ['Buybacks','If a buyback is available, review the offered Cardbits before accepting. The copy is returned to Cardbit once accepted. Cardbits cannot be transferred between collectors or cashed out.'],
      ['Privacy',inBrowser()?'This browser stores your local collection and activity. Clearing site data removes those records.':'Your collector profile stores your balance, cards and account activity.'],
      ['Company and Support','Cardbit, LLC · Madison, Alabama. Contact Support@cardbit.com for help.']
    ];
    return '<div class="cb-wrap cb-page cb-read"><h1>'+(isPolicy?'Policies.':'How It Works')+'</h1><div class="cb-faq">'+(isPolicy?policy:faq).map(([q,a],i)=>'<details '+(i===0?'open':'')+'><summary>'+esc(q)+'</summary><p>'+esc(a)+'</p></details>').join('')+'</div><div class="cb-support"><div><h2>Need a Hand?</h2><p>For Help with a Pack, a Specific Copy, or Your Account.</p></div><a class="cb-secondary" href="mailto:Support@cardbit.com">Email Support '+icon('arrow')+'</a></div></div>';
  }
  function readRequest(action,id) {
    const key='cardbit:pending:v1:'+JSON.stringify([state?.mode,(isDemoShopper() || account()?.id?.match(/^(riley|casey)-/)) ? account()?.id : account()?.name,action,id||'']);
    try{return sessionStorage.getItem(key)||memoryRequests.get(key);}catch{return memoryRequests.get(key);}
  }
  function requestId(action,id,clear=false){
    const key='cardbit:pending:v1:'+JSON.stringify([state?.mode,(isDemoShopper() || account()?.id?.match(/^(riley|casey)-/)) ? account()?.id : account()?.name,action,id||'']);
    if(clear){memoryRequests.delete(key);try{sessionStorage.removeItem(key);}catch{} return;}
    const value=readRequest(action,id)||window.CardbitStore.requestKey();
    memoryRequests.set(key,value);try{sessionStorage.setItem(key,value);}catch{}return value;
  }
  /* SITE (Dec 24 2026): a redraw replaces everything in the root, and Sign In, Buy Cardbits and the spin window are drawn in it by other
     scripts. The 30-second pool check or coming back to the tab threw an open Buy window away and left the page unable to scroll.
     Background refreshes wait until every window is closed; the next check or focus catches up. */
  const otherWindow = () => [...(root?.querySelectorAll('dialog[open]')||[])].some(d => d!==dialog);
  const windowOpen = () => !!dialog || otherWindow();
  /* The same for a full refresh: the live data that follows a page's saved first draw, and the re-read after a payment (it wiped the
     Cardbits Added window). The new state counts at once, the page redraws when the window closes. */
  let redrawTimer = 0;
  function redrawOnceClosed(){
    clearTimeout(redrawTimer);
    redrawTimer=setTimeout(()=>{
      if(working||windowOpen())redrawOnceClosed();
      else if(!root?.querySelector('section.cbd, [data-cb-opening], .cb-opening, .cbd-stage, .cbd-root'))render();
    },400);
  }
  function closeDialog(){
    if(!dialog)return;const old=dialog;dialog=null;if(old.open)old.close();old.remove();
    if(lastFocus?.isConnected) lastFocus.focus({preventScroll:true});
    lastFocus=null;
  }
  function modal(html){
    closeDialog();lastFocus=document.activeElement;dialog=document.createElement('dialog');dialog.className='cb-dialog';dialog.setAttribute('aria-label','Review Action');
    dialog.innerHTML='<div class="cb-dialog-bar">'+btn('close',icon('close',18),'cb-x','aria-label="Close Dialog"')+'</div>'+html;
    root.append(dialog);dialog.addEventListener('cancel',e=>{e.preventDefault();if(!working)closeDialog();});
    if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
    const first=dialog.querySelector('input:not([type=hidden]),select,[data-cb-do=confirm],button[type=submit]');if(first)first.focus({preventScroll:true});
  }
  function errorNote(err){
    const text=String(err?.message||'This Action Could Not Be Completed. Try Again.');
    const el=(dialog||root).querySelector('[data-dialog-error]')||(dialog||root).querySelector('[data-message]');
    if(el){el.textContent=text;el.classList.add('cb-error');}else{message=text;render();}
  }
  function itemFor(a,id){return a==='open'?known(state.packs,id):a==='buy'?known(state.singles,id):known(state.binder,id);}
  let afterLogin=null;
  /* SITE: home page buy buttons (Big Chases Open Pack, Shop Packs + featured box Buy pills) go to the pack page, or
     Buy Cardbits for the difference when the balance is short; they never open a pack (Trevor, Dec 11 2026). */
  /* SITE: Demo Openings of any pack from the home page and the free pack's page in My Vault (SITE_MORE_DEMOS, Dec 23 2026:
     "we're too harsh in what all is locked before a payment"). Same demo as the pack page: 0 Cardbits, no card. */
  function demoPacks(){return shelfPacks().filter(p=>Number(p.remaining)>0);}
  function demoPicker(){
    modal('<p class="cb-kicker">Demo Openings</p><h2>Try Any Pack for 0 Cardbits</h2><p>Same Cards and Odds as the Pack. You Just Don’t Keep Those Cards.</p><div class="cb-demos">'+
      demoPacks().map(p=>link('demo/'+enc(p.id),'<img alt="" src="'+esc(wrapperThumb(p))+'" loading="lazy" decoding="async"><b>'+esc(packTitle(p).replace(/ Edition$/,''))+'</b>','cb-demos-pack','aria-label="'+esc('Demo Opening: '+packTitle(p))+'"')).join('')+'</div>');
    dialog?.setAttribute('aria-label','Demo Openings');
  }
  function homeOpen(id){
    const p=known(state?.packs,id);if(!p)return;
    const need=Number(p.priceBits)-Number(account()?.bits||0);
    if(account()&&need>0){if(window.CardbitSiteAuth?.buy)window.CardbitSiteAuth.buy(need,{need});else navigate('cardbits');return;}
    navigate('packs/'+enc(p.id));
  }
  function review(action,id,amount){
    if(!account()){afterLogin={action,id,amount};modal(loginForm('Sign In to Continue'));return;}
    /* SITE */ if (site() && action==='open' && window.CardbitMultiPack?.wants(id)) { window.CardbitMultiPack.review(context,id); return; }
    /* SITE */ if (site() && action==='ship') { navigate('ship-together/select/'+enc(id)); return; }
    /* SITE */ if (site() && action==='topup') { if (window.CardbitSiteAuth?.buy) { closeDialog(); window.CardbitSiteAuth.buy(Number(amount)); } else location.assign(window.CardbitSite.topupURL(amount)); return; }
    const item=action==='topup'?null:itemFor(action,id);
    if(action!=='topup'&&!item){message='That Item Is Unavailable Now.';render();return;}
    const retry=!!readRequest(action,id||(action==='topup'?amount:''));
    if(!retry){
      if(action==='buy' && (retailAmount(item)==null || item.priceBits!==retailAmount(item))){
        message='Price Unavailable';render();return;
      }
      if(action==='open'&&!item.remaining||action==='buy'&&!item.available){message=action==='open'&&item.restocking?'This Pack Is Restocking. Try Again in a Few Minutes.':'That Item Has Sold Out.';render();return;}
      if((action==='ship'||action==='buyback')&&!isHeld(item)){message='The Status of This Copy Has Changed.';render();return;}
    }
    if(retry){
      pendingAction={action,id,amount};
      modal('<p class="cb-kicker">Previous Request</p><h2>Check the Result?</h2><p>Cardbit Will Look Up Your Earlier Request. If It Already Completed, You Will Receive the Saved Result. This Will Use the Same Request Reference.</p>'+confirmRow('Check Request'));
      return;
    }
    const balance=Number(account().bits);
    const price=(action==='open'||action==='buy')?Number(item.priceBits):0;
    if(price>balance&&!retry){
      if(isDemoShopper()&&!(site()&&window.CardbitSiteAuth?.buy)){closeDialog();navigate('cardbits');return;} /* SITE: Buy & Open window instead of the Cardbits page (Dec 5 2026) */
      const short=price-balance;
      /* SITE */ if (site() && window.CardbitSiteAuth?.buy) { closeDialog(); window.CardbitSiteAuth.buy(short, action==='open' && price>=DIRECT_BUY_MIN ? {need:short,pack:{title:packTitle(item),count:1},then:()=>{pendingAction={action,id,amount:action==='open'?price:amount};submitAction();}} : {need:short}); return; } // Buy Cardbits window (Dec 4 2026); Buy & Open: pays for exactly this pack, then opens it (Dec 5 2026)
      pendingAction={action:'topup',amount:short,returnTo:{action,id}};
      modal('<p class="cb-kicker">Cardbits Balance</p><h2>Add '+money(short)+'?</h2><p>This Selection Costs '+money(price)+'. Your balance is '+money(balance)+'. Add the difference and then confirm the purchase.</p>'+facts([['Add Cardbits','+'+money(short)],['Balance After',money(balance+short)]])+demoPayment(short)+confirmRow('Add Cardbits'));return;
    }
    /* SITE: one click (Trevor, Dec 5 2026): with enough Cardbits a single pack opens right away, no confirm window. */
    if (site() && action==='open') { pendingAction={action,id,amount:price}; oneClick(id); return; } /* amount = the price shown (Pack Sale, Dec 13 2026) */
    const copyName=item?cardName(item):'';
    const text={
      open:['Open '+(item&&packTitle(item))+'?',plural(item?.cardsPerPack || 5,'card')+' Will Be Saved to Your Vault.','Confirm & Open'],
      buy:[item?.kind==='slab'?'Buy This Slab?':'Buy This Card?',copyName+' Will Go Straight to Your Vault.','Confirm Purchase'],
      buyback:['Sell Back to Cardbit?',copyName+' Will Return to Cardbit. The Cardbits Will Be Added to Your Balance.','Accept Buyback'],
      ship:['Request Shipping?',copyName+' Will Be Marked for Shipping and Will No Longer Be Available for Buyback. No Postage Is Purchased Here.','Confirm Request'],
      topup:['Add Cardbits?','This Credits Your Collector Profile. No Payment Is Taken.','Add '+money(amount)]
    }[action];
    if(!text)return;
    if (action==='buyback') {
      amount=cardBuyback(item).amount;
      if (amount===null) {message='No Current Cardbits Offer';render();return;}
    }
    let delta=action==='buyback'?amount:action==='topup'?Number(amount)+(isDemoShopper()?topupBonus(Number(amount)):0):-price;
    pendingAction={action,id,amount};
    /* SITE: Locked Cardbits (Dec 6 2026): before the first top-up, half of a sell-back waits until any top-up. */
    const lockedPart=action==='buyback'&&window.CardbitTopupLock?.locked?.()?Math.floor(amount/2):0;
    modal('<h2>'+esc(text[0])+'</h2><p>'+esc(text[1])+'</p>'+facts(action==='ship'?[['Copy',item.id],['Current Status',copyStatus(item)]]:lockedPart?[['Current Balance',money(balance)],['Credit',money(delta)],['Spendable Now',money(delta-lockedPart)],['Locked Until Your First Top-Up',money(lockedPart)],['Balance After',money(balance+delta-lockedPart)]]:[['Current Balance',money(balance)],[delta>0?'Credit':'Price',money(Math.abs(delta))],['Balance After',money(balance+delta)]])+(action==='open' && !site() && (inBrowser() || isDemoShopper())?'<label class="cc-open-later"><input type="checkbox" data-open-later> Save Sealed Pack to My Account and Open Later</label>':'')+(action==='topup'?demoPayment(amount):'')+policyLink('Read the Policies',true)+confirmRow(text[2]));
  }
  /* SITE: packs under 1,000 Cardbits ($10) are paid from the Cardbits balance only; no direct pay-and-open (Trevor,
     Dec 5 2026: card fees on small charges). */
  const DIRECT_BUY_MIN=1000;
  function oneClick(id){
    const btns=[...root.querySelectorAll('[data-cb-do="review"][data-action="open"][data-id="'+CSS.escape(String(id))+'"]')];
    btns.forEach(b=>{b.disabled=true;b.dataset.cbLabel=b.innerHTML;b.textContent='Opening…';});
    const restore=()=>btns.forEach(b=>{if(b.isConnected){b.disabled=false;if(b.dataset.cbLabel!=null){b.innerHTML=b.dataset.cbLabel;delete b.dataset.cbLabel;}}});
    submitAction().finally(restore);
  }
  function demoPayment(amount) {
    if (!isDemoShopper()) return '';
    return '<label class="cb-filter">Payment Method <select data-demo-payment><option value="demo-4242">Visa ending in 4242</option><option value="demo-0002">Visa ending in 0002</option></select></label><p class="cb-micro">Cardbits value $'+(Number(amount)/100).toFixed(2)+'. Amount charged today: $0.00.</p>';
  }
  function confirmRow(label){return '<div data-dialog-error role="status"></div><div class="cb-dialog-actions">'+btn('cancel','Cancel','cb-secondary')+btn('confirm',esc(label)+icon('arrow',16),'cb-primary')+'</div>';}
  async function submitAction(){
    if(working||!pendingAction)return;
    const a=pendingAction,id=a.id||(a.action==='topup'?a.amount:'');
    const req=requestId(a.action,id);working=true;
    const button=dialog?.querySelector('[data-cb-do=confirm]');if(button){button.disabled=true;button.textContent='Processing…';}
    try{
      const result=await window.CardbitStore.action({action:a.action,id:a.id,amount:a.amount,openLater:dialog?.querySelector('[data-open-later]')?.checked===true,payment:a.action==='topup' && isDemoShopper() ? (dialog?.querySelector('[data-demo-payment]')?.value || 'demo-4242') : undefined,requestId:req});
      if(!result?.state)throw Error('The Server Did Not Confirm This Action. Retry to Check the Same Request.');
      requestId(a.action,id,true);state=result.state;pendingAction=null;closeDialog();working=false;
      if(a.action==='open' && result.openingId){if(result.sealed){message='Your Sealed Pack Is Ready in My Account.';navigate('account');return;}navigate('openings/'+enc(result.openingId)+'/reveal');return;}
      if(a.action==='buy' && result.copyId){message='Your Card Was Added to the Vault.';navigate('binder/'+enc(result.copyId));return;}
      if(a.action==='topup' && result.approved===false){message='Card declined. Choose another payment method.';render();return;}
      if(a.action==='topup' && a.returnTo){render();review(a.returnTo.action,a.returnTo.id);return;}
      message={buyback:result.locked?'Buyback Complete. '+money(result.credited)+' Added Now, '+money(result.locked)+' Locked Until Your First Top-Up.':'Buyback Complete. Your Cardbits Have Been Credited.',ship:'Shipping Requested for This Copy.',topup:'Cardbits Added to Your Balance.'}[a.action]||'Saved.';
      if(a.action==='buyback')navigate('binder');else render();
    }catch(err){
      working=false;if(button){button.disabled=false;button.textContent='Retry Action';}
      // Keep the request ID after an uncertain response; the server can return its original result.
      const code=String(err?.code||'').toLowerCase();
      const denied=['insufficient_bits','sold_out','not_found','not_held','unauthorized','sign_in','forbidden','conflict','request_changed','invalid','limit','catalog_changed'].includes(code);
      // The private API also uses unavailable for a transient server error.
      const copyUnavailable=code==='unavailable'&&/copy is|copy has/i.test(String(err.message));
      if(denied||copyUnavailable){
        requestId(a.action,id,true);
        try{state=await window.CardbitStore.state();}catch{}
        closeDialog();message=String(err.message||'Availability Changed. Please Review Again.');render();
      }else errorNote(err);
    }
  }
  let detachSeriesPool = () => {};
  let detachBrand=()=>{};
  function noteBar(){
    return '<div role="status" aria-live="polite" data-message class="'+(message?'cb-note':'')+'">'+esc(message)+'</div>';
  }
  /* SITE (Dec 14 2026, Trevor: the home page's loading bar crawls and pictures go missing while scrolling): on the home page
     every picture after the first `keep` (banner, promos, giveaway, the first Big Chases) loads as it comes near the screen,
     so the ~250 pictures further down stop competing with what is on screen. The footer's pictures do the same everywhere. */
  function lazyRest(html, keep){
    let n=0;
    return String(html).replace(/<img\b(?![^>]*\bloading=)/g, m => (n++ < keep ? m : '<img loading="lazy"'));
  }
  function render(){
    if(!root||!root.isConnected)return;
    clearTimeout(redrawTimer);
    /* SITE: slab tier glow (Dec 20 2026), staff preview first; the server says who sees it (state.slabTierGlow). */ root.classList.toggle('cb-slab-tierglow',!!state?.slabTierGlow);
    /* SITE: load timing mark (Dec 14 2026) */ try{performance.mark("cb-render-start");}catch{}
    detachSeriesPool();
    detachSeriesPool = () => {};
    if(destroyOpening){destroyOpening();destroyOpening=null;}
    const path=readRoute(),parts=path.split('/').map(s=>{try{return decodeURIComponent(s);}catch{return '';}}),[base,id,sub]=parts;
    if (base === 'welcome' && window.CardbitWelcome && !window.CardbitWelcome.isSample && !site()) {
      location.replace(window.CardbitWelcome.entry);
      return;
    }
    if (root.hasAttribute('data-member-signed-in') && inBrowser() &&
        ['account','vault','shipments','openings','ship-together','collector-profiles'].includes(base)) {
      location.replace(root.dataset.memberPath + (base==='vault' ? '#cbp-owned' : ''));
      return;
    }
    if(base==='policies' && root.dataset.policyView){location.replace(root.dataset.policyView);return;}
    let body,title;
    const missing=()=>empty('Page Unavailable','This Link May Belong to a Different Collector, or the Item Is Unavailable.','Browse Packs','packs');
    try{
      if(base==='latch'&&window.CardbitLatchOpening&&Object.hasOwn(window.CardbitLatchEditions,id)){body='<div class="cb-wrap cb-page" data-latch-demo></div>';title=window.CardbitLatchEditions[id].name+' opening';}
      else if(base==='cardbits' && root.dataset.memberPath && !isDemoShopper()){body=bitsPage();title='My Cardbits';}
      /* Unknown address (server answered 404): say so right away, no store load needed (nightly check, Dec 7 2026). */
      else if(root.dataset.notFound==='1'){body='<div class="cb-wrap cb-page">'+empty('Page Not Found','We Couldn’t Find That Page. The Link May Be Mistyped or the Page May Have Moved.','Browse Packs','packs')+'</div>';title='Page Not Found';}
      else if(!state && !isMysteryRoute(path)){body='<div class="cb-wrap cb-page">'+(message?empty('Store Unavailable',message,'','','clock')+btn('retry','Try Again','cb-primary'):'<div class="cb-loading" role="status">'+icon('pack',30)+'Loading Packs…</div>')+'</div>';title='Cardbit';}
      else if(!base){body=/* SITE */ lazyRest(home(), 12);title='Mystery Packs';}
      else if(base==='welcome' && (window.CardbitWelcome?.isSample || (site() && window.CardbitWelcome))){body=window.CardbitWelcome.page(state);title='Welcome Rewards';}
      else if(base==='packs'&&!id){body=packsPage();title='Browse Packs';}
      else if(base==='packs'&&id==='compare'){body=pages.compare(sub,parts[3]);title='Compare Editions';}
      else if(base==='packs'&&sub==='pool'&&appSeriesEnabled({id})){body=seriesPoolPage(id,parts[3]);title=packTitle({id})+' Card Pool';}
      else if(base==='packs'&&id&&(sub==='pool' || (sub==='walkthrough' && parts[3]==='pool'))){
        const pack=known(state?.packs,id);
        body=pack?fixturePoolPage(pack,sub==='walkthrough',parts[sub==='walkthrough' ? 4 : 3]):missing();
        title=pack?packTitle(pack)+' Card Pool':'Unavailable Pool';
      }
      else if(base==='packs'&&id){const p=appSeriesEnabled({id})&&sub!=='walkthrough'?{id}:known(state?.packs,id);
        /* SITE: a pack that was sold and has ended (server sets data-pack-ended, Dec 11 2026) says so, with Shop Packs. */
        const ended=!p&&root.dataset.packEnded&&root.dataset.packEndedId===id?root.dataset.packEnded:'';
        /* Monday Madness is back every week (Dec 28 2026). */
        const back=ended&&(id===MADNESS||id===FRIDAY);
        body=p?packDetail(p,sub==='walkthrough'):back&&id===FRIDAY?empty('Back Next Friday',ended+' Is Sold Only on Fridays. Cards Already Opened From It Stay in Their Owners’ Vaults.','Shop Packs','packs','pack'):back?empty('Back Next Monday',ended+' Is Sold Only on Mondays. Items Already Opened From It Stay in Their Owners’ Vaults.','Shop Packs','packs','pack'):ended?empty('This Pack Has Ended',ended+' Is No Longer For Sale. Cards Already Opened From It Stay in Their Owners’ Vaults.','Shop Packs','packs','pack'):missing();
        title=p?packTitle(p)+' pack':back?(id===FRIDAY?'Back Next Friday':'Back Next Monday'):ended?'This Pack Has Ended':'Unavailable Pack';}
      else if(base==='demo'&&appSeriesEnabled({id})){
        body='<section class="cb-wrap cb-page" data-series-pool>'+bread('packs/'+id,packTitle({id}))+'<h1>'+esc(packTitle({id}))+' Opening</h1><p class="cb-sub" data-series-source role="status">Loading This Product’s Card Pool…</p><div data-series-opening></div></section>';
        title='Open a '+packTitle({id})+' pack';
      }
      else if(base==='demo'&&id){const p=known(state.packs,id);body=p?.remaining>0?'<div data-theater="sample"></div>':empty('Opening Unavailable','This Edition Has Sold Out.','Browse Packs','packs');title=p?.remaining>0?packTitle(p)+' opening':'Opening Unavailable';}
      else if(base==='collector-profiles' && inBrowser() && !root.hasAttribute('data-member-signed-in')){
        body='<div class="cb-wrap cb-page cb-narrow">'+loginForm('Choose a Collector Profile',true)+'</div>';title='Collector Profiles';
      }
      else if(base==='chase'){body=collectors.chasePage(id);title='Chase';
        /* SITE U12 */ if(site()&&id){const pub=href(path);if(pub!==location.href&&new URL(pub).pathname.startsWith('/card/'))try{history.replaceState(history.state,'',pub);}catch{}}}
      else if(/* SITE U12 */ site()&&base==='card'){body=collectors.chasePage('\u0000missing');title='Card';}
      else if(base==='ship-together'){body=collectors.shipPage(id,sub);title='Ship Together';}
      else if(base==='shop'&&!id){body=shop();title='Shop Singles';}
      else if(base==='shop'&&id){const c=known(state.singles,id);body=c?single(c):missing();title=c?cardName(c):'Unavailable Single';}
      else if(base==='account'&&(!id||id==='openings')){body=pages.dashboard(id);title=id?'My Packs':'My Account';}
      else if(base==='orders' && isDemoShopper()){body=pages.orders(id);title='My Orders';}
      else if(base==='shipments'){body=pages.shipments(id);title='Shipments';}
      else if(base==='vault'&&(!id||['all','held','shipping','opening'].includes(id))){body=pages.vault(id,sub);title='My Vault';}
      else if(base==='cardbits'){body=bitsPage();title='My Cardbits';}
      else if(base==='help'||base==='policies'){body=helpPage(base==='policies');title=base==='policies'?'Policies':'How It Works';}
      /* SITE: a refresh can draw before cardbit-site-multi.js has run; it draws the packs itself a moment later */ else if(base==='rip'&&site()&&!window.CardbitMultiPack&&document.readyState!=='complete'){body='<div class="cb-wrap cb-page"><div class="cb-loading" role="status">'+icon('pack',30)+'Loading Packs…</div></div>';title='Pack Openings';}
      /* SITE */ else if(base==='rip'&&site()&&window.CardbitMultiPack){body='<div class="cb-wrap cb-page cbm-page" data-rip></div>';title='Pack Openings';}
      else if((base==='vault'||base==='openings')&&!account()){body='<div class="cb-wrap cb-page cb-narrow">'+loginForm()+'</div>';title='Sign In';}
      else if(base==='vault'&&id){const c=known(state.binder,id)||(state.openings||[]).flatMap(o=>o.cards).find(c=>String(c.id)===id);body=c?copyDetail(c):missing();title=c?cardName(c):'Unavailable Copy';}
      else if(base==='openings'&&id){const o=known(state.openings,id);body=o?(o.sealed?pages.sealedPage(o):o.reversed?pages.reversedPage(o):sub==='reveal'&&window.CardbitOpening?'<div data-theater></div>':resultPage(o)):missing();title='Saved Pack Opening';}
      else {body=missing();title='Page Unavailable';}
    }catch(e){body='<div class="cb-wrap cb-page">'+empty('View Unavailable','Please Retry Loading the Storefront.','','','clock')+btn('retry','Reload','cb-secondary')+'</div>';title='Unavailable';console.warn('Cardbit Page Unavailable',e);}
    detachBrand();
    const oldFocus=root.contains(document.activeElement);
    const oldSpin=/* SITE */ root.querySelector('[data-slab-spin]:not(.is-css)');
    root.innerHTML=header(path)+'<main class="cb-main" id="cb-stage" tabindex="-1">'+(state?noteBar():'')+body+'</main>'+/* SITE */ lazyRest(footer(), 0);
    /* SITE */ if(oldSpin)keepSlabSpin(oldSpin);
    /* SITE: load timing mark (Dec 14 2026) */ try{performance.mark('cb-render:'+(state?'state':'empty'));}catch{}
    window.dispatchEvent(new Event('cardbit:storefront-rendered'));
    const walletPanel=root.querySelector('[data-real-wallet]');
    if(walletPanel && window.CardbitWallet)window.CardbitWallet.load(walletPanel,id && editionProducts[id]?'gid://shopify/Product/'+editionProducts[id]:null);
    const walletCatalog=root.querySelector('[data-wallet-catalog]');
    if(walletCatalog && window.CardbitWallet)walletCatalog.replaceChildren(window.CardbitWallet.catalog());
    const welcomePanel=root.querySelector('[data-cbw-panel]');
    if (welcomePanel) window.CardbitWelcome.bind(welcomePanel,context);
    /* SITE SEO (Dec 11 2026): the server's search title for the page it served (pack names etc.) */ {const s=window.cardbitSeoTitle,p=location.pathname.replace(/\/+$/,'')||'/';document.title=s&&s.p===p?s.t:title+' · cardbit';}if(lastRoute!=null&&lastRoute!==path&&oldFocus)root.querySelector('main').focus({preventScroll:true});lastRoute=path;message='';
    detachBrand=window.CardbitBrand?.attach(root,asset,Boolean(state)) || (()=>{});
    const poolPanel = root.querySelector('[data-series-pool]');
    if (poolPanel) detachSeriesPool = mountSeriesPool(poolPanel);
    else {
      const fixture = root.querySelector('[data-fixture-odds], [data-compare-pools]');
      if (fixture) detachSeriesPool = mountFixtureOdds(fixture,id);
      else if (state && (!base || (base==='packs' && !id))) detachSeriesPool = mountShelf();
    }
    const latchHost=root.querySelector('[data-latch-demo]');
    if(latchHost){
      const player=window.CardbitLatchOpening.mount(latchHost,{edition:id,asset,demo:false,onShare:(cards,ed)=>collectors.share(ed.name,cards,asset(ed.file)),finishLabel:'Back to Packs',onFinish:()=>navigate('packs')});
      destroyOpening=()=>player.destroy();
    }
    /* SITE */ const ripHost=root.querySelector('[data-rip]');
    if(ripHost){const rip=window.CardbitMultiPack.mount(ripHost,context,{ids:id,step:sub,play:playOpening,edition:p=>({name:packTitle(p),image:wrapper(p)})});destroyOpening=()=>rip.destroy();}
    const theater=root.querySelector('[data-theater]');
    /* SITE (Dec 24 2026): a refresh can draw before the opening player's script (cardbit-site-decode.js) has run, and the
       page then played the pack with the old player. Wait for the page's scripts, then draw it once more. */
    if(theater&&site()&&playerLate()){
      theater.innerHTML='<div class="cb-loading" role="status">'+icon('pack',30)+'Loading Your Pack…</div>';
      document.addEventListener('DOMContentLoaded',()=>{playerWaited=true;if(theater.isConnected)render();},{once:true});
    } else if(theater){
      const sample=theater.dataset.theater==='sample';
      const o=sample?null:known(state.openings,id),p=known(state.packs,sample?id:o.packId)||{id:o.packId};
      const edition={...p,...skin(p.id),id:p.id,presentation:'storefront',image:wrapper(p),color:skin(p.id).hue};
      const cards=sample?(lastSample={id:p.id,cards:demoCards(p)}).cards:o.cards.map(c=>({...c,copyId:c.id,image:artURL(c)}));
      try{
        if(!window.CardbitOpening?.mount||!cards.length)throw Error('Opening Player Unavailable');
        const active=window.CardbitOpening.mount(theater,{edition,cards,demo:false,sample,asset,onShare:()=>collectors.share(edition.name,cards,edition.image,sample?null:o.id),/* SITE Shared Hit (Dec 12 2026) */ shareOpening:sample||!site()?null:o.id,finishLabel:sample?/* SITE */(tourDemo()?'Back to Tour':account()?.moreDemos?'Try Another Pack':edition.style==='box'?'Back to Box':'Back to Pack'):'View These '+cards.length+' in My Vault',
          onFinish:()=>/* SITE */ sample&&tourDemo()?(window.CardbitTour?window.CardbitTour.back():navigate('')):sample&&account()?.moreDemos?demoPicker():navigate(sample?'packs/'+enc(p.id):'vault/opening/'+enc(o.id)),/* SITE */ onSpread:sample||!site()?null:()=>window.CardbitRevealRewards?.node(o),/* SITE */ sellBack:sample||!site()||!window.CardbitSellBack?null:window.CardbitSellBack.create(context,o.id),onInspect:sample?sampleInspect:c=>{/* SITE */ if(site())window.CardbitBackToResults?.mark(o.id,c.copyId||c.id);navigate('binder/'+enc(c.copyId||c.id));},
          /* SITE */ freeCard:!sample&&!!o.welcome,/* SITE */ ...(site()?nextOpening(p,sample,o):{})});
        destroyOpening=()=>active?.destroy?.();
        /* SITE */ if(!sample&&site()&&window.CardbitBackToResults?.seen(o.id))active?.skip?.(); // back from a card page: straight to the saved results (Trevor, Dec 3 2026)
      }catch{theater.innerHTML=sample?demoSpread(p,cards):resultPage(o);}
    }
  }
  var playerWaited; // var: the first draw can run before this line
  document.addEventListener('DOMContentLoaded',()=>{playerWaited=true;},{once:true});
  function playerLate(){return !playerWaited&&document.readyState!=='complete'&&!window.CardbitDecodeOpening&&!!document.querySelector('script[src*="/cardbit-site-decode.js"]');}
  /* SITE: a Demo Opening started from the new-collector tour goes back to the tour (cardbit-site-tour.js) */
  function tourDemo(){try{return !!(site()&&sessionStorage.getItem('cbt-back'));}catch{return false;}}
  // End of an opening (Trevor, Nov 29): Open Another uses the normal purchase confirmation (Cardbits shown before
  // anything is spent); hidden once the edition sells out. Demo Openings start only from the pack page (Dec 11 2026).
  // After a Demo Opening, "Open a Pack" never buys on one tap (Dec 11 2026 fix): like the home buttons it goes to
  // the pack page (or Buy Cardbits when short), where Buy shows the price first.
  function nextOpening(p,sample,o){
    const live=known(state?.packs,p?.id);
    const fb=sample&&!/^(first|double|card|tour)$/.test(state?.account?.offerPreview||'')?null:firstBuyPack(p,sample?{welcome:true}:o); // staff preview of the offer: after a Demo Opening
    if(!live||!(Number(live.remaining)>0))return fb?{firstBuy:fb}:{};
    return {onOpenAnother:()=>sample?homeOpen(live.id):review('open',live.id),openAnotherBits:live.priceBits,...(fb?{firstBuy:fb}:{})};
  }
  /* SITE: the offer after the free Welcome Pack (Trevor, Dec 8 2026: "sell the next pack right after the free one"). Only for
     collectors who have never bought Cardbits. It named one pack and its $10 price until Dec 24 2026, when Trevor picked "Your First $10":
     everything that $10 adds (cardbit-site-auth.js firstTen), because the pack alone made the first purchase look expensive. */
  function firstBuyPack(p,o){
    if(!site()||!o?.welcome||state?.account?.firstPack?.status!=='on_buy')return null;
    const same=known(state?.packs,p?.id);
    // Two-Pack Offer (Trevor, Dec 23 2026): when the account's first $10 covers two or more of a pack, offer them in one Buy & Open.
    const two=window.CardbitSiteAuth?.twoPackOffer?.(same);
    if(two?.pack&&window.CardbitMultiPack?.setQty){const x=two.pack;return {two:true,count:two.count,word:two.word,same:x===same,total:two.total,id:x.id,title:packTitle(x).replace(/ Edition$/,''),image:wrapper(x),priceBits:Number(x.priceBits),onBuy:()=>{window.CardbitMultiPack.setQty(x.id,two.count);review('open',x.id);}};}
    return window.CardbitSiteAuth?.firstTen?.()?{ten:true}:null;
  }
  // Back-to-back openings (Trevor, Nov 30 2026): plays one stored opening with the same player, rewards and Sell Back
  // as a single reveal. It only shows saved results, so Next, Skip All and refresh never award anything new.
  function playOpening(host,o,extra){
    const p=known(state?.packs,o.packId)||{id:o.packId};
    const edition={...p,...skin(p.id),id:p.id,presentation:'storefront',image:wrapper(p),color:skin(p.id).hue};
    const cards=(o.cards||[]).map(c=>({...c,copyId:c.id,image:artURL(c)}));
    if(!window.CardbitOpening?.mount||!cards.length)return null;
    return window.CardbitOpening.mount(host,{edition,cards,demo:false,sample:false,asset,onShare:()=>collectors.share(edition.name,cards,edition.image,o.id),/* SITE */ shareOpening:site()?o.id:null,
      onSpread:()=>window.CardbitRevealRewards?.node(o),sellBack:window.CardbitSellBack?window.CardbitSellBack.create(context,o.id):null,
      onInspect:c=>{/* SITE */ window.CardbitBackToResults?.mark(o.id,c.copyId||c.id);navigate('binder/'+enc(c.copyId||c.id));},...extra});
  }
  function navigate(route){
    const current=readRoute();
    const ownPage=root?.dataset.defaultRoute;
    if ((ownPage && route !== ownPage) || (!ownPage && route === 'help' && root?.dataset.howPage)) { location.assign(href(route)); return; }
    if (window.CardbitWelcome && !site() && ((route === 'welcome' && !window.CardbitWelcome.isSample) || (!route && window.CardbitWelcome.isSample))) {
      location.assign(href(route));
      return;
    }
    /* SITE (Dec 30 2026): the Card Shop list is "Buy From Cardbit" in the Trade Market; a single's own page stays here. */
    if(site() && route==='shop'){location.assign('/trade#buy-from-cardbit');return;}
    if(current==='shop') saveShopPosition();
    if(current.startsWith('vault') && current!==route) pages.clearSearch();
    closeDialog();pendingAction=null;afterLogin=null;
    const url=href(route);
    if (root?.dataset.productId && new URL(url).pathname !== location.pathname) { location.assign(url); return; }
    if(location.href!==url){try{history.pushState({},'',url);}catch{location.href=url;return;}}
    render();if(!state && !isMysteryRoute(readRoute()))refresh();
    root?.querySelector('#cb-stage')?.focus({preventScroll:true});
    if(readRoute()==='shop') restoreShopPosition(); else window.scrollTo(0,0);
    syncCollectorState(readRoute());
  }
  async function syncCollectorState(path) {
    /* SITE (Dec 21 2026): straight after a purchase or Sell Back the server's own reply is already on screen, and a pack being
       opened shows a saved result that never changes. Reading the whole shop again here made phones load and compare it twice
       at the exact moment the pack should appear, and could redraw the opening. cardbit-site-store.js reads the new pools shortly after. */
    if(site() && (window.CardbitStore?.justSaved?.() || (/^openings\/[^/]+\/reveal$/.test(path) && known(state?.openings,decodeURIComponent(path.split('/')[1]))))) return;
    if(!state || working || windowOpen() || !/^(account|orders|cardbits|openings|chase|ship-together|shipments|vault|binder|welcome)(?:\/|$)/.test(path))return;
    const ticket=++version;
    try{
      const next=await window.CardbitStore.state();
      if(ticket!==version || readRoute()!==path || working || windowOpen() || JSON.stringify(next)===JSON.stringify(state))return;
      const f=document.activeElement,editing=f?.matches('[data-cf-query]'),start=editing?f.selectionStart:null;
      state=next;render();
      if(editing){const input=root.querySelector('[data-cf-query]');input?.focus({preventScroll:true});input?.setSelectionRange(start,start);}
    }catch(e){
      if(ticket===version && readRoute()===path) {
        if(isDemoShopper() && ['sign_in','forbidden'].includes(e.code)){state=null;message=e.message;render();}
        else errorNote(e);
      }
    }
  }
  async function refresh(){
    const ticket=++version,shown=state;
    try{if(!window.CardbitStore)throw Error('The Store Connection Could Not Be Loaded. Please Reload This Page.');const next=await window.CardbitStore.state();if(ticket!==version)return;state=next;message='';}
    catch(e){if(ticket!==version||shown&&otherWindow())return;state=null;message=e.message||'The Store Is Temporarily Unavailable.';}
    if(shown&&otherWindow()){redrawOnceClosed();return;}
    render();
    if(restoreShopOnLoad && state){restoreShopOnLoad=false;if(readRoute()==='shop')restoreShopPosition();}
  }
  function handleClick(e){
    if(!(e.target instanceof Element))return;
    const skip=e.target.closest('[data-cb-skip]');if(skip){e.preventDefault();root.querySelector('#cb-stage')?.focus();return;}
    /* SITE */ const slabA=e.target.closest('[data-cb-slab]');
    if(slabA&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.button===0){const c=slabSeen.get(slabA.dataset.cbSlab)||(state?.packs||[]).flatMap(p=>p.cards||[]).find(x=>String(x.id)===slabA.dataset.cbSlab);if(c){e.preventDefault();slabInspect(c);return;}}
    const anchor=e.target.closest('[data-cb-route]');
    if(anchor&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.button===0){e.preventDefault();if(working)return;navigate(anchor.dataset.cbRoute);return;}
    const jump = e.target.closest('a[href="#cb-pack-counter"]');
    if (jump && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();const section = root.querySelector('#cb-pack-counter') || root.querySelector('.cb-page-shelf'); /* Shop Packs page has no counter section */
      section?.focus({preventScroll:true});section?.scrollIntoView({block:'start'});return;
    }
    const el=e.target.closest('[data-cb-do]');if(!el||working)return;
    if(singlesFilters.click(el)||pages.click(el)||collectors.click(el))return;
    switch(el.dataset.cbDo){
      case 'share-saved':{const o=known(state.openings,el.dataset.id);if(o)collectors.share(packTitle({id:o.packId}),o.cards,wrapper({id:o.packId}),o.id);break;}
      case 'share-sample':{const p=known(state.packs,el.dataset.id);if(p)collectors.share(packTitle(p),lastSample?.id===p.id?lastSample.cards:demoCards(p),wrapper(p));break;}
      /* SITE */ case 'share-copy':{const c=known(state.binder,el.dataset.id);if(!c)break;const o=c.openingId?known(state.openings,c.openingId):null;const id=o?.packId||c.editionId;if(id)collectors.share(packTitle({id}),[c],wrapper({id}));break;}
      case 'flip-copy':flipCopy(el);break;
      /* SITE */ case 'slab-view':{const box=el.closest('[data-slab-spin]');if(!box)break;const view=el.dataset.view;box.dataset.view=view;
        box.querySelectorAll('.cb-slab-pane').forEach(p=>{p.hidden=!p.classList.contains('is-'+view);});
        box.querySelectorAll('.cb-slab-tab').forEach(b=>b.setAttribute('aria-pressed',String(b===el)));
        const v=box.querySelector('video');if(v){if(view==='spin'){v.loop=true;try{v.playbackRate=1;}catch{}v.play()?.catch?.(()=>{});}else v.pause();}break;}
      /* SITE: home page Open Pack / Buy buttons never open on the spot (Trevor, Dec 11 2026: stop accidental openings).
         Enough Cardbits (or signed out) goes to the pack page; short opens Buy Cardbits for the difference, nothing opens. */
      /* SITE */ case 'chase-open':homeOpen(el.dataset.id);break;
      /* SITE: full pool page buttons (Dec 28 2026) */ case 'pool-page':{poolPage.no=Number(el.dataset.page)||1;render();const top=root.querySelector('#cb-pool-count');top?.scrollIntoView({block:'start'});top?.focus({preventScroll:true});break;}
      /* SITE */ case 'slab-detail':{const c=(known(state?.packs,el.dataset.pack)?.cards||[]).find(x=>String(x.id)===el.dataset.id);if(c)slabInspect(c);break;}
      case 'retry': refresh();break;
      /* SITE */ case 'demos': demoPicker();break;
      case 'review':/* SITE: home Buy pills (Dec 11 2026) */if(site()&&el.dataset.action==='open'&&el.closest('.cb-home-stack')){homeOpen(el.dataset.id);break;}review(el.dataset.action,el.dataset.id,Number(el.dataset.amount)||undefined);break;
      case 'close':case 'cancel':closeDialog();pendingAction=null;afterLogin=null;break;
      case 'confirm':submitAction();break;
      case 'replay':navigate('openings/'+enc(el.dataset.id)+'/reveal');break;
      case 'logout':{working=true;el.disabled=true;window.CardbitStore.logout().then(r=>{state=r.state;working=false;message='Signed Out.';pages.clearSearch();navigate('account');}).catch(e=>{working=false;el.disabled=false;errorNote(e);});break;}
    }
  }
  function handleInput(e){
    if(singlesFilters.input(e.target)||pages.input(e.target))return;
    collectors.input(e.target);
  }
  async function handleSubmit(e){
    const form=e.target.closest('[data-cb-form="login"]');if(!form)return;e.preventDefault();
    if(working)return;working=true;const submit=form.querySelector('[type=submit]');submit.disabled=true;
    try{const values=new FormData(form);const next=await window.CardbitStore.login(String(values.get('name')||'').trim(),String(values.get('password')||''));
      state=next.state;const resume=afterLogin;afterLogin=null;closeDialog();render();working=false;
      if(resume)review(resume.action,resume.id,resume.amount);
      else if(readRoute()==='collector-profiles')navigate('account');
    }catch(err){working=false;submit.disabled=false;const line=form.querySelector('[data-dialog-error]');line.className='cb-error';line.textContent=err?.message||'Sign-In Failed. Check the Account Details.';}
  }
  function mount(){
    const fresh=document.querySelector('#cardbit-store');if(!fresh||fresh.hasAttribute('data-cb-member')||fresh===root&&fresh.childElementCount)return;
    activeMount?.abort();activeMount=new AbortController();const opts={signal:activeMount.signal};
    closeDialog();destroyOpening?.();destroyOpening=null;state=null;root=fresh;lastRoute=null;pendingAction=null;afterLogin=null;working=false;
    if (root.dataset.mode === 'demo') {
      const choice = new URL(location.href).searchParams.get('cb_font');
      if (['inter','nunito','atkinson'].includes(choice)) root.dataset.cbFont = choice;
    }
    if(/^#[a-f\d]{6}$/i.test(root.dataset.accent||'')){
      const rgb=root.dataset.accent.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
      const luminance=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
      root.style.setProperty('--cb-accent',root.dataset.accent);
      root.style.setProperty('--cb-on-accent',luminance>.179?'#080b11':'#fff');
    }
    window.addEventListener('cardbit-wallet-balance',e=>{if(Number.isSafeInteger(e.detail))walletBalanceLive=e.detail},opts);
    root.addEventListener('click',handleClick,opts);root.addEventListener('input',handleInput,opts);
    /* SITE: card tiles that act as buttons (slab pool cards) open on Enter or Space too. */
    root.addEventListener('keydown',e=>{const t=e.target;if((e.key==='Enter'||e.key===' ')&&t instanceof Element&&t.matches('[role="button"][data-cb-do]')){e.preventDefault();t.click();}},opts);
    root.addEventListener('submit',handleSubmit,opts);
    root.addEventListener('error',scanError,{capture:true,...opts});
    window.CardbitMedia?.bindScans?.(root,activeMount.signal);
    window.addEventListener('popstate',()=>{closeDialog();pages.clearSearch();render();if(readRoute()==='shop')restoreShopPosition();syncCollectorState(readRoute());},opts);
    window.addEventListener('focus',()=>syncCollectorState(readRoute()),opts);
    root.addEventListener('click',e=>{if(e.target===dialog&&!working){const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)closeDialog();}},opts);
    loadShopSearch();render();if(!isMysteryRoute(readRoute()))refresh();
  }
  window.CardbitStorefront={mount, vaultHoldings(){
    return isDemoShopper() && state?.account ? {accountId:state.account.id,cards:state.binder || []} : null;
  }};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
  document.addEventListener('shopify:section:load',mount);
})();
