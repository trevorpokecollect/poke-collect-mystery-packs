// Runs the Monday Madness box (core/madness.ts says when; store/pick-mix.ts what is in it). Every 20 seconds:
// - before it opens and while it is on: graded slabs from Drafts wait in its own pool, a few in every value range for its list to
//   choose from, and so do tins, blisters, bundles and Elite Trainer Boxes, a few of each;
// - when its time starts: on sale until the end of that Monday, once per Monday and only with enough boxes on the list, so
//   a staff member who switches it off stays the boss;
// - when it is over: off sale, and the slabs and sealed products nobody pulled go back to Drafts.
// Singles and booster packs never move: the list only borrows them from the packs they are in.
import type { PrismaClient } from "@prisma/client";
import { invasionHasSlabs, returnSlabs, waitingSlabs } from "../engage/slab-invasion.server";
import { reservedCopyIds } from "../engage/spotlight.server";
import { listedCopies, readList } from "../store/list-read.server";
import { LIST_RULES, mythicMin } from "../store/pick-list";
import { claimRun } from "./lease.server";
import { MADNESS_ID, MADNESS_LABEL, madnessMode, madnessWindow } from "./madness";
import { canBeMythic, refreshList } from "./pick-list.server";
import { lockPack, publishRestock, retailOf, ruleBreak, stageRestock, unstageRestock } from "./restock.server";
import { isBoosterPackType } from "./sealed";

const ACTOR = "auto:madness";
const OPENED = "cardbit-site:madness:opened";
/** It only goes on sale with at least this many boxes on its list. */
export const MADNESS_MIN_BOXES = 50;

/** Slabs under this value come from ranges the other packs refill their own from: a few of each stay in Drafts. */
const PACK_SLAB_BITS = 10_000;
const LEAVE_SLABS = 3;
/** Fewer than this wait until more are free. */
const TOP_UP = 5;

export type MadnessRun = { mode: "off" | "staff" | "on"; opened?: string; closed?: boolean; itemsIn?: number; itemsBack?: number; short?: number };

/** What is taken from Drafts next, and whether the box is running low on it. */
type Wanted = { take: string[]; low: boolean };

async function wantedSlabs(db: PrismaClient): Promise<Wanted> {
  const { hits, wins } = LIST_RULES[MADNESS_ID].mix!;
  const ranges = [...hits, { lo: wins.lo, hi: wins.slabs.hi, stock: wins.slabs.stock }];
  const own = await db.siteCopy.findMany({ where: { packId: MADNESS_ID, kind: "slab", status: "POOLED", ownerId: null }, select: { id: true, printingKey: true, condition: true, retailBits: true } });
  const values = (await retailOf(db, own)).map((v) => v ?? 0);
  const have = ranges.map((r) => values.filter((v) => v >= r.lo && v < r.hi).length);
  const short = ranges.map((r, i) => Math.max(0, r.stock - have[i]));
  const take: string[] = [];
  let low = false;
  if (!short.some((n) => n > 0)) return { take, low };
  const mythic = mythicMin(LIST_RULES[MADNESS_ID]);
  const free = (await waitingSlabs(db)).filter(({ c, v }) => v < mythic || canBeMythic(c));
  const used = new Set(own.map((c) => c.printingKey));
  ranges.forEach((r, i) => {
    const fits = free.filter(({ c, v }) => v >= r.lo && v < r.hi && !used.has(c.printingKey)).sort((a, b) => b.v - a.v);
    // Spread over the range, the biggest one always in: how big a hit the list can carry changes through the day.
    const want = Math.min(short[i], fits.length - (r.lo < PACK_SLAB_BITS ? LEAVE_SLABS : 0)), step = want > 1 ? (fits.length - 1) / (want - 1) : 1;
    for (let n = 0; n < want; n++) {
      const { c } = fits[Math.round(n * step)];
      if (used.has(c.printingKey)) continue;
      used.add(c.printingKey);
      take.push(c.id);
      low ||= have[i] * 2 <= Math.min(r.stock, have[i] + fits.length);
    }
  });
  return { take, low };
}

/** Tins, blisters, bundles and Elite Trainer Boxes (Trevor, Dec 28 2026: "other sealed products etc"): a few of each, never a booster box. */
async function wantedProducts(db: PrismaClient): Promise<Wanted> {
  const rule = LIST_RULES[MADNESS_ID].mix!.products, saved = reservedCopyIds();
  if (!rule) return { take: [], low: false };
  const select = { id: true, printingKey: true, condition: true, retailBits: true, sealedType: true, name: true, language: true, era: true, setName: true, kind: true } as const;
  const [pack, own, drafts] = await Promise.all([
    db.sitePack.findUniqueOrThrow({ where: { id: MADNESS_ID } }),
    db.siteCopy.findMany({ where: { packId: MADNESS_ID, kind: "sealed", status: "POOLED", ownerId: null }, select }),
    db.siteCopy.findMany({ where: { kind: "sealed", status: "DRAFT", ownerId: null, orderId: null, restockId: null, packId: null, demo: false }, select, orderBy: { id: "asc" } }),
  ]);
  const held = own.filter((c) => !isBoosterPackType(c.sealedType));
  const some = drafts.filter((c) => !isBoosterPackType(c.sealedType) && !saved.has(c.id)), vals = await retailOf(db, some);
  const free = new Map<string, string[]>();
  some.forEach((c, i) => {
    const v = vals[i] ?? 0;
    if (v < rule.lo || v >= rule.hi || ruleBreak(pack, c, v)) return;
    free.set(c.printingKey, [...(free.get(c.printingKey) ?? []), c.id]);
  });
  const count = new Map<string, number>();
  for (const c of held) count.set(c.printingKey, (count.get(c.printingKey) ?? 0) + 1);
  const could = [...free].reduce((t, [k, ids]) => t + Math.max(0, Math.min(ids.length, rule.each - (count.get(k) ?? 0))), 0);
  // The products it has the fewest of come first.
  const take: string[] = [];
  for (let n = 0; n < rule.each; n++) for (const [k, ids] of free) if ((count.get(k) ?? 0) === n && ids.length && held.length + take.length < rule.stock) { take.push(ids.shift()!); count.set(k, n + 1); }
  return { take, low: take.length > 0 && held.length * 2 <= Math.min(rule.stock, held.length + could) };
}

