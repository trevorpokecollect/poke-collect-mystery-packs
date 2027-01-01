// Nightly "promises against results" check (Trevor, Jan 1 2027: "figure out why this wasn't caught by the nightly check").
// The nightly test opens pages, presses buttons and looks for errors. Daily Spins that never paid a card and top cards that
// left a pack without being pulled looked healthy to it: every request answered, just with the wrong outcome. This reads what
// really happened over the last day and compares it with what the site says. Read-only. Once a night (3 AM Central or later)
// on one app-site copy; the result goes to the log as "[promise-check]" lines, which the morning report reads.
// SITE_PROMISE_CHECK=off turns it off.
import type { PrismaClient } from "@prisma/client";
import { totalWeight, weightedSlices, DEFAULT_SPIN_TABLE } from "../../lib/cardbit-spinner";
import { cardbitDay, previousDay } from "../../lib/cardbit-levels";
import { spinTable } from "../../lib/cardbit-spinner.server";
import { weekWindow } from "../../lib/cardbit-leaderboard.server";
import { SITE_REWARDS_SHOP } from "../../lib/cardbit-flags.server";
import { copyValues, siteSpinCards, SPIN_CARD_CAP_BITS, SPIN_TOTAL_CAP_BITS, spinPrizeTotal } from "../rewards/spin-pools.server";
import { autopayOn, LB_AUTOPAY_FROM, prizeKey } from "../engage/leaderboard-prizes.server";
import { POTW_SLATE } from "../engage/pull-of-week.server";
import { listedCopies } from "../store/list-read.server";
import { listMode, listPackIds, listVersionId } from "../store/pick-list";
import { tierFor, tierRules } from "../store/tiers";
import { COMP_PROVIDER } from "../play/subscriptions.server";
import { claimRun } from "./lease.server";

const DAY = 86_400_000;
const TOP = new Set(["Legendary", "Mythic"]);
/** Top cards that may leave one pack unpulled in a day before it's reported. The list may drop one to bring its value into range. */
export const TOP_LEFT_MAX = 2;
const WANT_KEY = "site:want-alerts-checked";

export type PromiseResult = { check: string; ok: boolean; text: string };
type Check = (db: PrismaClient, now: Date) => Promise<PromiseResult[]>;

/** True when a count is too far from what the odds predict to be luck (about 1 night in 15,000). */
export const offOdds = (got: number, expected: number) => Math.abs(got - expected) > 4 * Math.sqrt(Math.max(expected, 1)) && Math.abs(got - expected) >= 4;

/** Card prizes yesterday's spins paid, against the odds each of those spins had (its streak included). */
const spins: Check = async (db, now) => {
  const day = previousDay(cardbitDay(now));
  const rows = await db.cardbitSpin.groupBy({ by: ["tier", "streak", "prizeKind"], where: { shop: SITE_REWARDS_SHOP, day }, _count: { _all: true } });
  const table = await spinTable(db, SITE_REWARDS_SHOP);
  const per = new Map<string, { spins: number; cards: number; expected: number }>();
  for (const r of rows) {
    const slices = weightedSlices(table[r.tier] ?? DEFAULT_SPIN_TABLE[r.tier] ?? [], r.streak);
    const all = totalWeight(slices);
    const t = per.get(r.tier) ?? { spins: 0, cards: 0, expected: 0 };
    t.spins += r._count._all;
    if (r.prizeKind === "card") t.cards += r._count._all;
    if (all) t.expected += (r._count._all * slices.filter((s) => s.kind === "card").reduce((n, s) => n + s.weight, 0)) / all;
    per.set(r.tier, t);
  }
  const sum = [...per.values()].reduce((a, t) => ({ spins: a.spins + t.spins, cards: a.cards + t.cards, expected: a.expected + t.expected }), { spins: 0, cards: 0, expected: 0 });
  // Official Rules C4: once a promotion's card prize limit is used up, card results pay Sparks. That is reported as the limit, not as bad odds.
  const left = SPIN_TOTAL_CAP_BITS - (await spinPrizeTotal(db, SITE_REWARDS_SHOP, day));
  const capped = left < Math.max(...Object.values(SPIN_CARD_CAP_BITS));
  const bad = (t: { cards: number; expected: number }) => offOdds(t.cards, t.expected) && !(capped && t.cards < t.expected);
  const off = [...per].filter(([, t]) => bad(t)).map(([id, t]) => `${id} ${t.cards} of about ${Math.round(t.expected)}`);
  const out: PromiseResult[] = [{
    check: "spin-odds",
    ok: !off.length && !bad(sum),
    text: `Daily Spins on ${day}: ${sum.spins} spins paid ${sum.cards} cards, the odds say about ${Math.round(sum.expected)}${off.length ? ` (off: ${off.join(", ")})` : ""}`,
  }];
  if (left < SPIN_TOTAL_CAP_BITS * 0.15) out.push({ check: "spin-limit", ok: false, text: `Daily Spin card prizes: $${Math.max(0, left / 100).toFixed(0)} left of the $${SPIN_TOTAL_CAP_BITS / 100} limit. At the limit, spins pay no cards until the next promotion` });
  const empty: string[] = [];
  for (const id of Object.keys(DEFAULT_SPIN_TABLE)) if (!(await siteSpinCards(db, SITE_REWARDS_SHOP, id)).length) empty.push(id);
  out.push({ check: "spin-stock", ok: !empty.length, text: empty.length ? `No card to win in: ${empty.join(", ")}` : "Every Daily Spin has cards to win" });
  return out;
};

