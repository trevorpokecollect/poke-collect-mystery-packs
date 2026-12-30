// Runs the Friday Five pack (core/friday.ts says when; store/pick-mix.ts what is in it). Every 20 seconds:
// - when its time starts: on sale until the end of that Friday, once per Friday and only with enough packs on the list, so a
//   staff member who switches it off stays the boss;
// - when it is over: off sale.
// It has no cards of its own: the list only borrows singles, which stay in their packs' pools until they are pulled.
import type { PrismaClient } from "@prisma/client";
import { listedCopies } from "../store/list-read.server";
import { LIST_RULES } from "../store/pick-list";
import { FRIDAY_ID, FRIDAY_LABEL, fridayMode, fridayWindow } from "./friday";
import { claimRun } from "./lease.server";
import { lockPack } from "./restock.server";

const OPENED = "cardbit-site:friday:opened";
/** It only goes on sale with at least this many packs on its list. */
export const FRIDAY_MIN_PACKS = 40;

export type FridayRun = { mode: "off" | "staff" | "on"; opened?: string; closed?: boolean; short?: number };

/** On sale for this Friday, once. The number of packs when there are too few, else null. */
async function openWindow(db: PrismaClient, now: Date): Promise<{ opened?: string; short?: number }> {
  const w = fridayWindow(now);
  if ((await db.appValue.findUnique({ where: { key: OPENED } }))?.value === w.id) return {};
  return db.$transaction(async (tx) => {
    await lockPack(tx, FRIDAY_ID);
    // Under the lock: another copy of the site may have opened it a moment ago.
    if ((await tx.appValue.findUnique({ where: { key: OPENED } }))?.value === w.id) return {};
    const packs = Math.floor((await listedCopies(tx, FRIDAY_ID)).length / LIST_RULES[FRIDAY_ID].mix!.items);
    if (packs < FRIDAY_MIN_PACKS) return { short: packs };
    await tx.sitePack.update({ where: { id: FRIDAY_ID }, data: { active: true, limitedUntil: w.end, limitedLabel: FRIDAY_LABEL, limitedEnds: true } });
    await tx.appValue.upsert({ where: { key: OPENED }, create: { key: OPENED, value: w.id }, update: { value: w.id } });
    return { opened: w.id };
  });
}

export async function runFriday(db: PrismaClient, now = new Date()): Promise<FridayRun> {
  const mode = fridayMode(now);
  const pack = await db.sitePack.findUnique({ where: { id: FRIDAY_ID } });
  if (!pack) return { mode: "off" };
  // Not on (over, off, or back to staff only): customers can't buy it.
  const closed = pack.active && mode !== "on";
  // It also forgets that it opened: when SITE_FRIDAY goes from staff to on during a Friday, the copy of the site that is
  // still shutting down (and says staff) can close it once more, and the new copy then opens it again.
  if (closed) await db.$transaction([
    db.sitePack.update({ where: { id: FRIDAY_ID }, data: { active: false } }),
    db.appValue.deleteMany({ where: { key: OPENED } }),
  ]);
  if (mode === "off") return { mode, ...(closed ? { closed } : {}) };
  // A preview shows the same tag and end time customers will see.
  const end = fridayWindow(now).end;
  if ((closed || !pack.active) && (pack.limitedUntil?.getTime() !== end.getTime() || pack.limitedLabel !== FRIDAY_LABEL)) await db.sitePack.update({ where: { id: FRIDAY_ID }, data: { limitedUntil: end, limitedLabel: FRIDAY_LABEL, limitedEnds: true } });
  return { mode, ...(closed ? { closed } : {}), ...(mode === "on" ? await openWindow(db, now) : {}) };
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startFridayClock(db: PrismaClient) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production") return;
  let running = false;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    void (async () => {
      if (!(await claimRun(db, "friday", 15_000))) return;
      const r = await runFriday(db);
      if (r.opened || r.closed) console.info(`[friday] ${JSON.stringify(r)}`);
      if (r.short != null) console.error(`[friday] waits: only ${r.short} packs on the list`);
    })()
      .catch((e) => console.error("[friday] will retry", e))
      .finally(() => (running = false));
  }, 20_000);
  timer.unref();
}
