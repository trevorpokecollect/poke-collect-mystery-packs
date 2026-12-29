// Vault shipping for the standalone site: quote -> create (lock copies + take fee) -> buy label
// (staff) -> tracking webhooks -> delivered. Shopify is not involved.

import { sealedOz } from "../core/sealed";
import { liveEvent } from "../engage/events.server";
import { addNotice } from "../engage/notices.server";
import { NO_HOLD, holdBlocker, type ShipHold } from "./hold.server";
import type { Prisma, PrismaClient, SiteShipment } from "@prisma/client";
import type { FreeShip } from "../play/pass-perks.server";
import type { FirstShip } from "../promos/first-ship.server";
import type { HolidayShip } from "../promos/holiday-ship.server";
import { regionProofFor } from "../region-proof.server";
import { assertAllowedRegion, US_STATES, zipStateMismatch, type GeoLookup } from "../region.server";
import {
  cardsUntilFree,
  processBy,
  shippingFee,
  shipExtras,
  SLAB_OZ,
  type ShipItems,
  type FeeMethod,
  type ShippingFee,
} from "./policy";
import type { Address, Rate, ShippingProvider, Tracking } from "./shippo.server";
import { priceKey } from "../core/stock.server";
import { CopyLockError, FeePaymentError, type CopyStore, type FeePayer } from "./types";
import { PackageError, planParcel, type ParcelChoice } from "./packages.server";

export type ShipmentStatus =
  | "DRAFT"
  | "PAID"
  | "LABEL_PENDING"
  | "LABEL_PURCHASED"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "RETURNED"
  | "EXCEPTION"
  | "CANCELED";

export type ShipEmailKind = "shipment_created" | "shipment_shipped" | "shipment_delivered";

export type ShipNotifier = (kind: ShipEmailKind, shipment: SiteShipment & { items: { title: string }[] }) => Promise<void>;

export class ShippingError extends Error {
  constructor(
    message: string,
    public code:
      | "ADDRESS_INVALID"
      | "NOT_FOUND"
      | "WRONG_STATE"
      | "NO_RATE"
      | "LABEL_FAILED"
      | "PROVIDER_MISSING"
      | "DUPLICATE_COPY"
      | "BAD_PACKAGE"
      | "PASS_SHIP_USED"
      | "FIRST_SHIP_USED"
      | "HOLIDAY_SHIP_USED"
      | "ON_HOLD",
    public details: string[] = [],
  ) {
    super(message);
    this.name = "ShippingError";
  }
}

export type ShippingDeps = {
  db: PrismaClient;
  copies: CopyStore;
  fees: FeePayer;
  provider: ShippingProvider | null;
  geo?: GeoLookup | null;
  notify?: ShipNotifier;
  /** Cardbit's return / ship-from address. */
  from: Address;
  /** Preferred service level tokens (Shippo style, EasyPost rates are mapped to them), best first. */
  services?: string[];
  now?: () => Date;
  /** Pack Pass free shipping (app/site/play/pass-perks.server.ts). Left out, every fee applies as usual. */
  passShip?: {
    available(customerId: string, now: Date): Promise<FreeShip>;
    claim(tx: Prisma.TransactionClient, customerId: string, shipmentId: string, perk: NonNullable<FreeShip>, now: Date): Promise<boolean>;
  };
  /** Free First Shipment after $25 spent (app/site/promos/first-ship.server.ts). Left out, it never applies. */
  firstShip?: {
    available(customerId: string): Promise<FirstShip>;
    claim(tx: Prisma.TransactionClient, customerId: string, shipmentId: string, now: Date): Promise<boolean>;
  };
  /** Free Shipping Day (promos/holiday-ship.server.ts): buyers only, one per customer per event. Left out, the event frees every ship request. */
  holidayShip?: {
    available(customer: { id: string; email: string; staff: boolean }, now: Date): Promise<HolidayShip>;
    claim(tx: Prisma.TransactionClient, customer: { id: string; email: string; staff: boolean }, eventId: string, shipmentId: string, now: Date): Promise<boolean>;
  };
  /** Welcome Pack cards from a never-paid account among copyIds (promos/welcome-buyback.server.ts). Left out, no gate. */
  welcomeFee?: (customer: { id: string; email: string }, copyIds: string[]) => Promise<string[]>;
  /** Refunds postage paid by card once its shipment is canceled (pay-ship.server.ts). */
  refundPostage?: (shipmentId: string) => Promise<unknown>;
  /** Targeted shipping hold (hold.server.ts). Left out, shipments are never held. */
  hold?: (input: { customerId: string; valueBits: number; staff: boolean }, now: Date) => Promise<ShipHold>;
};

export const DEFAULT_SERVICES = ["usps_ground_advantage", "usps_priority", "ups_ground_saver", "ups_ground"];

export function fromAddressFromEnv(env: NodeJS.ProcessEnv = process.env): Address {
  return {
    name: env.CARDBIT_SHIP_FROM_NAME || "Cardbit",
    company: env.CARDBIT_SHIP_FROM_COMPANY || "Cardbit LLC",
    street1: env.CARDBIT_SHIP_FROM_STREET1 || "",
    street2: env.CARDBIT_SHIP_FROM_STREET2 || "",
    city: env.CARDBIT_SHIP_FROM_CITY || "",
    state: env.CARDBIT_SHIP_FROM_STATE || "",
    zip: env.CARDBIT_SHIP_FROM_ZIP || "",
    country: "US",
    phone: env.CARDBIT_SHIP_FROM_PHONE || "",
    email: env.CARDBIT_SHIP_FROM_EMAIL || "support@cardbit.com",
  };
}

// ---------- quote ----------

export function quoteShipment(cardCount: number, method: FeeMethod, valueBits = 0) {
  const fee = shippingFee(cardCount, method, valueBits);
  return { fee, cardsUntilFree: cardsUntilFree(cardCount), processWithinHours: 48 };
}

