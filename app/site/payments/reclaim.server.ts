// Automatic card return after a refund or chargeback (Trevor, Dec 2 2026).
//
// When a refunded or disputed payment's Cardbits were already spent, the balance only covers part of
// it and the rest is "owed". This takes cards back from the customer's vault to cover what is owed:
// - Only cards still sitting in the vault (VAULTED, not staged for a restock, not demo). Cards in a
//   shipment (SHIP_LOCKED / SHIPPED) or already sold back are never touched.
// - Newest cards first, each counted at today's buyback offer (the same offer Sell Back would pay,
//   without the Pack Pass Ultimate bonus; 90% (BUYBACK_SHARE) of the copy's price, rounded half up, when the price
//   feed has no offer). Cards with no value are skipped. Stops once the owed amount is covered.
//   Policies (Refund Policy 8) say the same: vaulted cards of equal or greater buyback value.
// - Returned cards go to Draft tagged for the hourly auto-restock, the same as a sell-back.
// - If the last card is worth more than what was still owed, the difference goes back to the
//   customer's balance as a REFUND ledger row, so they never lose value.
// - Logged as a SiteStaffAction "auto_reclaim" (actor system) keyed by the refund/dispute, so a
//   replayed webhook never takes cards twice. Card Broker's customer page lists it with staff actions.
import type { Prisma } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { buybackBitsFor } from "../core/buyback";

type Tx = Prisma.TransactionClient;

export type ReclaimResult = { replay: boolean; cards: number; recoveredBits: number; creditedBits: number; owedLeft: number; copyIds: string[] };

export const RECLAIM_ACTOR = "system:refund";

export async function reclaimVaultCards(
  tx: Tx,
  input: { customerId: string; owedBits: number; key: string; kind: "REFUND" | "CHARGEBACK"; ref: string; label: string },
): Promise<ReclaimResult> {
  const requestId = `reclaim:${input.key}`.slice(0, 190);
  const prior = await tx.siteStaffAction.findUnique({ where: { requestId } });
  if (prior) {
    const d = (prior.detail ?? {}) as Partial<ReclaimResult>;
    return { replay: true, cards: d.cards ?? 0, recoveredBits: d.recoveredBits ?? 0, creditedBits: d.creditedBits ?? 0, owedLeft: d.owedLeft ?? 0, copyIds: d.copyIds ?? [] };
  }
  const owed = Math.max(0, Math.floor(input.owedBits));
  const none = { replay: false, cards: 0, recoveredBits: 0, creditedBits: 0, owedLeft: owed, copyIds: [] as string[] };
  if (owed === 0) return none;

  // Lock the customer's vault so a sell-back, ship request or trade can't race the reclaim.
  const rows = await tx.$queryRaw<{ id: string; retailBits: number | null; buybackBits: number | null }[]>`
    SELECT c.id, c."retailBits", p."buybackBits" FROM "SiteCopy" c
    LEFT JOIN "SitePrice" p ON p."printingKey" = c."printingKey"
    WHERE c."ownerId" = ${input.customerId} AND c.status = 'VAULTED' AND c."restockId" IS NULL AND c.demo = false
    ORDER BY c."updatedAt" DESC, c.id DESC
    FOR UPDATE OF c`;
  const take: { id: string; bits: number }[] = [];
  let sum = 0;
  for (const r of rows) {
    if (sum >= owed) break;
    const bits = r.buybackBits ?? (r.retailBits ? buybackBitsFor(r.retailBits) : 0);
    if (bits <= 0) continue;
    take.push({ id: r.id, bits });
    sum += bits;
  }
  if (!take.length) {
    await tx.siteStaffAction.create({
      data: { action: "auto_reclaim", actor: RECLAIM_ACTOR, customerId: input.customerId, orderType: "PAYMENT", orderRef: input.ref, reason: `${input.label}: no vault cards to return`.slice(0, 300), requestId, detail: none },
    });
    return none;
  }

  for (const t of take) {
    const n = await tx.siteCopy.updateMany({
      where: { id: t.id, status: "VAULTED", ownerId: input.customerId },
      data: { status: "DRAFT", ownerId: null, orderId: null, autoRestock: true },
    });
    if (n.count !== 1) throw Error("A vault card changed while returning it. Retry.");
    await tx.siteCopyEvent.create({
      data: { copyId: t.id, fromStatus: "VAULTED", toStatus: "DRAFT", actor: RECLAIM_ACTOR, reason: `${input.label}: returned to cover ${input.kind.toLowerCase()} (${t.bits} Cardbits)`.slice(0, 300) },
    });
  }
  const recoveredBits = Math.min(sum, owed);
  const creditedBits = sum - recoveredBits;
  if (creditedBits > 0)
    await applyLedger(tx, {
      customerId: input.customerId,
      delta: creditedBits,
      kind: "REFUND",
      idempotencyKey: `${requestId}:extra`.slice(0, 190),
      ref: input.ref,
      note: "Cards returned after a refund: extra card value back",
    });
  const result = { replay: false, cards: take.length, recoveredBits, creditedBits, owedLeft: owed - recoveredBits, copyIds: take.map((t) => t.id) };
  await tx.siteStaffAction.create({
    data: {
      action: "auto_reclaim",
      actor: RECLAIM_ACTOR,
      customerId: input.customerId,
      orderType: "PAYMENT",
      orderRef: input.ref,
      reason: `${input.label}: ${take.length} vault card${take.length === 1 ? "" : "s"} returned to stock`.slice(0, 300),
      requestId,
      detail: result,
    },
  });
  return result;
}

/** Chargeback won after cards were returned: the cards may already be back in packs, so give their value back in Cardbits. */
export async function returnReclaimedValue(tx: Tx, input: { customerId: string; key: string; ref: string }) {
  const a = await tx.siteStaffAction.findUnique({ where: { requestId: `reclaim:${input.key}`.slice(0, 190) } });
  const recovered = ((a?.detail ?? {}) as Partial<ReclaimResult>).recoveredBits ?? 0;
  if (recovered <= 0) return 0;
  await applyLedger(tx, {
    customerId: input.customerId,
    delta: recovered,
    kind: "CHARGEBACK",
    idempotencyKey: `reclaim-won:${input.key}`.slice(0, 190),
    ref: input.ref,
    note: "Chargeback won: value of returned cards back in Cardbits",
  });
  return recovered;
}
