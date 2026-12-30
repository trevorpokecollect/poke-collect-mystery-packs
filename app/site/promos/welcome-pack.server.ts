// Free Welcome Pack (Trevor, Dec 5 2026, 2:54 PM CT): "a free pack on signup and it's a randomizer from any of the
// packs, with the average being around $10 in value. The sell back is fine, I just think it's a good promo to get
// people to sign up." PREVIEW: off unless SITE_WELCOME_PACK=on.
//
// Every account can open one free pack. The server picks the edition at random from every active, in-stock pack,
// weighted so the average card value of a Welcome Pack is about SITE_WELCOME_PACK_TARGET Cardbits (default 1,000 =
// $10). Weights follow each pool's live average value, so they adjust as pools change: cheaper packs come up more
// often, Gold now and then. Then it is a normal fair draw from that pool, and the cards are ordinary vault cards
// (keep, ship, sell back, trade).
//
// Recorded as an opening with priceBits 0 (demo=false): paid-pack counts (missions, Holiday Tree, Santa Hat, XP and
// Sparks) already skip priceBits 0, and it never counts as the First Pack Guarantee's pack.
//
// One per person: once per account, and once per browser (Dec 6 2026; see sameBrowserClaimed).
import { blendLockIds, blendState, isBlend } from "../store/blend";
import { listedCopies } from "../store/list-read.server";
import { listMode } from "../store/pick-list";
import { smsJoined } from "./sms-consent";
import { freePackCheckState, signupWatchMode } from "./signup-watch.server";
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { isEscapeLock, notEscapeLocked, packEnded, SLAB_ALWAYS } from "../core/restock.server";
import { FRIDAY_ID } from "../core/friday";
import { isTestEmail, testCustomerIds } from "../core/test-accounts.server";
import { priceKey } from "../core/stock.server";
import { distinctPacks, maxDistinctPacks } from "../play/fair.server";
import { PACK_SLUGS } from "../share.server";

type Db = PrismaClient | Prisma.TransactionClient;

export function welcomePackOn(env: Record<string, string | undefined> = process.env) {
  return (env.SITE_WELCOME_PACK ?? "off").trim().toLowerCase() === "on";
}

export function welcomeTarget(env: Record<string, string | undefined> = process.env) {
  const n = Number(env.SITE_WELCOME_PACK_TARGET);
  // Trevor, Dec 6 2026 8:33 AM CT: "Let's also lower that to 8$ average per pack" (was 1,000 = $10).
  return Number.isSafeInteger(n) && n >= 100 && n <= 10_000 ? n : 800;
}

// promo: null leaves out other free openings such as the Free Pack Spin on a $20+ top-up (Dec 16 2026).
const WELCOME = { priceBits: 0, demo: false, promo: null } as const;

/**
 * Trevor, Dec 5 2026 7:25 PM CT: "We should probably lock the free pack behind email and SMS marketing sign up"
 * (worth it as marketing, about $6 a sign-up). The spin needs Cardbit email news AND a text alerts number on the
 * account (texting isn't live yet, so the number is saved and confirmed later, like Welcome Rewards). Each number can
 * be on only one account, which also backs up one-per-person. SITE_WELCOME_SIGNUP=off turns the requirement off.
 */
export function welcomeSignupOn(env: Record<string, string | undefined> = process.env) {
  return (env.SITE_WELCOME_SIGNUP ?? "on").trim().toLowerCase() !== "off";
}

/** Which sign-ups this customer still needs before the spin (true = still needed). */
export async function welcomeNeeds(db: Db, customerId: string, env: Record<string, string | undefined> = process.env) {
  if (!welcomeSignupOn(env)) return { email: false, sms: false };
  const m = await db.siteMarketing.findUnique({ where: { customerId } });
  const email = !!m?.emailOptInAt && (!m.emailOptOutAt || m.emailOptOutAt < m.emailOptInAt);
  const sms = smsJoined(m);
  return { email: !email, sms: !sms };
}

