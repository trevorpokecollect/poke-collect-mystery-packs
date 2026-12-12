// Shared Hit reward (Trevor, Dec 12 2026): "For the Share button after an opening, let's have it be highlighted after a
// card over 2000 Cardbits and rare or better is pulled. Can we pay out 200 Cardbits for sharing? Only thing is we'd have
// to track it."
//
// Rules:
// - Qualifying opening: the collector's own, paid (priceBits > 0, so never a free Welcome Pack), not demo, not
//   reversed, revealed within the last SHARE_HIT_DAYS (7) days, holding a card whose tier is Rare or better AND whose
//   Card Shop price is SHARE_HIT_MIN_BITS (2,000) or more. Accounts still before their first top-up (the "locked"
//   rule) don't earn it, like every other share reward.
// - One reward per opening, SHARE_HIT_BITS (200) Bonus Cardbits, ledger kind BONUS with key "share-hit:<openingId>",
//   so retries, a second tab or a refresh pay once. The bonus pays once per collector per Central day
//   (SHARE_HIT_DAILY_CAP, default 1; Trevor Dec 12 2026: "only available once per day for the bonus but they can share
//   as many times as they want"). Sharing itself is never limited; later shares that day just carry no bonus.
// - SHARE_HIT_PAY=visit (default): the opening gets its own link, cardbit.com/h/<token>. It pays when someone else
//   opens it: a real browser (bots and link previews skipped, and the pay call only comes from page script), a
//   different visitor cookie that has never been signed in to the sharer's account, a different connection from the
//   one the sharer shared from or signed in on, and not the sharer's account. SHARE_HIT_PAY=tap pays on the Share
//   Image / Save PNG / Copy Link tap instead (can't be verified). SHARE_HIT=off turns the reward off.
// - A refund/reversal of the opening after payment doesn't claw back automatically (staff can via Adjust Balance).
import { randomBytes } from "node:crypto";
import type { Prisma, PrismaClient, SiteCopy } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { priceKey } from "../core/stock.server";
import { cookieValue, currentCustomer } from "../core/auth.server";
import { clientIp } from "../region.server";
import { VISITOR_COOKIE, isBot } from "../analytics/track.server";
import { DEFAULT_TIERS, tierFor, tierRules } from "../store/tiers";
import { centralDay } from "./share-reward.server";
import { addNotice } from "./notices.server";
import { unlocked } from "../promos/unlock.server";
import { packSlug } from "../seo-content.server";
import { replayPath, replayTokenForOpening } from "./replay.server";

type Db = PrismaClient | Prisma.TransactionClient;
type Env = Record<string, string | undefined>;
const int = (v: string | undefined, d: number, max: number) => (v != null && /^\d+$/.test(v) ? Math.min(max, Number(v)) : d);

export const RARE_OR_BETTER = ["Rare", "Epic", "Legendary", "Mythic"];
export function shareHitConfig(env: Env = process.env) {
  return {
    on: env.SHARE_HIT !== "off",
    bits: int(env.SHARE_HIT_BITS, 200, 5000),
    minBits: int(env.SHARE_HIT_MIN_BITS, 2000, 10_000_000),
    mode: (env.SHARE_HIT_PAY === "tap" ? "tap" : "visit") as "visit" | "tap",
    dailyCap: int(env.SHARE_HIT_DAILY_CAP, 1, 100),
    days: int(env.SHARE_HIT_DAYS, 7, 60),
  };
}
const DAY = 86_400_000;
const TOKEN_RE = /^[A-Za-z0-9_-]{10,40}$/;
export const shareHitKey = (openingId: string) => `share-hit:${openingId}`;
export const shareHitPath = (token: string) => `/h/${token}`;

export type ShareHitCard = { copyId: string; name: string; tier: string; valueBits: number };

/** The best qualifying card in an opening (highest value), or null. Value = the card's Card Shop price (the copy's own
 *  price, else the printing's current retail, else its buyback), the same number Biggest Hits ranks by. The tier is the
 *  one it was pulled at (else the pack's current cutoffs). */
