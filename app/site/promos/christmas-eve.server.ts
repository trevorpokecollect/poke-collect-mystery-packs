// Christmas Eve: Golden Ticket + Sealed Pack Drop (Trevor, Dec 22 2026 9:37-9:43 AM CT: "golden ticket can be done
// christmas eve, we can display 5 prizes, and the golden ticket can be used to pick any slab. The catch is, on a night
// like that we may open 3000+ packs from 4pm to midnight, so they need to consider that ... stack pack drop and golden
// ticket on christmas eve on top of the other bonuses"; 9:39: "people will likely spam the cheap packs for golden
// ticket, so we need to weigh the odds based on the price of the pack"; 9:43: "We can do the pack drop on other packs,
// it just needs to be weighted odds like the golden ticket").
//
// One setting, SITE_XMAS_EVE (JSON; unset = off):
//   { "id": "xmas-eve-2026", "startsAt": "2026-12-24T22:00:00Z", "endsAt": "2026-12-25T06:00:00Z",
//     "ticket": { "count": 5, "bitsPer": 750000, "maxBits": 20000, "vault": ["<slab copy id>", ...], "claimDays": 3 },
//     "drop":   { "count": 100, "bitsPer": 30000, "copyIds": ["<sealed copy id>", ...] } }
// Trevor, Dec 22 2026 9:52 AM CT: at most 5 tickets, slabs up to $200; the sealed packs come from the Booster Mystery
// Box's pool (staff take them out of the box with a published restock before the window, so the box's pool versions
// stay honest; they then sit in Drafts and the lock below picks them up).
//
// - Every PAID pack opening in the window (Buy, multi-buy, each pack on its own; not gifts, Free Packs, Welcome Packs
//   or demos) rolls once for each prize, on the server, inside the opening's transaction. The chance is weighted by
//   the Cardbits paid: priceBits / bitsPer (a 6,500 Grail is 13x as likely as a 500 Wildcard). Stored once per opening
//   (AppValue "xmas:<id>:o:<opening>"), so a retry, refresh or replay never rolls again.
// - Fixed supply. A winning roll takes the next ticket or pack under one global row lock ("xmas:<id>:supply"); when
//   they're gone, a winning roll gets nothing and the bar says "All Found". So we can never issue more tickets than
//   `count` or drop more packs than we hold. `count` is clamped to the vault size, so every ticket always has a slab.
// - Prizes are locked before the window: a tick moves the vault slabs and drop packs (status DRAFT, unowned, not
//   staged) to restockId "xmas:<id>:vault" / "xmas:<id>:drop", which no restock, pool, Auto-Fill or chase touches.
//   Copies that aren't free (sold, pooled, staged) are skipped and the supply shrinks to what was really locked.
// - Sealed Pack Drop: the pack moves straight to the member's vault (orderId = the opening) and the results show it.
// - Golden Ticket: the member picks any vault slab ("golden-pick" store action, customer lock held). The move is
//   conditional on the slab still being locked in the vault, so two winners can never get the same slab. A ticket not
//   used in `claimDays` gets the most valuable slab left (the bar and the ticket say so). When every ticket is used, or
//   after the claim deadline, the rest of the vault goes back to Drafts; unused drop packs go back at the window's end.
// - Staff and company test accounts never take real supply. In a staff preview (before the window) they roll for real
//   but nothing moves: the result is marked preview.
// - A staff pack reversal takes the drop pack back and cancels an unused ticket (a used ticket's slab comes back too if
//   it's still in the vault).
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient, SiteCopy } from "@prisma/client";
import { onceAcrossCopies } from "../core/lease.server";
import { retailOf } from "../core/restock.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;
type Env = NodeJS.ProcessEnv;

export type XmasEveConfig = {
  id: string;
  startsAt: string;
  endsAt: string;
  /** Optional: staff and test accounts see the bar and roll preview prizes (nothing moves) from this time. */
  staffFrom: string | null;
  /** Optional: lock the prizes from this time instead of 6 hours before the start (Jan 2027: restocks and swaps take Drafts). */
  lockFrom: string | null;
  ticket: { count: number; bitsPer: number; vault: string[]; claimDays: number; maxBits: number } | null;
  drop: { count: number; bitsPer: number; copyIds: string[] } | null;
};

const posInt = (v: unknown, min: number, max: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : null);
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 5))] : []);

