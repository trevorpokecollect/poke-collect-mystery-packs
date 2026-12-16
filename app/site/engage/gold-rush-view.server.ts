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

/**
 * `staffPreview` (Trevor, Dec 16 2026 12:39 PM CT: "give me a link ... where I can test this on phone and pc"): staff and
 * company test accounts see the bar on the live site from noon CT on the event day until the window opens, so the bar
 * can be checked on real devices before 6 PM. Customers only ever see it inside the window.
 */
export async function goldRushView(db: Db, gold: GoldPack, now = new Date(), staffPreview = false) {
  const early = staffPreview && now.getTime() >= GOLD_RUSH.startUtc - 6 * 3600_000 && now.getTime() < GOLD_RUSH.startUtc;
  // The pack view a staff preview passes in already carries tonight's sale (store state reads it at the preview time).
  if ((!goldRushLive(now) && !early) || !gold) return null;
  // A staff preview before 6 PM shows tonight's deals: read the events live at the window's first minute straight from
  // the table (never through the events cache, which must stay keyed to the real time).
  let sparks = 1, spinMin = 0, salePct = Number(gold.salePct) || 0, xp = Number(gold.saleXp) > 1 ? Number(gold.saleXp) : 0;
  if (early) {
    const at = new Date(GOLD_RUSH.startUtc + 60_000);
    const rows = await db.siteEvent.findMany({ where: { startsAt: { lte: at }, endsAt: { gt: at }, kind: { in: ["double_sparks", "topup_spin", "pack_sale", "double_xp"] } }, select: { kind: true, multiplier: true, packId: true } }).catch(() => []);
    const best = (k: string, pack: boolean) => Math.max(0, ...rows.filter((r) => r.kind === k && (pack ? !r.packId || r.packId === GOLD_RUSH.packId : !r.packId)).map((r) => r.multiplier));
    sparks = best("double_sparks", false); spinMin = best("topup_spin", false); salePct = best("pack_sale", true); xp = best("double_xp", true);
  } else {
    const [s1, spin] = await Promise.all([eventMultiplier(db, "double_sparks", now).catch(() => 1), liveEvent(db, "topup_spin", now).catch(() => null)]);
    sparks = s1; spinMin = spin ? spin.multiplier : 0;
  }
  return {
    id: GOLD_RUSH.id,
    packId: GOLD_RUSH.packId,
    goal: GOLD_RUSH.goal,
    bitbot: { id: GOLD_RUSH.bitbot, name: "Prospix", art: "/site/assets/cardbit-icon-prospix.svg" },
    startsAt: new Date(GOLD_RUSH.startUtc).toISOString(),
    endsAt: new Date(GOLD_RUSH.endUtc).toISOString(),
    deals: {
      salePct,
      xp: xp > 1 ? xp : 0,
      sparks: sparks > 1 ? sparks : 0,
      spinMinDollars: spinMin,
    },
  };
}

/** Paid Gold openings in the window, from openings already loaded for the account. */
export function goldRushProgress(openings: { packId: string; priceBits: number; demo: boolean; reversedAt: Date | null; createdAt: Date }[]) {
  return openings.filter((o) => o.packId === GOLD_RUSH.packId && o.priceBits > 0 && !o.demo && !o.reversedAt && o.createdAt.getTime() >= GOLD_RUSH.startUtc && o.createdAt.getTime() < GOLD_RUSH.endUtc).length;
}
