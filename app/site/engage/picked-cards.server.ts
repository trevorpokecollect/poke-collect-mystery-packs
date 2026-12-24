/* Top cards staff put in a pack by hand (Trevor, Dec 24 2026: the slab top-up must never replace one; that night it had
   traded a hand-picked Pikachu ex, Grail's Mythic, for a slab). The permanent-slab clock and the nightly slab swap leave
   them alone. A Slab Invasion may still take the Mythic spot for the event: it puts the single back when it ends. */
import type { PrismaClient } from "@prisma/client";

/** Staff publish from the staff pages ("staff:<email>") or Card Broker ("cardbroker" / "cardbroker:<email>"). */
export const isStaffActor = (actor: string) => actor.startsWith("staff:") || actor === "cardbroker" || actor.startsWith("cardbroker:");

/** Which of these pooled copies went into their pool by a staff member's own restock (the latest time they went in).
 *  Staging notes and a card coming back after a chase held it out don't change who picked it. */
export async function staffPicked(db: PrismaClient, copyIds: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!copyIds.length) return out;
  const events = await db.siteCopyEvent.findMany({
    where: { copyId: { in: copyIds }, toStatus: "POOLED" },
    orderBy: { createdAt: "desc" },
    select: { copyId: true, actor: true, reason: true },
  });
  const seen = new Set<string>();
  for (const e of events) {
    if (seen.has(e.copyId) || /^(un)?staged /.test(e.reason) || /^restock v\d+: back in /.test(e.reason)) continue;
    seen.add(e.copyId);
    if (isStaffActor(e.actor)) out.add(e.copyId);
  }
  return out;
}
