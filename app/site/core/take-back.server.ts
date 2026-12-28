// Staff: take an account's cards back to inventory and close it (Trevor, Dec 28 2026), for accounts that broke the
// one account per person rule (Terms 2 and 14; Terms 17 covers closing the account and the cards).
//
// Each account is one transaction: every vault card goes to Draft tagged for the hourly restock (the same as a
// sell-back), open trade offers are cancelled, the account closes and its sessions end. A SiteStaffAction "take_back"
// keeps the list of cards, so a genuine customer who writes in can be put right (Reopen + Adjust Balance).
//
// Refused, with nothing changed:
// - the account isn't frozen (freeze first, so nothing moves in between, and a mistyped id can't empty a good account)
// - a payment on it hasn't been refunded yet, or a Pack Pass still renews
// - cards are being packed for shipping
import type { Prisma, PrismaClient } from "@prisma/client";
import { sellBackOffers } from "../engage/social/sellback-ref.server";
import { staffEmails } from "../shipping/staff.server";
import { balanceOf } from "./ledger.server";

type Tx = Prisma.TransactionClient;
export class TakeBackError extends Error {}

export const TAKE_BACK_MAX = 500;
/** Account ids from a pasted list (one per line, commas or spaces), each once. */
export function parseIds(raw: unknown): string[] {
  return [...new Set(String(raw ?? "").split(/[^A-Za-z0-9_-]+/).filter((x) => x.length >= 8 && x.length <= 64))];
}

const PAID = ["CREDITED"];
const RENEWING = ["PENDING", "ACTIVE", "PAST_DUE"];

export type TakeBackRow = {
  id: string; email: string; createdAt: string | null; closed: boolean; blocked: string | null;
  cards: { id: string; title: string; condition: string; offer: number | null }[]; value: number; unpriced: number; balance: number;
};

async function blockedBy(db: PrismaClient | Tx, c: { id: string; email: string; frozenAt: Date | null; closedAt: Date | null }) {
  if (staffEmails().has(c.email.trim().toLowerCase())) return "Staff account";
  if (c.closedAt) return "Already closed";
  if (!c.frozenAt) return "Not frozen";
  const [paid, plan, shipping] = await Promise.all([
    db.siteTopup.count({ where: { customerId: c.id, status: { in: PAID } } }),
    db.siteSubscription.count({ where: { customerId: c.id, status: { in: RENEWING } } }),
    db.siteCopy.count({ where: { ownerId: c.id, status: "SHIP_LOCKED" } }),
  ]);
  if (paid) return `${paid} payment${paid === 1 ? "" : "s"} not refunded yet`;
  if (plan) return "Pack Pass still renews";
  if (shipping) return `${shipping} card${shipping === 1 ? "" : "s"} being packed for shipping`;
  return null;
}

const vaultOf = (db: PrismaClient | Tx, ownerId: string) =>
  db.siteCopy.findMany({
    where: { ownerId, status: "VAULTED" }, orderBy: { id: "asc" },
    select: { id: true, title: true, condition: true, printingKey: true, retailBits: true },
  });

/** What would happen to each account. Changes nothing. */
export async function takeBackPreview(db: PrismaClient, ids: string[]): Promise<TakeBackRow[]> {
  const people = new Map((await db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, createdAt: true, frozenAt: true, closedAt: true } })).map((c) => [c.id, c]));
  const out: TakeBackRow[] = [];
  for (const id of ids) {
    const c = people.get(id);
    if (!c) {
      out.push({ id, email: "", createdAt: null, closed: false, blocked: "No such account", cards: [], value: 0, unpriced: 0, balance: 0 });
      continue;
    }
    const vault = await vaultOf(db, id);
    const offers = await sellBackOffers(db, vault);
    const cards = vault.map((v) => ({ id: v.id, title: v.title, condition: v.condition, offer: offers.get(v.id) ?? null }));
    out.push({
      id, email: c.email, createdAt: c.createdAt.toISOString(), closed: !!c.closedAt, blocked: await blockedBy(db, c), cards,
      value: cards.reduce((s, x) => s + (x.offer ?? 0), 0), unpriced: cards.filter((x) => x.offer == null).length, balance: await balanceOf(db, id),
    });
  }
  return out;
}

