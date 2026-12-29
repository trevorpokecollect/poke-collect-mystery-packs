/* Pack Pass portrait frames and the Rewards page emote picker (site only).
   window.cardbitPass = { frames, framesSm } comes from the server (app/site/play/pass-icons.ts).
   - CardbitPass.frame(node, tier): puts the member's frame around an avatar element (any size).
   - CardbitPass.html(tier, small): frame <img> markup for code that builds HTML strings (chat, header).
   - CardbitPass.picker(root, data): the Emote Tray on the Rewards page (Dec 1 2026; was the emote-as-icon picker), followed by
     "My Opening Style" (card sleeve + reveal effect for the member's own openings; data.style from /api/rewards). */
(() => {
  if (window.CardbitPass) return;
  const cfg = window.cardbitPass || { frames: {}, framesSm: {} };
  const plan = () => window.cardbitPlan || { name: 'Pack Pass', short: 'Pass', path: '/pass' };
  const TIER_NAME = { plus: 'Plus', pro: 'Pro', ultimate: 'Ultimate' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const css = document.createElement('style');
  css.textContent = [
    // Frames: the ring image is 148.8% of the avatar and sits so the avatar fills its round hole (see
    // scripts/site/emotes/make-frames.mjs). Host pages style avatar <img>s (width:100%, border-radius,
    // box-shadow rings), so the frame's geometry is !important and the framed avatar is made round.
    '.cbpf-host{position:relative!important;overflow:visible!important;border-radius:50%!important;box-shadow:none!important;outline-offset:6px}',
    '.cbpf-host>:not(.cbpf-ring):not(.cbpf-sr){border-radius:50%!important}',
    // Big frames (Rewards hero, podium) get room for the ring and the tier plate below it, sized from the
    // avatar's own width (--cbpf-w, kept current by a ResizeObserver) so nothing overlaps the text beside it.
    '.cbpf-host.cbpf-sm{margin-inline:5px!important}',
    '.cbr .cbr-pod-avatar{--cbpf-w:86px}.cbr .is-1 .cbr-pod-avatar{--cbpf-w:104px}',
    '.cbpf-host.cbpf-lg{margin:calc(var(--cbpf-w,96px)*.2) calc(var(--cbpf-w,96px)*.25) calc(var(--cbpf-w,96px)*.3)!important}',
    'img.cbpf-ring{position:absolute!important;inset:auto!important;left:-24.4%!important;top:-19.8%!important;width:148.8%!important;height:148.8%!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;background:none!important;box-shadow:none!important;outline:0!important;filter:none!important;opacity:1!important;transform:none!important;object-fit:fill!important;pointer-events:none;z-index:2}',
    // Small (plate-less) frames: room for the ring so it never covers neighbours.
    '.cbpf-mini{position:relative;display:inline-grid;place-items:center;flex:none;margin:4px;line-height:0;vertical-align:middle}',
    '.cbpf-sr{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;clip:rect(0 0 0 0)!important;white-space:nowrap!important}',
    '.cbp-panel{margin-top:22px;padding:18px;border:1px solid #2b3d42;border-radius:16px;background:linear-gradient(160deg,#10262b,#0c1a1e)}',
    '.cbp-panel h3{margin:0;font:800 1.15rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif}',
    '.cbp-panel>p{margin:4px 0 14px;color:#a8b3c7}',
    '.cbp-chars{display:flex;gap:8px;overflow-x:auto;padding:4px 2px 10px;scrollbar-width:thin}',
    '.cbp-char{flex:none;display:grid;justify-items:center;gap:4px;width:74px;padding:6px 4px;border:1px solid transparent;border-radius:12px;background:none;color:#cfe0e2;font:600 .74rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;cursor:pointer}',
    '.cbp-char img{width:48px;height:48px;border-radius:50%;display:block}',
    '.cbp-char[aria-pressed="true"]{border-color:#2EE6F0;background:#0f3138;color:#fff}',
    '.cbp-char:focus-visible,.cbp-emote:focus-visible{outline:2px solid #2EE6F0;outline-offset:2px}',
    '.cbp-emotes{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}',
    '.cbp-emote{position:relative;display:grid;justify-items:center;gap:6px;padding:10px 6px;border:1px solid #2b3d42;border-radius:14px;background:#0b1719;color:#e8f4f3;font:700 .86rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;cursor:pointer}',
    '.cbp-emote img{width:84px;height:84px;border-radius:50%}',
    '.cbp-emote small{font:600 .7rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#a8b3c7}',
    '.cbp-emote.is-ult small{color:#FFC94D}',
    '.cbp-emote[aria-pressed="true"]{border-color:#2EE6F0;box-shadow:0 0 0 2px #2EE6F0 inset}',
    
    '.cbp-join{display:inline-flex;margin-top:14px}',
    '.cbp-panel h4{margin:16px 0 8px;font:800 .95rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#cfe0e2}',
    '.cbp-sleeves{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px}',
    '.cbp-sleeve{display:grid;justify-items:center;gap:5px;padding:8px 6px;border:1px solid #2b3d42;border-radius:14px;background:#0b1719;color:#e8f4f3;font:700 .8rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;cursor:pointer}',
    '.cbp-sleeve img{width:72px;aspect-ratio:600/837;border-radius:6px}',
    '.cbp-sleeve .cbp-none{width:72px;aspect-ratio:600/837;border-radius:6px;border:1px dashed #3a5257;display:grid;place-items:center;color:#a8b3c7;font-size:.7rem}',
    '.cbp-sleeve small{font:600 .68rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#a8b3c7}.cbp-sleeve.is-ult small{color:#FFC94D}',
    ':is(#cardbit-store,body) .cbp-panel button.cbp-sleeve[aria-pressed="true"],:is(#cardbit-store,body) .cbp-panel button.cbp-fx[aria-pressed="true"]{border-color:#2EE6F0;background:#0f3138;box-shadow:0 0 0 2px #2EE6F0 inset}',
    '.cbp-sleeve:disabled,.cbp-fx:disabled{cursor:not-allowed;opacity:.5}',
    '.cbp-fxs{display:flex;flex-wrap:wrap;gap:6px}',':is(#cardbit-store,body) .cbp-panel button.cbp-fx,:is(#cardbit-store,body) .cbp-panel button.cbp-sleeve{border:1px solid #2b3d42}',':is(#cardbit-store,body) .cbp-panel button.cbp-fx{padding:6px 11px;background:#0b1719}',':is(#cardbit-store,body) .cbp-panel button.cbp-sleeve{padding:8px 6px;background:#0b1719}',
    '.cbp-fx{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border:1px solid #2b3d42;border-radius:999px;background:#0b1719;color:#e8f4f3;font:600 .8rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;cursor:pointer}',
    '.cbp-fx img{width:22px;height:22px;border-radius:50%}',
    '.cbp-sleeve:focus-visible,.cbp-fx:focus-visible{outline:2px solid #2EE6F0;outline-offset:2px}',
    '.cbp-note{margin:8px 0 0;color:#a8b3c7;font-size:.85rem}.cbp-err{color:#ff8a8a}',
    '.cbp-char-art{position:relative;display:block}.cbp-char.is-locked img{filter:grayscale(.85) brightness(.55)}',
    '.cbp-char-lock{position:absolute;left:50%;bottom:-4px;transform:translateX(-50%);display:inline-flex;align-items:center;gap:2px;padding:2px 5px;border-radius:999px;background:#2a1e0e;color:#FFB65C;font:800 .62rem/1 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;font-style:normal;white-space:nowrap}',
    '.cbp-char-lock svg{width:10px;height:10px}',
    '.cbp-charnote,.cbp-current{display:flex;align-items:center;gap:6px;margin:0 0 10px;font-size:.88rem}',
    '.cbp-charnote{padding:8px 10px;border-radius:10px;background:#2a1e0e;color:#FFD59A}.cbp-current{color:#a5f5ed}.cbp-current b{color:#fff}',
    '.cbp-emote-art,.cbp-sleeve-art{position:relative;display:block}',
    '.cbp-lock,.cbp-on{position:absolute;right:-2px;bottom:-2px;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;font-style:normal}',
    '.cbp-lock{background:#2a1e0e;color:#FFB65C;border:2px solid #0b1719}.cbp-on{background:#2EE6F0;color:#06272b;border:2px solid #0b1719}',
    '.cbp-sleeve-art .cbp-lock{right:-6px;bottom:-6px}',
    ':is(#cardbit-store,body) .cbp-panel button.is-locked{cursor:not-allowed}',
    '.cbp-emote.is-locked img,.cbp-sleeve.is-locked img,.cbp-fx.is-locked img{filter:grayscale(.85) brightness(.55)}',
    '.cbp-emote.is-locked small{color:#FFB65C}',
    '.cbp-fx.is-locked,.cbp-sleeve.is-locked{opacity:.72}',
    '.cbp-status{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-height:1.4em;margin:12px 0 0;font:700 .9rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#a8b3c7}',
    '.cbp-status:empty{margin:0;min-height:0}.cbp-status>span{flex:1 1 14em;min-width:0}.cbp-status>svg{flex:none}',
    '.cbp-status.is-ok{color:#7df3a8}.cbp-status.is-lock{color:#FFD59A}.cbp-status.is-err{color:#ff8a8a}',
    '.cbp-status a{color:#2EE6F0;text-decoration:underline}',
    '.cbp-msg.is-ok{color:#7df3a8}.cbp-msg.is-lock{color:#FFD59A}.cbp-msg.is-err{color:#ff8a8a}',
    // Regular icon grid (theme CSS styles only :disabled; locked icons stay focusable so they can say why).
    '.cbr .cbr-icon.is-locked{cursor:not-allowed}.cbr .cbr-icon.is-locked img{filter:grayscale(1) brightness(.45)}',
    '.cbp-shake{animation:cbp-shake .35s}@keyframes cbp-shake{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}',
    '.cbp-emote[aria-busy="true"]{opacity:.7}',
    '.cbp-tray{cursor:default}.cbp-tray .cbem-replay{position:relative;padding:0;border:0;background:none;cursor:pointer;border-radius:50%;line-height:0}',
    '.cbp-tray .cbem-replay:focus-visible{outline:2px solid #2EE6F0;outline-offset:2px}',
    '.cbp-tray.is-locked img{filter:grayscale(.85) brightness(.55)}.cbp-tray.is-locked small{color:#FFB65C}',
    ':is(#cardbit-store,body) .cbp-panel button.cbp-buy{margin-top:2px;padding:6px 10px;border:0;border-radius:999px;background:#FFB65C;color:#2a1700;font:800 .72rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;cursor:pointer}',
    ':is(#cardbit-store,body) .cbp-panel button.cbp-buy:disabled{opacity:.6;cursor:wait}',
    // My Opening Style (redesigned Dec 7 2026). Tab-only pieces: .cbp-only-fx (Reveal) and .cbp-only-sl (Sleeve).
    '[data-rw-tab="sleeve"] .cbp-style .cbp-only-fx,[data-rw-tab="reveal"] .cbp-style .cbp-only-sl{display:none!important}',
    '.cbp-st-head{display:grid;gap:4px;margin:0 0 14px}',
    '.cbp-st-head h3{margin:0!important;font:800 1.25rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#fff}',
    '.cbp-st-head p{margin:0;color:#c9d6d8;font-size:.92rem;line-height:1.4}.cbp-st-head .cbp-st-small{color:#8fa3a8;font-size:.8rem}',
    '.cbp-st-lock{display:flex;align-items:center;gap:12px;margin:0 0 14px;padding:12px 14px;border:1px solid rgba(255,182,92,.45);border-radius:14px;background:linear-gradient(135deg,rgba(255,182,92,.16),rgba(255,182,92,.04))}',
    '.cbp-st-lock>div{display:grid;gap:2px;min-width:0;flex:1}.cbp-st-lock b{font:800 .95rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#FFB65C}.cbp-st-lock span{color:#f3dcc0;font-size:.84rem;line-height:1.35}',
    ':is(#cardbit-store,body) .cbp-st-lock a.cbp-st-join{flex:none;padding:10px 14px;border-radius:999px;background:#FFB65C;color:#2a1700;font:800 .85rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;text-decoration:none;white-space:nowrap}',
    '.cbp-st-join:focus-visible{outline:2px solid #fff;outline-offset:2px}',
    '.cbp-pv{display:grid;grid-template-columns:minmax(260px,340px) 1fr;gap:18px;align-items:center;margin:0 0 6px;padding:12px;border:1px solid #2b3d42;border-radius:16px;background:#081214}',
    '.cbp-pv-stage{position:relative;height:310px;display:grid;place-items:center;padding-bottom:58px;border-radius:12px;background:radial-gradient(circle at 50% 42%,#14404a,#081214 72%);overflow:hidden;cursor:pointer;-webkit-tap-highlight-color:transparent}',
    '.cbp-pv-stage:focus-visible{outline:2px solid #2EE6F0;outline-offset:2px}',
    '.cbp-pv-stage canvas{position:absolute;inset:0;z-index:2;width:100%;height:100%;pointer-events:none}',
    '.cbp-pv-card{position:relative;z-index:1;width:128px;aspect-ratio:600/837;border-radius:9px;overflow:hidden;box-shadow:0 10px 28px rgba(0,0,0,.55)}',
    '.cbp-pv-face{position:absolute;inset:0;display:grid;place-items:center;align-content:center;gap:8px;background:linear-gradient(160deg,#17213B,#0f3138 60%,#17213B);border:2px solid #2EE6F0;border-radius:9px}',
    '.cbp-pv-face img{width:72px;height:72px;border-radius:50%}.cbp-pv-face b{font:800 .66rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#a5f5ed}',
    '.cbp-pv-sleeve{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;clip-path:inset(0 0 0 0)}',
    '.cbp-pv-line{position:absolute;left:-4px;right:-4px;top:0;height:3px;background:#2EE6F0;box-shadow:0 0 12px #2EE6F0;opacity:0}',
    '.cbp-pv-card.is-printing .cbp-pv-sleeve{transition:clip-path .7s linear;clip-path:inset(100% 0 0 0)}',
    '.cbp-pv-card.is-printing .cbp-pv-line{opacity:1;transition:top .7s linear;top:100%}',
    '.cbp-pv-card.is-shown .cbp-pv-line{opacity:0}.cbp-pv-card.is-shown .cbp-pv-sleeve{clip-path:inset(100% 0 0 0)}',
    '.cbp-pv-card.is-shown{animation:cbp-pop .35s ease-out}@keyframes cbp-pop{50%{transform:scale(1.06)}}',
    '.cbp-pv-badge{position:absolute;top:10px;left:10px;z-index:3;padding:4px 9px;border-radius:999px;font:800 .7rem/1.2 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;pointer-events:none}',
    '.cbp-pv-badge.is-on{background:#2EE6F0;color:#06272b}.cbp-pv-badge.is-lock{background:#2a1e0e;color:#FFB65C;border:1px solid rgba(255,182,92,.5)}.cbp-pv-badge.is-try{background:rgba(255,255,255,.1);color:#e8f4f3}',
    '.cbp-pv-tap{position:absolute;top:12px;right:12px;z-index:3;color:#8fa3a8;font:700 .7rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;pointer-events:none}',
    '.cbp-pv-cap{position:absolute;left:0;right:0;bottom:0;z-index:3;display:grid;gap:1px;padding:22px 12px 12px;text-align:center;background:linear-gradient(rgba(4,10,12,0),rgba(4,10,12,.94) 45%);pointer-events:none}',
    '.cbp-pv-kick{color:#8fe9ee;font:800 .62rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase}',
    '.cbp-pv-title{color:#fff;font:800 1.2rem/1.15 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.cbp-pv-sub{color:#b7c6c8;font-size:.8rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.cbp-pv-side{display:grid;gap:12px;align-content:center;min-width:0}',
    '.cbp-pv-steps{margin:0;padding:0 0 0 1.3em;display:grid;gap:4px;color:#c9d6d8;font-size:.86rem;line-height:1.35}.cbp-pv-steps li::marker{color:#2EE6F0;font-weight:800}',
    '@media (hover:hover) and (pointer:fine){.cbp-pv-tap{display:none}}',
    '.cbp-pv-label{margin:0 0 6px;color:#cfe0e2;font:800 .85rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif}',
    '.cbp-pv-rk{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:4px;border:1px solid #2b3d42;border-radius:12px;background:#0b1719}',
    ':is(#cardbit-store,body) .cbp-panel .cbp-pv-rk button{min-height:38px;padding:6px 4px;border:0;border-radius:9px;background:transparent;color:#b6c4c5;font:800 .8rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;cursor:pointer}',
    ':is(#cardbit-store,body) .cbp-panel .cbp-pv-rk button[aria-pressed="true"]{background:#173a40;color:#fff;box-shadow:0 0 0 1px #2EE6F0 inset}',
    ':is(#cardbit-store,body) .cbp-panel .cbp-pv-rk button[data-rk="2"]{color:#7fa9ff}:is(#cardbit-store,body) .cbp-panel .cbp-pv-rk button[data-rk="3"]{color:#c69bff}:is(#cardbit-store,body) .cbp-panel .cbp-pv-rk button[data-rk="4"]{color:#ffad5e}',
    ':is(#cardbit-store,body) .cbp-panel .cbp-pv-play{justify-self:start;min-height:44px;padding:10px 20px;border:0;border-radius:12px;background:#2EE6F0;color:#06272b;font:800 .95rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;cursor:pointer}',
    '.cbp-pv-rk button:focus-visible,.cbp-pv-play:focus-visible{outline:2px solid #fff;outline-offset:2px}',
    '.cbp-style .cbp-msg{margin:0;min-height:1.3em;font-weight:700}.cbp-style .cbp-msg:empty{min-height:0}',
    '.cbp-pv-fine{margin:0;color:#7f9096;font-size:.76rem}',
    '.cbp-style h4.cbp-st-pick{margin:18px 0 8px;font:800 1rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#fff}',
    // Effect tiles
    '.cbp-style .cbp-fxs{display:grid;grid-template-columns:repeat(auto-fill,minmax(108px,1fr));gap:10px}',
    ':is(#cardbit-store,body) .cbp-panel button.cbp-fxt{position:relative;display:grid;justify-items:center;align-content:start;gap:3px;min-height:122px;padding:12px 6px 10px;border:1px solid #2b3d42;border-radius:14px;background:#0b1719;color:#e8f4f3;cursor:pointer;text-align:center;white-space:normal}',
    '.cbp-fxt-art{position:relative;display:block;width:58px;height:58px;margin-bottom:4px}',
    '.cbp-fxt-art i{position:absolute;inset:0;border-radius:50%;opacity:.95}.cbp-fxt-art i.is-none{background:none;border:2px dashed #3a5257}',
    '.cbp-fxt-art img{position:absolute;inset:4px;width:calc(100% - 8px);height:calc(100% - 8px);border-radius:50%;background:#0b1719}',
    '.cbp-fxt-off{position:absolute;inset:0;display:grid;place-items:center;color:#a8b3c7;font:800 .8rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif}',
    '.cbp-fxt b{font:800 .82rem/1.15 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#fff}',
    '.cbp-fxt small{font:600 .7rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#93a6aa}',
    '.cbp-tag{margin-top:3px;padding:2px 7px;border-radius:999px;font:800 .6rem/1.3 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;font-style:normal}',
    '.cbp-tag.is-on{background:#2EE6F0;color:#06272b}.cbp-tag.is-ult{background:#2a2108;color:#FFC94D;border:1px solid rgba(255,201,77,.45)}',
    // Sleeve tiles
    '.cbp-style .cbp-sleeves{grid-template-columns:repeat(auto-fill,minmax(108px,1fr))}',
    ':is(#cardbit-store,body) .cbp-panel .cbp-style button.cbp-sleeve{position:relative;gap:6px;align-content:start;padding:12px 6px 10px}',
    '.cbp-style .cbp-sleeve b{font:800 .82rem/1.15 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#fff}',
    '.cbp-style .cbp-sleeve.is-ult b{color:#FFC94D}',
    // Locked styles still preview, so they stay in full colour; the perk banner and stage badge say they're locked.
    ':is(#cardbit-store,body) .cbp-panel .cbp-style button.is-locked{cursor:pointer;opacity:1}.cbp-style .is-locked img{filter:none!important}',
    // Equipped = the tag; the outline marks what's playing in the preview.
    ':is(#cardbit-store,body) .cbp-panel .cbp-style button:is(.cbp-fxt,.cbp-sleeve)[aria-pressed="true"]{border-color:#2b3d42;background:#0b1719;box-shadow:none}',
    ':is(#cardbit-store,body) .cbp-panel .cbp-style button.is-pv{border-color:#2EE6F0;background:#0f2a2f;box-shadow:0 0 0 2px #2EE6F0 inset,0 0 18px rgba(46,230,240,.18)}',
    ':is(#cardbit-store,body) .cbp-panel .cbp-style button:is(.cbp-fxt,.cbp-sleeve):hover:not(.is-pv){border-color:#3d5a60}',
    '.cbp-fxt:focus-visible{outline:2px solid #fff;outline-offset:2px}',
    '@media (max-width:760px){#cardbit-store.cbr .cbp-style .cbp-fxs>.cbp-fxt,#cardbit-store.cbr .cbp-style .cbp-sleeves>.cbp-sleeve{width:100px;white-space:normal}}',
    '@media (max-width:560px){.cbp-pv{grid-template-columns:1fr;gap:12px;padding:10px}.cbp-pv-stage{height:280px}.cbp-pv-steps{display:none}:is(#cardbit-store,body) .cbp-panel .cbp-pv-play{justify-self:stretch}.cbp-st-lock{flex-wrap:wrap}:is(#cardbit-store,body) .cbp-st-lock a.cbp-st-join{flex:1 1 100%;text-align:center}}',
    // Icon Ring tab (Dec 5 2026). Shown only on the Ring tab; the emote/style panel hides there.
    '[data-rw-tab]:not([data-rw-tab="ring"]) .cbp-rings{display:none}',
    '[data-rw-tab="ring"] .cbp-panel,[data-rw-tab="ring"] :is(.cbr-colors,.cbr-icons,[data-rw-icon-status]){display:none!important}',
    '.cbp-rings{margin-top:6px;padding:18px;border:1px solid #2b3d42;border-radius:16px;background:linear-gradient(160deg,#10262b,#0c1a1e)}',
    '.cbp-rings h3{margin:0;font:800 1.15rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif}',
    '.cbp-rings h4{margin:18px 0 8px;font:800 .95rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#d7e3e4}',
    '.cbp-ring-pv{display:flex;align-items:center;gap:22px;margin:14px 0 4px;padding:14px 18px;border:1px solid #23383c;border-radius:14px;background:#0a1416}',
    '.cbp-ring-big{display:grid;place-items:center;width:150px;height:150px;flex:none}',
    '.cbp-ring-big .cbp-ring-face{width:96px;height:96px;font-size:32px}',
    '.cbp-ring-pv-title{margin:0 0 6px;font:800 1.05rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#fff}',
    '.cbp-ring-status{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-height:1.4em;margin:0;font:700 .88rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#a8b3c7}',
    '.cbp-ring-status.is-ok{color:#7DF3EA}.cbp-ring-status.is-lock{color:#FFB65C}.cbp-ring-status.is-err{color:#FF8A8A}',
    '.cbp-ring-status a{color:#2EE6F0;font-weight:800}',
    '.cbp-ring-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}',
    ':is(#cardbit-store,body) .cbp-rings button.cbp-ring{position:relative;display:grid;justify-items:center;align-content:start;gap:4px;padding:14px 6px 10px;border:1px solid #2b3d42;border-radius:14px;background:#0b1719;color:#e8f4f3;font:700 .84rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;cursor:pointer;min-height:132px}',
    ':is(#cardbit-store,body) .cbp-rings button.cbp-ring[aria-pressed="true"]{border-color:#2EE6F0;box-shadow:0 0 0 2px #2EE6F0 inset}',
    '.cbp-ring:hover{border-color:#3d5a60}.cbp-ring:focus-visible{outline:2px solid #fff;outline-offset:2px}',
    '.cbp-ring small{font:600 .7rem "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;color:#a8b3c7}',
    '.cbp-ring.is-locked small{color:#FFB65C}.cbp-ring.is-ult small{color:#FFC94D}',
    '.cbp-ring.is-locked .cbp-ring-art{filter:saturate(.6) brightness(.75)}',
    '.cbp-ring[aria-busy="true"]{opacity:.7}',
    '.cbp-ring-art{display:grid;place-items:center;width:84px;height:80px}',
    '.cbp-ring-art .cbp-ring-face{width:54px;height:54px;font-size:18px}',
    '.cbp-ring-face{display:grid;place-items:center;border-radius:50%;overflow:hidden;background:#17213B;color:#fff;font-family:"Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;font-weight:800}',
    '.cbp-ring-face img{width:100%;height:100%;object-fit:cover}',
    '.cbp-ring .cbp-on,.cbp-ring .cbp-lock{position:absolute;top:6px;right:6px;display:grid;place-items:center;width:22px;height:22px;border-radius:50%}',
    '.cbp-ring .cbp-on{background:#2EE6F0;color:#06272b}.cbp-ring .cbp-lock{background:#2a1e0e;color:#FFB65C}',
    '.cbp-rings .cbp-join{display:inline-block;margin-top:10px}',
    '@media (max-width:560px){.cbp-rings{padding:14px}.cbp-ring-pv{gap:12px;padding:10px}.cbp-ring-big{width:112px;height:112px}.cbp-ring-big .cbp-ring-face{width:72px;height:72px}.cbp-ring-grid{grid-template-columns:repeat(3,1fr);gap:8px}:is(#cardbit-store,body) .cbp-rings button.cbp-ring{min-height:118px;padding:10px 4px 8px}.cbp-ring-art{width:70px;height:68px}.cbp-ring-art .cbp-ring-face{width:44px;height:44px}}',
    '@media (prefers-reduced-motion:reduce){.cbp-shake,.cbp-pv-card.is-shown{animation:none}.cbp-pv-card.is-printing .cbp-pv-sleeve,.cbp-pv-card.is-printing .cbp-pv-line{transition:none}}',

    // Phones (Trevor, Dec 12 2026: "The whole customization area needs to be optimized for mobile"). The tab bar sticks while
    // scrolling; the nested panels lose their second border and padding; emotes, rings, sleeves and reveal effects become
    // compact grids (no sideways swiping); the Ring and Opening Style previews stick under the tabs so the pick and the
    // preview are on screen together. overflow:clip (not hidden) keeps position:sticky working inside the cards.
    '@media (max-width:760px){' +
      '#cardbit-store.cbr .cbr-card[data-rw-icon-panel]{overflow:clip!important;--cbp-top:calc(env(safe-area-inset-top,0px) + 6px)}' +
      '#cardbit-store.cbr [data-rw-icon-panel] .cbp-tabs{position:sticky;top:var(--cbp-top);z-index:6;width:100%;margin:4px 0 12px;box-shadow:0 10px 18px -12px #000,0 0 0 4px var(--cbr-card,#162024)}' +
      '#cardbit-store.cbr [data-rw-icon-panel] .cbp-tabs button{flex:1;min-width:0;min-height:40px;padding:0 4px;font-size:13.5px}' +
      '#cardbit-store.cbr .cbp-panel,#cardbit-store.cbr .cbp-rings{margin:0!important;padding:0!important;border:0!important;border-radius:0!important;background:none!important;overflow:visible!important}' +
      '#cardbit-store.cbr .cbp-panel h3,#cardbit-store.cbr .cbp-rings h3,#cardbit-store.cbr .cbp-st-head h3{font-size:1.08rem!important}' +
      '#cardbit-store.cbr .cbp-panel>p,#cardbit-store.cbr .cbp-rings>p.cbp-note{margin:2px 0 10px!important;font-size:13.5px!important;line-height:1.4;color:#a8b3c7}' +
      '#cardbit-store.cbr .cbp-panel>p a{color:#2EE6F0;font-weight:800}' +
      '#cardbit-store.cbr .cbp-panel .cbp-current{margin:0 0 8px}' +
      // Emotes: 3 across
      '#cardbit-store.cbr .cbp-panel .cbp-emotes{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:8px!important;overflow:visible!important;margin:0!important;padding:0!important;scroll-snap-type:none!important}' +
      '#cardbit-store.cbr .cbp-panel .cbp-emotes>*{width:auto!important}' +
      '#cardbit-store.cbr .cbp-panel .cbp-emote{gap:3px;padding:8px 4px;font-size:.8rem}' +
      '#cardbit-store.cbr .cbp-panel .cbp-emote img{width:60px!important;height:60px!important}' +
      '#cardbit-store.cbr .cbp-panel .cbp-emote .cbp-buy{width:100%;padding:6px 4px;font-size:.68rem;line-height:1.15}' +
      '#cardbit-store.cbr .cbp-panel>.cbp-note{font-size:12.5px!important}' +
      // Rings: 4 across, sticky preview
      '#cardbit-store.cbr .cbp-ring-pv{position:sticky;top:calc(var(--cbp-top) + 54px);z-index:5;gap:12px;margin:0 0 4px;padding:8px 12px;background:#0a1416;box-shadow:0 10px 18px -12px #000}' +
      '#cardbit-store.cbr .cbp-ring-big{width:78px;height:78px}#cardbit-store.cbr .cbp-ring-big .cbp-ring-face{width:50px;height:50px;font-size:18px}' +
      '#cardbit-store.cbr .cbp-ring-pv-title{font-size:.95rem;margin:0 0 2px}#cardbit-store.cbr .cbp-ring-status{font-size:.78rem}' +
      '#cardbit-store.cbr .cbp-rings h4{margin:14px 0 6px;font-size:.88rem}' +
      '#cardbit-store.cbr .cbp-ring-grid{grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:6px!important}' +
      '#cardbit-store.cbr .cbp-rings button.cbp-ring{min-height:0!important;gap:1px!important;padding:6px 2px 6px!important;font-size:.7rem!important;line-height:1.1}' +
      '#cardbit-store.cbr .cbp-ring-art{width:56px!important;height:54px!important}#cardbit-store.cbr .cbp-ring-art .cbp-ring-face{width:36px!important;height:36px!important;font-size:13px!important}' +
      '#cardbit-store.cbr .cbp-ring small{font-size:.6rem!important;line-height:1.15}' +
      '#cardbit-store.cbr .cbp-ring .cbp-on,#cardbit-store.cbr .cbp-ring .cbp-lock{top:3px;right:3px;width:18px;height:18px}#cardbit-store.cbr .cbp-ring .cbp-on svg,#cardbit-store.cbr .cbp-ring .cbp-lock svg{width:11px;height:11px}' +
      // Opening Style (Sleeve + Reveal): short head, compact sticky preview, 4-across tiles
      '#cardbit-store.cbr .cbp-st-head{margin:0 0 10px;gap:2px}#cardbit-store.cbr .cbp-st-head p{font-size:13.5px!important}#cardbit-store.cbr .cbp-st-head .cbp-st-small{font-size:12px!important}' +
      '#cardbit-store.cbr .cbp-st-lock{padding:10px 12px;margin-bottom:10px}' +
      '#cardbit-store.cbr .cbp-pv{position:sticky;top:calc(var(--cbp-top) + 54px);z-index:5;grid-template-columns:1fr!important;gap:8px!important;padding:8px!important;margin:0 0 4px;box-shadow:0 10px 18px -12px #000}' +
      '#cardbit-store.cbr .cbp-pv-stage{height:178px!important;padding-bottom:40px}' +
      '#cardbit-store.cbr .cbp-pv-card{width:84px}#cardbit-store.cbr .cbp-pv-face img{width:46px;height:46px}#cardbit-store.cbr .cbp-pv-face b{font-size:.5rem}' +
      '#cardbit-store.cbr .cbp-pv-cap{padding:12px 8px 7px}#cardbit-store.cbr .cbp-pv-kick{display:none}#cardbit-store.cbr .cbp-pv-title{font-size:.98rem}#cardbit-store.cbr .cbp-pv-sub{font-size:.72rem}' +
      '#cardbit-store.cbr .cbp-pv-badge{top:8px;left:8px;font-size:.64rem}#cardbit-store.cbr .cbp-pv-tap{top:9px;right:9px;font-size:.64rem}' +
      '#cardbit-store.cbr .cbp-pv-side{grid-template-columns:1fr;gap:6px}#cardbit-store.cbr .cbp-panel .cbp-pv-play{display:none!important}' +
      '#cardbit-store.cbr .cbp-pv-steps,#cardbit-store.cbr .cbp-pv-label{display:none!important}' +
      '#cardbit-store.cbr  .cbp-panel .cbp-pv-rk{padding:3px;gap:2px}#cardbit-store.cbr  .cbp-panel .cbp-pv-rk button{min-height:34px!important;padding:4px 2px!important;font-size:.72rem!important}' +
      '#cardbit-store.cbr  .cbp-panel .cbp-pv-play{justify-self:end!important;min-height:40px!important;padding:6px 12px!important;font-size:.78rem!important;border-radius:10px!important}' +
      '#cardbit-store.cbr .cbp-pv-side>.cbp-msg,#cardbit-store.cbr .cbp-pv-side>.cbp-pv-fine{grid-column:1/-1;margin:0}#cardbit-store.cbr .cbp-pv-side>.cbp-msg:empty{display:none}#cardbit-store.cbr .cbp-pv-fine{font-size:.66rem!important;line-height:1.3}' +
      '#cardbit-store.cbr .cbp-style h4.cbp-st-pick{margin:12px 0 6px!important;font-size:.9rem!important}' +
      '#cardbit-store.cbr [data-rw-tab="reveal"] .cbp-style .cbp-fxs,#cardbit-store.cbr [data-rw-tab="sleeve"] .cbp-style .cbp-sleeves{display:grid!important;grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:6px!important;overflow:visible!important;margin:0!important;padding:0!important;scroll-snap-type:none!important}' +
      '#cardbit-store.cbr .cbp-style :is(.cbp-fxs,.cbp-sleeves)>*{width:auto!important;white-space:normal!important}' +
      '#cardbit-store.cbr  .cbp-panel button.cbp-fxt,#cardbit-store.cbr  .cbp-panel .cbp-style button.cbp-sleeve{min-height:0!important;gap:1px!important;padding:7px 2px 6px!important}' +
      '#cardbit-store.cbr .cbp-fxt-art{width:42px;height:42px;margin-bottom:2px}#cardbit-store.cbr .cbp-fxt-art img{inset:3px;width:calc(100% - 6px);height:calc(100% - 6px)}' +
      '#cardbit-store.cbr .cbp-fxt b,#cardbit-store.cbr .cbp-style .cbp-sleeve b{font-size:.66rem!important;line-height:1.1}#cardbit-store.cbr .cbp-fxt small{font-size:.58rem!important}' +
      '#cardbit-store.cbr .cbp-style .cbp-sleeve img,#cardbit-store.cbr .cbp-style .cbp-sleeve .cbp-none{width:44px!important}' +
      '#cardbit-store.cbr .cbp-style .cbp-tag{font-size:.56rem!important;padding:1px 5px!important}' +
    '}',
  ].join('');
  document.head.append(css);

  // Seasonal theme (Dec 5 2026): avatars without a Pack Pass frame wear the Winter Scarf while the theme is on.
  // The server sends window.cardbitSeason and cfg.frames.winter only then (app/site/core/season.server.ts).
  const SEASON_FRAME = window.cardbitSeason && window.cardbitSeason.frame && cfg.frames[window.cardbitSeason.frame] ? window.cardbitSeason.frame : null;
  // noScarf: the member hid the Winter Scarf in Customize (their icon then shows no seasonal frame anywhere).
  // Icon Rings (Dec 5 2026): callers pass the collector's ring (from the server, already checked against their plan)
  // or, without one, their plan tier. "none" = they chose no ring. Ring art rides in cfg.frames / cfg.framesSm.
  const RINGS = cfg.rings || {};
  const shown = (tier, noScarf) => (tier === 'none' ? null : tier && RINGS[tier] && cfg.frames[tier] ? tier : tier && TIER_NAME[tier] && cfg.frames[tier] ? tier : noScarf ? null : SEASON_FRAME);
  const frameUrl = (tier, small) => (small ? cfg.framesSm : cfg.frames)[tier] || null;
  const label = (tier) => (RINGS[tier] ? RINGS[tier] : TIER_NAME[tier] ? plan().name + ' ' + TIER_NAME[tier] + ' Member' : 'Winter Scarf');
  function frame(node, tier, opts) {
    if (!node) return;
    node.querySelectorAll(':scope > .cbpf-ring, :scope > .cbpf-sr').forEach((n) => n.remove());
    node.classList.remove('cbpf-host', 'cbpf-lg', 'cbpf-sm');
    node.removeAttribute('data-pass-tier');
    const small = opts && 'small' in opts ? opts.small : node.getBoundingClientRect().width < 48;
    tier = shown(tier, opts && opts.noScarf);
    const url = tier && frameUrl(tier, small);
    if (!url) return;
    node.classList.add('cbpf-host');
    node.setAttribute('data-pass-tier', tier);
    if (small) node.classList.add('cbpf-sm');
    if (!small && !(opts && opts.room === false)) {
      node.classList.add('cbpf-lg');
      // Not measured until it's on the page: a 0px width gave the frame no room, then it grew a frame later (layout shift).
      const size = () => { if (node.offsetWidth) node.style.setProperty('--cbpf-w', node.offsetWidth + 'px'); };
      size();
      if (!node.cbpfRo && window.ResizeObserver) { node.cbpfRo = new ResizeObserver(size); node.cbpfRo.observe(node); }
    }
    const img = new Image(); img.className = 'cbpf-ring'; img.alt = ''; img.src = url; img.decoding = 'async';
    img.setAttribute('aria-hidden', 'true');
    const sr = document.createElement('span'); sr.className = 'cbpf-sr'; sr.textContent = label(tier);
    node.append(img, sr);
  }
  /** Frame markup for code that builds HTML strings (chat, header). Put it inside a .cbpf-mini wrapper with the face. */
  function html(tier, small, noScarf) {
    tier = shown(tier, noScarf);
    const url = tier && frameUrl(tier, small);
    return url ? '<img class="cbpf-ring" alt="" aria-hidden="true" src="' + esc(url) + '"><span class="cbpf-sr">' + esc(label(tier)) + '</span>' : '';
  }
  /** A face (img or initials markup) wrapped with its frame; returns the face unchanged without a plan. */
  function wrap(faceHtml, tier, small, noScarf) {
    const f = html(tier, small, noScarf);
    return f ? '<span class="cbpf-mini cbpf-host" data-pass-tier="' + esc(shown(tier, noScarf)) + '">' + faceHtml + f + '</span>' : faceHtml;
  }

  // Rewards page: emotes grouped by character, after the regular icon grid.
  // Every tile stays focusable. A locked one says why (character level, Pro or Ultimate) when picked, and a
  // pick shows Saving / Saved / the error right under the grid (Trevor, Nov 30).
  const LOCK_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M12 2a5 5 0 0 1 5 5v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v3h6V7a3 3 0 0 0-3-3z"/></svg>';
  const CHECK_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>';
  let status = null;
  function setStatus(panel, st) {
    status = st;
    const n = panel.querySelector('.cbp-status'); if (!n) return;
    n.className = 'cbp-status' + (st ? ' is-' + st.kind : '');
    n.innerHTML = st ? (st.kind === 'ok' ? CHECK_SVG : st.kind === 'lock' ? LOCK_SVG : '') + '<span>' + esc(st.text) + '</span>' + (st.join ? ' <a href="' + esc(plan().path) + '">See ' + esc(plan().name) + '</a>' : '') : '';
  }
  /* Emote Tray (Trevor, Dec 1 2026): emotes are reactions now, not icons. The member's BitBot (their icon's
     character) performs every emote; this tray shows all of them, what each one needs, and plays a preview on tap.
     Spark Shop emotes unlock here for Sparks. data.emotes comes from /api/rewards (app/site/play/emotes.server.ts). */
  function picker(root, data) {
    const grid = root.querySelector('[data-rw-icons]');
    const t = data && data.emotes;
    if (!grid || !t) return;
    if (window.CardbitEmotes) window.CardbitEmotes.setTray(t);
    let panel = root.querySelector('.cbp-panel');
    if (!panel) { panel = document.createElement('section'); panel.className = 'cbp-panel'; panel.setAttribute('aria-labelledby', 'cbp-title'); (root.querySelector('[data-rw-icon-status]') || grid).after(panel); }
    const p = plan();
    const pass = data.pass || {};
    const all = pass.tier === 'pro' || pass.tier === 'ultimate';
    const n = t.emotes.filter((e) => e.unlocked).length;
    panel.innerHTML = '<h3 id="cbp-title">Emote Tray</h3><p>Reactions for Chat and Your Pack Results, Performed by Your BitBot, ' + esc(t.characterName) + '. Tap One to Preview It. <a href="/bitbots">Switch BitBots</a></p>' +
      '<p class="cbp-current">' + CHECK_SVG + '<span><b>' + n + ' of ' + t.emotes.length + '</b> Unlocked' + (t.sparksOn && t.sparks != null ? ' · ' + Number(t.sparks).toLocaleString('en-US') + ' Sparks' : '') + '</span></p>' +
      '<div class="cbp-emotes" role="group" aria-label="Emotes"></div><p class="cbp-status" role="status" aria-live="polite"></p>' +
      '<p class="cbp-note">' + (all ? 'Your ' + esc(p.name) + ' Unlocks Every Emote Right Away' + (pass.tier === 'ultimate' ? ', Legendary Included.' : '. Legendary Is for Ultimate Members.') : esc(p.name) + ' Pro and Ultimate Unlock Every Emote Right Away, and Ultimate Adds Legendary.') + '</p>' +
      (all ? '' : '<a class="cb-primary cbp-join" href="' + esc(p.path) + '">See ' + esc(p.name) + '</a>');
    setStatus(panel, status);
    const list = panel.querySelector('.cbp-emotes');
    for (const e of t.emotes) {
      const card = document.createElement('div'); card.className = 'cbp-emote cbp-tray' + (e.id === 'legend' ? ' is-ult' : '') + (e.unlocked ? '' : ' is-locked');
      const tag = e.unlocked ? (e.viaPass ? 'With ' + p.name : e.source === 'Starter' ? 'Starter' : 'Unlocked') : e.source;
      card.innerHTML = '<button type="button" class="cbem-replay cbp-emote-art" aria-label="Preview ' + esc(e.name) + (e.unlocked ? '' : ', Locked: ' + esc(e.how)) + '">' +
        '<img alt="" width="84" height="84" data-cbem-art="' + esc(e.art) + '" src="' + esc(e.still) + '" loading="lazy">' + (e.unlocked ? '<i class="cbp-on">' + CHECK_SVG + '</i>' : '<i class="cbp-lock">' + LOCK_SVG + '</i>') + '</button>' +
        '<span>' + esc(e.name) + '</span><small>' + esc(tag) + '</small>';
      if (!e.unlocked && e.lockCode === 'sparks' && t.sparksOn) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'cbp-buy'; b.textContent = 'Unlock · ' + Number(e.sparks).toLocaleString('en-US') + ' Sparks';
        b.addEventListener('click', () => buy(root, data, e, b));
        card.append(b);
      }
      card.querySelector('.cbem-replay').addEventListener('click', () => {
        if (!e.unlocked) setStatus(panel, { kind: 'lock', text: e.how + ' to Unlock ' + e.name + '. Preview Only.', join: e.lockCode === 'ultimate' });
        else setStatus(panel, { kind: 'ok', text: t.characterName + ' ' + e.name + '. Use It in Chat or on Your Pack Results.' });
      });
      list.append(card);
    }
    if (data.style) stylePanel(panel, data.style, JSON.parse(root.dataset.icons || '{}'), data.avatar.iconId);
    if (data.rings) ringPanel(root, data);
    tabs(root, !!data.style, !!data.rings);
  }
  async function buy(root, data, e, btn) {
    const panel = root.querySelector('.cbp-panel');
    btn.disabled = true; setStatus(panel, { kind: 'wait', text: 'Unlocking…' });
    const requestId = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/[^A-Za-z0-9_-]/g, '');
    try {
      const r = await fetch('/api/emotes', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'buy', emote: e.id, expected: e.sparks, requestId }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.tray) throw new Error(d.error || 'We Couldn\u2019t Unlock It. Try Again.');
      window.CardbitSparks?.sync();
      data.emotes = d.tray; status = { kind: 'ok', text: 'Unlocked! ' + e.name + ' Is Yours for Good.' };
      picker(root, data);
    } catch (err) { btn.disabled = false; setStatus(panel, { kind: 'err', text: err.message }); }
  }

  /* One picker with tabs (Trevor, Dec 1 2026, U10): Icon / Emote / Sleeve / Reveal instead of the BitBot grid,
     the emote grid and the opening style stacked one after another. The pieces stay where they are; the
     section's data-rw-tab picks which one shows (CSS in cardbit-site.css). The tab is remembered per browser. */
  const TABS = [['icon', 'Icon'], ['ring', 'Ring'], ['emote', 'Emotes'], ['sleeve', 'Sleeve'], ['reveal', 'Reveal']];
  function tabs(root, hasStyle, hasRings) {
    const sec = root.querySelector('[data-rw-icon-panel]');
    if (!sec) return;
    const list = TABS.filter(([id]) => (hasStyle || (id !== 'sleeve' && id !== 'reveal')) && (hasRings || id !== 'ring'));
    let bar = sec.querySelector('.cbp-tabs');
    if (!bar) {
      bar = document.createElement('div'); bar.className = 'cbp-tabs'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Customize');
      const h = sec.querySelector('h2'); if (h) h.textContent = 'Customize Your Look';
      (sec.querySelector('.cbr-muted') || h).after(bar);
      let saved = null; try { saved = localStorage.getItem('cbRewardsTab'); } catch (e) {}
      try { const q = new URLSearchParams(location.search).get('tab'); if (q) saved = q; } catch (e) {} // ?tab=emote from chat and the results screen
      sec.dataset.rwTab = list.some(([id]) => id === saved) ? saved : 'icon';
      bar.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tab]'); if (!b) return;
        sec.dataset.rwTab = b.dataset.tab; try { localStorage.setItem('cbRewardsTab', b.dataset.tab); } catch (err) {}
        paint();
      });
      bar.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const bs = [...bar.querySelectorAll('[data-tab]')], i = bs.indexOf(document.activeElement); if (i < 0) return;
        e.preventDefault(); bs[(i + (e.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length].focus();
      });
    }
    function paint() {
      bar.innerHTML = list.map(([id, name]) => '<button type="button" data-tab="' + id + '" aria-pressed="' + (sec.dataset.rwTab === id) + '">' + name + '</button>').join('');
      const keep = document.activeElement && document.activeElement.closest && document.activeElement.closest('.cbp-tabs');
      if (keep) bar.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }
    if (!list.some(([id]) => id === sec.dataset.rwTab)) sec.dataset.rwTab = 'icon';
    paint();
  }

  /* Icon Ring (Trevor, Dec 5 2026: "customizable icon rings like the subscriptions. Free ones and then animated ones
     for subscribers"). The Ring tab: Default (the plan frame, or nothing), No Ring, the free rings, the animated
     Pack Pass rings and the member frames. Every tile shows the member's own icon in that ring. Locked tiles
     preview in the big icon and say what unlocks them; nothing is ever forced on (Trevor: never force a cosmetic).
     data.rings comes from /api/rewards (app/site/play/pass-rings.ts); saves POST { action: 'ring', ring }. */
  const ringPv = { key: undefined };
  function ringPanel(root, data) {
    const sec = root.querySelector('[data-rw-icon-panel]');
    const rg = data.rings;
    if (!sec || !rg) return;
    let box = sec.querySelector('.cbp-rings');
    if (!box) { box = document.createElement('section'); box.className = 'cbp-rings'; box.setAttribute('aria-labelledby', 'cbp-rings-title'); }
    const panel = sec.querySelector('.cbp-panel');
    (panel || sec.querySelector('[data-rw-icon-status]') || sec.lastElementChild).after(box);
    const p = plan();
    const tier = rg.tier;
    const avatar = root.querySelector('[data-rw-avatar]');
    const faceHtml = () => {
      if (!avatar) return '<span class="cbp-ring-face"></span>';
      // A plain <span> copy of the avatar's picture or initials (the avatar itself can be a <button>, and a button
      // inside the tile buttons would break the markup).
      const c = document.createElement('span'); c.className = 'cbp-ring-face';
      const pic = avatar.tagName === 'IMG' ? avatar : avatar.querySelector('img:not(.cbpf-ring)');
      if (pic) { const i = document.createElement('img'); i.src = pic.currentSrc || pic.src; i.alt = ''; c.append(i); }
      else c.textContent = (avatar.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 3);
      const cs = getComputedStyle(avatar); c.style.background = cs.backgroundColor; c.style.color = cs.color;
      return c.outerHTML;
    };
    const face = faceHtml();
    const savedKey = rg.saved === null ? 'default' : rg.saved;
    const defaultKey = tier || null; // what shows with no pick: the plan frame, else the season frame or nothing
    const keyShown = (k) => (k === 'default' ? defaultKey : k);
    const tiles = [
      { key: 'default', name: 'Default', tag: tier ? TIER_NAME[tier] + ' Frame' : 'Automatic', unlocked: true },
      { key: 'none', name: 'No Ring', tag: 'Free', unlocked: true },
      ...rg.rings.filter((r) => !r.animated && !r.collector && !r.won).map((r) => ({ key: r.id, name: r.name, tag: 'Free', unlocked: r.unlocked })),
    ];
    const passTiles = rg.rings.filter((r) => r.animated && !r.collector && !r.won).map((r) => ({ key: r.id, name: r.name, tag: TIER_NAME[r.tier] + (r.tier === 'ultimate' ? '' : '+'), unlocked: r.unlocked, how: r.how, tier: r.tier }));
    // Collector Rings (Dec 6 2026): claimed from Collector Milestones, kept for good.
    const collectorTiles = rg.rings.filter((r) => r.collector).map((r) => ({ key: r.id, name: r.name, tag: r.collector + ' Milestone', unlocked: r.unlocked, how: r.how, collector: true }));
    // Won rings (Dec 6 2026): Weekly Leaderboard and Pull of the Week, worn for the week after the win.
    const wonTiles = rg.rings.filter((r) => r.won).map((r) => ({ key: r.id, name: r.name, tag: r.unlocked ? 'Won · This Week' : 'Win to Wear', unlocked: r.unlocked, how: r.how, collector: true }));
    const frameTiles = rg.frames.map((f) => ({ key: f.id, name: f.name, tag: TIER_NAME[f.id], unlocked: f.unlocked, how: f.how, tier: f.id }));
    if (ringPv.key === undefined) ringPv.key = savedKey;
    const tileHtml = (t) => '<button type="button" class="cbp-ring' + (t.unlocked ? '' : ' is-locked') + (t.tier === 'ultimate' ? ' is-ult' : '') + '" data-ring="' + esc(t.key) + '" aria-pressed="' + (t.key === savedKey) + '"' +
      ' aria-label="' + esc(t.name + (t.unlocked ? (t.key === savedKey ? ', Wearing' : '') : ', Locked: ' + (t.how || '') + ' Tap to Preview')) + '">' +
      '<span class="cbp-ring-art">' + (keyShown(t.key) === null && t.key === 'default' ? wrap(face, null, false) : wrap(face, keyShown(t.key), false)) + '</span>' +
      (t.unlocked ? (t.key === savedKey ? '<i class="cbp-on">' + CHECK_SVG + '</i>' : '') : '<i class="cbp-lock">' + LOCK_SVG + '</i>') +
      '<span>' + esc(t.name) + '</span><small>' + esc(t.unlocked && t.tier ? 'With ' + p.short : t.tag) + '</small></button>';
    const all = tier === 'ultimate';
    box.innerHTML = '<h3 id="cbp-rings-title">Icon Ring</h3><p class="cbp-note">The Ring Around Your Icon in Chat, Live Pulls, the Leaderboard and Your Profile. Tap One to Wear It; Locked Ones Preview.</p>' +
      '<div class="cbp-ring-pv"><span class="cbp-ring-big" aria-hidden="true"></span><div><p class="cbp-ring-pv-title"></p><p class="cbp-ring-status" role="status" aria-live="polite"></p></div></div>' +
      '<h4>Free Rings</h4><div class="cbp-ring-grid" role="group" aria-label="Free rings">' + tiles.map(tileHtml).join('') + '</div>' +
      '<h4>Animated ' + esc(p.name) + ' Rings</h4><div class="cbp-ring-grid" role="group" aria-label="Animated rings">' + passTiles.map(tileHtml).join('') + '</div>' +
      (collectorTiles.length ? '<h4>Collector Rings</h4><div class="cbp-ring-grid" role="group" aria-label="Collector rings">' + collectorTiles.map(tileHtml).join('') + '</div>' : '') +
      '<h4>Won Rings</h4><div class="cbp-ring-grid" role="group" aria-label="Won rings">' + wonTiles.map(tileHtml).join('') + '</div>' +
      '<h4>Member Frames</h4><div class="cbp-ring-grid" role="group" aria-label="Member frames">' + frameTiles.map(tileHtml).join('') + '</div>' +
      (all ? '' : '<p class="cbp-note">' + esc(p.name) + ' Plus Unlocks 3 Animated Rings, Pro Unlocks 6, and Ultimate Unlocks All 8.</p><a class="cb-primary cbp-join" href="' + esc(p.path) + '">See ' + esc(p.name) + '</a>');
    const big = box.querySelector('.cbp-ring-big');
    const say = (text, kind, join) => {
      const n = box.querySelector('.cbp-ring-status');
      n.className = 'cbp-ring-status' + (kind ? ' is-' + kind : '');
      n.innerHTML = (kind === 'ok' ? CHECK_SVG : kind === 'lock' ? LOCK_SVG : '') + '<span>' + esc(text) + '</span>' + (join ? ' <a href="' + esc(p.path) + '">See ' + esc(p.name) + '</a>' : '');
    };
    const byKey = new Map([...tiles, ...passTiles, ...collectorTiles, ...wonTiles, ...frameTiles].map((t) => [t.key, t]));
    const preview = (k) => {
      ringPv.key = k;
      const t = byKey.get(k) || byKey.get('default');
      big.innerHTML = wrap(face, keyShown(t.key), false);
      box.querySelector('.cbp-ring-pv-title').textContent = t.name + (t.key === savedKey ? ' · Wearing' : t.unlocked ? '' : ' · Preview');
    };
    preview(byKey.has(ringPv.key) ? ringPv.key : savedKey);
    if (!box.cbpBound) { box.cbpBound = true; box.addEventListener('click', (e) => box.cbpClick && box.cbpClick(e)); }
    box.cbpClick = (e) => {
      const b = e.target.closest('[data-ring]'); if (!b || !box.contains(b)) return;
      const t = byKey.get(b.dataset.ring); if (!t) return;
      preview(t.key);
      if (!t.unlocked) { say('Preview Only. ' + (t.how || ''), 'lock', !t.collector); return; }
      if (t.key === savedKey) { say('You’re Already Wearing ' + t.name + '.', 'ok'); return; }
      saveRing(root, data, t, b);
    };
  }
  async function saveRing(root, data, t, btn) {
    const box = root.querySelector('.cbp-rings');
    const st = box && box.querySelector('.cbp-ring-status');
    if (st) { st.className = 'cbp-ring-status is-wait'; st.textContent = 'Saving…'; }
    btn.setAttribute('aria-busy', 'true');
    try {
      const r = await fetch('/api/rewards', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action: 'ring', ring: t.key === 'default' ? null : t.key }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.rings) throw new Error(d.error || 'Could Not Save. Try Again.');
      data.rings = d.rings; data.ring = d.ring; data.pass = d.pass || data.pass;
      ringPv.key = undefined;
      frame(root.querySelector('[data-rw-avatar]'), d.ring || (d.pass && d.pass.tier) || null, { small: false });
      if (window.CardbitRewardsNav) window.CardbitRewardsNav.update({ ring: d.ring, pass: d.pass });
      ringPanel(root, data);
      const b2 = root.querySelector('.cbp-rings [data-ring="' + t.key + '"]'); if (b2) b2.focus({ preventScroll: true });
      const s2 = root.querySelector('.cbp-ring-status'); if (s2) { s2.className = 'cbp-ring-status is-ok'; s2.innerHTML = CHECK_SVG + '<span>Saved. You’re Wearing ' + esc(t.name) + '.</span>'; }
    } catch (e) {
      btn.removeAttribute('aria-busy');
      if (st) { st.className = 'cbp-ring-status is-err'; st.textContent = e.message; }
      ringPanel(root, data);
      const s2 = root.querySelector('.cbp-ring-status'); if (s2) { s2.className = 'cbp-ring-status is-err'; s2.textContent = e.message; }
    }
  }

  // My Opening Style: sleeve + reveal effect, with a live preview of both. Saves straight to /api/rewards
  // and redraws this part only. Locked choices still preview (preview only, nothing saved).
  // Redesign (Trevor, Dec 7 2026: "This needs to look better and be easier to understand"): each tab gets its own
  // heading and one-line explanation, a perk banner up top for non-members, a bigger stage that names what is
  // playing right on it (and whether it's Equipped, a Preview or Pro Only), a labeled Card Rarity control, and
  // picture tiles (BitBot face on a ring of the effect's colours, effect name, BitBot name) instead of text pills.
  // The tile being previewed is outlined; the one saved on the account says Equipped.
  const ELEMENT = { card: 'Card Sparks', gold: 'Gold Coins', holo: 'Holo Prisms', fire: 'Flames', water: 'Splash', grass: 'Leaves', electric: 'Bolts', ice: 'Snowflakes', crystal: 'Crystal Shards', ghost: 'Ghost Wisps', wind: 'Gusts', dragon: 'Dragon Fire', earth: 'Rock Chips', sound: 'Music Notes', toxic: 'Slime Bubbles', bug: 'Pixel Bugs', fighting: 'Impact Stars', steel: 'Hex Bolts', night: 'Moons And Stars', psychic: 'Mind Rings', shadow: 'Shadow Flames', mythic: 'Mythic Stars' };
  const RARITIES = [['Common', 0], ['Rare', 2], ['Epic', 3], ['Legendary', 4]];
  // Still BitBot faces (characters are idle by default; Dec 1 2026).
  const STILL = (id) => '/site/img/pass/emotes/still/' + id + '-hype.svg';
  const pv = { sleeve: undefined, reveal: undefined, rk: 2, player: null, seen: false };
  function stylePanel(panel, st, icons, iconId) {
    let box = panel.querySelector('.cbp-style');
    if (!box) { box = document.createElement('div'); box.className = 'cbp-style'; }
    panel.append(box);
    const p = plan();
    const charOf = (id) => st.characters.find((c) => c.id === id) || null;
    const fxName = (c) => (c ? ELEMENT[c.element] || c.name : 'No Effect');
    const faceOf = (id) => icons[id] || STILL(id);
    const ring = (c) => { const k = (c && c.colors && c.colors.length ? c.colors : ['#2EE6F0', '#2EE6F0', '#fff']); return 'conic-gradient(' + k[0] + ',' + (k[1] || k[0]) + ',' + (k[2] || k[0]) + ',' + k[0] + ')'; };
    // What the preview shows: the last thing picked or previewed, else what's saved.
    if (pv.sleeve === undefined) pv.sleeve = st.sleeve;
    if (pv.reveal === undefined) pv.reveal = st.reveal;
    const autoId = st.autoReveal;
    const autoChar = autoId ? charOf(autoId) : null;
    box.innerHTML =
      '<div class="cbp-st-head">' +
        '<h3 class="cbp-only-fx">Reveal Effect</h3><h3 class="cbp-only-sl">Card Sleeve</h3>' +
        '<p class="cbp-only-fx">The Burst That Plays Around Each Card as It Flips in Your Openings. Rarer Cards Get Bigger Bursts.</p>' +
        '<p class="cbp-only-sl">The Cover on Each Card Before It Prints in Your Openings.</p>' +
        '<p class="cbp-st-small">Only You See It, and It Never Changes What You Pull.</p>' +
      '</div>' +
      (st.unlocked ? '' :
        '<div class="cbp-st-lock"><div><b>' + esc(p.name) + ' Pro and Ultimate Perk</b><span>Try Every Style Here for Free. Join to Use One in Your Openings.<span class="cbp-only-sl"> Gold Legendary Is Ultimate Only.</span></span></div>' +
        '<a class="cbp-st-join" href="' + esc(p.path) + '">See ' + esc(p.name) + '</a></div>') +
      '<div class="cbp-pv" role="group" aria-label="Opening Preview">' +
        '<div class="cbp-pv-stage" role="button" tabindex="0" aria-label="Replay Preview"><canvas aria-hidden="true"></canvas>' +
          '<span class="cbp-pv-badge"></span>' +
          '<div class="cbp-pv-card"><div class="cbp-pv-face"><img alt="" hidden><b>Sample Card</b></div><img class="cbp-pv-sleeve" alt="" hidden><i class="cbp-pv-line"></i></div>' +
          '<div class="cbp-pv-cap"><small class="cbp-pv-kick">Now Previewing</small><b class="cbp-pv-title"></b><small class="cbp-pv-sub"></small></div>' +
          '<span class="cbp-pv-tap" aria-hidden="true">Tap to Replay</span>' +
        '</div>' +
        '<div class="cbp-pv-side">' +
          '<ol class="cbp-pv-steps">' +
            '<li class="cbp-only-fx">Tap an Effect Below to Preview It.</li><li class="cbp-only-sl">Tap a Sleeve Below to Preview It.</li>' +
            '<li class="cbp-only-fx">Switch the Rarity to See How Big It Gets.</li><li class="cbp-only-sl">Watch It Print Away to Show the Card.</li>' +
            '<li>' + (st.unlocked ? 'Your Pick Saves Right Away.' : 'Join ' + esc(p.name) + ' Pro to Use It in Your Openings.') + '</li>' +
          '</ol>' +
          '<div class="cbp-pv-rkwrap cbp-only-fx"><p class="cbp-pv-label" id="cbp-rk-label">Card Rarity</p><div class="cbp-pv-rk" role="group" aria-labelledby="cbp-rk-label"></div></div>' +
          '<button type="button" class="cbp-pv-play">Replay Preview</button>' +
          '<p class="cbp-note cbp-msg" role="status" aria-live="polite"></p>' +
          '<p class="cbp-pv-fine">Previews Are Free. They Spend No Cardbits and Award No Card.' + (reduce() ? ' Your Device Asks for Reduced Motion, So This Shows a Still and Your Openings Skip the Effect.' : '') + '</p>' +
        '</div>' +
      '</div>' +
      '<h4 class="cbp-st-pick cbp-only-sl">Pick a Sleeve</h4><div class="cbp-sleeves cbp-only-sl" role="group" aria-label="Card Sleeve"></div>' +
      '<h4 class="cbp-st-pick cbp-only-fx">Pick an Effect</h4><div class="cbp-fxs cbp-only-fx" role="group" aria-label="Reveal Effect"></div>';
    const msg = box.querySelector('.cbp-msg');
    const say = (text, kind) => { msg.textContent = text; msg.className = 'cbp-note cbp-msg' + (kind ? ' is-' + kind : ''); };
    const lockText = (ult) => ult ? 'Gold Legendary Is for ' + p.name + ' Ultimate Members.' : 'Opening Styles Are for ' + p.name + ' Pro and Ultimate Members.';

    // Preview
    const stage = box.querySelector('.cbp-pv-stage');
    const shownReveal = () => (pv.reveal === 'off' ? null : charOf(pv.reveal || autoId));
    const sleeveOf = (id) => (id ? st.sleeves.find((s) => s.id === id) || null : null);
    function describe() {
      const tab = (panel.closest('[data-rw-icon-panel]') || {}).dataset;
      const onSleeve = tab && tab.rwTab === 'sleeve';
      const c = shownReveal();
      const s = sleeveOf(pv.sleeve);
      let title, sub, saved, locked;
      if (onSleeve) {
        title = s ? s.name + ' Sleeve' : 'No Sleeve';
        sub = s ? (s.unlocked ? 'Covers the Card Until It Prints' : s.ultimate ? 'Ultimate Only' : 'Pro and Ultimate') : 'The Card Shows Right Away';
        saved = st.unlocked && (pv.sleeve || null) === (st.sleeve || null);
        locked = s ? !s.unlocked : !st.unlocked;
      } else {
        title = pv.reveal === null ? 'Match My Icon' : fxName(c);
        sub = pv.reveal === 'off' ? 'Just the Card, No Burst' : c ? (pv.reveal === null ? c.name + ' · ' + fxName(c) : 'From ' + c.name) : 'Pick a BitBot Icon to Get One';
        saved = st.unlocked && (pv.reveal === undefined ? null : pv.reveal) === st.reveal;
        locked = !st.unlocked;
      }
      box.querySelector('.cbp-pv-title').textContent = title;
      box.querySelector('.cbp-pv-sub').textContent = sub;
      const badge = box.querySelector('.cbp-pv-badge');
      badge.textContent = saved ? 'Equipped' : locked ? (onSleeve && s && s.ultimate ? 'Ultimate Only' : 'Pro and Ultimate') : 'Not Saved Yet';
      badge.className = 'cbp-pv-badge ' + (saved ? 'is-on' : locked ? 'is-lock' : 'is-try');
      // Outline the tile being previewed.
      box.querySelectorAll('[data-style-key]').forEach((b) => {
        const k = b.dataset.styleKey;
        b.classList.toggle('is-pv', k === 'sleeve:' + (pv.sleeve || 'none') || k === 'fx:' + (pv.reveal === null ? 'auto' : pv.reveal));
      });
    }
    const rkBox = box.querySelector('.cbp-pv-rk');
    for (const [name, rk] of RARITIES) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.dataset.rk = String(rk); b.setAttribute('aria-pressed', String(pv.rk === rk));
      b.addEventListener('click', () => { pv.rk = rk; rkBox.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); play(); });
      rkBox.append(b);
    }
    const current = (rest) => {
      const c = shownReveal();
      const s = sleeveOf(pv.sleeve);
      return { rest, sleeve: s ? s.url : null, reveal: c ? { element: c.element, colors: c.colors || [] } : null, rk: pv.rk, face: faceOf(c ? c.id : 'latch') };
    };
    function play() {
      pv.seen = true;
      describe();
      if (pv.player) pv.player.stop();
      pv.player = previewPlayer(stage, current(false));
    }
    box.querySelector('.cbp-pv-play').addEventListener('click', play);
    stage.addEventListener('click', play);
    stage.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); } });

    async function save(body, okText) {
      say('Saving…', 'wait');
      try {
        const r = await fetch('/api/rewards', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(Object.assign({ action: 'style' }, body)) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.style) throw new Error(d.error || 'Could Not Save. Try Again.');
        const keep = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.styleKey : null;
        stylePanel(panel, d.style, icons, iconId);
        const m = panel.querySelector('.cbp-msg'); if (m) { m.textContent = okText; m.className = 'cbp-note cbp-msg is-ok'; }
        if (keep) panel.querySelector('[data-style-key="' + keep + '"]')?.focus({ preventScroll: true });
      } catch (e) { say(e.message, 'err'); }
    }
    const opt = (key, label, inner, lock, pressed, cls) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = cls + (lock ? ' is-locked' : ''); b.dataset.styleKey = key;
      b.setAttribute('aria-pressed', String(pressed)); b.innerHTML = inner;
      b.setAttribute('aria-label', label + (lock ? ', Locked, Tap to Preview' : pressed ? ', Equipped' : ''));
      return b;
    };
    const pick = (b, lock, apply, body, okText, previewText) => b.addEventListener('click', () => {
      apply(); play();
      if (lock) { say('Previewing ' + previewText + '. ' + lock, 'lock'); return; }
      if (b.getAttribute('aria-pressed') === 'true') { say(previewText + ' Is Already Equipped.', 'ok'); return; }
      save(body, okText);
    });
    const tag = (on, text, cls) => (on ? '<em class="cbp-tag is-on">Equipped</em>' : text ? '<em class="cbp-tag ' + (cls || '') + '">' + esc(text) + '</em>' : '');

    // Sleeves
    const sl = box.querySelector('.cbp-sleeves');
    const noLock = st.unlocked ? '' : lockText(false);
    const noneOn = st.unlocked && !st.sleeve;
    const none = opt('sleeve:none', 'No Sleeve', '<span class="cbp-none">None</span><b>No Sleeve</b>' + tag(noneOn), noLock, noneOn, 'cbp-sleeve');
    pick(none, noLock, () => { pv.sleeve = null; }, { sleeve: null }, 'Saved. No Sleeve on Your Openings.', 'No Sleeve'); sl.append(none);
    for (const s of st.sleeves) {
      const lock = s.unlocked ? '' : lockText(s.ultimate);
      const on = st.sleeve === s.id;
      const b = opt('sleeve:' + s.id, s.name + ' Sleeve', '<span class="cbp-sleeve-art"><img alt="" src="' + esc(s.url) + '" loading="lazy"></span><b>' + esc(s.name) + '</b>' + tag(on, s.ultimate ? 'Ultimate' : '', 'is-ult'), lock, on, 'cbp-sleeve' + (s.ultimate ? ' is-ult' : ''));
      pick(b, lock, () => { pv.sleeve = s.id; }, { sleeve: s.id }, 'Saved. Your Openings Use the ' + s.name + ' Sleeve.', 'the ' + s.name + ' Sleeve');
      sl.append(b);
    }

    // Reveal effects
    const fx = box.querySelector('.cbp-fxs');
    const fxLock = st.unlocked ? '' : lockText(false);
    const tile = (key, label, art, name, who, on, cls) => opt(key, label, '<span class="cbp-fxt-art">' + art + '</span><b>' + esc(name) + '</b><small>' + esc(who) + '</small>' + tag(on), fxLock, on, 'cbp-fxt' + (cls ? ' ' + cls : ''));
    const face = (c) => '<i style="background:' + ring(c) + '"></i><img alt="" src="' + esc(faceOf(c.id)) + '" loading="lazy">';
    const autoOn = st.unlocked && st.reveal === null;
    const auto = tile('fx:auto', 'Match My Icon' + (autoChar ? ', ' + autoChar.name + ' ' + fxName(autoChar) : ''), autoChar ? face(autoChar) : '<i class="is-none"></i>', 'Match My Icon', autoChar ? autoChar.name : 'Changes With Your Icon', autoOn, 'is-auto');
    pick(auto, fxLock, () => { pv.reveal = null; }, { reveal: null }, 'Saved. Your Reveal Effect Matches Your Icon.', 'Match My Icon'); fx.append(auto);
    for (const c of st.characters) {
      const on = st.unlocked && st.reveal === c.id;
      const b = tile('fx:' + c.id, fxName(c) + ' From ' + c.name, face(c), fxName(c), c.name, on);
      pick(b, fxLock, () => { pv.reveal = c.id; }, { reveal: c.id }, 'Saved. Your Reveal Effect Is ' + c.name + ' ' + fxName(c) + '.', c.name + ' ' + fxName(c)); fx.append(b);
    }
    const offOn = st.unlocked && st.reveal === 'off';
    const off = tile('fx:off', 'No Effect', '<i class="is-none"></i><span class="cbp-fxt-off">Off</span>', 'No Effect', 'Just the Card', offOn, 'is-off');
    pick(off, fxLock, () => { pv.reveal = 'off'; }, { reveal: 'off' }, 'Saved. Reveal Effect Off.', 'No Effect'); fx.append(off);

    describe();
    if (pv.player) pv.player.stop();
    pv.player = previewPlayer(stage, current(true)); // resting state (sleeve on the card); Replay, a tap or a pick starts it
    // Play once by itself the first time the stage comes into view (opening the Sleeve or Reveal tab), so members
    // see what it does without hunting for a button. Tab switches also re-label the stage for that tab.
    box.cbpPlay = play; box.cbpDescribe = describe;
    if (window.IntersectionObserver && !box.cbpIo) {
      box.cbpIo = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting && !pv.seen && !reduce()) box.cbpPlay(); }, { threshold: 0.5 });
    }
    if (box.cbpIo) { box.cbpIo.disconnect(); box.cbpIo.observe(stage); }
    const sec = panel.closest('[data-rw-icon-panel]');
    if (sec && window.MutationObserver && !box.cbpMo) {
      box.cbpMo = new MutationObserver(() => box.cbpDescribe());
      box.cbpMo.observe(sec, { attributes: true, attributeFilter: ['data-rw-tab'] });
    }
  }

  /* Pack Pass reveal effect engine, shared by the real opening (public/site/js/cardbit-site-decode.js) and the
     My Opening Style preview below, so what members preview is what they get.
     Trevor (Nov 30): "make the reveal animation effects a lot more noticeable". Each reveal now has a colour
     flash, thick shockwave rings, a glowing aura around the card, a big first burst and a stream that keeps
     pouring off the card for a second or more, all in the BitBot's element and colours. Everything grows with
     the card's rarity (rk 0 Common .. 4 Legendary). Particles are drawn with additive blending and a cached
     soft glow sprite, so they stay bright without per-particle shadowBlur.
     fx.burst(reveal, rk, L) starts one; fx.step(g, L, draw) advances a frame (draw=false only moves it,
     for a reduced-motion still) and returns true while anything is left. L = { cx, cy, cw, ch, w, h }:
     card centre/size and stage size in CSS pixels. fx.shake is a suggested screen shake for the host. */
  function revealFx() {
    const rnd = (a, b) => a + Math.random() * (b - a), parts = [], rings = [], glows = {};
    let flash = 0, flashCol = '#fff', aura = 0, auraCol = '#fff', auraMax = 1, emit = null;
    const fx = { shake: 0, burst, step, clear() { parts.length = rings.length = 0; flash = aura = 0; emit = null; fx.shake = 0; } };
    const glow = c => { // soft round glow sprite per colour
      if (glows[c]) return glows[c];
      const s = document.createElement('canvas'); s.width = s.height = 64; const x = s.getContext('2d');
      const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, c); gr.addColorStop(.35, c); gr.addColorStop(1, 'rgba(0,0,0,0)');
      x.globalAlpha = .55; x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return (glows[c] = s);
    };
    function spawn(el, cols, L, rk, i, fromEdge) {
      const I = 1 + rk * .28, sc = Math.max(.8, L.ch / 240), a = rnd(0, Math.PI * 2), sp = rnd(2.5, 8) * I;
      // start on the card's outline so the burst reads as coming off the card
      const ex = L.cx + Math.max(-1, Math.min(1, Math.cos(a) * 1.4)) * L.cw / 2, ey = L.cy + Math.max(-1, Math.min(1, Math.sin(a) * 1.4)) * L.ch / 2;
      const p = { el, x: ex, y: ey, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(55, 105) * (1 + rk * .1), age: 0, r: rnd(4.5, 11) * sc * (1 + rk * .12), rot: rnd(0, 6), vr: rnd(-.25, .25), col: cols[i % cols.length] };
      if (fromEdge) { p.vx *= .55; p.vy *= .55; p.life *= .8; }
      if (el === 'fire' || el === 'dragon' || el === 'shadow') { p.x = L.cx + rnd(-.55, .55) * L.cw; p.y = fromEdge ? L.cy + L.ch * rnd(.2, .5) : ey; p.vy = -rnd(2.5, 7) * I; p.vx = rnd(-2.2, 2.2); p.r *= 1.15; }
      if (el === 'ghost') { p.vy = -rnd(.6, 2.2); p.vx = rnd(-1.6, 1.6); p.r *= 2.4; p.life = rnd(80, 130); }
      if (el === 'ice') { if (fromEdge) { p.x = L.cx + rnd(-1, 1) * L.w * .5; p.y = L.cy - L.h * rnd(.1, .55); p.vx = rnd(-1, 1); p.vy = rnd(1, 2.4); } else { p.vx *= .7; } p.life = rnd(90, 140); p.r *= 1.2; }
      if (el === 'grass') { p.vx *= .8; p.vy = rnd(-5, 1); }
      if (el === 'wind') { p.ang = a; p.rad = L.ch * rnd(.35, .6); p.spd = rnd(.06, .12) * (Math.random() < .5 ? -1 : 1); p.len = rnd(.5, 1.2); p.lw = rnd(3, 7) * sc; p.grow = rnd(1.8, 3.4); }
      if (el === 'electric' && i % (fromEdge ? 6 : 3) === 0) { p.bolt = 1; p.life = rnd(9, 16); p.x = ex; p.y = ey; p.reach = L.ch * rnd(.35, .8) * I; }
      parts.push(p);
    }
    function burst(rv, rk, L) {
      if (!rv) return; rk = Math.max(0, Math.min(4, rk | 0));
      const el = rv.element, cols = rv.colors && rv.colors.length ? rv.colors : ['#2EE6F0', '#2EE6F0', '#fff'];
      const n = [44, 66, 100, 150, 220][rk];
      for (let i = 0; i < n && parts.length < 520; i++) spawn(el, cols, L, rk, i, false);
      flash = [.35, .45, .6, .75, .9][rk]; flashCol = cols[0];
      aura = auraMax = [.6, .75, .9, 1, 1][rk]; auraCol = cols[0];
      const big = Math.max(L.w, L.h);
      rings.push({ r: L.ch * .3, max: big * .75, a: 1, w: 10 + rk * 3, c: cols[0] });
      if (rk >= 1 || el === 'water' || el === 'crystal' || el === 'holo') rings.push({ r: L.ch * .2, max: big * .55, a: .9, w: 6 + rk * 2, c: cols[1] || '#fff', delay: 6 });
      if (rk >= 3 || el === 'dragon' || el === 'electric') rings.push({ r: L.ch * .15, max: big * .95, a: .85, w: 4 + rk * 2, c: cols[2] || '#fff', delay: 12 });
      emit = { el, cols, rk, left: [50, 65, 85, 110, 140][rk], rate: [2, 3, 4, 5, 7][rk], i: 0 };
      fx.shake = [0, 2, 5, 9, 14][rk];
    }
    function step(g, L, draw) {
      if (emit) { for (let j = 0; j < emit.rate && parts.length < 520; j++) spawn(emit.el, emit.cols, L, emit.rk, emit.i++, true); if (--emit.left <= 0) emit = null; }
      if (draw) { g.save(); g.globalCompositeOperation = 'lighter'; }
      if (flash > .01) { if (draw) { g.globalAlpha = flash; const gr = g.createRadialGradient(L.cx, L.cy, 0, L.cx, L.cy, Math.max(L.w, L.h) * .75); gr.addColorStop(0, flashCol); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, L.w, L.h); } flash *= .9; }
      // Everything below stays off the card itself, so it reads as pouring out from behind it and the card stays clear.
      if (draw) { g.save(); g.beginPath(); g.rect(0, 0, L.w, L.h); g.rect(L.cx - L.cw / 2 + 2, L.cy - L.ch / 2 + 2, L.cw - 4, L.ch - 4); g.clip('evenodd'); }
      if (aura > .01) {
        if (draw) { // glow ring around the card's outline, hollow in the middle so the card stays readable
          const pulse = .8 + .2 * Math.sin(Date.now() / 90), R = Math.hypot(L.cw, L.ch) * .5;
          g.globalAlpha = aura * pulse; const gr = g.createRadialGradient(L.cx, L.cy, R * .55, L.cx, L.cy, R * 1.6);
          gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(.25, auraCol); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, L.w, L.h);
        }
        aura -= auraMax / (emit ? 400 : 60);
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i]; if (r.delay > 0) { r.delay--; continue; }
        r.r += (r.max - r.r) * .08 + 2.5; r.a -= .02; if (r.a <= 0) { rings.splice(i, 1); continue; }
        if (draw) { g.globalAlpha = r.a; g.strokeStyle = r.c; g.lineWidth = r.w * r.a + 1; g.beginPath(); g.arc(L.cx, L.cy, r.r, 0, 7); g.stroke(); g.globalAlpha = r.a * .35; g.lineWidth = r.w * 2.6 * r.a; g.stroke(); }
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]; p.age++; if (p.age >= p.life) { parts.splice(i, 1); continue; }
        const k = p.age / p.life, al = k < .7 ? 1 : 1 - (k - .7) / .3, el = p.el;
        if (el === 'wind') p.ang += p.spd; else if (!p.bolt) { p.x += p.vx; p.y += p.vy; p.rot += p.vr; }
        if (el === 'gold' || el === 'water' || el === 'card' || el === 'holo' || el === 'crystal') p.vy += .14;
        if (el === 'grass') { p.vy += .06; p.vx += Math.sin(p.age * .1) * .18; }
        if (el === 'ice') p.vy += .015;
        if (el === 'fire' || el === 'dragon' || el === 'shadow') { p.vx *= .97; p.vy *= .99; }
        if (el !== 'wind' && !p.bolt) { p.vx *= .99; }
        if (!draw) continue;
        g.globalAlpha = al; g.fillStyle = g.strokeStyle = p.col;
        if (el === 'wind') { const rad = p.rad + p.age * p.grow; g.lineCap = 'round'; g.globalAlpha = al * .35; g.lineWidth = p.lw * 2.5; g.beginPath(); g.arc(L.cx, L.cy, rad, p.ang, p.ang + p.len); g.stroke(); g.globalAlpha = al; g.lineWidth = p.lw; g.stroke(); continue; }
        if (p.bolt) { // jagged bolt from the card edge outwards, drawn wide and soft then thin and white
          const dx = p.x - L.cx, dy = p.y - L.cy, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, pts = [[p.x, p.y]];
          for (let j = 1; j <= 7; j++) pts.push([p.x + ux * p.reach * j / 7 + rnd(-1, 1) * p.reach * .12, p.y + uy * p.reach * j / 7 + rnd(-1, 1) * p.reach * .12]);
          g.lineJoin = 'round'; g.beginPath(); pts.forEach((q, j) => j ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]));
          g.globalAlpha = al * .45; g.lineWidth = 9; g.stroke(); g.globalAlpha = al; g.lineWidth = 3; g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = 1.4; g.stroke(); continue;
        }
        const r = p.r, gs = r * (el === 'ghost' ? 2 : el === 'ice' || el === 'fire' || el === 'dragon' ? 2.8 : 4.2);
        g.globalAlpha = al * (el === 'ghost' ? .22 : .7); g.drawImage(glow(p.col), p.x - gs / 2, p.y - gs / 2, gs, gs);
        g.globalAlpha = al; g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
        switch (el) {
          case 'card': g.fillRect(-r * .7, -r, r * 1.4, r * 2); g.strokeStyle = '#fff'; g.lineWidth = 1.2; g.strokeRect(-r * .7, -r, r * 1.4, r * 2); break;
          case 'gold': g.beginPath(); g.ellipse(0, 0, r, Math.max(.6, r * Math.abs(Math.cos(p.age * .2))), 0, 0, 7); g.fill(); break;
          case 'holo': g.fillStyle = 'hsl(' + ((p.age * 8 + p.x) % 360) + ' 95% 70%)'; g.beginPath(); g.moveTo(0, -r * 1.2); g.lineTo(r * .8, 0); g.lineTo(0, r * 1.2); g.lineTo(-r * .8, 0); g.fill(); break;
          case 'water': g.beginPath(); g.moveTo(0, -r * 1.4); g.quadraticCurveTo(r, r * .4, 0, r); g.quadraticCurveTo(-r, r * .4, 0, -r * 1.4); g.fill(); break;
          case 'grass': g.beginPath(); g.ellipse(0, 0, r * 1.4, r * .6, 0, 0, 7); g.fill(); break;
          case 'ice': g.lineWidth = Math.max(2, r * .28); g.lineCap = 'round'; for (let j = 0; j < 3; j++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(-r, 0); g.lineTo(r, 0); g.stroke(); } break;
          case 'crystal': g.beginPath(); g.moveTo(0, -r * 1.6); g.lineTo(r * .65, r); g.lineTo(-r * .65, r); g.fill(); break;
          case 'ghost': { g.globalAlpha = al * .4; const gr = g.createRadialGradient(0, 0, 0, 0, 0, r); gr.addColorStop(0, p.col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); break; }
          case 'electric': g.fillRect(-r * .35, -r * .35, r * .7, r * .7); break;
          // Wave 2 BitBots (Dec 4 2026)
          case 'earth': g.beginPath(); g.moveTo(-r * .8, -r * .5); g.lineTo(0, -r); g.lineTo(r * .9, -r * .4); g.lineTo(r * .7, r * .7); g.lineTo(-r * .6, r * .8); g.fill(); break;
          case 'sound': g.beginPath(); g.ellipse(-r * .2, r * .5, r * .55, r * .4, -.4, 0, 7); g.fill(); g.fillRect(r * .25, -r * 1.1, r * .22, r * 1.6); break;
          case 'toxic': case 'psychic': g.lineWidth = Math.max(2, r * .3); g.strokeStyle = p.col; g.beginPath(); g.arc(0, 0, r * .8, 0, 7); g.stroke(); break;
          case 'bug': g.beginPath(); g.ellipse(0, 0, r * .55, r * .8, 0, 0, 7); g.fill(); break;
          case 'steel': g.beginPath(); for (let j = 0; j < 6; j++) { const a = j * Math.PI / 3; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); break;
          case 'fighting': case 'night': case 'mythic': g.beginPath(); for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4, rr = j % 2 ? r * .4 : r * 1.1; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.fill(); break;
          default: g.beginPath(); g.arc(0, 0, r * (1 - k * .6), 0, 7); g.fill(); // fire, dragon
        }
        g.restore();
      }
      if (draw) { g.restore(); g.restore(); }
      return !!(emit || parts.length || rings.length || flash > .01 || aura > .01);
    }
    return fx;
  }

  /* Reveal preview: the shared engine above on a small stage. The sleeve covers the sample card, a print line
     wipes it off, then the effect plays over and around the card, as in a real opening.
     Reduced motion: no animation, a still of the effect instead. */
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function previewPlayer(stage, o) {
    const cv = stage.querySelector('canvas'), card = stage.querySelector('.cbp-pv-card');
    const sleeve = card.querySelector('.cbp-pv-sleeve'), face = card.querySelector('.cbp-pv-face img');
    const g = cv.getContext('2d'); const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = stage.clientWidth, H = stage.clientHeight; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    let stopped = false, raf = 0; const timers = [];
    card.classList.remove('is-printing', 'is-shown'); card.style.transform = '';
    if (face && o.face) { face.src = o.face; face.hidden = false; }
    sleeve.hidden = !o.sleeve; if (o.sleeve) sleeve.src = o.sleeve;
    if (o.rest) return { stop() {} };
    // The card sits above the stage caption, so centre the effect on the card itself, not the stage.
    const L = { cx: card.offsetLeft + card.offsetWidth / 2, cy: card.offsetTop + card.offsetHeight / 2, cw: card.offsetWidth, ch: card.offsetHeight, w: W, h: H }, fx = revealFx();
    if (reduce()) {
      // Still frame: the card face up with the effect a little way in.
      card.classList.add('is-shown'); sleeve.hidden = true;
      if (o.reveal) { fx.burst(o.reveal, o.rk, L); for (let i = 0; i < 16; i++) fx.step(g, L, false); fx.step(g, L, true); }
      return { stop() {} };
    }
    const loop = () => {
      if (stopped) return; g.clearRect(0, 0, W, H);
      const more = fx.step(g, L, true);
      if (fx.shake > .3) { card.style.transform = 'translate(' + ((Math.random() - .5) * fx.shake).toFixed(1) + 'px,' + ((Math.random() - .5) * fx.shake).toFixed(1) + 'px)'; fx.shake *= .88; } else card.style.transform = '';
      if (more) raf = requestAnimationFrame(loop); else g.clearRect(0, 0, W, H);
    };
    timers.push(setTimeout(() => { if (stopped) return; card.classList.add('is-printing'); }, o.sleeve ? 450 : 80));
    timers.push(setTimeout(() => { if (stopped) return; card.classList.add('is-shown'); fx.burst(o.reveal, o.rk, L); loop(); }, o.sleeve ? 1150 : 500));
    return { stop() { stopped = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf); g.clearRect(0, 0, W, H); card.style.transform = ''; } };
  }

  window.CardbitPass = { frame, html, wrap, picker, revealFx, frames: cfg.frames, framesSm: cfg.framesSm };
})();
