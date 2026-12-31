// Stock desk operations shared by /staff/stock (site staff) and /internal/site-stock (Card Broker).
import type { Prisma, PrismaClient, SiteCopy } from "@prisma/client";
import { SLAB_FIRST_SLOT, SLAB_LAST_SLOT, SLABS_PER_ROW, isSlabSlot, slabAddress } from "./slab-shelf";
import { shelfRooms, slabRooms } from "./shelf-room.server";
import { CARD_LAYOUT, POCKETS_PER_SLOT, ROWS_PER_BOX, SITE_FIRST_SLOT, SLOTS_PER_ROW, faceKey, legacyPrintingKey, lookKey, priceKey, printingKey, shelfAddress, shelfLabel } from "./stock.server";
import { RestockError, addType, applyRestock, capBreak, copyCap, ensureBaseline, fillTargets, hasCaps, inRange, isPrizePool, lockPack, retailOf, ruleBreak, stageRestock, typeCounts } from "./restock.server";
import { cardImage } from "./card-image";
import { packNeedsNow, packScore } from "./listing-guide.server";
import { advisoryLock } from "./lock-wait.server";

export const STOCK_STATUSES = ["DRAFT", "FOR_SALE", "POOLED", "VAULTED", "SHIP_LOCKED", "SHIPPED", "REMOVED", "PRIZE"] as const; // PRIZE = held for a Daily Giveaway

export class DeskError extends Error {}

const bits = (v: unknown, label: string) => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[, ]/g, ""));
  if (!Number.isSafeInteger(n) || n <= 0 || n > 10_000_000) throw new DeskError(`${label} must be a whole number of Cardbits.`);
  return n;
};

/** Price for one printing in one condition. null = no current price/offer (single not sold / no buyback). */
export async function setPrice(db: PrismaClient, actor: string, printingKey: string, condition: string, retail: unknown, buyback: unknown) {
  if (!printingKey || printingKey.length > 500) throw new DeskError("Missing printing.");
  if (!condition || condition.length > 60) throw new DeskError("Missing condition.");
  const retailBits = bits(retail, "Price");
  const buybackBits = bits(buyback, "Buyback");
  if (retailBits != null && buybackBits != null && buybackBits > retailBits) throw new DeskError("Buyback can't be higher than the price.");
  const key = priceKey(printingKey, condition);
  const copies = await db.siteCopy.findMany({ where: { printingKey }, select: { condition: true }, distinct: ["condition"] });
  if (!copies.some((c) => priceKey(printingKey, c.condition) === key)) throw new DeskError("No copies of that printing in that condition.");
  return db.sitePrice.upsert({
    where: { printingKey: key },
    create: { printingKey: key, retailBits, buybackBits, source: actor },
    update: { retailBits, buybackBits, source: actor },
  });
}

/**
 * Pools fill only from Draft (Trevor, Nov 24) and change only through published restocks (Trevor, Nov 25):
 * "pool" stages DRAFT or Active (FOR_SALE) copies to add to the pack's next restock; "unpool" stages POOLED copies to come out.
 * Nothing changes in a live pool until staff publish the restock (restock.server.ts).
 */
export async function movePool(db: PrismaClient, actor: string, copyIds: string[], packId: string | null) {
  try {
    if (packId) return await stageRestock(db, actor, packId, copyIds, "add");
    const ids = [...new Set((Array.isArray(copyIds) ? copyIds : []).filter((x) => typeof x === "string" && x.length <= 60))].slice(0, 500);
    if (!ids.length) throw new DeskError("Select cards first.");
    const rows = await db.siteCopy.findMany({ where: { id: { in: ids }, status: "POOLED", packId: { not: null } }, select: { id: true, packId: true } });
    let staged = 0;
    for (const pack of new Set(rows.map((r) => r.packId!))) {
      staged += (await stageRestock(db, actor, pack, rows.filter((r) => r.packId === pack).map((r) => r.id), "remove")).staged;
    }
    return { staged, moved: staged, skipped: ids.length - staged };
  } catch (e) {
    if (e instanceof RestockError) throw new DeskError(e.message);
    throw e;
  }
}

/** Make Draft copies Active (FOR_SALE singles), or take unsold Active copies back to Draft. */
export async function setListing(db: PrismaClient, actor: string, copyIds: string[], active: boolean) {
  // Sealed (Dec 6 2026) is sold through Mystery Boxes only. Graded slabs can be sold on their own (Trevor, Dec 31 2026: "You
  // can put excess slabs in the card shop") once their picture is finished; the shop hides one without it.
  if (active && (await db.siteCopy.count({ where: { id: { in: idList(copyIds) }, kind: "sealed" } })))
    throw new DeskError("Sealed product goes in Mystery Boxes, not the Trade Market. Unselect it and try again.");
  if (active && (await db.siteCopy.count({ where: { id: { in: idList(copyIds) }, kind: "slab", videoReadyAt: null } })))
    throw new DeskError("A slab needs its finished picture before it can go on sale. Unselect it and try again.");
  return moveCopies(db, actor, copyIds, active ? "DRAFT" : "FOR_SALE", active ? "FOR_SALE" : "DRAFT", null, active ? "made active" : "moved to drafts");
}

async function moveCopies(db: PrismaClient, actor: string, copyIds: string[], from: string, to: string, packId: string | null, reason: string) {
  const ids = [...new Set((Array.isArray(copyIds) ? copyIds : []).filter((x) => typeof x === "string" && x.length <= 60))].slice(0, 500);
  if (!ids.length) throw new DeskError("Select cards first.");
  return db.$transaction(async (tx) => {
    // Copies staged in a restock are locked to it until they're unstaged or published.
    const rows = await tx.siteCopy.findMany({ where: { id: { in: ids }, status: from, ownerId: null, restockId: null }, select: { id: true } });
    let moved = 0;
    for (const r of rows) {
      const n = await tx.siteCopy.updateMany({ where: { id: r.id, status: from, ownerId: null, restockId: null }, data: { status: to, packId, autoRestock: false } });
      if (!n.count) continue;
      moved++;
      await tx.siteCopyEvent.create({ data: { copyId: r.id, fromStatus: from, toStatus: to, actor, reason } });
    }
    return { moved, skipped: ids.length - moved };
  });
}

const SITE_LAST_SLOT = 99_999;
const idList = (copyIds: unknown) =>
  [...new Set((Array.isArray(copyIds) ? copyIds : []).filter((x): x is string => typeof x === "string" && x.length <= 60))].slice(0, 500);

/** Why a copy can't be deleted from stock, or null when it can (Trevor, Nov 25: delete inventory from the Inventory tab). */
function cantDelete(c: { status: string; ownerId: string | null; restockId: string | null; orderId: string | null; packId: string | null }) {
  if (c.status === "REMOVED") return "already deleted";
  if (c.restockId) return "staged for a restock (unstage it first)";
  if (c.status === "POOLED" || c.packId) return "in a pack pool (stage it to leave the pool and publish first)";
  if (c.status === "VAULTED" || c.ownerId) return "in a customer's vault";
  if (c.status === "SHIP_LOCKED") return "locked for a shipment";
  if (c.status === "SHIPPED") return "already shipped";
  if (c.orderId) return "on an order";
  if (c.status !== "DRAFT" && c.status !== "FOR_SALE") return "not in Drafts or Active";
  return null;
}