/** Slabs and sealed products from Drafts into the box's own pool. 0 = nothing needed. */
async function stockUp(db: PrismaClient, withSlabs: boolean) {
  const wants = await Promise.all([withSlabs ? wantedSlabs(db) : { take: [], low: false }, wantedProducts(db)]), take = wants.flatMap((w) => w.take);
  // Topped up a few at a time, or once it is down to half of what it could have, so a pull or a sold-back item doesn't move stock every time.
  if (!take.length || (take.length < TOP_UP && !wants.some((w) => w.low))) return 0;
  const st = await stageRestock(db, ACTOR, MADNESS_ID, take, "add");
  if (!st.staged) return 0;
  try {
    await publishRestock(db, ACTOR, MADNESS_ID, `Monday Madness: ${st.staged} item${st.staged === 1 ? "" : "s"} in`);
  } catch (e) {
    await unstageRestock(db, ACTOR, take).catch(() => null); // never left staged, or nothing else could use them
    throw e;
  }
  return st.staged;
}

/** On sale for this Monday, once. The number of boxes when there are too few, else null. */
async function openWindow(db: PrismaClient, now: Date): Promise<{ opened?: string; short?: number }> {
  const w = madnessWindow(now);
  if ((await db.appValue.findUnique({ where: { key: OPENED } }))?.value === w.id) return {};
  return db.$transaction(async (tx) => {
    await lockPack(tx, MADNESS_ID);
    // Under the lock: another copy of the site may have opened it a moment ago.
    if ((await tx.appValue.findUnique({ where: { key: OPENED } }))?.value === w.id) return {};
    const boxes = Math.floor((await listedCopies(tx, MADNESS_ID)).length / LIST_RULES[MADNESS_ID].mix!.items);
    if (boxes < MADNESS_MIN_BOXES) return { short: boxes };
    await tx.sitePack.update({ where: { id: MADNESS_ID }, data: { active: true, limitedUntil: w.end, limitedLabel: MADNESS_LABEL, limitedEnds: true } });
    await tx.appValue.upsert({ where: { key: OPENED }, create: { key: OPENED, value: w.id }, update: { value: w.id } });
    return { opened: w.id };
  });
}

export async function runMadness(db: PrismaClient, now = new Date()): Promise<MadnessRun> {
  const mode = madnessMode(now);
  const pack = await db.sitePack.findUnique({ where: { id: MADNESS_ID } });
  if (!pack) return { mode: "off" };
  if (mode === "off") {
    const closed = pack.active;
    if (closed) await db.sitePack.update({ where: { id: MADNESS_ID }, data: { active: false } });
    const itemsBack = await returnSlabs(db, MADNESS_ID, new Set(), { actor: ACTOR, note: "Monday Madness is over: slabs and sealed products back to Drafts", kinds: ["slab", "sealed"] });
    return { mode, ...(closed ? { closed } : {}), ...(itemsBack ? { itemsBack } : {}) };
  }
  // A preview shows the same tag and end time customers will see.
  const end = madnessWindow(now).end;
  if (!pack.active && (pack.limitedUntil?.getTime() !== end.getTime() || pack.limitedLabel !== MADNESS_LABEL)) await db.sitePack.update({ where: { id: MADNESS_ID }, data: { limitedUntil: end, limitedLabel: MADNESS_LABEL, limitedEnds: true } });
  // A Slab Invasion has the slabs until it has sent them back to Drafts.
  const itemsIn = await stockUp(db, !(await invasionHasSlabs(db, now)));
  // A list picked before these came in takes them now, so the box never opens without them.
  if (itemsIn && (await readList(db, MADNESS_ID))) await refreshList(db, MADNESS_ID, { now, force: true });
  return { mode, ...(itemsIn ? { itemsIn } : {}), ...(mode === "on" ? await openWindow(db, now) : {}) };
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startMadnessClock(db: PrismaClient) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production") return;
  let running = false;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    void (async () => {
      if (!(await claimRun(db, "madness", 15_000))) return;
      const r = await runMadness(db);
      if (r.opened || r.closed || r.itemsIn || r.itemsBack) console.info(`[madness] ${JSON.stringify(r)}`);
      if (r.short != null) console.error(`[madness] waits: only ${r.short} boxes on the list`);
    })()
      .catch((e) => console.error("[madness] will retry", e))
      .finally(() => (running = false));
  }, 20_000);
  timer.unref();
}
