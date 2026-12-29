/* Cardbit site: sealed booster pack pictures, framed the same way everywhere (Trevor, Dec 8 2026: "these packs will
   need to be cropped appropriately and consistently to show up in the box and vault well").
   A booster pack's product picture (TCGplayer) is a tall pack on a white square-ish background, with a different
   margin per product. Wherever a card picture is shown as a card (opening, results, Vault, Live Pulls, chat), a tall
   picture like that is redrawn on a canvas: the white background around the pack is made clear, the pack is trimmed
   to its own edges and centered in a card-shaped frame at the same height every time. Card scans are never touched
   (they're card-shaped, not tall). If the picture can't be read (no CORS), it's left as it is.
   Also exposes window.CardbitSealed.frame(img) -> canvas|null for canvas renderers. */
(() => {
  'use strict';
  const TALL = .62;          // width / height below this is a pack, not a card (cards are ~.72)
  const CARD_AR = 63 / 88;   // the frame every picture sits in
  const FILL = .94;          // the pack's height inside the frame
  const done = new WeakSet();
  const cache = new Map();   // original src -> Promise<blob URL | ''>
  const TCG = /^https:\/\/(product-images|tcgplayer-cdn)\.tcgplayer\.com\//;
  // the biggest TCGplayer rendition (listings often carry fit-in/400x400; packs need the 1000px picture to stay sharp)
  const big = src => src.replace(/\/fit-in\/\d+x\d+\//, '/fit-in/1000x1000/');
  const readable = src => TCG.test(src) ? '/api/card-image?u=' + encodeURIComponent(big(src)) : src;
  // a picture that might hold a pack (some pack shots have wide white margins, ~.72); frame() decides from the trimmed pack
  // Some pack shots come as a square with a small pack in the middle (Abyss Eye, Dec 9 2026), so square pictures are
  // checked too; card scans still pass through untouched because the trimmed shape decides.
  const isTall = (w, h) => w > 0 && h > 0 && w / h <= 1.05;

  // Trim the pack to its own straight edges (Dec 9 2026: the old edge flood fill also ate white artwork that touched the
  // background, like White Flare's Reshiram). Columns and rows that are mostly pack mark the body; the crimped top and bottom
  // and a thin inset are cut, corners rounded, and an enclosed hang hole near the top center is made clear. Nothing inside
  // the pack is ever keyed out. mode 'trim' = the pack alone (static product view); otherwise centered in a card frame.
  // Booster boxes come already cut out by the server (/api/card-image?cut=box, Dec 15 2026): never reframed as a pack.
  const isCut = src => /[?&]cut=box(&|$)/.test(String(src || ''));
  // Boxes with white artwork, cut out by hand on the server (HAND_CUT in core/box-cutout.server.ts; Dec 28 2026: Prismatic
  // Evolutions Pokemon Center ETB, 30th Celebration UPC Day and Night; Dec 29: Pokemon Center Special Boxes, Poster Collection). Their raw shots are never trimmed as a pack or
  // turned upright; any page that still has the raw picture gets the cut-out.
  const HAND = /(?:\/|%2F)(593324|704190|704191|650419|650760|657845|704153)(?:_in_\d+x\d+)?\.jpg/i;
  const isHand = src => HAND.test(String(src || ''));
  // The whole box as it is, never trimmed, keyed or turned (cut out already, or about to be).
  const isBox = im => { const src = im?.currentSrc || im?.src; return isCut(src) || isHand(src); };
  function frame(im, mode) {
    if (isBox(im)) return null;
    const w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
    if (!isTall(w, h)) return null;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, w, h).data;
    const ink = i => Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) < 236;
    const colF = new Float32Array(w), rowF = new Float32Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink(y * w + x)) { colF[x]++; rowF[y]++; }
    // First the rough extent of everything on the picture (a pack can sit small inside a wide white margin), then the
    // pack body inside it: columns and rows that are mostly ink across that extent.
    let ax0 = 0, ax1 = w - 1, ay0 = 0, ay1 = h - 1;
    while (ax0 < w && colF[ax0] < h * .02) ax0++;
    while (ax1 > ax0 && colF[ax1] < h * .02) ax1--;
    while (ay0 < h && rowF[ay0] < w * .02) ay0++;
    while (ay1 > ay0 && rowF[ay1] < w * .02) ay1--;
    const AH = ay1 - ay0 + 1, AW = ax1 - ax0 + 1;
    if (AW < w * .15 || AH < h * .3) return null;
    let x0 = ax0, x1 = ax1, y0 = ay0, y1 = ay1;
    while (x0 < x1 && colF[x0] / AH < .55) x0++;
    while (x1 > x0 && colF[x1] / AH < .55) x1--;
    while (y0 < y1 && rowF[y0] / AW < .5) y0++;
    while (y1 > y0 && rowF[y1] / AW < .5) y1--;
    if (x1 - x0 < AW * .3 || y1 - y0 < AH * .4) return null; // not a clean pack shot: keep the original
    // Soft gray drop shadow (Ninja Spinner, Dec 9 2026): lines along an edge that are almost all neutral gray (no color,
    // not white) are shadow, not pack, so the edge steps in past them (at most 10% per side).
    const shade = i => { const r = d[i * 4], gg = d[i * 4 + 1], bb = d[i * 4 + 2], mn = Math.min(r, gg, bb); return Math.max(r, gg, bb) - mn < 12 && mn > 90 && mn < 246; };
    const colShade = x => { let n = 0; for (let y = y0; y <= y1; y++) if (shade(y * w + x)) n++; return n / (y1 - y0 + 1); };
    const rowShade = y => { let n = 0; for (let x = x0; x <= x1; x++) if (shade(y * w + x)) n++; return n / (x1 - x0 + 1); };
    const mx = Math.round((x1 - x0) * .1), my = Math.round((y1 - y0) * .1);
    for (let k = 0; k < mx && colShade(x0) > .8; k++) x0++;
    for (let k = 0; k < mx && colShade(x1) > .8; k++) x1--;
    for (let k = 0; k < my && rowShade(y0) > .8; k++) y0++;
    for (let k = 0; k < my && rowShade(y1) > .8; k++) y1--;
    if ((x1 - x0) / (y1 - y0) >= TALL) return null; // card-shaped: a card scan, never touched
    const ix = Math.round((x1 - x0) * .012), iy = Math.round((y1 - y0) * .006);
    x0 += ix; x1 -= ix; y0 += iy; y1 -= iy;
    const pw = x1 - x0 + 1, ph = y1 - y0 + 1;
    // the pack, cut out of the original
    const pk = document.createElement('canvas'); pk.width = pw; pk.height = ph;
    const pg = pk.getContext('2d', { willReadFrequently: true }); pg.drawImage(c, x0, y0, pw, ph, 0, 0, pw, ph);
    // hang hole: a white blob near the top center that doesn't reach the band's edge
    const bw = Math.round(pw * .3), bh = Math.round(ph * .14), bx = Math.round((pw - bw) / 2);
    const band = pg.getImageData(bx, 0, bw, bh), b = band.data, seen = new Uint8Array(bw * bh);
    const wh = i => b[i * 4] > 225 && b[i * 4 + 1] > 225 && b[i * 4 + 2] > 225;
    for (let s0 = 0; s0 < bw * bh; s0++) {
      if (seen[s0] || !wh(s0)) continue;
      const blob = [], st = [s0]; let edge = false; seen[s0] = 1;
      while (st.length) {
        const i = st.pop(); blob.push(i); const x = i % bw, y = (i / bw) | 0;
        if (x === 0 || x === bw - 1 || y === bh - 1) edge = true;
        for (const j of [x > 0 ? i - 1 : -1, x < bw - 1 ? i + 1 : -1, y > 0 ? i - bw : -1, y < bh - 1 ? i + bw : -1]) if (j >= 0 && !seen[j] && wh(j)) { seen[j] = 1; st.push(j); }
      }
      const area = blob.length;
      if (!edge && area > bw * bh * .01 && area < bw * bh * .35) for (const i of blob) b[i * 4 + 3] = 0;
    }
    pg.putImageData(band, bx, 0);
    const H = mode === 'trim' ? Math.min(1400, ph) : Math.min(1200, Math.round(ph / FILL));
    const W = mode === 'trim' ? Math.round(H * pw / ph) : Math.round(H * CARD_AR);
    const k = mode === 'trim' ? H / ph : Math.min((H * FILL) / ph, (W * .96) / pw), dw = pw * k, dh = ph * k;
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const o = out.getContext('2d'); o.imageSmoothingQuality = 'high';
    const ox = (W - dw) / 2, oy = (H - dh) / 2, r = dw * .025;
    o.save(); o.beginPath(); o.roundRect ? o.roundRect(ox, oy, dw, dh, r) : o.rect(ox, oy, dw, dh); o.clip();
    o.drawImage(pk, 0, 0, pw, ph, ox, oy, dw, dh); o.restore();
    return out;
  }

  // Speed (Trevor, Dec 11 2026 home speed pass): every card picture on a page is a "tall" TCGplayer image, and each one used
  // to be downloaded again at 1000px through /api/card-image and pixel-scanned on the main thread just to learn it's a card
  // (home: ~23 extra downloads, ~4 MB, plus long tasks). Now a 200px copy decides first (frame() only uses proportions, so
  // the answer is the same); only real pack shots load the 1000px picture. "Not a pack" answers are remembered.
  const small = src => src.replace(/\/fit-in\/\d+x\d+\//, '/fit-in/200x200/').replace(/_in_\d+x\d+\.jpg$/, '_in_200x200.jpg');
  // v2 (Dec 16 2026): booster box shots were remembered as "not a pack" and never looked at again; v2 checks them once more.
  const NOPE_KEY = 'cbSealedNo2';
  const nope = (() => { try { return new Set(JSON.parse(localStorage.getItem(NOPE_KEY) || '[]')); } catch { return new Set(); } })();
  const idOf = src => (String(src).match(/(\d{3,10})(?:_in_\d+x\d+)?\.jpg/) || [])[1] || '';
  function remember(src) {
    const id = idOf(src); if (!id || nope.has(id)) return;
    nope.add(id);
    try { localStorage.setItem(NOPE_KEY, JSON.stringify([...nope].slice(-600))); } catch { /* storage full or off */ }
  }
  // Framed pictures are kept in the browser's Cache Storage (Dec 13 2026 home speed: a sealed pull in Live Pulls showed raw
  // and off-center for ~2 s on every page load while the 200px probe, the 1000px picture and the pixel scan ran again).
  // Next time the framed picture comes straight from the cache. Pack ids that framed before are remembered too, so their
  // raw picture stays hidden until the framed one is in.
  const YES_KEY = 'cbSealedYes';
  const yes = (() => { try { return new Set(JSON.parse(localStorage.getItem(YES_KEY) || '[]')); } catch { return new Set(); } })();
  function rememberYes(src) {
    const id = idOf(src); if (!id || yes.has(id)) return;
    yes.add(id);
    try { localStorage.setItem(YES_KEY, JSON.stringify([...yes].slice(-300))); } catch { /* storage full or off */ }
  }
  // Booster boxes everywhere (Trevor, Dec 16 2026: "make sure booster boxes show up cropped everywhere on the site").
  // Pages that build a box's picture from the server's card view get it already cut out (/api/card-image?cut=box). Any
  // other page (profile, chat, trades, binders...) may still show the raw TCGplayer shot: the box on white. When a
  // TCGplayer product picture isn't a pack but has white background touching its edges, it's swapped for the server's
  // cut-out (white made clear, trimmed to the box). The pixels alone can't tell: a pale card (Reshiram ex 173/086, Dec 22
  // 2026) has as much edge white as a box and lost its artwork, so the server confirms the product is sealed first (askBox).
  // Confirmed box ids are remembered so the next page shows the cut-out without checking again. v2: v1 remembered cards too.
  const BOX_KEY = 'cbSealedBox2';
  const boxIds = (() => { try { return new Set(JSON.parse(localStorage.getItem(BOX_KEY) || '[]')); } catch { return new Set(); } })();
  function rememberBox(src) {
    const id = idOf(src); if (!id || boxIds.has(id)) return;
    boxIds.add(id);
    try { localStorage.setItem(BOX_KEY, JSON.stringify([...boxIds].slice(-300))); } catch { /* storage full or off */ }
  }
  const cutUrl = src => '/api/card-image?cut=box' + (isHand(src) ? '&v=2' : '&auto=1&v=3') + '&u=' + encodeURIComponent(big(src));
  // the TCGplayer address inside a same-origin copy (/api/card-image?u=...), else the address itself
  const origin0 = src => { try { return /\/api\/card-image\?/.test(src) ? new URL(src, location.href).searchParams.get('u') || src : src; } catch { return src; } };
  // true = a sealed product, cut out; false = not one (204), keep the picture; null = couldn't ask, try again next time
  const askBox = src => fetch(cutUrl(src)).then(r => r.status === 204 ? false : r.ok && /webp/.test(r.headers.get('content-type') || '') ? true : null, () => null);
  // square picture with a real white background touching its edges (flood fill from the border, like the server's cut)
  function boxShot(im) {
    const w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
    if (!w || !h || w / h < .5 || w / h > 1.6) return false;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, w, h).data, n = w * h, bg = new Uint8Array(n), st = [];
    const white = i => { const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2], mn = Math.min(r, gg, b); return mn >= 232 && Math.max(r, gg, b) - mn < 24; };
    for (let x = 0; x < w; x++) st.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) st.push(y * w, y * w + w - 1);
    let count = 0;
    while (st.length) {
      const i = st.pop();
      if (bg[i] || !white(i)) continue;
      bg[i] = 1; count++;
      const x = i % w;
      if (x > 0) st.push(i - 1);
      if (x < w - 1) st.push(i + 1);
      if (i >= w) st.push(i - w);
      if (i < n - w) st.push(i + w);
    }
    return count / n >= .06 && count / n <= .9;
  }
  const CACHE = 'cb-sealed-v1';
  const cacheKey = (mode, src) => location.origin + '/__cb-sealed/' + (mode || 'card') + '?u=' + encodeURIComponent(src);
  async function fromCache(mode, src) {
    try { if (!self.caches) return ''; const r = await (await caches.open(CACHE)).match(cacheKey(mode, src)); return r ? URL.createObjectURL(await r.blob()) : ''; } catch { return ''; }
  }
  function toCache(mode, src, blob) {
    try { if (self.caches) caches.open(CACHE).then(c => c.put(cacheKey(mode, src), new Response(blob, { headers: { 'content-type': 'image/webp' } }))).catch(() => {}); } catch { /* private mode */ }
  }
  const load = url => new Promise(res => { const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => res(null); im.src = url; });
  function framedUrl(src, mode) {
    const key = (mode || 'card') + '|' + src;
    if (!cache.has(key)) cache.set(key, (async () => {
      try {
        if (isHand(src)) return cutUrl(origin0(src));
        if (TCG.test(src) && boxIds.has(idOf(src))) return cutUrl(src);
        if (TCG.test(src) && nope.has(idOf(src))) return '';
        const hit = await fromCache(mode, src);
        if (hit) return hit;
        if (TCG.test(src)) {
          const probe = await load('/api/card-image?u=' + encodeURIComponent(small(src)));
          if (!probe) return '';
          if (!frame(probe, mode)) {
            const box = boxShot(probe) ? await askBox(src) : false;
            if (box) { rememberBox(src); return cutUrl(src); }
            if (box === null) return '';
            remember(src); return '';
          }
        }
        const im = await load(readable(src));
        const c = im && frame(im, mode);
        if (!c) return '';
        return await new Promise(res => c.toBlob(b => { if (b) { toCache(mode, src, b); rememberYes(src); } res(b ? URL.createObjectURL(b) : ''); }, 'image/webp', .95));
      } catch { return ''; } // host without CORS
    })());
    return cache.get(key);
  }

  async function fix(img) {
    if (done.has(img) || img.dataset.cbSealed) return;
    // any tall or square TCGplayer product picture (Top Chases, pools, Vault, opening, chat); square ones may be booster boxes
    const src = img.currentSrc || img.src;
    if (!(img.naturalWidth > 0 && img.naturalHeight > 0 && (img.naturalWidth / img.naturalHeight <= 1.15 || isHand(src)))) return;
    if (isCut(src)) return;
    if (!TCG.test(src) && !/\/api\/card-image\?/.test(src)) return; // only product pictures, never site art
    done.add(img);
    // Hide the raw picture while it's worked out, unless it's card-shaped (a scan shows at once) or known not to be a pack.
    // A known pack, or a square/very tall product shot, would otherwise show raw and jump when the framed one lands.
    const r = img.naturalWidth / img.naturalHeight, id = idOf(src);
    const wait = yes.has(id) || boxIds.has(id) || (!nope.has(id) && (r < .66 || r > .8));
    if (wait) { img.classList.add('cb-sealed-wait'); setTimeout(() => { if (!img.dataset.cbSealed) img.classList.remove('cb-sealed-wait'); }, 4000); } // never hidden for long
    const url = await framedUrl(src, img.closest('.cb-sealed-view') ? 'trim' : 'card').catch(() => '');
    if (!img.isConnected || !url) { img.classList.remove('cb-sealed-wait'); return; }
    img.dataset.cbSealed = 'framed';
    img.removeAttribute('srcset');
    img.src = url;
    img.classList.add('cb-sealed-framed');
    img.classList.remove('cb-sealed-wait');
  }

  const style = document.createElement('style');
  style.textContent = 'img.cb-sealed-framed{object-fit:contain!important;background:none!important}img.cb-sealed-wait{opacity:0!important}img[src*="cut=box"]{object-fit:contain!important;background:none!important}';
  (document.head || document.documentElement).append(style);
  const check = img => { if (img.complete && img.naturalWidth) fix(img); };
  document.addEventListener('load', e => { if (e.target instanceof HTMLImageElement) check(e.target); }, true);
  const scan = () => document.querySelectorAll('img').forEach(check);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan, { once: true });
  else scan();
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) { if (n.nodeType !== 1) continue; if (n.tagName === 'IMG') check(n); else n.querySelectorAll?.('img').forEach(check); } })
    .observe(document.documentElement, { childList: true, subtree: true });
  new MutationObserver(ms => { for (const m of ms) { const img = m.target; if (img.src.startsWith('blob:')) continue; delete img.dataset.cbSealed; img.classList.remove('cb-sealed-framed', 'cb-sealed-wait'); done.delete(img); } })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['src'], subtree: true });

  // Booster Mystery Box hover (Trevor, Dec 9 2026: "some sort of effect on hover for the mystery box"). On a shelf tile the box
  // picture is redrawn as layers (the box and each of its packs, same framing as the picture); on hover the packs rise out of
  // the box and fan out. Reduced Motion: still. The picture stays until every layer has loaded.
  const FX_DIR = '/site/img/booster-box/hover/', FX_V = 'v3';
  // v3 art (Dec 9 2026): six packs fanned from a pivot inside the box, one per rarity (Common far left .. Mythic), each with its
  // rarity glow. Draw order back to front by slot (0 = far left); FX_PIVOT = the fan's pivot as % of the 842x1520 frame
  // (scripts/site/box3d/product-compose-fan.py meta.json). --s = slot offset from the fan's middle.
  // Slot 3 (front, drawn last) is the Mythic: no file; the box's current Mythic pack is drawn there live (see mythicLayer).
  const FX_N = 6, FX_PACKS = [0, 5, 1, 4, 2], FX_MYTHIC_SLOT = 3, FX_PIVOT = '49.87% 62.16%';
  // The box picture: the files (pack-booster-box*.webp, cardbit-latch-pack-booster-box.webp) or the copy with the Mythic drawn in.
  // The box and its five lower-tier packs with the Mythic slot empty: the base the current Mythic is drawn onto. The shop
  // picture files themselves keep a Mythic (Generations) in the slot, so the box never shows without one, even before this
  // script runs or when no Mythic is pooled (Trevor, Dec 13 2026: "even if the mythic gets hit, it needs to show a mythic pack").
  const BOX_BASE = '/site/img/booster-box/box-no-mythic-v1.webp';
  const isBoxArt = img => img.dataset.cbBoxOrig != null || /(pack-|latch-pack-)booster-box(-side)?\.webp/.test(img.currentSrc || img.src);
  // { src, layer, full } blob URLs for the current Mythic. Until it's known, or when the pool has none, the picture file's
  // own Mythic (Generations, pack-3 layer) shows: full null = keep the file.
  const MYTHIC_FALLBACK = { src: null, layer: FX_DIR + 'pack-3-' + FX_V + '.webp', full: null };
  let mythicNow = MYTHIC_FALLBACK;
  const fxDone = new WeakSet();
  let fxFiles = null;
  const fxLoad = () => fxFiles || (fxFiles = Promise.all(['box', 0, 1, 2, 4, 5].map(n => new Promise((ok, no) => {
    const im = new Image(); im.onload = () => ok(im.src); im.onerror = no; im.src = FX_DIR + (n === 'box' ? 'box' : 'pack-' + n) + '-' + FX_V + '.webp';
  }))));
  // Shelf tile (.cb-shelf-wrapper) and the pack page picture (.cb-pack-portrait inside .cb-detail-stage; Trevor, Dec 9 2026:
  // "on the product page the hover animation needs to work there too").
  const fxHost = img => img.closest('.cb-shelf-wrapper') || (img.classList.contains('cb-pack-portrait') && img.closest('.cb-detail-stage'));
  function boxFx(img) {
    const host = fxHost(img);
    const mad = isMadArt(img);
    if (!host || fxDone.has(host) || !(mad || isBoxArt(img))) return;
    fxDone.add(host);
    (mad ? madLoad() : fxLoad()).then(([boxSrc, ...files]) => {
      const packs = { 0: files[0], 1: files[1], 2: files[2], 4: files[3], 5: files[4] };
      const fx = document.createElement('span');
      fx.className = 'cb-boxfx'; fx.setAttribute('aria-hidden', 'true');
      if (mad) fx.style.setProperty('--fx-pivot', MAD_PIVOT);
      fx.innerHTML = '<b class="cb-boxfx-box" style="background-image:url(' + boxSrc + ')"></b>' + (mad ?
        MAD_ORDER.map(slot => '<b class="cb-boxfx-pack" style="--s:' + (slot - 2) + ';background-image:url(' + files[slot] + ')"></b>').join('') :
        FX_PACKS.map(slot => '<b class="cb-boxfx-pack" style="--s:' + (slot - (FX_N - 1) / 2) + ';background-image:url(' + packs[slot] + ')"></b>').join('') +
        '<b class="cb-boxfx-pack cb-boxfx-mythic" style="--s:' + (FX_MYTHIC_SLOT - (FX_N - 1) / 2) + ';background-image:url(' + mythicNow.layer + ')"></b>');
      const fit = () => { // the picture's full 842x1520 frame as drawn (contain, or cover when the box picture is cropped to fill)
        const r = img.getBoundingClientRect(), h0 = host.getBoundingClientRect(), W = img.offsetWidth, H = img.offsetHeight;
        if (!W || !H) return false;
        const sx = r.width / W || 1, cs = getComputedStyle(img), cover = cs.objectFit === 'cover';
        const k = (cover ? Math.max : Math.min)(W / 842, H / 1520), w = 842 * k, h = 1520 * k;
        const [px, py] = cs.objectPosition.split(' ').map(v => v.endsWith('%') ? parseFloat(v) / 100 : 0.5);
        const left = (r.left - h0.left) / sx + (W - w) * px, top = (r.top - h0.top) / sx + (H - h) * py;
        Object.assign(fx.style, { left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px' });
        // Only hide the plain picture once the layers have a real size, so the box never blinks out on a reload (Dec 12 2026).
        host.classList.add('has-boxfx');
        return true;
      };
      host.append(fx);
      // Speed pass (Dec 14 2026): the observer's first report fits it right after the browser's own layout (no forced layout).
      if (window.ResizeObserver) new ResizeObserver(() => fit()).observe(img); else fit();
    }).catch(() => {});
  }
  // Monday Madness box (Dec 27 2026): the same hover with its own five layers (scripts/site/box3d/product-compose-mix.py meta.json).
  const MAD_DIR = '/site/img/madness-box/hover/', MAD_V = 'v2', MAD_ORDER = [0, 4, 1, 3, 2], MAD_PIVOT = '49.51% 64.99%';
  const isMadArt = img => /(pack-|latch-pack-)madness-box(-side)?\.webp/.test(img.currentSrc || img.src);
  let madFiles = null;
  const madLoad = () => madFiles || (madFiles = Promise.all(['box', 0, 1, 2, 3, 4].map(n => new Promise((ok, no) => {
    const im = new Image(); im.onload = () => ok(im.src); im.onerror = no; im.src = MAD_DIR + (n === 'box' ? 'box' : 'pack-' + n) + '-' + MAD_V + '.webp';
  }))));
  document.addEventListener('load', e => { if (e.target instanceof HTMLImageElement) boxFx(e.target); }, true);
  const fxScan = () => document.querySelectorAll('.cb-shelf-wrapper img, img.cb-pack-portrait').forEach(im => { if (im.complete && im.naturalWidth) boxFx(im); });
  new MutationObserver(fxScan).observe(document.documentElement, { childList: true, subtree: true });
  fxScan();
  const fxCss = document.createElement('style');
  // Layers are <b>, not <i>: the storefront's '.cb-shelf-wrapper i' shine (a clipped rectangle with a light sweep on hover)
  // matched <i> layers and read as a rectangle flash (Trevor, Dec 9 2026).
  // On hover the fan opens wider around its pivot and lifts out of the box. Motion only: no light, flash or brightness change
  // (Trevor, Dec 9 2:23 PM).
  const on = ':is(.cb-pack-tile:hover,.cb-pack-tile:focus-within,.cb-detail-stage:hover,.cb-feature-box:hover,.cb-feature-box:focus-within)';
  fxCss.textContent =
    '#cardbit-store :is(.cb-shelf-wrapper,.cb-detail-stage).has-boxfx{position:relative}' +
    '#cardbit-store .cb-shelf-wrapper.has-boxfx>img,#cardbit-store .cb-detail-stage.has-boxfx>img.cb-pack-portrait{opacity:0}' +
    '.cb-boxfx{position:absolute;pointer-events:none;z-index:1}' +
    '.cb-detail-stage>.cb-boxfx{filter:drop-shadow(8px 13px 9px #02040b99)}' +
    '.cb-boxfx>b{position:absolute;inset:0;display:block;background:center/contain no-repeat;transition:transform .55s cubic-bezier(.2,.8,.2,1)}' +
    '.cb-boxfx-pack{transform-origin:var(--fx-pivot,' + FX_PIVOT + ');transition-delay:calc((2.5 - max(var(--s),calc(var(--s) * -1))) * 30ms)!important}' +
    on + ' .cb-boxfx-pack{transform:translateY(-4.5%) rotate(calc(var(--s) * 5deg))}' +
    // the shelf niche clips its edges, so the fan opens a little less there
    ':is(.cb-pack-tile:hover,.cb-pack-tile:focus-within) .cb-shelf-wrapper .cb-boxfx-pack{transform:translateY(-4%) rotate(calc(var(--s) * 3deg))}' +
    '@media (prefers-reduced-motion:reduce){.cb-boxfx>b{transition:none}' + on + ' .cb-boxfx-pack{transform:none}}';
  (document.head || document.documentElement).append(fxCss);


  // Current Mythic on the Booster Mystery Box picture (Trevor, Dec 12 2026: "swap the current mythic into the product image,
  // and have that done whenever the mythic changes"). The box picture files show the box and its five lower-tier packs with
  // the front Mythic slot empty; the Mythic pack in the box's pool right now (store state, tier Mythic) is trimmed from its
  // product picture and drawn into that slot the way scripts/site/box3d/product-compose-fan.py drew Generations: tilted
  // 6.5 degrees, neon pink rarity glow and rim, soft shadow. Every box picture (shelf tile, featured banner, pack page) and
  // the hover fan use it, and it's redrawn when a new Mythic is pooled. No Mythic in the pool = the slot stays empty.
  // Slot geometry in the 842x1520 picture frame, measured from the v3 Generations layer (pack-3-v3.webp, 600 px wide).
  const MY = { cx: 466.35, cy: 535.0, h: 326.6, rot: 6.5, k: 0.3313 }; // k = compose scale (1 compose px = k frame px)
  const MY_PINK = '#ff2bd6', MY_RIM = '#ff67ff';
  // Blur by shrinking and growing in halves (canvas filter blur isn't in every Safari; Safari shadowBlur made hard rectangles).
  function softened(src, sigma) {
    let c = src, steps = Math.max(1, Math.round(Math.log2(Math.max(2, sigma * 1.2))));
    const shrink = [];
    for (let i = 0; i < steps; i++) {
      const n = document.createElement('canvas'); n.width = Math.max(1, Math.round(c.width / 2)); n.height = Math.max(1, Math.round(c.height / 2));
      const g = n.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, n.width, n.height);
      shrink.push(c); c = n;
    }
    for (let i = shrink.length - 1; i >= 0; i--) {
      const n = document.createElement('canvas'); n.width = shrink[i].width; n.height = shrink[i].height;
      const g = n.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, n.width, n.height);
      c = n;
    }
    return c;
  }
  // A colored copy of the pack's silhouette, `grow` px bigger on every side, on a canvas with `pad` px around it.
  function silhouette(pk, w, h, pad, color, grow = 0) {
    const c = document.createElement('canvas'); c.width = Math.ceil(w + pad * 2); c.height = Math.ceil(h + pad * 2);
    const g = c.getContext('2d');
    g.drawImage(pk, pad - grow, pad - grow, w + grow * 2, h + grow * 2);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
    return c;
  }
  // The Mythic layer: an 842x1520 transparent canvas with only the tilted, glowing Mythic pack in its slot.
  function mythicLayer(pk) {
    const h = MY.h, w = h * pk.width / pk.height, k = MY.k, pad = Math.ceil(70 * k * 3);
    const tile = document.createElement('canvas'); tile.width = Math.ceil(w + pad * 2); tile.height = Math.ceil(h + pad * 2);
    const t = tile.getContext('2d');
    // rarity glow: a wide soft halo and a tighter bright one (compose: blur 55 and 18 at 75% / 90%, boosted 1.4x)
    for (const [sigma, op] of [[55 * k, 1], [18 * k, 1]]) {
      const halo = softened(silhouette(pk, w, h, pad, MY_PINK, 4 * k), sigma);
      t.globalAlpha = op; t.drawImage(halo, 0, 0, tile.width, tile.height);
      t.drawImage(halo, 0, 0, tile.width, tile.height);
    }
    t.globalAlpha = 1;
    t.drawImage(silhouette(pk, w, h, pad, MY_RIM, 3 * k), 0, 0); // lighter pink rim
    t.imageSmoothingQuality = 'high'; t.drawImage(pk, pad, pad, w, h);
    const out = document.createElement('canvas'); out.width = 842; out.height = 1520;
    const o = out.getContext('2d'), a = MY.rot * Math.PI / 180;
    // soft drop shadow (compose: 45% black, offset 16,26, blur 20)
    const sh = softened(silhouette(pk, w, h, pad, 'rgba(0,0,0,.45)'), 20 * k);
    o.save(); o.translate(MY.cx + 16 * k, MY.cy + 26 * k); o.rotate(a); o.drawImage(sh, -tile.width / 2, -tile.height / 2, tile.width, tile.height); o.restore();
    o.save(); o.translate(MY.cx, MY.cy); o.rotate(a); o.drawImage(tile, -tile.width / 2, -tile.height / 2); o.restore();
    return out;
  }
  const loadPlain = url => new Promise(res => { const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => res(null); im.src = url; });
  const blobOf = c => new Promise(res => c.toBlob(b => res(b ? URL.createObjectURL(b) : ''), 'image/webp', .92));
  const mythicCache = new Map(); // product picture -> Promise<{ src, layer, full } | null>
  function mythicArt(src) {
    if (!mythicCache.has(src)) mythicCache.set(src, (async () => {
      try {
        const [packUrl, base] = await Promise.all([framedUrl(src, 'trim'), loadPlain(BOX_BASE)]);
        const pk = packUrl && await loadPlain(packUrl);
        if (!pk || !base) return null;
        const layer = mythicLayer(pk);
        const full = document.createElement('canvas'); full.width = 842; full.height = 1520;
        const f = full.getContext('2d'); f.drawImage(base, 0, 0, 842, 1520); f.drawImage(layer, 0, 0);
        const [layerUrl, fullUrl] = await Promise.all([blobOf(layer), blobOf(full)]);
        return layerUrl && fullUrl ? { src, layer: layerUrl, full: fullUrl } : null;
      } catch { return null; }
    })());
    return mythicCache.get(src);
  }
  // The Booster Mystery Box's Mythic right now, from the storefront's state (the same pool the pack page lists).
  function currentMythic() {
    let st = null;
    try { st = window.CardbitStoreContext?.state?.() || null; } catch { /* storefront not mounted */ }
    if (!st || !Array.isArray(st.packs)) return undefined; // unknown yet
    const pack = st.packs.find(p => p.id === 'booster-box') || st.packs.find(p => p.boosterOnly && p.style === 'box');
    if (!pack) return undefined;
    const c = (pack.cards || []).find(x => x.tier === 'Mythic' && x.image);
    return c ? c.image : null;
  }
  function paintMythic() {
    document.querySelectorAll('.cb-boxfx-mythic').forEach(b => { b.style.backgroundImage = 'url(' + mythicNow.layer + ')'; b.style.display = ''; });
    document.querySelectorAll('img').forEach(img => {
      if (!isBoxArt(img)) return;
      if (img.dataset.cbBoxOrig == null) img.dataset.cbBoxOrig = img.getAttribute('src') || '';
      const want = mythicNow.full || img.dataset.cbBoxOrig;
      if (img.getAttribute('src') === want) return;
      if (mythicNow.full) { img.dataset.cbBoxSrcset = img.dataset.cbBoxSrcset ?? (img.getAttribute('srcset') || ''); img.removeAttribute('srcset'); }
      else if (img.dataset.cbBoxSrcset) img.setAttribute('srcset', img.dataset.cbBoxSrcset);
      img.src = want;
    });
  }
  let mythicWant = null, mythicTimer = 0;
  async function syncMythic() {
    const src = currentMythic();
    if (src === undefined) return; // no storefront state on this page (yet)
    if (src === mythicWant && (!src || mythicNow?.src === src)) { paintMythic(); return; }
    mythicWant = src;
    const art = src ? await mythicArt(src) : null;
    if (mythicWant !== src) return; // a newer Mythic arrived meanwhile
    mythicNow = art || MYTHIC_FALLBACK;
    paintMythic();
  }
  const queueMythic = () => { clearTimeout(mythicTimer); mythicTimer = setTimeout(syncMythic, 60); };
  window.addEventListener('cardbit:storefront-rendered', queueMythic);
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.tagName === 'IMG' ? isBoxArt(n) : n.querySelector?.('img[src*="booster-box"]'))) return queueMythic(); })
    .observe(document.documentElement, { childList: true, subtree: true });
  queueMythic();

  window.CardbitSealed = Object.freeze({ frame, isTall, isBox });
})();
