// Rip Replays (Trevor, Dec 12 2026: "Let's do the replay share").
//
// Any collector can share any of their past pack openings as a link, cardbit.com/r/<token>. Anyone who opens it
// watches that opening play again in the normal opening player, then sees the pulls and an "Open Your Own" button.
//
// Rules:
// - Only the opening's own collector makes its link, and only for a revealed opening that wasn't reversed by staff
//   and isn't a staff Demo pack. Frozen or closed accounts can't make new links. One link per opening: asking again
//   returns the same link (a retry, a second tab or two taps at once still make one row).
// - The cards are copied into SiteReplay when the link is first made: name, picture, condition, the tier it was
//   pulled at and its Card Shop price at that moment. A later Sell Back, restock, price change or the same copy being
//   pulled again by someone else never changes what the replay shows.
// - A replay only reads that row. It never draws, reserves, awards or changes anything, so watching it (or watching
//   it again, skipping or refreshing) can't add a card, Cardbits, XP or Sparks to anyone.
// - The page shows the collector's public name only when their profile is public (same rule as Live Pulls), else
//   "A Cardbit Collector". Never an email, real name or balance.
// - The collector can turn a link off (Stop Sharing); the page then says the replay isn't available.
// - SITE_REPLAY=off hides the share buttons and makes every replay page say it isn't available.
import { randomBytes } from "node:crypto";
import type { PrismaClient, SiteCopy } from "@prisma/client";
import { welcomePackOn } from "../promos/welcome-pack.server";
import { firstTopupConfig } from "../promos/first-topup.server";
import { priceKey } from "../core/stock.server";
import { cardView, DEFAULT_TIERS, tierFor, tierRules } from "../store/store.server";
import { pullCollectors } from "./profiles.server";
import { packName as livePackName, packSlug } from "../seo-content.server";

type Env = Record<string, string | undefined>;
export const replayOn = (env: Env = process.env) => env.SITE_REPLAY !== "off";
const TOKEN_RE = /^[A-Za-z0-9_-]{10,40}$/;
export const replayPath = (token: string) => `/r/${token}`;

/** Pack colors from the live storefront (cardbit-storefront.js editions[].hue). */
export const PACK_HUE: Record<string, string> = {
  cobalt: "#42d8ef", prism: "#60baff", gold: "#e6b650", ember: "#f07477", amethyst: "#c5e368", chase: "#ff4d6a",
  grail: "#b58cff", collector: "#3ee0a5", emerald: "#1fe06a", bit: "#ffb65c", "holiday-box": "#ff5a5f", slab: "#8fd8ff", "booster-box": "#45e3ec", "madness-box": "#a855ff", "friday-five": "#ff7a1a",
};

/** What a replay keeps of each card: what the opening player and the results show, nothing owner-specific. */
export type ReplayCard = {
  name: string; title?: string | null; set?: string | null; number?: string | null; printing?: string | null; condition?: string | null;
  language?: string | null; image: string | null; rarity?: string | null; kind: string; tier: string | null; priceBits: number | null;
  grader?: string | null; grade?: string | null; sealedType?: string | null; photos?: string[]; backImageUrl?: string;
  spin?: { video: string; webm: string | null; alpha: string | null; poster: string };
};

type Why = "off" | "not_found" | "sealed" | "reversed" | "demo" | "no_cards" | "on_hold";
type Customer = { id: string; frozenAt?: Date | null; closedAt?: Date | null };

/** The opening's cards in pull order, as they were pulled. Copies are found by the draw record first (so a copy sold
 *  back and pulled again by someone else still counts for this opening), else by openingId. */
