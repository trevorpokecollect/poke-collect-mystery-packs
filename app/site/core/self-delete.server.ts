// Delete Account by the customer (Trevor, Dec 5 2026; Apple requires it inside the iPhone app, guideline 5.1.1(v)).
// The same steps staff run for a "Delete Account" email task (close, then erase), done by the customer:
// - Blocked while a shipment is being packed (SHIP_LOCKED): those cards are on their way and must finish.
// - Cards still in My Vault are given up only when the customer ticks the box: they go back to stock as Drafts
//   tagged for the hourly restock, the same as a sell-back. Unused Cardbits are forfeited (Terms 4.8).
// - A Pack Pass plan stops renewing at the processor.
// - Then closeAccount + eraseCustomer (sessions revoked, personal data erased; transaction records kept, as the
//   Privacy Policy says). Logged as staff actions with actor "customer:self".
import type { PrismaClient } from "@prisma/client";
import { closeAccount, eraseCustomer } from "./admin-desk.server";
import { balanceOf } from "./ledger.server";

export const SELF_ACTOR = "customer:self";

export class SelfDeleteError extends Error {}

export async function deleteSummary(db: PrismaClient, customerId: string) {
  const [balance, vaulted, shipping] = await Promise.all([
    balanceOf(db, customerId),
    db.siteCopy.count({ where: { ownerId: customerId, status: "VAULTED" } }),
    db.siteCopy.count({ where: { ownerId: customerId, status: "SHIP_LOCKED" } }),
  ]);
  return { balance, vaulted, shipping };
}

export type SelfDeleteDeps = {
  cancelPlan: (customerId: string) => Promise<void>;
  unsubscribe: (email: string) => Promise<unknown>;
};

export async function selfDeleteAccount(
  db: PrismaClient,
  customer: { id: string; email: string },
  input: { confirm: unknown; giveUpCards: unknown },
  deps: SelfDeleteDeps,
) {
  if (String(input.confirm ?? "").trim().toUpperCase() !== "DELETE") throw new SelfDeleteError("Type DELETE to confirm.");
  const s = await deleteSummary(db, customer.id);
  if (s.shipping > 0)
    throw new SelfDeleteError(`${s.shipping} card${s.shipping === 1 ? " is" : "s are"} being packed for shipping. You can delete your account once the shipment is on its way.`);
  if (s.vaulted > 0 && input.giveUpCards !== true)
    throw new SelfDeleteError("Ship or sell back the cards in My Vault first, or check the box to give them up.");
  // Stop renewals first; if the processor can't be reached, stop before anything is erased.
  await deps.cancelPlan(customer.id);
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "SiteCopy" WHERE "ownerId" = ${customer.id} AND status = 'VAULTED' FOR UPDATE`;
    for (const r of rows) {
      const n = await tx.siteCopy.updateMany({
        where: { id: r.id, status: "VAULTED", ownerId: customer.id },
        data: { status: "DRAFT", ownerId: null, orderId: null, autoRestock: true },
      });
      if (n.count !== 1) throw new SelfDeleteError("A vault card changed while deleting. Try again.");
      await tx.siteCopyEvent.create({
        data: { copyId: r.id, fromStatus: "VAULTED", toStatus: "DRAFT", actor: SELF_ACTOR, reason: "Account deleted by the customer: card given up" },
      });
    }
  });
  const reason = "Customer deleted their account";
  const key = `self-delete-${customer.id}-${day}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 70);
  const now = await db.siteCustomer.findUnique({ where: { id: customer.id }, select: { closedAt: true } });
  if (!now?.closedAt) await closeAccount(db, SELF_ACTOR, { customerId: customer.id, reason, requestId: `${key}-close` });
  await eraseCustomer(db, SELF_ACTOR, { customerId: customer.id, reason, requestId: `${key}-erase`, confirmEmail: customer.email });
  await deps.unsubscribe(customer.email).catch((e) => console.error("[site] self-delete: Klaviyo unsubscribe failed", (e as Error).message));
  return { cardsGivenUp: s.vaulted, cardbitsForfeited: s.balance };
}
