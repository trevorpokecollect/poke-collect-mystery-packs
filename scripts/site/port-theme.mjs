#!/usr/bin/env node
/*
 * Ports the approved Cardbit Dark theme (private repo trevorpokecollect/cardbit-theme) into the
 * standalone site. Re-run after an approved theme change so the site stays in step:
 *
 *   npm i --no-save liquidjs@10
 *   node scripts/site/port-theme.mjs /path/to/cardbit-theme
 *
 * Inputs (theme): main (hero scenes, policies) merged with branch cardbit-how-it-works-live.
 * Outputs:
 *   public/site/assets/*        theme cardbit-* files, minus Shopify-only scripts, with SITE patches
 *   app/site/partials/*.html    How It Works template, Policies body, Official Rules body
 *
 * Every patch asserts its anchor exists, so a theme change that moves code fails loudly here
 * instead of shipping a silently unpatched storefront.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const theme = process.argv[2];
if (!theme || !existsSync(join(theme, 'assets/cardbit-storefront.js'))) {
  console.error('usage: node scripts/site/port-theme.mjs /path/to/cardbit-theme');
  process.exit(1);
}
const repo = join(dirname(fileURLToPath(import.meta.url)), '../..');
const outAssets = join(repo, 'public/site/assets');
const outPartials = join(repo, 'app/site/partials');

// Shopify-only or fixture files the site does not load.
const SKIP = new Set([
  'cardbit-store-adapter.js',   // IndexedDB rehearsal store; replaced by cardbit-site-store.js
  'cardbit-demo-shopper.js',    // Shopify member session store; replaced by cardbit-site-store.js
  'cardbit-stock-catalog.js',   // Shopify draft inventory snapshot (test fixtures)
  'cardbit-retail.js',          // static retail map; the site API sends retailBits per card
  'cardbit-modern-pools.js',    // Shopify-theme pool manifest
  'cardbit-mystery-pool.js',    // Shopify pool snapshot fallback
  'cardbit-wallet.js',          // Shopify cart top-ups
  'cardbit-sign-in.js', 'cardbit-sign-in.css', // Shopify customer_authentication window
  'cardbit-paid-packs.js', 'cardbit-member-account.js', 'cardbit-my-packs.js', 'cardbit-my-packs.css', // app-proxy pages
  'cardbit-pack-rehearsal.js', 'cardbit-app.js', 'cardbit-catalog.js',
  'cardbit-banner-giveaway.mp4', 'cardbit-banner-levels.mp4', 'cardbit-mystery-showcase.mp4', // replaced by canvas hero scenes
  'cardbit-latch-home-960.mp4',
]);

function patch(file, text, pairs) {
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error(`${file}: patch anchor not found:\n${from.slice(0, 160)}`);
    text = text.split(from).join(to);
  }
  return text;
}

const here = dirname(fileURLToPath(import.meta.url));
const SHIP_TOGETHER = readFileSync(join(here, 'patches/ship-together.js'), 'utf8');
const LIVE_PULLS = readFileSync(join(here, 'patches/live-pulls.js'), 'utf8');
const SHIP_HOME = readFileSync(join(here, 'patches/ship-home.js'), 'utf8');
const AGE_CONFIRM = readFileSync(join(here, 'patches/age-confirm.js'), 'utf8');
// The theme's Ship Home step, replaced whole by patches/ship-home.js.
const SHIP_HOME_FROM = readFileSync(join(here, 'patches/ship-home.from.txt'), 'utf8');

const PATCHES = {
  'cardbit-portfolio.js': [
    // Vault chart: no TradingView logo link inside the chart (Trevor, Nov 30); the "Charts by TradingView" credit under it stays.
    ['layout:{background:{color:"#101b1b"},', 'layout:{attributionLogo:!1,background:{color:"#101b1b"},'],
  ],
  'cardbit-leaderboard.js': [
    // Pack Pass: frame around members' icons (public/site/js/cardbit-site-pass.js).
    ["  function face(node, r) {\n", "  function face(node, r) { /* SITE */ siteFace(node, r); window.CardbitPass?.frame(node, r && (r.ring || r.tier), { small: !node.classList.contains('cbr-pod-avatar'), noScarf: !!(r && r.noScarf) }); }\n  function siteFace(node, r) {\n"],
  ],
  'cardbit-share-pull.js': [
    // Share This Pull: TCGplayer's image CDN sends no CORS header, so the export canvas read every card as missing
    // ("Artwork Unavailable for 5 of 5"). Read those pictures through cardbit.com's same-origin copy (/api/card-image).
    ["    if (!src) return Promise.resolve(null);\n", "    if (!src) return Promise.resolve(null);\n    /* SITE */ if (/^https:\\/\\/(product-images|tcgplayer-cdn)\\.tcgplayer\\.com\\//.test(src)) src = '/api/card-image?u=' + encodeURIComponent(src);\n"],
  ],
  'cardbit-value-view.js': [
    // Standalone prices: the Cardbit logo replaces the word (Trevor, Nov 26 2026); screen readers still hear "Cardbits".
    ["        span.append(img,document.createTextNode(m[0]));fragment.append(span);position=m.index+m[0].length;\n", "        /* SITE */ const alone=root.CardbitStore?.site && text.trim()===m[0];\n        span.append(img,document.createTextNode(alone?m[0].replace(/ (?:test )?Cardbits$/,''):m[0]));if(alone){const unit=document.createElement('span');unit.className='cb-unit';unit.textContent=' Cardbits';span.append(unit);}fragment.append(span);position=m.index+m[0].length;\n"],
  ],
  'cardbit-collector-tools.js': [
    // Chase: the first rows load right away (lazy loading left desktop tiles blank in some browsers).
    ["    function chaseTile({row,variants}){\n", "    function chaseTile({row,variants},index){\n"],
    ["      return link('chase/'+enc(row.key),art(c)+'<div><strong>'", "      return link('chase/'+enc(row.key),art(c,/* SITE */ index<15)+'<div><strong>'"],
    // Ship Together: real address form and Cardbits fee on the site (scripts/site/patches/ship-together.js).
    ["    let review=null;\n", SHIP_TOGETHER + "    let review=null;\n"],
    ["Browse Packs','packs')+parcelList()+'</div>';\n", "Browse Packs','packs')+parcelList()+'</div>';\n      /* SITE */ if(siteShip())return siteShipPage(opening,held);\n"],
    ["    function summary(){return ", "    function summary(){/* SITE */ if(siteShip())return siteSummary();return "],
    ["    function reviewParcel(){\n", "    function reviewParcel(){\n      /* SITE */ if(siteShip())return siteReview();\n"],
    ["    async function commitParcel(){\n", "    async function commitParcel(){\n      /* SITE */ if(siteShip())return siteCommit();\n"],
    ["      if(el.hasAttribute('data-parcel-copy')){", "      /* SITE */ if(el.hasAttribute('data-parcel-field')){address[el.dataset.parcelField]=el.value;saveAddress();if(ctx.root().querySelector('[data-parcel-summary] [role=alert]'))updateSummary();return true;}\n      if(el.hasAttribute('data-parcel-copy')){"],
    // Chase (site): no Pool Tier filter, highest Cardbits first by default, Title Case Cardbits sort labels (Trevor, Nov 27).
    ["    const keys=Object.keys(fields).filter(k=>chase ? k!=='kind' : !['edition','tier'].includes(k));", "    const keys=Object.keys(fields).filter(k=>chase ? /* SITE */ !['kind','tier'].includes(k) : !['edition','tier'].includes(k));"],
    ["    const state=defaults(), size=chase?12:20;", "    /* SITE */ const start=()=>({...defaults(),sort:chase?'high':'featured'});\n    const state=start(), size=chase?12:20;"],
    ["          Object.assign(state,defaults());", "          Object.assign(state,/* SITE */ start());"],
    ["[['featured','Featured'],['az','Name A–Z'],['low',chase?'Value: low to high':'Price: low to high'],['high',chase?'Value: high to low':'Price: high to low']].map(", "/* SITE */(chase?[['high','Cardbits: High to Low'],['low','Cardbits: Low to High'],['featured','Featured'],['az','Name A–Z']]:[['featured','Featured'],['az','Name A–Z'],['low','Price: low to high'],['high','Price: high to low']]).map("],
    ["box.querySelectorAll('.ct-chase-card')[firstNew]", "box.querySelectorAll('.ct-chase-card,.ct-chase-tile')[firstNew]"],
    // Chase tiles look like the pack pool tiles: art, Cardbits value, name, printing, where to find it. No tier label (tiers are pack-specific).
    ["    function chaseTile({row,variants},index){\n      const c=variants[0].card;\n", "    function chaseTile({row,variants,price},index){\n      const c=variants[0].card;\n      /* SITE */ return siteChaseTile(row,variants,price,c,index);\n"],
    ["    const filters=catalog.create(ctx,'chase',chaseRows,chaseTile);\n", "    /* SITE */ function siteChaseTile(row,variants,price,c,index){\n      const editions=[...new Set(variants.map(v=>v.values.edition).filter(Boolean))];\n      const single=variants.some(v=>v.values.availability==='Available single');\n      const where=[editions.length===1?editions[0]:editions.length?'In '+editions.length+' Packs':'',single?'Single Available':''].filter(Boolean).join(' · ')||'Unavailable';\n      const lang=language(c), details=[c.set,c.number,c.printing,lang!=='English'?lang:''].filter(Boolean).join(' · ');\n      const value='<span class=\"cb-art-value\">'+(price==null?'Offer Unavailable':esc(price.toLocaleString('en-US')+' Cardbits'))+'</span>';\n      return link('chase/'+enc(row.key),ctx.frontScan(c,index<15)+value+'<h3>'+esc(c.name || c.title)+'</h3><small>'+esc(details)+'</small><span class=\"ct-chase-where\">'+esc(where)+'</span>'+(row.wanted?'<b class=\"ct-saved\">Saved</b>':''),'cb-card-tile ct-chase-tile');\n    }\n    const filters=catalog.create(ctx,'chase',chaseRows,chaseTile);\n"],
  ],
  'cardbit-collector-pages.js': [
    // Vault market data on the site: per-card labels and the Vault Portfolio panel read /api/portfolio.
    ["const quote = get().mode==='shopper-test' && root.CardbitVaultMarket?.label(c);", "const quote = get().mode==='shopper-test' && (root.CardbitStore?.site ? root.CardbitSite?.marketLabel?.(c) : root.CardbitVaultMarket?.label(c));"],
    ['<cardbit-vault-portfolio data-source="shopper"></cardbit-vault-portfolio>', '<cardbit-vault-portfolio data-source="\'+(root.CardbitStore?.site ? \'wallet\' : \'shopper\')+\'"></cardbit-vault-portfolio>'],
    ["    function updateVault() {\n", "    /* SITE */ root.CardbitSiteRefreshVault = () => updateVault();\n    function updateVault() {\n"],
    // Site My Vault grid: filters, 10 per page, Sell Back + Sell Selected / Sell All, Portfolio below the cards (Trevor, Nov 30).
    ["    function vaultCards(scope, openingId) {\n      const terms = norm(vaultSearch).split(/\\s+/).filter(Boolean);\n      const matches = visibleCards(scope,openingId).filter(c => terms.every(s => norm(c.name + ' ' + metadata(c)).includes(s)));\n", "    function vaultCards(scope, openingId) {\n      const terms = norm(vaultSearch).split(/\\s+/).filter(Boolean);\n      const matches = visibleCards(scope,openingId).filter(c => terms.every(s => norm(c.name + ' ' + metadata(c)).includes(s)));\n      /* SITE */ if (root.CardbitStore?.site && root.CardbitSiteVault && (matches.length || !terms.length) && visibleCards(scope,openingId).length) return root.CardbitSiteVault.results(siteVaultApi(scope,openingId), scope, openingId, visibleCards(scope,openingId), matches);\n"],
    ["    /* SITE */ root.CardbitSiteRefreshVault = () => updateVault();\n", "    /* SITE */ root.CardbitSiteRefreshVault = () => updateVault();\n    // Site My Vault grid (filters, 10 per page, Sell Back + Sell Selected / Sell All; Trevor, Nov 30): see cardbit-site-vault.js.\n    /* SITE */ const siteVaultApi = (scope, openingId) => ({ ctx, esc, plural, empty, packTitle, refresh: () => updateVault(),\n      tile: c => cardTile(c,'vault/'+enc(c.id),metadata(c),ctx.vaultStatusIcon(c)),\n      matchesNow: () => { const terms = norm(vaultSearch).split(/\\s+/).filter(Boolean); return visibleCards(scope,openingId).filter(c => terms.every(s => norm(c.name + ' ' + metadata(c)).includes(s))); },\n      clearSearch: () => { vaultSearch = ''; const input = ctx.root().querySelector('[data-vault-search]'); if (input) input.value = ''; updateVault(); } });\n"],
    ["(demo && !opening && scope!=='shipping' ? '<cardbit-vault-portfolio", "(demo && !opening && scope!=='shipping' && /* SITE */ !root.CardbitStore?.site ? '<cardbit-vault-portfolio"],
    ["        vaultCards(scope,openingId) + '</div>');\n    }", "        vaultCards(scope,openingId) + '</div>' +\n        /* SITE */ (root.CardbitStore?.site && !opening && scope!=='shipping' ? '<cardbit-vault-portfolio class=\"sv-portfolio\" data-source=\"wallet\"></cardbit-vault-portfolio>' : ''));\n    }"],
    // Shipment detail: show the site's destination text, Cardbits fee and carrier.
    ["['Destination',dest?.label],\n            ['Postage','Calculated at Shipping Checkout']",
     "['Destination',dest?.label || (typeof p.destination==='string' ? p.destination : null)],\n            /* SITE */ ['Shipping',root.CardbitStore?.site ? (p.feeBits ? Number(p.feeBits).toLocaleString('en-US')+' Cardbits' : 'Free') : 'Calculated at Shipping Checkout']"],
    ["esc([p.tracking.company,'Tracking Number '+p.tracking.number]", "esc([p.tracking.company || p.tracking.carrier,'Tracking Number '+p.tracking.number]"],
    // Edition Guide + Compare: no Typical Cardbits (pool Cardbits are sell-back offers, so a median isn't a true EV; Trevor Nov 27 2026).
    ["        ['Cardbits per card',d.range],['Typical Cardbits',d.typical],['Packs remaining',format(d.stock)],['Distinct printings',format(d.count)]", "        /* SITE */ ['Cardbits per card',d.range],['Packs remaining',format(d.stock)],['Distinct printings',format(d.count)]"],
    ["Cardbit values show the current sell-back offer per card. Typical is the median across remaining draws.</p>'+compareLink(p);", "Cardbit values show the current sell-back offer per card.</p>'+compareLink(p);"],
    ["          ['Cardbits per card',d.range],['Typical Cardbits',d.typical],\n", "          /* SITE */ ['Cardbits per card',d.range],\n"],
    ["<p class=\"cg-note\">Cardbit values are current sell-back offers per card. Typical is the median across remaining draws.</p>');", "<p class=\"cg-note\">Cardbit values are current sell-back offers per card.</p>');"],
    // Edition Guide always open on cardbit.com, no dropdown (Trevor, Nov 29 2026).
    ["      return '<details class=\"cb-edition-guide cg-guide\"><summary>Edition Guide'", "      /* SITE */ if (root.CardbitStore?.site) return '<section class=\"cb-edition-guide cg-guide cg-guide-static\"><h2>Edition Guide</h2><div data-guide-body>'+\n        guideBody(p,pool,model,path)+'</div></section>'; // Always open on cardbit.com (Trevor, Nov 29 2026)\n      return '<details class=\"cb-edition-guide cg-guide\"><summary>Edition Guide'"],
  ],
  'cardbit-storefront.js': [
    // Pack Pass links in the header and footer (site only, Trevor Nov 25).
    ["nav('help','How It Works')+'</nav><nav aria", "nav('help','How It Works')+/* SITE */(site() ? '<a class=\"cb-navlink cb-nav-passlink\" href=\"/pass\"><span class=\"cb-nav-icon cb-nav-pass\" aria-hidden=\"true\"></span><span>Pack Pass</span></a>' : '')+'</nav><nav aria"],
    ["link('help','How It Works')+welcomeLink+", "link('help','How It Works')+/* SITE */(site() ? '<a href=\"/pass\">Pack Pass</a>' : '')+welcomeLink+"],
    // Site: the home feed is called Live Pulls.
    ["'<h2 id=\"cb-feed-title\">Just Pulled</h2>'+", "'<h2 id=\"cb-feed-title\">'+(/* SITE */ site() ? 'Live Pulls' : 'Just Pulled')+'</h2>'+"],
    ["toggle.setAttribute('aria-label',(paused?'Play':'Pause')+' Just Pulled');", "toggle.setAttribute('aria-label',(paused?'Play':'Pause')+(/* SITE */ site() ? ' Live Pulls' : ' Just Pulled'));"],
    // Site: player card (level, XP, Cardbits, Sparks) on pack pages.
    ["'<p class=\"cb-micro\">Demo openings use no Cardbits and add no cards to your vault.</p></div></div>' + seriesGallery()", "'<p class=\"cb-micro\">Demo openings use no Cardbits and add no cards to your vault.</p>' + (/* SITE */ site() && window.CardbitPlayerPanel ? window.CardbitPlayerPanel.html(pack) : '') + '</div></div>' + seriesGallery()"],
    ["link(path+'/pool','View Card Pool','cb-secondary') + '</div></div>';", "link(path+'/pool','View Card Pool','cb-secondary') + '</div>' + (/* SITE */ site() && window.CardbitPlayerPanel ? window.CardbitPlayerPanel.html(pack) : '') + '</div>';"],
    // Site: XP and Sparks on the pack reveal, plus instant Sell Back on the results (Trevor, Nov 30).
    ["onFinish:()=>navigate(sample?'packs/'+enc(p.id):'vault/opening/'+enc(o.id)),", "onFinish:()=>navigate(sample?'packs/'+enc(p.id):'vault/opening/'+enc(o.id)),/* SITE */ onSpread:sample||!site()?null:()=>window.CardbitRevealRewards?.node(o),/* SITE */ sellBack:sample||!site()||!window.CardbitSellBack?null:window.CardbitSellBack.create(context,o.id),"],
    // Site: Open Another (normal purchase confirmation) + Another Demo Opening at the end of an opening (Trevor, Nov 29).
    ["onInspect:sample?sampleInspect:c=>navigate('binder/'+enc(c.copyId||c.id))});", "onInspect:sample?sampleInspect:c=>navigate('binder/'+enc(c.copyId||c.id)),\n          /* SITE */ ...(site()?nextOpening(p):{})});"],
    ["  function navigate(route){\n", "  // End of an opening (Trevor, Nov 29): Open Another uses the normal purchase confirmation (Cardbits shown before\n  // anything is spent); Another Demo Opening is free and awards nothing. Both are hidden once the edition sells out.\n  function nextOpening(p){\n    const live=known(state?.packs,p?.id);\n    if(!live||!(Number(live.remaining)>0))return {};\n    return {onOpenAnother:()=>review('open',live.id),openAnotherBits:live.priceBits,onAnotherDemo:()=>navigate('demo/'+enc(live.id))};\n  }\n  function navigate(route){\n"],
    // Site: community Discord in the footer.
    ["<div class=\"cb-foot-end\"><span>Cardbit, LLC · Madison, Alabama</span></div>", "<div class=\"cb-foot-end\"><span>Cardbit, LLC · Madison, Alabama</span>'+/* SITE */(site() ? '<div class=\"cb-foot-socials\"><a class=\"cb-foot-social\" href=\"https://discord.gg/F9Z6jbgj4Y\" target=\"_blank\" rel=\"noopener\" aria-label=\"Join Our Discord (opens in a new tab)\"><svg aria-hidden=\"true\" focusable=\"false\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"currentColor\"><path d=\"M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18.2 18.2 0 0 0-5.6 0L8.6 3a19.5 19.5 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.7 19.7 0 0 0 6 3l1.3-2.1a12.8 12.8 0 0 1-2-1l.5-.4a14 14 0 0 0 12.2 0l.5.4a12.8 12.8 0 0 1-2 1l1.3 2.1a19.6 19.6 0 0 0 6-3c.5-5.2-.9-9.7-3.6-13.7ZM8 15.4c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.6 8 10.6s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z\"/></svg><span>Join Our Discord</span></a><a class=\"cb-foot-social cb-foot-facebook\" href=\"https://www.facebook.com/cardbitshop\" target=\"_blank\" rel=\"noopener\" aria-label=\"Follow Cardbit on Facebook (opens in a new tab)\"><svg aria-hidden=\"true\" focusable=\"false\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"currentColor\"><path d=\"M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12Z\"/></svg><span>Facebook</span></a><a class=\"cb-foot-social cb-foot-instagram\" href=\"https://www.instagram.com/cardbitshop\" target=\"_blank\" rel=\"noopener\" aria-label=\"Follow Cardbit on Instagram (opens in a new tab)\"><svg aria-hidden=\"true\" focusable=\"false\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"5\"/><circle cx=\"12\" cy=\"12\" r=\"4\"/><circle cx=\"17.5\" cy=\"6.5\" r=\".6\" fill=\"currentColor\"/></svg><span>Instagram</span></a><a class=\"cb-foot-social cb-foot-whatnot\" href=\"/whatnot-bonus\" aria-label=\"Whatnot Welcome Bonus: Get 2,000 Bonus Cardbits\"><img class=\"cb-foot-logo\" alt=\"\" width=\"18\" height=\"18\" src=\"'+esc(asset('giveaway-whatnot.png'))+'\"><span>Whatnot</span><b class=\"cb-foot-badge\">+2,000 Cardbits</b></a></div>' : '')+'</div>"],
    // Site: Sparks balance next to the Cardbits wallet.
    ["'</nav><nav aria-label=\"Account\" class=\"cb-account\">'+wallet+accountLink()", "'</nav><nav aria-label=\"Account\" class=\"cb-account\">'+wallet+/* SITE */ sparksPill()+accountLink()"],
    ["  function header(route){\n", "  /* SITE */ function sparksPill(){const raw=site()?account()?.sparks:null;if(raw==null)return '';const n=window.CardbitRevealRewards?.shownSparks?.(raw)??raw;const v=number(n);return '<a class=\"cb-sparks-link\" href=\"/sparks\" aria-label=\"Sparks, Balance '+v+'\"><img alt=\"\" width=\"20\" height=\"20\" src=\"'+esc(asset('sparks.svg'))+'\"><span data-sparks-balance>'+v+'</span></a>';}\n  function header(route){\n"],
    // Site Welcome Rewards render in the app at /welcome (no on-device sample wallet).
    ["    if (route === 'welcome' && window.CardbitWelcome) return window.CardbitWelcome.entry;", "    if (route === 'welcome' && window.CardbitWelcome && !site()) return window.CardbitWelcome.entry;"],
    ["    if (base === 'welcome' && window.CardbitWelcome && !window.CardbitWelcome.isSample) {", "    if (base === 'welcome' && window.CardbitWelcome && !window.CardbitWelcome.isSample && !site()) {"],
    ["else if(base==='welcome' && window.CardbitWelcome?.isSample){body=window.CardbitWelcome.page(state);", "else if(base==='welcome' && (window.CardbitWelcome?.isSample || (site() && window.CardbitWelcome))){body=window.CardbitWelcome.page(state);"],
    ["    if (window.CardbitWelcome && ((route === 'welcome' && !window.CardbitWelcome.isSample) || (!route && window.CardbitWelcome.isSample))) {", "    if (window.CardbitWelcome && !site() && ((route === 'welcome' && !window.CardbitWelcome.isSample) || (!route && window.CardbitWelcome.isSample))) {"],
    // Shop Singles: same eager first rows as Chase.
    ["  function shopTile(card, meta) {\n", "  function shopTile(card, meta, eager=false) {\n"],
    ["    return link('shop/'+enc(card.id),frontScan(card,false)+", "    return link('shop/'+enc(card.id),frontScan(card,eager)+"],
    ["})),({variants})=>shopTile(variants[0].card,pages.metadata(variants[0].card)));", "})),({variants},index)=>shopTile(variants[0].card,pages.metadata(variants[0].card),/* SITE */ site() && index<15));"],
    // No "Back Unverified" / "Scan Pending" wording on singles without a back photo.
    ["'<div class=\"cb-scan-actions\"><small>'+ (design?.file==='card-back-ja-old.webp'?'Vintage Japanese Back · Scan Pending':'Back Unverified')+'</small>'+tools", "'<div class=\"cb-scan-actions\">'+/* SITE */(site() ? '' : '<small>'+ (design?.file==='card-back-ja-old.webp'?'Vintage Japanese Back · Scan Pending':'Back Unverified')+'</small>')+tools"],
    // Signed out on the site: the wallet reads 0 (like Shopify), not a dash.
    ["const walletBalance=account()?.bits ?? walletBalanceLive ?? (root.hasAttribute('data-member-signed-in') || isDemoShopper() ? null : 0);", "const walletBalance=account()?.bits ?? walletBalanceLive ?? (/* SITE */ site() && state && !account() ? 0 : root.hasAttribute('data-member-signed-in') || isDemoShopper() ? null : 0);"],
    // The site store reports mode 'shopper-test' (server-held account with per-card retailBits),
    // so the existing server-account code paths apply. These patches cover what differs on the site.
    ["const isDemoShopper = () => window.CardbitStore?.mode === 'shopper-test';",
     "const isDemoShopper = () => window.CardbitStore?.mode === 'shopper-test';\n  /* SITE */ const site = () => window.CardbitStore?.site === true;"],
    // Sign in goes to the site's own sign-in page.
    ["  function loginForm(context='Your Collector Account', localProfiles=false){\n",
     "  function loginForm(context='Your Collector Account', localProfiles=false){\n    /* SITE */ if (site()) return '<div class=\"cb-login\"><p class=\"cb-kicker\">Collector Account</p><h2>'+esc(context)+'</h2><p>Sign In With Google or an Email Code to Open Packs, Hold Cards in Your Vault and Buy Cardbits.</p><a class=\"cb-primary\" href=\"'+esc(window.CardbitSite.signInURL())+'\">Sign In'+icon('arrow')+'</a></div>';\n"],
    // Top-ups go to the site's checkout page; no simulated payment picker.
    ["    const item=action==='topup'?null:itemFor(action,id);\n",
     "    /* SITE */ if (site() && action==='topup') { location.assign(window.CardbitSite.topupURL(amount)); return; }\n    const item=action==='topup'?null:itemFor(action,id);\n"],
    // Pool reads use the site API.
    ["fetch('/apps/packs/api/pool?product='+enc(product)", "fetch(window.CardbitSite.api('pool?product='+enc(product))"],
    ["fetch('/apps/packs/api/pool?product=' + enc(product)", "fetch(window.CardbitSite.api('pool?product=' + enc(product))"],
    ['<a href="/pages/official-rules">Official Rules</a>', '<a href="/official-rules">Official Rules</a>'],
    // A single-card ship request goes to Ship Together, which collects the delivery address.
    ["    /* SITE */ if (site() && action==='topup')", "    /* SITE */ if (site() && action==='ship') { navigate('ship-together/select/'+enc(id)); return; }\n    /* SITE */ if (site() && action==='topup')"],
    // No category tags (Pokemon, Modern, Vintage...) under the pack tiles (Trevor, Nov 24).
    ["'cb-edition-name')+categoryTags(pack.id,true)+list;", "'cb-edition-name')+/* SITE */(site() ? '' : categoryTags(pack.id,true))+list;"],
    // Footer Policies is a plain link like the others (policyLink adds the blue cb-textlink style).
    ["+welcomeLink+policyLink('Policies')+", "+welcomeLink+/* SITE */(site() ? '<a href=\"'+esc(root.dataset.policyView || '/policies')+'\">Policies</a>' : policyLink('Policies'))+"],
    // Live Pulls card feed on the home page, without the text ticker (Trevor, Nov 24).
    ["    return heroCarousel()+'<div class=\"cb-wrap cb-stack cb-home-stack\">'+\n", "    return heroCarousel()+'<div class=\"cb-wrap cb-stack cb-home-stack\">'+/* SITE */(site() ? pullFeed() : '')+\n"],
    ["    if (root.dataset.mode !== 'demo' || !(inBrowser() || isDemoShopper())) return '';\n", "    if (!site() && (root.dataset.mode !== 'demo' || !(inBrowser() || isDemoShopper()))) return '';\n"],
    ["      '<div class=\"cbf-ticker\" data-pull-ticker hidden>", "      /* SITE */(site() ? '' : '<div class=\"cbf-ticker\" data-pull-ticker hidden>"],
    ["<div class=\"cbf-ticker-track\" data-ticker-track aria-live=\"polite\"></div></div>'+\n", "<div class=\"cbf-ticker-track\" data-ticker-track aria-live=\"polite\"></div></div>')+\n"],
    ["    let paused = motion.matches, hover = false, available = true;\n", "    let paused = motion.matches, hover = false, available = true;\n    /* SITE */ let live = null;\n"],
    ["    function draw() {\n      const markup = visible.map(", "    function draw() {\n      /* SITE */ if (live) return drawLive();\n      const markup = visible.map("],
    ["        toggle.hidden = printings.size <= 5;", "        toggle.hidden = live ? true : printings.size <= 5;"],
    ["    toggle.addEventListener('click',()=>{paused=!paused;syncControl();},{signal});\n", LIVE_PULLS + "    toggle.addEventListener('click',()=>{paused=!paused;syncControl();},{signal});\n"],
    // Top Chases (site): ranked by the Cardbits offer shown (Trevor, Nov 27).
    ["    esc, enc, link, btn, art, asset, artURL, icon, tierMarkup,", "    esc, enc, link, btn, art, /* SITE */ frontScan, asset, artURL, icon, tierMarkup,"],
    ["      printings.set(key, {card, key, value});", "      printings.set(key, {card, key, value: /* SITE */ cardBuyback(card).amount ?? value});"],
    // Pools (site): copies of the same card show as one tile; its odds count every remaining copy (Trevor, Nov 27).
    ["  function fixturePoolPage(pack, walkthrough, tier = '') {\n    const rows = window.CardbitPackStage && pack.cards ? window.CardbitPackStage.aggregate(pack.cards, pack.cardsPerPack) : (pack.cards || []);\n", "  /* SITE */ function mergeCopies(cards) {\n    const groups = new Map();\n    for (const card of cards || []) {\n      const key = [window.CardbitCollectorRules.printingKey(card), card.condition || '', tierName(card)].join('|');\n      const group = groups.get(key);\n      if (!group) { groups.set(key, {...card}); continue; }\n      group.remaining = (Number(group.remaining) || 0) + (Number(card.remaining) || 0);\n      group.packsContaining = Number.isSafeInteger(group.packsContaining) && Number.isSafeInteger(card.packsContaining) ? group.packsContaining + card.packsContaining : undefined;\n    }\n    return [...groups.values()];\n  }\n  function fixturePoolPage(pack, walkthrough, tier = '') {\n    const rows = /* SITE */ site() ? mergeCopies(pack.cards) : window.CardbitPackStage && pack.cards ? window.CardbitPackStage.aggregate(pack.cards, pack.cardsPerPack) : (pack.cards || []);\n"],
    ["    const count = pack.cardsPerPack || 5;\n    const rows = window.CardbitPackStage && pack.cards ? window.CardbitPackStage.aggregate(pack.cards, pack.cardsPerPack) : (pack.cards || []);\n", "    const count = pack.cardsPerPack || 5;\n    const rows = /* SITE */ site() ? mergeCopies(pack.cards) : window.CardbitPackStage && pack.cards ? window.CardbitPackStage.aggregate(pack.cards, pack.cardsPerPack) : (pack.cards || []);\n"],
  ],
  'cardbit-opening.js': [
    // Site: XP and Sparks earned by this pack, above the pulls (public/site/js/cardbit-site-store.js renders them).
    ["      player.append(list);\n", "      /* SITE */ if(typeof options.onSpread==='function'){const extra=options.onSpread();if(extra)player.append(extra);}\n      player.append(list);\n"],
  ],
  'cardbit-card-media.js': [
    // Site: Japanese copies carry no release date, so a Japanese card the set lists don't place gets the modern back.
    ["    if (set.some(key => newSets.has(key))) return backs['ja-modern'];\n    return null;\n", "    if (set.some(key => newSets.has(key))) return backs['ja-modern'];\n    /* SITE */ if (root.CardbitStore?.site) return backs['ja-modern'];\n    return null;\n"],
  ],
  'cardbit-hero-scenes.js': [
    // Contact shadows under Latch so nothing floats on the banner floor (Trevor, Dec 1): wide soft shade + tight dark core.
    ["  function shadow(g, x, y, w, a = .5) { const r = g.createRadialGradient(x, y, 0, x, y, w); r.addColorStop(0, `rgba(0,0,0,${a})`); r.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.translate(x, y); g.scale(1, .2); g.translate(-x, -y); g.fillStyle = r; g.beginPath(); g.arc(x, y, w, 0, TAU); g.fill(); g.restore(); }\n",
     "  function shadow(g, x, y, w, a = .5) { if (!(w > 0)) return; const r = g.createRadialGradient(x, y, 0, x, y, w); r.addColorStop(0, `rgba(0,0,0,${a})`); r.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.translate(x, y); g.scale(1, .2); g.translate(-x, -y); g.fillStyle = r; g.beginPath(); g.arc(x, y, w, 0, TAU); g.fill();\n    /* SITE */ const c = g.createRadialGradient(x, y, 0, x, y, w * .55); c.addColorStop(0, `rgba(1,6,9,${Math.min(.85, a * 1.3)})`); c.addColorStop(.6, `rgba(1,6,9,${a * .45})`); c.addColorStop(1, 'rgba(1,6,9,0)'); g.fillStyle = c; g.beginPath(); g.arc(x, y, w * .55, 0, TAU); g.fill(); g.restore(); } // contact shadow: a tight dark core where the feet touch the floor (Trevor, Dec 1)\n"],
    // Conveyor: whole number of evenly spaced packs, so the wrap never stacks two packs (Trevor, Nov 24).
    ["const ph = H * (mobile ? .34 : .42), gap = ph * .82, speed = W * .06;\n      const span = W + gap * 2, count = Math.ceil(span / gap) + 1;",
     "const ph = H * (mobile ? .34 : .42), speed = W * .06;\n      /* SITE */ const count = Math.max(2, Math.floor((W + ph * 1.64) / (ph * .82))), gap = (W + ph * 1.64) / count, span = gap * count;"],
    // Desktop: banners 2 and 3 keep Latch inside the page's content column (mobile unchanged, Trevor).
    ["try { scene(g, W, H, T, { first, resized, pointer, rect }); }",
     "/* SITE */ const inner = slide.querySelector('.cbh-inner')?.getBoundingClientRect(); const colL = inner?.width ? inner.left - rect.left : 0, colR = inner?.width ? inner.right - rect.left : W;\n      try { scene(g, W, H, T, { first, resized, pointer, rect, colL, colR }); }"],
    ["      const minX = W * (mobile ? .66 : .56), maxX = W * .92;\n      if (lx == null || ctx.resized) lx = W * .78;",
     "      /* SITE */ const cL = mobile ? 0 : ctx.colL ?? 0, cW = mobile ? W : (ctx.colR ?? W) - cL;\n      const minX = cL + cW * (mobile ? .66 : .56), maxX = mobile ? W * .92 : Math.min(cL + cW * .92, cL + cW - lh * .3);\n      if (lx == null || ctx.resized) lx = cL + cW * .78;"],
    ["const goalX = target ? target.x : W * .78 + Math.sin(T * .6) * W * .06;", "const goalX = target ? target.x : cL + cW * .78 + Math.sin(T * .6) * cW * .06;"],
    ["      const x0 = W * (mobile ? .1 : .5), x1 = W * (mobile ? .9 : .94);",
     "      /* SITE */ const cL = mobile ? 0 : ctx.colL ?? 0, cW = mobile ? W : (ctx.colR ?? W) - cL;\n      const x0 = cL + cW * (mobile ? .1 : .5), x1 = cL + cW * (mobile ? .9 : .94);"],
    // Ship Home: the card no longer shows through the box (Trevor, Nov 24).
    [SHIP_HOME_FROM, SHIP_HOME],
    // Opening-stage look (Trevor, Nov 30): GPU nebula + digital floor behind every banner (CardbitStage.backdrop), full orbit loops, ring on a dark track.
    ["    const rg = g.createRadialGradient(x, y, 0, x, y, rr * 3.2); rg.addColorStop(0, '#fff'); rg.addColorStop(.12, hexA(color, .95)); rg.addColorStop(.4, hexA(color, .25)); rg.addColorStop(1, hexA(color, 0)); g.fillStyle = rg; g.beginPath(); g.arc(x, y, rr * 3.2, 0, TAU); g.fill();\n    g.strokeStyle = hexA(color, .7); g.lineWidth = 1.4; for (let i = 0; i < 3; i++) { const an = T * 2 * (i % 2 ? -1 : 1) * (1 + i * .4) + i; g.beginPath(); g.ellipse(x, y, rr * (1.5 + i * .35), rr * (1.5 + i * .35) * .42, an, 0, Math.PI * 1.4); g.stroke(); }\n",
     "    const rg = g.createRadialGradient(x, y, 0, x, y, rr * 3.2); rg.addColorStop(0, '#fff'); rg.addColorStop(.12, hexA(color, .85)); rg.addColorStop(.4, hexA(color, .18)); rg.addColorStop(1, hexA(color, 0)); g.fillStyle = rg; g.beginPath(); g.arc(x, y, rr * 3.2, 0, TAU); g.fill();\n    g.strokeStyle = hexA(color, .7); g.lineWidth = 1.4; for (let i = 0; i < 3; i++) { const an = T * 2 * (i % 2 ? -1 : 1) * (1 + i * .4) + i; g.beginPath(); g.ellipse(x, y, rr * (1.5 + i * .35), rr * (1.5 + i * .35) * .42, an, 0, TAU); g.stroke(); } // full orbit loops, like the opening\n"],
    ["    const gap = segs > 8 ? .05 : .07;\n",
     "    const gap = segs > 8 ? .05 : .07;\n    if (!s.shatter) { g.save(); g.globalAlpha = a * .8; g.strokeStyle = 'rgba(2,9,13,.85)'; g.lineWidth = lw * 3.2; g.beginPath(); g.arc(x, y, R, 0, TAU); g.stroke(); g.restore(); } // dark track: tier colours read on the nebula\n"],
    ["      if (gl) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * .32 * gl * (1 - sh); g.lineWidth = lw * 2.6; g.beginPath(); g.arc(x + ox, y + oy, R, a0, a1); g.stroke(); g.restore(); }\n",
     "      if (gl) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * .22 * gl * (1 - sh); g.lineWidth = lw * 1.9; g.beginPath(); g.arc(x + ox, y + oy, R, a0, a1); g.stroke(); g.restore(); }\n"],
    ["      glow(g, Ly.bx, Ly.by, Math.max(W, H) * .55, st.revealed ? tc : PACK_COLORS[p.pack], .12 + (st.revealed ? .06 : 0));\n      floorGrid(g, W, H, Ly.floor, T, CY, Ly.bx); dust(g, W, H, T, Ly.m ? 18 : 36);\n",
     "      if (!ctx.gpu) { glow(g, Ly.bx, Ly.by, Math.max(W, H) * .55, st.revealed ? tc : PACK_COLORS[p.pack], .12 + (st.revealed ? .06 : 0)); floorGrid(g, W, H, Ly.floor, T, CY, Ly.bx); dust(g, W, H, T, Ly.m ? 18 : 36); }\n"],
    ["    return { frame, reset: adv => { reset(shown < 0 ? 0 : adv ? shown + 1 : shown); shown = cyc; st.formed = 1; fx.clear(); L.reset(); }, duration: CYCLE, stillAt: 6.2, lay: () => lastLay };\n",
     "    // Nebula + floor behind the scene (CardbitStage.backdrop): the bay sits on the floor, tinted like the opening.\n    function stage(W, H, ctx) { const Ly = lay(W, H, ctx), p = st.pull, t = lt; const col = st.revealed ? TIER[p.tier][1] : st.locks ? TIER[st.locks - 1][1] : PACK_COLORS[p.pack];\n      return { cx: Ly.bx, cy: Ly.by, platY: Ly.by + Ly.ph * .56, ratio: .22, color: col, energy: Math.max(st.coreA * .6, smooth(.9, 1.3, t) * .4), burst: st.flash }; }\n    return { frame, stage, reset: adv => { reset(shown < 0 ? 0 : adv ? shown + 1 : shown); shown = cyc; st.formed = 1; fx.clear(); L.reset(); }, duration: CYCLE, stillAt: 6.2, lay: () => lastLay };\n"],
    ["      glow(g, Ly.gx, Ly.gy, Math.max(W, H) * .6, BLUE, .13);\n      floorGrid(g, W, H, Ly.floor, T, CY, Ly.gx); dust(g, W, H, T, Ly.m ? 14 : 30);\n",
     "      if (!ctx.gpu) { glow(g, Ly.gx, Ly.gy, Math.max(W, H) * .6, BLUE, .13); floorGrid(g, W, H, Ly.floor, T, CY, Ly.gx); dust(g, W, H, T, Ly.m ? 14 : 30); }\n"],
    ["    return { frame, reset: () => { coins = []; flats = []; spawnAt = 0; surgeAt = 3; nFlip = -1; stars = 0; fx.clear(); L.reset(); }, duration: 9.6, stillAt: 3.0, lay: () => lastLay };\n",
     "    const stage = (W, H, ctx) => { const Ly = lay(W, H, ctx); return { cx: Ly.gx, cy: Ly.gy, platY: Ly.floor, ratio: .3, color: BLUE, energy: .3 }; };\n    return { frame, stage, reset: () => { coins = []; flats = []; spawnAt = 0; surgeAt = 3; nFlip = -1; stars = 0; fx.clear(); L.reset(); }, duration: 9.6, stillAt: 3.0, lay: () => lastLay };\n"],
    ["      glow(g, pads[N - 1].x, pads[N - 1].y - Ly.bo * .6, Math.max(W, H) * .5, '#4057f5', .14);\n      dust(g, W, H, T, Ly.m ? 16 : 32);\n",
     "      if (!ctx.gpu) { glow(g, pads[N - 1].x, pads[N - 1].y - Ly.bo * .6, Math.max(W, H) * .5, '#4057f5', .14); dust(g, W, H, T, Ly.m ? 16 : 32); }\n"],
    ["    return { frame, reset, duration: CYCLE, stillAt: END + 1.6, lay: () => lastLay };\n",
     "    const stage = (W, H, ctx) => { const Ly = lay(W, H, ctx), a = Ly.pads[0], b = Ly.pads[N - 1]; return { cx: (a.x + b.x) / 2, cy: b.y - Ly.bo * .6, platY: a.y, ratio: .42, color: '#4057f5', energy: .25 }; };\n    return { frame, stage, reset, duration: CYCLE, stillAt: END + 1.6, lay: () => lastLay };\n"],
    ["      floorGrid(g, W, H, floor, T, CY, W * .7); dust(g, W, H, T, m ? 14 : 28);\n",
     "      if (!ctx.gpu) { floorGrid(g, W, H, floor, T, CY, W * .7); dust(g, W, H, T, m ? 14 : 28); }\n"],
    ["    return { frame, reset: () => { select(0, false, now); fx.clear(); L.reset(); lx = null; }, duration: 17.6, stillAt: 2.5, lay: () => lastLay };\n",
     "    const stage = (W, H) => { const m = W < 560, floor = H * (m ? .74 : .84); return { cx: W * .7, cy: H * .45, platY: floor, ratio: .16, color: CY, energy: .2 }; };\n    return { frame, stage, reset: () => { select(0, false, now); fx.clear(); L.reset(); lx = null; }, duration: 17.6, stillAt: 2.5, lay: () => lastLay };\n"],
    ["    let W = 0, H = 0, raf = 0, last = 0, T = 0, running = false, first = true, resized = true, ready = false, rect = null, errored = false;\n",
     "    let W = 0, H = 0, raf = 0, last = 0, T = 0, running = false, first = true, resized = true, ready = false, rect = null, errored = false, gpuOn = true; const bgState = {};\n"],
    ["      try { scene.frame(g, W, H, dt, T, { first, resized, rect, colL, colR }); } catch (e) { if (!errored) console.warn('[cardbit hero]', e); errored = true; }\n",
     "      const ctx = { first, resized, rect, colL, colR, gpu: false };\n      // GPU nebula sky like the pack opening, calm and near full resolution, over a quiet glass floor so nothing floats (Trevor, Dec 1: floor back, subtler). Falls back to the 2D look.\n      if (gpuOn && window.CardbitStage?.backdrop) { try { const sp = scene.stage(W, H, ctx); ctx.gpu = window.CardbitStage.backdrop(g, T * 1000, { ...sp, energy: (sp.energy || 0) * .5, burst: (sp.burst || 0) * .5, floor: 'soft', res: 1600, Wd: W, Ht: H, reduced: reduced(), state: bgState }); } catch (e) { ctx.gpu = false; } if (!ctx.gpu) gpuOn = false; }\n      try { scene.frame(g, W, H, dt, T, ctx); } catch (e) { if (!errored) console.warn('[cardbit hero]', e); errored = true; }\n"],
    // Pack banner reveal like the pack opening (Trevor, Dec 1): GPU core, ring, rays, shockwaves and print laser via CardbitStage.effects; streak sparks.
    ["      draw(g) {\n        g.save();\n",
     "      draw(g, gpu) {\n        g.save(); const SG = gpu && window.CardbitStage?.glow;\n"],
    ["          if (p.k === 'wave') { const k = easeOut(p.life / p.max); g.globalAlpha = a; g.strokeStyle = p.c; g.lineWidth = p.w * a + .5; g.beginPath(); g.arc(p.x, p.y, 6 + (p.r1 - 6) * k, 0, TAU); g.stroke(); continue; }\n",
     "          if (p.k === 'wave') { if (gpu) continue; const k = easeOut(p.life / p.max); g.globalAlpha = a; g.strokeStyle = p.c; g.lineWidth = p.w * a + .5; g.beginPath(); g.arc(p.x, p.y, 6 + (p.r1 - 6) * k, 0, TAU); g.stroke(); continue; }\n"],
    ["          if (p.px != null && p.k === 'home') { g.strokeStyle = p.c; g.lineWidth = p.s * .55; g.beginPath(); g.moveTo(p.px, p.py); g.lineTo(p.x, p.y); g.stroke(); }\n          g.fillStyle = p.c; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);\n",
     "          if (p.px != null && p.k === 'home') { g.strokeStyle = p.c; g.lineWidth = p.s * .55; g.beginPath(); g.moveTo(p.px, p.py); g.lineTo(p.x, p.y); g.stroke(); }\n          if (SG && p.k === 'spark') { const gs = p.s * 5; g.strokeStyle = p.c; g.lineWidth = p.s * .7; g.beginPath(); g.moveTo(p.x - p.vx * 2.5, p.y - p.vy * 2.5); g.lineTo(p.x, p.y); g.stroke(); g.drawImage(SG(p.c), p.x - gs / 2, p.y - gs / 2, gs, gs); continue; }\n          g.fillStyle = p.c; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);\n"],
    ["      },\n      clear() { P.length = 0; }\n",
     "      },\n      // Live shockwaves in the shape CardbitStage.effects takes (GPU rings like the pack opening).\n      waves() { const out = []; for (const p of P) if (p.k === 'wave') { const k = easeOut(p.life / p.max); out.push({ x: p.x, y: p.y, r: 6 + (p.r1 - 6) * k, a: 1 - p.life / p.max, c: p.c }); } return out; },\n      clear() { P.length = 0; }\n"],
    ["    if (line < 1) { g.globalCompositeOperation = 'lighter'; const bg = g.createLinearGradient(0, ly - h * .08, 0, ly + 2); bg.addColorStop(0, 'rgba(0,0,0,0)'); bg.addColorStop(1, hexA(color === 'holo' ? CY : color, .85)); g.fillStyle = bg; g.fillRect(-w / 2, ly - h * .08, w, h * .08 + 2); g.fillStyle = '#fff'; g.fillRect(-w / 2, ly - 1, w, 2); }\n",
     "    if (line < 1 && !o.gpuLaser) { g.globalCompositeOperation = 'lighter'; const bg = g.createLinearGradient(0, ly - h * .08, 0, ly + 2); bg.addColorStop(0, 'rgba(0,0,0,0)'); bg.addColorStop(1, hexA(color === 'holo' ? CY : color, .85)); g.fillStyle = bg; g.fillRect(-w / 2, ly - h * .08, w, h * .08 + 2); g.fillStyle = '#fff'; g.fillRect(-w / 2, ly - 1, w, 2); }\n"],
    ["    let lt = 0, cyc = 0, st, T = 0, lastLay = null, shown = -1; // each time the slide comes back it plays the next pull\n",
     "    let lt = 0, cyc = 0, st, T = 0, lastLay = null, shown = -1, gpuFx = true, gpuOn = false; // each time the slide comes back it plays the next pull\n"],
    ["      rays(g, Ly.bx, Ly.by, Math.max(W, H) * .7, p.tier >= 2 && st.revealed ? smooth(st.reveal, st.reveal + .3, t) * (1 - smooth(CYCLE - 1.2, CYCLE - .8, t)) * (p.tier === 4 ? 1 : .55) : 0, tc, T);\n",
     "      if (!gpuOn) rays(g, Ly.bx, Ly.by, Math.max(W, H) * .7, p.tier >= 2 && st.revealed ? smooth(st.reveal, st.reveal + .3, t) * (1 - smooth(CYCLE - 1.2, CYCLE - .8, t)) * (p.tier === 4 ? 1 : .55) : 0, tc, T);\n"],
    ["      core(g, Ly.bx, Ly.by, Ly.ch * .07 * (.4 + st.core), st.coreA, st.locks ? TIER[st.locks - 1][1] : CY, T);\n",
     "      const coreR = Ly.ch * .07 * (.4 + st.core), coreC = st.locks ? TIER[st.locks - 1][1] : CY;\n"],
    ["      ring(g, Ly.bx, Ly.by, R, ringA, T, { locked: st.locks, flicker: st.flicker, flickerColor: st.missAt > 0 && t > st.missAt ? '#5a2a30' : null, shatter: st.shatter, seek: t > 2.55 && t < st.lockEnd ? -Math.PI / 2 + (t - 2.55) * 7 : null });\n",
     "      const ringS = { locked: st.locks, flicker: st.flicker, flickerColor: st.missAt > 0 && t > st.missAt ? '#5a2a30' : null, shatter: st.shatter, seek: t > 2.55 && t < st.lockEnd ? -Math.PI / 2 + (t - 2.55) * 7 : null };\n      const line = st.revealed ? clamp((t - st.reveal) / .6) : 1;\n      // Same GPU reveal effects as the pack opening (plasma core, neon signal ring, rays, shockwaves, print laser); 2D fallback below.\n      gpuOn = false;\n      if (ctx.gpu && gpuFx && window.CardbitStage?.effects) {\n        const segs = []; for (let k = 0; k < 5; k++) { let c = '#15323a', gl = 0; if (k < st.locks) { c = TIER[k][1]; gl = 1; } else if (k === st.flicker && Math.floor(T * 14) % 2) { c = ringS.flickerColor || TIER[k][1]; gl = .5; } segs.push({ c, g: gl }); }\n        const beams = p.tier >= 2 && st.revealed ? smooth(st.reveal, st.reveal + .3, t) * (1 - smooth(CYCLE - 1.2, CYCLE - .8, t)) * (p.tier === 4 ? .6 : .35) : 0; // softer than the opening so the banner copy stays readable\n        const cw = Ly.ch * 5 / 7, WS = { core: { a: st.coreA, r: coreR * 1.25, color: coreC }, ring: { a: ringA, scale: 1, shatter: st.shatter, seek: ringS.seek ?? 0, seekOn: ringS.seek != null }, beams, beamColor: tc, waves: fx.waves(), scanOn: false,\n          raster: st.revealed && line < 1 ? { line, color: tc } : null };\n        try { gpuOn = window.CardbitStage.effects(g, T * 1000, { Wd: W, Ht: H, L: { cx: Ly.bx, cy: Ly.by, R, ph: Ly.ph, pw: Ly.ph * .7, cw, ch: Ly.ch }, W: WS, S: { reduced: false }, segs }); } catch (e) { gpuOn = false; }\n        if (!gpuOn) gpuFx = false;\n      }\n      if (!gpuOn) {\n        core(g, Ly.bx, Ly.by, coreR, st.coreA, coreC, T);\n        ring(g, Ly.bx, Ly.by, R, ringA, T, ringS);\n      }\n"],
    ["        const line = clamp((t - st.reveal) / .6), exit = smooth(CYCLE - 1.0, CYCLE - .4, t);\n",
     "        const exit = smooth(CYCLE - 1.0, CYCLE - .4, t);\n"],
    ["        cardFace(g, cardIm, Ly.bx, y - exit * Ly.ch * .1, Ly.ch * mix(1, .3, exit) * backOut(clamp((t - st.reveal) / .35) * .5 + .5), { line, color: tc, glow: p.tier >= 1 ? .4 + .6 * (p.tier / 4) : .25, sheen: p.tier >= 2 ? T * .4 : null, turn, alpha: 1 - exit, flash: st.flash * .8 });\n",
     "        cardFace(g, cardIm, Ly.bx, y - exit * Ly.ch * .1, Ly.ch * mix(1, .3, exit) * backOut(clamp((t - st.reveal) / .35) * .5 + .5), { line, color: tc, glow: p.tier >= 1 ? .4 + .6 * (p.tier / 4) : .25, sheen: p.tier >= 2 ? T * .4 : null, turn, alpha: 1 - exit, flash: st.flash * .8, gpuLaser: gpuOn });\n"],
    ["      L.draw(g, art.latch, Ly.lx, Ly.floor, Ly.lh, T, { glow: p.tier === 4 && st.revealed && t < CYCLE - 1 ? hexA(tc, .55) : null, glowBlur: 26, hold });\n      fx.draw(g);\n      if (st.flash > 0) { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = hexA(tc, st.flash * .25); g.fillRect(0, 0, W, H); g.restore(); }\n",
     "      L.draw(g, art.latch, Ly.lx, Ly.floor, Ly.lh, T, { glow: p.tier === 4 && st.revealed && t < CYCLE - 1 ? hexA(tc, .55) : null, glowBlur: 26, hold });\n      fx.draw(g, gpuOn);\n      if (st.flash > 0) { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = hexA(tc, st.flash * .25); g.fillRect(0, 0, W, H); g.restore(); }\n"],
    // Banner orb and ring at full resolution with a dark lens inside the ring (Trevor, Nov 30: looked low quality).
    ["      if (ctx.gpu && gpuFx && window.CardbitStage?.effects) {\n        const segs = []; for (let k = 0; k < 5; k++) { let c = '#15323a', gl = 0; if (k < st.locks) { c = TIER[k][1]; gl = 1; } else if (k === st.flicker && Math.floor(T * 14) % 2) { c = ringS.flickerColor || TIER[k][1]; gl = .5; } segs.push({ c, g: gl }); }\n",
     "      if (ctx.gpu && gpuFx && window.CardbitStage?.effects) {\n        // dark lens inside the ring so the orb and tier colours read crisply over the bright nebula\n        const lens = Math.max(ringA, st.coreA * .7); if (lens > 0) { const lg = g.createRadialGradient(Ly.bx, Ly.by, 0, Ly.bx, Ly.by, R * 1.12); lg.addColorStop(0, `rgba(2,9,13,${.62 * lens})`); lg.addColorStop(.8, `rgba(2,9,13,${.5 * lens})`); lg.addColorStop(1, 'rgba(2,9,13,0)'); g.fillStyle = lg; g.beginPath(); g.arc(Ly.bx, Ly.by, R * 1.12, 0, TAU); g.fill(); }\n        const segs = []; for (let k = 0; k < 5; k++) { let c = '#15323a', gl = 0; if (k < st.locks) { c = TIER[k][1]; gl = 1; } else if (k === st.flicker && Math.floor(T * 14) % 2) { c = ringS.flickerColor || TIER[k][1]; gl = .5; } segs.push({ c, g: gl }); }\n"],
    ["        const cw = Ly.ch * 5 / 7, WS = { core: { a: st.coreA, r: coreR * 1.25, color: coreC }, ring: { a: ringA, scale: 1, shatter: st.shatter, seek: ringS.seek ?? 0, seekOn: ringS.seek != null }, beams, beamColor: tc, waves: fx.waves(), scanOn: false,\n",
     "        const cw = Ly.ch * 5 / 7, WS = { core: { a: st.coreA * 1.3, r: coreR * 1.25, color: coreC }, ring: { a: ringA, scale: 1, shatter: st.shatter, seek: ringS.seek ?? 0, seekOn: ringS.seek != null }, beams, beamColor: tc, waves: fx.waves(), scanOn: false,\n"],
    ["        try { gpuOn = window.CardbitStage.effects(g, T * 1000, { Wd: W, Ht: H, L: { cx: Ly.bx, cy: Ly.by, R, ph: Ly.ph, pw: Ly.ph * .7, cw, ch: Ly.ch }, W: WS, S: { reduced: false }, segs }); } catch (e) { gpuOn = false; }\n",
     "        try { gpuOn = window.CardbitStage.effects(g, T * 1000, { Wd: W, Ht: H, L: { cx: Ly.bx, cy: Ly.by, R, ph: Ly.ph, pw: Ly.ph * .7, cw, ch: Ly.ch }, W: WS, S: { reduced: false }, segs, res: 2400 }); } catch (e) { gpuOn = false; }\n"],
  ],
  'cardbit-rewards.js': [
    // Site: streak copy says what the boost is (card prizes N% more likely, relative), not "Card Odds".
    ["    $('[data-rw-bonus]').textContent = '+' + Math.round(days * sb.perDay * 100) + '% Card Odds';", "    $('[data-rw-bonus]').textContent = /* SITE */ days ? 'Card Prizes ' + Math.round(days * sb.perDay * 100) + '% More Likely' : 'No Streak Boost Yet';"],
    ["      : 'Check In Every Day. Each Day in a Row Boosts Your Card Odds, Up to ' + sb.maxDays + ' Days.';", "      : /* SITE */ 'Check In Every Day. Each Day in a Row Makes Card Prizes on Your Daily Spins ' + Math.round(sb.perDay * 100) + '% More Likely, Up to ' + sb.maxDays + ' Days.';"],
    // Site: a clear saved highlight on the chosen icon, and the header badge follows the new icon/level.
    ["    try { render(await call({ action: 'avatar', ...body })); note.textContent = 'Saved.'; }", "    try { const saved = await call({ action: 'avatar', ...body }); render(saved); note.textContent = 'Icon Saved'; /* SITE */ savedFlash(note); window.CardbitRewardsNav?.update({ level: saved.level, avatar: saved.avatar }); }"],
    ["  async function save(body) {\n", "  /* SITE */ function savedFlash(note) {\n    const picked = root.querySelector('[data-rw-icons] [aria-pressed=\"true\"], [data-rw-colors] [aria-pressed=\"true\"]');\n    for (const n of [picked, note, root.querySelector('.cbr-hero-avatar, [data-rw-avatar]')]) { if (!n) continue; n.classList.remove('cbr-saved'); void n.offsetWidth; n.classList.add('cbr-saved'); }\n  }\n  async function save(body) {\n"],
    // Cardbit Club icons: locked label says Club, not a level.
    ["b.append(img(iconUrls[i.id], 64, 64), el('span', null, i.name), el('small', null, i.unlocked ? '' : 'Level ' + i.minLevel));\n      b.setAttribute('aria-label', i.unlocked ? i.name : i.name + ', Unlocks at Level ' + i.minLevel);",
     "b.append(img(iconUrls[i.id], 64, 64), el('span', null, i.name), el('small', null, i.unlocked ? '' : /* SITE */ i.club ? ((window.cardbitPlan || {}).short || 'Pass') : 'Level ' + i.minLevel));\n      b.setAttribute('aria-label', i.unlocked ? i.name : i.name + (/* SITE */ i.club ? ', For ' + ((window.cardbitPlan || {}).name || 'Pack Pass') + ' Members' : ', Unlocks at Level ' + i.minLevel));"],
    // 18+ confirmation when the server asks for it (site only; Shopify uses its own age gate).
    ["  async function call(body) {\n", AGE_CONFIRM + "  async function call(body) {\n"],
    ["    if (!res.ok) throw Object.assign(new Error(data.error || 'Something Went Wrong.'), { status: res.status });",
     "    /* SITE */ if (!res.ok && data.code === 'AGE_REQUIRED' && body && body.action !== 'confirm-age' && await siteConfirmAge()) return call(body);\n    if (!res.ok) throw Object.assign(new Error(data.error || 'Something Went Wrong.'), { status: res.status });"],
    // Pack Pass: frame around the member's icon and the emote picker (public/site/js/cardbit-site-pass.js).
    ["    avatar($('[data-rw-avatar]'), data);\n", "    avatar($('[data-rw-avatar]'), data);\n    /* SITE */ window.CardbitPass?.frame($('[data-rw-avatar]'), data.ring || (data.pass && data.pass.tier), { small: false, noScarf: !!data.noScarf });\n"],
    ["    const r = data.rules;\n", "    /* SITE */ window.CardbitPass?.picker(root, data, (iconId) => save({ iconId }));\n    const r = data.rules;\n"],
    ["avatar: saved.avatar });", "avatar: saved.avatar, pass: saved.pass, ring: saved.ring });"],
    // Icon picks report back (Trevor, Nov 30): locked icons say why, save() returns ok/error for the Pack Pass picker.
    ["  const friendly = (e, fallback) => (e && e.status === 403 && e.message ? e.message : fallback);", "  const friendly = (e, fallback) => (e && (e.status === 403 || /* SITE */ e.status === 409) && e.message ? e.message : fallback);"],
    ["      const b = el('button', 'cbr-icon'); b.type = 'button'; b.disabled = !i.unlocked;", "      const b = el('button', 'cbr-icon' + (i.unlocked ? '' : ' is-locked')); b.type = 'button'; /* SITE */ if (!i.unlocked) b.setAttribute('aria-disabled', 'true');"],
    ["      if (i.unlocked) b.addEventListener('click', () => save({ iconId: i.id }));\n", "      if (i.unlocked) b.addEventListener('click', () => (data.avatar.iconId === i.id ? ($('[data-rw-icon-status]').textContent = i.name + ' Is Already Your Icon.') : save({ iconId: i.id })));\n      /* SITE */ else b.addEventListener('click', () => { $('[data-rw-icon-status]').textContent = i.club ? i.name + ' Is for ' + ((window.cardbitPlan || {}).name || 'Pack Pass') + ' Members.' : 'Reach Level ' + i.minLevel + ' to Unlock ' + i.name + '. You\\'re Level ' + data.level + '.'; });\n"],
    ["    if (busy) return; busy = true;\n    const note = $('[data-rw-icon-status]');", "    if (busy) return { ok: false, busy: true }; busy = true;\n    const note = $('[data-rw-icon-status]');"],
    ["ring: saved.ring }); }\n", "ring: saved.ring }); return { ok: true }; }\n"],
    ["    catch (e) { note.textContent = friendly(e, \"We Couldn't Save Your Icon. Please Try Again.\"); }", "    catch (e) { const msg = friendly(e, \"We Couldn't Save Your Icon. Please Try Again.\"); note.textContent = msg; /* SITE */ return { ok: false, error: msg }; }"],
  ],
  'cardbit-rewards-nav.js': [
    // Site: the badge follows level-ups and icon changes without a reload.
    ["  fetch(endpoint, { credentials: 'same-origin', cache: 'no-store' })\n", "  /* SITE */ window.CardbitRewardsNav = { update(next) {\n    if (!data || !next) return;\n    const up = Number.isFinite(next.level) && next.level > data.level;\n    data = { ...data, ...Object.fromEntries(Object.entries(next).filter(([, v]) => v != null)) };\n    for (const a of document.querySelectorAll('#cardbit-store .cbr-nav')) {\n      a.innerHTML = badge() + '<span>Lv ' + data.level + '</span>'; a.setAttribute('aria-label', 'Rewards, Level ' + data.level);\n      if (up) { a.classList.remove('cbr-nav-up'); void a.offsetWidth; a.classList.add('cbr-nav-up'); }\n    }\n  } };\n  fetch(endpoint, { credentials: 'same-origin', cache: 'no-store' })\n"],
    // Site: site API and /rewards path; only for signed-in customers.
    ["const endpoint = new URL(root + 'apps/packs/api/rewards', location.origin).pathname;", "const endpoint = store.dataset.mode === 'site' ? '/api/rewards' : new URL(root + 'apps/packs/api/rewards', location.origin).pathname;"],
    ["  function href() {\n", "  function href() {\n    /* SITE */ if (store.dataset.mode === 'site') return '/rewards';\n"],
    ["      data = d && d.enabled && d.signedIn ? d : START;", "      /* SITE */ if (store.dataset.mode === 'site' && !(d && d.enabled && d.signedIn)) return;\n      data = d && d.enabled && d.signedIn ? d : START;"],
    // Pack Pass: frame around the header badge (public/site/js/cardbit-site-pass.js).
    ["  function badge() {\n", "  function badge() { /* SITE */ const t = data.ring || (data.pass && data.pass.tier); return window.CardbitPass ? window.CardbitPass.wrap(siteBadge(), t, true, data.noScarf) : siteBadge(); }\n  function siteBadge() {\n"],
    // Pack results: the framed icon beside the XP (cardbit-site-store.js).
    ["  /* SITE */ window.CardbitRewardsNav = { update(next) {", "  /* SITE */ window.CardbitRewardsNav = {\n  /** The member's icon with its Pack Pass frame at `px` (for the pack results Pack Rewards panel). Null until loaded. */\n  face(px) {\n    if (!data || data === START) return null;\n    const c = data.colors.find((x) => x.id === data.avatar.color) || data.colors[0];\n    const url = data.avatar.iconId && icons[data.avatar.iconId];\n    const s = 'width:' + px + 'px;height:' + px + 'px;border-radius:50%;display:grid;place-items:center;overflow:hidden;flex:none;font:800 ' + Math.round(px * .38) + 'px/1 var(--cb-display,system-ui)';\n    const f = url ? '<img src=\"' + esc(url) + '\" alt=\"\" width=\"' + px + '\" height=\"' + px + '\" style=\"' + s + ';background:#17213B\">' : '<span style=\"' + s + ';background:' + esc(c.bg) + ';color:' + esc(c.fg) + '\">' + esc(data.initials || store.dataset.initials || '?') + '</span>';\n    const t = data.ring || (data.pass && data.pass.tier);\n    return window.CardbitPass ? window.CardbitPass.wrap(f, t, px < 48, data.noScarf) : f;\n  },\n  update(next) {"],
  ],
  'cardbit-how-it-works.js': [
    // Never leave a tile invisible: anything at or above the viewport bottom shows (fast jumps, anchors, find-in-page, print).
    ["    items.forEach(el => { el.setAttribute('data-hiw-in', ''); io.observe(el); });\n",
     "    items.forEach(el => { el.setAttribute('data-hiw-in', ''); io.observe(el); });\n    /* SITE */ const sweep = () => items.forEach(el => { if (!el.classList.contains('is-in') && el.getBoundingClientRect().top < innerHeight) { el.classList.add('is-in'); io.unobserve(el); } });\n    /* SITE */ requestAnimationFrame(sweep); addEventListener('scroll', sweep, {passive:true}); addEventListener('resize', sweep); addEventListener('load', sweep);\n    /* SITE */ const tick = setInterval(() => { if (!root.isConnected || [...items].every(el => el.classList.contains('is-in'))) clearInterval(tick); else sweep(); }, 700); // IntersectionObserver can stall (hidden or embedded views); timers still run.\n    /* SITE */ addEventListener('beforeprint', () => items.forEach(el => el.classList.add('is-in')));\n"],
  ],
  'cardbit-giveaway-entry.js': [
    // Site: path routing (home is "/"), sign-in return_to, email signup lives in Welcome Rewards.
    ["  function onHome() {\n", "  function onHome() {\n    /* SITE */ if (script.dataset.endpoint === '/api/giveaway') return (location.pathname === '/' && !location.hash) || window.matchMedia('(max-width: 640px)').matches; // phones: the quick-action row shows it on every page\n"],
    ["  window.addEventListener('popstate',routeChanged); window.addEventListener('hashchange',routeChanged);\n", "  window.addEventListener('popstate',routeChanged); window.addEventListener('hashchange',routeChanged);\n  /* SITE */ if (script.dataset.endpoint === '/api/giveaway') window.matchMedia('(max-width: 640px)').addEventListener?.('change',routeChanged);\n"],
    ["      login.searchParams.set('return_url',back.pathname + back.search);", "      login.searchParams.set(/* SITE */ script.dataset.endpoint === '/api/giveaway' ? 'return_to' : 'return_url',back.pathname + back.search);"],
    ["      extraLink.href = root + '?cb=cardbits';", "      extraLink.href = /* SITE */ script.dataset.endpoint === '/api/giveaway' ? '/cardbits' : root + '?cb=cardbits';"],
    ["    if (key === 'email') preferences.href = root + '?cb=welcome';", "    if (key === 'email') preferences.href = /* SITE */ script.dataset.endpoint === '/api/giveaway' ? '/welcome' : root + '?cb=welcome';"],
    // ?giveaway=open opens the window once, then leaves the address so a refresh doesn't reopen it (Trevor, Dec 5).
    ["    if (home && !wasHome && requested) openPanel(null);\n", "    if (home && !wasHome && requested) { openPanel(null); /* SITE */ if (!onlySample) try { const u = new URL(location.href); u.searchParams.delete('giveaway'); history.replaceState(history.state,'',u.pathname + u.search + u.hash); } catch {} } // open once: a refresh must not reopen it\n"],
  ],
  'cardbit-flair.css': [
    // Home banners: much lighter left-side scrim; the nebula sky is already dark, the heavy one made the left look black on phones (Trevor, Dec 1).
    ["#cardbit-store .cbh-scene::after { content:\"\"; position:absolute; inset:0; background:linear-gradient(90deg,#0d1417f2 0%,#0d1417cc 26%,#0d141766 44%,#0d141700 60%); }", "#cardbit-store .cbh-scene::after { content:\"\"; position:absolute; inset:0; background:linear-gradient(90deg,#0d141759 0%,#0d141733 30%,#0d141700 52%); /* SITE: light scrim, the sky is already dark (Trevor, Dec 1) */ }"],
    ["  #cardbit-store .cbh-scene::after { background:linear-gradient(90deg,#0d1417e6 0%,#0d1417b3 40%,#0d141733 62%,#0d141700 75%); }", "  #cardbit-store .cbh-scene::after { background:linear-gradient(90deg,#0d141740 0%,#0d14171a 45%,#0d141700 65%); /* SITE */ }"],
    ["  #cardbit-store .cbh-how .cbh-scene::after { background:linear-gradient(180deg,#0d1417e6 0%,#0d1417aa 30%,#0d141700 48%); }", "  #cardbit-store .cbh-how .cbh-scene::after { background:linear-gradient(180deg,#0d141780 0%,#0d141740 28%,#0d141700 46%); /* SITE */ }"],
  ],
  'cardbit-flair.js': [
    // Holo shine sits on the pack image's own box and rotation, not the whole stage (pack page).
    ["    img.after(holo);\n  }\n", "    img.after(holo);\n    /* SITE */ fitHolo(img, holo);\n  }\n  /* SITE */ function fitHolo(img, holo) {\n    const sync = () => {\n      const host = img.parentElement;\n      if (!host || !holo.isConnected || !img.offsetWidth) return;\n      const t = getComputedStyle(img).transform;\n      const turned = t && t !== 'none';\n      if (!turned && img.offsetWidth >= host.clientWidth - 2 && img.offsetHeight >= host.clientHeight - 2) return;\n      Object.assign(holo.style, {inset:'auto', left:img.offsetLeft+'px', top:img.offsetTop+'px', width:img.offsetWidth+'px', height:img.offsetHeight+'px', transform:turned ? t : ''});\n    };\n    sync();\n    if (!img.complete) img.addEventListener('load', sync, {once:true});\n    if (window.ResizeObserver) new ResizeObserver(sync).observe(img);\n  }\n"],
  ],
};

