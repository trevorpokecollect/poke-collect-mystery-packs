// "The Tour So Far" on the staff page /new-buyer-offers: how many collectors opened the tour, where the others stopped, and how
// many paid afterwards, with how far the ones who tapped Top Up got in the Buy window. "Double Cardbits So Far" next to it: what
// that offer itself sold, apart from everything else sold in the same hours. Read only; staff and test accounts are left out.
import type { PrismaClient } from "@prisma/client";
import { isTestEmail } from "../core/test-accounts.server";
import type { Steps } from "../payments/checkout-steps.server";
import { bankCheckFrom, inOfferHalf, offerMode, firstHourFrom } from "./buyer-offers";
import { doubleOffer } from "./first-double.server";
import { FIRST_TOPUP_KEY } from "./first-topup.server";
import type { TourState } from "./tour.server";

const KEY = "site-tour:";
const STEP_NAMES = ["Opening Screen", "Your Card", "Packs", "Missions", "Spins", "Rewards"];

/** Everyone who tapped Top Up on the last step, counted once at the furthest point they reached. `amounts` = the last amount each
 *  one had in the window; `leftSeconds` = half of those who closed it without trying to pay did so within this time. */
export type BuyWindow = { none: number; left: number; card: number; tried: number; failed: number; paid: number; leftSeconds: number | null; amounts: { cents: number; count: number }[]; errors: { msg: string; count: number }[] };
export type TourStats = { buy: BuyWindow; opened: number; finished: number; skipped: number; stopped: { step: string; count: number }[]; notNow: number; topUp: number; askedBack: number; askedBackPaid: number; paid: number; paidCents: number };

type WindowRow = { cents: number; status: string; createdAt: Date; checkoutSteps: unknown };
const count = <K,>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);
const biggest = <K,>(m: Map<K, number>) => [...m].sort((a, b) => b[1] - a[1]);

/** One entry per person: the Buy windows they opened after tapping Top Up, oldest first. */
export function buyWindow(people: WindowRow[][]): BuyWindow {
  const out: BuyWindow = { none: 0, left: 0, card: 0, tried: 0, failed: 0, paid: 0, leftSeconds: null, amounts: [], errors: [] };
  const amounts = new Map<number, number>(), errors = new Map<string, number>(), closed: number[] = [];
  for (const rows of people) {
    if (!rows.length) { out.none++; continue; }
    const paid = rows.find((r) => r.status !== "PENDING"), steps = rows.map((r) => (r.checkoutSteps ?? {}) as Steps);
    const error = steps.filter((s) => s.error).pop()?.error?.msg;
    count(amounts, (paid ?? rows[rows.length - 1]).cents);
    if (paid) out.paid++;
    else if (error) { out.failed++; count(errors, error); }
    else if (steps.some((s) => s.tap)) out.tried++;
    else if (steps.some((s) => s.card)) out.card++;
    else {
      out.left++;
      const last = rows.length - 1, at = steps[last].closed;
      if (at) closed.push((Date.parse(at) - rows[last].createdAt.getTime()) / 1000);
    }
  }
  closed.sort((a, b) => a - b);
  if (closed.length) out.leftSeconds = Math.max(1, Math.round(closed[Math.floor((closed.length - 1) / 2)]));
  out.amounts = biggest(amounts).map(([cents, n]) => ({ cents, count: n }));
  out.errors = biggest(errors).map(([msg, n]) => ({ msg, count: n }));
  return out;
}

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
    db.siteTopup.findMany({ where: { customerId: { in: ids } }, orderBy: { createdAt: "asc" }, select: { customerId: true, cents: true, createdAt: true, status: true, kind: true, checkoutSteps: true } }),
  ]);
  const finished = new Set(rewards.map((r) => r.customerId));
  const windows: WindowRow[][] = [];
  const out: TourStats = { buy: buyWindow([]), opened: 0, finished: 0, skipped: 0, stopped: STEP_NAMES.map((step) => ({ step, count: 0 })), notNow: 0, topUp: 0, askedBack: 0, askedBackPaid: 0, paid: 0, paidCents: 0 };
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
    if (s.buyAt) {
      out.topUp++;
      const tapped = Date.parse(s.buyAt) - 5_000; // the tap and the window it opens are two requests; either can land first
      windows.push(topups.filter((t) => t.customerId === id && t.kind === "CARDBITS" && t.createdAt.getTime() >= tapped));
    }
    else if (s.doneAt) out.notNow++;
    const after = topups.filter((t) => t.customerId === id && t.status === "CREDITED" && t.createdAt >= start);
    if (after.length) out.paid++;
    if (s.buyAt && s.laterAt && s.laterAt > s.buyAt) {
      out.askedBack++;
      if (after.some((t) => t.createdAt >= new Date(s.laterAt!))) out.askedBackPaid++;
    }
    out.paidCents += after.reduce((n, t) => n + t.cents, 0);
  }
  out.buy = buyWindow(windows);
  return out;
}