/** How close in time two sign-ins must be to count as the same browser for openings from before browser ids (24 hours). */
export const SHARED_IP_WINDOW_MS = 24 * 60 * 60 * 1000;

/** A browser id sent by the spin window (random, kept in that browser's storage). */
export function cleanBrowserId(v: unknown): string | null {
  return typeof v === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : null;
}

/**
 * One Welcome Pack per browser (Trevor, Dec 6 2026: "Only block the same browser"). It replaced one per internet
 * connection, which refused strangers sharing a phone carrier's address. True when another (non-test) account
 * already opened one from this browser. Openings from before browser ids were recorded count as the same browser
 * when that account signed in from the same IP with the exact same browser string within 24 hours.
 */
export async function sameBrowserClaimed(db: Db, customerId: string, browserId: string | null, windowMs = SHARED_IP_WINDOW_MS): Promise<boolean> {
  const testers = new Set(await testCustomerIds(db));
  if (browserId) {
    const rows = await db.siteOpening.findMany({ where: { welcomeBrowser: browserId, customerId: { not: customerId }, ...WELCOME }, select: { customerId: true }, take: 20 });
    if (rows.some((r) => !testers.has(r.customerId))) return true;
  }
  const mine = await db.siteSession.findMany({ where: { customerId, ip: { not: null }, userAgent: { not: null } }, select: { ip: true, userAgent: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 40 });
  if (!mine.length) return false;
  const ips = [...new Set(mine.map((s) => s.ip!))].slice(0, 20);
  const theirs = await db.siteSession.findMany({ where: { ip: { in: ips }, customerId: { not: customerId } }, select: { ip: true, userAgent: true, createdAt: true, customerId: true }, take: 500 });
  const near = new Set(
    theirs
      .filter((t) => mine.some((m) => m.ip === t.ip && m.userAgent === t.userAgent && Math.abs(m.createdAt.getTime() - t.createdAt.getTime()) <= windowMs))
      .map((t) => t.customerId),
  );
  for (const id of testers) near.delete(id);
  if (!near.size) return false;
  return (await db.siteOpening.count({ where: { customerId: { in: [...near] }, welcomeBrowser: null, ...WELCOME } })) > 0;
}

/** Opening ids of this customer's Welcome Pack (normally zero or one). */
export async function welcomeOpeningIds(db: Db, customerId: string) {
  return (await db.siteOpening.findMany({ where: { customerId, ...WELCOME }, select: { id: true } })).map((o) => o.id);
}

/** Why this customer can't open a Welcome Pack now, or null when they can. */
export async function welcomeBlock(db: Db, customerId: string, env: Record<string, string | undefined> = process.env, browserId: string | null = null): Promise<string | null> {
  if (!welcomePackOn(env)) return "off";
  const needs = await welcomeNeeds(db, customerId, env);
  const signup = needs.email || needs.sms ? "signup" : null;
  // Draft site only (Trevor, Dec 5 2026: test the spin on phone and desktop): every account can spin again.
  if (env.CARDBIT_DRAFT_SITE === "on" && env.SITE_WELCOME_PACK_RETEST === "on") return signup;
  if ((await welcomeOpeningIds(db, customerId)).length) return "used";
  const me = await db.siteCustomer.findUnique({ where: { id: customerId }, select: { email: true } });
  if (!isTestEmail(me?.email, env as NodeJS.ProcessEnv) && (await sameBrowserClaimed(db, customerId, browserId))) return "browser";
  if (signup) return signup;
  const check = await freePackCheckState(db, customerId, env); // waiting for a staff check (Dec 28 2026)
  return check === "waiting" ? "check" : check === "declined" ? "declined" : null;
}

/**
 * Weights over packs with average value v_i so the weighted average is the target: w_i ∝ exp(-λ·v_i), λ found by
 * bisection (the most even mix that hits the target). Target at or above every pack: all weight on the dearest;
 * at or below every pack: all on the cheapest.
 */
export function welcomeWeights(values: number[], target: number): number[] {
  if (!values.length) return [];
  const lo = Math.min(...values), hi = Math.max(...values);
  if (hi - lo < 1e-9) return values.map(() => 1 / values.length);
  if (target <= lo) return values.map((v) => (v === lo ? 1 : 0));
  if (target >= hi) return values.map((v) => (v === hi ? 1 : 0));
  const scale = hi - lo;
  const mix = (lambda: number) => {
    const raw = values.map((v) => Math.exp((-lambda * (v - lo)) / scale));
    const sum = raw.reduce((a, b) => a + b, 0);
    return raw.map((r) => r / sum);
  };
  const mean = (w: number[]) => w.reduce((s, x, i) => s + x * values[i], 0);
  let a = -60, b = 60; // mean falls as lambda rises
  for (let i = 0; i < 80; i++) {
    const m = (a + b) / 2;
    if (mean(mix(m)) > target) a = m;
    else b = m;
  }
  return mix((a + b) / 2);
}

/**
 * Live candidates: active, not ended, and with at least one full pack that can really be opened (the same
 * no-printing-twice check as the opening, so a pack that's out of stock can never be landed on); value = pool average
 * card value × cards per pack. Weights are worked out again from these on every spin, so the average stays on target
 * whichever packs are in stock (Trevor, Dec 6 2026).
 */
/** Kinds each pack had before a live Slab Invasion added "slab" (AppValue "site:slab-invasion"); empty when none is live. */
export async function slabInvasionKinds(db: Db): Promise<Map<string, string[]>> {
  const row = await Promise.resolve(db.appValue?.findUnique({ where: { key: "site:slab-invasion" } })).catch(() => null);
  if (!row) return new Map();
  try {
    const s = JSON.parse(row.value) as { ended?: boolean; packs?: Record<string, unknown> };
    if (s.ended || !s.packs) return new Map();
    return new Map(Object.entries(s.packs).filter(([, k]) => Array.isArray(k)).map(([id, k]) => [id, (k as unknown[]).map(String)]));
  } catch { return new Map(); }
}

/**
 * Packs no free pack ever lands on, whether or not they're on sale (Trevor, Dec 27 2026: "Make sure the free packs don't draw
 * booster"). Covers the Welcome Pack and every Free Pack, also one earned earlier and opened days later.
 * Friday Five (five cards worth at least 1,100 together, Dec 30 2026) never comes up either, whatever the setting says.
 * SITE_FREE_PACK_SKIP = pack names in the address (/packs/<name>) or ids, comma separated, in place of this list; "none" leaves no pack out.
 */
export const freePackSkips = (env: Record<string, string | undefined> = process.env): ReadonlySet<string> =>
  new Set([FRIDAY_ID, ...(env.SITE_FREE_PACK_SKIP?.trim() || "booster").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).map((s) => PACK_SLUGS[s] ?? s)]); // the Booster Pack's id is "prism"

