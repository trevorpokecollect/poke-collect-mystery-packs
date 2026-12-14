// Who can send or receive a trade right now (moved out of trades.server.ts, Dec 14 2026, so binders.server.ts can hide
// "Offer a Trade" for collectors who can't receive one: frozen, purchase review, cool-off, no username, 18+ not confirmed,
// or an excluded state). Same rules as before.
import type { Prisma, PrismaClient } from "@prisma/client";
import { EXCLUDED_STATES } from "../../region.server";
import { assertNotPaused, PlayPaused } from "../../play/limits.server";
import { ageConfirmed } from "../../../lib/cardbit-age.server";
import { SITE_SHOP } from "../../rewards/rewards.server";
import { SocialError } from "./friends.server";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

export async function assertTrader(db: Db | Tx, id: string, who: "you" | "them") {
  const c = await db.siteCustomer.findUnique({ where: { id }, select: { frozenAt: true, closedAt: true, riskStatus: true, username: true } });
  const you = who === "you";
  if (!c || c.closedAt) throw new SocialError("unavailable", you ? "Sign In to trade." : "This collector can't trade right now.", 403);
  if (c.frozenAt) throw new SocialError("on_hold", you ? "This account is on hold. Contact Support@cardbit.com." : "This collector can't trade right now.", 403);
  if (c.riskStatus === "review") throw new SocialError("review", you ? "Trading is paused on your account while we check a recent purchase. Contact Support@cardbit.com." : "This collector can't trade right now.", 403);
  if (!c.username) throw new SocialError("username", you ? "Pick a username first." : "This collector can't trade right now.", 403);
  try {
    await assertNotPaused(db as Db, id);
  } catch (e) {
    if (e instanceof PlayPaused) throw new SocialError("paused", you ? "Trading is paused during your break." : "This collector can't trade right now.", 403);
    throw e;
  }
  if (!(await ageConfirmed(db as Db, SITE_SHOP, id))) throw new SocialError("age", you ? "Confirm you're 18 or older to trade." : "This collector can't trade right now.", 403);
  // Excluded states: the state on their latest top-up.
  const last = await db.siteTopup.findFirst({ where: { customerId: id }, orderBy: { createdAt: "desc" }, select: { billingState: true } });
  if (last && (EXCLUDED_STATES as readonly string[]).includes(last.billingState.toUpperCase()))
    throw new SocialError("region", you ? "Trading isn't available in your state." : "This collector can't trade right now.", 403);
}

/** True when this collector could receive a trade offer right now. */
export async function canTrade(db: Db | Tx, id: string) {
  try {
    await assertTrader(db, id, "them");
    return true;
  } catch (e) {
    if (e instanceof SocialError) return false;
    throw e;
  }
}
