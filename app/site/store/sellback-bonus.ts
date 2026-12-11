// Sell Back Bonus (Trevor, Dec 6 2026). While a "sellback_bonus" event runs (app/site/engage/events.server.ts), a held
// card priced at or under the event's capBits sells back for multiplier % of its Cardbit price (normally 90%), rounded
// half up once per copy. The higher of this and the normal offer (Pack Pass Ultimate +3% included) wins; they don't
// stack. The extra is credited as its own ledger BONUS row (see sellBackCopy).
//
// Pack-need offers (Trevor, Dec 10 2026: "pay 120% ... just for cards that will keep Booster, Wild and Bit going"):
// - The event's packId may list packs, comma-separated ("prism,amethyst,bit"). Then only cards a listed pack's pool
//   rules take (value range, conditions, languages, eras: the same ruleBreak check restocks use) get the bonus, still
//   at or under capBits.
// - Up to 120%. Above 100% the offer is more than the card's Cardbit price, so only cards already in the vault when the
//   offer started qualify (latest move into the vault before startsAt; returns from a canceled shipment don't count
//   as a move). A card bought in the Card Shop, pulled from a pack or received in a trade during the offer can't be
//   sold back at a profit.
import type { Prisma, PrismaClient } from "@prisma/client";
import { liveEvent } from "../engage/events.server";
import { addNotice } from "../engage/notices.server";
import { priceKey } from "../core/stock.server";
import { ruleBreak, type RuleCard, type RulePack } from "../core/restock.server";

type Db = PrismaClient | Prisma.TransactionClient;
export type PromoPack = RulePack & { id: string; title: string };
export type SellBackPromo = { id: string; title: string; pct: number; capBits: number; endsAt: string; startsAt?: string; packs?: PromoPack[] | null };
export const MAX_SELLBACK_PCT = 120;
/** Card details promoExtra needs beyond its price: the card itself (pack rules) and whether it reached the vault during the offer. */
export type PromoCopy = { card?: RuleCard | null; fresh?: boolean };

/** The live Sell Back Bonus, or null. Use fresh = true on money paths (reads the database, no cache). */
export async function sellBackPromo(db: Db, now = new Date(), fresh = false): Promise<SellBackPromo | null> {
  const e = await liveEvent(db, "sellback_bonus", now, { fresh });
  if (!e || !e.capBits || e.capBits <= 0) return null;
  const pct = Math.min(MAX_SELLBACK_PCT, Math.max(0, Number(e.multiplier) || 0));
  if (pct <= 0) return null;
  const ids = (e.packId ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  let packs: PromoPack[] | null = null;
  if (ids.length) {
    packs = await db.sitePack.findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true, kind: true, style: true, languages: true, eras: true, conditions: true, itemKinds: true, minValueBits: true, maxValueBits: true, typeCaps: true },
    });
    if (!packs.length) return null; // listed packs are gone: cover nothing rather than everything
  }
  return { id: e.id, title: e.title, pct, capBits: e.capBits, endsAt: e.endsAt.toISOString(), startsAt: e.startsAt.toISOString(), packs };
}

/** Would a listed pack's pool take this card at this value? True when the offer lists no packs; false without the card. */
export function fitsPromoPacks(promo: SellBackPromo, retail: number, card: RuleCard | null | undefined): boolean {
  if (!promo.packs) return true;
  if (!card) return false;
  return promo.packs.some((p) => ruleBreak(p, card, retail) == null);
}

/** Above 100%, copies that moved into a vault at or after the offer started (Card Shop buys, pack pulls, trades). */
export async function freshSinceStart(db: Db, promo: SellBackPromo | null, copyIds: string[]): Promise<Set<string>> {
  if (!promo || promo.pct <= 100 || !promo.startsAt || !copyIds.length) return new Set();
  const rows = await db.siteCopyEvent.findMany({
    where: { copyId: { in: copyIds }, toStatus: "VAULTED", NOT: { fromStatus: "SHIP_LOCKED" }, createdAt: { gte: new Date(promo.startsAt) } },
    select: { copyId: true },
  });
  return new Set(rows.map((r) => r.copyId));
}

