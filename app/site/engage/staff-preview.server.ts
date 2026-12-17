/**
 * Staff preview of tonight's events (Trevor, Dec 16 2026 1:01 PM CT: "Add all of the event features to the staff
 * website"). From noon CT until the Gold Rush night opens at 6 PM CT, staff and company test accounts (isTestEmail) see
 * the site as it will be at 6:01 PM: the events bar (Gold sale, Gold Double XP, Free Pack Spin), the Gold sale price
 * (and they are charged it, so price shown = price paid), the Buy window spin line, a Free Pack Spin after a $20+
 * top-up made in the preview, and the Gold Rush bar. Customers are unaffected; after 6 PM everyone sees the real thing.
 */
import { isTestEmail } from "../core/test-accounts.server";
import { GOLD_RUSH } from "./missions.server";

export const PREVIEW_LEAD_MS = 6 * 3600_000;

/** Event nights staff can preview from 6 h before the start: Gold Rush (Dec 16 2026) and the Japanese Pack sale
 * (Thu Dec 17 2026 6 PM CT = Dec 18 00:00Z, Trevor: "JP special only"). Add the next night's start here. */
export const STAFF_PREVIEW_STARTS = [GOLD_RUSH.startUtc, Date.UTC(2026, 11, 18, 0, 0, 0)];

/** The moment a staff account sees, or null for everyone else and outside the preview hours. */
export function staffPreviewAt(email: string | null | undefined, now = new Date()): Date | null {
  if (!email || !isTestEmail(email)) return null;
  const t = now.getTime();
  const start = STAFF_PREVIEW_STARTS.find((s) => t >= s - PREVIEW_LEAD_MS && t < s);
  return start == null ? null : new Date(start + 60_000);
}

/** Start of the preview hours (a staff top-up after this counts for the Free Pack Spin preview). */
export const previewFrom = () => new Date(GOLD_RUSH.startUtc - PREVIEW_LEAD_MS);
