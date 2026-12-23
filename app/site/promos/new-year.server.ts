// New Year Countdown engine (Trevor, Dec 23 2026: "another promotion similar to the advent calendar of the new year
// countdown. Something that makes you want to log in every day"; 500 Cardbits on Jan 1 picked on the decision card).
// Seven rockets, one a day, Dec 26 to Jan 1. Every reward is FIXED and the same for everyone, so there is no chance in
// it. A rocket not launched on its day is gone. The New Year's Day rocket (left = 0) needs FINAL_MIN_ROCKETS of the
// first six plus a Cardbits purchase (the Advent card's rule), or an accepted mail-in postcard.
//
// Same money rules as the Advent Calendar (holiday.server.ts), and the same table: SiteAdventClaim under its own event
// id with door = days left, unique per collector and rocket, so a double tap or a refresh never pays twice. Cardbits
// are promotional (ledger BONUS, ref promo:new-year). Self-exclusion pauses launches; a cool-off doesn't.
import type { Prisma, PrismaClient, SiteCustomer } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { advisoryLock } from "../core/lock-wait.server";
import { assertNotExcluded } from "../play/limits.server";
import { cardbitDay } from "../../lib/cardbit-levels";
import { spinIpKey } from "../../lib/cardbit-spinner.server";
import { SITE_REWARDS_SHOP } from "../../lib/cardbit-flags.server";
import { siteSparksOn } from "../rewards/rewards.server";
import { addNotice } from "../engage/notices.server";
import { hasFirstPurchase } from "./promos.server";
import { newYearLive } from "./new-year-mode";
import { FINAL_MIN_ROCKETS, ROCKETS, rewardText, type Rocket } from "./new-year-page";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const NEW_YEAR_EVENT = "newyear-2027";
export const NEW_YEAR_ACCOUNTS_PER_IP = 3;

export class NewYearError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
    this.name = "NewYearError";
  }
}

/** What the New Year's Day rocket still needs. */
async function finalStatus(db: Db, customerId: string) {
  const [launched, mailIn] = await Promise.all([
    db.siteAdventClaim.count({ where: { event: NEW_YEAR_EVENT, customerId, door: { gt: 0 } } }),
    db.cardbitMailIn.count({ where: { shop: SITE_REWARDS_SHOP, promo: "newyear", period: NEW_YEAR_EVENT, customerId, status: "accepted" } }),
  ]);
  const bought = await hasFirstPurchase(db, customerId);
  return { launched, bought, mailIn: mailIn > 0, ok: mailIn > 0 || (launched >= FINAL_MIN_ROCKETS && bought) };
}

/** The seven rockets for one collector, or for a visitor when customerId is null. */
export async function newYearView(db: PrismaClient, customerId: string | null, now = new Date()) {
  const today = cardbitDay(now);
  const claims = customerId ? await db.siteAdventClaim.findMany({ where: { event: NEW_YEAR_EVENT, customerId }, select: { door: true } }) : [];
  const done = new Set(claims.map((c) => c.door));
  const fin = customerId ? await finalStatus(db, customerId) : null;
  const rockets: Rocket[] = ROCKETS.map((r) => {
    if (done.has(r.left)) return { ...r, state: "launched" };
    if (r.day < today) return { ...r, state: "missed" };
    if (r.left === 0 && fin && !fin.ok) return { ...r, state: "locked", need: fin.launched >= FINAL_MIN_ROCKETS ? "purchase" : "rockets", launched: fin.launched };
    return { ...r, state: r.day === today ? "open" : "locked", ...(r.left === 0 && fin ? { launched: fin.launched } : {}) };
  });
  return { rockets, bought: !!fin && (fin.bought || fin.mailIn) };
}

async function addSparks(tx: Tx, customerId: string, eventKey: string, amount: number, source: string, note: string) {
  const shop = SITE_REWARDS_SHOP;
  await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${shop}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
  await tx.cardbitSparkTxn.create({ data: { shop, customerId, eventKey, kind: "holiday", delta: amount, source, note } });
  await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop, customerId } }, data: { balance: { increment: amount } } });
}