const PAGE_LINKS = [
  // Rewards and Leaderboard pages (Shopify ?view= routes) -> site paths and site API.
  [/(href|data-vault|data-board)="\/\?view=account#vault"/g, '$1="/vault"'],
  [/(href|data-vault|data-board)="\/\?view=account"/g, '$1="/account"'],
  [/(href|data-vault|data-board)="\/\?view=rewards"/g, '$1="/rewards"'],
  [/(href|data-vault|data-board)="\/\?view=leaderboard"/g, '$1="/leaderboard"'],
  [/data-endpoint="\/apps\/packs\/api\/rewards"/g, 'data-endpoint="/api/rewards"'],
  [/href="\/customer_authentication\/login\?return_to=\/\?view=([a-z]+)"/g, 'href="/sign-in?return_to=%2F$1"'],
  // Theme links use query routing (/?cb=packs); the site uses paths (/packs).
  [/href="\/\?cb=([a-z0-9/-]+)"/g, 'href="/$1"'],
  [/href="\/pages\/official-rules"/g, 'href="/official-rules"'],
  [/href="\/\?view=policies"/g, 'href="/policies"'],
  [/href="\/\?view=how-it-works"/g, 'href="/help"'],
  // Shopify's built-in policy URLs -> the matching section of the site's Policies page.
  [/href="\/policies\/terms-of-service"/g, 'href="/policies#terms"'],
  [/href="\/policies\/refund-policy"/g, 'href="/policies#refund-policy"'],
  [/href="\/policies\/shipping-policy"/g, 'href="/policies#shipping-policy"'],
  [/href="\/policies\/privacy-policy"/g, 'href="/policies#privacy-policy"'],
  [/href="\/policies\/contact-information"/g, 'href="/policies#contact"'],
];

