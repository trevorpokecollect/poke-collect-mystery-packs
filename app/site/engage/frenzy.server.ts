// Chase Frenzy bar above the packs (Trevor, Dec 23 2026: "Is there a banner for the chase frenzy?" -> "Yeah").
// Read-only: it lists the night's timed chases straight from SITE_BOX_HUNT (spotlightEvents), so the bar can never name a
// chase that isn't loaded, and drops one that was sold, skipped or canceled. The rounds, clock and "Pulled" marks are
// drawn by the storefront (frenzyBar). SITE_FRENZY_BAR=off hides it without a code change.
import type { PrismaClient } from "@prisma/client";
import { sealedCutPicture } from "../core/box-cutout.server";
import { spotlightEvents, type SpotlightStatus } from "./spotlight.server";

type Env = Record<string, string | undefined>;
type Db = Pick<PrismaClient, "appValue" | "siteCopy">;

/** The bar shows this long before the first chase (it says when it starts and what's coming). */
export const LEAD_MS = 12 * 3600_000;
/** The nights that get the bar: every chase whose id starts with the prefix. Other timed chases stay bar-free. */
export const FRENZIES: readonly { prefix: string; title: string; leadMs?: number }[] = [
  { prefix: "chase-2026-12-23-", title: "Chase Frenzy" },
  // Christmas Eve, 8 and 9 PM CT, under the Golden Ticket bar. Shows from 6 PM (Trevor, Dec 24 2026: "too many banners if
  // we keep the chase frenzy up all day. Probably just start it around 6pm").
  { prefix: "chase-2026-12-24-", title: "Chase Frenzy", leadMs: 2 * 3600_000 },
  // Trevor, Dec 25 2026 5:13 PM CT: "Let's do a chase every 2 hours all day, focusing mostly on collector pack". 10 AM to
  // midnight; the bar shows from 8 AM.
  { prefix: "chase-2026-12-26-", title: "New Chase Every 2 Hours", leadMs: 2 * 3600_000 },
];

export type FrenzyChase = { id: string; label: string; packId: string; image: string | null; kind: string; startsAt: string; endsAt: string; state: "soon" | "live" | "found" };
export type FrenzyView = { title: string; startsAt: string; endsAt: string; chases: FrenzyChase[] };

export async function frenzyView(db: Db, now = new Date(), env: Env = process.env): Promise<FrenzyView | null> {
  if ((env.SITE_FRENZY_BAR || "on").trim().toLowerCase() === "off") return null;
  const t = now.getTime();
  for (const f of FRENZIES) {
    const events = spotlightEvents(env).filter((e) => e.id.startsWith(f.prefix));
    if (!events.length) continue;
    const start = Math.min(...events.map((e) => Date.parse(e.startsAt))), end = Math.max(...events.map((e) => Date.parse(e.endsAt)));
    if (t < start - (f.leadMs ?? LEAD_MS) || t >= end) continue;
    const [copies, rows] = await Promise.all([
      db.siteCopy.findMany({ where: { id: { in: events.map((e) => e.copyId) } }, select: { id: true, name: true, kind: true, image: true, photos: true, renderFront: true, status: true, ownerId: true } }),
      db.appValue.findMany({ where: { key: { in: events.map((e) => "cardbit-site:spotlight:" + e.id) } } }),
    ]);
    const status = new Map<string, SpotlightStatus>();
    for (const r of rows) { try { const s = JSON.parse(r.value) as { id: string; status: SpotlightStatus }; status.set(s.id, s.status); } catch { /* skip */ } }
    const chases = events.flatMap((e): FrenzyChase[] => {
      const c = copies.find((x) => x.id === e.copyId), s = status.get(e.id);
      if (!c || s === "CANCELED" || s === "SKIPPED") return [];
      // Not started yet: only a copy that's still free (a chase single can sell in the Card Shop first).
      if (!s && (c.ownerId || !["DRAFT", "FOR_SALE"].includes(c.status))) return [];
      // Same picture order as the chase's own page (chasePicture): a slab's render, then its photo, then the card.
      const photo = Array.isArray(c.photos) && typeof c.photos[0] === "string" ? c.photos[0] : null;
      const image = c.kind === "slab" ? c.renderFront?.replace(/\/still\.png$/, "/still.webp") ?? photo ?? c.image : sealedCutPicture(c.image, c.kind);
      return [{ id: e.id, label: e.label, packId: e.packId, image, kind: c.kind, startsAt: e.startsAt, endsAt: e.endsAt, state: s === "FOUND" ? "found" : s === "LIVE" ? "live" : "soon" }];
    });
    if (!chases.length) continue;
    return { title: f.title, startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(), chases };
  }
  return null;
}