export type FirstHourHalf = { people: number; inHour: number; bought: number; cents: number; bonusBits: number };
export type FirstHourStats = Record<"with" | "without", FirstHourHalf>;

/** The First-Hour Double Cardbits test (SITE_FIRST_HOUR=half), half by half: everyone who opened the free Welcome Pack since
 *  SITE_FIRST_HOUR_FROM and hadn't bought Cardbits before it. `bonusBits` = the first top-up bonus with the event's part. Null without a start or
 *  outside the test. */
export async function firstHourStats(db: PrismaClient): Promise<FirstHourStats | null> {
  const from = firstHourFrom();
  if (!from || offerMode("first-hour") !== "half") return null;
  const packs = await db.siteOpening.findMany({ where: { priceBits: 0, demo: false, promo: null, createdAt: { gte: from } }, orderBy: { createdAt: "asc" }, select: { customerId: true, createdAt: true } });
  const opened = new Map<string, Date>();
  for (const p of packs) if (!opened.has(p.customerId)) opened.set(p.customerId, p.createdAt);
  const ids = [...opened.keys()];
  const [people, topups, bonuses] = await Promise.all([
    db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }),
    db.siteTopup.findMany({ where: { customerId: { in: ids }, kind: "CARDBITS", status: { not: "PENDING" } }, orderBy: { createdAt: "asc" }, select: { id: true, customerId: true, cents: true, createdAt: true, status: true, eventBits: true } }),
    db.siteLedger.findMany({ where: { idempotencyKey: { in: ids.map((id) => FIRST_TOPUP_KEY + id) } }, select: { ref: true, delta: true } }),
  ]);
  const mine = new Map<string, typeof topups>(), bonus = new Map(bonuses.map((b) => [b.ref, b.delta]));
  for (const t of topups) mine.set(t.customerId, [...(mine.get(t.customerId) ?? []), t]);
  const empty = (): FirstHourHalf => ({ people: 0, inHour: 0, bought: 0, cents: 0, bonusBits: 0 });
  const out: FirstHourStats = { with: empty(), without: empty() };
  for (const { id, email } of people) {
    const at = opened.get(id)!, all = mine.get(id) ?? [];
    if (isTestEmail(email) || (all[0] && all[0].createdAt < at)) continue;
    const half = out[inOfferHalf("first-hour", id) ? "with" : "without"];
    half.people++;
    if (!all.length) continue;
    half.bought++;
    if (all[0].createdAt.getTime() < at.getTime() + 3600_000) half.inHour++;
    half.cents += all.filter((t) => t.status === "CREDITED").reduce((n, t) => n + t.cents, 0);
    half.bonusBits += (bonus.get(all[0].id) ?? 0) + all[0].eventBits;
  }
  return out;
}

export function firstHourStatsHtml(s: FirstHourStats | null) {
  if (!s) return "";
  const line = (name: string, h: FirstHourHalf) => {
    const of = (v: number) => `${num(v)} (${((v / Math.max(1, h.people)) * 100).toFixed(1)}%)`;
    return `<b>${name}:</b> ${num(h.people)} opened their free pack, ${of(h.inHour)} bought within the hour, ${of(h.bought)} bought so far, ${usd(h.cents)} in total, ${num(h.bonusBits)} Bonus Cardbits on their first top-ups.`;
  };
  return `<p>${line("With Double Cardbits", s.with)}<br>${line("Without", s.without)}</p>`;
}