/** Normalizes untrusted form input to an Address. Throws ADDRESS_INVALID with field messages. */
export function parseAddress(raw: unknown): Address {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const f = (k: string, max = 120) => (typeof src[k] === "string" ? String(src[k]).trim().slice(0, max) : "");
  const a: Address = {
    name: f("name", 80),
    company: f("company", 80),
    street1: f("street1"),
    street2: f("street2"),
    city: f("city", 60),
    state: f("state", 20).toUpperCase(),
    zip: f("zip", 10),
    country: (f("country", 2) || "US").toUpperCase(),
    phone: f("phone", 20),
    email: f("email", 254),
  };
  const missing: string[] = [];
  if (!a.name) missing.push("Enter the recipient's name.");
  if (!a.street1) missing.push("Enter the street address.");
  if (!a.city) missing.push("Enter the city.");
  if (!US_STATES.has(a.state)) missing.push("Pick a state.");
  if (!/^\d{5}(-\d{4})?$/.test(a.zip)) missing.push("Enter a 5-digit ZIP code.");
  if (missing.length) throw new ShippingError("Check the delivery address.", "ADDRESS_INVALID", missing);
  return a;
}

// ---------- create ----------

/** Total card value of the customer's copies: copy retail, else Card Broker retail, else buyback (the store's priceBits fallback). */
export async function shipmentValueBits(db: ShippingDeps["db"], customerId: string, copyIds: string[]) {
  if (!copyIds.length) return 0;
  const copies = await db.siteCopy.findMany({
    where: { id: { in: copyIds }, ownerId: customerId },
    select: { printingKey: true, condition: true, retailBits: true },
  });
  const prices = await db.sitePrice.findMany({ where: { printingKey: { in: [...new Set(copies.map((c) => priceKey(c.printingKey, c.condition)))] } } });
  const byKey = new Map(prices.map((p) => [p.printingKey, p]));
  return copies.reduce((sum, c) => {
    const p = byKey.get(priceKey(c.printingKey, c.condition));
    return sum + (c.retailBits ?? p?.retailBits ?? p?.buybackBits ?? 0);
  }, 0);
}

export type CreateShipmentInput = {
  customerId: string;
  customerEmail: string;
  copyIds: string[];
  address: Address;
  /** Billing address on file. Cardbits-paid fees have none; the delivery address stands in. */
  billing?: { country: string; state: string } | null;
  ip: string | null;
  /** Staff test account: skip the IP check only. */
  staffTest?: boolean;
  method: FeeMethod;
  /** Server-verified USD capture reference when method = USD. */
  paymentRef?: string | null;
  /** Client-supplied key (one per "Ship these cards" click). Replays return the same shipment. */
  idempotencyKey: string;
  /**
   * Pay to Ship (pay-ship.server.ts): the carrier's own postage, already paid by card for this shipment. The amount was
   * quoted live for this address and parcel, and the address and region were checked with that quote.
   */
  postage?: { cents: number; carrier: string; service: string };
};

type FeeInput = Pick<CreateShipmentInput, "customerId" | "customerEmail" | "copyIds" | "staffTest" | "method" | "postage">;

/** What this shipment costs, and which free-shipping perk (if any) it would use up. Shared by the postage quote. */
export async function resolveFee(deps: ShippingDeps, input: FeeInput, at: Date) {
  const { db } = deps;
  const { copyIds } = input;
  const valueBits = await shipmentValueBits(db, input.customerId, copyIds);
  // Postage already paid by card: that is the fee, and no free-shipping perk is used up.
  if (input.method === "USD" && input.postage) {
    shippingFee(copyIds.length, "USD", 0); // card-count limits
    return { valueBits, fee: { kind: "USD", bits: 0, cents: input.postage.cents } as ShippingFee, holidayShip: null, firstShip: false, passPerk: null };
  }
  let fee: ShippingFee = shippingFee(copyIds.length, input.method, valueBits);
  // Welcome Pack rule (Trevor, Dec 11 2026): a shipment with a free Welcome Pack card from an account that has never
  // topped up pays the regular fee; the 30-card/10,000-value rule and every free-shipping perk below are skipped.
  // Daily Giveaway prize cards ship free (Official Rules B4, Dec 8 2026), "even with other cards in the same shipment",
  // so a prize in the box also beats the Welcome Pack fee below (Dec 11 2026 fix). Checked before the other
  // free-shipping perks so none of them is used up.
  const hasPrize = (await db.siteCopy.count({ where: { id: { in: copyIds }, ownerId: input.customerId, acquiredVia: "giveaway" } })) > 0;
  const welcomeFee = !hasPrize && deps.welcomeFee ? (await deps.welcomeFee({ id: input.customerId, email: input.customerEmail }, copyIds)).length > 0 : false;
  if (welcomeFee) fee = shippingFee(1, input.method, 0);
  if (hasPrize) fee = { kind: "FREE", bits: 0, cents: 0 };
  // Pack Pass: free shipments each month (Pro 1, Ultimate 2).
  // 12 Days of Cardbit "Free Shipping Day" (Trevor, Dec 10 2026): one free ship request per customer, only for accounts
  // that bought Cardbits (promos/holiday-ship.server.ts); no Pack Pass or first free shipment is used. Without the
  // dep wired (tests), the event applies to every ship request as before.
  let holidayShip: { eventId: string } | null = null;
  if (!welcomeFee && fee.kind !== "FREE") {
    if (deps.holidayShip) {
      const h = await deps.holidayShip.available({ id: input.customerId, email: input.customerEmail, staff: !!input.staffTest }, at);
      if (h?.state === "ready") { holidayShip = { eventId: h.eventId }; fee = { kind: "FREE", bits: 0, cents: 0 }; }
    } else if (await liveEvent(db, "free_shipping", at, { fresh: true })) fee = { kind: "FREE", bits: 0, cents: 0 };
  }
  // Free First Shipment ($25 spent): used before a Pack Pass monthly free shipment, so members keep theirs.
  const firstShip = !welcomeFee && fee.kind !== "FREE" && deps.firstShip ? (await deps.firstShip.available(input.customerId))?.status === "ready" : false;
  if (firstShip) fee = { kind: "FREE", bits: 0, cents: 0 };
  const passPerk = !welcomeFee && fee.kind !== "FREE" && deps.passShip ? await deps.passShip.available(input.customerId, at) : null;
  if (passPerk) fee = { kind: "FREE", bits: 0, cents: 0 };
  return { valueBits, fee, holidayShip, firstShip, passPerk };
}

