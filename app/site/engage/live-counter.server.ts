// Live pack opening counter (Trevor, Dec 9 2026: "turn it on at 4pm CT through midnight every day").
// Trevor picked "Packs opened today" (Dec 9 2026). The home page's "Live" pill on Live Pulls reads
//   "Live · 1,240 Packs Opened Today"
// and the pack page's Recent Pulls heading gets the same tally. The number is real: packs opened since midnight Central. Demo Openings, reversed openings and staff/company accounts never count. Free Welcome Packs
// and packs bought with bonus Cardbits are real openings by real collectors, so they count.
// Schedule: SITE_LIVE_COUNTER = "16-24" (default: 4 PM to midnight Central, end hour exclusive), any "H-H" range,
// "always" or "off". Outside the window the API says { on: false } and the pill isn't shown.
import type { PrismaClient } from "@prisma/client";
import { promoIneligibleEmail } from "../shipping/staff.server";

const DEFAULT_HOURS = "16-24";

/** Central wall-clock parts for an instant. */
function centralParts(at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: n("year"), mo: n("month"), d: n("day"), h: n("hour") % 24, mi: n("minute"), s: n("second") };
}

/** Start of the Central day containing `at` (handles daylight-saving days). */
export function centralMidnight(at = new Date()) {
  const p = centralParts(at);
  // Guess with the current offset, then correct once if midnight sat on the other side of a DST change.
  const wallNow = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  const offset = wallNow - Math.floor(at.getTime() / 1000) * 1000;
  let guess = Date.UTC(p.y, p.mo - 1, p.d) - offset;
  const q = centralParts(new Date(guess));
  if (q.h !== 0) guess -= (q.h > 12 ? q.h - 24 : q.h) * 3_600_000;
  return new Date(guess);
}

/** Parsed schedule: null = off, "always", or [startHour, endHour) in Central time. */
export function counterSchedule(env: NodeJS.ProcessEnv = process.env): null | "always" | [number, number] {
  const raw = (env.SITE_LIVE_COUNTER ?? DEFAULT_HOURS).trim().toLowerCase();
  if (raw === "off" || raw === "0" || raw === "false") return null;
  if (raw === "always" || raw === "on") return "always";
  const m = /^(\d{1,2})\s*-\s*(\d{1,2})$/.exec(raw);
  const range = m ? [Number(m[1]), Number(m[2])] as [number, number] : (DEFAULT_HOURS.split("-").map(Number) as [number, number]);
  const [a, b] = range;
  if (a < 0 || a > 23 || b < 1 || b > 24 || a === b) return DEFAULT_HOURS.split("-").map(Number) as [number, number];
  return [a, b];
}

/** Is the counter showing at `at`? Ranges may wrap past midnight (e.g. "20-2"). */
export function counterOn(at = new Date(), env: NodeJS.ProcessEnv = process.env) {
  const s = counterSchedule(env);
  if (!s) return false;
  if (s === "always") return true;
  const h = centralParts(at).h;
  const [a, b] = s;
  return a < b ? h >= a && h < b : h >= a || h < b;
}

/** Real openings since `since`, grouped by collector, staff/company accounts removed. */
async function openingsSince(db: PrismaClient, since: Date) {
  const rows = await db.siteOpening.groupBy({ by: ["customerId"], where: { demo: false, reversedAt: null, createdAt: { gte: since } }, _count: { _all: true } });
  if (!rows.length) return rows;
  const staff = new Set(
    (await db.siteCustomer.findMany({ where: { id: { in: rows.map((r) => r.customerId) } }, select: { id: true, email: true } }))
      .filter((c) => promoIneligibleEmail(c.email)).map((c) => c.id),
  );
  return rows.filter((r) => !staff.has(r.customerId));
}

export type LiveCounter = { on: false } | { on: true; today: number };

/** The counter's numbers, or { on: false } outside the schedule (no database reads then). */
export async function liveCounter(db: PrismaClient, at = new Date(), env: NodeJS.ProcessEnv = process.env): Promise<LiveCounter> {
  if (!counterOn(at, env)) return { on: false };
  const today = await openingsSince(db, centralMidnight(at));
  return { on: true, today: today.reduce((a, r) => a + r._count._all, 0) };
}
