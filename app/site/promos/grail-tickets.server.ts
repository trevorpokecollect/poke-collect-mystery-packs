// Grail Tickets (Trevor, Dec 31 2026 6:24 PM CT: "Yeah I like the grail ticket"), for Sat Jan 2 2027, the day the Grail Pack
// returns: 10 free Grail Packs hidden across every paid pack.
//
// SiteEvent kind grail_ticket: while it runs, every PAID pack opening (Buy, multi-buy; not gifts, free packs, Welcome Packs
// or demos) rolls once for a Grail Ticket, on the server, inside the opening's transaction.
//   multiplier = one ticket per this many thousand Cardbits of packs opened (400 = 400,000). The chance is price / that, so
//                bigger packs have better odds (Golden Ticket's rule).
//   capBits    = how many tickets there are (10).
// Fixed supply: a winning roll takes the next ticket under one row lock ("grail-tickets:<event id>"); when they're gone a
// winning roll gets nothing and the bar hides itself. A ticket is a Free Pack (stocking.server.ts) that always opens a Grail
// Pack: price 0, cards to the vault, no XP or Sparks, 7 days to open it, its own id "grl_<opening id>". Staff and company test
// accounts never roll. A pack that staff reverse takes its unopened ticket with it (the ticket isn't put back). Pack odds,
// prices and Target EV don't change.
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { liveEvent } from "../engage/events.server";
import { promoIneligibleEmail } from "../shipping/staff.server";
import { payBonus } from "./stocking.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

const supplyKey = (eventId: string) => `grail-tickets:${eventId}`;
/** "1 in N" for a pack at this price. */
export const grailOneIn = (thousands: number, priceBits: number) => Math.max(1, Math.round((thousands * 1000) / priceBits));
const parse = (v?: string | null) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : 0; };

/** Roll this paid opening's Grail Ticket. Call once, inside the opening's transaction (customer lock held). True = won one. */
export async function grailTicketForOpening(tx: Tx, customerId: string, openingId: string, pack: { priceBits: number }, now = new Date(), roll = (n: number) => randomInt(0, n)): Promise<boolean> {
  if (!Number.isSafeInteger(pack.priceBits) || pack.priceBits <= 0) return false;
  const ev = await liveEvent(tx, "grail_ticket", now, { fresh: true });
  if (!ev || roll(ev.multiplier * 1000) >= pack.priceBits) return false;
  const c = await tx.siteCustomer.findUnique({ where: { id: customerId }, select: { email: true } });
  if (!c || promoIneligibleEmail(c.email)) return false;
  const key = supplyKey(ev.id);
  await tx.$executeRaw`INSERT INTO "AppValue" (key, value, "updatedAt") VALUES (${key}, '0', now()) ON CONFLICT (key) DO NOTHING`;
  const [row] = await tx.$queryRaw<{ value: string }[]>`SELECT value FROM "AppValue" WHERE key = ${key} FOR UPDATE`;
  const found = parse(row?.value);
  if (found >= (ev.capBits ?? 0)) return false;
  await tx.appValue.update({ where: { key }, data: { value: String(found + 1) } });
  // capBits is the ticket count here, not a Free Pack average.
  await payBonus(tx, customerId, openingId, { id: ev.id, title: ev.title, capBits: null }, "free_pack", 1, now, "grail");
  return true;
}

/** The live event for the bar above the packs and each pack's odds, or null (also once every ticket is found). */
export async function grailTicketView(db: Db, packs: readonly { id: string; priceBits: number }[], now = new Date()) {
  const ev = await liveEvent(db, "grail_ticket", now);
  if (!ev) return null;
  const total = ev.capBits ?? 0;
  const left = total - parse((await db.appValue.findUnique({ where: { key: supplyKey(ev.id) } }))?.value);
  if (left <= 0) return null;
  return { id: ev.id, title: ev.title, total, left, startsAt: ev.startsAt.toISOString(), endsAt: ev.endsAt.toISOString(), oneIn: Object.fromEntries(packs.filter((p) => p.priceBits > 0).map((p) => [p.id, grailOneIn(ev.multiplier, p.priceBits)])) };
}