export async function createShipment(deps: ShippingDeps, input: CreateShipmentInput) {
  const { db } = deps;
  const key = `ship:${input.customerId}:${input.idempotencyKey}`.slice(0, 190);

  const existing = await db.siteShipment.findUnique({ where: { idempotencyKey: key }, include: { items: true } });
  if (existing) {
    if (existing.customerId !== input.customerId) throw new ShippingError("Shipment not found.", "NOT_FOUND");
    return { shipment: existing, replay: true };
  }

  const copyIds = [...new Set(input.copyIds)];
  if (copyIds.length !== input.copyIds.length)
    throw new ShippingError("A card was picked twice.", "DUPLICATE_COPY");
  const at = deps.now?.() ?? new Date();
  const { valueBits, fee, holidayShip, firstShip, passPerk } = await resolveFee(deps, { ...input, copyIds }, at);

  const billing = input.billing ?? { country: input.address.country, state: input.address.state };
  await assertAllowedRegion(
    {
      action: "shipping",
      billing,
      shipping: { country: input.address.country, state: input.address.state },
      ip: input.ip,
    },
    // Staff test accounts (SITE_STAFF_EMAILS) skip only the connection check, so the team can test from
    // the Madison, AL office. The delivery address must still be a real address outside the excluded states.
    // Paid postage: the connection was checked before the payment, and the payment confirmation has none of its own.
    input.staffTest || input.postage ? null : deps.geo,
    regionProofFor(db, input.customerId),
  );

  // Carrier address validation. Without a provider (local dev) we keep the typed address unvalidated.
  let address = input.address;
  let validated = Boolean(input.postage);
  if (deps.provider && !input.postage) {
    const check = await deps.provider.validateAddress(input.address);
    if (!check.valid)
      throw new ShippingError(
        "We couldn't verify that address with the carrier.",
        "ADDRESS_INVALID",
        check.messages.length ? check.messages : ["Check the street, city, state and ZIP."],
      );
    address = { ...check.address, email: input.address.email, phone: input.address.phone };
    validated = true;
    // The carrier may correct the state; recheck the normalized one.
    const typed = String(input.address.state || "").trim().toUpperCase(), carrier = String(address.state || "").trim().toUpperCase();
    if (typed && carrier && typed !== carrier) throw zipStateMismatch(typed, carrier);
    await assertAllowedRegion(
      { action: "shipping", billing: input.billing ?? { country: address.country, state: address.state }, shipping: { country: address.country, state: address.state } },
      null,
    );
  }

  if (fee.kind === "USD") {
    if (!deps.fees.verifyUsd)
      throw new FeePaymentError("Pay the shipping fee with Cardbits.", "USD_DISABLED");
    const ok = input.paymentRef
      ? await deps.fees.verifyUsd(input.paymentRef, fee.cents, input.customerId, `ship:${key}`)
      : false;
    if (!ok) throw new FeePaymentError("We couldn't confirm the shipping payment.", "PAYMENT_NOT_VERIFIED");
  }

  const now = deps.now?.() ?? new Date();
  const hold = deps.hold ? await deps.hold({ customerId: input.customerId, valueBits, staff: !!input.staffTest }, now) : NO_HOLD;
  // The 48-hour promise starts when a new-payment hold ends.
  const promiseFrom = hold.holdUntil && hold.holdUntil > now ? hold.holdUntil : now;
  let shipment;
  try {
    shipment = await db.$transaction(async (tx) => {
      const created = await tx.siteShipment.create({
        data: {
          customerId: input.customerId,
          status: "DRAFT",
          toName: address.name,
          toEmail: input.customerEmail,
          toAddress: address as object,
          addressValidated: validated,
          cardCount: copyIds.length,
          feeKind: fee.kind,
          feeBits: fee.bits,
          feeCents: fee.cents,
          paymentRef: fee.kind === "USD" ? input.paymentRef ?? null : null,
          idempotencyKey: key,
          processBy: processBy(promiseFrom),
          holdUntil: hold.holdUntil,
          approvalNeeded: hold.approvalNeeded,
          holdReason: hold.reasons.length ? hold.reasons.join(",") : null,
          createdAt: now,
        },
      });
      const locked = await deps.copies.lockForShipment(tx, input.customerId, copyIds, created.id);
      if (locked.length !== copyIds.length)
        throw new CopyLockError("Some cards are no longer in your vault.", copyIds.filter((id) => !locked.some((l) => l.id === id)));
      await tx.siteShipmentItem.createMany({
        data: locked.map((c) => ({
          shipmentId: created.id,
          copyId: c.id,
          title: c.title,
          image: c.image,
          slot: c.slot,
          pocket: c.pocket,
        })),
      });
      let paymentRef = created.paymentRef;
      if (holidayShip && !(await deps.holidayShip!.claim(tx, { id: input.customerId, email: input.customerEmail, staff: !!input.staffTest }, holidayShip.eventId, created.id, now)))
        throw new ShippingError("Your Free Shipping Day shipment was just used. Review the shipping fee and try again.", "HOLIDAY_SHIP_USED");
      if (firstShip && !(await deps.firstShip!.claim(tx, input.customerId, created.id, now)))
        throw new ShippingError("Your free first shipment was just used. Review the shipping fee and try again.", "FIRST_SHIP_USED");
      if (passPerk && !(await deps.passShip!.claim(tx, input.customerId, created.id, passPerk, now)))
        throw new ShippingError("Your free Pack Pass shipment for this month was just used. Review the shipping fee and try again.", "PASS_SHIP_USED");
      if (fee.kind === "CARDBITS") {
        const debit = await deps.fees.debitBits(
          tx,
          input.customerId,
          fee.bits,
          `shipfee:${created.id}`,
          `Vault shipment ${created.id} (${copyIds.length} cards)`,
        );
        paymentRef = debit.ledgerId;
      }
      await tx.siteShipmentEvent.create({
        data: {
          shipmentId: created.id,
          kind: "created",
          fromStatus: null,
          toStatus: "PAID",
          actor: `customer:${input.customerId}`,
          detail: { fee, validated, cards: copyIds.length, ...(passPerk ? { passFreeShip: passPerk } : {}), ...(firstShip ? { firstShipFree: true } : {}), ...(holidayShip ? { holidayFreeShip: holidayShip.eventId } : {}), ...(input.postage ? { postage: input.postage } : {}), ...(hold.reasons.length ? { hold: { until: hold.holdUntil?.toISOString() ?? null, approvalNeeded: hold.approvalNeeded, reasons: hold.reasons } } : {}) },
        },
      });
      return tx.siteShipment.update({
        where: { id: created.id },
        data: { status: "PAID", paymentRef },
        include: { items: true },
      });
    });
  } catch (err) {
    // Lost a race with the same click: return the winner.
    if (isUniqueViolation(err)) {
      const again = await db.siteShipment.findUnique({ where: { idempotencyKey: key }, include: { items: true } });
      if (again && again.customerId === input.customerId) return { shipment: again, replay: true };
    }
    throw err;
  }

  await safeNotify(deps, "shipment_created", shipment);
  return { shipment, replay: false };
}