/** Parse SITE_XMAS_EVE. Null when unset or broken (logged), so a bad setting turns the event off, never on wrong. */
export function xmasEveConfig(env: Env = process.env): XmasEveConfig | null {
  const raw = env.SITE_XMAS_EVE?.trim();
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, any>;
    const id = typeof v.id === "string" && /^[a-z0-9-]{3,40}$/.test(v.id) ? v.id : null;
    const s = Date.parse(v.startsAt), e = Date.parse(v.endsAt);
    if (!id || !(s < e)) throw new Error("id/startsAt/endsAt");
    let ticket: XmasEveConfig["ticket"] = null;
    if (v.ticket) {
      const vault = ids(v.ticket.vault);
      const count = posInt(v.ticket.count, 1, 100), bitsPer = posInt(v.ticket.bitsPer, 1000, 100_000_000);
      if (!count || !bitsPer || !vault.length) throw new Error("ticket");
      ticket = { count, bitsPer, vault, claimDays: posInt(v.ticket.claimDays, 1, 30) ?? 7, maxBits: posInt(v.ticket.maxBits, 100, 10_000_000) ?? 20_000 };
    }
    let drop: XmasEveConfig["drop"] = null;
    if (v.drop) {
      const copyIds = ids(v.drop.copyIds);
      const count = posInt(v.drop.count, 1, 5000), bitsPer = posInt(v.drop.bitsPer, 100, 100_000_000);
      if (!count || !bitsPer || !copyIds.length) throw new Error("drop");
      drop = { count, bitsPer, copyIds };
    }
    if (!ticket && !drop) throw new Error("no prizes");
    const sf = v.staffFrom == null ? NaN : Date.parse(v.staffFrom);
    const staffFrom = Number.isFinite(sf) && sf < s ? new Date(sf).toISOString() : null;
    const lf = v.lockFrom == null ? NaN : Date.parse(v.lockFrom);
    const lockFrom = Number.isFinite(lf) && lf < s ? new Date(lf).toISOString() : null;
    return { id, startsAt: new Date(s).toISOString(), endsAt: new Date(e).toISOString(), staffFrom, lockFrom, ticket, drop };
  } catch (err) {
    console.error("[xmas-eve] SITE_XMAS_EVE ignored:", (err as Error).message);
    return null;
  }
}

const vaultLock = (c: XmasEveConfig) => `xmas:${c.id}:vault`;
const dropLock = (c: XmasEveConfig) => `xmas:${c.id}:drop`;
const supplyKey = (c: XmasEveConfig) => `xmas:${c.id}:supply`;
const rollKey = (c: XmasEveConfig, openingId: string) => `xmas:${c.id}:o:${openingId}`;
const ticketsKey = (c: XmasEveConfig, customerId: string) => `xmas:${c.id}:t:${customerId}`;

/** Chance for one pack: 1 in N (N = bitsPer / price, at least 1). */
export const oneIn = (bitsPer: number, priceBits: number) => Math.max(1, Math.round(bitsPer / priceBits));
/** One weighted roll: wins with probability min(1, priceBits / bitsPer). `r` = 0..bitsPer-1 (tests pass it). */
export const rollWins = (bitsPer: number, priceBits: number, r = randomInt(0, bitsPer)) => r < priceBits;

type Supply = { locked: boolean; vault: number; drops: number; tickets: number; dropped: number; released?: boolean; vaultReleased?: boolean };
export type Ticket = { n: number; openingId: string; at: string; usedAt?: string; copyId?: string; auto?: boolean; void?: boolean };
type Roll = { at: string; preview?: true; ticket?: number; drop?: { copyId: string | null; title: string; image: string | null } };
export type XmasResult = { ticket?: { n: number; preview?: true }; drop?: { title: string; image: string | null; preview?: true } };

async function readSupply(db: Db, c: XmasEveConfig): Promise<Supply | null> {
  const row = await db.appValue.findUnique({ where: { key: supplyKey(c) } });
  try { return row ? (JSON.parse(row.value) as Supply) : null; } catch { return null; }
}
async function lockSupply(tx: Tx, c: XmasEveConfig): Promise<Supply | null> {
  const rows = await tx.$queryRaw<{ value: string }[]>`SELECT value FROM "AppValue" WHERE key = ${supplyKey(c)} FOR UPDATE`;
  try { return rows[0] ? (JSON.parse(rows[0].value) as Supply) : null; } catch { return null; }
}
const writeSupply = (tx: Tx, c: XmasEveConfig, s: Supply) => tx.appValue.update({ where: { key: supplyKey(c) }, data: { value: JSON.stringify(s) } });

