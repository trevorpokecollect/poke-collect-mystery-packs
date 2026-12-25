/**
 * Search pages (Dec 24 2026). Two server-rendered pages that answer what people type into Google:
 *   /japanese-pokemon-packs           "open japanese pokemon packs online"
 *   /are-online-pack-openings-legit   "are online pokemon pack openings legit"
 * Switch: SITE_SEARCH_PAGES (guides-mode.ts).
 *
 * Prices, pool sizes, cards and sets are read from the live packs, so they can't go out of date. Fees and blocked states
 * come from the same constants the store uses. No card values or tiers are shown here (the pack page has them).
 * When a policy changes (Sell Back, refunds, shipping, states), check the answers on both pages in the same change.
 */
import type { PrismaClient } from "@prisma/client";
import { currentCustomer } from "./core/auth.server";
import { isTestEmail } from "./core/test-accounts.server";
import { fastUrl } from "./fast-assets";
import { JAPANESE_GUIDE, LEGIT_GUIDE, guidesMode } from "./guides-mode";
import { page, siteFooter, siteHeader, walletScript } from "./pages.server";
import { EXCLUDED_STATES } from "./region.server";
import { dollars, packLine, packSlug, publicPacks } from "./seo-content.server";
import { PACK_THUMB_IDS, STYLES, assetUrl, htmlResponse, storefrontShell } from "./shell.server";
import { FREE_SHIPPING_CARDS, FREE_SHIPPING_VALUE_BITS, PROCESS_WITHIN_HOURS, SHIPPING_FEE_BITS } from "./shipping/policy";

type LivePack = Awaited<ReturnType<typeof publicPacks>>[number];
/** What the pages need from a live pack; the tests build these by hand. */
export type GuidePack = Pick<LivePack, "id" | "title" | "priceBits" | "cardsPerPack" | "remaining"> & {
  maxJapanese?: number | null;
  conditions?: string[] | null;
  cards: { name?: string | null; set?: string | null; number?: string | null; image?: string | null; language?: string | null; kind?: string | null; priceBits?: number | null }[];
};

const JAPANESE_ID = "ember";
const SEALED_BOX_ID = "booster-box";
/** The day someone last read every Cardbit answer on the checklist against the live site. */
const ANSWERS_CHECKED = "December 24, 2026";
const TRUSTPILOT = "https://www.trustpilot.com/review/cardbit.com";

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const n = (v: number) => v.toLocaleString("en-US");
const price = (bits: number) => `${n(bits)} Cardbits (${dollars(bits)})`;

