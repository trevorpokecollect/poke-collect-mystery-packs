// One person, one account (Official Rules; Trevor, Dec 15 2026): the Daily Giveaway refuses online entry actions from
// an account that looks like a second account of someone who already enters. Linked means EITHER
//   - the same browser: a cb_vid visitor cookie (SiteVisit) or a Welcome Pack browser id that the other account used, OR
//   - the same internet connection (an IP either account signed in from) AND the same full name (letters only, word order
//     ignored, at least two words), e.g. "Tony Jones" and "Jones Tony".
// Accounts that have paid are never blocked. The older account must have entered in the last 7 days (it is the one in use).
// A shared connection alone never blocks (households, phone carriers, dorms). Only the NEWER account is refused; the
// older one keeps entering. Test/staff accounts never count. Kill switch SITE_GIVEAWAY_TWIN_CHECK=off; staff overrides
// SITE_GIVEAWAY_TWIN_ALLOW = comma-separated customer ids.
import type { Prisma, PrismaClient } from "@prisma/client";
import { testCustomerIds } from "../core/test-accounts.server";
import { SITE_GIVEAWAY_SHOP } from "../../giveaway/site-rates.server";

type Db = PrismaClient | Prisma.TransactionClient;

export const TWIN_MESSAGE =
  "Only one account per person can enter the Daily Giveaway. This account is linked to another Cardbit account that already enters, so please enter from that account. Think this is a mistake? Email Support@cardbit.com.";

/** Letters-only lowercase words, sorted; null unless there are at least two words. */
export function nameKey(name: string | null | undefined): string | null {
  const words = String(name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length < 2) return null;
  return [...new Set(words)].sort().join(" ");
}

export const twinCheckOn = (env: NodeJS.ProcessEnv = process.env) => env.SITE_GIVEAWAY_TWIN_CHECK !== "off";
const allowed = (id: string, env: NodeJS.ProcessEnv) =>
  (env.SITE_GIVEAWAY_TWIN_ALLOW ?? "").split(",").map((s) => s.trim()).filter(Boolean).includes(id);

export type Twin = { otherId: string; via: "browser" | "connection+name" };

/** The older giveaway account this one duplicates, or null. */
/** True once the account has paid real money (a credited top-up or a Pack Pass payment, including later chargebacks won). */
export async function hasPaid(db: Db, customerId: string): Promise<boolean> {
  const [topup, pass] = await Promise.all([
    db.siteTopup.findFirst({ where: { customerId, status: { in: ["CREDITED", "CHARGEBACK_WON"] } }, select: { id: true } }),
    db.siteSubscriptionPayment.findFirst({ where: { customerId, status: "CREDITED" }, select: { id: true } }),
  ]);
  return Boolean(topup || pass);
}

export const ACTIVE_DAYS = 7;
/** Giveaway day keys (YYYY-MM-DD) covering the last ACTIVE_DAYS days, with a day of slack for the Central-time roll. */
export function recentDays(now: Date): string[] {
  const out: string[] = [];
  for (let i = -1; i <= ACTIVE_DAYS; i++) out.push(new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10));
  return out;
}

