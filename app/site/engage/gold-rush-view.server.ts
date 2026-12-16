/**
 * Gold Rush bar above the packs (Trevor, Dec 16 2026: "make a gold rush banner like we did for the other events like the
 * box hunt. Showing the new bitbot and the other gold rush promos"). While the Gold Rush mission's window is open this
 * returns what the bar shows: the window, the goal, and tonight's other live deals (Gold sale %, Gold Double XP,
 * site-wide Double Sparks, the Free Pack Spin top-up minimum), each read from the live events so the bar never claims a
 * deal that isn't running. `progress` counts the signed-in customer's paid Gold openings in the window (same rule as
 * the mission: not demo, not reversed, priceBits > 0).
 */
import type { PrismaClient } from "@prisma/client";
import { GOLD_RUSH } from "./missions.server";
import { eventMultiplier, liveEvent } from "./events.server";

type Db = PrismaClient;
type GoldPack = { id: string; salePct?: number | null; saleXp?: number | null } | undefined;

export const goldRushLive = (now = new Date()) => now.getTime() >= GOLD_RUSH.startUtc && now.getTime() < GOLD_RUSH.endUtc;

export async function goldRushView(db: Db, gold: GoldPack, now = new Date()) {
  if (!goldRushLive(now) || !gold) return null;
  const [sparks, spin] = await Promise.all([
    eventMultiplier(db, "double_sparks", now).catch(() => 1),
    liveEvent(db, "topup_spin", now).catch(() => null),
  ]);
  return {
    id: GOLD_RUSH.id,
    packId: GOLD_RUSH.packId,
    goal: GOLD_RUSH.goal,
    bitbot: { id: GOLD_RUSH.bitbot, name: "Prospix", art: "/site/img/idles/prospix-hype.svg" },
    startsAt: new Date(GOLD_RUSH.startUtc).toISOString(),
    endsAt: new Date(GOLD_RUSH.endUtc).toISOString(),
    deals: {
      salePct: Number(gold.salePct) || 0,
      xp: Number(gold.saleXp) > 1 ? Number(gold.saleXp) : 0,
      sparks: sparks > 1 ? sparks : 0,
      spinMinDollars: spin ? spin.multiplier : 0,
    },
  };
}

/** Paid Gold openings in the window, from openings already loaded for the account. */
export function goldRushProgress(openings: { packId: string; priceBits: number; demo: boolean; reversedAt: Date | null; createdAt: Date }[]) {
  return openings.filter((o) => o.packId === GOLD_RUSH.packId && o.priceBits > 0 && !o.demo && !o.reversedAt && o.createdAt.getTime() >= GOLD_RUSH.startUtc && o.createdAt.getTime() < GOLD_RUSH.endUtc).length;
}
