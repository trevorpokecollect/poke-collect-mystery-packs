// Money watch (Trevor, Dec 16 2026: "we're letting way too many bugs cost us money"). Nobody was told for 3+ hours while the
// stripped Booster Mystery Box paid out ~173% of spend overnight. Every 10 minutes (once across app-site copies) this
// checks, read-only, and emails staff (SITE_MONEY_ALERT_TO, default trevor@cardbit.com) when:
//   - a pool write was refused or overridden by the pool safety check (core/pool-guard.ts) since the last check;
//   - a pack's exact EV is over the top of its range + SITE_MONEY_ALERT_SLACK points (default 1). Price refreshes,
//     Grail Escape riders left aside, change pool values without a pool write, so this is how those get caught;
//   - a pack is positive-loop: EV × (Sell Back + Ultimate 3%) ≥ 100% (URGENT);
//   - a pack's paid openings in the last hour (at least 10) pulled more than 150% of what they cost at shelf (URGENT);
//   - a Pack Sale makes the pack's EV at the sale price positive-loop (URGENT).
// One email per distinct set of issues per hour (outbox dedupe). SITE_MONEY_WATCH=off turns it off.
import type { PrismaClient } from "@prisma/client";
import { onceAcrossCopies } from "./lease.server";
import { sendEmail, type EmailDeps } from "../email/outbox.server";
import { liveEvent } from "../engage/events.server";
import { isBlend, blendBand } from "../store/blend";
import { listedCopies } from "../store/list-read.server";
import { LIST_RULES, listEvPct, listMode } from "../store/pick-list";
import { packNamer } from "./pack-names";
import {
  GUARD_LOOP_SHARE,
  blendRebalanceEv,
  evBand,
  evCountedPool,
  exactEvPct,
  isPrizePool,
  packEnded,
  CHASE_EV_MAX,
  evBoostPts,
  LIST_CHASE_LOCK,
  refreshEvBoost,
  retailOf,
  setPoolGuardSink,
} from "./restock.server";

const ACTION = "pool_guard";
const LAST_KEY = "cardbit-site:money-watch:last";
export type MoneyLine = { level: "critical" | "warning"; key: string; text: string };

const pct = (n: number) => `${Math.round(n * 10) / 10}%`;
export function alertSlack(env: NodeJS.ProcessEnv = process.env) {
  const n = Number(env.SITE_MONEY_ALERT_SLACK);
  return Number.isFinite(n) && n >= 0 && n <= 50 ? n : 1;
}
export function alertTo(env: NodeJS.ProcessEnv = process.env) {
  return (env.SITE_MONEY_ALERT_TO ?? "trevor@cardbit.com")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
}

/** Pure: lines for one pack's live state. */
export function packLines(p: { id: string; title: string }, ev: number | null, band: { hi: number } | null, slack: number, salePct: number | null): MoneyLine[] {
  const out: MoneyLine[] = [];
  if (ev == null) return out;
  if (ev * GUARD_LOOP_SHARE >= 100)
    out.push({ level: "critical", key: `loop:${p.id}`, text: `${p.title} is positive-loop: EV ${pct(ev)}, so buying it and selling everything back returns more Cardbits than it costs.` });
  else if (band && ev > band.hi + slack) out.push({ level: "warning", key: `ev:${p.id}`, text: `${p.title} is at ${pct(ev)} EV, above its range (top ${pct(band.hi)}).` });
  if (salePct && salePct > 0) {
    const atSale = ev / (1 - salePct / 100);
    if (atSale * GUARD_LOOP_SHARE >= 100 && ev * GUARD_LOOP_SHARE < 100)
      out.push({ level: "critical", key: `sale:${p.id}`, text: `${p.title}'s ${salePct}% Pack Sale makes it positive-loop: ${pct(atSale)} EV at the sale price.` });
  }
  return out;
}
/** Pure: payout line for one pack's last hour of paid openings. */
export function payoutLine(p: { id: string; title: string }, openings: number, spent: number, pulled: number, minOpenings = 10, maxRatio = 1.5): MoneyLine | null {
  if (openings < minOpenings || spent <= 0) return null;
  const r = pulled / spent;
  if (r <= maxRatio) return null;
  return { level: "critical", key: `payout:${p.id}`, text: `${p.title} paid out ${Math.round(r * 100)}% of spend in the last hour (${openings} paid openings, ${spent.toLocaleString("en-US")} Cardbits in, ${pulled.toLocaleString("en-US")} pulled at shelf).` };
}

