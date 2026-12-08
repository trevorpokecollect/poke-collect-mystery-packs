/**
 * cardbit.com/partners (Trevor, Dec 4 2026): Cardbit's partners page. Poke-Collect (our sister store: its sealed
 * shelf first, then shop + buylist) and Whatnot (Poke-Collect's $25 invite credit, Poke-Collect's Whatnot Marketplace
 * and the streamers Poke-Collect trusts). Dec 8 2026 (Trevor): "promote the sealed products more"; Poke-Collect no longer
 * streams on Whatnot, so no copy mentions Poke-Collect live shows (it's still an affiliate with a Buy It Now marketplace). The Whatnot half follows Poke-Collect's own page (poke-collect.com/pages/trusted-sellers). Cardbit itself
 * does not stream or sell on Whatnot, so every Whatnot line is framed as Poke-Collect's.
 *
 * Read-only toward Poke-Collect: plain outbound links only. Seller pictures load from Whatnot's own image host (not
 * Poke-Collect's), with initials when one fails. Seller stats are a snapshot of Poke-Collect's page on Dec 4 2026.
 */
import { STYLES, assetUrl } from "./shell.server";
import { page, siteFooter, siteHeader, walletScript } from "./pages.server";
import { PC_EMBLEM } from "./waitlist/links.server";
import { WHATNOT_BONUS_BITS, whatnotBonusOn } from "./promos/whatnot-bonus.server";

/** Poke-Collect's Whatnot invite link (same one as the site footer's "Get $25 Credit" button). */
export const WHATNOT_INVITE = "https://whatnot.com/invite/pokecollectcards";
const PC_UTM = "utm_source=cardbit&amp;utm_medium=referral&amp;utm_campaign=partners";
const pcUrl = (path: string) => `https://poke-collect.com${path}?${PC_UTM}`;
const PC_SHOP = pcUrl("/");
const PC_SEALED = pcUrl("/collections/pokemon-sealed-products");
/** Poke-Collect's sealed collections (its Sealed menu, checked Dec 8 2026). */
const SHELF: [title: string, sub: string, path: string][] = [
  ["Booster Boxes", "Rip a Full Box at Home", "/collections/booster-boxes"],
  ["Booster Packs", "Loose Packs From Current Sets", "/collections/booster-packs"],
  ["Collections", "Elite Trainer Boxes, Tins and Boxed Sets", "/collections/collections"],
  ["Japanese Sealed", "Japanese Boxes and Packs", "/collections/japanese-sealed-product"],
  ["Pre-Orders", "Lock In the Next Set Before It Sells Out", "/collections/pokemon-pre-order"],
  ["New Arrivals", "The Newest Sealed, Just Landed", "/collections/new-arrivals"],
];
const PC_BUYLIST = `https://poke-collect.com/apps/buylist?${PC_UTM}`;
const NEW_TAB = ' target="_blank" rel="noopener"';

const whatnotImg = (key: string) =>
  "https://images.whatnot.com/" + Buffer.from(JSON.stringify({ bucket: "whatnot-images", key, edits: { resize: { width: 240, height: 240 } } })).toString("base64");

type Seller = { name: string; handle: string; where?: string; img: string; rating: string; reviews: string; sold: string; followers?: string; blurb?: string; tags: string[] };
const PC_ON_WHATNOT: Seller = {
  name: "Poke-Collect", handle: "pokecollectcards", img: "users/1799501/3f46c4c2-04de-426a-b703-a446c7a71dfd.jpeg",
  rating: "5.0", reviews: "43K", sold: "261K", tags: ["Sealed Pokémon", "MTG &amp; Lorcana Sealed", "Card Supplies", "Premier Shop"],
};
const SELLERS: Seller[] = [
  { name: "Wags Rips", handle: "wags_rips", where: "Japan &amp; Texas", img: "users/2906705/8d0a354d-a6f9-4403-99ef-25caf665c22e.jpeg", rating: "5.0", reviews: "23K", sold: "50K", followers: "89K",
    blurb: "Two shops in Japan and Texas with 9 years in the hobby. Great for Japanese Pokémon, new releases and fair-priced sealed.", tags: ["Japanese Pokémon", "New Releases", "Sealed"] },
  { name: "Michael Granlund", handle: "spacenarwhalz", img: "users/1957346/6c5b0d37-b9b7-4466-9c99-8cedddfb0679.jpeg", rating: "5.0", reviews: "58K", sold: "262K", followers: "445K",
    blurb: "One of the biggest vintage and slab shops on Whatnot, with shows almost every day and plenty of $1 starts.", tags: ["Vintage", "Graded Slabs", "$1 Starts"] },
  { name: "Woosleys", handle: "woosleys", where: "Charlotte, NC", img: "users/1446002/b1e42b17-7fea-4387-9c2e-877430f2a5da.jpeg", rating: "4.9", reviews: "228K", sold: "830K", followers: "739K",
    blurb: "High-energy pack shows with $1 starts, sealed giveaways and 100% authentic product, shipped from Charlotte.", tags: ["Pack Opening", "$1 Starts", "Sealed Giveaways"] },
];

