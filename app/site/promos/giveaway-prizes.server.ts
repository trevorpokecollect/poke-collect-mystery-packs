// Rotating Daily Giveaway prizes on cardbit.com (Trevor, Dec 8 2026: "different giveaways every day like on
// poke-collect", set up the same way as the Poke-Collect giveaway app with a place to upload the prizes).
//
// Staff list prize cards from Poke-Collect stock in Card Broker (Giveaways -> Prizes). Listing works as usual (the
// intercompany invoice line is written at listing), then Add Prizes moves each copy (from Drafts, the Card Shop or, since
// Dec 28 2026, a pack pool) to status PRIZE: no pack, Card Shop,
// Auto-Fill, Fresh Shuffle or spin pool reads that status, so a prize can't be bought or pulled. Each drawing takes the
// prize pinned to its day, else the next Up Next prize by position, else the flat 10,000 Cardbits. The choice is frozen
// on the round when it is first picked (as the Entry Period opens), so everyone, mail-in entrants included, enters for
// the prize shown. At the drawing the copy goes straight into the winner's Vault (acquiredVia "giveaway"), and giveaway
// cards ship free. With no eligible entrant the card goes back to Up Next.
import { rotatingFrom } from "../../giveaway/site-rates.server";
import type { Prisma, PrismaClient, SiteCopy } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { addNotice } from "../engage/notices.server";
import { cardImage } from "../core/card-image";
import { boxPicture } from "../core/box-cutout.server";
import { copyValues } from "../rewards/spin-pools.server";
import { applyRestock, ensureBaseline, isEscapeLock, lockPack, RestockError, savedCopies } from "../core/restock.server";
import { LockBusy } from "../core/lock-wait.server";
import { tierFor, tierRules } from "../store/tiers";
import { activeRound, lockDesk } from "../../giveaway/entries.server";
import { dayOffset, drawWindow, PRIZE } from "../../giveaway/rules";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const PRIZE_STATUS = "PRIZE";
export const SITE_SHOP = "cardbit-site"; // SITE_GIVEAWAY_SHOP (kept local to avoid an import cycle with promos.server)
/** Official Rules B: the most one Daily Giveaway prize may be worth (ARV), in Cardbits. */
export const MAX_PRIZE_BITS = 50_000; // Trevor, Dec 17 2026: 50,000 Cardbits ($500), was 25,000
/** A daily winner can't win another Daily Giveaway for this many days (Poke-Collect's default). */
export const WIN_COOLDOWN_DAYS = 30;
/**
 * First drawing day (Central) that may take a rotating prize. Earlier drawings keep the flat 10,000 Cardbits, so this
 * can ship before the Official Rules change takes effect. Override with SITE_GIVEAWAY_PRIZES_FROM=YYYY-MM-DD.
 */
export { rotatingFrom };
export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class PrizeError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

const subtitleOf = (c: Pick<SiteCopy, "setName" | "number" | "condition" | "kind" | "grader" | "grade" | "sealedType">) =>
  c.kind === "slab"
    ? [c.setName, c.grader && c.grade ? `${c.grader} ${c.grade}` : null].filter(Boolean).join(" · ")
    : c.kind === "sealed"
      ? [c.sealedType, c.setName].filter(Boolean).join(" · ")
      : [c.setName, c.number ? "#" + c.number : null, c.condition].filter(Boolean).join(" · ");

/** card | slab | sealed (SiteCopy.kind); anything else reads as a card. */
export type PrizeItem = "card" | "slab" | "sealed";
const itemOf = (kind: string | null | undefined): PrizeItem => (kind === "slab" || kind === "sealed" ? kind : "card");
// Slab render stills as WebP (same as the storefront's cardView).
const webpStill = (u: string | null | undefined) => (u ? u.replace(/\/(still(?:-back)?)\.png$/, "/$1.webp") : null);
/**
 * The prize's picture, chosen the way the storefront shows the same item (Trevor, Dec 17 2026: slabs and sealed must
 * show up correctly in the giveaway panel): a slab's rendered front still, else staff's own front photo of the slab or
 * sealed item, else the catalog picture (booster boxes cut out of their white square).
 */
export const prizePicture = (c: Pick<SiteCopy, "kind" | "image" | "tcgplayerId" | "photos" | "renderFront" | "sealedType" | "name">) =>
  webpStill(c.renderFront) ??
  boxPicture((c.kind !== "card" && Array.isArray(c.photos) && typeof c.photos[0] === "string" ? (c.photos[0] as string) : null) ?? cardImage(c), c.kind, c.sealedType, c.name);

/** A staff-uploaded prize photo wins; else the item's current picture (a slab's render may finish after it was added). */
const frozenPicture = (p: { image: string | null; photoV: number }, copy: Parameters<typeof prizePicture>[0] | null) =>
  p.photoV > 0 && p.image?.startsWith("/media/giveaway/") ? p.image : copy ? prizePicture(copy) ?? p.image : p.image;

export const photoUrl = (p: { id: string; photoV: number }) => `/media/giveaway/${p.id}/v${p.photoV}`;
const fmtBits = (n: number) => n.toLocaleString("en-US") + " Cardbits";
export const bitsTitle = (bits: number) => fmtBits(bits);

// ---------- Staff: add, change, remove ----------

/** Public note on the pool version that lets a prize out (shown in the pack page's Restock History). */
export const PRIZE_POOL_NOTE = "Giveaway Prize: Taken Out Of The Pool";
const LOOSE = ["FOR_SALE", "DRAFT"];
const CANDIDATES_SHOWN = 60;

/**
 * Items staff can turn into prizes, newest first (a Cardbits range lists the most valuable first).
 * Trevor, Dec 17 2026: search by a Cardbits range too, and include sealed product and slabs. `kind` = card | slab |
 * sealed (else all); `minBits`/`maxBits` filter on the item's Cardbit value.
 * Trevor, Dec 28 2026: "pick cards or packs that are currently in pools as well as drafts". `where` = any | pool |
 * loose (Drafts and Card Shop). Without it only loose items are listed, as an older Card Broker expects.
 * `blocked` says why an item can't be picked right now.
 */