/**
 * Deletes unsold Draft/Active copies: they become REMOVED (kept for the record, hidden from All), leave their pocket so
 * the slot can be reused, and each gets a SiteCopyEvent with who and why. Pooled, staged, vaulted, shipping and sold
 * copies are never touched and come back in `blocked` with the reason.
 */
export async function removeCopies(db: PrismaClient, actor: string, copyIds: unknown, reason: unknown) {
  const ids = idList(copyIds);
  if (!ids.length) throw new DeskError("Select cards first.");
  const why = String(reason ?? "").trim().slice(0, 200) || "no reason given";
  return db.$transaction(async (tx) => {
    const rows = await tx.siteCopy.findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true, status: true, ownerId: true, restockId: true, orderId: true, packId: true, slot: true, pocket: true },
    });
    const blocked: { id: string; title: string; reason: string }[] = [];
    let removed = 0;
    for (const c of rows) {
      const no = cantDelete(c);
      if (no) {
        blocked.push({ id: c.id, title: c.title, reason: no });
        continue;
      }
      // Guarded again in the update, so a copy sold or pooled a moment ago is left alone.
      const n = await tx.siteCopy.updateMany({
        where: { id: c.id, status: c.status, ownerId: null, restockId: null, orderId: null, packId: null },
        data: { status: "REMOVED", slot: null, pocket: null, autoRestock: false },
      });
      if (!n.count) {
        blocked.push({ id: c.id, title: c.title, reason: "changed while deleting; refresh and try again" });
        continue;
      }
      removed++;
      const was = c.slot != null ? ` (was slot ${c.slot}${c.pocket ? ` pocket ${c.pocket}` : ""})` : "";
      await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: c.status, toStatus: "REMOVED", actor, reason: `deleted: ${why}${was}` } });
    }
    const missing = ids.length - rows.length;
    return { removed, blocked, missing, skipped: blocked.length + missing };
  });
}

/**
 * Moves one copy to a chosen slot (and pocket, or the first free one). Same rules as receiving: slots 10001 and up,
 * 20 pockets, and a slot holds one copy of a printing and one card per name, so lookalikes never share a slot.
 */
/**
 * Fix a copy listed under the wrong TCGplayer product (Trevor, Nov 25 2026: regular Nidorina 101 and Flutter Mane 097
 * copies were listed as their Pokémon Center Exclusive lookalikes). Card Broker sends the right catalog product; it must
 * be the same set, number, finish and language, so the copy stays the same physical card in the same slot. Only unsold
 * Draft or Active copies outside any pool or restock. The copy takes the new product's price key (Card Broker's next
 * price sync, or the price sent here, sets its price). Logged.
 */
export async function relinkCopy(
  db: PrismaClient,
  actor: string,
  copyId: unknown,
  product: Record<string, unknown> | null | undefined,
) {
  const id = typeof copyId === "string" && copyId.length <= 60 ? copyId : "";
  if (!id) throw new DeskError("Choose a card first.");
  const next = productOf(product);
  return db.$transaction(async (tx) => {
    await advisoryLock(tx, "cardbit-site-shelf");
    const c = await tx.siteCopy.findUnique({ where: { id } });
    if (!c) throw new DeskError("That card isn't in cardbit.com stock.");
    if (!["DRAFT", "FOR_SALE"].includes(c.status) || c.ownerId || c.orderId || c.packId || c.restockId)
      throw new DeskError("Only unsold Draft or Active cards outside pack pools and restocks can be switched. Unpool it first.");
    return switchProduct(tx, actor, c, next, null);
  });
}

type Product = ReturnType<typeof productOf>;

/** The catalog product Card Broker sends for a relink, checked. */
function productOf(product: Record<string, unknown> | null | undefined) {
  const p = product ?? {};
  const text = (k: string, max: number) => {
    const v = p[k];
    if (typeof v !== "string" || !v.trim() || v.length > max) throw new DeskError(`Missing ${k}.`);
    return v.trim();
  };
  const tcgplayerId = p.tcgplayerId;
  if (!Number.isSafeInteger(tcgplayerId) || (tcgplayerId as number) < 1) throw new DeskError("Choose the TCGplayer product.");
  const image = p.image == null || p.image === "" ? null : p.image;
  if (image !== null && (typeof image !== "string" || !/^https:\/\//.test(image) || image.length > 2000)) throw new DeskError("Image must be an https URL.");
  return {
    game: text("game", 40), setName: text("setName", 350), number: p.number === "" && p.game === "pokemon-japan" ? "" : text("number", 60), finish: text("finish", 80), language: text("language", 60),
    name: text("name", 350), title: text("title", 500), tcgplayerId: tcgplayerId as number, image: cardImage({ image: image as string | null, tcgplayerId: tcgplayerId as number }),
  };
}

/**
 * Switch one copy to another product (same set, number, finish and language) and/or another condition. Caller holds
 * the shelf lock and has checked the copy may change. Logged.
 */
async function switchProduct(tx: Prisma.TransactionClient, actor: string, c: SiteCopy, next: Product | null, condition: string | null) {
  const target = next ?? { tcgplayerId: c.tcgplayerId, name: c.name, title: c.title, image: c.image, setName: c.setName, number: c.number, finish: c.finish, language: c.language, game: c.game };
  const newCondition = condition && condition !== c.condition ? condition : c.condition;
  if (next && (lookKey(c) !== lookKey(next) || legacyPrintingKey(c) !== legacyPrintingKey(next)))
    throw new DeskError("The new product must be the same set, number, finish and language as the card on the shelf.");
  const sameProduct = c.tcgplayerId === target.tcgplayerId && c.name === target.name;
  if (sameProduct && newCondition === c.condition) return { id: c.id, switched: false, printingKey: c.printingKey, condition: c.condition };
  const face = faceKey(target.name);
  const key = sameProduct ? c.printingKey : printingKey(target as Product);
  await tx.siteCopy.update({
    where: { id: c.id },
    data: sameProduct
      ? { condition: newCondition }
      : { tcgplayerId: target.tcgplayerId, name: target.name, title: target.title, image: target.image, faceKey: face, printingKey: key, condition: newCondition },
  });
  const what = [
    sameProduct ? null : `switched product from TCGplayer ${c.tcgplayerId ?? "none"} "${c.name}" to ${target.tcgplayerId} "${target.name}"`,
    newCondition === c.condition ? null : `condition ${c.condition} to ${newCondition}`,
  ].filter(Boolean).join("; ");
  await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: c.status, toStatus: c.status, actor, reason: what.slice(0, 500) } });
  return { id: c.id, switched: true, printingKey: key, condition: newCondition };
}