// Opening/reward sounds wake iPhone 'interrupted' audio, not only 'suspended' (Dec 6 2026, music stopping after a few packs).
const AUDIO_WAKE_DEC6 = JSON.parse(readFileSync(join(here, 'patches/audio-wake-dec6.json'), 'utf8'));
for (const name of Object.keys(AUDIO_WAKE_DEC6)) (PATCHES[name] ||= []).push(...AUDIO_WAKE_DEC6[name]);
// Daily Spin v2 (Dec 7 2026): the spin window is handed to public/site/js/cardbit-site-spin.js when it loaded.
const SPIN_V2_DEC7 = JSON.parse(readFileSync(join(here, 'patches/spin-v2-dec7.json'), 'utf8'));
for (const name of Object.keys(SPIN_V2_DEC7)) (PATCHES[name] ||= []).push(...SPIN_V2_DEC7[name]);
// Rewards page Next Unlock line under the XP bar (Dec 6 2026, reach-levels).
const NEXT_UNLOCK = JSON.parse(readFileSync(join(here, 'patches/next-unlock.json'), 'utf8'));
for (const name of Object.keys(NEXT_UNLOCK)) (PATCHES[name] ||= []).push(...NEXT_UNLOCK[name]);

// Set spotlight (Dec 11 2026): "Best Odds For Aura Seeker" note on the pack with the best odds for that set.
const SET_SPOTLIGHT = JSON.parse(readFileSync(join(here, 'patches/set-spotlight.json'), 'utf8'));
for (const name of Object.keys(SET_SPOTLIGHT)) (PATCHES[name] ||= []).push(...SET_SPOTLIGHT[name]);
// Search titles (Dec 11 2026): the page the server served keeps its search title (window.cardbitSeoTitle, seo-content.server.ts).
const SEO_TITLE = JSON.parse(readFileSync(join(here, 'patches/seo-title.json'), 'utf8'));
for (const name of Object.keys(SEO_TITLE)) (PATCHES[name] ||= []).push(...SEO_TITLE[name]);
// Card shine (Dec 12 2026): Live Pulls keeps rows already on screen (no picture reload, no shine restart on every read).
const SHINE_DEC12 = JSON.parse(readFileSync(join(here, 'patches/shine-dec12.json'), 'utf8'));
for (const name of Object.keys(SHINE_DEC12)) (PATCHES[name] ||= []).push(...SHINE_DEC12[name]);
// 1. Assets
// Theme files are replaced; site-only subfolders (email/) are kept.
mkdirSync(outAssets, { recursive: true });
for (const name of readdirSync(outAssets, { withFileTypes: true })) if (name.isFile()) rmSync(join(outAssets, name.name));
let copied = 0;
for (const name of readdirSync(join(theme, 'assets'))) {
  if (!name.startsWith('cardbit-') || SKIP.has(name)) continue;
  const src = join(theme, 'assets', name), dest = join(outAssets, name);
  if (PATCHES[name]) writeFileSync(dest, patch(name, readFileSync(src, 'utf8'), PATCHES[name]));
  else copyFileSync(src, dest);
  copied++;
}
for (const name of Object.keys(PATCHES)) if (!existsSync(join(outAssets, name))) throw new Error(`missing ${name}`);
// Site-only replacements for theme files (for example a cleaned image); each must replace a theme file.
for (const name of readdirSync(join(here, 'overrides'))) {
  if (!existsSync(join(outAssets, name))) throw new Error(`override ${name} has no theme file to replace`);
  copyFileSync(join(here, 'overrides', name), join(outAssets, name));
}
// Manifest: file -> short content hash, used for cache-busting URLs and window.cardbitAssets.
const manifest = {};
for (const name of readdirSync(outAssets, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name).sort()) {
  manifest[name] = createHash('sha256').update(readFileSync(join(outAssets, name))).digest('hex').slice(0, 10);
}
mkdirSync(join(repo, 'app/site'), { recursive: true });
writeFileSync(join(repo, 'app/site/assets-manifest.json'), JSON.stringify(manifest, null, 1) + '\n');