export async function prizeCandidates(db: PrismaClient, input: { q?: unknown; minBits?: unknown; maxBits?: unknown; kind?: unknown; where?: unknown }) {
  const q = cleanText(input.q, 80);
  const words = (q ?? "").split(/\s+/).filter(Boolean).slice(0, 5);
  const num = (v: unknown) => (v === "" || v == null ? null : Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : null);
  let lo = num(input.minBits), hi = num(input.maxBits);
  if (lo != null && hi != null && lo > hi) [lo, hi] = [hi, lo];
  const kind = input.kind === "card" || input.kind === "slab" || input.kind === "sealed" ? input.kind : null;
  const ranged = lo != null || hi != null;
  const loose: Prisma.SiteCopyWhereInput = { status: { in: LOOSE }, packId: null, restockId: null };
  const pooled: Prisma.SiteCopyWhereInput = { status: "POOLED", packId: { not: null } };
  const place = input.where === "pool" ? [pooled] : input.where === "any" ? [loose, pooled] : [loose];
  // The range is on the computed value, so every match is priced first (ids and price keys only), then the shown ones are read in full.
  const matches = await db.siteCopy.findMany({
    where: {
      ownerId: null, demo: false,
      ...(kind ? { kind } : {}),
      AND: [
        { OR: place },
        ...words.map((w) => ({ OR: [{ title: { contains: w, mode: "insensitive" as const } }, { setName: { contains: w, mode: "insensitive" as const } }, { number: { contains: w } }, { sealedType: { contains: w, mode: "insensitive" as const } }, { grader: { contains: w, mode: "insensitive" as const } }] })),
      ],
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, printingKey: true, condition: true, retailBits: true },
    ...(ranged ? {} : { take: CANDIDATES_SHOWN }),
  });
  const values = await copyValues(db, matches);
  const rows = matches.map((c, i) => ({ id: c.id, v: values[i] })).filter(({ v }) => !ranged || (v != null && (lo == null || v >= lo) && (hi == null || v <= hi)));
  if (ranged) rows.sort((a, b) => (b.v ?? 0) - (a.v ?? 0)); // a range lists the most valuable first
  const shown = rows.slice(0, CANDIDATES_SHOWN);
  const full = new Map((await db.siteCopy.findMany({ where: { id: { in: shown.map((r) => r.id) } } })).map((c) => [c.id, c]));
  const packIds = [...new Set([...full.values()].flatMap((c) => (c.packId ? [c.packId] : [])))];
  const packs = new Map((packIds.length ? await db.sitePack.findMany({ where: { id: { in: packIds } }, select: { id: true, title: true } }) : []).map((p) => [p.id, p.title]));
  const saved = new Set(savedCopies());
  return shown.flatMap(({ id, v }) => {
    const c = full.get(id);
    if (!c) return [];
    const blocked = eventHeld(c, saved) ? "Held for a timed event" : null;
    return [{
      id: c.id, title: c.title, subtitle: subtitleOf(c) || null, image: prizePicture(c), status: c.status, slot: c.slot, valueBits: v,
      item: itemOf(c.kind), grader: c.kind === "slab" ? c.grader : null, grade: c.kind === "slab" ? c.grade : null, sealedType: c.kind === "sealed" ? c.sealedType : null,
      pool: c.packId ? { id: c.packId, title: packs.get(c.packId) ?? c.packId } : null, blocked,
      eligible: !blocked && v != null && v > 0 && v <= MAX_PRIZE_BITS,
    }];
  });
}

/** In a running timed event (Box Hunt, Timed Mythic, Grail Escape) or saved for the next one: the event needs that copy. */
const eventHeld = (c: { id: string; restockId: string | null }, saved: ReadonlySet<string>) => isEscapeLock(c.restockId) || saved.has(c.id);

/**
 * Take chosen copies out of their pack pools (Trevor, Dec 28 2026), one published pool version per pack, so the odds and
 * Restock History stay true. Runs under each pack's lock, the lock openings take, so a copy is either pulled or a prize,
 * never both. They come out as DRAFT and become PRIZE later in the same transaction, so no restock can grab them between.
 */
async function leavePools(tx: Tx, actor: string, ids: string[]) {
  const where = { id: { in: ids }, status: "POOLED", ownerId: null, packId: { not: null } };
  const packIds = [...new Set((await tx.siteCopy.findMany({ where, select: { packId: true } })).map((c) => c.packId!))].sort();
  for (const packId of packIds) await lockPack(tx, packId); // sorted, like every other path that holds several packs
  for (const packId of packIds) {
    // Read again under the lock: one pulled while we waited is no longer here, and the caller refuses it.
    const copies = await tx.siteCopy.findMany({ where: { ...where, packId } });
    if (!copies.length) continue;
    const pack = await tx.sitePack.findUnique({ where: { id: packId } });
    if (!pack) throw new PrizeError(`${copies[0].title} is in a pool that no longer exists. Fix it in Inventory first.`);
    for (const c of copies) {
      if (!c.restockId) continue;
      // Only a removal staged in this pack's own open restock can be folded in.
      const open = await tx.siteRestock.findFirst({ where: { id: c.restockId, packId, status: "STAGED" }, select: { id: true } });
      if (!open) throw new PrizeError(`${c.title} is held for a timed event, so it can't be a prize right now.`);
      await tx.siteCopy.update({ where: { id: c.id }, data: { restockId: null } });
      c.restockId = null;
    }
    const prev = await ensureBaseline(tx, packId, actor);
    const version = await applyRestock(tx, pack, prev, copies, null, { actor, note: PRIZE_POOL_NOTE, auto: false }, "DRAFT");
    if (!version) throw new PrizeError("One of those items just changed. Search again and retry.");
  }
}

/**
 * Hold copies as Daily Giveaway prizes. Each copy must be unowned and for sale, a draft or in a pack pool (it leaves the
 * pool right away). Moves are guarded, so a copy someone just bought or pulled is refused. All or nothing.
 */