/**
 * Fix or delete a card that's already in a pack pool (Trevor, Nov 27 2026: staff listed Pokémon Center stamped cards as
 * regular and need to change or delete them). In one transaction, under the pack's lock (the same lock pack openings
 * take, so a copy can't be pulled mid-fix):
 * 1. the copy leaves the pool as its own published correction version (new pool hash, tiers and EV); any removal
 *    already staged for it is folded in, and other staged restock cards are left alone;
 * 2. then "delete" makes it REMOVED (frees its pocket), "switch" changes its product and/or condition (it stays in
 *    Draft, priced fresh), and "pull" just leaves it in Draft.
 * A copy that's been pulled, vaulted, on an order or locked for shipping is refused. Stored openings never change.
 */
export async function fixPooledCopy(
  db: PrismaClient,
  actor: string,
  input: { copyId: unknown; action: unknown; reason?: unknown; product?: Record<string, unknown> | null; condition?: unknown },
) {
  const id = typeof input.copyId === "string" && input.copyId.length <= 60 ? input.copyId : "";
  if (!id) throw new DeskError("Choose a card first.");
  const action = String(input.action);
  if (!["delete", "switch", "pull"].includes(action)) throw new DeskError("Choose Delete, Change or Take Out.");
  const why = String(input.reason ?? "").trim().slice(0, 200);
  if (!why) throw new DeskError("Say why this card is being changed.");
  const next = action === "switch" && input.product ? productOf(input.product) : null;
  const rawCondition = typeof input.condition === "string" ? input.condition.trim() : "";
  if (rawCondition.length > 60) throw new DeskError("Choose a condition.");
  const condition = action === "switch" && rawCondition ? rawCondition : null;
  if (action === "switch" && !next && !condition) throw new DeskError("Choose the right card or condition.");
  const first = await db.siteCopy.findUnique({ where: { id }, select: { packId: true } });
  if (!first) throw new DeskError("That card isn't in cardbit.com stock.");
  if (!first.packId) throw new DeskError("That card isn't in a pack pool any more. Refresh and use Delete or Change on it there.");
  const packId = first.packId;
  try {
    return await db.$transaction(
      async (tx) => {
        await lockPack(tx, packId);
        await advisoryLock(tx, "cardbit-site-shelf");
        const c = await tx.siteCopy.findUnique({ where: { id } });
        if (!c) throw new DeskError("That card isn't in cardbit.com stock.");
        if (c.ownerId || c.status === "VAULTED") throw new DeskError("That card was pulled and is in a customer's vault, so it can't be changed.");
        if (c.status === "SHIP_LOCKED" || c.status === "SHIPPED") throw new DeskError("That card is locked for a shipment, so it can't be changed.");
        if (c.orderId) throw new DeskError("That card is on an order, so it can't be changed.");
        if (c.status !== "POOLED" || c.packId !== packId) throw new DeskError("That card isn't in a pack pool any more. Refresh and try again.");
        if (c.restockId) {
          // Only a removal staged in this pack's open restock can be folded in.
          const open = await tx.siteRestock.findFirst({ where: { id: c.restockId, packId, status: "STAGED" }, select: { id: true } });
          if (!open) throw new DeskError("That card is staged in another restock. Unstage it first.");
          await tx.siteCopy.update({ where: { id: c.id }, data: { restockId: null } });
          c.restockId = null;
        }
        const pack = (await tx.sitePack.findUnique({ where: { id: packId } }))!;
        const prev = await ensureBaseline(tx, packId, actor);
        // Public note: no staff names or reasons (those go on the card's own log).
        const note = action === "delete" ? "Correction: Card Removed" : "Correction: Card Taken Out To Fix";
        const version = await applyRestock(tx, pack, prev, [c], null, { actor, note, auto: false }, "DRAFT");
        if (!version) throw new DeskError("That card changed while fixing it. Refresh and try again.");
        await tx.siteCopyEvent.create({
          data: { copyId: c.id, fromStatus: "POOLED", toStatus: "DRAFT", actor, reason: `correction v${version.version}: ${action === "delete" ? "delete" : action === "switch" ? "change" : "take out"} (${why})`.slice(0, 500) },
        });
        const out = { packId, version: version.version!, poolHash: version.poolHash!, poolSize: version.poolSize ?? 0, evPct: version.evPct ?? null, deleted: false, switched: false, printingKey: c.printingKey, condition: c.condition };
        const now = (await tx.siteCopy.findUnique({ where: { id } }))!;
        if (action === "delete") {
          const was = now.slot != null ? ` (was slot ${now.slot}${now.pocket ? ` pocket ${now.pocket}` : ""})` : "";
          await tx.siteCopy.update({ where: { id }, data: { status: "REMOVED", slot: null, pocket: null, autoRestock: false } });
          await tx.siteCopyEvent.create({ data: { copyId: id, fromStatus: "DRAFT", toStatus: "REMOVED", actor, reason: `deleted: ${why}${was}`.slice(0, 500) } });
          return { ...out, deleted: true };
        }
        if (action === "switch") {
          const r = await switchProduct(tx, actor, now, next, condition);
          return { ...out, switched: r.switched, printingKey: r.printingKey, condition: r.condition };
        }
        return out;
      },
      { timeout: 20_000 },
    );
  } catch (e) {
    if (e instanceof RestockError) throw new DeskError(e.message);
    throw e;
  }
}

export async function moveToSlot(db: PrismaClient, actor: string, copyId: unknown, slotIn: unknown, pocketIn: unknown) {
  const id = typeof copyId === "string" && copyId.length <= 60 ? copyId : "";
  if (!id) throw new DeskError("Choose a card first.");
  const slot = Number(slotIn);
  const slabRow = isSlabSlot(slot);
  if (!Number.isInteger(slot) || (!slabRow && (slot < SITE_FIRST_SLOT || slot > SITE_LAST_SLOT))) throw new DeskError("Choose a Box, Row and Slot on the cardbit.com shelf.");
  const perSlot = slabRow ? SLABS_PER_ROW : POCKETS_PER_SLOT;
  const wantPocket = pocketIn === null || pocketIn === undefined || pocketIn === "" ? null : Number(pocketIn);
  if (wantPocket !== null && (!Number.isInteger(wantPocket) || wantPocket < 1 || wantPocket > perSlot)) throw new DeskError(`${slabRow ? "Slab" : "Card"} position must be 1 to ${perSlot}, or blank for the first free one.`);
  return db.$transaction(async (tx) => {
    await advisoryLock(tx, "cardbit-site-shelf");
    const c = await tx.siteCopy.findUnique({ where: { id } });
    if (!c) throw new DeskError("That card isn't in cardbit.com stock.");
    if (c.status === "SHIP_LOCKED") throw new DeskError("That card is locked for a shipment. Move it after the shipment is packed or released.");
    if (c.status === "SHIPPED" || c.status === "REMOVED") throw new DeskError("That card isn't on the shelf any more.");
    if (c.kind === "sealed") throw new DeskError("Sealed product isn't filed in a slot.");
    if ((c.kind === "slab") !== slabRow) throw new DeskError(c.kind === "slab" ? "Slabs go on the slab shelf." : "Cards go on the singles shelf, not the slab shelf.");
    const others = await tx.siteCopy.findMany({ where: { slot, id: { not: c.id } }, select: { pocket: true } });
    if (others.length >= perSlot) throw new DeskError(`${shelfLabel(slot)} is full (${perSlot} ${slabRow ? "slabs" : "cards"}).`);
    const taken = new Set(others.map((o) => o.pocket));
    let pocket = wantPocket ?? 1;
    if (wantPocket !== null) {
      if (taken.has(wantPocket)) throw new DeskError(`Card ${wantPocket} in ${shelfLabel(slot)} is taken. Leave it blank to use the first free spot.`);
    } else while (taken.has(pocket)) pocket++;
    if (c.slot === slot && c.pocket === pocket) return { id: c.id, slot, pocket, moved: false };
    await tx.siteCopy.update({ where: { id: c.id }, data: { slot, pocket } });
    const from = c.slot != null ? `slot ${c.slot}${c.pocket ? ` pocket ${c.pocket}` : ""}` : "no slot";
    await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: c.status, toStatus: c.status, actor, reason: `moved from ${from} to slot ${slot} pocket ${pocket}` } });
    return { id: c.id, slot, pocket, moved: true };
  });
}

