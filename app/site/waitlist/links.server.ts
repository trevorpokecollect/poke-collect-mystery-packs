// cardbit.com/links: the Instagram bio link page (Trevor, Nov 25 2026). The new @cardbitshop account can't add
// bio links, so this one page holds them all. Never gated by coming-soon mode; ad pixels stay consent-gated
// through pulseTag(). Styling reuses the waitlist sheet (tokens, buttons, brand colors).
import { assetUrl, pulseTag, shareMeta, SITE_SECURITY_HEADERS } from "../shell.server";
import { robotsTags } from "../seo.server";
import { fastUrl } from "../fast-assets";
import { FOUNDING_TOTAL, waitlistOn } from "./waitlist.server";
import { SOCIALS } from "./page.server";
import cssSource from "../../../public/site/waitlist/waitlist.css?raw";
import { FAVICON_TAGS } from "../core/favicon";

// Speed pass (Dec 1 2026): the waitlist sheet is inlined (no render-blocking request) and images/fonts use the
// right-sized copies in public/site/fast/.
const CSS_INLINE = cssSource.replace(/<\//g, "<\\/");
const n = (x: number) => x.toLocaleString("en-US");

const STYLE = `
.lk { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; align-items: center; padding: 28px 16px 0; position: relative; overflow: hidden; }
.lk main { width: 100%; max-width: 440px; display: flex; flex-direction: column; align-items: center; text-align: center; flex: 1; }
.lk-logo img { width: 150px; height: auto; margin: 0 auto 14px; }
.lk-latch { width: 150px; height: auto; margin: 4px auto 6px; filter: drop-shadow(0 18px 30px rgba(0, 230, 225, .28)); animation: lk-bob 3.6s ease-in-out infinite; }
@keyframes lk-bob { 50% { transform: translateY(-6px) rotate(-2deg); } }
.lk h1 { margin: 6px 0 6px; font: 800 30px/1.05 var(--display); letter-spacing: -.015em; text-wrap: balance; }
.lk-lede { margin: 0 0 22px; color: var(--muted); font-size: 16px; }
.lk-lede b { color: var(--apricot); }
.lk-list { width: 100%; display: grid; gap: 12px; margin: 0 0 26px; padding: 0; list-style: none; }
.lk-list a { width: 100%; min-height: 58px; font-size: 17px; border-radius: 16px; }
.lk-list .wl-social__btn { justify-content: center; }
/* Poke-Collect buttons wear Poke-Collect's own look: its dark card, red #e22f39, Outfit, and the mascot emblem. */
.lk-pchead { margin: 10px 0 -2px; font: 800 12px/1 var(--display); letter-spacing: .14em; text-transform: uppercase; color: #ff6b73; }
.lk-list a.lk-pc { display: flex; align-items: center; gap: 14px; min-height: 70px; padding: 12px 14px 12px 12px; text-align: left; text-decoration: none; color: #fff; background: #12161d; border: 1px solid rgba(255, 255, 255, .14); border-radius: 16px; transition: transform .15s ease, border-color .15s ease, background .15s ease; }
.lk-list a.lk-pc:hover { background: #171c24; border-color: rgba(255, 255, 255, .28); }
.lk-list a.lk-pc:active { transform: scale(.985); }
.lk-list a.lk-pc--red { background: linear-gradient(135deg, #e22f39, #b81d27); border-color: rgba(255, 255, 255, .18); box-shadow: 0 14px 34px -14px rgba(226, 47, 57, .75); }
.lk-list a.lk-pc--red:hover { background: linear-gradient(135deg, #f2434d, #c8222d); }
.lk-pc__ic { flex: none; width: 46px; height: 46px; border-radius: 12px; display: flex; align-items: center; justify-content: center; background: #171c24; border: 1px solid rgba(255, 255, 255, .08); }
.lk-pc--red .lk-pc__ic { background: rgba(255, 255, 255, .14); border-color: rgba(255, 255, 255, .2); }
.lk-pc__ic svg { width: 34px; height: 34px; }
.lk-pc__tx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.lk-pc__t { font: 800 17px/1.15 var(--display); letter-spacing: -.01em; }
.lk-pc__s { font: 400 13.5px/1.3 var(--body); color: #a6afba; }
.lk-pc--red .lk-pc__s { color: rgba(255, 255, 255, .85); }
.lk-pc__go { flex: none; width: 20px; height: 20px; color: #e22f39; transition: transform .15s ease; }
.lk-pc--red .lk-pc__go { color: #fff; }
.lk-list a.lk-pc:hover .lk-pc__go { transform: translateX(3px); }
.lk-list a.lk-pc:focus-visible { outline: 2px solid #4dfdff; outline-offset: 3px; }
.lk-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.lk-list .wl-social__btn svg { width: 22px; height: 22px; flex: none; }
.lk-list .wl-btn--primary { flex-direction: column; gap: 0; line-height: 1.15; min-height: 66px; }
.lk-list .wl-btn--primary small { font: 700 13px var(--body); opacity: .8; }
.lk .wl-foot { width: 100%; padding: 26px 16px 34px; margin-top: auto; }
@media (prefers-reduced-motion: reduce) { .lk-latch { animation: none; } }
`;

// Sister store links (Trevor, Dec 3 2026): the Poke-Collect shop and the Poke-Collect buylist for cards people already own.
const PC_UTM = "utm_source=cardbit&amp;utm_medium=referral&amp;utm_campaign=links";
export const PC_EMBLEM = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="12 10 176 162" aria-hidden="true"><defs><linearGradient id="pcg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF9AD5"/><stop offset=".35" stop-color="#9FEFFF"/><stop offset=".7" stop-color="#FFEE9A"/><stop offset="1" stop-color="#9CFFD9"/></linearGradient></defs><rect x="95" y="14" width="10" height="10" rx="1.5" fill="#FF9AD5"/><rect x="85" y="24" width="10" height="10" rx="1.5" fill="#FF9AD5"/><rect x="105" y="24" width="10" height="10" rx="1.5" fill="#FF9AD5"/><rect x="75" y="34" width="10" height="10" rx="1.5" fill="#4DFDFF"/><rect x="115" y="34" width="10" height="10" rx="1.5" fill="#FFE680"/><rect x="97" y="44" width="6" height="16" rx="3" fill="#F7F7F7"/><path d="M30 98 L19 74 L46 91 Z M170 98 L181 74 L154 91 Z" fill="url(#pcg)"/><ellipse cx="100" cy="113" rx="60" ry="56" fill="#E22F39"/><path d="M52 128 Q60 166 100 169 Q140 166 148 128 Q140 160 100 162 Q60 160 52 128Z" fill="#B91D2B"/><path d="M64 87 L88 87 L100 99 L112 87 L136 87 L131 71 Q100 60 69 71 Z" fill="url(#pcg)"/><path d="M60 92 L87 92 L100 105 L113 92 L140 92 Q150 92 150 102 L150 134 Q150 156 128 156 L72 156 Q50 156 50 134 L50 102 Q50 92 60 92 Z" fill="#0B0D12"/><rect x="71" y="111" width="19" height="24" rx="8" fill="#4DFDFF"/><rect x="110" y="111" width="19" height="24" rx="8" fill="#4DFDFF"/><path d="M68 106 L93 106 L93 115 L68 110 Z M132 106 L107 106 L107 115 L132 110 Z" fill="#0B0D12"/><path d="M89 142 Q100 150 111 142" fill="none" stroke="#F7F7F7" stroke-width="4.5" stroke-linecap="round"/><rect x="25" y="94" width="24" height="48" rx="12" fill="#F7F7F7"/><rect x="151" y="94" width="24" height="48" rx="12" fill="#F7F7F7"/><circle cx="37" cy="118" r="7.5" fill="#E22F39"/><circle cx="163" cy="118" r="7.5" fill="#E22F39"/></svg>`;
const PC_GO = `<svg class="lk-pc__go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`;
const PC_LINKS = [
  { href: `https://poke-collect.com/?${PC_UTM}`, label: "Shop Poke-Collect", note: "Singles, Sealed, Japanese and Plush", red: false },
  { href: `https://poke-collect.com/apps/buylist?${PC_UTM}`, label: "Sell Your Cards", note: "Poke-Collect Buylist. Cash or Credit", red: true },
]
  .map((x) => `<li><a class="lk-pc${x.red ? " lk-pc--red" : ""}" href="${x.href}" target="_blank" rel="noopener"><span class="lk-pc__ic">${PC_EMBLEM}</span><span class="lk-pc__tx"><span class="lk-pc__t">${x.label}</span><span class="lk-pc__s">${x.note}<span class="lk-sr"> (opens poke-collect.com in a new tab)</span></span></span>${PC_GO}</a></li>`)
  .join("\n        ");

export function linksPage(env: NodeJS.ProcessEnv = process.env): string {
  // Launch (Dec 4 2026): once coming-soon mode is off, the bio page sends people to the packs, not the waitlist.
  const live = !waitlistOn(env);
  const share = {
    title: "cardbit · Links",
    description: live
      ? "Rip real Pokémon packs online. Every pull is a real card you can keep, ship or sell back. Shop packs, join our Discord, Instagram and Facebook."
      : `Rip real Pokémon packs online. Join the Cardbit waitlist (Founding Collectors get ${n(FOUNDING_TOTAL)} Cardbits), our Discord, Instagram and Facebook.`,
    image: "cardbit-share.png",
    path: "/links",
  };
  const socials = ["discord", "instagram", "facebook"]
    .map((id) => SOCIALS.find((s) => s.id === id)!)
    .map((x) => `<li><a class="wl-social__btn wl-social__btn--${x.id}" href="${x.href}" target="_blank" rel="noopener" aria-label="${x.label} (opens in a new tab)">${x.icon}<span>${x.id === "discord" ? "Join Our Discord" : `Follow on ${x.name}`}</span></a></li>`)
    .join("\n        ");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#0b1114">
  ${robotsTags("/links", env)}
  <meta name="referrer" content="same-origin">
  <title>cardbit · Links</title>
  ${shareMeta(share, env)}
  ${FAVICON_TAGS}
  <link rel="preload" as="font" type="font/woff2" href="${assetUrl("cardbit-outfit-800-latin.woff2")}" crossorigin>
  <link rel="preload" as="image" href="${fastUrl("latch-cheer.webp")}" fetchpriority="high">
  <style>
    @font-face{font-family:'Cardbit Outfit';src:url('${assetUrl("cardbit-outfit-800-latin.woff2")}') format('woff2');font-weight:800;font-display:swap}
    @font-face{font-family:'Cardbit Atkinson';src:url('${fastUrl("atkinson.woff2")}') format('woff2');font-weight:200 800;font-display:swap}
  </style>
  <style>${CSS_INLINE}</style>
  <style>${STYLE}</style>
  ${pulseTag()}
</head>
<body class="wl lk">
  <div class="wl-aurora" aria-hidden="true"><i></i><i></i><i></i></div>
  <main>
    <a href="/" class="lk-logo" aria-label="cardbit home"><img src="${fastUrl("brand-lockup.webp")}" alt="cardbit" width="150" height="30"></a>
    <img class="lk-latch" src="${fastUrl("latch-cheer.webp")}" alt="" width="150" height="159" fetchpriority="high">
    <h1>Buy Real Pokémon Cards Online</h1>
    ${live
      ? `<p class="lk-lede">Every pull is a <b>real card</b>. Keep it, ship it or sell it back.</p>`
      : `<p class="lk-lede">Founding Collectors get <b>${n(FOUNDING_TOTAL)} Cardbits</b> at launch.</p>`}
    <ul class="lk-list">
        ${live
          ? `<li><a class="wl-btn wl-btn--primary" href="/packs?utm_source=instagram&amp;utm_medium=bio&amp;utm_campaign=links"><span>Shop Packs</span><small>cardbit.com</small></a></li>`
          : `<li><a class="wl-btn wl-btn--primary" href="/?utm_source=instagram&amp;utm_medium=bio&amp;utm_campaign=links#join"><span>Join the Waitlist</span><small>cardbit.com</small></a></li>`}
        ${socials}
        <li class="lk-pchead" aria-hidden="true">From Our Sister Store, Poke-Collect</li>
        ${PC_LINKS}
    </ul>
  </main>
  <footer class="wl-foot">
    <nav aria-label="Footer">
      <a href="/policies">Policies</a><a href="/official-rules">Official Rules</a><a href="mailto:Support@cardbit.com">Support@cardbit.com</a>
    </nav>
    <small>Pokémon is a trademark of its respective owners. Cardbit is not affiliated with or endorsed by The Pokémon Company.</small>
  </footer>
</body>
</html>`;
}

export function linksResponse(): Response {
  return new Response(linksPage(), {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...SITE_SECURITY_HEADERS },
  });
}