const STATE_NAMES: Record<(typeof EXCLUDED_STATES)[number], string> = { HI: "Hawaii", ID: "Idaho", NV: "Nevada", UT: "Utah", WA: "Washington" };
const list = (items: string[], word: string) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1]}`);
const blockedStates = () => list(EXCLUDED_STATES.map((s) => STATE_NAMES[s]), "or");

/** The pack's live wrapper, or null for a new pack without one. */
function packArt(id: string) {
  const slug = packSlug(id);
  return (PACK_THUMB_IDS as readonly string[]).includes(slug) ? fastUrl(`pack-${slug}.webp`) : null;
}

/** "SV4a: Shiny Treasure ex" -> "Shiny Treasure ex"; "Pikachu - 236/190" -> "Pikachu". */
const setName = (s: string | null | undefined) => String(s ?? "").replace(/^[A-Za-z0-9.-]{1,7}:\s*/, "").replace(/\bPokemon\b/g, "Pokémon").trim();
const cardName = (s: string | null | undefined) => String(s ?? "").replace(/\s+-\s+[\w-]+\/[\w-]+\s*$/, "").trim();
const isJapanese = (c: { language?: string | null }) => /^japanese$/i.test(c.language ?? "");

/** A small same-site copy of the card picture (api.card-image.tsx). Pictures from anywhere else are left out. */
function cardPicture(url: string | null | undefined) {
  if (!url || !/^https:\/\/product-images\.tcgplayer\.com\/fit-in\/\d+x\d+\/\d+\.jpg$/.test(url)) return null;
  return `/api/card-image?w=400&u=${encodeURIComponent(url)}`;
}

/** The highest-priced ungraded cards in the pool, one of each. Their prices are never shown here. */
export function topCards(pack: GuidePack, max = 8) {
  const seen = new Set<string>();
  const out: { name: string; set: string; number: string; img: string }[] = [];
  for (const c of [...pack.cards].sort((a, b) => (b.priceBits ?? 0) - (a.priceBits ?? 0))) {
    const img = c.kind === "card" ? cardPicture(c.image) : null;
    const name = cardName(c.name);
    const key = `${name}|${c.set}|${c.number}`;
    if (!img || !name || seen.has(key)) continue;
    seen.add(key);
    out.push({ name, set: setName(c.set), number: String(c.number ?? ""), img });
    if (out.length >= max) break;
  }
  return out;
}

/** Set names in the pool, the ones with the most cards first. */
export function topSets(pack: GuidePack, max = 14) {
  const count = new Map<string, number>();
  for (const c of pack.cards) {
    const s = setName(c.set);
    if (s) count.set(s, (count.get(s) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([s]) => s);
}

const CSS = `
#cardbit-store .cbq{--cy:#00e6e1;--line:rgba(255,255,255,.12);max-width:1120px;margin:0 auto;padding:clamp(20px,4vw,48px) clamp(16px,3vw,28px) 64px;color:#f6faf9}
#cardbit-store .cbq :is(h1,h2,h3){font-family:var(--cb-display,'Cardbit Outfit',sans-serif);font-weight:800;letter-spacing:-.015em;margin:0;text-wrap:balance}
#cardbit-store .cbq p{margin:0;line-height:1.55}
#cardbit-store .cbq-link{color:#7ff3f0;font-weight:700;text-underline-offset:3px}
#cardbit-store .cbq :is(a,summary):focus-visible{outline:2px solid #4dfdff;outline-offset:3px;border-radius:8px}
#cardbit-store .cbq-staff{margin-bottom:20px;padding:10px 14px;border-radius:12px;background:rgba(0,230,225,.1);border:1px solid rgba(0,230,225,.4);font-weight:700;font-size:14.5px}
#cardbit-store .cbq-hero{display:grid;grid-template-columns:1fr auto;gap:clamp(20px,5vw,72px);align-items:center}
#cardbit-store .cbq-hero h1{font-size:clamp(32px,4.8vw,56px);line-height:1.03;margin-bottom:14px}
#cardbit-store .cbq-hero h1 em{font-style:normal;color:var(--cy)}
#cardbit-store .cbq-lede{font-size:clamp(16px,1.4vw,19px);color:#c8d4d5;max-width:58ch}
#cardbit-store .cbq-art{height:auto;filter:drop-shadow(0 22px 34px rgba(0,230,225,.25))}
#cardbit-store .cbq-art--pack{width:clamp(150px,20vw,230px)}
#cardbit-store .cbq-art--latch{width:clamp(170px,27vw,320px)}
#cardbit-store .cbq-cta{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}
#cardbit-store .cbq-btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:12px 22px;border-radius:12px;font:800 16px/1.15 var(--cb-display,'Cardbit Outfit',sans-serif);text-align:center;text-decoration:none;color:#f6faf9;background:#1a2427;border:1px solid #344145;transition:filter .15s ease,transform .15s ease}
#cardbit-store .cbq-btn:hover{filter:brightness(1.1)}
#cardbit-store .cbq-btn:active{transform:scale(.98)}
#cardbit-store .cbq-btn--go{background:var(--cy);border-color:var(--cy);color:#062022}
#cardbit-store .cbq-facts{display:grid;grid-template-columns:repeat(4,1fr);margin:clamp(24px,4vw,40px) 0 0;border-block:1px solid var(--line)}
#cardbit-store .cbq-facts>div{padding:16px 18px;border-left:1px solid var(--line)}
#cardbit-store .cbq-facts>div:first-child{border-left:0;padding-left:0}
#cardbit-store .cbq-facts dt{font-size:14px;color:#9fb0b2}
#cardbit-store .cbq-facts dd{margin:4px 0 0;font:800 clamp(17px,1.7vw,21px)/1.2 var(--cb-display,'Cardbit Outfit',sans-serif)}
#cardbit-store .cbq-sec{margin-top:clamp(44px,6vw,76px)}
#cardbit-store .cbq-sec>h2{font-size:clamp(25px,3vw,36px);line-height:1.1;margin-bottom:10px}
#cardbit-store .cbq-sec>.cbq-sub{color:#c8d4d5;max-width:66ch}
#cardbit-store .cbq-cards{display:grid;grid-template-columns:repeat(8,1fr);gap:14px;list-style:none;margin:22px 0 0;padding:0}
#cardbit-store .cbq-cards img{display:block;width:100%;height:auto;aspect-ratio:5/7;object-fit:contain;border-radius:4.5% / 3.3%;background:#141c1f}
#cardbit-store .cbq-cards b{display:block;margin-top:9px;font-size:14px;line-height:1.25}
#cardbit-store .cbq-cards span{display:block;margin-top:2px;font-size:13px;line-height:1.3;color:#9fb0b2}
#cardbit-store .cbq-setsh{margin-top:26px!important;font-weight:700}
#cardbit-store .cbq-sets{color:#c8d4d5;max-width:82ch;margin-top:4px!important}
#cardbit-store .cbq-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:clamp(18px,3vw,36px);list-style:none;margin:24px 0 0;padding:0}
#cardbit-store .cbq-steps img{display:block;width:100%;height:150px;object-fit:contain;object-position:left center;margin-bottom:14px}
#cardbit-store .cbq-steps h3{font-size:20px;line-height:1.2;margin-bottom:6px}
#cardbit-store .cbq-steps p{color:#c8d4d5}
#cardbit-store .cbq-split{display:grid;grid-template-columns:1fr auto;gap:clamp(20px,4vw,56px);align-items:center;padding:clamp(20px,3vw,34px);border-radius:20px;background:#141c1f;border:1px solid var(--line)}
#cardbit-store .cbq-split h2{font-size:clamp(23px,2.6vw,31px);line-height:1.12;margin-bottom:10px}
#cardbit-store .cbq-split p{color:#c8d4d5;max-width:62ch}
#cardbit-store .cbq-split p+p{margin-top:12px}
#cardbit-store .cbq-split img{width:clamp(180px,20vw,240px);height:auto;aspect-ratio:1;object-fit:cover}
#cardbit-store .cbq-packs{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;list-style:none;margin:22px 0 0;padding:0}
#cardbit-store .cbq-packs a{display:flex;align-items:center;gap:14px;height:100%;padding:12px 16px;border-radius:16px;background:#141c1f;border:1px solid var(--line);color:#f6faf9;text-decoration:none;transition:border-color .15s ease}
#cardbit-store .cbq-packs a:hover{border-color:rgba(0,230,225,.55)}
#cardbit-store .cbq-packs img{flex:none;width:58px;height:105px;object-fit:contain}
#cardbit-store .cbq-packs b{display:block;font:800 18px/1.2 var(--cb-display,'Cardbit Outfit',sans-serif)}
#cardbit-store .cbq-packs span span{display:block;margin-top:3px;font-size:14px;line-height:1.35;color:#b6c4c5}
#cardbit-store .cbq-faq{margin-top:18px;border-top:1px solid var(--line)}
#cardbit-store .cbq-faq details{border-bottom:1px solid var(--line)}
#cardbit-store .cbq-faq summary{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:44px;padding:14px 2px;cursor:pointer;list-style:none;font:800 17px/1.3 var(--cb-display,'Cardbit Outfit',sans-serif)}
#cardbit-store .cbq-faq summary::-webkit-details-marker{display:none}
#cardbit-store .cbq-faq summary::after{content:"+";flex:none;width:20px;text-align:center;color:var(--cy);font-size:24px;line-height:1}
#cardbit-store .cbq-faq details[open] summary::after{content:"\\2212"}
#cardbit-store .cbq-faq details p{padding:0 2px 18px;color:#c8d4d5;max-width:74ch}
#cardbit-store .cbq-end{margin-top:clamp(44px,6vw,72px);text-align:center}
#cardbit-store .cbq-end h2{font-size:clamp(25px,3vw,36px);line-height:1.1;margin-bottom:10px}
#cardbit-store .cbq-end p{color:#c8d4d5;max-width:56ch;margin-inline:auto}
#cardbit-store .cbq-end .cbq-cta{justify-content:center}
/* Checklist page */
#cardbit-store .cbq-by{margin-top:14px!important;font-size:14.5px;color:#9fb0b2;max-width:62ch}
#cardbit-store .cbq-checks{list-style:none;margin:24px 0 0;padding:0;counter-reset:c;border-top:1px solid var(--line)}
#cardbit-store .cbq-checks>li{counter-increment:c;display:grid;grid-template-columns:44px 1fr 1fr;gap:8px clamp(18px,3vw,40px);padding:26px 0;border-bottom:1px solid var(--line)}
#cardbit-store .cbq-checks>li::before{content:counter(c);font:800 30px/1 var(--cb-display,'Cardbit Outfit',sans-serif);color:var(--cy)}
#cardbit-store .cbq-checks h3{font-size:clamp(19px,1.9vw,23px);line-height:1.2;margin-bottom:8px}
#cardbit-store .cbq-checks p{color:#c8d4d5}
#cardbit-store .cbq-us{padding:16px 18px;border-radius:14px;background:#141c1f;border:1px solid var(--line)}
#cardbit-store .cbq-us b{display:block;margin-bottom:4px;color:#f6faf9}
#cardbit-store .cbq-us>a{display:inline-flex;align-items:center;min-height:44px;margin:2px 0 -8px}
#cardbit-store .cbq-list{margin:16px 0 0;padding-left:22px;display:grid;gap:10px;color:#c8d4d5;line-height:1.5;max-width:74ch}
#cardbit-store .cbq-list li::marker{color:var(--cy);font-weight:800}
@media (max-width:1000px){#cardbit-store .cbq-cards{grid-template-columns:repeat(4,1fr)}}
@media (max-width:760px){
  #cardbit-store .cbq-hero{grid-template-columns:1fr;justify-items:center;text-align:center;gap:14px}
  #cardbit-store .cbq-hero>img{order:-1}
  #cardbit-store .cbq-art--pack{width:138px}
  #cardbit-store .cbq-art--latch{width:176px}
  #cardbit-store .cbq-hero .cbq-btn,#cardbit-store .cbq-end .cbq-btn{flex:1 1 100%}
  #cardbit-store .cbq-facts{grid-template-columns:1fr 1fr}
  #cardbit-store .cbq-facts>div,#cardbit-store .cbq-facts>div:first-child{padding:14px 12px}
  #cardbit-store .cbq-facts>div:nth-child(odd){border-left:0}
  #cardbit-store .cbq-facts>div:nth-child(n+3){border-top:1px solid var(--line)}
  #cardbit-store .cbq-cards{display:flex;overflow-x:auto;scroll-snap-type:x proximity;gap:12px;margin-inline:-16px;padding:0 16px 8px}
  #cardbit-store .cbq-cards li{flex:0 0 38vw;max-width:170px;scroll-snap-align:center}
  #cardbit-store .cbq-steps{grid-template-columns:1fr}
  #cardbit-store .cbq-steps li{display:grid;grid-template-columns:96px 1fr;gap:4px 16px;align-items:start}
  #cardbit-store .cbq-steps img{width:96px;height:96px;object-position:center;margin:0;grid-row:span 2}
  #cardbit-store .cbq-split{grid-template-columns:1fr}
  #cardbit-store .cbq-split img{order:-1;width:190px;justify-self:center}
  #cardbit-store .cbq-checks>li{grid-template-columns:32px 1fr;padding:22px 0}
  #cardbit-store .cbq-checks>li::before{font-size:26px}
  #cardbit-store .cbq-us{grid-column:1/-1}
}
@media (prefers-reduced-motion:reduce){#cardbit-store .cbq *{transition:none!important}}
`;

const faq = (items: [q: string, a: string][]) => `<div class="cbq-faq">${items.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</div>`;

const shippingAnswer = `We ship to US addresses only. A shipment costs ${price(SHIPPING_FEE_BITS)} flat, or it's free with ${FREE_SHIPPING_CARDS} or more cards or ${n(FREE_SHIPPING_VALUE_BITS)} Cardbits in card value. We process shipments within ${PROCESS_WITHIN_HOURS} hours. Newer accounts have a 72-hour wait after a purchase first.`;

type Opts = { preview?: boolean };
/** Wraps a page body. A staff preview is never indexable. */
function shell(path: string, title: string, description: string, main: string, { preview = false }: Opts) {
  const bar = preview ? `<p class="cbq-staff" role="note">Staff Preview. Customers and Google can't see this page yet.</p>` : "";
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader()}
<style>${CSS}</style>
<main id="cbp-main" class="cbq" tabindex="-1">${bar}${main}</main>
${siteFooter()}</div>${walletScript}`;
  return page(title, description, body, STYLES, preview ? "" : path);
}

export function japaneseGuidePage(packs: GuidePack[], opts: Opts = {}): string {
  const jp = packs.find((p) => p.id === JAPANESE_ID);
  const box = packs.find((p) => p.id === SEALED_BOX_ID && (p.maxJapanese ?? 0) > 0);
  const others = packs.filter((p) => p.id !== JAPANESE_ID && p.id !== SEALED_BOX_ID && p.cards.some(isJapanese));
  const slabs = jp?.cards.filter((c) => c.kind === "slab").length ?? 0;
  const conditions = jp?.conditions?.length ? list(jp.conditions, "or") : "";
  const cards = jp ? topCards(jp) : [];
  const sets = jp ? topSets(jp) : [];
  const packUrl = jp ? `/packs/${packSlug(jp.id)}` : "/packs";
  const seePack = jp ? "See the Japanese Pack" : "See Packs on Sale";

  const facts = jp
    ? `<dl class="cbq-facts"><div><dt>Price</dt><dd>${price(jp.priceBits)}</dd></div><div><dt>In Each Pack</dt><dd>${jp.cardsPerPack === 1 ? "1 Japanese Card" : `${jp.cardsPerPack} Japanese Cards`}</dd></div>${conditions ? `<div><dt>Card Condition</dt><dd>${esc(conditions)}</dd></div>` : ""}<div><dt>Packs Left in the Pool</dt><dd>${n(jp.remaining)}</dd></div></dl>`
    : "";
  const pool = jp && cards.length
    ? `<section class="cbq-sec" aria-labelledby="cbq-pool"><h2 id="cbq-pool">Japanese Cards in the Pool Right Now</h2>
<p class="cbq-sub">These are the highest-priced ungraded cards in a pool of ${n(jp.remaining)} packs.${slabs ? ` The pool also has ${slabs === 1 ? "1 graded slab" : `${slabs} graded slabs`}.` : ""} Most packs hold an everyday card, so look through the full list and the odds on the pack page before you open one.</p>
<ul class="cbq-cards">${cards.map((c) => `<li><img src="${esc(c.img)}" alt="${esc(`${c.name}, Japanese Pokémon card from ${c.set}`)}" width="400" height="560" loading="lazy" decoding="async"><b>${esc(c.name)}</b><span>${esc(c.set)}${c.number ? ` ${esc(c.number)}` : ""}</span></li>`).join("")}</ul>
${sets.length ? `<p class="cbq-setsh">Sets in the pool right now include</p><p class="cbq-sets">${sets.map(esc).join(", ")}.</p>` : ""}</section>`
    : "";
  const sealed = `<section class="cbq-sec"><div class="cbq-split"><div><h2>Is This a Sealed Booster Pack From Japan?</h2>
<p>No. A Japanese Pack is a Cardbit pack. It holds ${jp && jp.cardsPerPack > 1 ? `${jp.cardsPerPack} Japanese cards` : "one Japanese card"} from our own inventory, and you can see every card it could be before you buy.</p>
${box ? `<p>Want factory-sealed packs to rip at home? The ${esc(box.title)} holds ${box.cardsPerPack} different sealed Pokémon booster packs, and up to ${box.maxJapanese} of them can be Japanese. It costs ${price(box.priceBits)}. <a class="cbq-link" href="/packs/${packSlug(box.id)}">See the ${esc(box.title)}</a></p>` : ""}</div>
${box ? `<img src="${packArt(box.id)}" alt="${esc(box.title)} with sealed booster packs" width="480" height="866" loading="lazy" decoding="async">` : ""}</div></section>`;
  const more = others.length
    ? `<section class="cbq-sec" aria-labelledby="cbq-more"><h2 id="cbq-more">More Packs With Japanese Cards</h2><p class="cbq-sub">These packs mix English and Japanese cards. Open a pack page to see every card in it.</p>
<ul class="cbq-packs">${others.map((p) => { const art = packArt(p.id); return `<li><a href="/packs/${esc(packSlug(p.id))}">${art ? `<img src="${art}" alt="" width="480" height="866" loading="lazy" decoding="async">` : ""}<span><b>${esc(p.title)}</b><span>${esc(packLine(p))}</span><span>${price(p.priceBits)}</span></span></a></li>`; }).join("")}</ul></section>`
    : "";

  const main = `<section class="cbq-hero"><div><h1>Open <em>Japanese Pokémon Packs</em> Online</h1>
<p class="cbq-lede">Every Japanese Pack holds a physical Japanese Pokémon card that's already in our inventory. See the full card list and the odds first. Then open your pack and keep the card in your vault, have it shipped, or sell it back for Cardbits.</p>
<div class="cbq-cta"><a class="cbq-btn cbq-btn--go" href="${packUrl}">${seePack}</a><a class="cbq-btn" href="/help">How Cardbit Works</a></div></div>
<img class="cbq-art cbq-art--pack" src="${packArt(JAPANESE_ID)}" alt="Cardbit Japanese Edition pack" width="480" height="866" fetchpriority="high"></section>
${facts}${pool}
<section class="cbq-sec" aria-labelledby="cbq-how"><h2 id="cbq-how">How to Open a Japanese Pack</h2>
<ol class="cbq-steps">
<li><img src="/site/img/tour/stack.webp" alt="" width="420" height="345" loading="lazy" decoding="async"><h3>Get Cardbits</h3><p>100 Cardbits equal $1, and the smallest top-up is $10.${jp ? ` A Japanese Pack costs ${price(jp.priceBits)}.` : ""}</p></li>
<li><img src="${packArt(JAPANESE_ID)}" alt="" width="480" height="866" loading="lazy" decoding="async"><h3>Open Your Pack</h3><p>Your card is drawn when you buy, from the cards still in the pool. Skipping or replaying the opening never changes it.</p></li>
<li><img src="/site/img/tour/parcel.webp" alt="" width="240" height="251" loading="lazy" decoding="async"><h3>Keep It, Ship It or Sell It Back</h3><p>We hold the exact card you pulled in My Vault until you have it shipped in the US or sell it back for Cardbits.</p></li>
</ol></section>
${sealed}${more}
<section class="cbq-sec" aria-labelledby="cbq-faq"><h2 id="cbq-faq">Questions About Japanese Packs</h2>${faq([
    ["Do I Get the Physical Card?", "Yes. Every card in the pool is a physical card in our inventory. The exact copy you pull is set aside for you in My Vault until you ship it or sell it back."],
    ["What Condition Are the Cards In?", `${conditions ? `Japanese Packs hold ${esc(conditions)} cards.` : "Each card's condition is on the pack page."} The pack page lists the condition of each card${slabs ? ", and the pool can hold graded slabs too" : ""}.`],
    ["Can I Try It for Free?", "Yes. Tap Demo Opening on the pack page to play the full opening. It spends zero Cardbits and awards no physical card."],
    ["How Much Is Shipping?", shippingAnswer],
    ["Can I Sell a Card Back for Cash?", "No. Sell Back pays Cardbits, which you can use for packs, singles and shipping. Cardbits have no cash value, and Cardbits purchases are final sale."],
    ["Who Can Buy Packs?", `Collectors in the US who are 18 or older. Cardbit isn't available in ${blockedStates()}.`],
  ])}</section>
<section class="cbq-end"><h2>Look Inside Before You Open</h2><p>New to opening packs online? Read <a class="cbq-link" href="${LEGIT_GUIDE}">what to check on any pack opening site</a>, including ours.</p><div class="cbq-cta"><a class="cbq-btn cbq-btn--go" href="${packUrl}">${seePack}</a></div></section>`;

  return shell(JAPANESE_GUIDE, "Open Japanese Pokémon Packs Online", "Open a Japanese Pokémon pack online and get a physical Japanese card you own. See every card and its odds first, then keep it, ship it in the US or sell it back for Cardbits.", main, opts);
}

type Check = { q: string; look: string; us: string; link?: [text: string, href: string] };

export function legitGuidePage(packs: GuidePack[], opts: Opts = {}): string {
  const first = packs.find((p) => p.id === "cobalt") ?? packs[0];
  const packUrl = first ? `/packs/${packSlug(first.id)}` : "/packs";
  const packText = first ? `See the ${esc(first.title)}` : "See Packs";
  const checks: Check[] = [
    { q: "Can You See the Odds Before You Pay?", look: "Look for the chance of each tier or each card, shown before checkout. The best odds are worked out from the cards that are left, not from a fixed promise.", us: "Every pack page shows the odds for each tier and each card. They're worked out from the packs still in the pool.", link: [packText, packUrl] },
    { q: "Can You See Every Card, Not Just the Big Ones?", look: "A page full of chase cards tells you nothing about what most packs hold. Ask for the whole list, everyday cards included.", us: "Open any pack page to see every card in the pool, with its condition and what we'd pay for it in Cardbits." },
    { q: "Is There a Physical Card Behind It?", look: "Many pack openers are free simulators that only show you pictures. Check that a physical card exists, who is holding it, and that it can be sent to you.", us: "Yes. Every card you can pull is a physical card in our inventory. The exact copy you pull is set aside for you in My Vault." },
    { q: "Can You Check the Draw Yourself?", look: "Some sites lock in a secret code before you open and publish its fingerprint. Afterward you can use it to confirm that nobody changed your result.", us: "Verified Shuffle shows the fingerprint before you open. Afterward you can reveal the code and check that it picked your cards.", link: ["See Verified Shuffle", "/verified-shuffle"] },
    { q: "What Does Selling Back Pay?", look: "Find out whether you'd get cash or site credit, and whether the offer can change. Site credit can only be spent on that site.", us: "Sell Back pays Cardbits, not cash. You see the exact offer before you confirm, and offers can change every day." },
    { q: "What Does Shipping Cost, and How Long Does It Take?", look: "Look for the fee, the waiting time and the places the site ships to before you buy. A low pack price means less if shipping costs more than the card.", us: shippingAnswer },
    { q: "Can You Get a Refund?", look: "Most top-ups can't be undone, so read the refund rule first. Start with a small amount, or a free demo if there is one.", us: "Cardbits purchases are final sale. Every pack has a free Demo Opening that spends zero Cardbits and awards no physical card, so you can try one first." },
    { q: "Who Runs the Site, and Where Can They Sell?", look: "Look for a company name, a location, a working support address, an age limit and a list of states. Then read reviews on a site the company doesn't own.", us: `We're Cardbit, LLC in Madison, Alabama. You can reach us at <a class="cbq-link" href="mailto:Support@cardbit.com">Support@cardbit.com</a>. You must be 18 or older and in the US. Cardbit isn't available in ${blockedStates()}.`, link: ["Read Our Reviews on Trustpilot", TRUSTPILOT] },
  ];
  const ext = (href: string) => (href.startsWith("http") ? ' target="_blank" rel="noopener"' : "");

  const main = `<section class="cbq-hero"><div><h1>Are Online Pokémon <em>Pack Openings Legit?</em></h1>
<p class="cbq-lede">Some are, and some aren't. A good site shows you the odds and the full card list before you pay, then ships you the card you pulled. Here are eight things to check on any site, with our own answers next to each one.</p>
<p class="cbq-by">We run Cardbit, a pack opening site, so don't just take our word for it. Every answer below is something you can check yourself. Last checked ${ANSWERS_CHECKED}.</p>
<div class="cbq-cta"><a class="cbq-btn cbq-btn--go" href="#checks">See the Eight Checks</a></div></div>
<img class="cbq-art cbq-art--latch" src="${assetUrl("cardbit-latch-share-present.webp")}" alt="Latch, the Cardbit mascot" width="480" height="435" fetchpriority="high"></section>
<section class="cbq-sec" id="checks" aria-labelledby="cbq-checks" style="scroll-margin-top:90px"><h2 id="cbq-checks">Eight Things to Check First</h2>
<ol class="cbq-checks">${checks.map((c) => `<li><div><h3>${c.q}</h3><p>${c.look}</p></div><div class="cbq-us"><p><b>On Cardbit</b>${c.us}</p>${c.link ? `<a class="cbq-link" href="${c.link[1]}"${ext(c.link[1])}>${c.link[0]}</a>` : ""}</div></li>`).join("")}</ol></section>
<section class="cbq-sec" aria-labelledby="cbq-flags"><h2 id="cbq-flags">Signs You Should Skip a Site</h2>
<ul class="cbq-list"><li>It has no odds, or it only shows them after you pay.</li><li>It promises you'll make money or always win.</li><li>You can't find a company name or a way to reach a person.</li><li>Shipping or withdrawal fees only show up at the end.</li><li>The only reviews are on its own site or in paid videos.</li></ul></section>
<section class="cbq-sec" aria-labelledby="cbq-know"><h2 id="cbq-know">Even on a Good Site, It's Still Luck</h2>
<p class="cbq-sub">Most packs hold an everyday card, and many hold one worth less than the pack costs. That's true on Cardbit too. Spend what you'd be happy to spend for the fun of opening it. If you'd like a hard stop, you can set spending limits or take a break in <a class="cbq-link" href="/account/limits">Limits &amp; Breaks</a>.</p></section>
<section class="cbq-sec" aria-labelledby="cbq-five"><h2 id="cbq-five">Check Cardbit Without Spending Anything</h2>
<ol class="cbq-list"><li>Open <a class="cbq-link" href="${packUrl}">a pack page</a> and read the full card list and the odds.</li><li>Tap Demo Opening on that page to see how a pack opens for free.</li><li>Read how <a class="cbq-link" href="/verified-shuffle">Verified Shuffle</a> lets you check a draw.</li><li>Read the <a class="cbq-link" href="/policies">Policies</a>, especially refunds, Sell Back and shipping.</li><li>See what other collectors say on <a class="cbq-link" href="${TRUSTPILOT}" target="_blank" rel="noopener">Trustpilot</a>.</li></ol></section>
<section class="cbq-sec" aria-labelledby="cbq-faq"><h2 id="cbq-faq">More Questions</h2>${faq([
    ["Can You Open Pokémon Packs Online and Keep the Cards?", "Yes, on sites that hold physical cards. You open the pack on screen, and the site stores or ships the card you pulled. Simulators only show pictures, so there's nothing to keep."],
    ["Is Opening Online the Same as Opening a Sealed Pack?", "No. Most sites pick from cards they already own and use their own pack. A sealed booster pack comes from the factory, and nobody knows what's inside until it's opened."],
    ["What Should I Read Before I Top Up?", "Read the refund rule, the Sell Back terms, the shipping fee and the list of states. If any of those is hard to find, wait until support answers you."],
  ])}</section>
<section class="cbq-end"><h2>See the Odds for Yourself</h2><p>Every Cardbit pack page shows its full card list and odds. You don't need an account to look.</p><div class="cbq-cta"><a class="cbq-btn cbq-btn--go" href="/packs">Browse Packs</a><a class="cbq-btn" href="${JAPANESE_GUIDE}">Open Japanese Packs</a></div></section>`;

  return shell(LEGIT_GUIDE, "Are Online Pokémon Pack Openings Legit? What to Check", "Eight things to check before you open Pokémon packs online: the odds, the full card list, shipping, sell back, refunds and who runs the site. With Cardbit's own answers.", main, opts);
}

const PAGES = { japanese: japaneseGuidePage, legit: legitGuidePage } as const;

/** One loader for both routes: everyone when the switch is on, staff accounts while it's on staff, nobody when it's off. */
export async function guideResponse(db: PrismaClient, request: Request, which: keyof typeof PAGES): Promise<Response> {
  const mode = guidesMode();
  const preview = mode === "staff" && isTestEmail((await currentCustomer(db, request))?.email);
  if (mode !== "on" && !preview) return htmlResponse(storefrontShell({ title: "Page Not Found · cardbit", data: { "data-not-found": "1" } }), 404);
  // The page still works without live packs: it leaves those parts out.
  const packs = await publicPacks(db).catch(() => []);
  return htmlResponse(PAGES[which](packs as unknown as GuidePack[], { preview }));
}
