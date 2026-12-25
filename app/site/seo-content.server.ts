// Search-readable page content (Trevor, Dec 11 2026: "How is our SEO? ... let's do that").
// The storefront is one client app, so the HTML a crawler downloads used to hold no page text: every page looked the
// same until JavaScript ran. This builds a short, plain version of each public page (heading, what it is, real links
// to every pack) that goes inside the shell's boot placeholder. The client app replaces it as soon as it renders, so
// shoppers never see it; it says the same things the rendered page says (pack names, prices in Cardbits, card names),
// and never shows card values. Pack pages also get their own <title> and description from here.
import type { PrismaClient } from "@prisma/client";
import { shopCatalog } from "./store/store.server";
import { PACK_SHARE, PACK_SLUGS } from "./share.server";
import { siteOrigin } from "./seo.server";
import { assetUrl } from "./shell.server";
import { JAPANESE_GUIDE, LEGIT_GUIDE, guidesLive } from "./guides-mode";

type PackView = Awaited<ReturnType<typeof shopCatalog>>["packViews"][number];
type CardLike = { name?: string | null; title?: string | null; set?: string | null; number?: string | null; language?: string | null; kind?: string | null; sealedType?: string | null; grader?: string | null; grade?: string | null };

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const n = (v: number) => v.toLocaleString("en-US");
export const dollars = (bits: number) => `$${(bits / 100).toFixed(bits % 100 ? 2 : 0)}`;

/** Public URL slug of a pack id ("cobalt" -> "mystery"); other packs use their id. */
const SLUG_OF: Record<string, string> = Object.fromEntries(Object.entries(PACK_SLUGS).map(([slug, id]) => [id, slug]));
export const packSlug = (id: string) => SLUG_OF[id] ?? id;
const packIdOf = (slug: string) => PACK_SLUGS[slug.toLowerCase().replace(/-edition$/, "")] ?? slug.toLowerCase();

const BOXES = new Set(["holiday-box", "slab", "booster-box"]);
/** Customer-facing pack name, as the live shelf shows it ("Mystery Edition", "Booster Mystery Box"). */
export function packName(p: Pick<PackView, "id" | "title">) {
  const known = PACK_SHARE[p.id]?.name;
  if (known) return BOXES.has(p.id) ? known : `${known} Edition`;
  return p.title;
}
/** Search title wording: "Mystery Edition Pack" (as the link previews say), boxes as they are. */
const packNoun = (p: Pick<PackView, "id" | "title">) => (BOXES.has(p.id) || /pack|box/i.test(packName(p)) ? packName(p) : `${packName(p)} Pack`);
export const packLine = (p: Pick<PackView, "id" | "cardsPerPack">) => PACK_SHARE[p.id]?.line ?? (p.cardsPerPack > 1 ? `${p.cardsPerPack} Pokémon cards per pack` : "One Pokémon card per pack");

/** Packs on sale to everyone (Staff Test packs never). */
export async function publicPacks(db: PrismaClient): Promise<PackView[]> {
  const { packViews } = await shopCatalog(db);
  return packViews.filter((p) => !p.staffTest);
}

function cardLabel(c: CardLike) {
  const name = String(c.name || c.title || "").trim();
  if (!name) return "";
  const lang = c.language && !/^english$/i.test(c.language) ? ` (${c.language})` : "";
  const slab = c.kind === "slab" && c.grader ? ` ${c.grader}${c.grade ? " " + c.grade : ""}` : "";
  return `${name}${slab}${c.set ? ` · ${c.set}` : ""}${lang}`;
}

/** Distinct card names, in pool order, at most `max`. */
function cardNames(cards: CardLike[], max: number) {
  const out: string[] = [];
  for (const c of cards) {
    const label = cardLabel(c);
    if (label && !out.includes(label)) out.push(label);
    if (out.length >= max) break;
  }
  return out;
}

const packItem = (p: PackView) =>
  `<li><a href="/packs/${esc(packSlug(p.id))}">${esc(packName(p))}</a>: ${esc(packLine(p))}. ${n(p.priceBits)} Cardbits (${dollars(p.priceBits)}).${p.limited ? " Limited time." : ""}</li>`;

const nav = () => `<nav aria-label="Cardbit"><a href="/">Home</a> · <a href="/packs">Packs</a> · <a href="/chase">Chase Cards</a> · <a href="/shop">Card Shop</a> · <a href="/help">How It Works</a> · <a href="/pass">Pack Pass</a> · <a href="/rewards">Rewards</a> · <a href="/policies">Policies</a>${guidesLive() ? ` · <a href="${JAPANESE_GUIDE}">Open Japanese Pokémon Packs Online</a> · <a href="${LEGIT_GUIDE}">Are Online Pack Openings Legit?</a>` : ""}</nav>`;
const HOW = `<p>How it works: buy Cardbits (100 Cardbits = $1), open a pack online and see your card right away. Every card you pull is a physical Pokémon card. Keep it in your vault, ship it to your door (US only) or sell it back for Cardbits. <a href="/help">Read How It Works</a>.</p>`;