/** Tickets the event can still issue (clamped to the slabs really locked, minus tickets already out). */
const ticketCap = (c: XmasEveConfig, s: Supply) => Math.min(c.ticket?.count ?? 0, s.vault);
const dropCap = (c: XmasEveConfig, s: Supply) => Math.min(c.drop?.count ?? 0, s.drops);
/** What the bar shows: the real supply once it's locked (0 when nothing locked), the configured count before that. */
const shownTotal = (cap: number, count: number, s: Supply) => (s.locked ? cap : count);

type Valued = { copy: SiteCopy; bits: number | null };
/**
 * Copies with their Cardbit price. A copy's own `retailBits` is normally empty: prices live in SitePrice by printing
 * and condition, so never filter or sort on `retailBits` in the query (Dec 23 2026: that locked no slabs at all).
 */
async function valued(db: Db, copies: SiteCopy[]): Promise<Valued[]> {
  const bits = await retailOf(db, copies);
  return copies.map((copy, i) => ({ copy, bits: bits[i] }));
}
const byValue = (a: Valued, b: Valued) => (b.bits ?? 0) - (a.bits ?? 0) || (a.copy.id < b.copy.id ? -1 : 1);

/**
 * Lock the prizes (idempotent). Runs from the tick from 6 hours before the window. Moves each listed copy that is
 * free (DRAFT, unowned, not pooled or staged) to the event's lock, then records how many were really locked. Until the
 * window starts, each tick checks again, so a prize that reaches Drafts late or a changed list still counts; once it
 * starts, the supply is fixed.
 */
export async function lockPrizes(db: PrismaClient, c: XmasEveConfig, now = new Date()) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`INSERT INTO "AppValue" (key, value, "updatedAt") VALUES (${supplyKey(c)}, ${JSON.stringify({ locked: false, vault: 0, drops: 0, tickets: 0, dropped: 0 })}, now()) ON CONFLICT (key) DO NOTHING`;
    const s = (await lockSupply(tx, c))!;
    if (s.locked && now.getTime() >= Date.parse(c.startsAt)) return s;
    const lockAll = async (want: string[], lock: string, kind: string, maxBits?: number) => {
      // The list changed since the last tick: a prize that's no longer on it goes back to Drafts.
      await tx.siteCopy.updateMany({ where: { id: { notIn: want }, restockId: lock, status: "DRAFT", ownerId: null }, data: { restockId: null } });
      if (!want.length) return 0;
      const free = { id: { in: want }, kind, status: "DRAFT", ownerId: null, packId: null, orderId: null, restockId: null, demo: false };
      let ok = want;
      if (maxBits) {
        // Vault slabs: only priced slabs worth maxBits or less (Trevor, Dec 22 2026: "slabs up to $200").
        const slabs = await valued(tx, await tx.siteCopy.findMany({ where: free }));
        ok = slabs.filter((x) => x.bits != null && x.bits <= maxBits).map((x) => x.copy.id);
      }
      await tx.siteCopy.updateMany({ where: { ...free, id: { in: ok } }, data: { restockId: lock } });
      return tx.siteCopy.count({ where: { id: { in: want }, status: "DRAFT", ownerId: null, restockId: lock } });
    };
    const next: Supply = { ...s, locked: true, vault: await lockAll(c.ticket?.vault ?? [], vaultLock(c), "slab", c.ticket?.maxBits), drops: await lockAll(c.drop?.copyIds ?? [], dropLock(c), "sealed") };
    if (s.locked && next.vault === s.vault && next.drops === s.drops) return s;
    await writeSupply(tx, c, next);
    const line = `[xmas-eve] ${c.id} locked ${next.vault}/${c.ticket?.vault.length ?? 0} vault slabs, ${next.drops}/${c.drop?.copyIds.length ?? 0} drop packs`;
    if ((c.ticket && !next.vault) || (c.drop && !next.drops)) console.error(line + " (a prize has NO supply)");
    else console.log(line);
    return next;
  });
}