/** Each list pack has a Legendary now, and its top cards left because somebody pulled them. */
const topCards: Check = async (db, now) => {
  const out: PromiseResult[] = [];
  const since = new Date(now.getTime() - DAY);
  for (const packId of listPackIds().filter((id) => listMode(id, process.env, now) === "on")) {
    const pack = await db.sitePack.findUnique({ where: { id: packId }, select: { active: true, tierRules: true, title: true } });
    if (!pack?.active) continue;
    const rules = tierRules(pack.tierRules);
    const live = await listedCopies(db, packId);
    const values = await copyValues(db, live);
    const n = { Legendary: 0, Mythic: 0 };
    for (const v of values) { const t = tierFor(v, rules); if (t === "Legendary" || t === "Mythic") n[t]++; }
    out.push({ check: "top-tier", ok: n.Legendary > 0, text: `${pack.title}: ${n.Legendary} Legendary and ${n.Mythic} Mythic in the pack` });
    // "New Cards" (the morning list) and "Starting Pool" change cards on purpose.
    const versions = await db.siteRestock.findMany({ where: { packId: listVersionId(packId), status: "LIVE", liveAt: { gte: since } }, select: { removeIds: true, note: true } });
    const ids = [...new Set(versions.filter((v) => !v.note).flatMap((v) => (Array.isArray(v.removeIds) ? (v.removeIds as string[]) : [])))];
    if (!ids.length) continue;
    const gone = await db.siteCopy.findMany({ where: { id: { in: ids.slice(0, 10_000) } }, select: { id: true, title: true, printingKey: true, condition: true, retailBits: true } });
    const worth = await copyValues(db, gone);
    const back = new Set(live.map((c) => c.id));
    const top = gone.filter((c, i) => TOP.has(tierFor(worth[i], rules) ?? "") && !back.has(c.id));
    const pulled = top.length ? new Set((await db.siteCopyEvent.findMany({ where: { copyId: { in: top.map((c) => c.id) }, createdAt: { gte: since }, reason: { startsWith: "pack opening" } }, select: { copyId: true } })).map((e) => e.copyId)) : new Set<string>();
    const left = top.filter((c) => !pulled.has(c.id));
    if (left.length > TOP_LEFT_MAX) out.push({ check: "top-left", ok: false, text: `${pack.title}: ${left.length} Legendary or Mythic cards left without being pulled (${left.slice(0, 5).map((c) => c.title).join(", ")})` });
  }
  return out;
};

/** Last week's hits are up for the Pull of the Week vote. */
const pullOfWeek: Check = async (db, now) => {
  const end = weekWindow(now).start, start = new Date(end.getTime() - 7 * DAY);
  const week = cardbitDay(new Date(start.getTime() + DAY / 2));
  const slate = await db.sitePlayEvent.findFirst({ where: { kind: POTW_SLATE, detail: { path: ["week"], equals: week } }, select: { detail: true } });
  const ids = (slate?.detail as { ids?: unknown } | null)?.ids;
  const n = Array.isArray(ids) ? ids.length : 0;
  if (!n && !(await db.siteOpening.findFirst({ where: { demo: false, reversedAt: null, priceBits: { gt: 0 }, createdAt: { gte: start, lt: end } }, select: { id: true } }))) return [];
  return [{ check: "pull-of-week", ok: n > 0, text: n ? `Pull of the Week vote has ${n} cards` : `Pull of the Week has no cards to vote on for the week of ${week}` }];
};

