// "The Tour So Far" on the staff page /new-buyer-offers: how many collectors opened the tour, where the others stopped, and how
// many paid afterwards. Read only; staff and test accounts are left out.
import type { PrismaClient } from "@prisma/client";
import { isTestEmail } from "../core/test-accounts.server";
import type { TourState } from "./tour.server";

const KEY = "site-tour:";
const STEP_NAMES = ["Opening Screen", "Your Card", "Packs", "Missions", "Spins", "Rewards"];

export type TourStats = { opened: number; finished: number; skipped: number; stopped: { step: string; count: number }[]; notNow: number; topUp: number; paid: number; paidCents: number };

function readState(value: string): TourState | null {
  try {
    const s = JSON.parse(value) as TourState | null;
    return s?.startedAt && Number.isInteger(s.step) ? s : null;
  } catch {
    return null;
  }
}

export async function tourStats(db: PrismaClient): Promise<TourStats> {
  const rows = await db.appValue.findMany({ where: { key: { startsWith: KEY } }, select: { key: true, value: true } });
  const states = new Map<string, TourState>();
  for (const r of rows) {
    const s = readState(r.value);
    if (s) states.set(r.key.slice(KEY.length), s);
  }
  const ids = [...states.keys()];
  const [people, rewards, topups] = await Promise.all([
    db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }),
    db.siteLockedBits.findMany({ where: { source: "tour", customerId: { in: ids } }, select: { customerId: true } }),
    db.siteTopup.findMany({ where: { customerId: { in: ids }, status: "CREDITED" }, select: { customerId: true, cents: true, createdAt: true } }),
  ]);
  const finished = new Set(rewards.map((r) => r.customerId));
  const out: TourStats = { opened: 0, finished: 0, skipped: 0, stopped: STEP_NAMES.map((step) => ({ step, count: 0 })), notNow: 0, topUp: 0, paid: 0, paidCents: 0 };
  for (const { id, email } of people) {
    const s = states.get(id);
    if (!s?.startedAt || isTestEmail(email)) continue;
    const start = new Date(s.startedAt);
    out.opened++;
    if (finished.has(id)) out.finished++;
    else {
      if (s.skippedAt) out.skipped++;
      if (out.stopped[s.step]) out.stopped[s.step].count++;
    }
    if (s.buyAt) out.topUp++;
    else if (s.doneAt) out.notNow++;
    const after = topups.filter((t) => t.customerId === id && t.createdAt >= start);
    if (after.length) out.paid++;
    out.paidCents += after.reduce((n, t) => n + t.cents, 0);
  }
  return out;
}

/** One paragraph for the staff page. */
export function tourStatsHtml(s: TourStats) {
  if (!s.opened) return "";
  const n = (v: number) => v.toLocaleString("en-US");
  const share = (v: number) => `${n(v)} (${Math.round((v / s.opened) * 100)}%)`;
  const left = s.stopped.filter((x) => x.count).map((x) => `${x.step} ${n(x.count)}`).join(", ");
  return (
    `<p><b>The Tour So Far:</b> ${n(s.opened)} opened it, ${share(s.finished)} finished, ${share(s.skipped)} skipped. ` +
    (left ? `Not finished, by step: ${left}. ` : "") +
    `On the last step, ${n(s.topUp)} tapped Top Up and ${n(s.notNow)} tapped Not Now. ` +
    `${share(s.paid)} bought Cardbits after opening it, $${n(Math.round(s.paidCents / 100))} in total.</p>`
  );
}