// ---------- cancel (before label) ----------

export async function cancelShipment(deps: ShippingDeps, shipmentId: string, actor: string, reason: string) {
  const { db } = deps;
  let refundPostage = false;
  const out = await db.$transaction(async (tx) => {
    const s = await tx.siteShipment.findUnique({ where: { id: shipmentId }, include: { items: true } });
    if (!s) throw new ShippingError("Shipment not found.", "NOT_FOUND");
    if (s.status === "CANCELED") return s;
    const claimed = await tx.siteShipment.updateMany({
      where: { id: shipmentId, status: { in: ["DRAFT", "PAID"] } },
      data: { status: "CANCELED", canceledAt: deps.now?.() ?? new Date() },
    });
    if (claimed.count !== 1)
      throw new ShippingError("This shipment already has a label and can't be canceled here.", "WRONG_STATE");
    await deps.copies.release(tx, s.id, s.items.map((i) => i.copyId));
    if (s.feeKind === "CARDBITS" && s.feeBits > 0)
      await deps.fees.refundBits(tx, s.customerId, s.feeBits, `shipfee-refund:${s.id}`, `Canceled shipment ${s.id}`);
    // Postage paid by card goes back to the card. Marked here, refunded right after (and retried by the sweep).
    if (s.feeKind === "USD" && s.paymentRef)
      refundPostage = (await tx.siteShipPayment.updateMany({ where: { paymentId: s.paymentRef, status: { in: ["PAID", "USED"] } }, data: { status: "REFUND_DUE", reason: "canceled", shipmentId: s.id } })).count > 0;
    await tx.siteShipmentEvent.create({
      data: { shipmentId: s.id, kind: "canceled", fromStatus: s.status, toStatus: "CANCELED", actor, detail: { reason } },
    });
    return tx.siteShipment.findUniqueOrThrow({ where: { id: s.id }, include: { items: true } });
  });
  if (refundPostage) await deps.refundPostage?.(shipmentId).catch((e: Error) => console.error("[pay-ship] refund after cancel failed; the sweep retries it", e.message));
  return out;
}

/**
 * Undo Cancel (Trevor 2026-12-10: staff hit Cancel Shipment by mistake; "just go ahead and create the order").
 * Puts a canceled ship request back to To Ship with the same cards, address and fee terms. Every card must still be
 * in the customer's vault (lockForShipment rejects the whole set otherwise, e.g. after a sell back or a new ship
 * request). A Cardbits fee that the cancel refunded is charged again (idempotent per shipment). Never on a shipment
 * that had a label.
 */
export async function restoreShipment(deps: ShippingDeps, shipmentId: string, actor: string) {
  const { db } = deps;
  return db.$transaction(async (tx) => {
    const s = await tx.siteShipment.findUnique({ where: { id: shipmentId }, include: { items: true } });
    if (!s) throw new ShippingError("Shipment not found.", "NOT_FOUND");
    if (s.status !== "CANCELED") throw new ShippingError("Only a canceled shipment can be restored.", "WRONG_STATE");
    if (s.shippoTransactionId || s.trackingNumber) throw new ShippingError("This shipment had a label. Ask the customer to request shipping again.", "WRONG_STATE");
    if (!s.items.length) throw new ShippingError("This shipment has no cards to restore.", "WRONG_STATE");
    if (s.feeKind === "USD") throw new ShippingError("The postage was refunded to the customer's card. Ask the customer to request shipping again.", "WRONG_STATE");
    const claimed = await tx.siteShipment.updateMany({ where: { id: shipmentId, status: "CANCELED" }, data: { status: "PAID", canceledAt: null } });
    if (claimed.count !== 1) throw new ShippingError("This shipment changed. Refresh it.", "WRONG_STATE");
    await deps.copies.lockForShipment(tx, s.customerId, s.items.map((i) => i.copyId), s.id);
    if (s.feeKind === "CARDBITS" && s.feeBits > 0)
      await deps.fees.debitBits(tx, s.customerId, s.feeBits, `shipfee-restore:${s.id}`, `Restored shipment ${s.id}`);
    await tx.siteShipmentEvent.create({ data: { shipmentId: s.id, kind: "restored", fromStatus: "CANCELED", toStatus: "PAID", actor, detail: { cards: s.items.length } } });
    return tx.siteShipment.findUniqueOrThrow({ where: { id: s.id }, include: { items: true } });
  });
}

// ---------- Fix Card (staff, before a label) ----------

export type FixCardInput = {
  action: "swap" | "remove";
  copyId: string;
  /** shipment.updatedAt ISO string the desk last saw; a mismatch means someone else changed it. */
  revision?: string;
};

/**
 * Swap a picked copy for another filed copy of the same printing and condition, or remove it and
 * return it to the customer's vault. Only while the shipment is PAID (no label yet). The shipment row
 * is claimed first, so this serializes against buyLabel and against another desk's Fix Card.
 * The fee is unchanged: a shipment that qualified for free shipping stays free.
 */
