// Massive Restock banner above the packs (Trevor, Dec 29 2026: "Let's make a banner on the website for massive restocks").
//
// SiteEvent kind big_restock: staff switch it on for a day with a lot of new cards. multiplier = how many hours before the
// event's start a listing still counts as new (18 on an event that starts at 6 PM = everything listed since midnight).
// Cards listed while it runs count too. The banner only ever shows new cards that are in a pack right now: a card that is
// pulled drops off by itself and the next best one takes its place, and with fewer than MIN_CARDS left the banner hides.
// Nothing else changes: no odds, prices, pools or rewards.
import type { Prisma, PrismaClient } from "@prisma/client";
import { liveEvent } from "../engage/events.server";
import { memo } from "../core/memo.server";

type Db = PrismaClient | Prisma.TransactionClient;
type Card = { id: string; name?: string | null; image?: string | null; kind?: string; grader?: string | null; grade?: string | null; priceBits?: number | null; catalogId?: string | null; editionId?: string | null };
type Pack = { id: string; remaining: number; staffTest?: boolean; cards: Card[] };

export const MIN_CARDS = 3;
export const MAX_CARDS = 6;

/** "Zapdos ex - 202/165" and "Eevee & Snorlax GX (Secret)" as a person would say them. */
export const shortName = (name: string) => name.replace(/\s*[([][^)\]]*[)\]]/g, "").replace(/\s+-\s+[A-Z0-9/-]*\d[A-Z0-9/-]*$/i, "").replace(/\s+/g, " ").trim();

/** "CGC" + "10 Pristine" = "CGC Pristine 10"; "PSA" + "10" = "PSA 10". */
export const gradeText = (grader?: string | null, grade?: string | null) => {
  const m = /^(\d+(?:\.\d)?)\s+(.+)$/.exec(String(grade ?? "").trim());
  return [grader, m ? `${m[2]} ${m[1]}` : grade].filter(Boolean).join(" ").trim();
};

/** The most valuable new cards and slabs in the packs a visitor can buy, one of each printing, each with its own pack. */
export function pickNew(packs: Pack[], isNew: Set<string>, max = MAX_CARDS) {
  const byCopy = new Map<string, { c: Card; packId: string }>();
  for (const p of packs) {
    if (p.staffTest || !(p.remaining > 0)) continue;
    for (const c of p.cards) {
      if (!isNew.has(c.id) || !c.image || (c.kind ?? "card") === "sealed") continue;
      // Packs can share a card (Chase, Crown, Collector): link to the pack it belongs to when that one is on sale.
      if (!byCopy.has(c.id) || c.editionId === p.id) byCopy.set(c.id, { c, packId: p.id });
    }
  }
  const seen = new Set<string>();
  return [...byCopy.values()]
    .sort((a, b) => (b.c.priceBits ?? 0) - (a.c.priceBits ?? 0) || (a.c.id < b.c.id ? -1 : 1))
    .filter(({ c }) => { const k = shortName(c.name ?? "").toLowerCase(); return !!k && !seen.has(k) && !!seen.add(k); })
    .slice(0, max)
    .map(({ c, packId }) => ({ id: c.id, name: shortName(c.name ?? ""), image: c.image as string, slab: c.kind === "slab", ...(c.kind === "slab" ? { grade: gradeText(c.grader, c.grade) } : {}), packId }));
}

/** What the banner shows, or null (no event, or too few new cards left in packs). */
export async function bigRestockView(db: Db, packs: Pack[], now = new Date()) {
  const ev = await liveEvent(db, "big_restock", now);
  if (!ev) return null;
  const since = new Date(ev.startsAt.getTime() - Math.max(0, ev.multiplier) * 3600_000);
  const ids = await memo(`restock/new:${ev.id}`, { ttlMs: 60_000, maxStaleMs: 300_000 }, async () =>
    (await db.siteCopy.findMany({ where: { status: "POOLED", kind: { in: ["card", "slab"] }, createdAt: { gte: since } }, select: { id: true } })).map((r) => r.id));
  const cards = pickNew(packs, new Set(ids));
  return cards.length >= MIN_CARDS ? { id: ev.id, title: ev.title, endsAt: ev.endsAt.toISOString(), cards } : null;
}