export async function qualifyingCard(db: Db, openingId: string, packId: string, env: Env = process.env): Promise<ShareHitCard | null> {
  const { minBits } = shareHitConfig(env);
  const copies: SiteCopy[] = await db.siteCopy.findMany({ where: { openingId, demo: false } });
  if (!copies.length) return null;
  const [prices, pack] = await Promise.all([
    db.sitePrice.findMany({ where: { printingKey: { in: [...new Set(copies.map((c) => priceKey(c.printingKey, c.condition)))] } } }),
    db.sitePack.findUnique({ where: { id: packId }, select: { tierRules: true } }),
  ]);
  const byKey = new Map(prices.map((p) => [p.printingKey, p]));
  const rules = pack ? tierRules(pack.tierRules) : DEFAULT_TIERS;
  let best: ShareHitCard | null = null;
  for (const c of copies) {
    const p = byKey.get(priceKey(c.printingKey, c.condition));
    const value = c.retailBits ?? p?.retailBits ?? p?.buybackBits ?? 0;
    const tier = c.pulledTier ?? tierFor(value, rules);
    if (!tier || !RARE_OR_BETTER.includes(tier) || value < minBits) continue;
    if (!best || value > best.valueBits) best = { copyId: c.id, name: c.name, tier, valueBits: value };
  }
  return best;
}

type Customer = { id: string; email: string; frozenAt?: Date | null; closedAt?: Date | null };
type Why = "off" | "not_found" | "not_paid" | "too_old" | "no_hit" | "locked" | "on_hold" | "daily_done";

async function check(db: PrismaClient, customer: Customer, openingId: string, env: Env, now: Date) {
  const cfg = shareHitConfig(env);
  if (!cfg.on) return { cfg, why: "off" as Why };
  const o = await db.siteOpening.findUnique({ where: { id: openingId } });
  if (!o || o.customerId !== customer.id) return { cfg, why: "not_found" as Why };
  if (o.demo || o.reversedAt || !(o.priceBits > 0)) return { cfg, why: "not_paid" as Why };
  const at = o.revealedAt ?? o.createdAt;
  if (!o.revealedAt || now.getTime() - at.getTime() > cfg.days * DAY) return { cfg, why: "too_old" as Why };
  const card = await qualifyingCard(db, o.id, o.packId, env);
  if (!card) return { cfg, why: "no_hit" as Why };
  if (customer.frozenAt || customer.closedAt) return { cfg, why: "on_hold" as Why, opening: o, card };
  if (!(await unlocked(db, customer))) return { cfg, why: "locked" as Why, opening: o, card };
  return { cfg, why: null, opening: o, card };
}

function view(cfg: ReturnType<typeof shareHitConfig>, row: { token: string; paidAt: Date | null; paidBits: number | null } | null, origin: string) {
  return {
    status: row?.paidAt ? "paid" : row ? "pending" : "ready",
    link: row ? origin.replace(/\/$/, "") + shareHitPath(row.token) : null,
    paidBits: row?.paidBits ?? null,
  };
}

/** GET: may this opening earn the reward, and where does it stand? Used to highlight the Share button. */
export async function shareHitInfo(db: PrismaClient, customer: Customer, openingId: string, origin: string, env: Env = process.env, now = new Date()) {
  const r = await check(db, customer, openingId, env, now);
  const base = { on: r.cfg.on, bits: r.cfg.bits, minBits: r.cfg.minBits, mode: r.cfg.mode };
  if (r.why && r.why !== "locked" && r.why !== "on_hold") return { ...base, hit: false, eligible: false, reason: r.why };
  const row = await db.siteShareHit.findUnique({ where: { openingId } });
  // Today's bonus already paid (by another opening): the button still lights up, the share is free, no +200 promised.
  const why: Why | null = r.why ?? (!row?.paidAt && (await paidToday(db, customer.id, now)) >= r.cfg.dailyCap ? "daily_done" : null);
  return { ...base, hit: true, card: r.card, eligible: !why, reason: why, ...view(r.cfg, row, origin) };
}

async function paidToday(db: Db, customerId: string, now: Date) {
  const day = centralDay(now);
  const recent = await db.siteShareHit.findMany({ where: { customerId, paidAt: { gte: new Date(now.getTime() - 2 * DAY) } }, select: { paidAt: true } });
  return recent.filter((r) => r.paidAt && centralDay(r.paidAt) === day).length;
}