/** Whether a pack can ever come up on the Welcome Pack / Free Pack Spin (before stock): the reel shows only these. */
export function freeSpinKind(p: { id: string; active?: boolean; priceBits: number; style?: string | null; itemKinds?: unknown }, invasion: Map<string, string[]>, env: Record<string, string | undefined> = process.env) {
  const k = invasion.get(p.id) ?? p.itemKinds;
  const raw = !Array.isArray(k) || k.every((x) => x === "card" || x === SLAB_ALWAYS);
  const blendsOn = (env.SITE_WELCOME_BLENDS ?? "on").trim().toLowerCase() !== "off";
  return p.active !== false && p.priceBits > 0 && p.style !== "box" && !freePackSkips(env).has(p.id) && raw && (blendsOn || !isBlend(p.id, env));
}

export async function welcomeCandidates(db: Db) {
  const packs = await db.sitePack.findMany({ where: { active: true, priceBits: { gt: 0 } } });
  // The Holiday Mystery Box (style "box", Dec 6 2026) is never a free Welcome Pack: it can hold slabs and sealed.
  // Neither is any pack that holds slabs or sealed product, such as the Slab Pack (Dec 8 2026).
  // Slab Invasion (Dec 17 2026 fix): while it runs, every named pack also lists "slab". Those packs stay Welcome Pack
  // candidates on the kinds they had before the event, and the free draw uses the pack's single cards only (never a slab).
  // A regular pack with permanent slabs (SLAB_ALWAYS, Dec 21 2026) is a candidate the same way.
  const invasion = await slabInvasionKinds(db);
  const kindsFor = (p: { id: string; itemKinds?: unknown }) => invasion.get(p.id) ?? p.itemKinds;
  const rawOnly = (p: { id: string; itemKinds?: unknown }) => { const k = kindsFor(p); return !Array.isArray(k) || k.every((x) => x === "card" || x === SLAB_ALWAYS); };
  // Shared-pool packs (Crown, Sapphire, Pixel; Trevor Dec 17 2026: "the two new packs ... work for the free pack spin
  // correctly"): a candidate on its live union pool (own chases + every source still lending, its English-only / Japanese
  // cap rules), the same pool a paid opening of it draws from (lockedPool). SITE_WELCOME_BLENDS=off leaves them out again.
  const blendsOn = (process.env.SITE_WELCOME_BLENDS ?? "on").trim().toLowerCase() !== "off";
  const skips = freePackSkips();
  const live = packs.filter((p) => !packEnded(p) && (p as { style?: string }).style !== "box" && !skips.has(p.id) && rawOnly(p) && (blendsOn || !isBlend(p.id)));
  if (!live.length) return [];
  const blends = live.filter((p) => isBlend(p.id) && listMode(p.id) !== "on");
  const sourceIds = [...new Set(blends.flatMap((p) => blendLockIds(p.id)).filter((id) => !live.some((p) => p.id === id)))];
  const sources = sourceIds.length ? await db.sitePack.findMany({ where: { id: { in: sourceIds } } }) : [];
  const readIds = [...new Set([...live.map((p) => p.id), ...sourceIds])];
  // Pools are small, so read each pooled copy; a copy without its own retail falls back to the printing's SitePrice.
  const copies = await db.siteCopy.findMany({ where: { status: "POOLED", kind: "card", packId: { in: readIds }, ...notEscapeLocked() }, select: { id: true, packId: true, printingKey: true, condition: true, retailBits: true, language: true, setName: true, era: true } });
  const keyOf = (c: { printingKey: string; condition: string }) => priceKey(c.printingKey, c.condition);
  const missing = [...new Set(copies.filter((c) => c.retailBits == null).map(keyOf))];
  const prices = missing.length ? await db.sitePrice.findMany({ where: { printingKey: { in: missing } }, select: { printingKey: true, retailBits: true } }) : [];
  const priceOf = new Map(prices.map((p) => [p.printingKey, p.retailBits]));
  const byPack = new Map<string, { n: number; sum: number; valued: number; printings: Map<string, number> }>();
  for (const c of copies) {
    const b = byPack.get(c.packId!) ?? { n: 0, sum: 0, valued: 0, printings: new Map<string, number>() };
    b.n++;
    b.printings.set(c.printingKey, (b.printings.get(c.printingKey) ?? 0) + 1);
    const v = c.retailBits ?? priceOf.get(keyOf(c)) ?? null;
    if (v != null) { b.sum += v; b.valued++; }
    byPack.set(c.packId!, b);
  }
  // List packs (Dec 23 2026): the singles on their published list, not their home pool.
  for (const p of live.filter((x) => listMode(x.id) === "on")) {
    const b = { n: 0, sum: 0, valued: 0, printings: new Map<string, number>() };
    for (const c of (await listedCopies(db as never, p.id)).filter((x) => x.kind === "card" && !isEscapeLock(x.restockId))) {
      const v = c.retailBits ?? priceOf.get(keyOf(c)) ?? null;
      b.n++;
      b.printings.set(c.printingKey, (b.printings.get(c.printingKey) ?? 0) + 1);
      if (v != null) { b.sum += v; b.valued++; }
    }
    byPack.set(p.id, b);
  }
  // Blends: the union's average value and whether it can fill a pack (same lending rules as the paid draw).
  const allPacks = [...packs, ...sources];
  const left = (own: readonly { printingKey: string }[], p: { cardsPerPack: number }) => {
    const m = new Map<string, number>();
    for (const c of own) m.set(c.printingKey, (m.get(c.printingKey) ?? 0) + 1);
    return maxDistinctPacks([...m.values()], p.cardsPerPack);
  };
  const valueOf = (c: (typeof copies)[number]) => c.retailBits ?? priceOf.get(keyOf(c)) ?? 0;
  for (const p of blends) {
    const st = blendState(p, allPacks as never, copies as never, valueOf as never, left as never);
    const pool = st.pool as unknown as typeof copies;
    const b = { n: 0, sum: 0, valued: 0, printings: new Map<string, number>() };
    for (const c of pool) {
      b.n++;
      b.printings.set(c.printingKey, (b.printings.get(c.printingKey) ?? 0) + 1);
      const v = c.retailBits ?? priceOf.get(keyOf(c)) ?? null;
      if (v != null) { b.sum += v; b.valued++; }
    }
    byPack.set(p.id, st.paused ? { n: 0, sum: 0, valued: 0, printings: new Map() } : b);
  }
  return live
    .map((p) => {
      const b = byPack.get(p.id);
      const avg = b && b.valued ? b.sum / b.valued : null;
      const enough = !!b && b.n >= p.cardsPerPack && distinctPacks([...b.printings.values()], p.cardsPerPack) > 0n;
      return { id: p.id, value: avg != null ? avg * p.cardsPerPack : null, enough };
    })
    .filter((c): c is { id: string; value: number; enough: true } => c.enough && c.value != null && c.value > 0);
}

