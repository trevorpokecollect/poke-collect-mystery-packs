// Published vault shipping policy (Trevor, Nov 24 2026):
// $6 or 600 Cardbits per shipment, US only. Nov 25 (Trevor): free at 30 or more cards OR
// FREE_SHIPPING_VALUE_BITS or more of card value.
// processed within 48 hours. Pure functions so the UI and server quote the same way.

export const SHIPPING_FEE_CENTS = 600;
export const SHIPPING_FEE_BITS = 600;
export const FREE_SHIPPING_CARDS = 30; // 30 or more cards ships free
/** Card value (each copy's retail Cardbits, else buyback, same as the store's priceBits) that ships free. */
export const FREE_SHIPPING_VALUE_BITS = 10_000;
export const PROCESS_WITHIN_HOURS = 48;
export const MAX_CARDS_PER_SHIPMENT = 500;

export type FeeMethod = "CARDBITS" | "USD";
export type FeeKind = "FREE" | FeeMethod;

export type ShippingFee = { kind: FeeKind; bits: number; cents: number };

export function shippingFee(cardCount: number, method: FeeMethod, valueBits = 0): ShippingFee {
  if (!Number.isInteger(cardCount) || cardCount < 1) throw new RangeError("Pick at least one card to ship.");
  if (cardCount > MAX_CARDS_PER_SHIPMENT)
    throw new RangeError(`Ship up to ${MAX_CARDS_PER_SHIPMENT} cards at a time.`);
  if (cardCount >= FREE_SHIPPING_CARDS || valueBits >= FREE_SHIPPING_VALUE_BITS) return { kind: "FREE", bits: 0, cents: 0 };
  return method === "CARDBITS"
    ? { kind: "CARDBITS", bits: SHIPPING_FEE_BITS, cents: 0 }
    : { kind: "USD", bits: 0, cents: SHIPPING_FEE_CENTS };
}

export function processBy(createdAt: Date): Date {
  return new Date(createdAt.getTime() + PROCESS_WITHIN_HOURS * 3_600_000);
}

/** Cards left to add before the shipment ships free (0 when already free). */
export function cardsUntilFree(cardCount: number) {
  return Math.max(0, FREE_SHIPPING_CARDS - cardCount);
}

// ---- Parcel sizing ----
// Singles ship in penny sleeve + toploader inside a team bag. Measured defaults, overridable by env.
export type Parcel = {
  length: number; width: number; height: number; weightOz: number; template: string;
  /** Holiday Mystery Box (Trevor, Dec 6 2026): carrier insurance (declared value, cents) and adult signature. */
  extras?: ShipExtras;
};
export type ShipExtras = { insuranceCents: number | null; adultSignature: boolean };

// Insurance and signature by shipment value (Trevor, Dec 6 2026): Shippo insurance over $250, adult signature over
// $750. Value = each item's Cardbit price (100 Cardbits = $1), the same value the lost-package refund uses.
export const INSURE_OVER_CENTS = 25_000;
export const SIGNATURE_OVER_CENTS = 75_000;
export function shipExtras(valueCents: number): ShipExtras {
  const v = Math.max(0, Math.round(Number(valueCents) || 0));
  return { insuranceCents: v > INSURE_OVER_CENTS ? v : null, adultSignature: v > SIGNATURE_OVER_CENTS };
}

/** Slabs and sealed in a shipment (Mystery Box items): never packed in a card bubble mailer. */
export type ShipItems = { slabs: number; sealed: number; itemOz: number };
export const NO_ITEMS: ShipItems = { slabs: 0, sealed: 0, itemOz: 0 };
/** Default weights when staff left one out: a graded slab in a sleeve ~4 oz; a sealed product 16 oz. */
export const SLAB_OZ = 4;
export const SEALED_OZ = 16;

export function parcelFor(cardCount: number, env: NodeJS.ProcessEnv = process.env, items: ShipItems = NO_ITEMS): Parcel {
  const perCardOz = Number(env.CARDBIT_SHIP_OZ_PER_CARD ?? 0.25); // sleeve + toploader
  const baseOz = Number(env.CARDBIT_SHIP_BASE_OZ ?? 1.5); // bubble mailer + slip
  if (items.slabs || items.sealed) {
    // Slab mailer for up to 2 slabs (and a few cards); a box for sealed product or more slabs, with padding.
    const slabMailer = !items.sealed && items.slabs <= 2 && cardCount <= 8;
    const big = items.sealed > 1 || items.slabs > 6 || cardCount > 30;
    const boxOz = slabMailer ? 3 : big ? 12 : 8;
    const weightOz = Math.round((boxOz + perCardOz * cardCount + items.itemOz) * 10) / 10;
    if (slabMailer) return { length: 9, width: 6, height: 2, weightOz, template: "slab-mailer" };
    if (!big) return { length: 10, width: 8, height: 4, weightOz, template: "box-small" };
    return { length: 14, width: 10, height: 6, weightOz, template: "box-medium" };
  }
  const weightOz = Math.round((baseOz + perCardOz * cardCount) * 10) / 10;
  if (cardCount <= 8) return { length: 7.5, width: 5.5, height: 0.5, weightOz, template: "mailer-small" };
  if (cardCount <= 30) return { length: 10, width: 7, height: 1.5, weightOz, template: "mailer-large" };
  if (cardCount <= 120) return { length: 8, width: 6, height: 4, weightOz, template: "box-small" };
  return { length: 12, width: 9, height: 6, weightOz, template: "box-medium" };
}