export async function addPrizeCopies(db: PrismaClient, actor: string, input: { copyIds?: unknown; theme?: unknown; pinnedDay?: unknown }) {
  const ids = Array.isArray(input.copyIds) ? [...new Set(input.copyIds.filter((x): x is string => typeof x === "string" && x.length < 64))] : [];
  if (!ids.length || ids.length > 100) throw new PrizeError("Choose 1 to 100 listed cards to add as prizes.", 400);
  const theme = cleanText(input.theme, 60);
  const pinnedDay = input.pinnedDay ? parseDay(input.pinnedDay) : null;
  if (pinnedDay && ids.length > 1) throw new PrizeError("Pin one prize at a time to a day.", 400);
  const saved = new Set(savedCopies());
  try {
    return await db.$transaction(async (tx) => {
      // Pack locks before the giveaway desk lock: an opening holds its pack while it works, so never wait the other way round.
      await leavePools(tx, actor, ids);
      await lockDesk(tx, SITE_SHOP);
      if (pinnedDay) await assertPinFree(tx, pinnedDay, null);
      const byId = new Map((await tx.siteCopy.findMany({ where: { id: { in: ids } } })).map((c) => [c.id, c]));
      if (byId.size !== ids.length) throw new PrizeError("One of those cards isn't on cardbit.com.");
      const copies = ids.map((id) => byId.get(id)!); // Up Next keeps the order they were picked in
      const values = await copyValues(tx, copies);
      let position = ((await tx.siteGiveawayPrize.aggregate({ where: { usedDay: null, removedAt: null }, _max: { position: true } }))._max.position ?? 0) + 1;
      const added: string[] = [];
      for (const [i, c] of copies.entries()) {
        const v = values[i];
        if (c.demo) throw new PrizeError(`${c.title} is demo stock and can't be a prize.`);
        if (eventHeld(c, saved)) throw new PrizeError(`${c.title} is held for a timed event, so it can't be a prize right now.`);
        if (v == null || v <= 0) throw new PrizeError(`${c.title} has no Cardbit price yet. Refresh Prices first.`);
        if (v > MAX_PRIZE_BITS) throw new PrizeError(`${c.title} is above the Official Rules prize maximum (${fmtBits(MAX_PRIZE_BITS)}).`);
        const moved = await tx.siteCopy.updateMany({
          where: { id: c.id, status: { in: LOOSE }, ownerId: null, packId: null, restockId: null, demo: false },
          data: { status: PRIZE_STATUS, autoRestock: false },
        });
        if (!moved.count) throw new PrizeError(`${c.title} isn't available any more (it was just pulled or sold, or it's in a staged restock). Nothing was added.`);
        await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: c.status, toStatus: PRIZE_STATUS, actor, reason: "daily giveaway prize" } });
        const p = await tx.siteGiveawayPrize.create({
          data: { kind: "card", copyId: c.id, title: c.title, subtitle: subtitleOf(c) || null, image: prizePicture(c), theme, pinnedDay, position: position++, createdBy: actor },
        });
        added.push(p.id);
      }
      return { added };
    }, { timeout: 30_000 });
  } catch (e) {
    if (e instanceof RestockError) throw new PrizeError(e.message);
    if (e instanceof LockBusy) throw new PrizeError("That pack is busy right now. Nothing was added. Try again in a few seconds.");
    throw e;
  }
}

/** A Cardbits Day: a prize of `bits` Cardbits (default 10,000), optionally pinned to a day. */
export async function addBitsPrize(db: PrismaClient, actor: string, input: { bits?: unknown; pinnedDay?: unknown; theme?: unknown }) {
  const bits = input.bits == null ? PRIZE : Number(input.bits);
  if (!Number.isSafeInteger(bits) || bits < 100 || bits > MAX_PRIZE_BITS) throw new PrizeError(`Choose 100 to ${MAX_PRIZE_BITS.toLocaleString("en-US")} Cardbits.`, 400);
  const pinnedDay = input.pinnedDay ? parseDay(input.pinnedDay) : null;
  return db.$transaction(async (tx) => {
    await lockDesk(tx, SITE_SHOP);
    if (pinnedDay) await assertPinFree(tx, pinnedDay, null);
    const position = ((await tx.siteGiveawayPrize.aggregate({ where: { usedDay: null, removedAt: null }, _max: { position: true } }))._max.position ?? 0) + 1;
    const p = await tx.siteGiveawayPrize.create({
      data: { kind: "bits", bits, title: bitsTitle(bits), theme: cleanText(input.theme, 60) ?? "Cardbits Day", pinnedDay, position, createdBy: actor },
    });
    return { added: [p.id] };
  });
}

/** Pin or unpin a day, rename the theme, or reorder Up Next (`order` = every Up Next id, first first). */
export async function updatePrize(db: PrismaClient, actor: string, input: { id?: unknown; pinnedDay?: unknown; theme?: unknown; order?: unknown }) {
  return db.$transaction(async (tx) => {
    await lockDesk(tx, SITE_SHOP);
    if (Array.isArray(input.order)) {
      const ids = input.order.filter((x): x is string => typeof x === "string");
      const open = await tx.siteGiveawayPrize.findMany({ where: { usedDay: null, removedAt: null }, select: { id: true } });
      if (ids.length !== open.length || !open.every((p) => ids.includes(p.id))) throw new PrizeError("The Up Next list changed. Refresh and try again.");
      for (const [i, id] of ids.entries()) await tx.siteGiveawayPrize.update({ where: { id }, data: { position: i + 1 } });
      return { ok: true };
    }
    const id = typeof input.id === "string" ? input.id : "";
    const p = await tx.siteGiveawayPrize.findUnique({ where: { id } });
    if (!p || p.removedAt) throw new PrizeError("That prize isn't in Up Next.", 404);
    if (p.usedDay) throw new PrizeError("That prize already belongs to a drawing and can't be changed.");
    const data: Prisma.SiteGiveawayPrizeUpdateInput = {};
    if ("pinnedDay" in input) {
      const day = input.pinnedDay ? parseDay(input.pinnedDay) : null;
      if (day) await assertPinFree(tx, day, p.id);
      data.pinnedDay = day;
    }
    if ("theme" in input) data.theme = cleanText(input.theme, 60);
    await tx.siteGiveawayPrize.update({ where: { id }, data });
    return { ok: true, actor };
  });
}

/** Take a prize out of Up Next. A single goes back to the Card Shop (FOR_SALE); a slab or sealed item to Draft. */
export async function removePrize(db: PrismaClient, actor: string, input: { id?: unknown }) {
  const id = typeof input.id === "string" ? input.id : "";
  return db.$transaction(async (tx) => {
    await lockDesk(tx, SITE_SHOP);
    const p = await tx.siteGiveawayPrize.findUnique({ where: { id } });
    if (!p || p.removedAt) throw new PrizeError("That prize isn't in Up Next.", 404);
    if (p.usedDay) throw new PrizeError("That prize already belongs to a drawing and can't be removed.");
    if (p.copyId) {
      // A single goes back to the Card Shop; a slab or sealed item goes back to Draft (never sold as a single).
      const copy = await tx.siteCopy.findUnique({ where: { id: p.copyId }, select: { kind: true } });
      const to = (copy?.kind ?? "card") === "card" ? "FOR_SALE" : "DRAFT";
      const n = await tx.siteCopy.updateMany({ where: { id: p.copyId, status: PRIZE_STATUS, ownerId: null }, data: { status: to } });
      if (n.count) await tx.siteCopyEvent.create({ data: { copyId: p.copyId, fromStatus: PRIZE_STATUS, toStatus: to, actor, reason: "removed from daily giveaway prizes" } });
    }
    await tx.siteGiveawayPrize.update({ where: { id }, data: { removedAt: new Date(), copyId: null, pinnedDay: null } });
    return { ok: true };
  });
}