export type DoubleStats = { buyers: number; cents: number; bonusBits: number; usualBits: number; amounts: { cents: number; count: number }[]; laterCents: number; otherFirst: number; allCents: number };

/** What the latest run of Double Cardbits (first-double.server.ts) sold, or null before the first one starts. `bonusBits` = everything paid on top of the
 *  Cardbits bought, `usualBits` = what the normal +20% would have paid. `otherFirst` = first purchases in the same time that got
 *  another first top-up bonus; `allCents` = everything sold on the site in that time. */
export async function doubleStats(db: PrismaClient, now = new Date()): Promise<DoubleStats | null> {
  const run = await doubleOffer(db, { fresh: true, at: now });
  if (!run || now < run.startsAt) return null;
  const sold = await db.siteTopup.findMany({ where: { createdAt: { gte: run.startsAt, lt: run.endsAt }, status: "CREDITED" }, select: { id: true, customerId: true, cents: true, baseBits: true, eventBits: true } });
  const ids = [...new Set(sold.map((t) => t.customerId))];
  const [people, bonuses] = await Promise.all([
    db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }),
    db.siteLedger.findMany({ where: { idempotencyKey: { in: ids.map((id) => FIRST_TOPUP_KEY + id) } }, select: { ref: true, delta: true, note: true } }),
  ]);
  const staff = new Set(people.filter((p) => isTestEmail(p.email)).map((p) => p.id)), first = new Map(bonuses.map((b) => [b.ref, b]));
  const out: DoubleStats = { buyers: 0, cents: 0, bonusBits: 0, usualBits: 0, amounts: [], laterCents: 0, otherFirst: 0, allCents: 0 };
  const buyers = new Set<string>(), amounts = new Map<number, number>(), counted = sold.filter((t) => !staff.has(t.customerId));
  for (const t of counted) {
    out.allCents += t.cents;
    const bonus = first.get(t.id);
    if (!bonus) continue;
    if (bonus.note !== `First Top-Up Bonus (+${run.pct}%)`) { out.otherFirst++; continue; }
    buyers.add(t.customerId);
    out.buyers++;
    out.cents += t.cents;
    out.bonusBits += bonus.delta + t.eventBits;
    out.usualBits += Math.floor(t.baseBits / 5);
    count(amounts, t.cents);
  }
  out.laterCents = counted.filter((t) => buyers.has(t.customerId)).reduce((n, t) => n + t.cents, 0) - out.cents;
  out.amounts = biggest(amounts).map(([cents, n]) => ({ cents, count: n }));
  return out;
}

const num = (v: number) => v.toLocaleString("en-US");
const usd = (cents: number) => `$${num(Math.round(cents / 100))}`;
const text = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const amountList = (list: { cents: number; count: number }[]) => list.map((a) => `${usd(a.cents)} (${num(a.count)})`).join(", ");

export type BankCheckHalf = { tried: number; bankFailed: number; paid: number; chargebacks: number };
export type BankCheckStats = Record<"without" | "forced", BankCheckHalf>;
/** Stripe's words when the bank check fails ("We are unable to authenticate your payment method..."). */
const BANK_FAILED = /unable to authenticate/i;

/** First-time buyers who tapped Pay on an amount under $100, one entry per person. The last error is all a window keeps, so someone who
 *  failed the bank check and then failed another way in the same window counts only for the second. */
export function bankCheckHalf(people: WindowRow[][]): BankCheckHalf {
  const out: BankCheckHalf = { tried: 0, bankFailed: 0, paid: 0, chargebacks: 0 };
  for (const all of people) {
    const rows = all.filter((r) => r.cents < 10_000), steps = rows.map((r) => (r.checkoutSteps ?? {}) as Steps);
    const paid = rows.find((r) => r.status !== "PENDING");
    if (!paid && !steps.some((s) => s.tap || s.error)) continue;
    out.tried++;
    if (steps.some((s) => BANK_FAILED.test(s.error?.msg ?? ""))) out.bankFailed++;
    if (paid) out.paid++;
    if (paid?.status.startsWith("CHARGEBACK")) out.chargebacks++;
  }
  return out;
}