/**
 * Every row (box + row) that has been filed in, for Card Broker's box map and claiming. `cards` = pockets on record, also
 * counting cards that left; `here`, `last` and `empty` are explained in shelf-room.server.ts.
 */
export async function boxSummary(db: PrismaClient) {
  const rows = await db.$queryRaw<{ r: number; cards: bigint; slots: bigint }[]>`
    SELECT (slot - ${SITE_FIRST_SLOT}) / ${SLOTS_PER_ROW} AS r, sum(n) AS cards, count(*) AS slots
    FROM (SELECT slot, count(*) AS n FROM "SiteCopy" WHERE slot >= ${SITE_FIRST_SLOT} AND slot <= ${SITE_LAST_SLOT} GROUP BY slot) s
    GROUP BY 1 ORDER BY 1`;
  const rooms = await shelfRooms(db, CARD_LAYOUT, SITE_LAST_SLOT);
  return rows.map((x) => {
    const room = rooms.get(Number(x.r));
    return {
      box: Math.floor(Number(x.r) / ROWS_PER_BOX) + 1,
      row: (Number(x.r) % ROWS_PER_BOX) + 1,
      cards: Number(x.cards),
      slotsUsed: Number(x.slots),
      here: room?.here ?? 0,
      last: room?.last ?? 0,
      empty: room?.empty ?? {},
    };
  });
}

/** The same for the slab shelf (Dec 6 2026), where one stored slot is one row of 40 slabs: `empty` lists the row's places. */
export async function slabBoxSummary(db: PrismaClient) {
  const rows = await db.$queryRaw<{ slot: number; n: bigint }[]>`
    SELECT slot, count(*) AS n FROM "SiteCopy" WHERE slot >= ${SLAB_FIRST_SLOT} AND slot <= ${SLAB_LAST_SLOT} GROUP BY slot ORDER BY slot`;
  const rooms = await slabRooms(db);
  return rows.map((x) => {
    const a = slabAddress(Number(x.slot));
    const room = rooms.get(Number(x.slot) - SLAB_FIRST_SLOT);
    return { box: a.box, row: a.row, slabs: Number(x.n), here: room?.here ?? 0, last: room?.last ?? 0, empty: room?.empty[1] ?? [] };
  });
}

export async function savePack(db: PrismaClient, id: string, price: unknown, cardsPerPack: unknown, active: boolean) {
  const priceBits = bits(price, "Pack price");
  const n = Number(cardsPerPack);
  if (!priceBits || !Number.isInteger(n) || n < 1 || n > 20) throw new DeskError("Check the pack price and cards per pack.");
  const pack = await db.sitePack.findUnique({ where: { id } });
  if (!pack) throw new DeskError("Unknown pack.");
  if (pack.kind !== "pack") throw new DeskError("Prize pools (Daily Spins, Spark Shop) aren't sold, so they have no price or On Sale switch.");
  return db.sitePack.update({ where: { id }, data: { priceBits, cardsPerPack: n, active } });
}

/**
 * How many copies of each printing cardbit.com holds, by where they are (Trevor, Dec 11 2026: when staff search a card to
 * list, show how many are Active, in Draft, in pools, in vaults and shipping, plus a total). Raw singles only, demo stock
 * left out, every condition together. `cards` are Card Broker catalog printings, each with the caller's own `key`; a copy
 * matches by its printing key (product id + set/number/finish/language), or the older key when it has no product id.
 * Sold-and-shipped and removed copies aren't stock, so they are not counted. Read-only.
 *
 * Room (Trevor, Dec 11 2026: "calculate the caps, and which pools a card can go into, to create a maximum listing
 * amount"): when the caller sends the card's `condition` and `valueBits` (its Cardbit price in that condition), `room` is
 * how many more copies packs could still take: for every pool that takes it by its Pool Rules (kind, language/era,
 * condition, value range, spin prize cap, and a mix cap it wouldn't break), the per-pool copy cap minus copies of this
 * printing already pooled there (a Daily Spin pool or the Spark Shop counts only while its Auto-Fill is on, and only up to
 * what its Fill Rule for the card's value range still needs); plus SHOP_ROOM for the Card Shop; minus copies already Active or in Draft (they fill that
 * room first). `packs` names the pools with room. A guide for staff only: listing is never blocked.
 */
export const SHOP_ROOM = 2;
export type StockCount = {
  active: number;
  draft: number;
  pools: number;
  vaults: number;
  shipping: number;
  giveaway: number;
  total: number;
  room?: number;
  packs?: string[];
  /** List Score (Trevor, Dec 11 2026): how useful one more copy is to list now, 0–100, and the pool it most likely joins. */
  score?: number;
  likely?: string | null;
};
type Want = { key: string; condition: string | null; value: number | null; card: { game: string; setName: string; number: string; finish: string; language: string; tcgplayerId: number | null } };
export async function stockCounts(db: PrismaClient, cards: unknown, now = new Date()): Promise<Record<string, StockCount>> {
  const list = (Array.isArray(cards) ? cards : []).slice(0, 60);
  const str = (v: unknown, max = 300) => (typeof v === "string" ? v.slice(0, max) : "");
  const wanted = new Map<string, string[]>(); // copy printing key -> caller keys
  const wants: Want[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const c = raw as Record<string, unknown>;
    const key = str(c.key, 100);
    const r = { game: str(c.game), setName: str(c.setName), number: str(c.number), finish: str(c.finish), language: str(c.language) };
    if (!key || !r.game || !r.setName || !r.finish || !r.language) continue;
    const tcg = Number.isSafeInteger(c.tcgplayerId) && (c.tcgplayerId as number) > 0 ? (c.tcgplayerId as number) : null;
    const value = Number.isSafeInteger(c.valueBits) && (c.valueBits as number) > 0 ? (c.valueBits as number) : null;
    wants.push({ key, condition: str(c.condition, 60) || null, value, card: { ...r, tcgplayerId: tcg } });
    for (const pk of new Set([printingKey({ ...r, tcgplayerId: tcg }), legacyPrintingKey(r)])) wanted.set(pk, [...(wanted.get(pk) ?? []), key]);
  }
  const out: Record<string, StockCount> = {};
  for (const keys of wanted.values()) for (const k of keys) out[k] ??= { active: 0, draft: 0, pools: 0, vaults: 0, shipping: 0, giveaway: 0, total: 0 };
  if (!wanted.size) return out;
  const rows = await db.siteCopy.groupBy({
    by: ["printingKey", "status"],
    where: { printingKey: { in: [...wanted.keys()] }, kind: "card", demo: false, status: { in: ["DRAFT", "FOR_SALE", "POOLED", "VAULTED", "SHIP_LOCKED", "PRIZE"] } },
    _count: { _all: true },
  });
  const field: Record<string, keyof StockCount> = { DRAFT: "draft", FOR_SALE: "active", POOLED: "pools", VAULTED: "vaults", SHIP_LOCKED: "shipping", PRIZE: "giveaway" };
  for (const g of rows) {
    const f = field[g.status];
    if (!f) continue;
    // A copy with a product id always has the id in its key, so the older key only ever matches copies without one.
    for (const k of wanted.get(g.printingKey) ?? []) {
      const own = out[k];
      if (!own) continue;
      (own[f] as number) += g._count._all;
      own.total += g._count._all;
    }
  }
  const priced = wants.filter((w) => w.value != null && w.condition);
  if (priced.length) await addRoom(db, priced, out, now);
  return out;
}