// ---------- Staff: change the drawing that's already open (Trevor, Dec 17 2026) ----------
// "We need to have a way to change the daily giveaway, currently once it's posted it's locked." The open drawing's
// prize can now be swapped for an Up Next prize or a Cardbits amount, and its name fixed. Official Rules A6/B4 allow a
// change during the Entry Period only to a prize of equal or greater ARV, so once anyone has entered, a lower-value
// swap is refused. Before the first entry any prize may be chosen. The old prize goes back to Up Next (a card stays
// held as a prize). Every change is written to the Giveaways audit log.

/** Entries already counted for a drawing (voided ones don't count). */
async function liveEntries(tx: Tx, day: string) {
  const r = await tx.cardbitGiveawayEvent.aggregate({ where: { shop: SITE_SHOP, day, voided: false }, _sum: { entries: true } });
  return r._sum.entries ?? 0;
}

export async function changeOpenPrize(
  db: PrismaClient,
  actor: string,
  input: { prizeId?: unknown; bits?: unknown; title?: unknown; reason?: unknown },
  now = new Date(),
) {
  const reason = cleanText(input.reason, 200);
  const newTitle = cleanText(input.title, 120);
  const swapTo = typeof input.prizeId === "string" && input.prizeId ? input.prizeId : null;
  const swapBits = input.bits == null || input.bits === "" ? null : Number(input.bits);
  if (!swapTo && swapBits == null && !newTitle) throw new PrizeError("Choose a new prize, a Cardbits amount or a new name.", 400);
  if (swapTo && swapBits != null) throw new PrizeError("Choose either an Up Next prize or a Cardbits amount, not both.", 400);
  if (swapBits != null && (!Number.isSafeInteger(swapBits) || swapBits < 100 || swapBits > MAX_PRIZE_BITS))
    throw new PrizeError(`Choose 100 to ${MAX_PRIZE_BITS.toLocaleString("en-US")} Cardbits.`, 400);
  if ((swapTo || swapBits != null) && !reason) throw new PrizeError("Add a short reason for the change (it goes in the audit log).", 400);
  const { day } = drawWindow(now);
  return db.$transaction(async (tx) => {
    await lockDesk(tx, SITE_SHOP);
    const round = await tx.cardbitGiveawayRound.findUnique({ where: { shop_day: { shop: SITE_SHOP, day } } });
    if (!round?.prizeKind) throw new PrizeError("Tonight's drawing hasn't opened yet. Change it in Up Next instead.");
    if (round.closedAt || round.closesAt.getTime() <= now.getTime()) throw new PrizeError("That drawing has closed, so its prize can't change.");
    const before = { kind: round.prizeKind, title: round.prizeTitle ?? bitsTitle(round.prizeBits ?? PRIZE), bits: round.prizeBits ?? PRIZE };

    // Name only: the same prize, a clearer name (e.g. a typo).
    if (!swapTo && swapBits == null) {
      await tx.cardbitGiveawayRound.update({ where: { shop_day: { shop: SITE_SHOP, day } }, data: { prizeTitle: newTitle } });
      if (round.prizeId) await tx.siteGiveawayPrize.update({ where: { id: round.prizeId }, data: { title: newTitle! } });
      await tx.cardbitGiveawayAudit.create({ data: { shop: SITE_SHOP, actor, action: "prize-rename", detail: `${day}: "${before.title}" -> "${newTitle}"${reason ? " (" + reason + ")" : ""}` } });
      return { day, changed: "name" as const };
    }

    // Work out the new prize and its value.
    let next: { prizeId: string | null; kind: "card" | "bits"; title: string; image: string | null; bits: number; copyId: string | null };
    if (swapTo) {
      const p = await tx.siteGiveawayPrize.findUnique({ where: { id: swapTo } });
      if (!p || p.removedAt || p.usedDay) throw new PrizeError("That prize isn't in Up Next any more. Refresh and try again.");
      if (p.id === round.prizeId) throw new PrizeError("That's already tonight's prize.");
      let value = p.bits ?? PRIZE, copyId: string | null = null, image = p.image;
      if (p.kind === "card") {
        const copy = p.copyId ? await tx.siteCopy.findUnique({ where: { id: p.copyId } }) : null;
        if (!copy || copy.status !== PRIZE_STATUS || copy.ownerId) throw new PrizeError(`${p.title} isn't held as a prize any more (check Inventory).`);
        const v = (await copyValues(tx, [copy]))[0];
        if (v == null || v <= 0) throw new PrizeError(`${p.title} has no Cardbit price yet. Refresh Prices first.`);
        if (v > MAX_PRIZE_BITS) throw new PrizeError(`${p.title} is above the Official Rules prize maximum (${fmtBits(MAX_PRIZE_BITS)}).`);
        value = v; copyId = copy.id; image = frozenPicture(p, copy);
      }
      next = { prizeId: p.id, kind: p.kind === "card" ? "card" : "bits", title: newTitle ?? p.title, image, bits: value, copyId };
    } else {
      next = { prizeId: null, kind: "bits", title: newTitle ?? bitsTitle(swapBits!), image: null, bits: swapBits!, copyId: null };
    }

    const entries = await liveEntries(tx, day);
    if (entries > 0 && next.bits < before.bits)
      throw new PrizeError(
        `${entries.toLocaleString("en-US")} entries are already in, so the Official Rules only allow a prize worth the same or more (` +
          `${fmtBits(before.bits)} or more). This one is worth ${fmtBits(next.bits)}.`,
      );

    // The old prize goes back to Up Next (front of the line), unpinned. The 10,000 Cardbits fallback has no row.
    if (round.prizeId) {
      const min = (await tx.siteGiveawayPrize.aggregate({ where: { usedDay: null, removedAt: null }, _min: { position: true } }))._min.position ?? 1;
      await tx.siteGiveawayPrize.updateMany({ where: { id: round.prizeId, usedDay: day }, data: { usedDay: null, pinnedDay: null, position: min - 1 } });
    }
    if (next.prizeId) await tx.siteGiveawayPrize.update({ where: { id: next.prizeId }, data: { usedDay: day, pinnedDay: null, ...(newTitle ? { title: newTitle } : {}) } });
    await tx.cardbitGiveawayRound.update({
      where: { shop_day: { shop: SITE_SHOP, day } },
      data: { prizeId: next.prizeId, prizeKind: next.kind, prizeTitle: next.title, prizeImage: next.image, prizeBits: next.bits, prizeCopyId: next.copyId },
    });
    await tx.cardbitGiveawayAudit.create({
      data: {
        shop: SITE_SHOP, actor, action: "prize-change",
        detail: `${day}: ${before.title} (${fmtBits(before.bits)}) -> ${next.title} (${fmtBits(next.bits)}); ${entries} entries in; reason: ${reason}`,
      },
    });
    return { day, changed: "prize" as const, from: before, to: { kind: next.kind, title: next.title, bits: next.bits } };
  });
}

