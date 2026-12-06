/* Cardbit site: Holiday Mystery Box gift-box opening (Trevor, Dec 6 2026).
   Wraps window.CardbitOpening.mount. For a pack with style "box" it first plays a short gift-box intro (the box drops
   in, wobbles, the ribbon slips off and the lid lifts with a glow in the best item's tier color), then hands the SAME
   stored cards to the normal reveal player. It never asks the server for anything, so Skip, replay and refresh can't
   change or add an award. Tap the box or press Skip to jump straight to the reveal. Reduced motion: no intro.
   Every other pack plays exactly as before. */
(() => {
  'use strict';
  const base = window.CardbitOpening;
  if (!base?.mount) return;
  const TIERS = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];
  const FALLBACK = { Common: '#f4f7ff', Uncommon: '#62e987', Rare: '#538fff', Epic: '#b47aff', Legendary: '#ff9b3c' };
  const tierColor = t => { const c = window.CardbitLatchScene?.tiers?.[t]?.color; return /^#[0-9a-f]{6}$/i.test(c || '') ? c : FALLBACK[t] || '#f4f7ff'; };
  const best = cards => (cards || []).reduce((b, c) => TIERS.indexOf(c?.tier) > TIERS.indexOf(b) ? c.tier : b, 'Common');
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isBox = o => o?.edition?.style === 'box' && !o.sample;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

  function mount(host, options = {}) {
    if (!isBox(options) || still()) return base.mount(host, options);
    let inner = null, done = false, timers = [];
    const glow = tierColor(best(options.cards));
    const intro = document.createElement('div');
    intro.className = 'cb-giftbox';
    intro.style.setProperty('--gb-glow', glow);
    intro.setAttribute('role', 'button');
    intro.setAttribute('tabindex', '0');
    intro.setAttribute('aria-label', 'Open the ' + (options.edition?.name || 'Mystery Box'));
    intro.innerHTML =
      '<div class="cb-giftbox-stage">' +
        '<div class="cb-giftbox-rays" aria-hidden="true"></div>' +
        '<div class="cb-giftbox-box" aria-hidden="true">' +
          '<div class="cb-giftbox-lid"><span class="cb-giftbox-bow"></span></div>' +
          '<div class="cb-giftbox-body"><span class="cb-giftbox-ribbon"></span></div>' +
        '</div>' +
        '<div class="cb-giftbox-sparks" aria-hidden="true">' + '<i></i>'.repeat(14) + '</div>' +
      '</div>' +
      '<p class="cb-giftbox-hint">' + esc(options.edition?.name || 'Holiday Mystery Box') + ' · Tap To Open</p>' +
      '<button type="button" class="cb-giftbox-skip">Skip</button>';
    host.appendChild(intro);
    const at = (ms, fn) => timers.push(setTimeout(fn, ms));
    function reveal() {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout); timers = [];
      intro.remove();
      inner = base.mount(host, options);
    }
    function open() {
      if (intro.classList.contains('is-open') || done) return;
      intro.classList.add('is-open');
      at(1100, reveal);
    }
    intro.addEventListener('click', e => { if (e.target.closest('.cb-giftbox-skip')) reveal(); else open(); });
    intro.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } else if (e.key === 'Escape') reveal(); });
    // Opens by itself after the wobble if nobody taps.
    at(1900, open);
    requestAnimationFrame(() => intro.classList.add('is-in'));
    return {
      destroy() { timers.forEach(clearTimeout); timers = []; done = true; intro.remove(); inner?.destroy?.(); },
      get signal() { return inner?.signal; },
      abort() { inner?.abort?.(); },
    };
  }

  window.CardbitOpening = Object.freeze({ ...base, mount(host, options) { try { return mount(host, options); } catch (e) { console.error(e); return base.mount(host, options); } } });
})();