/** Launch one rocket. A second launch (refresh, double tap, another tab) returns the stored claim and pays nothing. */
export async function launchRocket(db: PrismaClient, customer: Pick<SiteCustomer, "id" | "frozenAt" | "closedAt">, left: unknown, opts: { ip?: string | null; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  if (!newYearLive(now.getTime())) throw new NewYearError("The New Year Countdown isn't open right now.");
  if (customer.frozenAt || customer.closedAt) throw new NewYearError("This account can't launch rockets right now. Email Support@cardbit.com.", 403);
  const n = typeof left === "string" && !/^\d$/.test(left) ? NaN : Number(left);
  const rocket = ROCKETS.find((r) => r.left === n);
  if (!rocket) throw new NewYearError("Choose a rocket.", 400);
  const customerId = customer.id, where = { event_customerId_door: { event: NEW_YEAR_EVENT, customerId, door: n } };
  const existing = await db.siteAdventClaim.findUnique({ where });
  if (existing) return { claim: existing, replay: true };
  const day = cardbitDay(now);
  if (rocket.day !== day) throw new NewYearError(rocket.day < day ? "This rocket could only be launched on its own day." : "This rocket isn't ready yet. Come back on its day.");
  await assertNotExcluded(db, customerId, now); // a cool-off keeps free rewards; self-exclusion pauses them
  const ipKey = spinIpKey(opts.ip);
  return db.$transaction(
    async (tx) => {
      await advisoryLock(tx, "site-newyear:" + customerId);
      const again = await tx.siteAdventClaim.findUnique({ where });
      if (again) return { claim: again, replay: true };
      if (n === 0) {
        const f = await finalStatus(tx, customerId);
        if (!f.ok) throw new NewYearError(f.launched >= FINAL_MIN_ROCKETS ? "The 2027 rocket is for collectors who have bought Cardbits." : `The 2027 rocket needs ${FINAL_MIN_ROCKETS} launches. You launched ${f.launched}.`);
      }
      if (ipKey) {
        await advisoryLock(tx, "site-newyear-ip:" + n + ":" + ipKey);
        const others = await tx.siteAdventClaim.findMany({ where: { event: NEW_YEAR_EVENT, door: n, ipKey, customerId: { not: customerId } }, distinct: ["customerId"], select: { customerId: true } });
        if (others.length >= NEW_YEAR_ACCOUNTS_PER_IP)
          throw new NewYearError(`This Rocket Is Used Up on This Internet Connection (${NEW_YEAR_ACCOUNTS_PER_IP} Accounts per Connection). Try From Another Connection Today.`, 429);
      }
      const claim = await tx.siteAdventClaim.create({ data: { event: NEW_YEAR_EVENT, customerId, door: n, day, ipKey } });
      const key = `newyear:${NEW_YEAR_EVENT}:${customerId}:${n}`, label = n === 0 ? "New Year Countdown: 2027 Rocket" : `New Year Countdown: Rocket ${n}`;
      const bits = rocket.reward.bits ?? 0, sparks = rocket.reward.sparks && siteSparksOn() ? rocket.reward.sparks : 0;
      if (bits) await applyLedger(tx, { customerId, delta: bits, kind: "BONUS", idempotencyKey: key + ":bits", ref: "promo:new-year", note: label });
      if (sparks) await addSparks(tx, customerId, `spark-${key}`, sparks, claim.id, label);
      return { claim: await tx.siteAdventClaim.update({ where: { id: claim.id }, data: { bits, sparks } }), replay: false };
    },
    { timeout: 20_000 },
  );
}

/** One bell notice a day while the countdown runs and today's rocket is waiting; launching it marks the notice read. */
export async function ensureNewYearNotice(db: PrismaClient, customerId: string, now = new Date()) {
  if (!newYearLive(now.getTime())) return null;
  const rocket = ROCKETS.find((r) => r.day === cardbitDay(now));
  if (!rocket) return null;
  const dedupeKey = `newyear-${rocket.left}`;
  const claimed = await db.siteAdventClaim.findUnique({ where: { event_customerId_door: { event: NEW_YEAR_EVENT, customerId, door: rocket.left } }, select: { id: true } });
  if (claimed) {
    await db.siteNotice.updateMany({ where: { customerId, dedupeKey: `${customerId}:${dedupeKey}`, readAt: null }, data: { readAt: now } });
    return null;
  }
  if (rocket.left === 0 && !(await finalStatus(db, customerId)).ok) return null; // don't ring for a rocket they can't launch
  return addNotice(db, customerId, {
    kind: "newyear",
    title: rocket.left ? `${rocket.left} ${rocket.left === 1 ? "Day" : "Days"} to 2027` : "Happy New Year!",
    body: `${rocket.left ? "Today's rocket" : "Your 2027 rocket"} is ready: ${rewardText(rocket.reward)}. Launch it before midnight CT.`,
    href: "/new-year",
    dedupeKey,
  });
}