/** Optional photo for a prize (slab, sealed or a nicer shot). `data` is base64; JPEG, PNG or WebP up to 3 MB. */
export async function setPrizePhoto(db: PrismaClient, input: { id?: unknown; data?: unknown; type?: unknown; clear?: unknown }) {
  const id = typeof input.id === "string" ? input.id : "";
  const p = await db.siteGiveawayPrize.findUnique({ where: { id } });
  if (!p || p.removedAt) throw new PrizeError("That prize wasn't found.", 404);
  if (input.clear === true) {
    const copy = p.copyId ? await db.siteCopy.findUnique({ where: { id: p.copyId } }) : null;
    const image = copy ? cardImage(copy) : null;
    await db.siteGiveawayPrize.update({ where: { id }, data: { photo: null, photoType: null, image } });
    await syncOpenRoundImage(db, p, image);
    return { ok: true };
  }
  const type = String(input.type ?? "").toLowerCase();
  if (!PHOTO_TYPES.has(type)) throw new PrizeError("Upload a JPEG, PNG or WebP photo.", 400);
  const buf = Buffer.from(String(input.data ?? ""), "base64");
  if (!buf.length || buf.length > PHOTO_MAX_BYTES) throw new PrizeError("Photos can be up to 3 MB.", 400);
  if (!sniffOk(buf, type)) throw new PrizeError("That file isn't a valid image.", 400);
  const v = p.photoV + 1;
  await db.siteGiveawayPrize.update({ where: { id }, data: { photo: buf, photoType: type, photoV: v, image: photoUrl({ id, photoV: v }) } });
  // Dec 17 2026: the open drawing shows the new picture too (it used to keep the one it opened with). Settled drawings don't change.
  await syncOpenRoundImage(db, p, photoUrl({ id, photoV: v }));
  return { ok: true, image: photoUrl({ id, photoV: v }) };
}

async function syncOpenRoundImage(db: PrismaClient, p: { id: string; usedDay: string | null }, image: string | null) {
  if (!p.usedDay) return;
  await db.cardbitGiveawayRound.updateMany({ where: { shop: SITE_SHOP, day: p.usedDay, prizeId: p.id, closedAt: null }, data: { prizeImage: image } });
}

export async function prizePhoto(db: PrismaClient, id: string) {
  return db.siteGiveawayPrize.findUnique({ where: { id }, select: { photo: true, photoType: true, photoV: true } });
}

// ---------- Picking and awarding ----------

/**
 * Freeze a drawing's prize: pinned to the day, else the next Up Next prize, else 10,000 Cardbits. Caller holds the
 * giveaway desk lock. Never changes a round that already has a prize.
 */
