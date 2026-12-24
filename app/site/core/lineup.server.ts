// Applies the lineup steps in lineup.ts: checked every 20 seconds, each step once across every copy of the site.
import type { PrismaClient } from "@prisma/client";
import { listedCopies } from "../store/list-read.server";
import { listMode } from "../store/pick-list";
import { LINEUP, lineupOn, type LineupPack, type LineupStep } from "./lineup";
import { lockPack } from "./restock.server";

/** A step this late never runs by itself (a stopped site must not change the shop days afterwards). */
export const LINEUP_LATE_MS = 12 * 60 * 60_000;
/** A pack only goes on sale with at least this many packs in its pool (or on its list, for a pack that sells from one). */
export const LINEUP_MIN_PACKS = 50;
const KEY = "cardbit-site:lineup:";

const OPEN_ENDED = { limitedUntil: null, limitedLabel: null, limitedEnds: false };
/** What a step changes on a pack. */
const change = (to: LineupPack) => ({
  active: to.active,
  ...(to.active && to.priceBits ? { priceBits: to.priceBits } : {}),
  ...(to.active && to.until ? { limitedUntil: new Date(to.until), limitedLabel: "Limited", limitedEnds: true } : to.active || to.keepFilling ? OPEN_ENDED : {}),
  ...(to.listOnly ? { autoDrafts: false, targetEvPct: null } : {}),
});

export type LineupResult = { id: string; state: "done" | "short"; packs: string[]; short?: { packId: string; packs: number }[] };

export async function runLineup(db: PrismaClient, now = new Date(), env: NodeJS.ProcessEnv = process.env, steps: LineupStep[] = LINEUP): Promise<LineupResult[]> {
  if (!lineupOn(env)) return [];
  const due = steps.filter((s) => Date.parse(s.at) <= now.getTime() && now.getTime() - Date.parse(s.at) < LINEUP_LATE_MS);
  if (!due.length) return [];
  const done = new Set((await db.appValue.findMany({ where: { key: { in: due.map((s) => KEY + s.id) } }, select: { key: true } })).map((r) => r.key));
  const out: LineupResult[] = [];
  for (const step of due.filter((s) => !done.has(KEY + s.id))) {
    const ids = Object.keys(step.packs).sort();
    const res = await db.$transaction(async (tx): Promise<LineupResult | null> => {
      for (const id of ids) await lockPack(tx, id);
      // Under the locks: another copy of the site may have run it a moment ago.
      if (await tx.appValue.findUnique({ where: { key: KEY + step.id } })) return null;
      const rows = await tx.sitePack.findMany({ where: { id: { in: ids }, kind: "pack" } });
      const short: { packId: string; packs: number }[] = [];
      for (const p of rows) {
        if (!step.packs[p.id].active) continue;
        const cards = listMode(p.id, env, now) === "on" ? (await listedCopies(tx, p.id)).length : await tx.siteCopy.count({ where: { packId: p.id, status: "POOLED", ownerId: null } });
        const packs = Math.floor(cards / Math.max(p.cardsPerPack, 1));
        if (packs < LINEUP_MIN_PACKS) short.push({ packId: p.id, packs });
      }
      // Too few cards: nothing changes (so the shop never loses a pack without getting the new one); tried again.
      if (short.length || rows.length !== ids.length) return { id: step.id, state: "short", packs: ids, short };
      for (const p of rows) await tx.sitePack.update({ where: { id: p.id }, data: change(step.packs[p.id]) });
      const was = rows.map((p) => ({ id: p.id, active: p.active, priceBits: p.priceBits, limitedUntil: p.limitedUntil, limitedLabel: p.limitedLabel, limitedEnds: p.limitedEnds }));
      await tx.appValue.create({ data: { key: KEY + step.id, value: JSON.stringify({ at: now.toISOString(), was }) } });
      return { id: step.id, state: "done", packs: ids };
    });
    if (!res) continue;
    out.push(res);
    if (res.state === "done") console.info(`[lineup] ${JSON.stringify(res)}`);
    else console.error(`[lineup] ${step.id} waits: not enough cards ${JSON.stringify(res.short)}`);
  }
  return out;
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startLineupClock(db: PrismaClient) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production") return;
  let running = false;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    void runLineup(db).catch((e) => console.error("[lineup] will retry", e)).finally(() => (running = false));
  }, 20_000);
  timer.unref();
}