/** Put locked copies back in Drafts (unused drop packs after the window; the vault after every ticket is used). */
async function release(db: PrismaClient, c: XmasEveConfig, which: "drop" | "vault") {
  const n = await db.siteCopy.updateMany({ where: { restockId: which === "drop" ? dropLock(c) : vaultLock(c), status: "DRAFT", ownerId: null }, data: { restockId: null } });
  console.log(`[xmas-eve] ${c.id} released ${n.count} ${which} copies to Drafts`);
}

type Who = { customerId: string; staff: boolean; preview: boolean };

/**
 * Roll this paid opening's Golden Ticket and Sealed Pack Drop. Call inside the opening's transaction (customer lock
 * held), after the draw. Returns what it won, or null outside the window. `now` = staff preview time for staff accounts.
 */
export async function xmasForOpening(tx: Tx, who: Who, openingId: string, pack: { priceBits: number }, now = new Date(), env: Env = process.env, rand?: { ticket?: number; drop?: number }): Promise<XmasResult | null> {
  const c = xmasEveConfig(env);
  if (!c || !Number.isSafeInteger(pack.priceBits) || pack.priceBits <= 0) return null;
  const t = now.getTime();
  // Staff preview window (staffFrom): staff and test accounts roll before the start, as a preview only.
  const early = who.staff && !!c.staffFrom && t >= Date.parse(c.staffFrom) && t < Date.parse(c.startsAt);
  if (!early && (t < Date.parse(c.startsAt) || t >= Date.parse(c.endsAt))) return null;
  if (early) who = { ...who, preview: true };
  const key = rollKey(c, openingId);
  const done = await tx.appValue.findUnique({ where: { key } });
  if (done) { try { return resultOf(JSON.parse(done.value) as Roll); } catch { return null; } }
  const roll: Roll = { at: now.toISOString() };
  const fake = who.preview || who.staff; // never takes real supply
  if (fake) roll.preview = true;
  const winT = !!c.ticket && rollWins(c.ticket.bitsPer, pack.priceBits, rand?.ticket);
  const winD = !!c.drop && rollWins(c.drop.bitsPer, pack.priceBits, rand?.drop);
  if ((winT || winD) && !fake) {
    const s = await lockSupply(tx, c);
    if (s?.locked) {
      const next = { ...s };
      if (winT && next.tickets < ticketCap(c, next)) {
        next.tickets += 1;
        roll.ticket = next.tickets;
        const tk = ticketsKey(c, who.customerId);
        const list = await readTickets(tx, c, who.customerId);
        list.push({ n: next.tickets, openingId, at: roll.at });
        await tx.appValue.upsert({ where: { key: tk }, create: { key: tk, value: JSON.stringify(list) }, update: { value: JSON.stringify(list) } });
      }
      if (winD && next.dropped < dropCap(c, next)) {
        // Any locked pack at random: by id they came out one set at a time (all of one kind first).
        const free = await tx.siteCopy.findMany({ where: { restockId: dropLock(c), status: "DRAFT", ownerId: null }, select: { id: true } });
        const copy = free.length ? await tx.siteCopy.findUnique({ where: { id: free[randomInt(0, free.length)].id } }) : null;
        if (copy) {
          const n = await tx.siteCopy.updateMany({ where: { id: copy.id, restockId: dropLock(c), status: "DRAFT", ownerId: null }, data: { status: "VAULTED", ownerId: who.customerId, restockId: null, orderId: openingId, autoRestock: false } });
          if (n.count === 1) {
            next.dropped += 1;
            roll.drop = { copyId: copy.id, title: copy.title, image: copy.image };
            await tx.siteCopyEvent.create({ data: { copyId: copy.id, fromStatus: "DRAFT", toStatus: "VAULTED", actor: `customer:${who.customerId}`, reason: `Sealed Pack Drop, opening ${openingId}` } });
          }
        }
      }
      if (next.tickets !== s.tickets || next.dropped !== s.dropped) await writeSupply(tx, c, next);
    }
  } else if (fake) {
    if (winT) roll.ticket = 0;
    if (winD) roll.drop = { copyId: null, title: "Sealed Booster Pack (preview, nothing moved)", image: null };
  }
  await tx.appValue.create({ data: { key, value: JSON.stringify(roll) } });
  return resultOf(roll);
}

