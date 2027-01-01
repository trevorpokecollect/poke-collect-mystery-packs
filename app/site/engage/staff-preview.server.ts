/**
 * Staff preview of tonight's events (Trevor, Dec 16 2026 1:01 PM CT: "Add all of the event features to the staff
 * website"). From noon CT until the Gold Rush night opens at 6 PM CT, staff and company test accounts (isTestEmail) see
 * the site as it will be at 6:01 PM: the events bar (Gold sale, Gold Double XP, Free Pack Spin), the Gold sale price
 * (and they are charged it, so price shown = price paid), the Buy window spin line, a Free Pack Spin after a $20+
 * top-up made in the preview, and the Gold Rush bar. Customers are unaffected; after 6 PM everyone sees the real thing.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { isTestEmail } from "../core/test-accounts.server";
import { GOLD_RUSH } from "./missions.server";

// 8 h (Dec 17 2026): staff can see the 6 PM night from 10 AM CT, while a daytime event still runs.
export const PREVIEW_LEAD_MS = 8 * 3600_000;
// 15 h (Dec 26 2026): the Free Pack Chance and the chases start at 10 AM CT, so staff can check them the evening before.
export const LONG_PREVIEW_MS = 15 * 3600_000;
const LONG_PREVIEW_KINDS = ["free_pack_chance", "grail_ticket"];

/** Event nights staff can preview from 6 h before the start: Gold Rush (Dec 16 2026) and the Japanese Pack sale
 * (Thu Dec 17 2026 6 PM CT = Dec 18 00:00Z, Trevor: "JP special only"). Add the next night's start here. */
// A function, not a list: missions.server.ts can still be loading when this file is (an import loop).
export const staffPreviewStarts = () => [GOLD_RUSH.startUtc, Date.UTC(2026, 11, 18, 0, 0, 0)];

/* Every event previews for staff (Trevor, Dec 17 2026: "make it active for staff accounts. That's how I want to do all
   previews from now on"): the start of any SiteEvent starting within the next 6 h joins the list above, read from the
   database at most once a minute (loadStaffPreviewStarts, called before staffPreviewAt by the state, events and
   checkout routes). The latest upcoming start wins (Trevor, Dec 17 2026: once a daytime event's preview looked good,
   "next we need to make the staff accounts see what tonight will look like"); events already live stay live for staff too (callers merge). */
// Double Giveaway Entries (giveaway_entries) has its own 36 h staff preview (giveaway-boost.server.ts) and stays out of
// this list, so a weekend event never moves staff's whole-site preview past tonight's events.
let dynamicStarts: { at: number; lead: number }[] = [];
let loadedAt = 0;
export async function loadStaffPreviewStarts(db: PrismaClient | Prisma.TransactionClient, now = new Date()) {
  if (Date.now() - loadedAt < 60_000) return;
  loadedAt = Date.now();
  try {
    const rows = await db.siteEvent.findMany({ where: { startsAt: { gt: now, lte: new Date(now.getTime() + LONG_PREVIEW_MS) }, endsAt: { gt: now }, kind: { not: "giveaway_entries" } }, select: { startsAt: true, kind: true }, take: 50 });
    dynamicStarts = rows.map((r) => ({ at: r.startsAt.getTime(), lead: LONG_PREVIEW_KINDS.includes(r.kind) ? LONG_PREVIEW_MS : PREVIEW_LEAD_MS }));
  } catch {
    /* keep the last list */
  }
}

/** The moment a staff account sees, or null for everyone else and outside the preview hours. */
/* Preview pause (Trevor, Dec 17 2026 12:47 PM CT: "bring the staff preview back to normal" so staff can rehearse the
   Crown/Sapphire launch on the live site): no event preview for staff until tonight's 6 PM CT start; events still start
   for everyone on time. SITE_STAFF_PREVIEW=off turns previews off entirely. */
export const PREVIEW_PAUSED = [Date.UTC(2026, 11, 17, 18, 45, 0), Date.UTC(2026, 11, 18, 0, 0, 0)] as const;

export function staffPreviewAt(email: string | null | undefined, now = new Date()): Date | null {
  if (!email || !isTestEmail(email)) return null;
  if (process.env.SITE_STAFF_PREVIEW === "off") return null;
  const t = now.getTime();
  if (t >= PREVIEW_PAUSED[0] && t < PREVIEW_PAUSED[1]) return null;
  const starts = [...staffPreviewStarts().map((at) => ({ at, lead: PREVIEW_LEAD_MS })), ...dynamicStarts].filter((s) => t >= s.at - s.lead && t < s.at).sort((a, b) => b.at - a.at);
  return starts.length ? new Date(starts[0].at + 60_000) : null;
}

/** Start of the preview hours (a staff top-up after this counts for the Free Pack Spin preview). */
export const previewFrom = () => new Date(GOLD_RUSH.startUtc - PREVIEW_LEAD_MS);