async function pulledCards(db: PrismaClient, opening: { id: string; packId: string }): Promise<ReplayCard[]> {
  const fair = await db.siteOpeningFair.findUnique({ where: { openingId: opening.id }, select: { pickIds: true } });
  const picks = Array.isArray(fair?.pickIds) ? (fair!.pickIds as unknown[]).filter((x): x is string => typeof x === "string") : [];
  let copies: SiteCopy[] = picks.length ? await db.siteCopy.findMany({ where: { id: { in: picks } } }) : [];
  if (copies.length) copies.sort((a, b) => picks.indexOf(a.id) - picks.indexOf(b.id));
  else copies = await db.siteCopy.findMany({ where: { openingId: opening.id }, orderBy: [{ position: "asc" }, { id: "asc" }] });
  if (!copies.length) return [];
  const [prices, pack] = await Promise.all([
    db.sitePrice.findMany({ where: { printingKey: { in: [...new Set(copies.map((c) => priceKey(c.printingKey, c.condition)))] } } }),
    db.sitePack.findUnique({ where: { id: opening.packId }, select: { tierRules: true } }),
  ]);
  const byKey = new Map(prices.map((p) => [p.printingKey, { retailBits: p.retailBits, buybackBits: p.buybackBits }]));
  const rules = pack ? tierRules(pack.tierRules) : DEFAULT_TIERS;
  return copies.map((c) => {
    const v = cardView(c, byKey.get(priceKey(c.printingKey, c.condition)), c.id, rules);
    // The tier it was pulled at in THIS opening; if the copy has since been pulled again elsewhere, its value tier.
    const tier = c.openingId === opening.id && c.pulledTier ? c.pulledTier : tierFor(v.priceBits ?? v.buybackBits, rules);
    const price = v.priceBits ?? v.buybackBits ?? null;
    const card: ReplayCard = {
      name: v.name, title: v.title, set: v.set, number: v.number, printing: v.printing, condition: v.condition, language: v.language,
      image: v.image, rarity: v.rarity, kind: v.kind, tier: tier ?? null, priceBits: price,
    };
    if ("grader" in v) { card.grader = v.grader; card.grade = v.grade; }
    if ("sealedType" in v) card.sealedType = v.sealedType;
    if ("backImageUrl" in v && v.backImageUrl) card.backImageUrl = v.backImageUrl;
    if ("spin" in v && v.spin) card.spin = v.spin;
    if (v.kind !== "card" && v.photos.length) card.photos = v.photos.slice(0, 2);
    return card;
  });
}

async function check(db: PrismaClient, customer: Customer, openingId: string, env: Env) {
  if (!replayOn(env)) return { why: "off" as Why };
  const o = await db.siteOpening.findUnique({ where: { id: openingId } });
  if (!o || o.customerId !== customer.id) return { why: "not_found" as Why };
  if (o.sealed) return { why: "sealed" as Why };
  if (o.reversedAt) return { why: "reversed" as Why };
  if (o.demo) return { why: "demo" as Why };
  return { why: null, opening: o };
}

const linkFor = (origin: string, token: string, ref: string | null) =>
  origin.replace(/\/$/, "") + replayPath(token) + (ref ? `?ref=${encodeURIComponent(ref)}` : "");

/** POST /api/replay {action:"link", opening}: the opening's replay link, made once. `ref` = the collector's invite
 *  code (added to the link so a friend who signs up from it counts as their referral), or null. */
export async function replayLink(db: PrismaClient, customer: Customer, openingId: string, origin: string, ref: string | null, env: Env = process.env) {
  const r = await check(db, customer, openingId, env);
  if (r.why) return { ok: false as const, reason: r.why };
  const o = r.opening!;
  let row = await db.siteReplay.findUnique({ where: { openingId } });
  if (row?.stoppedAt) row = await db.siteReplay.update({ where: { token: row.token }, data: { stoppedAt: null } }); // sharing again turns it back on
  if (!row) {
    if (customer.frozenAt || customer.closedAt) return { ok: false as const, reason: "on_hold" as Why };
    const cards = await pulledCards(db, o);
    if (!cards.length) return { ok: false as const, reason: "no_cards" as Why };
    const pack = await db.sitePack.findUnique({ where: { id: o.packId }, select: { id: true, title: true } });
    try {
      row = await db.siteReplay.create({
        data: { token: randomBytes(9).toString("base64url"), openingId, customerId: customer.id, packId: o.packId, packName: pack ? livePackName(pack) : o.packId, cards, openedAt: o.revealedAt ?? o.createdAt },
      });
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e; // two taps at once: the other one made it
      row = await db.siteReplay.findUnique({ where: { openingId } });
    }
  }
  if (!row) throw new Error("replay row missing");
  return { ok: true as const, token: row.token, link: linkFor(origin, row.token, ref), path: replayPath(row.token), views: row.views };
}

/** POST /api/replay {action:"stop", opening | token}: turn the collector's own replay link off. */
export async function stopReplay(db: PrismaClient, customer: Customer, which: { openingId: string } | { token: string }) {
  const n = await db.siteReplay.updateMany({ where: { ...which, customerId: customer.id, stoppedAt: null }, data: { stoppedAt: new Date() } });
  return { ok: true as const, stopped: n.count > 0 };
}

/** GET /api/replay?opening=<id>: the link if this opening has one (so the share dialog can show "Stop Sharing"). */
export async function replayStatus(db: PrismaClient, customer: Customer, openingId: string, origin: string, ref: string | null, env: Env = process.env) {
  if (!replayOn(env)) return { on: false, link: null, views: 0 };
  const row = await db.siteReplay.findUnique({ where: { openingId } });
  if (!row || row.customerId !== customer.id || row.stoppedAt) return { on: true, link: null, views: 0 };
  return { on: true, link: linkFor(origin, row.token, ref), views: row.views };
}