function resultOf(r: Roll): XmasResult | null {
  const out: XmasResult = {};
  if (r.ticket != null) out.ticket = { n: r.ticket, ...(r.preview ? { preview: true as const } : {}) };
  if (r.drop) out.drop = { title: r.drop.title, image: r.drop.image, ...(r.preview ? { preview: true as const } : {}) };
  return out.ticket || out.drop ? out : null;
}

/** What these openings won (read-only, for results and replays). */
export async function xmasFor(db: Db, openingIds: string[], env: Env = process.env) {
  const out = new Map<string, XmasResult>();
  const c = xmasEveConfig(env);
  if (!c || !openingIds.length) return out;
  const rows = await db.appValue.findMany({ where: { key: { in: openingIds.map((id) => rollKey(c, id)) } } });
  for (const r of rows) {
    try { const v = resultOf(JSON.parse(r.value) as Roll); if (v) out.set(r.key.slice(r.key.lastIndexOf(":") + 1), v); } catch { /* skip */ }
  }
  return out;
}

async function readTickets(db: Db, c: XmasEveConfig, customerId: string): Promise<Ticket[]> {
  const row = await db.appValue.findUnique({ where: { key: ticketsKey(c, customerId) } });
  try { return row ? (JSON.parse(row.value) as Ticket[]) : []; } catch { return []; }
}

export class TicketError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

const claimEnds = (c: XmasEveConfig) => Date.parse(c.endsAt) + (c.ticket?.claimDays ?? 7) * 86_400_000;

/**
 * Use a Golden Ticket on slab `copyId`. Call inside the store transaction with the customer lock held. The move is
 * conditional on the slab still sitting locked in the vault, so two winners can never take the same slab.
 */
export async function useTicket(tx: Tx, customerId: string, copyId: string, now = new Date(), env: Env = process.env, auto = false) {
  const c = xmasEveConfig(env);
  if (!c?.ticket) throw new TicketError("off", "There is no Golden Ticket event.");
  const list = await readTickets(tx, c, customerId);
  const t = list.find((x) => !x.usedAt && !x.void);
  if (!t) throw new TicketError("no_ticket", "You don't have a Golden Ticket to use.");
  const o = await tx.siteOpening.findFirst({ where: { id: t.openingId, customerId }, select: { reversedAt: true } });
  if (!o || o.reversedAt) throw new TicketError("reversed", "That pack was reversed, so its Golden Ticket is gone.");
  const slab = await tx.siteCopy.findFirst({ where: { id: copyId, restockId: vaultLock(c), status: "DRAFT", ownerId: null } });
  if (!slab) throw new TicketError("taken", "Someone just picked that slab. Pick another one.");
  const n = await tx.siteCopy.updateMany({ where: { id: slab.id, restockId: vaultLock(c), status: "DRAFT", ownerId: null }, data: { status: "VAULTED", ownerId: customerId, restockId: null, orderId: t.openingId, autoRestock: false } });
  if (n.count !== 1) throw new TicketError("taken", "Someone just picked that slab. Pick another one.");
  await tx.siteCopyEvent.create({ data: { copyId: slab.id, fromStatus: "DRAFT", toStatus: "VAULTED", actor: auto ? "system:golden-ticket" : `customer:${customerId}`, reason: `Golden Ticket #${t.n}${auto ? " (picked after the deadline)" : ""}` } });
  t.usedAt = now.toISOString();
  t.copyId = slab.id;
  if (auto) t.auto = true;
  await tx.appValue.update({ where: { key: ticketsKey(c, customerId) }, data: { value: JSON.stringify(list) } });
  const [bits] = await retailOf(tx, [slab]);
  return { n: t.n, copy: { id: slab.id, title: slab.title, image: slab.renderFront ?? slab.image, valueBits: bits ?? 0 } };
}

