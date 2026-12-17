// Daily share reward (Trevor, Dec 4 2026: "a once a day XP or spark reward for sharing").
//
// Shares can't be verified, so this is click-only (like the Whatnot mission): tapping Share Image or Save PNG in the
// Share This Pull dialog pays once per Central calendar day. Never Cardbits, never giveaway entries, spins, the Weekly
// Leaderboard or pack odds. Both awards use unique event keys inside one transaction, so a double tap, retry or
// second tab pays once. SHARE_REWARD=off turns it off; SHARE_REWARD_XP / SHARE_REWARD_SPARKS set the amounts.
import type { PrismaClient } from "@prisma/client";
import { awardXp } from "../../lib/cardbit-levels.server";
import { SITE_SHOP, siteLevelsOn, siteSparksOn } from "../rewards/rewards.server";
import { addNotice } from "./notices.server";
import { boostSparks, sparkBoost } from "./events.server";

const num = (v: string | undefined, d: number) => (v != null && /^\d+$/.test(v) ? Math.min(1000, Number(v)) : d);
export const shareRewardOn = (env = process.env) => env.SHARE_REWARD !== "off";
export function shareRewardAmounts(env = process.env) {
  return { xp: siteLevelsOn() ? num(env.SHARE_REWARD_XP, 10) : 0, sparks: siteSparksOn(env) ? num(env.SHARE_REWARD_SPARKS, 50) : 0 };
}
/** Central calendar day, YYYY-MM-DD. */
export const centralDay = (at = new Date()) => at.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const keys = (customerId: string, day: string) => ({ xp: `share:${customerId}:${day}`, spark: `spark:share:${customerId}:${day}` });

/** Has today's share reward been paid? (for the dialog note and a daily mission row) */
export async function shareRewardToday(db: PrismaClient, customerId: string, now = new Date()) {
  const base = shareRewardAmounts();
  const amounts = { ...base, sparks: boostSparks(base.sparks, await sparkBoost(db, now)) };
  const k = keys(customerId, centralDay(now));
  const [xp, spark] = await Promise.all([
    db.cardbitXpEvent.findUnique({ where: { shop_eventKey: { shop: SITE_SHOP, eventKey: k.xp } } }),
    db.cardbitSparkTxn.findUnique({ where: { shop_eventKey: { shop: SITE_SHOP, eventKey: k.spark } } }),
  ]);
  return { on: shareRewardOn() && (amounts.xp > 0 || amounts.sparks > 0), claimed: !!(xp || spark), ...amounts };
}

/** Pay today's share reward once. Returns {already:true} when today's was already paid. */
export async function claimShareReward(db: PrismaClient, customerId: string, now = new Date()) {
  const base = shareRewardAmounts();
  const xp = base.xp;
  const sparks = boostSparks(base.sparks, await sparkBoost(db, now));
  if (!shareRewardOn() || (!xp && !sparks)) return { already: false, off: true, xp: 0, sparks: 0 };
  const k = keys(customerId, centralDay(now));
  try {
    return await db.$transaction(async (tx) => {
      if (sparks) {
        if (await tx.cardbitSparkTxn.findUnique({ where: { shop_eventKey: { shop: SITE_SHOP, eventKey: k.spark } } })) return { already: true, xp: 0, sparks: 0 };
        await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${SITE_SHOP}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
        await tx.$queryRaw`SELECT "customerId" FROM "CardbitSparkWallet" WHERE shop=${SITE_SHOP} AND "customerId"=${customerId} FOR UPDATE`;
        if (await tx.cardbitSparkTxn.findUnique({ where: { shop_eventKey: { shop: SITE_SHOP, eventKey: k.spark } } })) return { already: true, xp: 0, sparks: 0 };
        await tx.cardbitSparkTxn.create({ data: { shop: SITE_SHOP, customerId, eventKey: k.spark, kind: "share", delta: sparks, source: "share", note: "Daily share reward" } });
        await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, data: { balance: { increment: sparks } } });
      } else if (await tx.cardbitXpEvent.findUnique({ where: { shop_eventKey: { shop: SITE_SHOP, eventKey: k.xp } } })) {
        return { already: true, xp: 0, sparks: 0 };
      }
      if (xp) await awardXp(tx, { shop: SITE_SHOP, customerId, eventKey: k.xp, kind: "share", xp, source: "share" });
      await addNotice(tx, customerId, { kind: "share", title: "Daily Share Reward", body: [xp && `+${xp} XP`, sparks && `+${sparks.toLocaleString("en-US")} Sparks`].filter(Boolean).join(" · ") || null, href: "/rewards", dedupeKey: k.xp });
      return { already: false, xp, sparks };
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return { already: true, xp: 0, sparks: 0 };
    throw err;
  }
}
