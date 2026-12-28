// Staff tools for usernames and trades (Dec 1 2026). Used by the on-site staff page (/staff/community, SITE_STAFF_EMAILS)
// and by Card Broker over /internal/site-social (pairing secret). Every action is logged with the staff email.
import type { PrismaClient } from "@prisma/client";
import { staffResetUsername, staffUnlockUsername, alias } from "./usernames.server";
import { staffDecideTrade, staffTrades, staffUndoTrade } from "./trades.server";

/** A customer by email or username: username state, friend counts, recent username changes. */
export async function staffLookup(db: PrismaClient, q: string) {
  const v = q.trim().toLowerCase();
  if (!v) return null;
  const c = v.includes("@")
    ? await db.siteCustomer.findUnique({ where: { email: v } })
    : await db.siteCustomer.findFirst({ where: { OR: [{ usernameKey: v.replace(/_/g, "") }, { username: { equals: q.trim(), mode: "insensitive" } }] } });
  if (!c) return null;
  const [friends, blocksBy, blocksOf, changes, trades] = await Promise.all([
    db.siteFriend.count({ where: { status: "accepted", OR: [{ aId: c.id }, { bId: c.id }] } }),
    db.siteBlock.count({ where: { blockerId: c.id } }),
    db.siteBlock.count({ where: { blockedId: c.id } }),
    db.siteUsernameChange.findMany({ where: { customerId: c.id }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.siteTrade.count({ where: { OR: [{ fromId: c.id }, { toId: c.id }], status: "completed" } }),
  ]);
  return {
    id: c.id,
    email: c.email,
    username: c.username,
    shown: c.username ?? alias(c.id),
    locked: c.usernameLocked,
    profilePublic: c.profilePublic,
    friends,
    blockedByThem: blocksBy,
    blockedThem: blocksOf,
    tradesCompleted: trades,
    changes: changes.map((x) => ({ at: x.createdAt.toISOString(), from: x.oldName, to: x.newName, by: x.actor })),
  };
}

export { staffDecideTrade, staffTrades, staffUndoTrade, staffResetUsername, staffUnlockUsername };