export async function moneyLines(db: PrismaClient, now = new Date()): Promise<MoneyLine[]> {
  const lines: MoneyLine[] = [];
  await refreshEvBoost(db);
  const name = await packNamer(db);
  // 1) Pool safety check refusals / overrides since the last run.
  const last = await db.appValue.findUnique({ where: { key: LAST_KEY } });
  const since = last ? new Date(last.value) : new Date(now.getTime() - 15 * 60_000);
  const blocks = await db.siteStaffAction.findMany({ where: { action: ACTION, createdAt: { gt: since, lte: now } }, orderBy: { createdAt: "asc" }, take: 50 });
  // The same refusal repeated (a clock retrying every 30 s, Dec 17 2026 Grail Escape) shows once with a count, latest wording.
  const grouped = new Map<string, { line: MoneyLine; n: number }>();
  for (const b of blocks) {
    const d = (b.detail ?? {}) as { refused?: boolean; override?: string | null };
    const head = d.refused ? "Refused" : d.override ? `Staff OVERRODE (${d.override})` : "Allowed in alert mode";
    const k = `${head}|${b.orderRef}|${b.actor}`;
    const id = b.orderRef ?? "", pack = name(id);
    // Reasons logged before Dec 26 2026 name the pack by its id.
    const why = (b.reason ?? "").replace(new RegExp(`(?<![\\w-])${id}(?![\\w-])`, "g"), () => pack);
    const line: MoneyLine = { level: d.refused ? "warning" : "critical", key: `guard:${b.orderRef}:${d.refused ? "refused" : "allowed"}`, text: `${head}: ${pack} change by ${b.actor}: ${why}` };
    const g = grouped.get(k);
    grouped.set(k, { line, n: (g?.n ?? 0) + 1 });
  }
  for (const { line, n } of grouped.values()) lines.push(n > 1 ? { ...line, text: line.text.replace(/^([^:]+):/, `$1 ${n} times (nothing changed):`) } : line);
  // 2) Live pack state.
  const packs = await db.sitePack.findMany({ where: { active: true } });
  const slack = alertSlack();
  for (const p of packs) {
    if (isPrizePool(p) || packEnded(p, now)) continue;
    let ev: number | null = null;
    let band: { hi: number } | null = null;
    if (listMode(p.id) === "on") {
      const pool = await listedCopies(db, p.id);
      // A Limited Chase may lift a list pack by CHASE_EV_MAX points while it is in.
      band = { hi: LIST_RULES[p.id].hiPct + evBoostPts(p) + (pool.some((c) => c.restockId?.startsWith(LIST_CHASE_LOCK)) ? CHASE_EV_MAX : 0) };
      const vals = (await retailOf(db, pool)).map((v) => v ?? 0);
      // Several items to a box (the Madness Box): worked out at the odds the draw really uses.
      if (pool.length) ev = LIST_RULES[p.id].mix ? exactEvPct(p, pool, vals) : listEvPct(vals.map((v) => ({ v })), p.priceBits);
    } else if (isBlend(p.id)) {
      ev = (await blendRebalanceEv(db, p))?.evPct ?? null;
      band = { hi: blendBand().max + evBoostPts(p) };
    } else {
      band = evBand(p);
      const pool = await db.siteCopy.findMany({ where: { packId: p.id, status: "POOLED", ...evCountedPool() }, select: { id: true, printingKey: true, condition: true, retailBits: true, language: true } });
      if (pool.length >= Math.max(p.cardsPerPack, 1)) ev = exactEvPct(p, pool, (await retailOf(db, pool)).map((v) => v ?? 0));
    }
    const sale = await liveEvent(db, "pack_sale", now, { packId: p.id, fresh: true }).catch(() => null);
    lines.push(...packLines(p, ev, band, slack, sale ? Number(sale.multiplier) || null : null));
  }
  // 3) Last hour's paid openings per pack (revealedAt is indexed; saved packs count once revealed).
  const hour = new Date(now.getTime() - 60 * 60_000);
  const opens = await db.siteOpening.findMany({ where: { revealedAt: { gte: hour, lte: now }, demo: false, reversedAt: null, priceBits: { gt: 0 } }, select: { id: true, packId: true, priceBits: true }, take: 3000 });
  if (opens.length) {
    const copies = await db.siteCopy.findMany({ where: { openingId: { in: opens.map((o) => o.id) } }, select: { openingId: true, printingKey: true, condition: true, retailBits: true } });
    const vals = await retailOf(db, copies);
    const pulled = new Map<string, number>();
    copies.forEach((c, i) => pulled.set(c.openingId!, (pulled.get(c.openingId!) ?? 0) + (vals[i] ?? 0)));
    const by = new Map<string, { n: number; spent: number; pulled: number }>();
    for (const o of opens) {
      const r = by.get(o.packId) ?? { n: 0, spent: 0, pulled: 0 };
      r.n++;
      r.spent += o.priceBits;
      r.pulled += pulled.get(o.id) ?? 0;
      by.set(o.packId, r);
    }
    for (const [packId, r] of by) {
      const p = packs.find((x) => x.id === packId) ?? { id: packId, title: name(packId) };
      const l = payoutLine(p, r.n, r.spent, r.pulled);
      if (l) lines.push(l);
    }
  }
  return lines;
}