export type PageSeo = { html: string; title?: string; description?: string };

/** Search-readable content for a public page path ("" = home, "packs", "packs/mystery", "shop"…). Empty when none. */
export async function pageSeo(db: PrismaClient, path: string): Promise<PageSeo> {
  const parts = path.replace(/^\/+|\/+$/g, "").split("/");
  const base = parts[0] ?? "";
  try {
    if (base === "" || base === "packs") {
      const packs = await publicPacks(db);
      if (base === "packs" && parts[1]) return packPage(packs, parts[1]);
      const list = packs.length ? `<ul>${packs.map(packItem).join("")}</ul>` : "";
      if (base === "")
        return { html: `<h1>Open Pokémon Packs Online</h1><p>Cardbit is an online Pokémon pack opening site where every pull is a card you own. Pick a pack, open it online and keep, ship or sell back what you pull.</p><h2>Pokémon Packs</h2>${list}${HOW}${nav()}` };
      return { html: `<h1>Shop Pokémon Packs</h1><p>Open Pokémon card packs online. Every pack holds physical cards from our inventory, with the odds for every tier shown on each pack page.</p>${list}${HOW}${nav()}` };
    }
    if (base === "shop" && !parts[1]) {
      const { singles } = await shopCatalog(db);
      const names = cardNames(singles as CardLike[], 40);
      return { html: `<h1>Shop Pokémon Singles</h1><p>Buy Pokémon singles with Cardbits. Each card goes straight to your vault, ready to ship.</p>${names.length ? `<h2>Cards in the Card Shop</h2><ul>${names.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}${HOW}${nav()}` };
    }
    if (base === "chase") return { html: `<h1>Chase Cards</h1><p>See the biggest chase cards in every Cardbit pack before you open.</p>${HOW}${nav()}` };
  } catch {
    /* content is a bonus: the page still works without it */
  }
  return { html: "" };
}

function packPage(packs: PackView[], slug: string): PageSeo {
  const id = packIdOf(slug);
  const p = packs.find((x) => x.id === id);
  if (!p) return { html: "" };
  const name = packName(p);
  const names = cardNames(p.cards as CardLike[], 24);
  const description = `${packLine(p)}. Open the ${packNoun(p)} online on Cardbit for ${n(p.priceBits)} Cardbits (${dollars(p.priceBits)}), then keep, ship or sell back the Pokémon card${p.cardsPerPack > 1 ? "s" : ""} you pull.`;
  const others = packs.filter((x) => x.id !== p.id);
  return {
    title: `${packNoun(p)}: Open Pokémon Cards Online · cardbit`,
    description,
    html:
      `<h1>${esc(name)}</h1><p>${esc(description)}</p>` +
      `<p>${p.remaining > 0 ? `${n(p.remaining)} packs left in this pool.` : "Sold out until the next restock."}${p.limited ? ` Limited time: on sale until ${esc(new Date(p.limited.until).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/Chicago" }))}.` : ""} Odds for every tier are shown on the pack page and every shuffle can be checked on <a href="/verified-shuffle">Verified Shuffle</a>.</p>` +
      (names.length ? `<h2>Cards You Can Pull</h2><ul>${names.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "") +
      (others.length ? `<h2>More Packs</h2><ul>${others.map(packItem).join("")}</ul>` : "") +
      HOW + nav(),
  };
}

/** Wraps page content for the shell's boot placeholder: visually hidden (the client app replaces it on render). */
export const seoBlock = (html: string) => (html ? `<div class="cb-seo">${html}</div>` : "");

/** Organization + WebSite structured data for the home page. */
export function homeJsonLd(env: NodeJS.ProcessEnv = process.env) {
  const origin = siteOrigin(env);
  const logo = assetUrl("cardbit-brand-emblem.png");
  const data = [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Cardbit",
      url: origin + "/",
      logo: logo.startsWith("http") ? logo : origin + logo,
      email: "support@cardbit.com",
      sameAs: ["https://www.instagram.com/cardbitshop", "https://www.facebook.com/cardbitshop", "https://www.trustpilot.com/review/cardbit.com"],
    },
    { "@context": "https://schema.org", "@type": "WebSite", name: "Cardbit", alternateName: "cardbit.com", url: origin + "/" },
  ];
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

/** Sitemap paths for every pack on sale ("/packs/mystery"…). */
export async function packSitemapPaths(db: PrismaClient) {
  try {
    return (await publicPacks(db)).map((p) => `/packs/${packSlug(p.id)}`);
  } catch {
    return [];
  }
}