/** Pay a row once (inside a transaction). Returns the bits paid, or 0 when it was already paid / the cap is reached. */
async function pay(tx: Prisma.TransactionClient, row: { id: string; customerId: string; openingId: string; cardName: string }, bits: number, cap: number, now: Date, visit: { visitorId: string | null; ip: string | null }) {
  await tx.$queryRaw`SELECT id FROM "SiteShareHit" WHERE id = ${row.id} FOR UPDATE`;
  const fresh = await tx.siteShareHit.findUnique({ where: { id: row.id } });
  if (!fresh || fresh.paidAt) return 0;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"share-hit-cap:" + row.customerId}))`;
  if ((await paidToday(tx, row.customerId, now)) >= cap) return 0;
  const { replay } = await applyLedger(tx, { customerId: row.customerId, delta: bits, kind: "BONUS", idempotencyKey: shareHitKey(row.openingId), ref: `share-hit:${row.id}`, note: `Shared Hit reward: ${row.cardName}` });
  if (replay) return 0;
  await tx.siteShareHit.update({ where: { id: row.id }, data: { paidAt: now, paidBits: bits, payVisitorId: visit.visitorId, payIp: visit.ip } });
  await addNotice(tx, row.customerId, { kind: "share", title: "Shared Hit Reward", body: `+${bits.toLocaleString("en-US")} Bonus Cardbits for sharing your ${row.cardName}`, href: "/account", dedupeKey: shareHitKey(row.openingId) });
  return bits;
}

/** POST {action:"link"} (the Share dialog opened) or {action:"start"} (the collector tapped Share Image, Save PNG or
 *  Copy Link) on a qualifying opening. Makes (once) the opening's share link; "start" in tap mode also pays. */
export async function startShareHit(db: PrismaClient, customer: Customer, openingId: string, request: Request, origin: string, env: Env = process.env, now = new Date(), payNow = true) {
  const r = await check(db, customer, openingId, env, now);
  if (r.why) return { ok: false as const, reason: r.why, bits: r.cfg.bits, mode: r.cfg.mode };
  const { cfg, card } = r;
  const visitorId = cookieValue(request, VISITOR_COOKIE)?.slice(0, 40) ?? null;
  const ip = clientIp(request);
  let row = await db.siteShareHit.findUnique({ where: { openingId } });
  // Today's bonus already paid: the share goes out as normal (the client keeps its plain/invite link), no bonus link.
  if (!row && (await paidToday(db, customer.id, now)) >= cfg.dailyCap) return { ok: false as const, reason: "daily_done" as Why, bits: cfg.bits, mode: cfg.mode };
  if (!row) {
    try {
      row = await db.siteShareHit.create({ data: { token: randomBytes(9).toString("base64url"), customerId: customer.id, openingId, copyId: card!.copyId, cardName: card!.name, valueBits: card!.valueBits, mode: cfg.mode, sharerVisitorId: visitorId, sharerIp: ip } });
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
      row = await db.siteShareHit.findUnique({ where: { openingId } });
    }
  }
  if (!row) throw new Error("share hit row missing");
  let paid = 0;
  if (cfg.mode === "tap" && payNow && !row.paidAt) {
    paid = await db.$transaction((tx) => pay(tx, row!, cfg.bits, cfg.dailyCap, now, { visitorId, ip }));
    row = (await db.siteShareHit.findUnique({ where: { id: row.id } }))!;
  }
  const capped = cfg.mode === "tap" && payNow && !row.paidAt;
  return { ok: true as const, bits: cfg.bits, mode: cfg.mode, paidNow: paid, capped, ...view(cfg, row, origin) };
}

/** /h/<token>: where the link goes. The hit's Rip Replay (Dec 12 2026: friends watch the pull, then open their own),
 *  else the pack page the hit came from; either way with the sharer's invite code. */
export async function shareHitTarget(db: PrismaClient, token: string, refCode: (customerId: string) => Promise<string | null>) {
  if (!TOKEN_RE.test(token)) return null;
  const row = await db.siteShareHit.findUnique({ where: { token } });
  if (!row) return null;
  const o = await db.siteOpening.findUnique({ where: { id: row.openingId }, select: { packId: true } });
  const ref = await refCode(row.customerId).catch(() => null);
  const q = new URLSearchParams({ hit: token, ...(ref ? { ref } : {}), utm_source: "share", utm_medium: "social", utm_campaign: "shared-hit" });
  const replay = await replayTokenForOpening(db, row.openingId).catch(() => null);
  if (replay) return `${replayPath(replay)}?${q}`;
  return `/packs/${encodeURIComponent(packSlug(o?.packId ?? ""))}?${q}`.replace("/packs/?", "/packs?");
}

/** POST /api/share-hit {action:"visit", token}: page script on the landing page reports a real visit. Pays the sharer
 *  when the visit is someone else's. Always answers {ok:true} to the visitor (no hints about why it didn't count). */
export async function visitShareHit(db: PrismaClient, token: string, request: Request, env: Env = process.env, now = new Date()) {
  const cfg = shareHitConfig(env);
  if (!cfg.on || cfg.mode !== "visit" || !TOKEN_RE.test(token)) return { counted: false, why: "off" };
  const row = await db.siteShareHit.findUnique({ where: { token } });
  if (!row) return { counted: false, why: "not_found" };
  await db.siteShareHit.update({ where: { id: row.id }, data: { visits: { increment: 1 } } });
  if (row.paidAt) return { counted: false, why: "paid" };
  if (now.getTime() - row.createdAt.getTime() > cfg.days * DAY) return { counted: false, why: "expired" };
  if (isBot(request.headers.get("user-agent") || "")) return { counted: false, why: "bot" };
  const visitorId = cookieValue(request, VISITOR_COOKIE)?.slice(0, 40) ?? null;
  const ip = clientIp(request);
  if (!visitorId) return { counted: false, why: "no_cookie" };
  const viewer = await currentCustomer(db, request).catch(() => null);
  if (viewer?.id === row.customerId) return { counted: false, why: "self" };
  if (visitorId === row.sharerVisitorId) return { counted: false, why: "same_browser" };
  if (ip && ip === row.sharerIp) return { counted: false, why: "same_connection" };
  // The sharer's own other browsers and connections: any visit signed in to their account, any of their sign-ins.
  const [ownBrowser, ownIp] = await Promise.all([
    db.siteVisit.findFirst({ where: { customerId: row.customerId, visitorId }, select: { id: true } }),
    ip ? db.siteSession.findFirst({ where: { customerId: row.customerId, ip }, select: { id: true } }) : Promise.resolve(null),
  ]);
  if (ownBrowser) return { counted: false, why: "same_browser" };
  if (ownIp) return { counted: false, why: "same_connection" };
  const owner = await db.siteCustomer.findUnique({ where: { id: row.customerId }, select: { frozenAt: true, closedAt: true } });
  if (!owner || owner.frozenAt || owner.closedAt) return { counted: false, why: "on_hold" };
  const opening = await db.siteOpening.findUnique({ where: { id: row.openingId }, select: { reversedAt: true } });
  if (!opening || opening.reversedAt) return { counted: false, why: "reversed" };
  const paid = await db.$transaction((tx) => pay(tx, row, cfg.bits, cfg.dailyCap, now, { visitorId, ip }));
  return paid ? { counted: true, why: null } : { counted: false, why: "cap" };
}

/** Staff report (Card Broker / internal): shared hits in a date range with paid totals. */
export async function shareHitReport(db: PrismaClient, since: Date, until = new Date()) {
  const rows = await db.siteShareHit.findMany({ where: { createdAt: { gte: since, lt: until } }, orderBy: { createdAt: "desc" }, take: 2000 });
  const paid = rows.filter((r) => r.paidAt);
  return {
    shared: rows.length,
    paid: paid.length,
    paidBits: paid.reduce((s, r) => s + (r.paidBits ?? 0), 0),
    linkOpens: rows.reduce((s, r) => s + r.visits, 0),
    rows: rows.map((r) => ({ id: r.id, customerId: r.customerId, openingId: r.openingId, card: r.cardName, valueBits: r.valueBits, mode: r.mode, visits: r.visits, sharedAt: r.createdAt.toISOString(), paidAt: r.paidAt?.toISOString() ?? null, paidBits: r.paidBits })),
  };
}
