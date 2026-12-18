/**
 * Gold Rush bar above the packs (Trevor, Dec 16 2026: "make a gold rush banner like we did for the other events like the
 * box hunt. Showing the new bitbot and the other gold rush promos"). While the Gold Rush mission's window is open this
 * returns what the bar shows: the window, the goal, and tonight's other live deals (Gold sale %, Gold Double XP,
 * site-wide Double Sparks, the Free Pack Spin top-up minimum), each read from the live events so the bar never claims a
 * deal that isn't running. `progress` counts the signed-in customer's paid Gold openings in the window (same rule as
 * the mission: not demo, not reversed, priceBits > 0).
 */
import type { PrismaClient } from "@prisma/client";
import { CROWN_RUSH, GOLD_RUSH } from "./missions.server";
import { eventMultiplier, liveEvent } from "./events.server";

type Db = PrismaClient;
type GoldPack = { id: string; salePct?: number | null; saleXp?: number | null } | undefined;

/** Rush nights (Gold Rush Dec 16 2026, Crown Rush Dec 18 2026): one bar config per mission. The bar shows whichever
 *  rush is live (or, for staff, starts within 6 h). */
export const RUSHES = [
  { ...GOLD_RUSH, name: "Gold Rush", packName: "Gold", theme: "gold", bitbotName: "Prospix", bitbotArt: "/site/img/idles/prospix-hype.svg" },
  { ...CROWN_RUSH, name: "Crown Rush", packName: "Crown", theme: "crown", bitbotName: "Majestro", bitbotArt: "/site/img/idles/majestro-hype.svg" },
];
type Rush = (typeof RUSHES)[number];
const rushAt = (now: Date, staffPreview: boolean) => {
  const t = now.getTime();
  return RUSHES.find((r) => t >= r.startUtc && t < r.endUtc) ?? (staffPreview ? RUSHES.find((r) => t >= r.startUtc - 6 * 3600_000 && t < r.startUtc) : undefined) ?? null;
};
export const goldRushLive = (now = new Date()) => RUSHES.some((r) => now.getTime() >= r.startUtc && now.getTime() < r.endUtc);

/**
 * `staffPreview` (Trevor, Dec 16 2026 12:39 PM CT: "give me a link ... where I can test this on phone and pc"): staff and
 * company test accounts see the bar on the live site from noon CT on the event day until the window opens, so the bar
 * can be checked on real devices before 6 PM. Customers only ever see it inside the window.
 */
export async function goldRushView(db: Db, packs: GoldPack[] | GoldPack, now = new Date(), staffPreview = false) {
  const R = rushAt(now, staffPreview);
  if (!R) return null;
  const gold = (Array.isArray(packs) ? packs : [packs]).find((p) => p?.id === R.packId);
  const early = now.getTime() < R.startUtc;
  // The pack view a staff preview passes in already carries tonight's sale (store state reads it at the preview time).
  if (!gold) return null;
  // A staff preview before 6 PM shows tonight's deals: read the events live at the window's first minute straight from
  // the table (never through the events cache, which must stay keyed to the real time).
  let sparks = 1, spinMin = 0, salePct = Number(gold.salePct) || 0, xp = Number(gold.saleXp) > 1 ? Number(gold.saleXp) : 0;
  if (early) {
    const at = new Date(R.startUtc + 60_000);
    const rows = await db.siteEvent.findMany({ where: { startsAt: { lte: at }, endsAt: { gt: at }, kind: { in: ["double_sparks", "topup_spin", "pack_sale", "double_xp"] } }, select: { kind: true, multiplier: true, packId: true } }).catch(() => []);
    const best = (k: string, pack: boolean) => Math.max(0, ...rows.filter((r) => r.kind === k && (pack ? !r.packId || r.packId === R.packId : !r.packId)).map((r) => r.multiplier));
    sparks = best("double_sparks", false); spinMin = best("topup_spin", false); salePct = best("pack_sale", true); xp = best("double_xp", true);
  } else {
    const [s1, spin] = await Promise.all([eventMultiplier(db, "double_sparks", now).catch(() => 1), liveEvent(db, "topup_spin", now).catch(() => null)]);
    sparks = s1; spinMin = spin ? spin.multiplier : 0;
  }
  return {
    id: R.id,
    name: R.name,
    packName: R.packName,
    theme: R.theme,
    packId: R.packId,
    goal: R.goal,
    bitbot: { id: R.bitbot, name: R.bitbotName, art: R.bitbotArt },
    startsAt: new Date(R.startUtc).toISOString(),
    endsAt: new Date(R.endUtc).toISOString(),
    preview: early,
    deals: {
      salePct,
      xp: xp > 1 ? xp : 0,
      sparks: sparks > 1 ? sparks : 0,
      spinMinDollars: spinMin,
    },
  };
}

/** Paid openings of the rush's pack in its window, from openings already loaded for the account (Gold Rush by default). */
export function goldRushProgress(openings: { packId: string; priceBits: number; demo: boolean; reversedAt: Date | null; createdAt: Date }[], rush: Pick<Rush, "packId" | "startUtc" | "endUtc"> = GOLD_RUSH) {
  return openings.filter((o) => o.packId === rush.packId && o.priceBits > 0 && !o.demo && !o.reversedAt && o.createdAt.getTime() >= rush.startUtc && o.createdAt.getTime() < rush.endUtc).length;
}