export async function fixShipmentCard(deps: ShippingDeps, shipmentId: string, input: FixCardInput, actor: string) {
  return deps.db.$transaction(async (tx) => {
    const now = deps.now?.() ?? new Date();
    const s = await tx.siteShipment.findUnique({ where: { id: shipmentId }, include: { items: true } });
    if (!s) throw new ShippingError("Shipment not found.", "NOT_FOUND");
    if (input.revision && s.updatedAt.toISOString() !== input.revision)
      throw new ShippingError("This shipment changed. Refresh it.", "WRONG_STATE");
    const claim = await tx.siteShipment.updateMany({
      where: { id: shipmentId, status: "PAID", updatedAt: s.updatedAt },
      data: { updatedAt: now > s.updatedAt ? now : new Date(s.updatedAt.getTime() + 1) },
    });
    if (claim.count !== 1)
      throw new ShippingError(
        s.status === "PAID" ? "This shipment changed. Refresh it." : "Fix cards before buying the label.",
        "WRONG_STATE",
      );
    const item = s.items.find((i) => i.copyId === input.copyId);
    if (!item) throw new ShippingError("That card is no longer on this shipment.", "NOT_FOUND");

    if (input.action === "swap") {
      const next = await deps.copies.swapForShipment(tx, s.id, s.customerId, item.copyId, actor);
      await tx.siteShipmentItem.delete({ where: { id: item.id } });
      await tx.siteShipmentItem.create({
        data: { shipmentId: s.id, copyId: next.id, title: next.title, image: next.image, slot: next.slot, pocket: next.pocket },
      });
      await tx.siteShipmentEvent.create({
        data: { shipmentId: s.id, kind: "card_swapped", actor, detail: { from: item.copyId, to: next.id, title: next.title } },
      });
    } else {
      if (s.items.length <= 1)
        throw new ShippingError("This is the last card on the shipment. Cancel the shipment instead.", "WRONG_STATE");
      await deps.copies.release(tx, s.id, [item.copyId]);
      await tx.siteShipmentItem.delete({ where: { id: item.id } });
      await tx.siteShipment.update({ where: { id: s.id }, data: { cardCount: { decrement: 1 } } });
      await tx.siteShipmentEvent.create({
        data: { shipmentId: s.id, kind: "card_removed", actor, detail: { copyId: item.copyId, title: item.title, returnedTo: "vault" } },
      });
    }
    return tx.siteShipment.findUniqueOrThrow({ where: { id: s.id }, include: { items: true } });
  });
}

// ---------- label (staff) ----------

/**
 * The rate pre-selected on the desk: the cheapest USD rate (like Shopify), or, when a preference
 * list is configured (CARDBIT_SHIP_SERVICES), the cheapest rate of the first listed service found.
 */
export function pickRate(rates: Rate[], services?: string[] | null): Rate | null {
  const cheapest = (rs: Rate[]) => [...rs].sort((a, b) => a.amountCents - b.amountCents || (a.days ?? 99) - (b.days ?? 99))[0] ?? null;
  if (!services?.length) return cheapest(rates);
  for (const token of services) {
    const match = cheapest(rates.filter((r) => r.serviceToken === token));
    if (match) return match;
  }
  return null;
}

/**
 * What a shipment holds for the parcel (Dec 6 2026, Holiday Mystery Box): raw cards, slabs and sealed (with their
 * weights), and its value for insurance (over $250) and adult signature (over $750).
 */
export async function shipmentContents(db: ShippingDeps["db"], s: Pick<SiteShipment, "id" | "customerId" | "cardCount">) {
  const items = await db.siteShipmentItem.findMany({ where: { shipmentId: s.id }, select: { copyId: true } });
  return contentsOf(db, s.customerId, items.map((i) => i.copyId), s.cardCount);
}

/** The same for cards that aren't on a shipment yet (the postage quote). */
export async function contentsOf(db: ShippingDeps["db"], customerId: string, ids: string[], cardCount = ids.length) {
  const copies = ids.length ? await db.siteCopy.findMany({ where: { id: { in: ids } }, select: { kind: true, weightOz: true, sealedType: true, name: true } }) : [];
  const slabs = copies.filter((c) => c.kind === "slab");
  const sealed = copies.filter((c) => c.kind === "sealed");
  const itemOz = slabs.reduce((n, c) => n + (c.weightOz ?? SLAB_OZ), 0) + sealed.reduce((n, c) => n + (c.weightOz ?? sealedOz(c)), 0);
  const valueBits = await shipmentValueBits(db, customerId, ids);
  return {
    cards: Math.max(0, cardCount - slabs.length - sealed.length),
    items: { slabs: slabs.length, sealed: sealed.length, itemOz } satisfies ShipItems,
    extras: shipExtras(valueBits), // 100 Cardbits = $1, so Cardbits = cents
  };
}

export async function planShipment(deps: Pick<ShippingDeps, "db">, s: Pick<SiteShipment, "id" | "customerId" | "cardCount">, choice?: ParcelChoice) {
  const c = await shipmentContents(deps.db, s);
  return planParcel(deps.db, c.cards, choice, c.items, c.extras);
}

async function plan(deps: ShippingDeps, s: Pick<SiteShipment, "id" | "customerId" | "cardCount">, choice?: ParcelChoice) {
  try {
    return await planShipment(deps, s, choice);
  } catch (err) {
    if (err instanceof PackageError) throw new ShippingError(err.message, "BAD_PACKAGE");
    throw err;
  }
}

/** Every carrier rate for the shipment's parcel, cheapest first, with the pre-selected one. */
export async function ratesForShipment(deps: ShippingDeps, shipmentId: string, choice?: ParcelChoice) {
  if (!deps.provider) throw new ShippingError("Connect a label provider first.", "PROVIDER_MISSING");
  const s = await deps.db.siteShipment.findUnique({ where: { id: shipmentId } });
  if (!s) throw new ShippingError("Shipment not found.", "NOT_FOUND");
  const p = await plan(deps, s, choice);
  const rates = (await deps.provider.rates(deps.from, s.toAddress as unknown as Address, p.parcel, s.id)).sort(
    (a, b) => a.amountCents - b.amountCents || (a.days ?? 99) - (b.days ?? 99),
  );
  return { rates, suggested: pickRate(rates, deps.services), plan: p };
}

/**
 * Buys the label once. PAID -> LABEL_PENDING is a conditional claim, so two staff clicks
 * cannot buy two labels. On provider failure the shipment goes back to PAID.
 */