/**
 * Copies of one card a pool could still take: 0 when its Pool Rules refuse the card or one more would break a mix cap,
 * else the pool's copy cap minus the copies of that printing it holds. Pure.
 */
export function packRoom(
  pack: Parameters<typeof ruleBreak>[0],
  card: Parameters<typeof ruleBreak>[1] & { era: string | null },
  value: number | null,
  pooledHere: number,
  mix?: { mix: ReturnType<typeof typeCounts>; total: number },
) {
  if (ruleBreak(pack, card, value)) return 0;
  if (mix && hasCaps(pack) && capBreak(pack, addType(mix.mix, card), mix.total + 1, card)) return 0;
  return Math.max(0, copyCap(pack, value) - pooledHere);
}

/** Fills `room` and `packs` on `out` for the cards that came with a condition and value (see stockCounts). */
async function addRoom(db: PrismaClient, wants: Want[], out: Record<string, StockCount>, now: Date) {
  // Pools that take restocks now: packs on sale (not past a limited end), Daily Spin pools and the Spark Shop.
  const packs = (await db.sitePack.findMany({ orderBy: { sortOrder: "asc" } })).filter((p) =>
    p.kind === "pack" ? p.active && !(p.limitedEnds && p.limitedUntil && p.limitedUntil <= now) : p.kind === "spin" || p.kind === "sparks",
  );
  if (!packs.length) return;
  const keyOf = (w: Want) => printingKey(w.card);
  const keys = [...new Set(wants.map(keyOf))];
  const [pooledHere, mixRows] = await Promise.all([
    db.siteCopy.groupBy({ by: ["packId", "printingKey"], where: { status: "POOLED", packId: { in: packs.map((p) => p.id) }, printingKey: { in: keys } }, _count: { _all: true } }),
    packs.some(hasCaps)
      ? db.siteCopy.findMany({ where: { status: "POOLED", packId: { in: packs.filter(hasCaps).map((p) => p.id) } }, select: { packId: true, language: true, era: true, setName: true } })
      : Promise.resolve([]),
  ]);
  const have = new Map(pooledHere.map((r) => [`${r.packId}|${r.printingKey}`, r._count._all]));
  const needs = await packNeedsNow(db, packs);
  // Prize pools fill only to their Fill Rules (about N cards per value range), so their room is what each range still needs.
  const prize = packs.filter((p) => isPrizePool(p) && p.autoDrafts && fillTargets(p.fillTargets).length);
  const prizeCopies = prize.length ? await db.siteCopy.findMany({ where: { status: "POOLED", packId: { in: prize.map((p) => p.id) } }, select: { packId: true, printingKey: true, condition: true, retailBits: true } }) : [];
  const prizeVals = await retailOf(db, prizeCopies);
  const prizeNeed = (p: (typeof packs)[number], v: number) => {
    const t = fillTargets(p.fillTargets).find((x) => inRange(v, x));
    if (!t) return 0;
    const now = prizeCopies.filter((c, i) => c.packId === p.id && prizeVals[i] != null && inRange(prizeVals[i]!, t)).length;
    return Math.max(0, t.count - now);
  };
  const mixes = new Map<string, { mix: ReturnType<typeof typeCounts>; total: number }>();
  for (const p of packs.filter(hasCaps)) {
    const pool = mixRows.filter((r) => r.packId === p.id);
    mixes.set(p.id, { mix: typeCounts(pool), total: pool.length });
  }
  for (const w of wants) {
    const own = out[w.key];
    if (!own) continue;
    const card = { language: w.card.language, era: null, setName: w.card.setName, condition: w.condition, kind: "card" };
    let poolRoom = 0;
    const names: string[] = [];
    let best: { score: number; title: string } | null = null;
    for (const p of packs) {
      let free = packRoom(p, card, w.value, have.get(`${p.id}|${keyOf(w)}`) ?? 0, mixes.get(p.id));
      if (free && isPrizePool(p)) free = prize.includes(p) ? Math.min(free, prizeNeed(p, w.value!)) : 0;
      if (!free) continue;
      poolRoom += free;
      names.push(p.title);
      // A prize pool that still needs this value range is a steady, middling home (it only fills to its Fill Rules).
      const n = needs.get(p.id);
      const sc = isPrizePool(p) ? 40 : n ? packScore(w.value!, { needs: n, cardsPerPack: p.cardsPerPack, free }) : 0;
      if (!best || sc > best.score) best = { score: sc, title: p.title };
    }
    own.room = Math.max(0, poolRoom + SHOP_ROOM - own.active - own.draft);
    own.packs = names;
    // Copies already waiting (Active/Draft) go first: once they use up the pools' room, one more mostly sits in the Card Shop.
    const waiting = own.active + own.draft;
    const queue = poolRoom > 0 ? Math.max(0, 1 - waiting / poolRoom) : 0;
    own.score = best ? Math.round(best.score * (0.25 + 0.75 * queue)) : 0;
    own.likely = best && own.score > 0 ? best.title : null;
  }
}

export const STOCK_SORTS = ["new", "old", "high", "low", "name", "place"] as const;
/** Filters (Trevor, Dec 22 2026: "see which cards are in which pools, search by value, etc."). */
export type StockQuery = {
  status?: string;
  q?: string;
  cursor?: string;
  limit?: number;
  slot?: number;
  kind?: string;
  /** Pool the card sits in (a SitePack id). */
  pack?: string;
  /** Pack on sale that can draw the card right now (shared-pool packs borrow), or "none" = pooled but no pack can. */
  from?: string;
  /** Price range in Cardbits, both ends included. Cards with no price never match a range. */
  minBits?: number;
  maxBits?: number;
  condition?: string;
  language?: string;
  sort?: string;
  /** Also say which packs on sale can draw each pooled card. */
  pools?: boolean;
};
/** Packs on sale with the copies each one draws from right now (the store's own list). */
export type SalePools = { id: string; title: string; cardIds: readonly string[] }[];