/** The bank check test (SITE_BANK_CHECK=half), half by half since SITE_BANK_CHECK_FROM. Null without a start or outside the test. */
export async function bankCheckStats(db: PrismaClient): Promise<BankCheckStats | null> {
  const from = bankCheckFrom();
  if (!from || offerMode("bank-check") !== "half") return null;
  const windows = [...(await firstTimeWindows(db, from))];
  const half = (mine: boolean) => bankCheckHalf(windows.filter(([id]) => inOfferHalf("bank-check", id) === mine).map(([, w]) => w));
  return { without: half(true), forced: half(false) };
}

export function bankCheckStatsHtml(s: BankCheckStats | null) {
  if (!s) return "";
  const line = (name: string, h: BankCheckHalf) => {
    const of = (v: number) => `${num(v)} (${Math.round((v / Math.max(1, h.tried)) * 100)}%)`;
    return `<b>${name}:</b> ${num(h.tried)} ${h.tried === 1 ? "person" : "people"} tapped Pay, ${of(h.bankFailed)} failed the bank check, ${of(h.paid)} paid, ${num(h.chargebacks)} ${h.chargebacks === 1 ? "chargeback" : "chargebacks"}.`;
  };
  return `<p>${line("No Forced Check", s.without)}<br>${line("Forced Check", s.forced)}</p>`;
}

/** One paragraph for the staff page. */
export function doubleStatsHtml(s: DoubleStats | null) {
  if (!s) return "";
  return (
    `<p><b>Double Cardbits So Far:</b> ${num(s.buyers)} first-time ${s.buyers === 1 ? "buyer" : "buyers"} paid ${usd(s.cents)} with it` +
    (s.amounts.length ? `: ${amountList(s.amounts)}. ` : ". ") +
    (s.buyers ? `They got ${num(s.bonusBits)} Bonus Cardbits (${num(s.usualBits)} at the usual +20%) and have topped up ${usd(s.laterCents)} more since. ` : "") +
    `${num(s.otherFirst)} other first-time ${s.otherFirst === 1 ? "buyer" : "buyers"} in the same time. The whole site sold ${usd(s.allCents)}, returning buyers included.</p>`
  );
}

function buyWindowText(b: BuyWindow) {
  const parts = [
    [b.left, `closed the Buy window without trying to pay${b.leftSeconds ? ` (half within ${num(b.leftSeconds)} seconds)` : ""}`],
    [b.card, "opened the card form and stopped"],
    [b.tried, "tapped Pay or a wallet and didn’t finish"],
    [b.failed, `saw a payment error${b.errors.length ? ` (${b.errors.slice(0, 3).map((e) => `${text(e.msg)}${e.count > 1 ? ` ×${e.count}` : ""}`).join("; ")})` : ""}`],
    [b.none, "never got a Buy window"],
    [b.paid, "paid"],
  ] as const;
  return `Of the ones who tapped Top Up, ${parts.filter(([v]) => v).map(([v, t]) => `${num(v)} ${t}`).join(", ")}.${b.amounts.length ? ` Last amount in the window: ${amountList(b.amounts)}.` : ""} `;
}

export type QuickStats = Record<"short" | "usual", BuyWindow> & { mode: "half" | "on" };
const QUICK_BEFORE_MS = 72 * 3600_000;

/** Everyone who opened the Buy window between two moments and had never bought before the first of them, each with their windows up to the
 *  first purchase. */