export async function buyLabel(deps: ShippingDeps, shipmentId: string, actor: string, rateId?: string, choice?: ParcelChoice & { service?: string }) {
  const { db } = deps;
  if (!deps.provider) throw new ShippingError("Connect a label provider first.", "PROVIDER_MISSING");
  const pre = await db.siteShipment.findUnique({ where: { id: shipmentId }, select: { holdUntil: true, approvalNeeded: true, approvedAt: true, shippoTransactionId: true } });
  const blocked = pre && !pre.shippoTransactionId ? holdBlocker(pre, deps.now?.() ?? new Date()) : null;
  if (blocked) throw new ShippingError(blocked, "ON_HOLD");
  const claim = await db.siteShipment.updateMany({
    where: { id: shipmentId, status: "PAID", shippoTransactionId: null },
    data: { status: "LABEL_PENDING" },
  });
  if (claim.count !== 1) {
    const s = await db.siteShipment.findUnique({ where: { id: shipmentId }, include: { items: true } });
    if (!s) throw new ShippingError("Shipment not found.", "NOT_FOUND");
    if (s.shippoTransactionId) return s; // already bought
    throw new ShippingError(`This shipment is ${s.status.toLowerCase().replace("_", " ")}.`, "WRONG_STATE");
  }
  try {
    const s = await db.siteShipment.findUniqueOrThrow({ where: { id: shipmentId } });
    const p = await plan(deps, s, choice);
    const rates = await deps.provider.rates(deps.from, s.toAddress as unknown as Address, p.parcel, s.id);
    // Rates are re-quoted at purchase; match the staff pick by id, or by carrier+service when the
    // provider issued new rate ids for the same quote.
    const picked = rateId ? choice?.service : undefined;
    const rate = rateId
      ? rates.find((r) => r.rateId === rateId) ??
        (picked ? rates.find((r) => r.serviceToken === picked) ?? null : null)
      : pickRate(rates, deps.services);
    if (!rate) throw new ShippingError("That rate expired. Refresh the rates and pick again.", "NO_RATE");
    const label = await deps.provider.buyLabel(rate.rateId, s.id, rate.shipmentId);
    if (label.status !== "SUCCESS" || !label.trackingNumber)
      throw new ShippingError("The carrier didn't issue the label.", "LABEL_FAILED", label.messages);
    return await db.$transaction(async (tx) => {
      await tx.siteShipmentEvent.create({
        data: {
          shipmentId,
          kind: "label_purchased",
          fromStatus: "LABEL_PENDING",
          toStatus: "LABEL_PURCHASED",
          actor,
          detail: { provider: deps.provider?.name ?? "Shippo", carrier: rate.carrier, service: rate.service, cents: rate.amountCents, package: p.packageName, weightOz: p.weight.totalOz, insuredCents: p.parcel.extras?.insuranceCents ?? null, adultSignature: p.parcel.extras?.adultSignature ?? false },
        },
      });
      return tx.siteShipment.update({
        where: { id: shipmentId },
        data: {
          status: "LABEL_PURCHASED",
          shippoShipmentId: rate.shipmentId,
          shippoRateId: rate.rateId,
          shippoTransactionId: label.transactionId,
          carrier: rate.carrier.toLowerCase(),
          service: rate.service,
          postageCents: rate.amountCents,
          trackingNumber: label.trackingNumber,
          trackingUrl: label.trackingUrl,
          labelUrl: label.labelUrl,
          trackingStatus: "PRE_TRANSIT",
          packageId: p.packageId,
          weightOz: p.weight.totalOz,
          parcel: p.parcel,
        },
        include: { items: true },
      });
    });
  } catch (err) {
    await db.siteShipment.updateMany({ where: { id: shipmentId, status: "LABEL_PENDING" }, data: { status: "PAID" } });
    await db.siteShipmentEvent.create({
      data: {
        shipmentId,
        kind: "label_failed",
        actor,
        detail: { error: err instanceof Error ? err.message : String(err) },
      },
    });
    throw err;
  }
}

// ---------- void a label (Dec 10 2026) ----------

/** A label can be voided while it's bought but not scanned or dropped off (no carrier movement yet). */
export const canVoidLabel = (s: { status: string; shippoTransactionId: string | null; trackingStatus: string | null }) =>
  s.status === "LABEL_PURCHASED" && Boolean(s.shippoTransactionId) && [null, "UNKNOWN", "PRE_TRANSIT"].includes(s.trackingStatus);

/**
 * Trevor 2026-12-10: staff printed a UPS label instead of USPS. Voids the unused label with the provider (postage
 * comes back as a credit), then puts the shipment back to To Ship (PAID) so a new label can be bought. The cards stay
 * ship-locked to this shipment and the customer's fee is untouched. The row is claimed first (LABEL_PURCHASED ->
 * LABEL_PENDING with the same transaction id), so a double click, Mark Dropped Off or a tracking scan can't race it.
 * If the provider refuses (used/scanned label) the shipment goes back to Label Printed.
 */