const wholeBits = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : undefined);
const shortText = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Every word must match the title, name, set, number, grader or cert, in any order ("charizard obsidian 199"). */
function searchWords(q: string): Prisma.SiteCopyWhereInput[] {
  return q.split(/\s+/).filter(Boolean).slice(0, 8).map((w) => {
    const has = { contains: w, mode: "insensitive" as const };
    return { OR: [{ title: has }, { name: has }, { setName: has }, { number: has }, { grader: has }, { certNumber: has }] };
  });
}

/**
 * The ids a filtered or sorted list shows, in order, with the total and its price sum. Price lives in SitePrice unless the
 * copy has its own, so a price range or sort is worked out here over every match, then cut to the page.
 */
async function searchStock(db: PrismaClient, where: Prisma.SiteCopyWhereInput, o: { minBits?: number; maxBits?: number; sort: string; ids?: (id: string) => boolean; cursor?: string; limit: number }) {
  const found = await db.siteCopy.findMany({
    where,
    select: { id: true, title: true, printingKey: true, condition: true, retailBits: true, slot: true, pocket: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const values = await retailOf(db, found);
  let list = found.map((c, i) => ({ c, v: values[i] }));
  if (o.ids) list = list.filter((x) => o.ids!(x.c.id));
  if (o.minBits != null) list = list.filter((x) => x.v != null && x.v >= o.minBits!);
  if (o.maxBits != null) list = list.filter((x) => x.v != null && x.v <= o.maxBits!);
  // Array sort is stable, so ties stay newest first. Cards with no price or no slot go last either way.
  const byNumber = (n: (x: (typeof list)[number]) => number | null, dir: 1 | -1) =>
    list.sort((a, b) => {
      const x = n(a), y = n(b);
      return x == null || y == null ? Number(x == null) - Number(y == null) : dir * (x - y);
    });
  if (o.sort === "old") list.reverse();
  if (o.sort === "high") byNumber((x) => x.v, -1);
  if (o.sort === "low") byNumber((x) => x.v, 1);
  if (o.sort === "name") list.sort((a, b) => a.c.title.localeCompare(b.c.title, "en", { numeric: true, sensitivity: "base" }));
  if (o.sort === "place") byNumber((x) => (x.c.slot == null ? null : x.c.slot * 1000 + (x.c.pocket ?? 0)), 1);
  // Cursor "<last id>~<how many shown>": if that card left the list meanwhile, carry on from the count.
  const [last, shown] = (o.cursor ?? "").split("~");
  const at = last ? list.findIndex((x) => x.c.id === last) : -1;
  const start = at >= 0 ? at + 1 : last ? Math.max(0, (Number(shown) || 0) - 1) : 0;
  const page = list.slice(start, start + o.limit).map((x) => x.c.id);
  const end = start + page.length;
  return {
    page,
    total: list.length,
    valueBits: list.reduce((t, x) => t + (x.v ?? 0), 0),
    next: page.length && end < list.length ? `${page[page.length - 1]}~${end}` : null,
  };
}

export async function listStock(db: PrismaClient, query: StockQuery, salePools?: () => Promise<SalePools>) {
  const status = (STOCK_STATUSES as readonly string[]).includes(query.status || "") ? query.status : undefined;
  const q = (query.q || "").trim().slice(0, 100);
  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 500);
  const kind = ["card", "slab", "sealed"].includes(query.kind || "") ? query.kind : undefined;
  const pack = shortText(query.pack, 100), from = shortText(query.from, 100);
  const condition = shortText(query.condition, 60), language = shortText(query.language, 60);
  const minBits = wholeBits(query.minBits), maxBits = wholeBits(query.maxBits);
  const sort = (STOCK_SORTS as readonly string[]).includes(query.sort || "") ? query.sort! : "new";
  const sale = salePools && (query.pools || from) ? await salePools() : null;
  if (from && !sale) throw new DeskError("Packs on sale couldn't be read. Try again.");
  const where: Prisma.SiteCopyWhereInput = {
    // Deleted copies show only under the Removed filter.
    ...(status ? { status } : { status: { not: "REMOVED" } }),
    ...(Number.isInteger(query.slot) ? { slot: query.slot } : {}),
    // Singles / Slabs / Sealed filter (Trevor, Dec 8 2026: sealed listings were lost among the singles).
    ...(kind ? { kind } : {}),
    ...(condition ? { condition: { equals: condition, mode: "insensitive" } } : {}),
    ...(language ? { language: { equals: language, mode: "insensitive" } } : {}),
    AND: [
      ...searchWords(q),
      // A sold card keeps no pool: these two only ever match cards in a pool now.
      ...(pack ? [{ status: "POOLED", packId: pack }] : []),
      ...(from ? [{ status: "POOLED" }] : []),
    ],
  };
  // Which packs on sale can draw each pooled card. Prize pools (spins, Spark Shop) aren't packs, so "none" leaves them out.
  const drawnBy = new Map<string, string[]>();
  for (const p of sale ?? []) for (const id of p.cardIds) drawnBy.set(id, [...(drawnBy.get(id) ?? []), p.id]);
  let ids: ((id: string) => boolean) | undefined;
  if (from === "none") {
    const prize = (await db.sitePack.findMany({ where: { kind: { not: "pack" } }, select: { id: true } })).map((p) => p.id);
    (where.AND as Prisma.SiteCopyWhereInput[]).push({ packId: { notIn: prize } });
    ids = (id) => !drawnBy.has(id);
  } else if (from) {
    const set = new Set(sale!.find((p) => p.id === from)?.cardIds ?? []);
    ids = (id) => set.has(id);
  }
  const found = pack || from || condition || language || minBits != null || maxBits != null || sort !== "new" || (query.pools && q)
    ? await searchStock(db, where, { minBits, maxBits, sort, ids, cursor: query.cursor, limit })
    : null;
  const [rows, counts, total, packs, poolCounts] = await Promise.all([
    found
      ? db.siteCopy.findMany({ where: { id: { in: found.page } } })
      : db.siteCopy.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: limit + 1,
          ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
        }),
    db.siteCopy.groupBy({ by: ["status"], where: kind ? { kind } : {}, _count: { _all: true } }),
    found ? found.total : db.siteCopy.count({ where }),
    db.sitePack.findMany({ orderBy: { sortOrder: "asc" } }),
    db.siteCopy.groupBy({ by: ["packId"], where: { status: "POOLED" }, _count: { _all: true } }),
  ]);
  const place = new Map(found?.page.map((id, i) => [id, i]));
  const page = found ? rows.sort((a, b) => place.get(a.id)! - place.get(b.id)!) : rows.slice(0, limit);
  const prices = new Map(
    (await db.sitePrice.findMany({ where: { printingKey: { in: [...new Set(page.map((r) => priceKey(r.printingKey, r.condition)))] } } })).map((p) => [p.printingKey, p]),
  );
  const byStatus = Object.fromEntries(STOCK_STATUSES.map((s) => [s, counts.find((c) => c.status === s)?._count._all ?? 0])) as Record<string, number>;
  const next = found ? found.next : rows.length > limit ? page[page.length - 1].id : null;
  return {
    total,
    // Price sum of every match, only when a filter, sort or search asked for it.
    matchBits: found ? found.valueBits : null,
    // Packs on sale and how many cards each can draw right now (shared-pool packs count what they borrow).
    ...(sale ? { onSale: sale.map((p) => ({ id: p.id, title: p.title, cards: p.cardIds.length })) } : {}),
    counts: byStatus,
    totals: { all: Object.values(byStatus).reduce((a, b) => a + b, 0) - (byStatus.REMOVED ?? 0), ...byStatus }, // ignore filters but Singles/Slabs/Sealed; All leaves out deleted
    nextCursor: next,
    next,
    value: await stockValue(db), // ignores filters
    packs: packs.map((p) => {
      const pooled = poolCounts.find((c) => c.packId === p.id)?._count._all ?? 0;
      return { id: p.id, title: p.title, kind: p.kind, priceBits: p.priceBits, cardsPerPack: p.cardsPerPack, active: p.active, pooled, packsAvailable: Math.floor(pooled / p.cardsPerPack) };
    }),
    copies: page.map((r) => {
      const p = prices.get(priceKey(r.printingKey, r.condition));
      const slabRow = isSlabSlot(r.slot);
      const where = r.slot != null && !slabRow ? shelfAddress(r.slot) : null;
      const slabAt = slabRow ? slabAddress(r.slot as number) : null;
      return {
        id: r.id,
        receiptKey: r.receiptKey,
        printingKey: r.printingKey,
        tcgplayerId: r.tcgplayerId,
        title: r.title,
        game: r.game,
        setName: r.setName,
        number: r.number,
        name: r.name,
        finish: r.finish,
        language: r.language,
        condition: r.condition,
        image: r.image,
        status: r.status,
        demo: r.demo,
        packId: r.packId,
        ...(sale && r.status === "POOLED" ? { drawnBy: drawnBy.get(r.id) ?? [] } : {}),
        staged: r.restockId != null, // locked in a pack's pending restock
        autoRestock: r.autoRestock, // sold back, waiting for the hourly automatic restock
        owned: Boolean(r.ownerId),
        shelf: where?.shelf ?? null,
        row: where?.row ?? null,
        rowSlot: where?.rowSlot ?? null,
        place: r.slot != null || r.kind === "sealed" ? shelfLabel(r.slot, r.pocket, r.kind) : null,
        box: where?.box ?? null,
        // Mystery Box items (Dec 6 2026): graded slabs and sealed product.
        kind: r.kind,
        grader: r.grader,
        grade: r.grade,
        certNumber: r.certNumber,
        sealedType: r.sealedType,
        weightOz: r.weightOz,
        slabShelf: slabAt?.shelf ?? null,
        slabBox: slabAt?.box ?? null,
        slabRow: slabAt?.row ?? null,
        slot: r.slot,
        pocket: r.pocket,
        priceBits: r.retailBits ?? p?.retailBits ?? null,
        retailBits: r.retailBits ?? p?.retailBits ?? null,
        buybackBits: p?.buybackBits ?? null,
        priceSource: r.retailBits != null ? "copy" : p?.source ?? null,
        priceUpdatedAt: p?.updatedAt.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    }),
  };
}

type Value = { copies: number; demo: number; retailBits: number; buybackBits: number; unpriced: number };
/** Cardbits value of all stock by status: price = copy override, else the printing+condition price. */
export async function stockValue(db: PrismaClient) {
  const groups = await db.siteCopy.groupBy({
    by: ["status", "printingKey", "condition", "demo"],
    _count: { _all: true, retailBits: true },
    _sum: { retailBits: true },
  });
  const prices = new Map(
    (await db.sitePrice.findMany({ where: { printingKey: { in: [...new Set(groups.map((g) => priceKey(g.printingKey, g.condition)))] } } })).map((p) => [p.printingKey, p]),
  );
  const out: Record<string, Value> = {};
  for (const g of groups) {
    const v = (out[g.status] ??= { copies: 0, demo: 0, retailBits: 0, buybackBits: 0, unpriced: 0 });
    const p = prices.get(priceKey(g.printingKey, g.condition));
    const n = g._count._all,
      own = g._count.retailBits;
    v.copies += n;
    if (g.demo) v.demo += n;
    v.retailBits += (g._sum.retailBits ?? 0) + (p?.retailBits != null ? p.retailBits * (n - own) : 0);
    if (p?.retailBits == null) v.unpriced += n - own;
    v.buybackBits += (p?.buybackBits ?? 0) * n;
  }
  return out;
}

/**
 * Unlimited pictures (Trevor, Nov 30 2026): "cards that we list as Unlimited show the Unlimited version and not the 1st
 * edition version ... for the current and future listings." TCGplayer's one picture per vintage card usually shows the
 * 1st Edition stamp. Card Broker keeps a stamp-free copy (served at <card broker>/card-image/unlimited/<id>.jpg) and
 * sends new listings with it; this points copies listed earlier at it. Only Unlimited printings of each TCGplayer id
 * change (1st Edition copies keep the stamped picture), every status (vault, pulls, orders and shipments show it too).
 * Slabs too (Trevor, Dec 31 2026: Rocket's Mewtwo PSA 8): only their stock picture; photos of the slab itself stay.
 */
export async function setUnlimitedImages(db: PrismaClient, raw: unknown) {
  if (!Array.isArray(raw) || raw.length > 250) throw new DeskError("Send up to 250 pictures at a time.");
  let updated = 0;
  for (const item of raw as Array<Record<string, unknown>>) {
    const id = Number(item?.tcgplayerId);
    const image = typeof item?.image === "string" ? item.image : "";
    let url: URL | null = null;
    try { url = new URL(image); } catch { url = null; }
    const m = url && url.protocol === "https:" && !url.search && !url.hash && image.length <= 300 ? /^\/card-image\/unlimited\/(\d{1,10})\.jpg$/.exec(url.pathname) : null;
    if (!Number.isSafeInteger(id) || id <= 0 || !m || Number(m[1]) !== id) throw new DeskError("Each picture needs its TCGplayer id and its Unlimited picture link.");
    const copies = await db.siteCopy.findMany({
      where: { tcgplayerId: id, kind: { in: ["card", "slab"] }, finish: { contains: "Unlimited", mode: "insensitive" }, NOT: { image } },
      select: { id: true },
    });
    if (!copies.length) continue;
    const ids = copies.map((c) => c.id);
    await db.$transaction([
      db.siteCopy.updateMany({ where: { id: { in: ids } }, data: { image } }),
      db.siteShipmentItem.updateMany({ where: { copyId: { in: ids } }, data: { image } }),
    ]);
    updated += ids.length;
  }
  return { updated };
}

/**
 * Sealed inventory, one row per product (Trevor, Dec 9 2026: "the inventory treats the listing as multiple listings ...
 * Load More loads 1 or 2 rows and splits the quantity. We need a better way to manage sealed inventory"). Every unsold
 * sealed copy of a product (printing + condition) is counted in one row: Drafts free to stage, staged per pack (adding or
 * removing), in each pack's pool, and sold (vaulted, locked for shipping, shipped). Returns the copy ids staff act on
 * (free Drafts, pooled-and-unstaged per pack, staged per pack) so Card Broker can stage any number without paging.
 */
export async function listSealedProducts(db: PrismaClient, query: { q?: string } = {}) {
  const q = (query.q || "").trim().slice(0, 100);
  const copies = await db.siteCopy.findMany({
    where: {
      kind: "sealed",
      status: { not: "REMOVED" },
      demo: false,
      ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { setName: { contains: q, mode: "insensitive" } }] } : {}),
    },
    select: { id: true, printingKey: true, tcgplayerId: true, condition: true, title: true, setName: true, language: true, image: true, sealedType: true, status: true, ownerId: true, packId: true, restockId: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 20000,
  });
  const restockIds = [...new Set(copies.map((c) => c.restockId).filter((x): x is string => !!x))];
  const restocks = new Map((restockIds.length ? await db.siteRestock.findMany({ where: { id: { in: restockIds } }, select: { id: true, packId: true } }) : []).map((r) => [r.id, r.packId]));
  type Row = {
    key: string; printingKey: string; tcgplayerId: number | null; condition: string; title: string; setName: string; language: string; image: string | null; sealedType: string | null;
    draftIds: string[]; pooled: Record<string, string[]>; stagedIn: Record<string, string[]>; stagedOut: Record<string, string[]>; sold: number; total: number; lastListed: string;
  };
  const rows = new Map<string, Row>();
  for (const c of copies) {
    const key = priceKey(c.printingKey, c.condition);
    let r = rows.get(key);
    if (!r) {
      r = { key, printingKey: c.printingKey, tcgplayerId: c.tcgplayerId, condition: c.condition, title: c.title, setName: c.setName, language: c.language, image: c.image, sealedType: c.sealedType, draftIds: [], pooled: {}, stagedIn: {}, stagedOut: {}, sold: 0, total: 0, lastListed: c.createdAt.toISOString() };
      rows.set(key, r);
    }
    r.total++;
    const staging = c.restockId ? restocks.get(c.restockId) : null;
    if (c.ownerId || ["VAULTED", "SHIP_LOCKED", "SHIPPED", "PRIZE"].includes(c.status)) r.sold++;
    else if (c.status === "POOLED" && c.packId) (staging ? (r.stagedOut[c.packId] ??= []) : (r.pooled[c.packId] ??= [])).push(c.id);
    else if (staging) (r.stagedIn[staging] ??= []).push(c.id);
    else r.draftIds.push(c.id);
  }
  const prices = new Map((await db.sitePrice.findMany({ where: { printingKey: { in: [...rows.keys()] } } })).map((p) => [p.printingKey, p]));
  const packs = await db.sitePack.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, title: true, itemKinds: true, active: true, staffTest: true } });
  return {
    packs: packs.filter((p) => Array.isArray(p.itemKinds) && (p.itemKinds as string[]).some((k) => k === "sealed" || k === "booster")).map((p) => ({ id: p.id, title: p.title, active: p.active, staffTest: p.staffTest })),
    products: [...rows.values()]
      .map((r) => ({ ...r, image: cardImage({ image: r.image }) ?? r.image, retailBits: prices.get(r.key)?.retailBits ?? null, buybackBits: prices.get(r.key)?.buybackBits ?? null }))
      .sort((a, b) => a.title.localeCompare(b.title)),
  };
}

