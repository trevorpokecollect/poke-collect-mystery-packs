// Double Giveaway Entries event (Trevor, Dec 17 2026: "For this weekend, let's run a promotion on bonus giveaway entries on
// Cardbits since we have better giveaways").
//
// SiteEvent kind giveaway_entries: multiplier = 2 or 3. While it runs, a Cardbits top-up credited during the event earns
// that many times the Daily Giveaway's paid rate (10 per 100 purchased Cardbits -> 20 at 2x). To keep the free method
// equal (Official Rules B3: a postcard = the entries of a 1,000 Cardbits purchase), a Mail-In postcard logged in any Entry
// Period that the event touches gets the same multiplier. Free online entries (daily, share, social, Whatnot) don't change.
// The hours marked `all` in mew-mode.ts (Dec 30 2026) double the free online entries as well, in both giveaways.
// Bonus Cardbits, prizes and buybacks still earn no entries (siteFundEntries only sees the paid amount).
//
// Staff preview (Trevor, Dec 17 2026: previews = live, active for staff accounts only): staff and test accounts see an
// upcoming event in the giveaway window and the bar above the packs up to 36 h before it starts. Preview is display only;
// entries are credited only while the event is really live. This kind stays out of loadStaffPreviewStarts, so a weekend
// event never pulls staff's view of tonight's events forward to its start.
import type { Prisma, PrismaClient } from "@prisma/client";
import { liveEvent } from "../engage/events.server";
import { drawWindow } from "../../giveaway/rules";
import { isTestEmail } from "../core/test-accounts.server";
import { MEW_DOUBLE_HOURS, doubleAll } from "./mew-mode";

type Db = PrismaClient | Prisma.TransactionClient;

export const BOOST_KIND = "giveaway_entries" as const;
export const BOOST_PREVIEW_MS = 36 * 3600_000;
const clampX = (m: number) => Math.min(3, Math.max(1, Math.round(m)));

/** Multiplier for paid entries credited at `at` (fresh read: entries path). 1 when no event runs. */
export async function paidBoost(db: Db, at = new Date()) {
  const ev = await liveEvent(db, BOOST_KIND, at, { fresh: true });
  return Math.max(doubleAll(at.getTime()) ? 2 : 1, ev ? clampX(ev.multiplier) : 1);
}

/** Multiplier for a Mail-In postcard counted in the Entry Period of drawing `day`: the biggest event touching that period. */
export async function periodBoost(db: Db, day: string) {
  const { opensAt, closesAt } = drawWindow(new Date(Date.parse(day + "T12:00:00Z")));
  const rows = await db.siteEvent.findMany({ where: { kind: BOOST_KIND, startsAt: { lt: closesAt }, endsAt: { gt: opensAt } }, select: { multiplier: true } });
  const all = MEW_DOUBLE_HOURS.some((w) => w.all && w.from < closesAt.getTime() && w.to > opensAt.getTime()) ? 2 : 1;
  return rows.reduce((m, r) => Math.max(m, clampX(r.multiplier)), all);
}

export type BoostView = { id: string; multiplier: number; title: string; startsAt: string; endsAt: string; live: boolean; preview: boolean; all?: true };

let shared: { at: number; ev: Ev | null } | null = null; // customers' read, 30 s (store state is a hot path)
type Ev = { id: string; multiplier: number; title: string; startsAt: Date; endsAt: Date };
export const clearBoostCache = () => { shared = null; };
/** The event the giveaway window and the bar above the packs show: the live one, or for staff an upcoming one (36 h). */
export async function boostView(db: Db, email: string | null | undefined, now = new Date()): Promise<BoostView | null> {
  // SITE_STAFF_PREVIEW=off (Trevor, Dec 17 2026: staff see exactly what customers see) turns this preview off too.
  const staff = !!email && isTestEmail(email) && process.env.SITE_STAFF_PREVIEW !== "off";
  // Every action counts twice in both giveaways (mew-mode.ts, Dec 30 2026): no SiteEvent, the hours are in the Official Rules.
  const all = MEW_DOUBLE_HOURS.find((w) => w.all && now.getTime() < w.to && now.getTime() >= w.from - (staff ? BOOST_PREVIEW_MS : 0));
  if (all) return { ...view({ id: `double-all-${all.day}`, multiplier: 2, title: "Double Giveaway Entries", startsAt: new Date(all.from), endsAt: new Date(all.to) }, now), all: true };
  const real = Math.abs(now.getTime() - Date.now()) < 5_000;
  let ev: Ev | null;
  if (!staff && real && shared && Date.now() - shared.at < 30_000) ev = shared.ev;
  else {
    // Customers: the next event starting within 30 s too, so the cached read flips on at its start time.
    ev = await db.siteEvent.findFirst({
      where: { kind: BOOST_KIND, endsAt: { gt: now }, startsAt: { lte: new Date(now.getTime() + (staff ? BOOST_PREVIEW_MS : 30_000)) } },
      orderBy: [{ startsAt: "asc" }],
      select: { id: true, multiplier: true, title: true, startsAt: true, endsAt: true },
    });
    if (!staff && real) shared = { at: Date.now(), ev };
  }
  if (ev && !staff && ev.startsAt > now) return null;
  if (ev && ev.endsAt <= now) return null;
  return ev ? view(ev, now) : null;
}
const view = (ev: Ev, now: Date): BoostView => {
  const live = ev.startsAt <= now;
  return { id: ev.id, multiplier: clampX(ev.multiplier), title: ev.title, startsAt: ev.startsAt.toISOString(), endsAt: ev.endsAt.toISOString(), live, preview: !live };
};