export async function voidLabel(deps: ShippingDeps, shipmentId: string, actor: string, reason: string) {
  const { db } = deps;
  if (!deps.provider?.refundLabel) throw new ShippingError("This label provider can't void labels from here. Void it in the provider's dashboard.", "PROVIDER_MISSING");
  const s = await db.siteShipment.findUnique({ where: { id: shipmentId } });
  if (!s) throw new ShippingError("Shipment not found.", "NOT_FOUND");
  if (!canVoidLabel(s))
    throw new ShippingError(
      s.status === "LABEL_PURCHASED" ? "The carrier already scanned this package, so the label can't be canceled." : `This shipment is ${s.status.toLowerCase().replace("_", " ")}, so there's no label to cancel.`,
      "WRONG_STATE",
    );
  const bought = await db.siteShipmentEvent.findFirst({ where: { shipmentId, kind: "label_purchased" }, orderBy: { createdAt: "desc" } });
  const boughtWith = ((bought?.detail ?? {}) as Record<string, unknown>).provider;
  if (typeof boughtWith === "string" && deps.provider.name && boughtWith !== deps.provider.name)
    throw new ShippingError(`This label was bought on ${boughtWith}. Void it in ${boughtWith}'s dashboard.`, "WRONG_STATE");
  const tx = s.shippoTransactionId!;
  const claim = await db.siteShipment.updateMany({
    where: { id: shipmentId, status: "LABEL_PURCHASED", shippoTransactionId: tx, trackingStatus: s.trackingStatus },
    data: { status: "LABEL_PENDING" },
  });
  if (claim.count !== 1) throw new ShippingError("This shipment changed. Refresh it.", "WRONG_STATE");
  let refund;
  try {
    refund = await deps.provider.refundLabel(tx);
  } catch (err) {
    await db.siteShipment.updateMany({ where: { id: shipmentId, status: "LABEL_PENDING", shippoTransactionId: tx }, data: { status: "LABEL_PURCHASED" } });
    await db.siteShipmentEvent.create({ data: { shipmentId, kind: "label_void_failed", actor, detail: { error: err instanceof Error ? err.message : String(err) } } });
    throw new ShippingError(`The label wasn't canceled: ${err instanceof Error ? err.message : String(err)}`, "LABEL_FAILED");
  }
  if (!refund.ok) {
    await db.siteShipment.updateMany({ where: { id: shipmentId, status: "LABEL_PENDING", shippoTransactionId: tx }, data: { status: "LABEL_PURCHASED" } });
    await db.siteShipmentEvent.create({ data: { shipmentId, kind: "label_void_failed", actor, detail: { status: refund.status, message: refund.message } } });
    throw new ShippingError(`${deps.provider.name ?? "The provider"} refused to cancel this label (${refund.status}).`, "LABEL_FAILED", refund.message ? [refund.message] : []);
  }
  return db.$transaction(async (t) => {
    await t.siteShipmentEvent.create({
      data: {
        shipmentId,
        kind: "label_voided",
        fromStatus: "LABEL_PURCHASED",
        toStatus: "PAID",
        actor,
        detail: {
          provider: deps.provider?.name ?? null,
          refundId: refund.refundId,
          refundStatus: refund.status,
          transactionId: tx,
          carrier: s.carrier,
          service: s.service,
          trackingNumber: s.trackingNumber,
          cents: s.postageCents,
          reason,
        },
      },
    });
    return t.siteShipment.update({
      where: { id: shipmentId },
      data: {
        status: "PAID",
        shippoShipmentId: null,
        shippoRateId: null,
        shippoTransactionId: null,
        carrier: null,
        service: null,
        postageCents: null,
        trackingNumber: null,
        trackingUrl: null,
        labelUrl: null,
        trackingStatus: null,
        trackingDetail: null,
        shippedAt: null,
      },
      include: { items: true },
    });
  });
}

// ---------- hand-off and tracking ----------

const ORDER: Record<string, number> = {
  PAID: 1, LABEL_PENDING: 2, LABEL_PURCHASED: 3, IN_TRANSIT: 4, EXCEPTION: 4, RETURNED: 5, DELIVERED: 5,
};

/** Staff "dropped at carrier" or first carrier scan: copies leave the vault, customer gets the shipped email. */
export async function markShipped(deps: ShippingDeps, shipmentId: string, actor: string) {
  return applyStatus(deps, shipmentId, "IN_TRANSIT", actor, null, null);
}

async function applyStatus(
  deps: ShippingDeps,
  shipmentId: string,
  to: ShipmentStatus,
  actor: string,
  tracking: Tracking | null,
  dedupeKey: string | null,
) {
  const { db } = deps;
  const now = deps.now?.() ?? new Date();
  const run = () => db.$transaction(async (tx) => {
    if (dedupeKey) {
      const seen = await tx.siteShipmentEvent.findUnique({ where: { dedupeKey } });
      if (seen) return { changed: false, shipment: await tx.siteShipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { items: true } }) };
    }
    const s = await tx.siteShipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { items: true } });
    // Only move forward; tracking can arrive out of order. EXCEPTION can recover to TRANSIT/DELIVERED.
    const forward =
      (ORDER[to] ?? 0) > (ORDER[s.status] ?? 0) || (s.status === "EXCEPTION" && (to === "IN_TRANSIT" || to === "DELIVERED"));
    if (!forward || !["LABEL_PURCHASED", "IN_TRANSIT", "EXCEPTION"].includes(s.status)) {
      if (dedupeKey)
        await tx.siteShipmentEvent.create({
          data: { shipmentId, kind: "tracking_ignored", actor, dedupeKey, detail: tracking ?? undefined, fromStatus: s.status, toStatus: to },
        });
      return { changed: false, shipment: s };
    }
    const claimed = await tx.siteShipment.updateMany({
      where: { id: shipmentId, status: s.status },
      data: {
        status: to,
        trackingStatus: tracking?.status ?? (to === "IN_TRANSIT" ? "TRANSIT" : s.trackingStatus),
        trackingDetail: tracking?.detail ?? s.trackingDetail,
        shippedAt: s.shippedAt ?? (to === "IN_TRANSIT" || to === "DELIVERED" ? now : null),
        deliveredAt: to === "DELIVERED" ? (tracking?.at ? new Date(tracking.at) : now) : s.deliveredAt,
      },
    });
    if (claimed.count !== 1) return { changed: false, shipment: s };
    if (!s.shippedAt && (to === "IN_TRANSIT" || to === "DELIVERED"))
      await deps.copies.markShipped(tx, s.id, s.items.map((i) => i.copyId));
    await tx.siteShipmentEvent.create({
      data: { shipmentId, kind: "status", fromStatus: s.status, toStatus: to, actor, dedupeKey, detail: tracking ?? undefined },
    });
    return {
      changed: true,
      wasShipped: Boolean(s.shippedAt),
      shipment: await tx.siteShipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { items: true } }),
    };
  });
  // Two server copies can take the same tracking event at once (Shippo webhook + hourly sync, Dec 16 2026): the one
  // that loses the dedupeKey race finds the event already handled, so answer as a duplicate instead of a 500.
  const result = await run().catch(async (err: unknown) => {
    const e = err as { code?: string; meta?: { target?: unknown } };
    if (dedupeKey && e?.code === "P2002" && JSON.stringify(e.meta?.target ?? "").includes("dedupeKey"))
      return { changed: false as const, shipment: await db.siteShipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { items: true } }) };
    throw err;
  });
  if (result.changed) {
    if ((to === "IN_TRANSIT" || to === "DELIVERED") && !("wasShipped" in result && result.wasShipped))
      await safeNotify(deps, "shipment_shipped", result.shipment);
    if (to === "DELIVERED") await safeNotify(deps, "shipment_delivered", result.shipment);
  }
  return result.shipment;
}