/**
 * Extra Cardbits the Sell Back Bonus adds on top of `offer` (the normal offer) for a card priced `retail`. Pure.
 * Singles only (Trevor, Dec 9 2026): sealed packs and slabs never get it, even when priced under the cap
 * (cheap Japanese booster packs from the Booster Mystery Box are 320 Cardbits).
 */
export function promoExtra(offer: number | null, retail: number | null, promo: SellBackPromo | null, kind: string | null = "card", copy: PromoCopy = {}): number {
  if (kind && kind !== "card") return 0;
  if (!promo || offer == null || offer <= 0 || retail == null || retail <= 0 || retail > promo.capBits) return 0;
  if (promo.pct > 100 && copy.fresh) return 0;
  if (promo.packs && !fitsPromoPacks(promo, retail, copy.card)) return 0;
  const share = Math.round((retail * promo.pct) / 100);
  const target = promo.pct > 100 ? share : Math.min(retail, share);
  return Math.max(0, target - offer);
}

/**
 * "You Have a Special Offer" bell notice (Trevor, Dec 6 2026: a website notification, no email). Added once per event
 * for a signed-in collector who holds at least one card the live Sell Back Bonus covers, when the bell loads. It links
 * to My Vault filtered to those cards (/vault?bonus=1), where each one shows its "+N Bonus".
 */
export async function ensureSellBackNotice(db: PrismaClient, customerId: string, now = new Date()) {
  const promo = await sellBackPromo(db, now);
  if (!promo) return null;
  const dedupeKey = `sbb:${promo.id}`;
  if (await db.siteNotice.findUnique({ where: { dedupeKey: `${customerId}:${dedupeKey}`.slice(0, 190) }, select: { id: true } })) return null;
  const copies = await db.siteCopy.findMany({
    where: { ownerId: customerId, status: "VAULTED", kind: "card", OR: [{ acquiredVia: null }, { acquiredVia: { not: "sparks" } }] },
    select: { id: true, printingKey: true, condition: true, retailBits: true, openingId: true, language: true, era: true, setName: true, kind: true },
    take: 1000,
  });
  if (!copies.length) return null;
  const sealedIds = new Set((await db.siteOpening.findMany({ where: { id: { in: [...new Set(copies.map((c) => c.openingId).filter((x): x is string => !!x))] }, sealed: true }, select: { id: true } })).map((o) => o.id));
  const keys = [...new Set(copies.map((c) => priceKey(c.printingKey, c.condition)))];
  const prices = new Map((await db.sitePrice.findMany({ where: { printingKey: { in: keys } }, select: { printingKey: true, retailBits: true, buybackBits: true } })).map((p) => [p.printingKey, p]));
  const fresh = await freshSinceStart(db, promo, copies.map((c) => c.id));
  let cards = 0, extra = 0;
  for (const c of copies) {
    if (c.openingId && sealedIds.has(c.openingId)) continue;
    const p = prices.get(priceKey(c.printingKey, c.condition));
    const retail = c.retailBits ?? p?.retailBits ?? null;
    if (!p?.buybackBits || (retail != null && p.buybackBits > retail)) continue; // no offer (same rule as Sell Back)
    const add = promoExtra(p.buybackBits, retail, promo, "card", { card: c, fresh: fresh.has(c.id) });
    if (add > 0) { cards++; extra += add; }
  }
  if (!cards) return null;
  const ends = new Date(promo.endsAt).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
  return addNotice(db, customerId, {
    kind: "offer",
    title: "You Have a Special Offer",
    body: `Sell Back Bonus: ${cards.toLocaleString("en-US")} ${cards === 1 ? "card" : "cards"} in your vault sell back for ${promo.pct}% of ${cards === 1 ? "its" : "their"} price (+${extra.toLocaleString("en-US")} Cardbits) until ${ends} CT.`,
    href: "/vault?bonus=1",
    dedupeKey,
  });
}