/** Staff pack reversal: take the drop pack back, cancel an unused ticket, and return a used ticket's slab. */
export async function reverseXmasForOpening(tx: Tx, openingId: string, customerId: string, reason: string, env: Env = process.env) {
  const c = xmasEveConfig(env);
  if (!c) return;
  const row = await tx.appValue.findUnique({ where: { key: rollKey(c, openingId) } });
  if (!row) return;
  let r: Roll;
  try { r = JSON.parse(row.value) as Roll; } catch { return; }
  if (r.drop?.copyId) {
    const n = await tx.siteCopy.updateMany({ where: { id: r.drop.copyId, ownerId: customerId, status: "VAULTED" }, data: { status: "DRAFT", ownerId: null, orderId: null, autoRestock: true } });
    if (n.count) await tx.siteCopyEvent.create({ data: { copyId: r.drop.copyId, fromStatus: "VAULTED", toStatus: "DRAFT", actor: "staff", reason: `Sealed Pack Drop reversed: ${reason}`.slice(0, 300) } });
  }
  if (r.ticket) {
    const list = await readTickets(tx, c, customerId);
    const t = list.find((x) => x.openingId === openingId);
    if (t && !t.void) {
      t.void = true;
      if (t.copyId) {
        // The slab goes back into the vault for another winner (only if it's still in this member's vault).
        await tx.siteCopy.updateMany({ where: { id: t.copyId, ownerId: customerId, status: "VAULTED" }, data: { status: "DRAFT", ownerId: null, orderId: null, restockId: vaultLock(c) } });
      }
      await tx.appValue.update({ where: { key: ticketsKey(c, customerId) }, data: { value: JSON.stringify(list) } });
    }
  }
}

/** The vault the picker shows: slabs still locked, most valuable first. */
async function vaultCopies(db: Db, c: XmasEveConfig): Promise<Valued[]> {
  return (await valued(db, await db.siteCopy.findMany({ where: { restockId: vaultLock(c), status: "DRAFT", ownerId: null } }))).sort(byValue);
}
/** The most slabs the bar shows; `vaultCount` always says how many there are. */
const BAR_SLABS = 12;
const slabView = ({ copy: s, bits }: Valued) => ({ id: s.id, title: s.title, name: s.name, grade: [s.grader, s.grade].filter(Boolean).join(" "), image: s.renderFront?.replace(/\/still\.png$/, "/still.webp") ?? s.image, valueBits: bits ?? 0 });

/**
 * The bar above the packs and the ticket picker. Odds are per pack and match the server's roll exactly (priceBits /
 * bitsPer). `left` counts what the server can still give. Null when the event is off or long over.
 */
export async function xmasView(db: Db, packs: { id: string; priceBits: number }[], customerId: string | null, now = new Date(), env: Env = process.env, preview = false) {
  const c = xmasEveConfig(env);
  if (!c) return null;
  const t = now.getTime(), start = Date.parse(c.startsAt), end = Date.parse(c.endsAt);
  const mine = customerId && c.ticket ? (await readTickets(db, c, customerId)).filter((x) => !x.void) : [];
  const unused = mine.filter((x) => !x.usedAt).length;
  // Customers see it in the window; staff from 12 hours before; anyone holding an unused ticket until the deadline.
  // staffFrom (optional) opens the staff preview earlier than 12 hours.
  const staffStart = Math.min(start - 12 * 3600_000, c.staffFrom ? Date.parse(c.staffFrom) : Infinity);
  if (!(t >= start && t < end) && !(preview && t < end && t >= staffStart) && !(unused && t < claimEnds(c))) return null;
  const s = (await readSupply(db, c)) ?? { locked: false, vault: c.ticket?.vault.length ?? 0, drops: c.drop?.copyIds.length ?? 0, tickets: 0, dropped: 0 };
  // Before the prizes are locked (staff preview), show the configured slabs that are still free in Drafts.
  const vault = !c.ticket ? [] : s.locked ? await vaultCopies(db, c)
    : (await valued(db, await db.siteCopy.findMany({ where: { id: { in: c.ticket.vault }, status: "DRAFT", ownerId: null } }))).filter((x) => x.bits != null && x.bits <= c.ticket!.maxBits).sort(byValue);
  // Everything found (Trevor, Dec 24 2026 8:23 PM CT: "All tickets and packs have been found so remove the banner"): not
  // live any more, so the bar hides itself. A member with an unused ticket still gets their Pick Your Slab bar.
  const gone = s.locked && (!c.ticket || s.tickets >= shownTotal(ticketCap(c, s), c.ticket.count, s)) && (!c.drop || s.dropped >= shownTotal(dropCap(c, s), c.drop.count, s));
  return {
    id: c.id,
    startsAt: c.startsAt,
    endsAt: c.endsAt,
    live: t >= start && t < end && !gone,
    ticket: c.ticket ? {
      total: shownTotal(ticketCap(c, s), c.ticket.count, s),
      left: Math.max(0, shownTotal(ticketCap(c, s), c.ticket.count, s) - s.tickets),
      odds: packs.map((p) => ({ packId: p.id, oneIn: oneIn(c.ticket!.bitsPer, p.priceBits) })),
      // Every slab a ticket can still pick, best first (Trevor, Dec 24 2026: "Should the golden ticket banner show more slabs
      // to choose from?"), so a claimed slab never leaves a gap in the bar.
      featured: vault.slice(0, BAR_SLABS).map(slabView),
      vaultCount: vault.length,
      claimEndsAt: new Date(claimEnds(c)).toISOString(),
      mine: { unused, used: mine.filter((x) => x.usedAt).map((x) => ({ n: x.n, copyId: x.copyId ?? null, auto: !!x.auto })) },
      // The full vault is only sent to a member who can pick from it.
      ...(unused ? { vault: vault.map(slabView) } : {}),
    } : null,
    drop: c.drop ? {
      total: shownTotal(dropCap(c, s), c.drop.count, s),
      left: Math.max(0, shownTotal(dropCap(c, s), c.drop.count, s) - s.dropped),
      odds: packs.map((p) => ({ packId: p.id, oneIn: oneIn(c.drop!.bitsPer, p.priceBits) })),
    } : null,
  };
}

