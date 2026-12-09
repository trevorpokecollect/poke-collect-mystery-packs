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
  const CARD = '.cb-scan-face,.cb-mini-scan,.cb-card-image,.cbd-face,.cbd-slot,.cbd-pull,.cbx-hit,.cbx-spot,.cb-chat-pull,[data-card-image],.cc-vault-grid a,.cb-card-tile,.cb-feed-card';
  const TCG = /^https:\/\/(product-images|tcgplayer-cdn)\.tcgplayer\.com\//;
  const readable = src => TCG.test(src) ? '/api/card-image?u=' + encodeURIComponent(src) : src;
  const isTall = (w, h) => w > 0 && h > 0 && w / h < TALL;

  // Clear the near-white background that touches the picture's edge (flood fill), then trim and frame the pack.
  function frame(im) {
    const w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
    if (!isTall(w, h)) return null;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
    const id = g.getImageData(0, 0, w, h), d = id.data, seen = new Uint8Array(w * h), stack = [];
    const white = i => d[i * 4] > 232 && d[i * 4 + 1] > 232 && d[i * 4 + 2] > 232;
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    while (stack.length) {
      const i = stack.pop();
      if (seen[i] || !white(i)) continue;
      seen[i] = 1; d[i * 4 + 3] = 0;
      const x = i % w;
      if (x > 0) stack.push(i - 1); if (x < w - 1) stack.push(i + 1);
      if (i >= w) stack.push(i - w); if (i < w * (h - 1)) stack.push(i + w);
    }
    // soften the cut: pixels next to a cleared one get half alpha
    for (let i = 0; i < w * h; i++) if (!seen[i] && ((i % w && seen[i - 1]) || (i % w < w - 1 && seen[i + 1]) || seen[i - w] || seen[i + w])) d[i * 4 + 3] = 150;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < x0 || (x1 - x0) * (y1 - y0) < w * h * .25) return null; // nothing sensible left: keep the original
    g.putImageData(id, 0, 0);
    const pw = x1 - x0 + 1, ph = y1 - y0 + 1;
    const H = Math.min(1200, Math.round(ph / FILL)), W = Math.round(H * CARD_AR);
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const k = Math.min((H * FILL) / ph, (W * .96) / pw), dw = pw * k, dh = ph * k;
    const o = out.getContext('2d'); o.imageSmoothingQuality = 'high';
    o.drawImage(c, x0, y0, pw, ph, (W - dw) / 2, (H - dh) / 2, dw, dh);
    return out;
  }

  function framedUrl(src) {
    if (!cache.has(src)) cache.set(src, new Promise(res => {
      const im = new Image();
      im.crossOrigin = 'anonymous'; im.decoding = 'async';
      im.onload = () => {
        try {
          const c = frame(im);
          if (!c) return res('');
          c.toBlob(b => res(b ? URL.createObjectURL(b) : ''), 'image/webp', .92);
        } catch { res(''); } // host without CORS
      };
      im.onerror = () => res('');
      im.src = readable(src);
    }));
    return cache.get(src);
  }

  async function fix(img) {
    if (done.has(img) || img.dataset.cbSealed) return;
    if (!isTall(img.naturalWidth, img.naturalHeight) || !img.closest(CARD)) return;
    const src = img.currentSrc || img.src;
    if (!TCG.test(src) && !/\/api\/card-image\?/.test(src)) return; // only product pictures, never site art
    done.add(img);
    const url = await framedUrl(src);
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

  window.CardbitSealed = Object.freeze({ frame, isTall });
})();
