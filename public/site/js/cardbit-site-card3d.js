// Card pictures in 3D (Trevor, Dec 3 2026). Every big card picture (Card Shop single, card page, My Vault copy, Inspect
// Card, Card Details) tilts slowly on its own; on hover, or a finger drag on phones, the card follows the pointer in 3D.
// Only holofoil printings get the holo sheen (the viewer carries data-printing). Also sizes the picture to its box from
// the front scan's own shape, so Show Back is exactly the size of the front.
// Reduced motion: no tilt or idle movement; a holofoil card keeps a still, faint sheen. Display only: no requests.
(function () {
  'use strict';
  if (window.CardbitCard3d) return;
  const RM = window.matchMedia('(prefers-reduced-motion: reduce)');
  const views = new Set();
  const isHolo = p => /holo|foil/i.test(p || '');
  let frame = 0;

  function faceOf(view) { return view.querySelector('.cb-inspect-front .cb-scan-face, .cb-unverified .cb-scan-face'); }
  function frontImg(view) { return view.querySelector('.cb-inspect-front img, .cb-unverified .cb-scan-face img'); }

  // The picture's shape comes from the front scan (cards, slabs and odd crops alike); the back uses the same box.
  function measure(view) {
    const img = frontImg(view);
    if (!img) return;
    const apply = () => {
      if (!img.naturalWidth || !img.naturalHeight) return;
      const ar = img.naturalWidth / img.naturalHeight;
      if (ar > .4 && ar < 1.2) view.style.setProperty('--c3-ar', ar.toFixed(4));
    };
    if (img.complete) apply(); else img.addEventListener('load', apply, { once: true });
  }

  function setup(view) {
    if (view.__c3 || !view.isConnected) return;
    const target = view.querySelector('.cb-inspect-perspective') || view.querySelector('.cb-unverified .cb-scan-hit');
    const face = faceOf(view);
    if (!target || !face) return;
    // Slabs (Trevor, Dec 8 2026): no holo bands or glare on a graded slab's render, only the tilt.
    const slab = !!view.querySelector('.cb-scan-hit[data-slab]');
    const holo = !slab && isHolo(view.dataset.printing);
    const s = view.__c3 = { view, target, holo, rx: 0, ry: 0, tx: 0, ty: 0, i: holo ? .35 : 0, ti: .35, pointer: null, key: null, seen: true, phase: Math.random() * 10 };
    view.classList.add('c3-on');
    if (holo) view.classList.add('c3-holo-on');
    if (!slab && !face.querySelector('.c3-glare')) {
      face.insertAdjacentHTML('beforeend', (holo ? '<span class="c3-holo" aria-hidden="true"></span>' : '') + '<span class="c3-glare" aria-hidden="true"></span>');
    }
    measure(view);
    // Keyboard: focus the card, arrow keys tilt it, Escape or leaving straightens it.
    target.tabIndex = 0;
    target.setAttribute('role', 'img');
    const alt = frontImg(view)?.alt || 'Card';
    target.setAttribute('aria-label', alt + '. Use the arrow keys to tilt the card.');
    const local = e => {
      const r = target.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
    };
    target.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' && !s.touch) return;
      s.pointer = local(e); kick();
    });
    target.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') { s.pointer = local(e); kick(); } });
    target.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') { s.pointer = null; kick(); } });
    target.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' || RM.matches) return;
      s.touch = e.pointerId;
      try { target.setPointerCapture(e.pointerId); } catch (_) { /* gone */ }
      s.pointer = local(e); kick();
    });
    const lift = e => { if (s.touch === e.pointerId) { s.touch = null; s.pointer = null; kick(); } };
    target.addEventListener('pointerup', lift);
    target.addEventListener('pointercancel', lift);
    target.addEventListener('keydown', e => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (e.key === 'Escape' && s.key) { s.key = null; kick(); return; }
      if (!step) return;
      e.preventDefault();
      const k = s.key || { x: .5, y: .5 };
      s.key = { x: Math.min(1, Math.max(0, k.x + step[0] * .25)), y: Math.min(1, Math.max(0, k.y + step[1] * .25)) };
      kick();
    });
    target.addEventListener('blur', () => { s.key = null; kick(); });
    if (io) io.observe(view);
    views.add(s);
    paintOne(s, performance.now(), true);
    kick();
  }

  const io = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const en of entries) if (en.target.__c3) en.target.__c3.seen = en.isIntersecting;
    kick();
  }, { rootMargin: '80px' }) : null;

  function paintOne(s, now, force) {
    const still = RM.matches;
    const aim = s.pointer || s.key;
    if (still) { s.tx = 0; s.ty = 0; s.ti = .3; }
    else if (aim) { s.tx = (.5 - aim.y) * 22; s.ty = (aim.x - .5) * 30; s.ti = 1; }
    else {
      // Idle: a slow, small figure-eight sway.
      const t = now / 1000 + s.phase;
      s.tx = Math.sin(t * 2 * Math.PI / 5.2) * 3.2;
      s.ty = Math.sin(t * 2 * Math.PI / 7.4) * 5.5;
      s.ti = .4;
    }
    const ease = still || force ? 1 : aim ? .2 : .06;
    s.rx += (s.tx - s.rx) * ease;
    s.ry += (s.ty - s.ry) * ease;
    s.i += (s.ti - s.i) * (still || force ? 1 : .12);
    const st = s.target.style, vs = s.view.style;
    if (still) { st.removeProperty('--c3-rx'); st.removeProperty('--c3-ry'); }
    else { st.setProperty('--c3-rx', s.rx.toFixed(2) + 'deg'); st.setProperty('--c3-ry', s.ry.toFixed(2) + 'deg'); }
    // Light follows the tilt: glare toward the raised corner, holo bands slide across the foil.
    const nx = s.ry / 15, ny = -s.rx / 11; // about -1..1
    vs.setProperty('--c3-gx', (50 + nx * 42).toFixed(1) + '%');
    vs.setProperty('--c3-gy', (50 + ny * 42).toFixed(1) + '%');
    vs.setProperty('--c3-px', (50 + nx * 38).toFixed(1) + '%');
    vs.setProperty('--c3-py', (50 + ny * 38).toFixed(1) + '%');
    vs.setProperty('--c3-i', s.i.toFixed(3));
    s.view.toggleAttribute('data-c3-active', !!aim && !still);
  }

  function tick(now) {
    frame = 0;
    let more = false;
    for (const s of views) {
      if (!s.view.isConnected) { views.delete(s); if (io) io.unobserve(s.view); continue; }
      if (!s.seen || document.hidden) continue;
      paintOne(s, now, false);
      if (!RM.matches) more = true;
    }
    if (more) frame = requestAnimationFrame(tick);
  }
  function kick() { if (!frame) frame = requestAnimationFrame(tick); }

  function scan(root) {
    if (root.nodeType !== 1) return;
    if (root.matches('.cb-card-view')) setup(root);
    root.querySelectorAll?.('.cb-card-view').forEach(setup);
  }
  function start() {
    scan(document.body);
    new MutationObserver(muts => {
      for (const m of muts) for (const n of m.addedNodes) scan(n);
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('visibilitychange', kick);
    if (RM.addEventListener) RM.addEventListener('change', () => { for (const s of views) paintOne(s, performance.now(), true); kick(); });
  }
  window.CardbitCard3d = { refresh: () => scan(document.body) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
