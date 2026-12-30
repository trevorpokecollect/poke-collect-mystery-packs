import type { PrismaClient } from "@prisma/client";
import { FRIDAY_ID, fridayAnnounced } from "./core/friday";
import { MADNESS_ID, madnessAnnounced } from "./core/madness";

/**
 * /packs/<id> for a pack that was sold and has since ended or gone off sale (e.g. /packs/chase): the page says
 * "This Pack Has Ended" with a way back to Shop Packs instead of "Page Unavailable" (Trevor, Dec 11 2026).
 * A pack counts as ended when it is not on sale now (switched off, or its limited run is over) and it was really
 * sold: its limited run ended, or it has a non-demo opening. Staff Test packs and never-launched drafts stay unknown,
 * so nothing about them shows. Returns the pack's title, or null.
 * Monday Madness comes back every week, so between Mondays its page says that instead (cardbit-storefront.js), and before its
 * first Monday opens nothing shows, also when staff have already opened one (Dec 28 2026). Friday Five, the same (Dec 30 2026).
 */
export async function endedPackTitle(db: Pick<PrismaClient, "sitePack" | "siteOpening">, id: string, now = new Date()): Promise<string | null> {
  if (!/^[a-z0-9-]{1,64}$/.test(id)) return null;
  const pack = await db.sitePack.findUnique({ where: { id }, select: { title: true, active: true, staffTest: true, kind: true, limitedUntil: true } });
  if (!pack || pack.staffTest || pack.kind !== "pack") return null;
  const runOver = !!pack.limitedUntil && pack.limitedUntil.getTime() <= now.getTime();
  if (pack.active && !runOver) return null;
  if (id === MADNESS_ID) return madnessAnnounced(now) ? pack.title : null;
  if (id === FRIDAY_ID) return fridayAnnounced(now) ? pack.title : null;
  if (runOver) return pack.title;
  return (await db.siteOpening.findFirst({ where: { packId: id, demo: false }, select: { id: true } })) ? pack.title : null;
}