export async function assignRoundPrize(tx: Tx, day: string) {
  const round = await tx.cardbitGiveawayRound.findUnique({ where: { shop_day: { shop: SITE_SHOP, day } } });
  if (!round || round.prizeKind) return round;
  const open = day < rotatingFrom() ? [] : await tx.siteGiveawayPrize.findMany({
    where: { usedDay: null, removedAt: null, OR: [{ pinnedDay: day }, { pinnedDay: null }, { pinnedDay: { lt: day } }] },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  const ordered = [...open.filter((p) => p.pinnedDay === day), ...open.filter((p) => p.pinnedDay !== day)];
  for (const p of ordered) {
    let valueBits: number | null = p.bits ?? null;
    let copyId: string | null = null, image = p.image;
    if (p.kind === "card") {
      const copy = p.copyId ? await tx.siteCopy.findUnique({ where: { id: p.copyId } }) : null;
      if (!copy || copy.status !== PRIZE_STATUS || copy.ownerId) continue; // removed by hand in Inventory: skip it
      valueBits = (await copyValues(tx, [copy]))[0];
      if (valueBits == null || valueBits <= 0 || valueBits > MAX_PRIZE_BITS) continue;
      copyId = copy.id; image = frozenPicture(p, copy);
    }
    await tx.siteGiveawayPrize.update({ where: { id: p.id }, data: { usedDay: day } });
    return tx.cardbitGiveawayRound.update({
      where: { shop_day: { shop: SITE_SHOP, day } },
      data: { prizeId: p.id, prizeKind: p.kind === "card" ? "card" : "bits", prizeTitle: p.title, prizeImage: image, prizeBits: valueBits ?? PRIZE, prizeCopyId: copyId },
    });
  }
  return tx.cardbitGiveawayRound.update({
    where: { shop_day: { shop: SITE_SHOP, day } },
    data: { prizeKind: "bits", prizeTitle: bitsTitle(PRIZE), prizeBits: PRIZE },
  });
}

/** Open today's round (if entries are on) and freeze its prize. Cheap when already done; safe to call often. */
export async function ensureSitePrize(db: PrismaClient, now = new Date()) {
  const cfg = await db.cardbitGiveawayConfig.findUnique({ where: { shop: SITE_SHOP }, select: { enabled: true } });
  if (!cfg?.enabled) return null;
  const { day } = drawWindow(now);
  const have = await db.cardbitGiveawayRound.findUnique({ where: { shop_day: { shop: SITE_SHOP, day } }, select: { prizeKind: true } });
  if (have?.prizeKind) return day;
  await db.$transaction(async (tx) => {
    await lockDesk(tx, SITE_SHOP);
    await activeRound(tx, now, SITE_SHOP);
    await assignRoundPrize(tx, day);
  });
  return day;
}

/** Winners of daily drawings in the 30 days before `day` (Official Rules B: one Daily Giveaway win per 30 days). */
export async function recentWinners(tx: Db, day: string) {
  const rows = await tx.cardbitGiveawayRound.findMany({
    where: { shop: SITE_SHOP, closedAt: { not: null }, winnerId: { not: null }, day: { gte: dayOffset(day, -WIN_COOLDOWN_DAYS), lt: day } },
    select: { winnerId: true },
  });
  return new Set(rows.map((r) => r.winnerId!));
}

/**
 * Pay a settled drawing, inside the settle transaction (desk lock held). Cardbits prizes credit the wallet with the
 * same ledger key as before; a card moves into the winner's Vault. If the card can't be moved (lost or damaged before
 * the drawing), the winner gets its ARV in Cardbits (Official Rules B: substitute of equal or greater value).
 * With no winner, a card prize goes back to Up Next.
 */
export async function awardRoundPrize(tx: Tx, day: string, winnerId: string | null, proof: string) {
  const round = await tx.cardbitGiveawayRound.findUniqueOrThrow({ where: { shop_day: { shop: SITE_SHOP, day } } });
  const kind = round.prizeKind ?? "bits";
  if (!winnerId) {
    if (round.prizeId && kind === "card") await tx.siteGiveawayPrize.updateMany({ where: { id: round.prizeId, usedDay: day }, data: { usedDay: null, pinnedDay: null } });
    return null;
  }
  const bits = round.prizeBits ?? PRIZE;
  const credit = (note: string) =>
    applyLedger(tx, { customerId: winnerId, delta: bits, kind: "REWARD", idempotencyKey: "giveaway:" + day, ref: "giveaway:" + day, note: note + " " + day + " (" + proof + ")" });
  const bell = (title: string, body: string, href: string) => addNotice(tx, winnerId, { kind: "giveaway", title, body, href, dedupeKey: "giveaway-win:" + day });
  if (kind !== "card" || !round.prizeCopyId) {
    await credit("Daily Giveaway Prize");
    await bell(`You Won the Daily Giveaway: ${fmtBits(bits)}`, `Your ${day} prize was added to your balance.`, "/account");
    return { kind: "bits" as const, bits };
  }
  const copy = await tx.siteCopy.findUnique({ where: { id: round.prizeCopyId } });
  const moved = copy
    ? await tx.siteCopy.updateMany({
        where: { id: copy.id, status: PRIZE_STATUS, ownerId: null },
        data: { status: "VAULTED", ownerId: winnerId, packId: null, restockId: null, orderId: "giveaway:" + day, pulledTier: tierFor(bits, tierRules(null)) ?? "Unpriced", acquiredVia: "giveaway" },
      })
    : { count: 0 };
  if (!moved.count) {
    await credit("Daily Giveaway Prize (Cardbits in place of " + (round.prizeTitle ?? "the card") + ")");
    await bell(`You Won the Daily Giveaway: ${fmtBits(bits)}`, `The ${day} prize card couldn't be delivered, so its full value was added to your balance.`, "/account");
    return { kind: "bits" as const, bits, substitute: true };
  }
  await tx.siteCopyEvent.create({ data: { copyId: copy!.id, fromStatus: PRIZE_STATUS, toStatus: "VAULTED", actor: `customer:${winnerId}`, reason: `daily giveaway ${day}` } });
  await bell(`You Won the Daily Giveaway: ${round.prizeTitle ?? "a Card"}`, "It's in your Vault. Giveaway prizes ship free.", "/vault");
  return { kind: "card" as const, copyId: copy!.id, bits };
}

// ---------- Views ----------

// item (Dec 17 2026): card | slab | sealed for a card prize, so the window frames a slab or a box correctly.
export type PublicPrize = { kind: "card" | "bits"; item?: PrizeItem; title: string; subtitle: string | null; image: string | null; bits: number | null };

/** What a drawing is for, for customers (no dollar value: the site shows values only in the Vault total). */
export async function roundPrize(db: Db, day: string): Promise<PublicPrize> {
  const r = await db.cardbitGiveawayRound.findUnique({ where: { shop_day: { shop: SITE_SHOP, day } } });
  if (!r?.prizeKind) return { kind: "bits", title: bitsTitle(PRIZE), subtitle: null, image: null, bits: PRIZE };
  const [p, copy] = await Promise.all([
    r.prizeId ? db.siteGiveawayPrize.findUnique({ where: { id: r.prizeId }, select: { subtitle: true } }) : null,
    r.prizeKind === "card" && r.prizeCopyId ? db.siteCopy.findUnique({ where: { id: r.prizeCopyId }, select: { kind: true } }) : null,
  ]);
  return r.prizeKind === "card"
    ? { kind: "card", item: itemOf(copy?.kind), title: r.prizeTitle ?? "Mystery Card", subtitle: p?.subtitle ?? null, image: r.prizeImage, bits: r.prizeBits ?? null } // bits = the card's Cardbit value frozen when the round opened (Trevor, Dec 8 2026: show it)
    : { kind: "bits", title: r.prizeTitle ?? bitsTitle(r.prizeBits ?? PRIZE), subtitle: null, image: null, bits: r.prizeBits ?? PRIZE };
}

/** Prize titles for past drawings (winners list). */
export async function prizeTitles(db: Db, days: string[]) {
  if (!days.length) return new Map<string, { title: string; kind: string; image: string | null }>();
  const rows = await db.cardbitGiveawayRound.findMany({ where: { shop: SITE_SHOP, day: { in: days } }, select: { day: true, prizeKind: true, prizeTitle: true, prizeImage: true, prizeBits: true } });
  return new Map(rows.map((r) => [r.day, { title: r.prizeTitle ?? bitsTitle(r.prizeBits ?? PRIZE), kind: r.prizeKind ?? "bits", image: r.prizeKind === "card" ? r.prizeImage : null }]));
}

/**
 * Official Rules Prize Schedule: each drawing's prize and ARV (US$), from 30 days back through the open drawing,
 * plus prizes already pinned to later days. Public, no sign-in, so mail-in entrants see it too.
 */
export async function prizeSchedule(db: PrismaClient, now = new Date()) {
  const { day } = drawWindow(now);
  const [rounds, pinned] = await Promise.all([
    db.cardbitGiveawayRound.findMany({
      where: { shop: SITE_SHOP, day: { gte: dayOffset(day, -30), lte: day }, prizeKind: { not: null } },
      orderBy: { day: "desc" },
      select: { day: true, prizeKind: true, prizeTitle: true, prizeBits: true, prizeId: true },
    }),
    db.siteGiveawayPrize.findMany({ where: { usedDay: null, removedAt: null, pinnedDay: { gt: day } }, orderBy: { pinnedDay: "asc" } }),
  ]);
  const subs = await db.siteGiveawayPrize.findMany({ where: { id: { in: rounds.map((r) => r.prizeId).filter((x): x is string => !!x) } }, select: { id: true, subtitle: true } });
  const sub = new Map(subs.map((s) => [s.id, s.subtitle]));
  const pinnedVals = await pinnedValues(db, pinned);
  return {
    today: day,
    rows: [
      ...pinned.map((p, i) => ({ day: p.pinnedDay!, title: p.title, subtitle: p.subtitle, arvCents: pinnedVals[i], status: "upcoming" as const })),
      ...rounds.map((r) => ({ day: r.day, title: r.prizeTitle ?? bitsTitle(r.prizeBits ?? PRIZE), subtitle: r.prizeId ? sub.get(r.prizeId) ?? null : null, arvCents: r.prizeBits ?? PRIZE, status: r.day === day ? ("open" as const) : ("drawn" as const) })),
    ].sort((a, b) => b.day.localeCompare(a.day)),
  };
}

async function pinnedValues(db: Db, prizes: { kind: string; bits: number | null; copyId: string | null }[]) {
  const ids = prizes.map((p) => p.copyId).filter((x): x is string => !!x);
  const copies = ids.length ? await db.siteCopy.findMany({ where: { id: { in: ids } } }) : [];
  const vals = await copyValues(db, copies);
  const byId = new Map(copies.map((c, i) => [c.id, vals[i]]));
  return prizes.map((p) => (p.kind === "card" ? (p.copyId ? byId.get(p.copyId) ?? null : null) : p.bits));
}

/** Card Broker Giveaways -> Prizes desk: Up Next (with values), the next 21 days, and the last 30 drawings. */
export async function prizeDesk(db: PrismaClient, now = new Date()) {
  const { day } = drawWindow(now);
  const [open, rounds] = await Promise.all([
    db.siteGiveawayPrize.findMany({ where: { usedDay: null, removedAt: null }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], omit: { photo: true } }),
    db.cardbitGiveawayRound.findMany({ where: { shop: SITE_SHOP, day: { gte: dayOffset(day, -30) } }, orderBy: { day: "desc" } }),
  ]);
  const vals = await pinnedValues(db, open);
  const copies = await db.siteCopy.findMany({ where: { id: { in: open.map((p) => p.copyId).filter((x): x is string => !!x) } }, select: { id: true, slot: true, pocket: true, status: true, kind: true } });
  const where = new Map(copies.map((c) => [c.id, c]));
  const upNext = open.map((p, i) => ({
    id: p.id, kind: p.kind, title: p.title, subtitle: p.subtitle, image: p.image, theme: p.theme, pinnedDay: p.pinnedDay, position: p.position,
    valueBits: vals[i], hasPhoto: p.photoV > 0 && p.image?.startsWith("/media/giveaway/") === true, copyId: p.copyId,
    item: p.kind === "card" ? itemOf(p.copyId ? where.get(p.copyId)?.kind : null) : null,
    slot: p.copyId ? where.get(p.copyId)?.slot ?? null : null, copyStatus: p.copyId ? where.get(p.copyId)?.status ?? null : null,
  }));
  // Expected calendar: the open drawing as frozen, then pinned prizes on their day and Up Next in order on the rest.
  const byDay = new Map(rounds.map((r) => [r.day, r]));
  const loose = upNext.filter((p) => !p.pinnedDay || p.pinnedDay <= day);
  const calendar: { day: string; title: string; kind: string; source: "drawing" | "pinned" | "up-next" | "fallback"; theme: string | null; prizeId: string | null; valueBits: number | null }[] = [];
  let li = 0;
  for (let i = 0; i < 21; i++) {
    const d = dayOffset(day, i);
    const r = byDay.get(d);
    if (r?.prizeKind) { calendar.push({ day: d, title: r.prizeTitle ?? bitsTitle(PRIZE), kind: r.prizeKind, source: "drawing", theme: null, prizeId: r.prizeId, valueBits: r.prizeBits }); continue; }
    const pin = upNext.find((p) => p.pinnedDay === d);
    if (pin) { calendar.push({ day: d, title: pin.title, kind: pin.kind, source: "pinned", theme: pin.theme, prizeId: pin.id, valueBits: pin.valueBits }); continue; }
    const next = loose[li++];
    calendar.push(next
      ? { day: d, title: next.title, kind: next.kind, source: "up-next", theme: next.theme, prizeId: next.id, valueBits: next.valueBits }
      : { day: d, title: bitsTitle(PRIZE), kind: "bits", source: "fallback", theme: null, prizeId: null, valueBits: PRIZE });
  }
  const past = rounds.filter((r) => r.day < day || r.closedAt);
  const winners = past.map((r) => r.winnerId).filter((x): x is string => !!x);
  const [people, ships] = await Promise.all([
    winners.length ? db.siteCustomer.findMany({ where: { id: { in: winners } }, select: { id: true, email: true, username: true } }) : [],
    pastShipStatus(db, past.map((r) => r.prizeCopyId).filter((x): x is string => !!x)),
  ]);
  const who = new Map(people.map((p) => [p.id, p]));
  // Tonight's open drawing, for Change Tonight's Prize (Dec 17 2026).
  const openRound = byDay.get(day);
  const openPrizeRow = openRound?.prizeId ? await db.siteGiveawayPrize.findUnique({ where: { id: openRound.prizeId }, select: { id: true, subtitle: true, photoV: true, image: true, theme: true } }) : null;
  const tonight = openRound?.prizeKind && !openRound.closedAt
    ? {
        day,
        prizeId: openRound.prizeId,
        kind: openRound.prizeKind,
        title: openRound.prizeTitle ?? bitsTitle(openRound.prizeBits ?? PRIZE),
        subtitle: openPrizeRow?.subtitle ?? null,
        image: openRound.prizeImage,
        item: openRound.prizeKind === "card" && openRound.prizeCopyId ? itemOf((await db.siteCopy.findUnique({ where: { id: openRound.prizeCopyId }, select: { kind: true } }))?.kind) : null,
        valueBits: openRound.prizeBits ?? PRIZE,
        hasPhoto: !!openPrizeRow && openPrizeRow.photoV > 0 && openPrizeRow.image?.startsWith("/media/giveaway/") === true,
        entries: (await db.cardbitGiveawayEvent.aggregate({ where: { shop: SITE_SHOP, day, voided: false }, _sum: { entries: true } }))._sum.entries ?? 0,
        people: (await db.cardbitGiveawayEvent.groupBy({ by: ["customerId"], where: { shop: SITE_SHOP, day, voided: false, entries: { gt: 0 } } })).length,
        closesAt: openRound.closesAt.toISOString(),
      }
    : null;
  return {
    today: day,
    maxPrizeBits: MAX_PRIZE_BITS,
    open: tonight,
    upNext,
    calendar,
    past: past.map((r) => ({
      day: r.day, title: r.prizeTitle ?? bitsTitle(r.prizeBits ?? PRIZE), kind: r.prizeKind ?? "bits", valueBits: r.prizeBits ?? PRIZE,
      closed: !!r.closedAt, winner: r.winnerId ? { id: r.winnerId, email: who.get(r.winnerId)?.email ?? null, username: who.get(r.winnerId)?.username ?? null } : null,
      copyStatus: r.prizeCopyId ? ships.get(r.prizeCopyId) ?? null : null,
    })),
  };
}

async function pastShipStatus(db: PrismaClient, copyIds: string[]) {
  if (!copyIds.length) return new Map<string, string>();
  const rows = await db.siteCopy.findMany({ where: { id: { in: copyIds } }, select: { id: true, status: true, ownerId: true } });
  return new Map(rows.map((r) => [r.id, r.status]));
}

// ---------- helpers ----------

function parseDay(v: unknown) {
  const s = String(v ?? "");
  if (!DAY.test(s) || Number.isNaN(Date.parse(s + "T12:00:00Z"))) throw new PrizeError("Pick a day as YYYY-MM-DD.", 400);
  const today = drawWindow(new Date()).day;
  if (s <= today) throw new PrizeError("Pin prizes to a day after the drawing that's open now.", 400);
  return s;
}

async function assertPinFree(tx: Tx, day: string, exceptId: string | null) {
  const other = await tx.siteGiveawayPrize.findFirst({ where: { pinnedDay: day, usedDay: null, removedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  if (other) throw new PrizeError(`${other.title} is already pinned to ${day}. Unpin it first.`);
}

function cleanText(v: unknown, max: number) {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
  return s || null;
}

function sniffOk(b: Buffer, type: string) {
  if (type === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8;
  if (type === "image/png") return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP";
}

/**
 * Winner emails for settled cardbit.com drawings (transactional, every winner, mail-in entrants included). Run after
 * settling, outside its transaction. The outbox dedupes per day, and notifiedAt stops later passes. Only rounds picked
 * by the rotating-prize code (prizeKind set) are emailed, so drawings settled before it shipped never get a late email.
 */
export async function notifySiteWinners(db: PrismaClient, send: (to: string, data: { day: string; kind: "card" | "bits"; title: string; image?: string | null; bits?: number | null; substitute?: boolean }, key: string) => Promise<unknown>) {
  const rounds = await db.cardbitGiveawayRound.findMany({ where: { shop: SITE_SHOP, closedAt: { not: null }, winnerId: { not: null }, notifiedAt: null, prizeKind: { not: null } }, orderBy: { day: "asc" }, take: 10 });
  let n = 0;
  for (const r of rounds) {
    const c = await db.siteCustomer.findUnique({ where: { id: r.winnerId! }, select: { email: true } });
    const copy = r.prizeCopyId ? await db.siteCopy.findUnique({ where: { id: r.prizeCopyId }, select: { ownerId: true, acquiredVia: true, orderId: true } }) : null;
    const delivered = !!copy && copy.ownerId === r.winnerId && copy.orderId === "giveaway:" + r.day;
    const card = r.prizeKind === "card";
    if (c?.email) {
      try {
        await send(c.email, { day: r.day, kind: card ? "card" : "bits", title: r.prizeTitle ?? bitsTitle(r.prizeBits ?? PRIZE), image: card ? r.prizeImage : null, bits: r.prizeBits ?? PRIZE, substitute: card && !delivered }, "giveaway-won:" + r.day);
        n++;
      } catch (e) {
        console.error("[giveaway] winner email not sent for " + r.day, e instanceof Error ? e.message : e); // the bell notice still shows
      }
    }
    await db.cardbitGiveawayRound.update({ where: { shop_day: { shop: SITE_SHOP, day: r.day } }, data: { notifiedAt: new Date() } });
  }
  return n;
}

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const longDay = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "long", day: "numeric", year: "numeric" });

/** Official Rules B4 effective date words and the B4a Prize Schedule table. */
export async function prizeScheduleHtml(db: PrismaClient, now = new Date()) {
  const from = rotatingFrom();
  const effective = `8:00 PM CT on ${longDay(dayOffset(from, -1))} (the ${longDay(from)} drawing)`;
  const s = await prizeSchedule(db, now).catch(() => ({ today: "", rows: [] as Awaited<ReturnType<typeof prizeSchedule>>["rows"] }));
  const rows = s.rows.map((r) => `<tr><td>${esc(longDay(r.day))}</td><td>${esc(r.title)}${r.subtitle ? `<br><small>${esc(r.subtitle)}</small>` : ""}</td><td>${r.arvCents == null ? "Set when entries open" : "$" + (r.arvCents / 100).toFixed(2)}</td><td>${r.status === "open" ? "Entries open now" : r.status === "upcoming" ? "Upcoming" : "Drawn"}</td></tr>`).join("");
  const table = rows
    ? `<table><thead><tr><th>Drawing (8 PM CT)</th><th>Prize</th><th>ARV</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>`
    : `<p>No rotating prizes are scheduled yet. Until one is set, each drawing's prize is 10,000 Cardbits (ARV $100.00).</p>`;
  return {
    effective,
    schedule: `<p>This schedule updates automatically. It lists the prize for the Entry Period open now, prizes already set for later drawings, and the last 30 days of drawings. A later drawing not listed here gets its prize when its Entry Period opens.</p>${table}`,
  };
}
