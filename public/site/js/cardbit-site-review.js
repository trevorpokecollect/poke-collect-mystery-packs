/*
 * Cardbit standalone site: Trustpilot review prompt + footer link + (later) Trustpilot widget. Trevor, Dec 2 2026.
 *
 * - Signed-in collectors get one small, dismissible card at two outcome-neutral moments, the same for everyone:
 *   a shipment marked delivered (within 14 days), and their 30th paid pack opening. Each shows once, at most one
 *   ask every 90 days. The server decides (/api/review-ask); this file only draws it.
 * - Rules: no reward for reviewing, no "how was it?" step first, and the same wording for everyone. Warm and upbeat is fine
 *   (Trevor, Dec 5 2026); never ask for a positive or 5-star review, and never word it as "if you're happy".
 * - Footer: a "Review Us On Trustpilot" link for every visitor (Help & Trust column).
 * - Widget: a Trustpilot Micro Review Count in the footer only when the server sends widget (TRUSTPILOT_WIDGET=on).
 * Styles: public/site/css/cardbit-site-review.css. Loaded with the app nav on every page that has the site header.
 */
(function () {
  'use strict';
  if (window.CardbitReview) return;
  window.CardbitReview = true;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STAR = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>';
  let data = null, card = null, busy = false;
  const used = new Set(); // asks already shown on this page

  function post(key, action) {
    return fetch('/api/review-ask', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, action }) }).catch(() => null);
  }

  // ---- footer link + widget ------------------------------------------------------------------------
  function footer() {
    if (!data) return;
    const col = [...document.querySelectorAll('.cb-footer .cb-foot-col')].find(c => /Help/.test(c.querySelector('.cb-foot-h')?.textContent || ''));
    if (col && !col.querySelector('.cbrv-foot')) {
      const a = document.createElement('a');
      a.className = 'cbrv-foot'; a.href = data.reviewUrl; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = 'Review Us On Trustpilot';
      a.setAttribute('aria-label', 'Review Us On Trustpilot (opens in a new tab)');
      col.append(a);
    }
    const end = document.querySelector('.cb-footer .cb-foot-end');
    if (data.widget && end && !end.querySelector('.cbrv-widget')) {
      const w = document.createElement('div');
      w.className = 'trustpilot-widget cbrv-widget';
      w.dataset.locale = 'en-US';
      w.dataset.templateId = '5419b6a8b0d04a076446a9ad'; // Micro Review Count
      w.dataset.businessunitId = data.widget.businessUnitId;
      w.dataset.styleHeight = '24px';
      w.dataset.styleWidth = '100%';
      w.dataset.theme = 'dark';
      w.innerHTML = '<a href="' + esc(data.profileUrl) + '" target="_blank" rel="noopener">Trustpilot</a>';
      end.prepend(w);
      const load = () => window.Trustpilot && window.Trustpilot.loadFromElement(w, true);
      if (window.Trustpilot) load();
      else if (!document.querySelector('script[data-cbrv-tp]')) {
        const s = document.createElement('script');
        s.src = 'https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js'; s.async = true; s.dataset.cbrvTp = '1';
        s.onload = load; document.head.append(s);
      }
    }
  }

  // ---- the ask -------------------------------------------------------------------------------------
  function copy(ask) {
    if (ask.reason === 'delivered')
      return { h: 'Your Cards Arrived!', p: "We'd love to hear how it went. A quick review on Trustpilot helps other collectors find Cardbit and means a lot to our small team." };
    return { h: ask.packs + ' Packs Opened!', p: 'Thanks for ripping ' + ask.packs + " packs with us! We'd love to hear about your Cardbit experience. A quick review on Trustpilot helps other collectors find us." };
  }
  function opening() {
    // Never cover a pack opening; wait for the results to settle.
    return /^\/open(\/|$)/.test(location.pathname);
  }
  function close(action) {
    if (!card) return;
    const key = card.dataset.key;
    card.remove(); card = null;
    if (action) post(key, action);
  }
  function show(ask) {
    if (card || !ask || used.has(ask.key) || opening()) return;
    used.add(ask.key);
    const c = copy(ask);
    card = document.createElement('div');
    card.className = 'cbrv-card'; card.dataset.key = ask.key;
    card.setAttribute('role', 'region'); card.setAttribute('aria-label', 'Review Cardbit');
    // Official Trustpilot logo + five official empty (0-star) stars, all one link to the review page. Empty on purpose:
    // filled 5 stars would read as our rating (Trustpilot brand rules: no static star-rating images, ratings must be accurate).
    const stars = '<a class="cbrv-tp" href="' + esc(ask.reviewUrl) + '" target="_blank" rel="noopener" data-cbrv-go aria-label="Rate Cardbit on Trustpilot (opens in a new tab)">' +
      '<img class="cbrv-tp-logo" src="/site/assets/trustpilot-logo-white.svg" alt="Trustpilot" width="92" height="23">' +
      '<span class="cbrv-tp-stars" aria-hidden="true">' + '<img src="/site/assets/email/tp-star-empty.png" alt="" width="24" height="24">'.repeat(5) + '</span></a>';
    card.innerHTML = '<span class="cbrv-star">' + STAR + '</span><div class="cbrv-text"><strong>' + esc(c.h) + '</strong><span>' + esc(c.p) + '</span>' + stars +
      '<div class="cbrv-actions"><a class="cbrv-btn" href="' + esc(ask.reviewUrl) + '" target="_blank" rel="noopener" data-cbrv-go>Write A Review</a>' +
      '<button type="button" class="cbrv-later" data-cbrv-later>Not Now</button></div></div>' +
      '<button type="button" class="cbrv-x" data-cbrv-later aria-label="Dismiss">×</button>';
    card.addEventListener('click', e => {
      if (e.target.closest('[data-cbrv-go]')) setTimeout(() => close('clicked'), 0);
      else if (e.target.closest('[data-cbrv-later]')) close('dismissed');
    });
    card.addEventListener('keydown', e => { if (e.key === 'Escape') close('dismissed'); });
    document.body.append(card);
    post(ask.key, 'shown'); // shown once uses it up, even if they just leave the page
  }

  async function load() {
    if (busy) return;
    busy = true;
    try {
      const r = await fetch('/api/review-ask', { credentials: 'same-origin', cache: 'no-store' });
      if (r.ok) data = await r.json();
    } catch (e) { /* offline */ }
    busy = false;
    if (!data) return;
    footer();
    if (data.ask) setTimeout(() => show(data.ask), 2500);
  }

  // The storefront routes without page loads: a waiting ask shows once they leave the opening page.
  setInterval(() => { if (data && data.ask) show(data.ask); }, 4000);

  // After a pack opening the 30th-pack ask may be due: check again once reveals stop for a while.
  let revealTimer = 0;
  document.addEventListener('cardbit:card-revealed', () => {
    clearTimeout(revealTimer);
    revealTimer = setTimeout(load, 12000);
  });
  // The footer is drawn by the storefront after load; add the link when it appears.
  let queued = false;
  new MutationObserver(() => {
    if (!data || queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; footer(); });
  }).observe(document.body || document.documentElement, { childList: true, subtree: true });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load); else load();
})();