// 2. Partials rendered from the theme's Liquid sections
const { Liquid } = await import('liquidjs').catch(() => {
  console.error('liquidjs is needed: npm i --no-save liquidjs@10'); process.exit(1);
});
const engine = new Liquid({ root: [join(theme, 'snippets')], extname: '.liquid', strictFilters: false, strictVariables: false });
engine.registerFilter('asset_url', name => `/site/assets/${name}`);
engine.registerFilter('stylesheet_tag', () => ''); // the shell links stylesheets itself
engine.registerFilter('image_url', v => v);
// Theme translations (en.default.json allows comments).
const LOCALE = JSON.parse(readFileSync(join(theme, 'locales/en.default.json'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''));
engine.registerFilter('t', key => String(key).split('.').reduce((o, k) => o?.[k], LOCALE) ?? key);
engine.registerFilter('sha256', v => createHash('sha256').update(String(v)).digest('hex'));
engine.registerTag('schema', { parse(_t, rem) { this.tpls = []; const s = this.liquid.parser.parseStream(rem).on('tag:endschema', function () { s.stop(); }).on('template', () => {}).on('end', () => { throw new Error('schema not closed'); }); s.start(); }, render() { return ''; } });
engine.registerTag('doc', { parse(_t, rem) { const s = this.liquid.parser.parseStream(rem).on('tag:enddoc', function () { s.stop(); }).on('template', () => {}); s.start(); }, render() { return ''; } });
const ctx = { routes: { root_url: '/' }, section: { settings: {} }, pages: {}, theme: { role: 'main' }, shop: {} };

async function section(file, settings = {}) {
  let html = await engine.parseAndRender(readFileSync(join(theme, 'sections', file), 'utf8'), { ...ctx, section: { settings } });
  html = html.replace(/<script src="\/site\/assets\/[^"]+"[^>]*><\/script>/g, ''); // the shell loads scripts
  for (const [re, to] of PAGE_LINKS) html = html.replace(re, to);
  return html.trim() + '\n';
}

// Site-only page wording. Rule (Trevor, Nov 24): any site change that affects How It Works or Policies
// updates them in the same change. Each anchor must exist, so a theme rewrite fails loudly here.
// Played cards in Gold and Wildcard pools (Trevor, Nov 29 2026): condition tags, Edition Guide note, How It Works
// and Policies copy. Kept as exact [from, to] pairs applied after every other patch for that file.
const PLAYED_CARDS = JSON.parse(readFileSync(join(here, 'patches/played-cards.json'), 'utf8'));
for (const name of ['cardbit-storefront.js', 'cardbit-opening.js', 'cardbit-collector-pages.js']) (PATCHES[name] ||= []).push(...PLAYED_CARDS[name]);
// Product cards + card page (Trevor, Nov 30 2026): one card design site-wide (productCard), pool cards open the card page,
// the card page itself (siteCardPage), Card Shop / Chase / demo results on the same card. Applied after the played-card pairs.
const PRODUCT_CARDS = JSON.parse(readFileSync(join(here, 'patches/product-cards.json'), 'utf8'));
for (const name of Object.keys(PRODUCT_CARDS)) (PATCHES[name] ||= []).push(...PRODUCT_CARDS[name]);
// Multi-pack buying + back-to-back openings (Trevor, Nov 30 2026): quantity picker, rip/ route, Open All sealed packs.
const MULTI_PACK = JSON.parse(readFileSync(join(here, 'patches/multi-pack.json'), 'utf8'));
for (const name of ['cardbit-storefront.js', 'cardbit-collector-pages.js']) (PATCHES[name] ||= []).push(...MULTI_PACK[name]);
// Held-only Vault views (Trevor, Nov 30 2026): My Account Latest Additions, vault/opening and the copy page never show a
// sold-back copy as held. Applied after the multi-pack pairs.
const HELD_ONLY = JSON.parse(readFileSync(join(here, 'patches/held-only.json'), 'utf8'));
for (const name of Object.keys(HELD_ONLY)) (PATCHES[name] ||= []).push(...HELD_ONLY[name]);
// Provably Fair badge on every pack page (Trevor, Nov 30 2026), linking to /verified-shuffle?pack=<id>. Applied after the held-only pairs.
const PROVABLY_FAIR = JSON.parse(readFileSync(join(here, 'patches/provably-fair.json'), 'utf8'));
for (const name of Object.keys(PROVABLY_FAIR)) (PATCHES[name] ||= []).push(...PROVABLY_FAIR[name]);
// Pre-launch UI polish (Trevor, Dec 1 2026: U1–U3, U5–U13, U16), applied after every earlier patch.
const UI_POLISH = JSON.parse(readFileSync(join(here, 'patches/ui-polish.json'), 'utf8'));
for (const name of Object.keys(UI_POLISH)) (PATCHES[name] ||= []).push(...UI_POLISH[name]);
// Pre-launch features (F1-F12, Trevor Nov 30 2026): collector profile links on the Leaderboard.
const FEATURES = JSON.parse(readFileSync(join(here, 'patches/features.json'), 'utf8'));
for (const name of Object.keys(FEATURES)) if (!name.endsWith('.html')) (PATCHES[name] ||= []).push(...FEATURES[name]);
// Card page cleanup (Trevor, Dec 1 2026): Buy and Trade side by side, chips, stock, sell-back offer, what you get, more from the set.
const CARD_PAGE = JSON.parse(readFileSync(join(here, 'patches/card-page.json'), 'utf8'));
for (const name of Object.keys(CARD_PAGE)) (PATCHES[name] ||= []).push(...CARD_PAGE[name]);
// Phone nav rearrange (Trevor, Dec 3 2026): Pokédex replaces Chase in the header, the My Pokédex tile stays on an
// empty Vault, and Back to Results from a pulled card's page skips the replayed reveal.
const NAV_DEC3 = JSON.parse(readFileSync(join(here, 'patches/nav-dec3.json'), 'utf8'));
for (const name of Object.keys(NAV_DEC3)) if (!name.endsWith('.html')) (PATCHES[name] ||= []).push(...NAV_DEC3[name]);
// Card pictures in 3D (Trevor, Dec 3 2026): the card viewer says which printing it shows, so only holofoil printings get
// the holo sheen (public/site/js/cardbit-site-card3d.js).
const CARD_3D = JSON.parse(readFileSync(join(here, 'patches/card-3d.json'), 'utf8'));
for (const name of Object.keys(CARD_3D)) (PATCHES[name] ||= []).push(...CARD_3D[name]);

const PAGE_COPY = {
  'how-it-works.html': [
    // XP and Sparks rebalance for the instant Sell Back loop (Trevor, Nov 30): 1 XP per 100 Cardbits, levels need 2x XP, Sparks 2% of the gap.
    ["you earn <strong>Sparks</strong> equal to <strong>5% of the difference</strong>.</p>", "you earn <strong>Sparks</strong> equal to <strong>2% of the difference</strong>.</p>"],
    ["<span>600 × 5% =</span>\n          <b><img src=\"/site/assets/cardbit-sparks.svg\" alt=\"\" width=\"34\" height=\"34\" loading=\"lazy\">30 Sparks</b>", "<span>600 × 2% =</span>\n          <b><img src=\"/site/assets/cardbit-sparks.svg\" alt=\"\" width=\"34\" height=\"34\" loading=\"lazy\">12 Sparks</b>"],
    ["<li><b>+2 XP</b><span>for every 100 Cardbits you spend opening paid packs</span></li>", "<li><b>+1 XP</b><span>for every 100 Cardbits you spend opening paid packs, including Cardbits from sell-backs</span></li>"],
    ["<small>73,398 XP</small>", "<small>126,446 XP</small>"],
    ["<small>32,248 XP</small>", "<small>64,496 XP</small>"],
    ["<small>10,298 XP</small>", "<small>20,596 XP</small>"],
    ["<small>1,548 XP</small>", "<small>3,096 XP</small>"],
    ["<small>248 XP</small>", "<small>496 XP</small>"],
    // Instant Sell Back on results + My Vault multi-select (Trevor, Nov 30).
    ["shown in Cardbits on the card in your Vault. Tap <strong>Sell Back</strong>, confirm the offer, and the Cardbits land in your balance instantly, ready to spend on your next pack.</p>", "shown in Cardbits on the card in your Vault and on your pack results. Tap <strong>Sell Back</strong> on a card, or tick several cards in My Vault and use <strong>Sell Selected</strong> or <strong>Sell All</strong>. Confirm the offer, and the Cardbits land in your balance instantly, ready to spend on your next pack.</p>"],
    // Open Another / Another Demo Opening on the results screen (Trevor, Nov 29).
    ["        <li><b>Refreshing or losing connection</b> never loses a pull. Your card is already in your Vault.</li>\n", "        <li><b>Refreshing or losing connection</b> never loses a pull. Your card is already in your Vault.</li>\n        <li><b>Open Another</b> on the results screen starts a new purchase of the same pack. You confirm the price first, just like the first one. <b>Try a Demo Opening</b> plays a free demo and awards nothing. After a demo, the buttons read <b>Another Demo Opening</b> and <b>Open a Real Pack</b>.</li>\n        <li><b>Sell Back right away:</b> the results screen shows each card's buyback offer with a <b>Sell</b> button, plus <b>Sell All</b> for a Booster. You see the exact Cardbits and confirm first. Demo Openings have nothing to sell.</li>\n"],
    // No repeated card in a pack (Trevor, Nov 27): Verified Shuffle draw rule 2.
    ["A Booster gives you five cards. Mystery, Gold, Japanese and Wildcard packs give you one card each.</p>", "A Booster gives you five cards, and <strong>they're always five different cards</strong>: a pack never holds two copies of the same printing. Mystery, Gold, Japanese and Wildcard packs give you one card each.</p>"],
    ["When someone pulls a big card, it leaves the pool and the odds update for everyone.", "When someone pulls a big card, it leaves the pool and the odds update for everyone. Booster odds count only packs of five different cards, the same way the draw does."],
    // Verified Shuffle (site only).
    ["still waiting to be pulled.</p>", "still waiting to be pulled.</p>\n      <h3>Verified Shuffle</h3>\n      <p>Every paid opening is drawn with a locked secret seed whose fingerprint you can see before you open, plus a client seed you can set yourself. Reveal the seed any time on the <a href=\"/verified-shuffle\">Verified Shuffle</a> page and check that it picked exactly your cards.</p>"],
    // Provably Fair badge on every pack page (Trevor, Nov 30 2026).
    ["check that it picked exactly your cards.</p>", "check that it picked exactly your cards. Every pack page also has a <strong>Provably Fair</strong> badge that opens that pack’s proof: its current pool version, the SHA-256 fingerprint of every card in it, and a button that checks the fingerprint right in your browser.</p>"],
    ['<b>Free Shipping</b> on Vault shipments of more than 30 cards.', '<b>Free Shipping</b> on Vault shipments of 30 or more cards, or 10,000 Cardbits or more in card value.'],
    ['Vault shipments of more than 30 cards ship free.', 'Vault shipments of 30 or more cards, or 10,000 Cardbits or more in card value, ship free.'],
    // Welcome Rewards on the site: text-alert Cardbits are credited after the number confirms (Trevor, Nov 25).
    ['then add text alerts for <strong>300 more</strong>.</p>', 'then add text alerts for <strong>300 more</strong> once you confirm your number by text.</p>'],
    // Founding Collector bonus (waitlist, Trevor Nov 25).
    ["once you confirm your number by text.</p>", "once you confirm your number by text.</p>\n          <p>On the waitlist? <strong>Founding Collectors</strong> get <strong>1,000 Cardbits</strong> instead (400 for email, 600 for a mobile number given on the waitlist), added with your first top-up on an account using the same email.</p>"],
    // Daily Giveaway on the site: email news + one Whatnot follow unlock entry; referrals aren't offered on the site yet.
    ['Join once a day for your free entry, then earn bonus entries:', 'Join once a day for your free entry (Cardbit email news must be on, and you follow us on Whatnot once), then earn bonus entries:'],
    ['          <li>Refer a friend</li>\n', ''],
    // Lost packages (Trevor, Nov 25): refunded in Cardbits only when the carrier (USPS) confirms the loss; never replaced.
    ["If a package is lost in transit, we replace it.", "If USPS (or the carrier used) confirms a package is lost, we refund the full value of the cards and products in it in Cardbits, since each card is one of a kind and can’t be replaced."],
    ["<summary>What If My Package Is Lost?</summary><p>If your package is lost in transit, we'll replace it.", "<summary>What If My Package Is Lost?</summary><p>Once USPS (or the carrier used) confirms your package is lost, we refund the total value of the cards and products in it as Cardbits, valued at each item's Cardbit price (or its buyback offer) on the day you requested the shipment. Every card is one of a kind, so we can't send a replacement. Report it within 30 days of the expected delivery date."],
    // Redeem codes (Trevor, Nov 26): Poke-Collect Black Friday codes and later campaigns, at /redeem.
    ["Enter it at checkout for extra bonus Cardbits.</p>", "Enter it at checkout for extra bonus Cardbits. Got a code by email, like a Poke-Collect Black Friday code? Go to <a href=\"/redeem\">Redeem a Code</a> in My Account to add its free Cardbits.</p>"],
    // Pack Pass monthly plans (shown only while plans are open).
    ["<p class=\"hiw-small\">XP has no cash value.", "<!--plan:start--><h3>{{PLAN_NAME}}</h3>\n      <p>Want Cardbits every month? <a href=\"{{PLAN_PATH}}\">{{PLAN_NAME}}</a> adds a set amount of Cardbits plus bonus Cardbits each month (+15% on Plus, +20% on Pro, +25% on Ultimate), with extra XP and Sparks on paid packs, a portrait frame around your icon, animated emotes, card sleeves and reveal effects for your openings on Pro and Ultimate, free Ship Together shipping each month on Pro and Ultimate, +3% Cardbits on all buybacks on Ultimate, a Discord role and a members' chat room. Plans are Plus ($24.99), Pro ($49.99) and Ultimate ($199.99), renew monthly until you cancel, and you can cancel any time on the {{PLAN_NAME}} page. A plan never adds Daily Spins or giveaway entries; those stay free for everyone.</p><!--plan:end-->\n      <p class=\"hiw-small\">XP has no cash value."],
    ["<details><summary>How Is a Buyback Offer Decided?</summary>", "<!--plan:start--><details><summary>How Do I Cancel {{PLAN_NAME}}?</summary><p>Go to the <a href=\"{{PLAN_PATH}}\">{{PLAN_NAME}}</a> page and choose Cancel Renewal, or email Support@cardbit.com. Cancel at least a day before your renewal date to avoid the next charge. You won't be charged again, Cardbits already added stay in your balance, and your perks last until the end of the month you paid for.</p></details><!--plan:end-->\n      <details><summary>How Is a Buyback Offer Decided?</summary>"],
  ],
  'policies.html': [
    // Instant Sell Back on results + My Vault multi-select (Trevor, Nov 30).
    ["<p>Every card in your vault has a buyback offer in Cardbits. Cardbit is the only buyer. Collectors do not buy or sell with each other on Cardbit.</p>", "<p>Every card in your vault has a buyback offer in Cardbits. You can accept it right after opening a pack or later in My Vault, for one card or several at once; a multi-card sale shows each card's offer and the total before you confirm, and it goes through for all of the cards or none. Cardbit is the only buyer. Collectors do not buy or sell with each other on Cardbit.</p>"],
    // Verified Shuffle (site only).
    ["<li class=\"is-yes\">Odds update live from the packs still unclaimed</li>", "<li class=\"is-yes\">Odds update live from the packs still unclaimed</li>\n          <li class=\"is-yes\">Every draw can be checked on the <a href=\"/verified-shuffle\">Verified Shuffle</a> page</li>"],
    ["Odds change as packs are opened. <strong>Packs have no minimum card value.</strong>", "Odds change as packs are opened. Each paid opening is drawn with a committed server seed, your client seed and an opening number, and you can verify the draw after revealing the seed on the Verified Shuffle page. <strong>Packs have no minimum card value.</strong>"],
    // No repeated card in a pack (Trevor, Nov 27).
    ["Verified Shuffle page. <strong>Packs have no minimum card value.</strong>", "Verified Shuffle page. A multi-card pack never contains two copies of the same printing; if a pool does not have enough different cards left to fill a pack, that pack is unavailable until the next restock. <strong>Packs have no minimum card value.</strong>"],
    ['$6 or 600 Cardbits, free over 30 cards.', '$6 or 600 Cardbits, free at 30+ cards or 10,000 Cardbits of card value.'],
    ['<div class="is-free"><b>Free</b><span>Over 30 cards</span></div>', '<div class="is-free"><b>Free</b><span>30+ cards or 10,000 Cardbits value</span></div>'],
    ['shipments of more than 30 cards ship free.', 'shipments of 30 or more cards, or of cards worth 10,000 Cardbits or more in total, ship free.'],
    ['Signup rewards are one per person, email and phone number.', 'Signup rewards are one per person, email and phone number. Text-alert Cardbits are added after you confirm your number by replying YES to our text.'],
    // Limits & Breaks (site only, Trevor Nov 24): account rule + Terms paragraph.
    ["<li class=\"cbp-reveal\"><b>Fraud Screening</b><span>We screen for fraud and sanctions and may hold or reverse suspicious activity.</span></li>\n", "<li class=\"cbp-reveal\"><b>Fraud Screening</b><span>We screen for fraud and sanctions and may hold or reverse suspicious activity.</span></li>\n        <li class=\"cbp-reveal\"><b>Limits &amp; Breaks</b><span>Set top-up and spend limits, take a cool-off or self-exclude any time in My Account. Raising a limit takes 24 hours.</span></li>\n"],
    ["<h3>4. Cardbits</h3>", "<p><strong>Limits and breaks.</strong> In My Account \u203a Limits &amp; Breaks you can set daily, weekly and monthly limits on Cardbits purchases (in dollars) and on Cardbits spent on packs and singles. Lowering or adding a limit applies at once; raising or removing one takes effect 24 hours later. You can also start a cool-off (24 hours to 30 days) or a self-exclusion (6 months to 5 years). While either is active you can't buy Cardbits, packs or singles, use Daily Spins or renew a subscription, but you can still view your Vault, ship cards and sell cards back. A cool-off or self-exclusion can't be shortened or canceled once it starts.</p>\n\n<h3>4. Cardbits</h3>"],
    // Live chat rules (site only, Trevor Nov 24).
    ["<h3>4. Cardbits</h3>", "<p><strong>Chat.</strong> Where chat is offered, it is for signed-in account holders 18 and older, and the {{PLAN_SHORT}} room is for {{PLAN_NAME}} members. Be respectful. Don't post links, email addresses, phone numbers or other contact details, arrange trades or sales off Cardbit, spam, harass anyone or share anything illegal or sexual. Staff may remove messages and mute or close accounts that break these rules. Chat is paused during a cool-off or self-exclusion. Messages are visible to other members and are not private.</p>\n\n<h3>4. Cardbits</h3>"],
    // Founding Collector bonus for waitlist signups (Trevor, Nov 25): 1,000 Cardbits unlocked by the first top-up.
    ["Text-alert Cardbits are added after you confirm your number by replying YES to our text.", "Text-alert Cardbits are added after you confirm your number by replying YES to our text. Joined the waitlist before launch? Founding Collectors get 1,000 Cardbits instead (400 for email, 600 for a mobile number given on the waitlist with text consent), added with your first top-up on an account using the same email."],
    ["Cardbit may cancel bonus Cardbits obtained by misusing a code, including through multiple accounts.", "Cardbit may cancel bonus Cardbits obtained by misusing a code, including through multiple accounts. <strong>Founding Collector bonus.</strong> People who joined the Cardbit waitlist before launch receive a Founding Collector badge and up to 1,000 promotional Cardbits: 400 for the waitlist email and 600 for a U.S. mobile number given on the waitlist with consent to Cardbit text alerts (no text confirmation is needed). The bonus is added after the first top-up of any amount, confirmed by our payment processor, on a Cardbit account that uses the same email address (ignoring dots and +tags in Gmail addresses). It replaces the regular signup rewards for that account, so any signup rewards already received count toward the 1,000. One bonus per person, email address and phone number; disposable email addresses are not eligible. If the unlocking top-up is refunded or charged back, the bonus is removed. Cardbit may withhold or remove the bonus where it suspects multiple accounts or other misuse."],
    ['<strong>Free shipping</strong> for any single shipment of more than 30 cards.', '<strong>Free shipping</strong> for any single shipment of 30 or more cards, or of cards worth 10,000 Cardbits or more in total.'],
    // Lost packages (Trevor, Nov 25): refunded in Cardbits only when the carrier (USPS) confirms the loss; never replaced.
    ["<p><strong>Last Updated: November 24, 2026</strong></p>\n<p>This Refund Policy is part of", "<p><strong>Last Updated: November 25, 2026</strong></p>\n<p>This Refund Policy is part of"],
    ["<figcaption class=\"cbp-panel-title\">Lost Before Delivery</figcaption><p>Carrier confirms it is lost, or it never got a delivery scan: <strong>we replace your cards.</strong> Claim within 30 days of the expected delivery date.</p>", "<figcaption class=\"cbp-panel-title\">Lost Before Delivery</figcaption><p>Only once USPS (or the carrier used) confirms it is lost: <strong>we refund the full value in Cardbits.</strong> Every card is one of a kind, so we can’t send a replacement. Claim within 30 days of the expected delivery date.</p>"],
    ["<tr><th>Lost in transit</th><td>Cards replaced</td></tr>", "<tr><th>Lost in transit (carrier confirmed)</th><td>Full value refunded in Cardbits</td></tr>"],
    ["<li><strong>Lost in transit:</strong> if the carrier shows a package as lost, or it has no delivery scan and the carrier confirms it cannot be found, Cardbit will <strong>replace</strong> the cards with the same cards in the same or better condition. If an identical card is not available, Cardbit will credit Cardbits equal to its buyback offer at the time, increased by 25%. Lost packages are replaced, not refunded in cash.</li>", "<li><strong>Lost in transit:</strong> only when USPS (or the carrier that handled the package) confirms that the package is lost, Cardbit will <strong>refund the total value of the cards and products in that package in Cardbits</strong>, valued at each item’s Cardbit price (or its buyback offer, if it has no price) on the day the shipment was requested. Each card is a one-of-a-kind physical copy, so lost packages are not replaced, and they are not refunded in cash. A package that is only late, or whose tracking has stopped updating, is not treated as lost until the carrier confirms it.</li>"],
    ["Every shipment is insured while in transit. If the carrier shows your package as lost, or the package has no delivery scan and the carrier confirms it cannot be found, Cardbit will <strong>replace</strong> the cards with the same cards in the same or better condition. If an identical card is not available, Cardbit will credit Cardbits equal to its buyback offer at the time, increased by 25%. Please contact us if tracking has not updated for 10 days. Lost-package claims must be made within 30 days of the expected delivery date. Lost packages are replaced, not refunded in cash.", "Every shipment is insured while in transit. Please contact us if tracking has not updated for 10 days, and we will open a search with the carrier. A package counts as lost only when USPS (or the carrier that handled it) confirms that it is lost. Cardbit will then <strong>refund the total value of the cards and products in that package in Cardbits</strong>, valued at each item’s Cardbit price (or its buyback offer, if it has no price) on the day the shipment was requested. The Cardbits are added to your balance and appear in your Cardbits history. Because every card is a one-of-a-kind physical copy, lost packages are not replaced, and they are not refunded in cash. Lost-package claims must be made within 30 days of the expected delivery date."],
    // Redeem codes (Trevor, Nov 26): Cardbits section + Terms 4.2, after the Founding Collector paragraph.
    ["Larger packages and promo codes add bonus Cardbits, which we track separately in your history.</p>", "Larger packages and promo codes add bonus Cardbits, and redeem codes (like a Poke-Collect Black Friday code) add free promotional Cardbits at <a href=\"/redeem\">cardbit.com/redeem</a>. We track bonus Cardbits separately in your history.</p>"],
    ["Cardbit may withhold or remove the bonus where it suspects multiple accounts or other misuse.", "Cardbit may withhold or remove the bonus where it suspects multiple accounts or other misuse. <strong>Redeem codes.</strong> Cardbit, or a partner such as Poke-Collect, may give out single-use codes that add promotional Cardbits when entered at cardbit.com/redeem while signed in. Each code works once, each account can redeem one code per promotion, and a code must be redeemed by the expiry date shown with it, after which it no longer works. Redeemed Cardbits are promotional, have no cash value, cannot be transferred and do not expire once in your balance. Codes cannot be sold or exchanged for cash. Cardbit may void codes that are sold, posted publicly or obtained by misuse, and remove Cardbits redeemed with them."],
    // Pack Pass monthly plans (Trevor, Nov 25): Terms. Shown only while plans are open (plan-brand.ts withPlanCopy).
    ["<h3>12. Rewards Program</h3>", "<!--plan:start--><p><strong>{{PLAN_NAME}} (monthly plans).</strong> {{PLAN_NAME}} is an optional monthly plan (Plus $24.99, Pro $49.99 or Ultimate $199.99 per month). Each paid month adds that plan's Cardbits to your balance: the Cardbits equal to the price you paid, plus promotional bonus Cardbits shown on the <a href=\"{{PLAN_PATH}}\">{{PLAN_NAME}} page</a> (currently 15% of the plan&rsquo;s monthly Cardbits on Plus (375), 20% on Pro (1,000) and 25% on Ultimate (5,000)). Each month gets the bonus in effect when that month&rsquo;s payment is confirmed. Members also get the perks listed there (extra XP and Sparks on paid pack openings, a portrait frame around their icon, animated emotes on Pro and Ultimate, Legendary emotes on Ultimate, card sleeves and reveal effects for their own openings on Pro and Ultimate (the Gold Legendary sleeve on Ultimate), free Ship Together shipping (one shipment a month on Pro, two shipments a month on Ultimate), +3% Cardbits on all buybacks on Ultimate, a {{PLAN_NAME}} Discord role and a members' chat room) while their plan is paid up. A plan never adds Daily Spins, giveaway entries or leaderboard points.</p>\n<p><strong>Automatic renewal.</strong> When you join, you agree that your plan renews automatically every month, on the same day of the month you joined, at the plan's price then in effect, charged to the card you used, until you cancel. We email you a receipt with your renewal date and how to cancel after every charge. If a renewal fails, the processor may retry it for a few days; your perks continue during that time, and the plan ends if the charge still fails. We will email you at least 30 days before any price change, and you can cancel before it applies.</p>\n<p><strong>Cancelling.</strong> You can cancel any time on the {{PLAN_NAME}} page or by emailing <a href=\"mailto:Support@cardbit.com\">Support@cardbit.com</a>. Cancel at least one day before your renewal date to avoid the next charge. After you cancel you won't be charged again, and your perks last until the end of the month you paid for. Starting a cool-off or self-exclusion cancels renewal automatically. Cardbit may cancel a plan for a chargeback, fraud or a breach of these Terms. You can have one plan at a time; to change plans, cancel and join the new plan after your current month ends.</p>\n<p><strong>Plan charges and limits.</strong> Plan charges count toward your Top-Up Limits. A plan's Cardbits follow the rules for Cardbits in Section 4: purchased Cardbits never expire, bonus Cardbits are promotional, and none can be cashed out. Monthly plans are available only where Cardbits can be bought.</p><!--plan:end-->\n<h3>12. Rewards Program</h3>"],
    // Pack Pass monthly plans: Refund Policy.
    ["\n<h3>9. Time Limits</h3>", "\n<!--plan:start--><h3>8a. {{PLAN_NAME}} Monthly Plans</h3>\n<p>Each monthly charge is final once that month's Cardbits are added to your balance, like a top-up. If you were charged after you canceled, or charged twice for the same month, contact us within 60 days and we will refund that charge and remove its Cardbits. If a plan charge is refunded or charged back, the Cardbits from that month, including bonus Cardbits, are deducted as described in Section 8. Cancelling stops future charges; it does not refund the current month, and your perks last until it ends.</p><!--plan:end-->\n\n<h3>9. Time Limits</h3>"],
    // Ask Latch AI help assistant (site only, Trevor Nov 25 2026): Terms paragraph + Privacy Policy disclosures.
    ["<h3>4. Cardbits</h3>", "<p><strong>Ask Latch (AI help).</strong> Ask Latch is an automated assistant powered by artificial intelligence, not a person. It answers general questions using the information published on cardbit.com. Its answers may be incomplete or wrong, and they are not promises: these Terms, our policies and the Official Rules always control. Ask Latch cannot see or change your account, balance, orders, vault, shipments or payments, and it cannot approve refunds, credits or exceptions; for help with your account or an order, email <a href=\"mailto:Support@cardbit.com\">Support@cardbit.com</a>. Don't share passwords, payment card numbers or other sensitive information in a chat. Ask Latch is for adults 18 and older, is paused during a cool-off or self-exclusion, and is limited to a number of questions per hour and day.</p>\n\n<h3>4. Cardbits</h3>"],
    ["<details id=\"terms\" open><summary><b>Terms of Service</b><span>Includes Arbitration and Class Action Waiver</span></summary><div class=\"cbp-legal-body\"><p><strong>Last Updated: November 25, 2026</strong></p>", "<details id=\"terms\" open><summary><b>Terms of Service</b><span>Includes Arbitration and Class Action Waiver</span></summary><div class=\"cbp-legal-body\"><p><strong>Last Updated: November 26, 2026</strong></p>"],
    ["<details id=\"privacy-policy\"><summary><b>Privacy Policy</b><span>Includes Text Message Terms</span></summary><div class=\"cbp-legal-body\"><p><strong>Last Updated: November 25, 2026</strong></p>", "<details id=\"privacy-policy\"><summary><b>Privacy Policy</b><span>Includes Text Message Terms</span></summary><div class=\"cbp-legal-body\"><p><strong>Last Updated: November 26, 2026</strong></p>"],
    ["<li><strong>Communications:</strong> emails and messages you send to support, survey answers, and mail-in sweepstakes entries.</li>", "<li><strong>Communications:</strong> emails and messages you send to support, survey answers, and mail-in sweepstakes entries.</li>\n<li><strong>Ask Latch chats:</strong> the questions you type into Ask Latch, our AI help assistant, and its answers, linked to your account if you are signed in, plus a one-way hashed form of your IP address and a random cookie used to limit how many questions can be asked.</li>"],
    ["<li>To provide customer support and send service messages, such as receipts, shipping updates, security codes and policy notices.</li>", "<li>To provide customer support and send service messages, such as receipts, shipping updates, security codes and policy notices.</li>\n<li>To answer questions in Ask Latch. Your questions and the published pages of cardbit.com are sent to our AI provider, Anthropic, to write each answer. Cardbit staff review chats to check answers and improve support. Ask Latch is not used to make decisions about your account.</li>"],
    ["bot protection, IP-based location lookup, identity or age verification, shipping carriers and label providers, and customer support tools.</li>", "bot protection, IP-based location lookup, identity or age verification, shipping carriers and label providers, and customer support tools, including our AI help assistant provider (Anthropic), which processes Ask Latch chats to answer them.</li>"],
    ["and then delete or de-identify it.</p>", "and then delete or de-identify it. Ask Latch chats are deleted 90 days after the last message.</p>"],
    ["<p class=\"cbp-meta\">Last Updated November 25, 2026 · ", "<p class=\"cbp-meta\">Last Updated November 26, 2026 · "],
  ],
};

for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...PLAYED_CARDS[name]);
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...(MULTI_PACK[name] || []));
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...(FEATURES[name] || []));
// Usernames, friends, friend chat and card-for-card trades (Trevor, Dec 1 2026): Terms 7.1/7.5/8.1, chat rules, Privacy, How It Works.
const SOCIAL = JSON.parse(readFileSync(join(here, 'patches/social.json'), 'utf8'));
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...(SOCIAL[name] || []));
// Top-up bonus: only the $500 package has a bonus, capped at 5% (Trevor, Dec 1 2026). Must run last (Last Updated date).
const TOPUP_BONUS = JSON.parse(readFileSync(join(here, 'patches/topup-bonus.json'), 'utf8'));
for (const name of Object.keys(TOPUP_BONUS)) (name.endsWith('.html') ? PAGE_COPY : PATCHES)[name].push(...TOPUP_BONUS[name]);
// Stripe Pack Pass billing + paying inside the Buy Cardbits window + targeted shipping hold (Trevor, Dec 1 2026).
// Exact whole-line [from, to] pairs, applied after the top-up bonus pairs.
const STRIPE_SHIP_HOLD = JSON.parse(readFileSync(join(here, 'patches/stripe-and-ship-hold.json'), 'utf8'));
for (const name of Object.keys(STRIPE_SHIP_HOLD)) (name.endsWith('.html') ? PAGE_COPY : PATCHES)[name].push(...STRIPE_SHIP_HOLD[name]);
// Sell Your Cards (Trevor, Dec 2 2026): cards collectors already own go to Poke-Collect's buylist (PayPal or store
// credit); How It Works note + FAQ, Policies buyback note. Footer link is in ui-polish.json. Applied last (Last Updated date).
const SELL_YOUR_CARDS = JSON.parse(readFileSync(join(here, 'patches/sell-your-cards.json'), 'utf8'));
for (const name of Object.keys(SELL_YOUR_CARDS)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...SELL_YOUR_CARDS[name]);
// Share This Card on My Vault copy pages, stock tags, daily share reward and referral checks copy (Dec 4 2026).
const SHARE_VAULT = JSON.parse(readFileSync(join(here, 'patches/share-vault.json'), 'utf8'));
for (const name of Object.keys(SHARE_VAULT)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...SHARE_VAULT[name]); // + HIW/Policies copy
// Reopen Alabama, Minnesota and New York (Trevor, Dec 2 2026): excluded states are now HI, ID, NV, UT, WA. Applied last.
const REOPEN_STATES = JSON.parse(readFileSync(join(here, 'patches/reopen-states.json'), 'utf8'));
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...REOPEN_STATES[name]);
for (const name of ['how-it-works.html']) PAGE_COPY[name].push(...NAV_DEC3[name]); // Back to Results note (Dec 3 2026)
// Launch-eve fixes (Trevor, Dec 3 2026): text-alert Cardbits paid on consent, Pack Pass emote wording, Mystery gets a
// Vintage tag and "English Singles" text. Applied last.
const LAUNCH_FIXES = JSON.parse(readFileSync(join(here, 'patches/launch-fixes-dec4.json'), 'utf8'));
for (const name of Object.keys(LAUNCH_FIXES)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...LAUNCH_FIXES[name]);
// More missions/achievements/badges + Spin Streaks (Trevor, Dec 4 2026). Applied last.
const MISSIONS_DEC4 = JSON.parse(readFileSync(join(here, 'patches/missions-dec4.json'), 'utf8'));
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...MISSIONS_DEC4[name]);
// Dec 4 2026 BitBots wave 2 (22 BitBots, a new one every 5 levels to 50).
const BITBOTS_WAVE2 = JSON.parse(readFileSync(join(here, 'patches/bitbots-wave2.json'), 'utf8'));
PAGE_COPY['how-it-works.html'].push(...BITBOTS_WAVE2['how-it-works.html']);
// Partners page (Trevor, Dec 4 2026): Partners in the desktop header and the footer's Help & Trust column. Applied last.
const PARTNERS = JSON.parse(readFileSync(join(here, 'patches/partners.json'), 'utf8'));
// Daily Giveaway: Email News + Text Alerts join inside the window (Trevor, Dec 4 2026).
const GIVEAWAY_OPTIN = JSON.parse(readFileSync(join(here, 'patches/giveaway-optin.json'), 'utf8'));
for (const name of ['cardbit-giveaway-entry.js', 'cardbit-giveaway-entry.css']) (PATCHES[name] ||= []).push(...GIVEAWAY_OPTIN[name]);
// Daily Giveaway (Trevor, Dec 6 2026): email + text alerts required to enter online; 5 entries per 100 paid Cardbits. Applied after giveaway-optin.
const GIVEAWAY_SMS = JSON.parse(readFileSync(join(here, 'patches/giveaway-sms.json'), 'utf8'));
(PATCHES['cardbit-giveaway-entry.js'] ||= []).push(...GIVEAWAY_SMS['cardbit-giveaway-entry.js']);
(PATCHES['cardbit-giveaway-entry.css'] ||= []).push(...GIVEAWAY_SMS['cardbit-giveaway-entry.css']);
// (How It Works copy is pushed after the partners patch below.)
for (const name of ['cardbit-storefront.js']) (PATCHES[name] ||= []).push(...PARTNERS[name]);
// Speed pass (Dec 4 2026): 480 px pack art on shelves + pack page (srcset), WOFF2 body font, versioned font URLs.
const SPEED_DEC4 = JSON.parse(readFileSync(join(here, 'patches/speed-dec4.json'), 'utf8'));
for (const [name, list] of Object.entries(SPEED_DEC4)) (PATCHES[name] ||= []).push(...list);
const CUSTOM_TOPUP = JSON.parse(readFileSync(join(here, 'patches/custom-topup.json'), 'utf8')); // custom top-up amounts + not-enough-Cardbits window (Dec 4 2026)
for (const name of Object.keys(CUSTOM_TOPUP)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...CUSTOM_TOPUP[name]);
PAGE_COPY['how-it-works.html'].push(...PARTNERS['how-it-works.html']); PAGE_COPY['how-it-works.html'].push(...GIVEAWAY_SMS['how-it-works.html']); // Daily Giveaway: "visit Poke-Collect on Whatnot" (not "follow us")
// Top-Up Lock + Signup Lock + Locked Cardbits (Trevor, Dec 6 2026): what the first top-up unlocks.
const TOPUP_LOCK = JSON.parse(readFileSync(join(here, 'patches/topup-lock.json'), 'utf8'));
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...TOPUP_LOCK[name]);
// Whatnot Welcome Bonus (Trevor, Dec 4 2026): How It Works + Policies (Terms 4.2, Privacy) copy; app/site/promos/whatnot-bonus.server.ts.
const WHATNOT_BONUS = JSON.parse(readFileSync(join(here, 'patches/whatnot-bonus.json'), 'utf8'));
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...WHATNOT_BONUS[name]);
(PATCHES['cardbit-storefront.js'] ||= []).push(...WHATNOT_BONUS['cardbit-storefront.js']); // home banner slide
// Cardbits Gift Cards (Trevor, Dec 4 2026): How It Works + Policies (Terms 4.3/4.5/4.9, Refund Policy 2 + 8); app/site/promos/gift-cards.server.ts.
const GIFT_CARDS = JSON.parse(readFileSync(join(here, 'patches/gift-cards.json'), 'utf8'));
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...GIFT_CARDS[name]);
// Holiday events (Trevor, Dec 4 2026): Advent Calendar, 12 Days of Cardbit, Christmas Eve Mega Giveaway; app/site/promos/holiday.server.ts.
const HOLIDAY = JSON.parse(readFileSync(join(here, 'patches/holiday-dec2026.json'), 'utf8'));
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...HOLIDAY[name]);
// Delete Account by the customer, on the site and in the iPhone app (Dec 5 2026).
const IOS_APP = JSON.parse(readFileSync(join(here, 'patches/ios-app.json'), 'utf8'));
PAGE_COPY['policies.html'].push(...IOS_APP['policies.html']);
// Promotions strip between Live Pulls and Shop Packs (Trevor, Dec 4 2026); tiles from app/site/promos/strip.ts.
const PROMO_STRIP = JSON.parse(readFileSync(join(here, 'patches/promo-strip.json'), 'utf8'));
(PATCHES['cardbit-storefront.js'] ||= []).push(...PROMO_STRIP['cardbit-storefront.js']);
(PATCHES['cardbit-storefront.js'] ||= []).push(...GIFT_CARDS['cardbit-storefront.js']); // footer Gift Cards link (Dec 5 2026; Trevor: not in the header)
// Buy Cardbits one-tap sheet (Dec 5 2026, iPhone app only per Trevor): Privacy notes for wallet billing details + state from the connection.
const APPLE_PAY_SHEET = JSON.parse(readFileSync(join(here, 'patches/apple-pay-sheet.json'), 'utf8'));
for (const name of ['policies.html']) PAGE_COPY[name].push(...APPLE_PAY_SHEET[name]);
// Buy & Open + First Pack Guarantee (Dec 5 2026): single pack Buy & Open hand-off, How It Works + Policies copy.
const FIRST_PACK = JSON.parse(readFileSync(join(here, 'patches/first-pack.json'), 'utf8'));
for (const name of Object.keys(FIRST_PACK)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...FIRST_PACK[name]);
const FIRST_TOPUP = JSON.parse(readFileSync(join(here, 'patches/first-topup.json'), 'utf8')); // First Top-Up Bonus (Dec 5 2026)
for (const name of Object.keys(FIRST_TOPUP)) PAGE_COPY[name].push(...FIRST_TOPUP[name]);
// Home: Top Chases with quick buy on top, Live Pulls under the packs (Trevor, Dec 5 2026).
const HOME_CHASES = JSON.parse(readFileSync(join(here, 'patches/home-chases.json'), 'utf8'));
(PATCHES['cardbit-storefront.js'] ||= []).push(...HOME_CHASES['cardbit-storefront.js']);
PAGE_COPY['how-it-works.html'].push(...HOME_CHASES['how-it-works.html']);
PAGE_COPY['policies.html'].push(...HOME_CHASES['policies.html']); // one-click Buy Pack, no Rip Later, Buy & Open from 1,000 Cardbits (Dec 5 2026)
// Pack pages: Card Shop price + Sell Back on pool cards, highest first, no per-card odds on the pack page, pack count only under 100 (Trevor, Dec 5 2026).
const PACK_VALUE_VIEW = JSON.parse(readFileSync(join(here, 'patches/pack-value-view.json'), 'utf8'));
for (const name of Object.keys(PACK_VALUE_VIEW)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...PACK_VALUE_VIEW[name]);
const TOP_CHASE = JSON.parse(readFileSync(join(here, 'patches/top-chase.json'), 'utf8'));
for (const name of Object.keys(TOP_CHASE)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...TOP_CHASE[name]);
// Locked Cardbits on the single Sell Back confirm + message (Trevor, Dec 6 2026 bug test item 4).
const LOCK_FIXES_DEC6 = JSON.parse(readFileSync(join(here, 'patches/lock-fixes-dec6.json'), 'utf8'));
(PATCHES['cardbit-storefront.js'] ||= []).push(...LOCK_FIXES_DEC6['cardbit-storefront.js']);
// One-page Buy & Open + one-tap sheet on the website (Dec 5 2026, Trevor "push it live"): How It Works buy paragraph.
const ONE_PAGE_BUY = JSON.parse(readFileSync(join(here, 'patches/one-page-buy.json'), 'utf8'));
PAGE_COPY['how-it-works.html'].push(...ONE_PAGE_BUY['how-it-works.html']);
// Free First Shipment after $25 spent (Trevor, Dec 6 2026): How It Works, Policies, My Vault note. Ship page copy is in patches/ship-together.js.
const FIRST_SHIP_FREE = JSON.parse(readFileSync(join(here, 'patches/first-ship-free.json'), 'utf8'));
for (const name of Object.keys(FIRST_SHIP_FREE)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...FIRST_SHIP_FREE[name]);
// Whatnot bonus claim rules (Trevor, Dec 6 2026): orders from Dec 4 on, new Whatnot accounts only (Terms 4.2).
const WHATNOT_RULES = JSON.parse(readFileSync(join(here, 'patches/whatnot-rules-dec6.json'), 'utf8'));
PAGE_COPY['policies.html'].push(...WHATNOT_RULES['policies.html']);
// Reachable early levels + Next Unlock (Trevor, Dec 6 2026): Ember Spin at 105 XP, Frost at 760.
const REACH_LEVELS = JSON.parse(readFileSync(join(here, 'patches/reach-levels.json'), 'utf8'));
PAGE_COPY['how-it-works.html'].push(...REACH_LEVELS['how-it-works.html']);
// Collector Milestones (Trevor, Dec 6 2026): Policies + How It Works.
const MILESTONES = JSON.parse(readFileSync(join(here, 'patches/milestones.json'), 'utf8'));
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...MILESTONES[name]);
// How to Earn XP redesign (Trevor, Dec 7 2026): How It Works lists every way to earn XP.
const EARN_XP = JSON.parse(readFileSync(join(here, 'patches/earn-xp-dec7.json'), 'utf8'));
PAGE_COPY['how-it-works.html'].push(...EARN_XP['how-it-works.html']);
// Referrals that turn into buyers (Trevor, Dec 7 2026): friend +40% on a first $20+ top-up, inviter 1,000.
const REFERRALS_DEC7 = JSON.parse(readFileSync(join(here, 'patches/referrals-dec7.json'), 'utf8'));
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...REFERRALS_DEC7[name]);
// Mail Day Reward (Trevor, Dec 8 2026): 250 bonus Cardbits for a photo of a delivered shipment (cardbit.com/mailday).
const MAILDAY_DEC8 = JSON.parse(readFileSync(join(here, 'patches/mailday-dec8.json'), 'utf8'));
for (const name of ['how-it-works.html', 'policies.html']) PAGE_COPY[name].push(...MAILDAY_DEC8[name]);
// Welcome Pack cards of never-paid accounts never ship free (Trevor, Dec 11 2026): ship window, How It Works, Policies.
const WELCOME_SHIP_FEE = JSON.parse(readFileSync(join(here, 'patches/welcome-ship-fee.json'), 'utf8'));
for (const name of Object.keys(WELCOME_SHIP_FEE)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...WELCOME_SHIP_FEE[name]);
// Gift Packs (Trevor, Dec 12 2026): send a pack paid with Cardbits; app/site/promos/pack-gifts.server.ts. HIW FAQ + Policies 4.10 #gift-packs, footer + pack page links.
const PACK_GIFTS = JSON.parse(readFileSync(join(here, 'patches/pack-gifts-dec12.json'), 'utf8'));
for (const name of Object.keys(PACK_GIFTS)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...PACK_GIFTS[name]);
// Cool-off keeps free rewards (Daily Spins, Advent doors, Spark Shop); self-exclusion still pauses them (Trevor, Dec 14 2026).
const COOLOFF_FREE = JSON.parse(readFileSync(join(here, 'patches/cooloff-free-rewards.json'), 'utf8'));
PAGE_COPY['policies.html'].push(...COOLOFF_FREE['policies.html']);
// Chase appeal (Trevor, Dec 14 2026): pack tiles' top 3 lead with the biggest non-LEGEND-half card, then the most wanted Legendary+ cards; HIW note.
const CHASE_APPEAL = JSON.parse(readFileSync(join(here, 'patches/chase-appeal-dec14.json'), 'utf8'));
for (const name of Object.keys(CHASE_APPEAL)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...CHASE_APPEAL[name]);
// One pack per top chase card (Trevor, Dec 15 2026): a printing headlines only the pack where it's the bigger hit for the price.
const UNIQUE_CHASES = JSON.parse(readFileSync(join(here, 'patches/unique-chases-dec15.json'), 'utf8'));
for (const name of Object.keys(UNIQUE_CHASES)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...UNIQUE_CHASES[name]);
// Home pack keeps its own chase (Trevor, Dec 19 2026): a shared-pool pack never takes a top chase from a pack it draws from.
const HOME_CHASES = JSON.parse(readFileSync(join(here, 'patches/home-chases-dec19.json'), 'utf8'));
for (const name of Object.keys(HOME_CHASES)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...HOME_CHASES[name]);
// Top chases by value (Trevor, Dec 23 2026): a pack's top 3 are its highest-value cards; slabs and fan favorites no longer go first.
const VALUE_CHASES = JSON.parse(readFileSync(join(here, 'patches/value-chases-dec23.json'), 'utf8'));
for (const name of Object.keys(VALUE_CHASES)) (name.endsWith('.html') ? PAGE_COPY[name] : (PATCHES[name] ||= [])).push(...VALUE_CHASES[name]);
mkdirSync(outPartials, { recursive: true });
const how = patch('how-it-works.html', await section('cardbit-how-it-works.liquid'), PAGE_COPY['how-it-works.html']);
if (!how.includes('<template id="cb-portable-how">')) throw new Error('How It Works template id changed');
writeFileSync(join(outPartials, 'how-it-works.html'), how);

