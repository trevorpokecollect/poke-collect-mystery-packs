/* Cardbit: hold animated BitBot idles still while a pack opens (speed pass, Dec 4 2026).
   Each animated idle icon (public/site/img/idles/*.svg) repaints on the main thread every frame, and the pack opening
   (cardbit-site-decode.js, root section.cbd) lowers its own graphics quality when the page is busy. While an opening is
   on the page, idle icons outside it (header, phone bar, chat, Live Pulls) show their still picture from
   window.CardbitRewardIcons, and switch back to the chosen idle when the opening closes. Nothing else changes. */
(() => {
  if (window.CardbitCalm) return;
  const IDLE = /\/site\/img\/idles\/([a-z0-9-]+)-(?:aura|play|hype)\.svg/;
  let paused = false, timer = 0;
  const still = id => (window.CardbitRewardIcons && window.CardbitRewardIcons[id]) || null;
  const hold = () => {
    document.querySelectorAll('img[src*="/site/img/idles/"]').forEach(im => {
      if (im.closest('.cbd')) return;
      const src = im.getAttribute('src') || '', m = IDLE.exec(src), s = m && still(m[1]);
      if (!s) return;
      im.dataset.cbIdleSrc = src; im.dataset.cbStill = s; im.setAttribute('src', s);
    });
  };
  const release = () => {
    document.querySelectorAll('img[data-cb-idle-src]').forEach(im => {
      // Only put the idle back if nothing else changed the picture meanwhile.
      if (im.getAttribute('src') === im.dataset.cbStill) im.setAttribute('src', im.dataset.cbIdleSrc);
      delete im.dataset.cbIdleSrc; delete im.dataset.cbStill;
    });
  };
  const check = () => {
    timer = 0;
    const on = !!document.querySelector('section.cbd');
    if (on) hold(); else if (paused) release();
    paused = on;
  };
  const soon = () => { if (!timer) timer = setTimeout(check, 200); };
  const start = () => new MutationObserver(soon).observe(document.body, { childList: true, subtree: true });
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
  window.CardbitCalm = { check };
})();
