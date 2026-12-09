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
  function frame(im, mode) {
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

  function framedUrl(src, mode) {
    const key = (mode || 'card') + '|' + src;
    if (!cache.has(key)) cache.set(key, new Promise(res => {
      const im = new Image();
      im.crossOrigin = 'anonymous'; im.decoding = 'async';
      im.onload = () => {
        try {
          const c = frame(im, mode);
          if (!c) return res('');
          c.toBlob(b => res(b ? URL.createObjectURL(b) : ''), 'image/webp', .95);
        } catch { res(''); } // host without CORS
      };
      im.onerror = () => res('');
      im.src = readable(src);
    }));
    return cache.get(key);
  }

  async function fix(img) {
    if (done.has(img) || img.dataset.cbSealed) return;
    if (!isTall(img.naturalWidth, img.naturalHeight)) return; // any tall TCGplayer product picture (Top Chases, pools, Vault, opening, chat)
    const src = img.currentSrc || img.src;
    if (!TCG.test(src) && !/\/api\/card-image\?/.test(src)) return; // only product pictures, never site art
    done.add(img);
    const url = await framedUrl(src, img.closest('.cb-sealed-view') ? 'trim' : 'card');
    if (!img.isConnected || !url) return;
    img.dataset.cbSealed = 'framed';
    img.removeAttribute('srcset');
    img.src = url;
    img.classList.add('cb-sealed-framed');
  }

  const style = document.createElement('style');
  style.textContent = 'img.cb-sealed-framed{object-fit:contain!important;background:none!important}';
  (document.head || document.documentElement).append(style);
  const check = img => { if (img.complete && img.naturalWidth) fix(img); };
  document.addEventListener('load', e => { if (e.target instanceof HTMLImageElement) check(e.target); }, true);
  const scan = () => document.querySelectorAll('img').forEach(check);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan, { once: true });
  else scan();
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) { if (n.nodeType !== 1) continue; if (n.tagName === 'IMG') check(n); else n.querySelectorAll?.('img').forEach(check); } })
    .observe(document.documentElement, { childList: true, subtree: true });
  new MutationObserver(ms => { for (const m of ms) { const img = m.target; if (img.src.startsWith('blob:')) continue; delete img.dataset.cbSealed; img.classList.remove('cb-sealed-framed'); done.delete(img); } })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['src'], subtree: true });

  // Booster Mystery Box hover (Trevor, Dec 9 2026: "some sort of effect on hover for the mystery box"). On a shelf tile the box
  // picture is redrawn as layers (the box and each of its 5 packs, same framing as the picture); on hover the packs rise out of
  // the box and fan out while the box glows brighter. Reduced Motion: glow only. The picture stays until every layer has loaded.
  const FX_DIR = '/site/img/booster-box/hover/', FX_V = 'v1';
  // draw order back to front, with each pack's slot (0 = far left) and its bottom-center pivot (% of the 842x1520 frame)
  const FX_PACKS = [[0, 19.42, 49.06], [4, 79.32, 49.06], [1, 34.37, 45.68], [3, 64.31, 45.68], [2, 49.33, 43.68]];
  const fxDone = new WeakSet();
  let fxFiles = null;
  const fxLoad = () => fxFiles || (fxFiles = Promise.all(['box', 0, 1, 2, 3, 4].map(n => new Promise((ok, no) => {
    const im = new Image(); im.onload = () => ok(im.src); im.onerror = no; im.src = FX_DIR + (n === 'box' ? 'box' : 'pack-' + n) + '-' + FX_V + '.webp';
  }))));
  function boxFx(img) {
    const wrap = img.closest('.cb-shelf-wrapper');
    if (!wrap || fxDone.has(wrap) || !/booster-box(-side)?\.webp/.test(img.currentSrc || img.src)) return;
    fxDone.add(wrap);
    fxLoad().then(([boxSrc, ...packs]) => {
      const fx = document.createElement('span');
      fx.className = 'cb-boxfx'; fx.setAttribute('aria-hidden', 'true');
      fx.innerHTML = '<i class="cb-boxfx-glow"></i><i class="cb-boxfx-box" style="background-image:url(' + boxSrc + ')"></i>' +
        FX_PACKS.map(([slot, x, y]) => '<i class="cb-boxfx-pack" style="--s:' + (slot - 2) + ';transform-origin:' + x + '% ' + y + '%;background-image:url(' + packs[slot] + ')"></i>').join('');
      const fit = () => { // the picture's drawn area (object-fit: contain) inside the wrapper
        const W = img.clientWidth, H = img.clientHeight, k = Math.min(W / 842, H / 1520), w = 842 * k, h = 1520 * k;
        Object.assign(fx.style, { left: img.offsetLeft + (W - w) / 2 + 'px', top: img.offsetTop + (H - h) / 2 + 'px', width: w + 'px', height: h + 'px' });
      };
      wrap.append(fx); fit();
      if (window.ResizeObserver) new ResizeObserver(fit).observe(img);
      wrap.classList.add('has-boxfx');
    }).catch(() => {});
  }
  document.addEventListener('load', e => { if (e.target instanceof HTMLImageElement) boxFx(e.target); }, true);
  const fxScan = () => document.querySelectorAll('.cb-shelf-wrapper img').forEach(im => { if (im.complete && im.naturalWidth) boxFx(im); });
  new MutationObserver(fxScan).observe(document.documentElement, { childList: true, subtree: true });
  fxScan();
  const fxCss = document.createElement('style');
  fxCss.textContent =
    '#cardbit-store .cb-shelf-wrapper.has-boxfx{position:relative}' +
    '#cardbit-store .cb-shelf-wrapper.has-boxfx>img{opacity:0}' +
    '.cb-boxfx{position:absolute;pointer-events:none;z-index:1}' +
    '.cb-boxfx>i{position:absolute;inset:0;background:center/contain no-repeat;transition:transform .45s cubic-bezier(.2,.9,.25,1.15),filter .35s ease,opacity .35s ease}' +
    '.cb-boxfx-glow{inset:30% 6% 8%!important;border-radius:22%;background:radial-gradient(closest-side,rgba(69,227,236,.55),transparent)!important;opacity:0;filter:blur(18px)}' +
    '.cb-boxfx-pack{transition-delay:calc((2 - max(var(--s),calc(var(--s) * -1))) * 30ms)!important}' +
    ':is(.cb-pack-tile:hover,.cb-pack-tile:focus-visible,.cb-pack-tile:focus-within) .cb-boxfx-pack{transform:translate(calc(var(--s) * 4%),-8%) rotate(calc(var(--s) * 8deg))}' +
    ':is(.cb-pack-tile:hover,.cb-pack-tile:focus-visible,.cb-pack-tile:focus-within) .cb-boxfx-box{transform:translateY(1.5%) scale(1.02);filter:brightness(1.12) drop-shadow(0 0 14px rgba(69,227,236,.55))}' +
    ':is(.cb-pack-tile:hover,.cb-pack-tile:focus-visible,.cb-pack-tile:focus-within) .cb-boxfx-glow{opacity:1}' +
    '@media (prefers-reduced-motion:reduce){.cb-boxfx>i{transition:filter .2s,opacity .2s}:is(.cb-pack-tile:hover,.cb-pack-tile:focus-visible,.cb-pack-tile:focus-within) :is(.cb-boxfx-pack,.cb-boxfx-box){transform:none}}';
  (document.head || document.documentElement).append(fxCss);

  window.CardbitSealed = Object.freeze({ frame, isTall });
})();