/** Take one account's cards back and close it. A retry on a finished account returns the first result. */
export async function takeBackAndClose(db: PrismaClient, actor: string, input: { customerId: string; reason: string }, now = new Date()) {
  const reason = input.reason.trim().replace(/\s+/g, " ").slice(0, 300);
  if (reason.length < 3) throw new TakeBackError("Add a reason (at least 3 characters).");
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SiteCustomer" WHERE id = ${input.customerId} FOR UPDATE`;
      const c = await tx.siteCustomer.findUnique({ where: { id: input.customerId }, select: { id: true, email: true, frozenAt: true, closedAt: true } });
      if (!c) throw new TakeBackError("No such account");
      if (c.closedAt) {
        const prior = await tx.siteStaffAction.findFirst({ where: { customerId: c.id, action: "take_back" }, orderBy: { createdAt: "desc" } });
        const d = (prior?.detail ?? {}) as { cards?: unknown[]; value?: number };
        if (prior) return { replay: true, cards: d.cards?.length ?? 0, value: d.value ?? 0 };
      }
      // Lock the vault first, so a sell-back, trade or ship request can't race this.
      await tx.$queryRaw`SELECT id FROM "SiteCopy" WHERE "ownerId" = ${c.id} ORDER BY id FOR UPDATE`;
      const blocked = await blockedBy(tx, c);
      if (blocked) throw new TakeBackError(blocked);
      const vault = await vaultOf(tx, c.id);
      const offers = await sellBackOffers(tx, vault);
      const ids = vault.map((v) => v.id);
      const n = await tx.siteCopy.updateMany({
        where: { id: { in: ids }, ownerId: c.id, status: "VAULTED" },
        data: { status: "DRAFT", ownerId: null, orderId: null, autoRestock: true },
      });
      if (n.count !== ids.length) throw new TakeBackError("A vault card changed. Try again.");
      await tx.siteCopyEvent.createMany({
        data: ids.map((copyId) => ({ copyId, fromStatus: "VAULTED", toStatus: "DRAFT", actor: `staff:${actor}`.slice(0, 190), reason: `Account closed, card back to inventory: ${reason}`.slice(0, 300) })),
      });
      await tx.siteTrade.updateMany({ where: { status: "pending", OR: [{ fromId: c.id }, { toId: c.id }] }, data: { status: "cancelled", reason: "account_closed", decidedAt: now } });
      await tx.siteCustomer.update({ where: { id: c.id }, data: { closedAt: now } });
      await tx.siteSession.updateMany({ where: { customerId: c.id, revokedAt: null }, data: { revokedAt: now } });
      const value = ids.reduce((s, id) => s + (offers.get(id) ?? 0), 0);
      await tx.siteStaffAction.create({
        data: {
          action: "take_back", actor, customerId: c.id, reason,
          detail: { cards: vault.map((v) => ({ id: v.id, title: v.title, condition: v.condition, offer: offers.get(v.id) ?? null })), value, balance: await balanceOf(tx, c.id) },
        },
      });
      return { replay: false, cards: ids.length, value };
    },
    { timeout: 20_000 },
  );
}

/** Run a list, one account at a time, until done or out of time (the page then offers Continue with the rest). */
export async function takeBackMany(db: PrismaClient, actor: string, ids: string[], reason: string, budgetMs = 20_000) {
  const until = Date.now() + budgetMs;
  const done = { closed: 0, cards: 0, value: 0, skipped: [] as { id: string; why: string }[], left: [] as string[] };
  for (const [i, customerId] of ids.entries()) {
    if (Date.now() > until) {
      done.left = ids.slice(i);
      break;
    }
    try {
      const r = await takeBackAndClose(db, actor, { customerId, reason });
      if (r.replay) done.skipped.push({ id: customerId, why: "Already done" });
      else {
        done.closed++;
        done.cards += r.cards;
        done.value += r.value;
      }
    } catch (e) {
      if (!(e instanceof TakeBackError)) console.error("[site] take-back failed", customerId, (e as Error).message);
      done.skipped.push({ id: customerId, why: e instanceof TakeBackError ? e.message : "Something went wrong. Try again." });
    }
  }
  return done;
}