export function statusFromTracking(t: Tracking["status"]): ShipmentStatus | null {
  switch (t) {
    case "TRANSIT": return "IN_TRANSIT";
    case "DELIVERED": return "DELIVERED";
    case "RETURNED": return "RETURNED";
    case "FAILURE": return "EXCEPTION";
    default: return null; // UNKNOWN / PRE_TRANSIT: no change
  }
}

/**
 * Shippo track_updated webhook. The URL carries a secret token (Shippo doesn't sign webhooks);
 * the body is only a hint: we re-read tracking from the provider before changing anything.
 */
export async function handleTrackingWebhook(deps: ShippingDeps, body: unknown) {
  const b = (body && typeof body === "object" ? body : {}) as { event?: string; data?: Record<string, unknown> };
  if (b.event !== "track_updated" || !b.data) return { ok: true, ignored: "event" as const };
  return refreshTracking(deps, String(b.data.tracking_number ?? ""), String(b.data.carrier ?? ""), "shippo");
}

/**
 * EasyPost tracker.updated webhook (Event object, result = Tracker). Same rule as Shippo:
 * the body only names the number; tracking is re-read from EasyPost before anything changes.
 */
export async function handleEasyPostWebhook(deps: ShippingDeps, body: unknown) {
  const b = (body && typeof body === "object" ? body : {}) as { description?: string; result?: Record<string, unknown> };
  if (b.description !== "tracker.updated" || !b.result) return { ok: true, ignored: "event" as const };
  return refreshTracking(deps, String(b.result.tracking_code ?? ""), String(b.result.carrier ?? "").toLowerCase(), "easypost");
}

export async function refreshTracking(deps: ShippingDeps, number: string, carrier: string, actor: string) {
  if (!number) return { ok: true, ignored: "no_number" as const };
  const s = await deps.db.siteShipment.findFirst({ where: { trackingNumber: number } });
  if (!s) return { ok: true, ignored: "unknown_number" as const };
  if (!deps.provider) throw new ShippingError("Connect a label provider first.", "PROVIDER_MISSING");
  const t = await deps.provider.track(s.carrier || carrier, number);
  const to = statusFromTracking(t.status);
  if (!to) return { ok: true, ignored: "pre_transit" as const };
  const dedupe = `track:${number}:${t.status}:${t.at ?? ""}`.slice(0, 190);
  const shipment = await applyStatus(deps, s.id, to, actor, t, dedupe);
  return { ok: true, status: shipment.status };
}

// ---------- shipping hold ----------

/** Staff release a held shipment (new-payment hold or big-shipment OK). The 48-hour promise restarts now if later. */
export async function releaseShipmentHold(deps: ShippingDeps, shipmentId: string, actor: string) {
  const { db } = deps;
  const now = deps.now?.() ?? new Date();
  const s = await db.siteShipment.findUnique({ where: { id: shipmentId } });
  if (!s) throw new ShippingError("Shipment not found.", "NOT_FOUND");
  if (s.approvedAt || (!s.approvalNeeded && !(s.holdUntil && s.holdUntil > now))) return s;
  const updated = await db.siteShipment.update({
    where: { id: shipmentId },
    data: { approvedAt: now, approvedBy: actor.slice(0, 190), processBy: s.processBy < processBy(now) ? s.processBy : processBy(now) },
  });
  await db.siteShipmentEvent.create({
    data: { shipmentId, kind: "hold_released", fromStatus: s.status, toStatus: s.status, actor, detail: { holdUntil: s.holdUntil?.toISOString() ?? null, approvalNeeded: s.approvalNeeded, reason: s.holdReason } },
  });
  return updated;
}

/** Customer-facing hold line for a shipment, or null. */
export function holdView(s: { holdUntil: Date | null; approvalNeeded: boolean; approvedAt: Date | null; status: string }, now = new Date()) {
  if (s.approvedAt || s.status !== "PAID") return null;
  if (s.holdUntil && s.holdUntil > now) return { kind: "new_money" as const, until: s.holdUntil };
  if (s.approvalNeeded) return { kind: "review" as const, until: null };
  return null;
}

// ---------- staff queue ----------

/** Paid shipments without a label, oldest first, with whether they've passed the 48h promise. */
export async function shippingQueue(db: PrismaClient, now = new Date()) {
  const rows = await db.siteShipment.findMany({
    where: { status: { in: ["PAID", "LABEL_PENDING", "LABEL_PURCHASED", "EXCEPTION", "RETURNED"] } },
    orderBy: { processBy: "asc" },
    include: { items: true },
    take: 200,
  });
  return rows.map((r) => ({ ...r, held: r.status === "PAID" ? holdBlocker(r, now) : null, overdue: ["PAID", "LABEL_PENDING"].includes(r.status) && r.processBy < now && !holdBlocker(r, now) }));
}

// ---------- helpers ----------

const BELL: Record<ShipEmailKind, { title: string; body: (n: number) => string }> = {
  shipment_created: { title: "Shipping Request Received", body: (n) => `We'll pack your ${n === 1 ? "card" : `${n} cards`} soon. Your shipment page shows when it ships.` },
  shipment_shipped: { title: "Your Cards Shipped", body: (n) => `${n === 1 ? "Your card is" : `Your ${n} cards are`} on the way. Tracking is on your shipment page.` },
  shipment_delivered: { title: "Your Cards Were Delivered", body: () => "The carrier marked your package delivered." },
};

async function safeNotify(deps: ShippingDeps, kind: ShipEmailKind, s: SiteShipment & { items: { title: string }[] }) {
  // F12 header bell: one notice per shipment step (deduped, so retries never add a second).
  try {
    const b = BELL[kind];
    await addNotice(deps.db, s.customerId, { kind: "shipment", title: b.title, body: b.body(s.cardCount), href: `/shipments/${encodeURIComponent(s.id)}`, dedupeKey: `${kind}:${s.id}` });
  } catch (err) {
    console.error(`[site-shipping] ${kind} bell notice for ${s.id} failed`, err);
  }
  if (!deps.notify) return;
  try {
    await deps.notify(kind, s);
  } catch (err) {
    console.error(`[site-shipping] ${kind} email for ${s.id} failed`, err);
  }
}

function isUniqueViolation(err: unknown) {
  return Boolean(err && typeof err === "object" && (err as { code?: string }).code === "P2002");
}

export { CopyLockError, FeePaymentError };
