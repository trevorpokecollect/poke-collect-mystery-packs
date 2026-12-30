// Holiday Tree (Trevor, Dec 5 2026: "just have each pack give an ornament"). Every paid pack opening, any pack, hangs
// the next ornament on the member's tree on Rewards. Ornaments come in a fixed order and never repeat; 12 fill the
// tree. Filling it finishes the Full Tree mission (missions.server.ts), and claiming that unlocks Baublebit, an
// exclusive BitBot (app/lib/cardbit-levels.ts ICONS, `mission`) plus the Full Tree badge.
// - Counts the same openings as the Santa Hat (paid, non-demo, not reversed, Dec 1–Dec 31 2026 CT), so the tree is
//   just how many of those a member has, capped at 12. A reversal takes its ornament off; a claimed reward stays.
// - Cosmetic only: ornaments are never sold and give no Cardbits, Sparks or cards.
import type { PrismaClient } from "@prisma/client";
import { SANTA_HAT } from "./santa-hat.server";

export const ORNAMENTS = [
  { id: "frost-bauble", name: "Frost Bauble" },
  { id: "peppermint", name: "Peppermint" },
  { id: "gold-bell", name: "Gold Bell" },
  { id: "snowflake", name: "Snowflake" },
  { id: "pinecone", name: "Pinecone" },
  { id: "candy-cane", name: "Candy Cane" },
  { id: "gingerbread-bot", name: "Gingerbread Bot" },
  { id: "mini-pack", name: "Mini Pack" },
  { id: "gift-box", name: "Gift Box" },
  { id: "snow-globe", name: "Snow Globe" },
  { id: "holly", name: "Holly Sprig" },
  { id: "top-star", name: "Top Star" },
] as const;

export const HOLIDAY_TREE = {
  id: "winter-full-tree-2026",
  goal: ORNAMENTS.length,
  startUtc: SANTA_HAT.startUtc,
  endUtc: SANTA_HAT.endUtc,
  bitbot: "baublebit",
} as const;

export const ornamentUrl = (id: string) => `/site/img/holiday/ornaments/${id}.svg`;
const inTreeWindow = (at: Date) => at.getTime() >= HOLIDAY_TREE.startUtc && at.getTime() < HOLIDAY_TREE.endUtc;

/** Paid openings that count toward the tree (same rule as the Santa Hat). */
export async function treeOpenings(db: Pick<PrismaClient, "siteOpening">, customerId: string) {
  return db.siteOpening.count({
    where: { customerId, demo: false, reversedAt: null, priceBits: { gt: 0 }, createdAt: { gte: new Date(HOLIDAY_TREE.startUtc), lt: new Date(HOLIDAY_TREE.endUtc) } },
  });
}

/** The Rewards tree: which ornaments hang, the next one, and whether Baublebit is claimed. Once the window ends it
 *  shows only to members with a full tree they haven't claimed yet, and goes away when they claim (Trevor, Dec 30 2026:
 *  hidden from January 1 for everyone with nothing left to claim). Baublebit and the badge stay on the account. */
export async function treeView(db: Pick<PrismaClient, "siteOpening" | "siteMissionClaim">, customerId: string, at = new Date()) {
  const [opened, claim] = await Promise.all([
    treeOpenings(db, customerId),
    db.siteMissionClaim.findUnique({ where: { customerId_missionId: { customerId, missionId: HOLIDAY_TREE.id } } }).catch(() => null),
  ]);
  const open = inTreeWindow(at);
  const hung = Math.min(HOLIDAY_TREE.goal, opened);
  if (!open && (claim || hung < HOLIDAY_TREE.goal)) return null;
  return {
    open,
    hung,
    goal: HOLIDAY_TREE.goal,
    ornaments: ORNAMENTS.map((o, i) => ({ id: o.id, name: o.name, url: ornamentUrl(o.id), on: claim ? true : i < hung })),
    next: hung < HOLIDAY_TREE.goal ? ORNAMENTS[hung].name : null,
    full: Boolean(claim) || hung >= HOLIDAY_TREE.goal,
    claimed: Boolean(claim),
    endsUtc: HOLIDAY_TREE.endUtc,
  };
}

/** Ornaments a member's latest openings just hung (for the pack results line): before = tree count before these
 *  openings, added = paid openings just made. Returns the names, or [] when the tree was already full. */
export function ornamentsHung(before: number, added: number) {
  const from = Math.min(HOLIDAY_TREE.goal, before);
  const to = Math.min(HOLIDAY_TREE.goal, before + added);
  return ORNAMENTS.slice(from, to).map((o) => o.name);
}
export { inTreeWindow };