export async function giveawayTwin(db: Db, customerId: string, env: NodeJS.ProcessEnv = process.env, now: Date = new Date()): Promise<Twin | null> {
  if (!twinCheckOn(env) || allowed(customerId, env)) return null;
  const me = await db.siteCustomer.findUnique({ where: { id: customerId }, select: { createdAt: true, name: true } });
  if (!me) return null;
  const testers = new Set(await testCustomerIds(db, env));
  if (testers.has(customerId)) return null;
  // Trevor, Dec 15 2026: never block a paying customer. Any credited top-up or Pack Pass payment exempts the account.
  if (await hasPaid(db, customerId)) return null;

  // Accounts linked to this one, by signal. Kept small: newest 40 sessions / 60 visits / 5 Welcome openings.
  const [visits, sessions, welcome] = await Promise.all([
    db.siteVisit.findMany({ where: { customerId }, select: { visitorId: true }, orderBy: { startedAt: "desc" }, take: 60 }),
    db.siteSession.findMany({ where: { customerId, ip: { not: null } }, select: { ip: true }, orderBy: { createdAt: "desc" }, take: 40 }),
    db.siteOpening.findMany({ where: { customerId, priceBits: 0, demo: false, welcomeBrowser: { not: null } }, select: { welcomeBrowser: true }, take: 5 }),
  ]);
  const visitorIds = [...new Set(visits.map((v) => v.visitorId))].slice(0, 20);
  const ips = [...new Set(sessions.map((s) => s.ip!))].slice(0, 20);
  const browsers = [...new Set(welcome.map((w) => w.welcomeBrowser!))];

  const [byVisit, byWelcome, byIp] = await Promise.all([
    visitorIds.length
      ? db.siteVisit.findMany({ where: { visitorId: { in: visitorIds }, customerId: { not: null }, NOT: { customerId } }, select: { customerId: true }, take: 50 })
      : [],
    browsers.length
      ? db.siteOpening.findMany({ where: { welcomeBrowser: { in: browsers }, NOT: { customerId } }, select: { customerId: true }, take: 20 })
      : [],
    ips.length
      ? db.siteSession.findMany({ where: { ip: { in: ips }, NOT: { customerId } }, select: { customerId: true }, take: 200 })
      : [],
  ]);
  const sameBrowser = new Set([...byVisit.map((v) => v.customerId!), ...byWelcome.map((o) => o.customerId)]);
  const sameIp = new Set(byIp.map((s) => s.customerId));
  for (const id of testers) { sameBrowser.delete(id); sameIp.delete(id); }
  const ids = [...new Set([...sameBrowser, ...sameIp])].slice(0, 200);
  if (!ids.length) return null;

  // Only older accounts that already take part in the giveaway count, so exactly one of a pair is refused.
  const [others, people] = await Promise.all([
    db.siteCustomer.findMany({ where: { id: { in: ids }, createdAt: { lt: me.createdAt } }, select: { id: true, name: true } }),
    db.cardbitGiveawayPerson.findMany({ where: { shop: SITE_GIVEAWAY_SHOP, customerId: { in: ids }, whatnotAt: { not: null } }, select: { customerId: true } }),
  ]);
  // Dec 15 2026 (first night live): a paying player was refused because of an older free account on the same device
  // that he had stopped using. Only an older account that ENTERED in the last ACTIVE_DAYS days counts, so people keep
  // entering from the account they actually use; two accounts entering side by side are still caught.
  const recent = people.length
    ? await db.cardbitGiveawayEvent.findMany({
        where: { shop: SITE_GIVEAWAY_SHOP, day: { in: recentDays(now) }, customerId: { in: people.map((p) => p.customerId) }, voided: false, entries: { gt: 0 } },
        select: { customerId: true }, distinct: ["customerId"],
      })
    : [];
  const entrants = new Set(recent.map((p) => p.customerId));
  const mine = nameKey(me.name);
  for (const o of others) {
    if (!entrants.has(o.id) || allowed(o.id, env)) continue;
    // Dec 15 2026: a top player shared a browser with a family member under another name. Two different full names on
    // one browser read as a household, so the browser only links when the names match or one account has no full name.
    const theirs = nameKey(o.name);
    if (sameBrowser.has(o.id) && (!mine || !theirs || mine === theirs)) return { otherId: o.id, via: "browser" };
  }
  if (mine) for (const o of others) {
    if (!entrants.has(o.id) || allowed(o.id, env)) continue;
    if (sameIp.has(o.id) && nameKey(o.name) === mine) return { otherId: o.id, via: "connection+name" };
  }
  return null;
}

/** Staff trail in Card Broker's giveaway audit list, at most once per account per day. */
export async function noteTwin(db: Db, customerId: string, twin: Twin, now = new Date()) {
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const detail = customerId + " linked to " + twin.otherId + " (" + twin.via + ")";
  const seen = await db.cardbitGiveawayAudit.findFirst({
    where: { shop: SITE_GIVEAWAY_SHOP, action: "duplicate-blocked", detail, createdAt: { gte: since } },
    select: { id: true },
  });
  if (!seen)
    await db.cardbitGiveawayAudit.create({ data: { shop: SITE_GIVEAWAY_SHOP, actor: "duplicate-check", action: "duplicate-blocked", detail } });
}