const initials = (name: string) => name.split(/[\s-]+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const avatar = (s: Seller) =>
  `<span class="cbpt-av" data-initials="${initials(s.name)}"><img src="${whatnotImg(s.img)}" alt="" width="56" height="56" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()"></span>`;
const stats = (s: Seller) =>
  `<p class="cbpt-stats"><span class="cbpt-star" aria-hidden="true">★</span><b>${s.rating}</b> <span>(${s.reviews} Reviews)</span> · <b>${s.sold}</b> <span>Sold</span>${s.followers ? ` · <b>${s.followers}</b> <span>Followers</span>` : ""}</p>`;
const tags = (list: string[]) => `<ul class="cbpt-tags">${list.map((t) => `<li>${t}</li>`).join("")}</ul>`;
const ext = '<svg class="cbpt-ext" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
const go = '<svg class="cbpt-go" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>';
const gift = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="9" width="17" height="11.5" rx="2"/><path d="M2.5 9h19v3.5h-19zM12 9v11.5M12 9c-1.6-3.4-6-4.4-6-1.6C6 9 9.2 9 12 9zm0 0c1.6-3.4 6-4.4 6-1.6C18 9 14.8 9 12 9z"/></svg>';
const sr = (t: string) => `<span class="cbpt-sr"> (${t})</span>`;

const sellerCard = (s: Seller) => `<li><a class="cbpt-seller" href="https://www.whatnot.com/user/${s.handle}"${NEW_TAB}>
  <div class="cbpt-seller-top">${avatar(s)}<div><h3>${s.name}</h3><p class="cbpt-handle">@${s.handle}${s.where ? ` · ${s.where}` : ""}</p><p class="cbpt-badge">Poke-Collect Trusted</p></div></div>
  ${stats(s)}<p class="cbpt-blurb">${s.blurb}</p>${tags(s.tags)}
  <span class="cbpt-btn cbpt-btn--ghost">Shop on Whatnot ${ext}</span>${sr("opens whatnot.com in a new tab")}</a></li>`;

const CSS = `
#cardbit-store .cbpt{--pc:#e22f39;--ap:#FFB65C;--cy:#00e6e1;--line:rgba(255,255,255,.12);max-width:1120px;margin:0 auto;padding:clamp(24px,4vw,48px) clamp(16px,3vw,28px) 56px;color:#f6faf9}
#cardbit-store .cbpt :is(h1,h2,h3){font-family:var(--cb-display,'Cardbit Outfit',sans-serif);font-weight:800;letter-spacing:-.015em;margin:0}
#cardbit-store .cbpt p{margin:0}
.cbpt-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
#cardbit-store .cbpt-hero{display:grid;grid-template-columns:auto 1fr;gap:clamp(18px,3vw,40px);align-items:center;margin-bottom:clamp(28px,4vw,44px)}
#cardbit-store .cbpt-hero img{width:clamp(130px,18vw,220px);height:auto;filter:drop-shadow(0 18px 30px rgba(0,230,225,.28))}
#cardbit-store .cbpt-hero h1{font-size:clamp(32px,4.6vw,54px);line-height:1.02;margin:10px 0 12px;text-wrap:balance}
#cardbit-store .cbpt-hero h1 em{font-style:normal;color:var(--cy)}
#cardbit-store .cbpt-lede{font-size:clamp(15px,1.3vw,18px);line-height:1.5;color:#c8d4d5;max-width:60ch}
#cardbit-store .cbpt-jump{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}
#cardbit-store .cbpt-kick{display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;font:800 11.5px/1 var(--cb-display,'Cardbit Outfit',sans-serif);letter-spacing:.12em;text-transform:uppercase;color:#9ff6f3;background:rgba(0,230,225,.08);border:1px solid rgba(0,230,225,.3)}
#cardbit-store .cbpt-kick--pc{color:#ff8a91;background:rgba(226,47,57,.1);border-color:rgba(226,47,57,.4)}
#cardbit-store .cbpt-kick--wn{color:#ffd29a;background:rgba(255,182,92,.1);border-color:rgba(255,182,92,.4)}
#cardbit-store .cbpt-kick img{width:16px;height:16px;border-radius:4px}
#cardbit-store .cbpt-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:11px 20px;border-radius:12px;font:800 15.5px/1.1 var(--cb-display,'Cardbit Outfit',sans-serif);text-decoration:none;color:#f6faf9;background:#1a2427;border:1px solid #344145;transition:transform .15s ease,filter .15s ease,background .15s ease}
#cardbit-store .cbpt-btn:hover{filter:brightness(1.1)}
#cardbit-store .cbpt-btn:active{transform:scale(.98)}
#cardbit-store .cbpt-btn--ap{background:linear-gradient(135deg,#ffc87a,#f29a2e);border-color:#ffd29a;color:#17213B;box-shadow:0 14px 30px -14px rgba(255,182,92,.8)}
#cardbit-store .cbpt-btn--pc{background:linear-gradient(135deg,#e22f39,#b81d27);border-color:rgba(255,255,255,.2);color:#fff;box-shadow:0 14px 30px -14px rgba(226,47,57,.8)}
#cardbit-store .cbpt-btn--ghost{background:transparent}
#cardbit-store .cbpt :is(a,button):focus-visible{outline:2px solid #4dfdff;outline-offset:3px}
#cardbit-store .cbpt-sec{margin-top:clamp(36px,5vw,64px);scroll-margin-top:90px}
#cardbit-store .cbpt-sec>header{margin-bottom:20px}
#cardbit-store .cbpt-sec>header h2{font-size:clamp(26px,3.2vw,38px);line-height:1.06;margin:12px 0 8px;text-wrap:balance}
#cardbit-store .cbpt-sec>header h2 em{font-style:normal;color:var(--ap)}
#cardbit-store .cbpt-sec>header p{color:#c8d4d5;line-height:1.5;max-width:64ch}
#cardbit-store .cbpt-fine{margin-top:10px!important;font-size:13px;color:#8fa2a5!important}
/* Poke-Collect block wears Poke-Collect's own look (its dark card and red), like cardbit.com/links. */
#cardbit-store .cbpt-pc{display:grid;grid-template-columns:1fr 1fr;gap:14px;list-style:none;margin:0;padding:0}
#cardbit-store .cbpt-pc a{display:flex;align-items:center;gap:16px;min-height:96px;padding:18px;border-radius:18px;text-decoration:none;color:#fff;background:#12161d;border:1px solid var(--line);transition:transform .15s ease,border-color .15s ease,background .15s ease}
#cardbit-store .cbpt-pc a:hover{background:#171c24;border-color:rgba(255,255,255,.28)}
#cardbit-store .cbpt-pc a:active{transform:scale(.985)}
#cardbit-store .cbpt-pc a.is-red{background:linear-gradient(135deg,#e22f39,#b81d27);border-color:rgba(255,255,255,.18);box-shadow:0 18px 40px -18px rgba(226,47,57,.8)}
#cardbit-store .cbpt-pc .ic{flex:none;width:58px;height:58px;border-radius:14px;display:grid;place-items:center;background:#171c24;border:1px solid rgba(255,255,255,.08)}
#cardbit-store .cbpt-pc .is-red .ic{background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.2)}
#cardbit-store .cbpt-pc .ic svg{width:42px;height:42px}
#cardbit-store .cbpt-pc .tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
#cardbit-store .cbpt-pc .t{font:800 20px/1.15 var(--cb-display,'Cardbit Outfit',sans-serif)}
#cardbit-store .cbpt-pc .s{font-size:14.5px;line-height:1.35;color:#a6afba}
#cardbit-store .cbpt-pc .is-red .s{color:rgba(255,255,255,.88)}
#cardbit-store .cbpt-pc .cbpt-go{flex:none;color:var(--pc);transition:transform .15s ease}
#cardbit-store .cbpt-pc .is-red .cbpt-go{color:#fff}
#cardbit-store .cbpt-pc a:hover .cbpt-go{transform:translateX(3px)}
/* Sealed shelf (Dec 8 2026): Poke-Collect's sealed collections as tiles. */
#cardbit-store .cbpt-shelf{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;list-style:none;margin:0 0 14px;padding:0}
#cardbit-store .cbpt-shelf a{height:100%;display:flex;align-items:center;gap:12px;padding:16px 18px;border-radius:16px;text-decoration:none;color:#fff;background:#12161d;border:1px solid var(--line);transition:transform .15s ease,border-color .15s ease,background .15s ease}
#cardbit-store .cbpt-shelf a:hover{background:#171c24;border-color:rgba(226,47,57,.6)}
#cardbit-store .cbpt-shelf a:active{transform:scale(.985)}
#cardbit-store .cbpt-shelf .tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
#cardbit-store .cbpt-shelf .t{font:800 18px/1.15 var(--cb-display,'Cardbit Outfit',sans-serif)}
#cardbit-store .cbpt-shelf .s{font-size:14px;line-height:1.35;color:#a6afba}
#cardbit-store .cbpt-shelf .cbpt-go{flex:none;color:var(--pc);transition:transform .15s ease}
#cardbit-store .cbpt-shelf a:hover .cbpt-go{transform:translateX(3px)}
#cardbit-store .cbpt-hosted{margin-top:14px!important;font-size:14px;color:#8fa2a5}
/* Whatnot */
#cardbit-store .cbpt-cta{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}
#cardbit-store .cbpt-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;list-style:none;margin:22px 0 0;padding:0;counter-reset:s}
#cardbit-store .cbpt-steps li{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;padding:16px;border-radius:16px;background:#141c1f;border:1px solid var(--line)}
#cardbit-store .cbpt-steps li::before{counter-increment:s;content:counter(s);grid-row:span 2;width:34px;height:34px;border-radius:10px;display:grid;place-items:center;font:800 16px var(--cb-display,'Cardbit Outfit',sans-serif);color:var(--ap);background:rgba(255,182,92,.12);border:1px solid rgba(255,182,92,.35)}
#cardbit-store .cbpt-steps h3{font-size:17px;line-height:1.2;align-self:center}
#cardbit-store .cbpt-steps p{font-size:14.5px;line-height:1.45;color:#b6c4c5}
#cardbit-store .cbpt-sub{font-size:clamp(20px,2.2vw,26px)!important;margin:34px 0 6px!important}
#cardbit-store .cbpt-subp{color:#b6c4c5;line-height:1.5;margin-bottom:14px!important}
#cardbit-store .cbpt-av{position:relative;flex:none;width:56px;height:56px;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:#202b2e;border:2px solid rgba(255,255,255,.14)}
#cardbit-store .cbpt-av::before{content:attr(data-initials);font:800 18px var(--cb-display,'Cardbit Outfit',sans-serif);color:#b6c4c5}
#cardbit-store .cbpt-av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
#cardbit-store .cbpt-stats{font-size:13.5px;color:#b6c4c5}
#cardbit-store .cbpt-stats b{color:#f6faf9}
#cardbit-store .cbpt-star{color:var(--ap)}
#cardbit-store .cbpt-tags{display:flex;flex-wrap:wrap;gap:6px;list-style:none;margin:0;padding:0}
#cardbit-store .cbpt-tags li{padding:5px 10px;border-radius:999px;font-size:12.5px;font-weight:700;color:#d7e2e3;background:#1d272a;border:1px solid #2c393c}
#cardbit-store .cbpt-pcwn{display:grid;grid-template-columns:auto 1fr auto;gap:10px 18px;align-items:center;padding:18px 20px;border-radius:18px;text-decoration:none;color:#fff;background:linear-gradient(135deg,rgba(226,47,57,.16),rgba(18,22,29,.9) 60%);border:1px solid rgba(226,47,57,.4)}
#cardbit-store .cbpt-pcwn:hover{border-color:rgba(226,47,57,.75)}
#cardbit-store .cbpt-pcwn h3{font-size:20px}
#cardbit-store .cbpt-pcwn .cbpt-handle{margin-bottom:4px}
#cardbit-store .cbpt-pcwn .cbpt-tags{grid-column:1/-1}
#cardbit-store .cbpt-handle{font-size:13px;color:#8fa2a5}
#cardbit-store .cbpt-sellers{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;list-style:none;margin:0;padding:0}
#cardbit-store .cbpt-seller{height:100%;display:flex;flex-direction:column;gap:12px;padding:18px;border-radius:18px;text-decoration:none;color:#f6faf9;background:#141c1f;border:1px solid var(--line);transition:border-color .15s ease,transform .15s ease}
#cardbit-store .cbpt-seller:hover{border-color:rgba(255,182,92,.5)}
#cardbit-store .cbpt-seller:hover .cbpt-btn{background:#1d272a}
#cardbit-store .cbpt-seller-top{display:flex;gap:12px;align-items:center}
#cardbit-store .cbpt-seller h3{font-size:18px;line-height:1.15}
#cardbit-store .cbpt-badge{display:inline-block;margin-top:5px!important;padding:3px 8px;border-radius:999px;font:800 10.5px/1.2 var(--cb-display,'Cardbit Outfit',sans-serif);letter-spacing:.08em;text-transform:uppercase;color:#9ff6f3;background:rgba(0,230,225,.08);border:1px solid rgba(0,230,225,.3)}
#cardbit-store .cbpt-blurb{font-size:14.5px;line-height:1.45;color:#c8d4d5;flex:1}
#cardbit-store .cbpt-seller .cbpt-btn{width:100%;margin-top:4px}
#cardbit-store .cbpt-know{margin-top:30px;padding:20px;border-radius:18px;background:#141c1f;border:1px solid var(--line)}
#cardbit-store .cbpt-know h3{font-size:20px;margin-bottom:10px}
#cardbit-store .cbpt-know ul{margin:0;padding-left:20px;display:grid;gap:8px;color:#c8d4d5;line-height:1.45}
#cardbit-store .cbpt-know b{color:#f6faf9}
#cardbit-store .cbpt-final{margin-top:26px;padding:clamp(22px,3vw,32px);border-radius:20px;text-align:center;background:radial-gradient(120% 140% at 50% 0%,rgba(255,182,92,.18),rgba(20,28,31,.95) 60%);border:1px solid rgba(255,182,92,.35)}
#cardbit-store .cbpt-final h2{font-size:clamp(24px,3vw,34px);margin-bottom:14px}
#cardbit-store .cbpt-disc{margin-top:18px!important;font-size:12.5px;line-height:1.5;color:#8fa2a5;max-width:80ch}
#cardbit-store .cbpt-bonus{display:grid;grid-template-columns:auto 1fr auto;gap:8px 18px;align-items:center;margin-top:18px;padding:18px 20px;border-radius:18px;background:radial-gradient(120% 160% at 0% 0%,rgba(255,182,92,.22),rgba(20,28,31,.95) 62%);border:1px solid rgba(255,182,92,.5)}
#cardbit-store .cbpt-bonus .amt{font:800 clamp(26px,3vw,34px)/1 var(--cb-display,'Cardbit Outfit',sans-serif);color:var(--ap);white-space:nowrap}
#cardbit-store .cbpt-bonus .amt small{display:block;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#ffd29a;margin-top:4px}
#cardbit-store .cbpt-bonus h3{font-size:19px;margin-bottom:4px}
#cardbit-store .cbpt-bonus p{font-size:14.5px;line-height:1.45;color:#c8d4d5}
@media (max-width:640px){#cardbit-store .cbpt-bonus{grid-template-columns:1fr;text-align:center}#cardbit-store .cbpt-bonus .cbpt-btn{width:100%}}
@media (max-width:860px){
  #cardbit-store .cbpt-sellers,#cardbit-store .cbpt-steps{grid-template-columns:1fr}
  #cardbit-store .cbpt-shelf{grid-template-columns:1fr 1fr}
}
@media (max-width:640px){
  #cardbit-store .cbpt-hero{grid-template-columns:1fr;text-align:center;justify-items:center}
  #cardbit-store .cbpt-hero img{width:150px}
  #cardbit-store .cbpt-jump,#cardbit-store .cbpt-cta{justify-content:center}
  #cardbit-store .cbpt-jump .cbpt-btn,#cardbit-store .cbpt-cta .cbpt-btn{flex:1 1 100%}
  #cardbit-store .cbpt-pc,#cardbit-store .cbpt-shelf{grid-template-columns:1fr}
  #cardbit-store .cbpt-pcwn{grid-template-columns:auto 1fr}
  #cardbit-store .cbpt-pcwn .cbpt-btn{grid-column:1/-1;width:100%}
  #cardbit-store .cbpt-final .cbpt-btn{width:100%}
}
@media (prefers-reduced-motion:reduce){#cardbit-store .cbpt *{transition:none!important}}
`;

export function partnersPage(): string {
  const wn = `<img src="${assetUrl("cardbit-giveaway-whatnot.png")}" alt="" width="16" height="16">`;
  const pc = PC_ON_WHATNOT;
  // Whatnot Welcome Bonus (Dec 4 2026): Bonus Cardbits for a first purchase from Poke-Collect on Whatnot, claimed on /whatnot-bonus.
  const bonus = whatnotBonusOn()
    ? `<div class="cbpt-bonus" id="whatnot-bonus"><p class="amt">+${WHATNOT_BONUS_BITS.toLocaleString("en-US")}<small>Bonus Cardbits</small></p><div><h3>Whatnot Welcome Bonus</h3><p>Use your $25 credit on any purchase from Poke-Collect's Whatnot Shop, then send us your Whatnot username and order number. We'll add ${WHATNOT_BONUS_BITS.toLocaleString("en-US")} Bonus Cardbits to your Cardbit account.</p></div><a class="cbpt-btn cbpt-btn--ap" href="/whatnot-bonus">Claim Your Bonus</a></div>`
    : "";
  const OPENS = sr("opens poke-collect.com in a new tab");
  const shelf = SHELF.map(([t, s, path]) => `<li><a href="${pcUrl(path)}"${NEW_TAB}><span class="tx"><span class="t">${t}</span><span class="s">${s}${OPENS}</span></span>${go}</a></li>`).join("");
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader("partners")}
<style>${CSS}</style>
<main id="cbp-main" class="cbpt" tabindex="-1">
  <section class="cbpt-hero" aria-labelledby="cbpt-h1">
    <img src="${assetUrl("cardbit-latch-share-cheer.webp")}" alt="" width="220" height="215">
    <div>
      <p class="cbpt-kick">Cardbit Partners</p>
      <h1 id="cbpt-h1">More Ways to <em>Collect</em></h1>
      <p class="cbpt-lede">Love ripping packs? Poke-Collect, our sister store in Madison, Alabama, keeps its shelves stocked with sealed Pokémon: booster boxes, Elite Trainer Boxes, Japanese sealed and pre-orders for the next set. Grab a box to open at home, sell the cards you already own, or get $25 to spend on Whatnot.</p>
      <div class="cbpt-jump"><a class="cbpt-btn cbpt-btn--pc" href="${PC_SEALED}"${NEW_TAB}>Shop Sealed at Poke-Collect${OPENS}</a><a class="cbpt-btn cbpt-btn--ap" href="#whatnot">${gift}Get $25 on Whatnot</a></div>
    </div>
  </section>

  <section class="cbpt-sec" id="poke-collect" aria-labelledby="cbpt-pc-h">
    <header><p class="cbpt-kick cbpt-kick--pc">Our Sister Store</p><h2 id="cbpt-pc-h">Sealed Pokémon From Poke-Collect</h2>
      <p>Poke-Collect is the Madison, Alabama card shop behind Cardbit, with new releases, Japanese sealed and pre-orders shipped straight to your door. Pick a shelf to start.</p></header>
    <ul class="cbpt-shelf">${shelf}</ul>
    <ul class="cbpt-pc">
      <li><a href="${PC_SHOP}"${NEW_TAB}><span class="ic">${PC_EMBLEM}</span><span class="tx"><span class="t">Shop Poke-Collect</span><span class="s">Singles, Graded Cards, Plush and Supplies${OPENS}</span></span>${go}</a></li>
      <li><a class="is-red" href="${PC_BUYLIST}"${NEW_TAB}><span class="ic">${PC_EMBLEM}</span><span class="tx"><span class="t">Sell Your Cards</span><span class="s">Poke-Collect Buylist. Cash or Credit${OPENS}</span></span>${go}</a></li>
    </ul>
    <p class="cbpt-hosted">New to Cardbit? <a class="cb-textlink" href="/help">See How It Works</a></p>
  </section>

  <section class="cbpt-sec" id="whatnot" aria-labelledby="cbpt-wn-h">
    <header><p class="cbpt-kick cbpt-kick--wn">${wn}Whatnot Trusted Sellers</p>
      <h2 id="cbpt-wn-h">Spend Your <em>$25 Whatnot Credit</em> With Sellers Poke-Collect Trusts</h2>
      <p>New to Whatnot? Sign up with Poke-Collect's link and get $25 to spend. Use it on Poke-Collect's Whatnot Marketplace, or in live shows from the hand-picked streamers below.</p>
      <div class="cbpt-cta"><a class="cbpt-btn cbpt-btn--ap" href="${WHATNOT_INVITE}"${NEW_TAB}>${gift}Claim Your $25 Credit${sr("opens whatnot.com in a new tab")}</a><a class="cbpt-btn" href="#trusted-sellers">See Trusted Sellers</a></div>
      <p class="cbpt-fine">For new Whatnot buyers. Credit is added after you sign up with the link.</p>
    </header>
    <ol class="cbpt-steps">
      <li><h3>Sign Up With the Link</h3><p>Create your free Whatnot account through Poke-Collect's link so the $25 credit lands in your wallet.</p></li>
      <li><h3>Pick a Trusted Seller</h3><p>Every shop below is one Poke-Collect knows and buys from. Follow them so you never miss a show.</p></li>
      <li><h3>Bid, Buy and Save</h3><p>Your credit comes off your first order automatically, live or Buy It Now.</p></li>
    </ol>
${bonus}

    <h3 class="cbpt-sub">Shop Poke-Collect's Whatnot Marketplace</h3>
    <p class="cbpt-subp">Sealed Pokémon and card supplies from Poke-Collect's Madison, Alabama store, ready to Buy It Now on Whatnot.</p>
    <a class="cbpt-pcwn" href="https://www.whatnot.com/user/${pc.handle}"${NEW_TAB}>${avatar(pc)}<div><h3>${pc.name}</h3><p class="cbpt-handle">@${pc.handle}</p>${stats(pc)}</div><span class="cbpt-btn cbpt-btn--pc">Shop the Marketplace ${ext}</span>${tags(pc.tags)}${sr("opens whatnot.com in a new tab")}</a>

    <h3 class="cbpt-sub" id="trusted-sellers">Poke-Collect's Trusted Sellers</h3>
    <p class="cbpt-subp">Independent Whatnot shops Poke-Collect personally trusts for fair breaks, fast shipping and real product.</p>
    <ul class="cbpt-sellers">${SELLERS.map(sellerCard).join("")}</ul>

    <div class="cbpt-know"><h3>Good to Know</h3><ul>
      <li><b>New buyers only.</b> The credit is for your first Whatnot account, and only one referral link can be used.</li>
      <li><b>Use it anywhere.</b> Live shows or Buy It Now, with any US seller. There's no minimum spend.</li>
      <li><b>Covers the item price.</b> Credit applies to your subtotal, not shipping, tax or fees.</li>
      <li><b>Don't wait too long.</b> Whatnot credits can expire about 90 days after they're added.</li>
      <li><b>Separate from Cardbit.</b> Whatnot credit can't be used on Cardbit, and Cardbits can't be used on Whatnot.</li>
    </ul></div>

    <div class="cbpt-final"><h2>Ready to Grab Your $25?</h2><a class="cbpt-btn cbpt-btn--ap" href="${WHATNOT_INVITE}"${NEW_TAB}>${gift}Claim Your $25 Credit${sr("opens whatnot.com in a new tab")}</a></div>
    <p class="cbpt-disc">Cardbit and Poke-Collect are not affiliated with or endorsed by Whatnot. Cardbit doesn't sell or stream on Whatnot; live shows are run by the independent sellers above, and Poke-Collect sells on Whatnot through Buy It Now listings. Poke-Collect may receive Whatnot credit when you sign up with its link. Credit amount and terms are set by Whatnot and can change. Seller ratings and sales counts were last checked December 4, 2026.</p>
  </section>
</main>
${siteFooter()}</div>${walletScript}`;
  return page("Partners", "Shop sealed Pokémon at Poke-Collect, Cardbit's sister store: booster boxes, Elite Trainer Boxes, Japanese sealed and pre-orders. Plus $25 to spend on Whatnot.", body, STYLES, "/partners");
}