const policySettings = JSON.parse(readFileSync(join(theme, 'templates/index.policies.json'), 'utf8')).sections.policies.settings;
writeFileSync(join(outPartials, 'policies.html'), patch('policies.html', await section('cardbit-policies.liquid', policySettings), PAGE_COPY['policies.html']));

// Daily Giveaway window and home pill (the site's own drawing, /api/giveaway). Referral entries are not
// wired on the site yet, so that bonus method is left out rather than promised. Paid-Cardbit entries are live.
{
  const prev = { shop: ctx.shop, theme: ctx.theme, request: ctx.request };
  Object.assign(ctx, { shop: { permanent_domain: 'hhuuev-81.myshopify.com' }, theme: { id: 168753070242, role: 'main' }, request: { page_type: 'index' } });
  let html = await engine.parseAndRender(readFileSync(join(theme, 'sections', 'cardbit-giveaway-placement.liquid'), 'utf8'), { ...ctx, section: { settings: {} } });
  Object.assign(ctx, prev);
  html = html.replace(/<script src="\/site\/assets\/cardbit-giveaway-entry\.js"[\s\S]*?><\/script>/, '<script src="/site/assets/cardbit-giveaway-entry.js" data-cardbit-entry data-account="site" data-endpoint="/api/giveaway" data-root="/" data-login="/sign-in" defer></script>');
  for (const method of ['referral']) {
    const re = new RegExp('<button type="button" class="cbg-method cbg-' + method + '"[\\s\\S]*?</button>');
    if (!re.test(html)) throw new Error('giveaway method ' + method + ' markup changed');
    html = html.replace(re, '');
  }
  html = html.replace('Email Marketing Must Be Enabled.', 'Cardbit Email News Must Be On (Welcome Rewards).');
  html = html.replace('Enable Email Marketing in Your Cardbit Account to Unlock Entry.', 'Join Cardbit Email News in Welcome Rewards to Unlock Entry.').replace('>Email Preferences<', '>Join Email News<');
  // Whatnot step is Poke-Collect's invite, not a Cardbit account (Trevor, Dec 4 2026; patches/partners.json).
  for (const [from, to] of PARTNERS['giveaway.html']) { if (!html.includes(from)) throw new Error('giveaway: missing ' + from); html = html.split(from).join(to); }
  for (const [from, to] of GIVEAWAY_OPTIN['giveaway.html']) { if (!html.includes(from)) throw new Error('giveaway: missing ' + from); html = html.split(from).join(to); }
  for (const [from, to] of GIVEAWAY_SMS['giveaway.html']) { if (!html.includes(from)) throw new Error('giveaway: missing ' + from); html = html.split(from).join(to); }
  if (!html.includes('data-cbg-dialog') || /apps\/packs|account_login|customer_authentication/.test(html)) throw new Error('giveaway: unported markup');
  writeFileSync(join(outPartials, 'giveaway.html'), html.trim() + '\n');
}

// Rewards and Leaderboard: signed-in and signed-out variants. %%FIRST%%/%%LAST%% are filled per request.
const member = { first_name: '%%FIRST%%', last_name: '%%LAST%%' };
for (const [file, out] of [['cardbit-rewards.liquid', 'rewards'], ['cardbit-leaderboard.liquid', 'leaderboard']]) {
  for (const [variant, customer] of [['in', member], ['out', null]]) {
    const prev = ctx.customer; ctx.customer = customer;
    const html = await section(file);
    ctx.customer = prev;
    if (/apps\/packs|view=|customer_authentication/.test(html)) throw new Error(`${out}-${variant}: unported Shopify link`);
    writeFileSync(join(outPartials, `${out}-${variant}.html`), html);
  }
}

console.log(`Copied ${copied} assets to public/site/assets; wrote ${readdirSync(outPartials).length} partials.`);