export type ReplayView = {
  token: string;
  pack: { id: string; slug: string; name: string; color: string; style: string; active: boolean; priceBits: number | null };
  cards: ReplayCard[];
  by: { name: string; profile: string | null };
  openedAt: string;
  views: number;
  best: ReplayCard | null;
};

const RANK = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic"];
const rank = (t: string | null) => RANK.findIndex((x) => x.toLowerCase() === String(t || "").toLowerCase());

/** /r/<token>: everything the page needs, or null when there's no such replay (or it was turned off). */
export async function replayView(db: PrismaClient, token: string, env: Env = process.env): Promise<ReplayView | null> {
  if (!replayOn(env) || !TOKEN_RE.test(token)) return null;
  const row = await db.siteReplay.findUnique({ where: { token } });
  if (!row || row.stoppedAt) return null;
  const [pack, who, owner] = await Promise.all([
    db.sitePack.findUnique({ where: { id: row.packId }, select: { id: true, title: true, style: true, active: true, staffTest: true, priceBits: true } }),
    pullCollectors(db, [row.customerId]).catch(() => new Map()),
    db.siteCustomer.findUnique({ where: { id: row.customerId }, select: { closedAt: true } }),
  ]);
  if (!owner || owner.closedAt) return null;
  const cards = (Array.isArray(row.cards) ? row.cards : []) as ReplayCard[];
  if (!cards.length) return null;
  const best = cards.reduce<ReplayCard | null>((b, c) => (!b || rank(c.tier) > rank(b.tier) || (rank(c.tier) === rank(b.tier) && (c.priceBits ?? 0) > (b.priceBits ?? 0)) ? c : b), null);
  const collector = who.get(row.customerId);
  return {
    token: row.token,
    pack: {
      id: row.packId,
      slug: packSlug(row.packId),
      name: pack ? livePackName(pack) : row.packName,
      color: PACK_HUE[row.packId] ?? "#45e3ec",
      style: pack?.style ?? "pack",
      active: Boolean(pack?.active && !pack.staffTest),
      priceBits: pack?.priceBits ?? null,
    },
    cards,
    by: { name: collector?.name ?? "A Cardbit Collector", profile: collector?.profile ?? null },
    openedAt: row.openedAt.toISOString(),
    views: row.views,
    best,
  };
}

/** One more view (people only; the page route skips bots, link previews and the collector themself). */
export async function countReplayView(db: PrismaClient, token: string) {
  if (!TOKEN_RE.test(token)) return;
  await db.siteReplay.updateMany({ where: { token }, data: { views: { increment: 1 } } });
}

/** Shared Hit links (share-hit.server.ts) land on the opening's replay when it can have one. */
export async function replayTokenForOpening(db: PrismaClient, openingId: string, env: Env = process.env): Promise<string | null> {
  if (!replayOn(env)) return null;
  const o = await db.siteOpening.findUnique({ where: { id: openingId }, select: { customerId: true } });
  if (!o) return null;
  const owner = await db.siteCustomer.findUnique({ where: { id: o.customerId }, select: { id: true, frozenAt: true, closedAt: true } });
  if (!owner) return null;
  const r = await replayLink(db, owner, openingId, "", null, env).catch(() => null);
  return r && r.ok ? r.token : null;
}

/** Staff numbers: replay links made and replay page views in a date range. */
export async function replayReport(db: PrismaClient, since: Date, until = new Date()) {
  const rows = await db.siteReplay.findMany({ where: { createdAt: { gte: since, lt: until } }, select: { views: true, stoppedAt: true } });
  return { links: rows.length, views: rows.reduce((s, r) => s + r.views, 0), stopped: rows.filter((r) => r.stoppedAt).length };
}

/** The new-collector offer printed on a saved replay video's ending (Trevor, Dec 12 2026: more Cardbit promo in the
 *  shared video). Only offers that are switched on right now: the free Welcome Pack (joining emails + texts), else the
 *  First Top-Up Bonus, else none. Wording matches How It Works; the video says "18+. Terms Apply." under it. */
export function replayOffer(env: Record<string, string | undefined> = process.env): { title: string; line: string } | null {
  if (welcomePackOn(env)) return { title: "Your First Pack Is Free", line: "New Collectors Get a Free Welcome Pack" };
  const first = firstTopupConfig(env as NodeJS.ProcessEnv);
  if (first.on) return { title: `+${first.pct}% Bonus Cardbits`, line: first.capBits ? `On Your First Top-Up (Up to ${first.capBits.toLocaleString("en-US")})` : "On Your First Top-Up" };
  return null;
}
