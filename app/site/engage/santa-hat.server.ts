// Santa Hat (Trevor, Dec 4 2026: "an exclusive santa hat to put on your player icon that can only be obtained by
// opening X packs during the holiday event and it earns a badge as well"; Dec 4 10:12 PM CT he picked 25 paid packs,
// any pack). It's a mission (missions.server.ts) so progress, the claim and the badge reuse the mission system:
// claiming it records SiteMissionClaim(customerId, SANTA_HAT.id), and that claim is what puts the hat on the icon.
// - Counts paid openings (any pack, each pack of a multi-buy) from SANTA_HAT.startUtc to SANTA_HAT.endUtc.
//   Demo Openings, free openings and staff-reversed openings never count. A reversal after claiming doesn't take it back.
// - Permanent once claimed, never sold, never given for Sparks, Cardbits or a plan. Cosmetic only.
import type { PrismaClient } from "@prisma/client";
import { SEASON } from "../core/season.server";
import { withHat } from "../../lib/cardbit-levels";
import { SITE_REWARDS_SHOP } from "../../lib/cardbit-flags.server";

export const SANTA_HAT = {
  id: "winter-santa-hat-2026",
  goal: 25,
  startUtc: SEASON.startUtc, // Dec 1 2026, 12:00 AM CT
  endUtc: Date.UTC(2027, 0, 1, 6), // through Dec 31 2026, 11:59 PM CT
} as const;

export const inHatWindow = (at: Date) => at.getTime() >= SANTA_HAT.startUtc && at.getTime() < SANTA_HAT.endUtc;

/** Looks a member can turn off in Customize (Trevor, Dec 4 2026: earned looks go on automatically, and nobody is ever
 *  forced to wear one). Stored in CardbitProfile.hideLooks. */
export const LOOKS = ["santa-hat", "winter-scarf"] as const;
export type Look = (typeof LOOKS)[number];
export const isLook = (v: unknown): v is Look => typeof v === "string" && (LOOKS as readonly string[]).includes(v);

/** Who earned the Santa Hat (claimed the mission), whether or not they wear it. */
export async function hatEarners(db: Pick<PrismaClient, "siteMissionClaim">, ids: string[]): Promise<Set<string>> {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Set();
  const rows = await db.siteMissionClaim.findMany({ where: { missionId: SANTA_HAT.id, customerId: { in: list } }, select: { customerId: true } }).catch(() => []);
  return new Set(rows.map((r) => r.customerId));
}
export type Hats = Set<string> & { noScarf: Set<string> };
/** Which of these customers wear the Santa Hat (earned and not hidden), plus `.noScarf`: who hid the Winter Scarf. */
export async function hatHolders(db: Pick<PrismaClient, "siteMissionClaim" | "cardbitProfile">, ids: string[]): Promise<Hats> {
  const list = [...new Set(ids.filter(Boolean))];
  const [earned, prefs] = await Promise.all([
    hatEarners(db, list),
    list.length ? db.cardbitProfile.findMany({ where: { shop: SITE_REWARDS_SHOP, customerId: { in: list }, NOT: { hideLooks: { isEmpty: true } } }, select: { customerId: true, hideLooks: true } }).catch(() => []) : [],
  ]);
  const hidden = (look: Look) => new Set(prefs.filter((p) => p.hideLooks.includes(look)).map((p) => p.customerId));
  const noHat = hidden("santa-hat");
  return Object.assign(new Set([...earned].filter((id) => !noHat.has(id))), { noScarf: hidden("winter-scarf") });
}
/** `{ noScarf: true }` for someone who hid the Winter Scarf (their icon shows no seasonal frame), else nothing. */
export const scarfField = (hats: Hats, id: string) => (hats.noScarf.has(id) ? { noScarf: true as const } : {});
/** The icon id with the Santa Hat on the BitBot for a holder ("<bitbot>[~<idle>]^hat", see app/lib/cardbit-levels.ts). */
export const hatIcon = (hats: Set<string>, id: string, iconId: string | null) => withHat(iconId, hats.has(id));