async function firstTimeWindows(db: PrismaClient, from: Date, to?: Date) {
  const rows = await db.siteTopup.findMany({ where: { createdAt: { gte: from, ...(to ? { lt: to } : {}) }, kind: "CARDBITS" }, orderBy: { createdAt: "asc" }, select: { customerId: true, cents: true, createdAt: true, status: true, checkoutSteps: true } });
  const ids = [...new Set(rows.map((r) => r.customerId))];
  const [people, before] = await Promise.all([
    db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }),
    db.siteTopup.findMany({ where: { customerId: { in: ids }, createdAt: { lt: from }, status: { not: "PENDING" } }, select: { customerId: true } }),
  ]);
  const skip = new Set([...before.map((r) => r.customerId), ...people.filter((p) => isTestEmail(p.email)).map((p) => p.id)]);
  const windows = new Map<string, WindowRow[]>();
  for (const r of rows) {
    if (skip.has(r.customerId)) continue;
    const mine = windows.get(r.customerId) ?? [];
    if (!mine.some((m) => m.status !== "PENDING")) windows.set(r.customerId, [...mine, r]);
  }
  return windows;
}

/** The short Buy window (SITE_QUICK_BUY) against the usual one, since the first time a customer got the short one: half by half while it is
 *  on for half, else against the three days before it. Null before that. */
export async function quickStats(db: PrismaClient): Promise<QuickStats | null> {
  const mode = offerMode("quick-buy");
  if (mode !== "half" && mode !== "on") return null;
  const seen = await db.$queryRaw<{ customerId: string; email: string; createdAt: Date }[]>`SELECT t."customerId", c.email, t."createdAt" FROM "SiteTopup" t JOIN "SiteCustomer" c ON c.id = t."customerId" WHERE t."createdAt" > now() - interval '30 days' AND t."checkoutSteps"->>'short' IS NOT NULL ORDER BY t."createdAt" LIMIT 500`;
  const since = seen.find((r) => !isTestEmail(r.email) && (mode === "on" || inOfferHalf("quick-buy", r.customerId)))?.createdAt;
  if (!since) return null;
  const after = await firstTimeWindows(db, since);
  if (mode === "on") return { mode, short: buyWindow([...after.values()]), usual: buyWindow([...(await firstTimeWindows(db, new Date(since.getTime() - QUICK_BEFORE_MS), since)).values()]) };
  const half = (short: boolean) => buyWindow([...after].filter(([id]) => inOfferHalf("quick-buy", id) === short).map(([, w]) => w));
  return { mode, short: half(true), usual: half(false) };
}

export function quickStatsHtml(s: QuickStats | null) {
  if (!s) return "";
  const line = (name: string, b: BuyWindow) => {
    const all = b.left + b.card + b.tried + b.failed + b.paid;
    const of = (v: number) => `${num(v)} (${Math.round((v / Math.max(1, all)) * 100)}%)`;
    return `<b>${name}:</b> ${num(all)} ${all === 1 ? "person" : "people"} opened it, ${of(b.left)} closed it without trying to pay${b.leftSeconds ? ` (half within ${num(b.leftSeconds)} seconds)` : ""}, ${of(b.paid)} paid.`;
  };
  return `<p>${line("Short Window", s.short)}<br>${line(s.mode === "on" ? "Usual Window, the 3 Days Before" : "Usual Window", s.usual)}</p>`;
}

/** One paragraph for the staff page. */
export function tourStatsHtml(s: TourStats) {
  if (!s.opened) return "";
  const share = (v: number) => `${num(v)} (${Math.round((v / s.opened) * 100)}%)`;
  const left = s.stopped.filter((x) => x.count).map((x) => `${x.step} ${num(x.count)}`).join(", ");
  return (
    `<p><b>The Tour So Far:</b> ${num(s.opened)} opened it, ${share(s.finished)} finished, ${share(s.skipped)} skipped. ` +
    (left ? `Not finished, by step: ${left}. ` : "") +
    `On the last step, ${num(s.topUp)} tapped Top Up and ${num(s.notNow)} tapped Not Now. ` +
    (s.topUp ? buyWindowText(s.buy) : "") +
    (s.askedBack ? `${num(s.askedBack)} closed it without paying and were asked back with the One-Hour Bonus (since December 25), ${num(s.askedBackPaid)} of them paid after that. ` : "") +
    `${share(s.paid)} bought Cardbits after opening it, ${usd(s.paidCents)} in total.</p>`
  );
}