/**
 * The clock (every minute): lock prizes from 6 hours before the window, release unused drop packs after it, give each
 * unused ticket the most valuable slab left at the claim deadline, then release the rest of the vault.
 */
export async function xmasTick(db: PrismaClient, now = new Date(), env: Env = process.env) {
  const c = xmasEveConfig(env);
  if (!c) return null;
  const t = now.getTime(), start = Date.parse(c.startsAt), end = Date.parse(c.endsAt);
  if (t < (c.lockFrom ? Date.parse(c.lockFrom) : start - 6 * 3600_000)) return null;
  let s = (await readSupply(db, c)) ?? null;
  if (t < end && (!s?.locked || t < start)) s = await lockPrizes(db, c, now);
  if (!s) return null;
  if (t >= end && !s.released) {
    await release(db, c, "drop");
    await db.$transaction(async (tx) => { const x = (await lockSupply(tx, c))!; await writeSupply(tx, c, { ...x, released: true }); });
  }
  if (c.ticket && t >= end && !s.vaultReleased) {
    const rows = await db.appValue.findMany({ where: { key: { startsWith: `xmas:${c.id}:t:` } } });
    let open = 0;
    for (const r of rows) {
      const customerId = r.key.slice(r.key.lastIndexOf(":") + 1);
      let list: Ticket[] = [];
      try { list = JSON.parse(r.value) as Ticket[]; } catch { continue; }
      for (const tk of list.filter((x) => !x.usedAt && !x.void)) {
        if (t < claimEnds(c)) { open++; continue; }
        // Deadline passed: the most valuable slab left goes to this ticket.
        await db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "SiteCustomer" WHERE id = ${customerId} FOR UPDATE`;
          const best = (await vaultCopies(tx, c))[0];
          if (best) await useTicket(tx, customerId, best.copy.id, now, env, true).catch((e) => console.error("[xmas-eve] auto pick failed", customerId, (e as Error).message));
        });
      }
    }
    if (!open && (t >= claimEnds(c) || s.tickets >= ticketCap(c, s))) {
      await release(db, c, "vault");
      await db.$transaction(async (tx) => { const x = (await lockSupply(tx, c))!; await writeSupply(tx, c, { ...x, vaultReleased: true }); });
    }
  }
  return readSupply(db, c);
}

let clock: ReturnType<typeof setInterval> | null = null;
let busy = false;
export function startXmasEveClock(db: PrismaClient) {
  if (clock || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || !xmasEveConfig()) return;
  const tick = () => {
    if (busy) return;
    busy = true;
    void onceAcrossCopies(db, "xmas-eve", 50_000, () => xmasTick(db))
      .catch((err) => console.error("[xmas-eve] tick failed", (err as Error).message))
      .finally(() => (busy = false));
  };
  setTimeout(tick, 20_000).unref?.();
  clock = setInterval(tick, 60_000);
  clock.unref?.();
}