/** Grades a slab can carry: 1 to 10 (halves), Authentic, and the top labels (Trevor 2026-12-09: Pristine and Black Label). */
export const SLAB_GRADE = /^(10 Pristine|10 Black Label|10|[1-9](\.5)?|Authentic)$/;
const REGRADE_GRADERS = ["PSA", "BGS", "CGC", "SGC", "TAG"];

/**
 * Corrects the grade of listed slabs by grader + cert (Trevor 2026-12-09: TAG/CGC Pristine 10s and BGS Black Labels were
 * listed as plain 10s, so they took the 10's price). Each copy's grade and condition ("TAG 10 Pristine") change, so it
 * takes that grade's price. A pooled copy leaves its pool first as a published correction (same as Fix on Pools) and
 * waits in Drafts; Drafts, Active and vaulted copies change in place. Copies on an order or locked for shipping are skipped.
 */
export async function regradeSlabs(db: PrismaClient, actor: string, raw: unknown) {
  const list = Array.isArray(raw) ? raw.slice(0, 200) : [];
  const changed: { grader: string; cert: string; copyId: string; printingKey: string; condition: string; pooled: boolean }[] = [];
  const skipped: { grader: string; cert: string; copyId?: string; error: string }[] = [];
  for (const it of list as Record<string, unknown>[]) {
    const grader = String(it?.grader ?? "").toUpperCase();
    const cert = String(it?.cert ?? "").trim().slice(0, 40);
    const grade = String(it?.grade ?? "").trim();
    if (!REGRADE_GRADERS.includes(grader) || !cert || !SLAB_GRADE.test(grade)) { skipped.push({ grader, cert, error: "Bad grader, cert or grade." }); continue; }
    const condition = `${grader} ${grade}`;
    const copies = await db.siteCopy.findMany({ where: { kind: "slab", grader, certNumber: cert, status: { notIn: ["REMOVED", "SHIPPED"] } } });
    if (!copies.length) { skipped.push({ grader, cert, error: "Not on cardbit.com." }); continue; }
    for (const c of copies) {
      if (c.grade === grade && c.condition === condition) continue;
      if (c.status === "SHIP_LOCKED" || c.orderId) { skipped.push({ grader, cert, copyId: c.id, error: "On an order or locked for shipping." }); continue; }
      try {
        if (c.status === "POOLED" && c.packId) {
          const r = await fixPooledCopy(db, actor, { copyId: c.id, action: "switch", reason: `grade is ${grade}`, condition });
          await db.siteCopy.update({ where: { id: c.id }, data: { grade } });
          changed.push({ grader, cert, copyId: c.id, printingKey: r.printingKey, condition: r.condition, pooled: true });
        } else {
          const r = await db.$transaction(async (tx) => {
            const now = (await tx.siteCopy.findUnique({ where: { id: c.id } }))!;
            const s = await switchProduct(tx, actor, now, null, condition);
            await tx.siteCopy.update({ where: { id: c.id }, data: { grade } });
            return s;
          });
          changed.push({ grader, cert, copyId: c.id, printingKey: r.printingKey, condition: r.condition, pooled: false });
        }
      } catch (e) {
        skipped.push({ grader, cert, copyId: c.id, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
  return { changed, skipped };
}
