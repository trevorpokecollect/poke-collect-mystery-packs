// "Ask to Trade" (Trevor, Dec 13 2026): "let people tap on the cards that show up in the live hits feed and the
// top hits of the day, that takes them to the card page which allows someone to notify the owner that they're
// interested in a trade."
//
// Rules
// - Pulls are anonymous on the feed, so the asker never learns who owns the card, and the owner never learns who asked.
//   The owner gets a bell notice only ("A collector wants to trade for your X"), at most one per card per day.
// - Asking also saves the printing to the asker's Want List, so the existing Trade Market alert (bell + email) tells
//   them if the owner puts it in a public Open To Trades binder. The card must still be in the owner's vault.
// - A card that was sold back is back in Cardbit's stock (the sheet points to packs / Buy From Cardbit in the Trade Market); a card that was
//   shipped has left Cardbit. Neither can be asked for.
// - Signed in, account open and not on hold, not your own card, not blocked either way. One ask per card per collector,
//   and at most ASK_DAILY asks a day. Values are never shown beyond what Live Pulls already shows.
import type { PrismaClient } from "@prisma/client";
import { addNotice } from "../notices.server";
import { wantKeyParts } from "../wants.server";
import { pulledCopy } from "../../store/store.server";
import { blockedBetween } from "./friends.server";
import { openTradeCardIds } from "./binders.server";

type Db = PrismaClient;

export const ASK_DAILY = 15;
const MAX_WANTS = 500;

export class InterestError extends Error {
  constructor(message: string, public code: string, public status = 400) {
    super(message);
  }
}

export type PullStatus = "vault" | "sold" | "shipped" | "gone";

function statusOf(c: { status: string; ownerId: string | null }): PullStatus {
  if (c.status === "SHIP_LOCKED" || c.status === "SHIPPED") return "shipped";
  if (c.status === "VAULTED" && c.ownerId) return "vault";
  if (c.status === "REMOVED") return "gone";
  return "sold"; // back with Cardbit: draft, for sale, pooled again or waiting for restock
}

/** The Pulled Card sheet: card, where it is now, and what this viewer can do. */
export async function pullCard(db: Db, copyId: string, viewerId: string | null) {
  const p = await pulledCopy(db, copyId);
  if (!p) return null;
  const status = statusOf(p.copy);
  const owner = status === "vault" ? p.copy.ownerId : null;
  const mine = !!viewerId && owner === viewerId;
  let asked = false;
  let onTrade = false;
  if (owner) {
    // Already on the Trade Market? Then the viewer can just send an offer there (the market shows the owner, by choice).
    onTrade = (await openTradeCardIds(db, owner)).has(copyId);
    if (viewerId && !mine) asked = !!(await db.siteTradeInterest.findUnique({ where: { copyId_customerId: { copyId, customerId: viewerId } }, select: { id: true } }));
  }
  const asks = mine ? await db.siteTradeInterest.count({ where: { copyId, ownerId: viewerId! } }) : 0;
  const forSale = status === "sold" && p.copy.status === "FOR_SALE";
  return {
    card: p.card,
    status,
    mine,
    asked,
    asks,
    canAsk: status === "vault" && !mine,
    tradeHref: onTrade && !mine ? `/trade?q=${encodeURIComponent(p.card.name)}` : null,
    shopHref: forSale ? "/trade#buy-from-cardbit" : null,
  };
}

/** Ask for a pulled card: anonymous bell notice to the owner + the printing on the asker's Want List. */
export async function askToTrade(db: Db, copyId: string, me: { id: string; closedAt: Date | null; frozenAt: Date | null }, now = new Date()) {
  if (me.closedAt || me.frozenAt) throw new InterestError("This account is on hold. Contact Support@cardbit.com.", "on_hold", 403);
  const p = await pulledCopy(db, copyId);
  if (!p) throw new InterestError("That card isn't available.", "not_found", 404);
  const status = statusOf(p.copy);
  if (status === "sold") throw new InterestError("This card was sold back to Cardbit, so it's back in our stock.", "sold", 409);
  if (status !== "vault") throw new InterestError("This card has left Cardbit.", "gone", 409);
  const ownerId = p.copy.ownerId!;
  if (ownerId === me.id) throw new InterestError("This is your card.", "mine", 409);
  // Blocked either way: answer as if sent, so nobody can use this to learn who blocked them or who owns the card.
  const blocked = await blockedBetween(db, me.id, ownerId);
  const since = new Date(now.getTime() - 24 * 3600_000);
  const existing = await db.siteTradeInterest.findUnique({ where: { copyId_customerId: { copyId, customerId: me.id } }, select: { id: true } });
  if (existing) return { asked: true, already: true, wantSaved: false };
  if ((await db.siteTradeInterest.count({ where: { customerId: me.id, createdAt: { gte: since } } })) >= ASK_DAILY)
    throw new InterestError(`You can ask about ${ASK_DAILY} cards a day. Try again tomorrow.`, "limit", 429);
  try {
    await db.siteTradeInterest.create({ data: { copyId, customerId: me.id, ownerId, createdAt: now } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return { asked: true, already: true, wantSaved: false };
    throw e;
  }
  // Save the printing to the asker's Want List (room permitting) so a later Open To Trades listing alerts them.
  const key = JSON.stringify(wantKeyParts(p.copy));
  let wantSaved = false;
  const has = await db.siteWant.findUnique({ where: { customerId_cardKey: { customerId: me.id, cardKey: key } }, select: { cardKey: true } });
  if (!has && (await db.siteWant.count({ where: { customerId: me.id } })) < MAX_WANTS) {
    await db.siteWant.create({ data: { customerId: me.id, cardKey: key } }).catch(() => null);
    wantSaved = true;
  }
  if (!blocked) {
    const onTrade = (await openTradeCardIds(db, ownerId)).has(copyId);
    const day = now.toISOString().slice(0, 10);
    const name = p.card.name;
    await addNotice(db, ownerId, {
      kind: "trade",
      title: `A Collector Wants to Trade for Your ${name}`,
      body: onTrade
        ? `A collector saw your ${name} in Live Pulls and wants to trade for it. It's already in your Open To Trades binder, so watch for an offer.`
        : `A collector saw your ${name} in Live Pulls and wants to trade for it. Put it in an Open To Trades binder on a public profile to get offers. We never share who asked.`,
      href: "/friends?tab=binders",
      dedupeKey: `trade-interest:${copyId}:${day}`,
      at: now,
    });
  }
  return { asked: true, already: false, wantSaved };
}

