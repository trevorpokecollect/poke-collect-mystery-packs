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

export const SANTA_HAT = {
  id: "winter-santa-hat-2026",
  goal: 25,
  startUtc: SEASON.startUtc, // Dec 1 2026, 12:00 AM CT
  endUtc: Date.UTC(2027, 0, 1, 6), // through Dec 31 2026, 11:59 PM CT
} as const;

export const inHatWindow = (at: Date) => at.getTime() >= SANTA_HAT.startUtc && at.getTime() < SANTA_HAT.endUtc;

/** Which of these customers wear the Santa Hat (claimed the mission). */
export async function hatHolders(db: Pick<PrismaClient, "siteMissionClaim">, ids: string[]): Promise<Set<string>> {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Set();
  const rows = await db.siteMissionClaim.findMany({ where: { missionId: SANTA_HAT.id, customerId: { in: list } }, select: { customerId: true } }).catch(() => []);
  return new Set(rows.map((r) => r.customerId));
}
/** The icon id with the Santa Hat on the BitBot for a holder ("<bitbot>[~<idle>]^hat", see app/lib/cardbit-levels.ts). */
export const hatIcon = (hats: Set<string>, id: string, iconId: string | null) => withHat(iconId, hats.has(id));