/** Last week's Leaderboard winners have their Cardbits. Prizes on hold for a review are normal, so this names the count only when none were paid. */
const leaderboard: Check = async (db, now) => {
  const end = weekWindow(now).start, start = new Date(end.getTime() - 7 * DAY);
  const week = cardbitDay(new Date(start.getTime() + DAY / 2));
  if (!autopayOn() || week < LB_AUTOPAY_FROM) return [];
  const paid = await db.siteLedger.count({ where: { idempotencyKey: { in: Array.from({ length: 10 }, (_, i) => prizeKey(week, i + 1)) } } });
  if (!paid && !(await db.siteOpening.findFirst({ where: { demo: false, priceBits: { gt: 0 }, createdAt: { gte: start, lt: end } }, select: { id: true } }))) return [];
  return [{ check: "leaderboard", ok: paid > 0, text: `Weekly Leaderboard, week of ${week}: ${paid} of 10 prizes paid` }];
};

/** Every Daily Giveaway drawing that has closed has a winner. */
const giveaway: Check = async (db, now) => {
  const rounds = await db.cardbitGiveawayRound.findMany({ where: { shop: SITE_REWARDS_SHOP, closesAt: { gte: new Date(now.getTime() - 3 * DAY), lt: new Date(now.getTime() - 3_600_000) } }, select: { day: true, closedAt: true, winnerId: true, participantCount: true } });
  const bad = rounds.filter((r) => !r.closedAt || (!r.winnerId && r.participantCount > 0)).map((r) => r.day);
  return [{ check: "giveaway", ok: !bad.length, text: bad.length ? `Daily Giveaway with no winner drawn: ${bad.join(", ")}` : `Daily Giveaway: ${rounds.length} closed drawings have winners` }];
};

/** Want List alerts ran, and aren't telling people that a card is "back" in a burst. */
const wants: Check = async (db, now) => {
  if (process.env.SITE_WANT_ALERTS === "off" || !(await db.siteWant.findFirst({ select: { cardKey: true } }))) return [];
  const at = Date.parse((await db.appValue.findUnique({ where: { key: WANT_KEY } }))?.value ?? "");
  const ok = now.getTime() - at < 2 * 3_600_000;
  return [{ check: "want-alerts", ok, text: ok ? "Want List alerts are running" : "Want List alerts haven't finished a run in the last 2 hours" }];
};

/** Members whose paid time ran out days ago without a renewal or an end. */
const passes: Check = async (db, now) => {
  const late = await db.siteSubscription.count({ where: { status: "ACTIVE", provider: { not: COMP_PROVIDER }, currentPeriodEnd: { lt: new Date(now.getTime() - 2 * DAY) } } });
  return [{ check: "pack-pass", ok: !late, text: late ? `${late} Pack Pass members are 2+ days past their renewal date with no payment recorded` : "Pack Pass renewals are up to date" }];
};

const CHECKS: Record<string, Check> = { spins, topCards, pullOfWeek, leaderboard, giveaway, wants, passes };

/** A check that fails to run is itself reported: a swallowed error is how the Pull of the Week vote went missing. */
export async function checkPromises(db: PrismaClient, now = new Date()): Promise<PromiseResult[]> {
  const out: PromiseResult[] = [];
  for (const [name, run] of Object.entries(CHECKS)) {
    try {
      out.push(...(await run(db, now)));
    } catch (e) {
      out.push({ check: name, ok: false, text: `The ${name} check couldn't run: ${String((e as Error).message).split("\n").pop()!.slice(0, 200)}` });
    }
  }
  return out;
}

export async function runPromiseCheck(db: PrismaClient, now = new Date()) {
  const all = await checkPromises(db, now), bad = all.filter((r) => !r.ok);
  for (const r of bad) console.error(`[promise-check] PROBLEM ${r.check}: ${r.text}`);
  for (const r of all) if (r.ok) console.info(`[promise-check] ok ${r.check}: ${r.text}`);
  console.info(`[promise-check] done: ${all.length - bad.length} ok, ${bad.length} problem(s)`);
  return all;
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startPromiseCheckClock(db: PrismaClient) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || process.env.SITE_PROMISE_CHECK === "off") return;
  timer = setInterval(() => {
    const hour = Number(new Date().toLocaleString("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }));
    if (hour < 3 || hour > 5) return; // before the 6:47 AM report
    void (async () => { if (await claimRun(db, "promise-check", 12 * 3_600_000)) await runPromiseCheck(db); })().catch((e) => console.error("[promise-check] failed", (e as Error).message));
  }, 15 * 60_000);
  timer.unref();
}