export async function runMoneyWatch(deps: EmailDeps, now = new Date()) {
  const lines = await moneyLines(deps.db, now);
  await deps.db.appValue.upsert({ where: { key: LAST_KEY }, create: { key: LAST_KEY, value: now.toISOString() }, update: { value: now.toISOString() } });
  if (!lines.length) return { lines, sent: 0 };
  const hourBucket = now.toISOString().slice(0, 13);
  const sig = lines.map((l) => l.key).sort().join("|");
  const checkedAt = now.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) + " CT";
  let sent = 0;
  for (const to of alertTo(deps.env)) {
    // Guard refusals always send; pack-state lines send once per hour per distinct set.
    const key = `${hourBucket}:${sig}`.slice(0, 150);
    await sendEmail(deps, "money_alert", to, { lines: lines.map(({ level, text }) => ({ level, text })), checkedAt }, key)
      .then(() => sent++)
      .catch((e) => console.error("[money-watch] email failed", (e as Error).message));
  }
  console.warn(`[money-watch] ${lines.length} issue(s): ${lines.map((l) => l.text).join(" | ")}`);
  return { lines, sent };
}

/** Records every pool-guard refusal / override (outside the refused transaction). */
export function wirePoolGuardSink(db: PrismaClient) {
  setPoolGuardSink((r) => {
    void db.siteStaffAction
      .create({
        data: {
          action: ACTION,
          actor: r.actor.slice(0, 190),
          orderType: "POOL",
          orderRef: r.packId,
          reason: r.violations.map((v) => v.message).join("; ").slice(0, 900),
          detail: { refused: r.refused, override: r.override, note: r.note, before: r.before, after: r.after, rules: r.violations.map((v) => v.rule) } as object,
        },
      })
      .catch((e) => console.error("[pool-guard] could not record alert", (e as Error).message));
  });
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startMoneyWatchClock(deps: () => EmailDeps) {
  wirePoolGuardSink(deps().db);
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || process.env.SITE_MONEY_WATCH === "off") return;
  const tick = () => {
    const d = deps();
    void onceAcrossCopies(d.db, "money-watch", 9 * 60_000, () => runMoneyWatch(d)).catch((e) => console.error("[money-watch] failed", (e as Error).message));
  };
  timer = setInterval(tick, 10 * 60_000);
  timer.unref();
  setTimeout(tick, 60_000).unref();
}