/** Pick the Welcome Pack's edition (pack id) at random, or null when nothing is in stock. */
/** `target` overrides the average card value (the Free Pack Spin on a $20+ top-up uses its event's, Dec 16 2026). */
export async function pickWelcomePack(db: Db, env: Record<string, string | undefined> = process.env, rand: (n: number) => number = randomInt, exclude: ReadonlySet<string> = new Set(), target?: number) {
  const c = (await welcomeCandidates(db)).filter((x) => !exclude.has(x.id));
  if (!c.length) return null;
  const w = welcomeWeights(c.map((x) => x.value), target ?? welcomeTarget(env));
  const r = rand(1_000_000) / 1_000_000;
  let acc = 0;
  for (let i = 0; i < c.length; i++) {
    acc += w[i];
    if (r < acc) return c[i].id;
  }
  return c[c.length - 1].id;
}

const WELCOME_BLOCK = /\s*<!--welcome:start-->[\s\S]*?<!--welcome:end-->/g;
/** How It Works / Policies / Ask Latch: the Welcome Pack terms show only while SITE_WELCOME_PACK is on. */
export function withWelcomeCopy(html: string, on: boolean = welcomePackOn()) {
  // The free pack check's sentences (Dec 28 2026) show only while it is on for customers.
  const checked = signupWatchMode() === "on" ? html.replace(/<!--fpcheck:(start|end)-->/g, "") : html.replace(/<!--fpcheck:start-->[\s\S]*?<!--fpcheck:end-->/g, "");
  return on ? checked.replace(/<!--welcome:(start|end)-->/g, "") : checked.replace(WELCOME_BLOCK, "");
}
