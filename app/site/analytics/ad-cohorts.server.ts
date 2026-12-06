// Ad cohorts (Card Broker Analytics → Marketing, "Ad Cohorts"). Trevor 2026-12-06: judge ads on what the accounts
// they bring in actually top up, not on Meta's cost per purchase. Read-only, except the weekly ad spend staff type in.
//
// - One cohort = accounts created in one week (Monday start, America/Chicago) from one channel. Channel = first-touch:
//   the source of the account's first recorded visit; paid visits are split into Meta Ads, Google Ads, TikTok Ads and
//   Other Paid by their source name.
// - Money = net Cardbits top-ups (credited, or a chargeback we won) by those accounts within 7 and 30 days of signing
//   up, and to date. Refunded and charged-back top-ups count as $0. Gift card purchases are not top-ups.
// - A window only counts accounts old enough to have lived through it ("matured"), so a young cohort is never shown as
//   failing: paid7 / cents7 are over accounts at least 7 days old, cents30 over accounts at least 30 days old.
// - Ad spend: whole dollars per week and paid channel, typed in Card Broker, kept in SiteSharedValue "ad-spend".
//   Payback = 30-day top-ups / spend. At ~85¢ of profit per top-up dollar, about 1.2x is break-even.
// - Left out: staff and test accounts.
import type { PrismaClient } from "@prisma/client";
import { testCustomerIds } from "../core/test-accounts.server";

const TZ = "America/Chicago";
const NET_TOPUP = ["CREDITED", "CHARGEBACK_WON"];
const SPEND_KEY = "ad-spend";
export const PAID_CHANNELS = ["Meta Ads", "Google Ads", "TikTok Ads", "Other Paid"] as const;
const DAY = 864e5;

/** First-touch channel label from a visit's source and source name. Pure. */
export function channelOf(source: string | null, sourceName: string | null): string {
  const s = (source ?? "").toLowerCase();
  const n = (sourceName ?? "").toLowerCase();
  if (s === "paid") {
    if (/meta|facebook|\bfb\b|instagram|\big\b/.test(n)) return "Meta Ads";
    if (/google|adwords|youtube/.test(n)) return "Google Ads";
    if (/tiktok/.test(n)) return "TikTok Ads";
    return "Other Paid";
  }
  const names: Record<string, string> = {
    direct: "Direct", search: "Search", social: "Social", discord: "Discord", email: "Email", sms: "Text",
    referral: "Referral", campaign: "Other Campaign",
  };
  return names[s] ?? "Unknown";
}

/** Monday (America/Chicago) of the week holding `at`, as YYYY-MM-DD. Pure. */
export function weekOf(at: Date, tz = TZ): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(at);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  const local = new Date(Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day"))));
  const back = (["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")) + 7) % 7;
  return new Date(local.getTime() - back * DAY).toISOString().slice(0, 10);
}

export type CohortAccount = { id: string; createdAt: Date; source: string | null; sourceName: string | null };
export type CohortTopup = { customerId: string; cents: number; createdAt: Date };
export type CohortRow = {
  week: string; channel: string; paidChannel: boolean;
  signups: number; matured7: number; paid7: number; cents7: number; matured30: number; cents30: number;
  payers: number; centsToDate: number; spendCents: number | null;
};
export type SpendMap = Record<string, Record<string, number>>; // week → channel → cents

/** Cohort rows (newest week first, then channel by signups). Pure (tested). */
export function cohortRows(accounts: CohortAccount[], topups: CohortTopup[], spend: SpendMap, now: Date): CohortRow[] {
  const byCustomer = new Map<string, CohortTopup[]>();
  for (const t of topups) byCustomer.set(t.customerId, [...(byCustomer.get(t.customerId) ?? []), t]);
  const rows = new Map<string, CohortRow>();
  for (const a of accounts) {
    const week = weekOf(a.createdAt);
    const channel = channelOf(a.source, a.sourceName);
    const key = `${week}|${channel}`;
    const paidChannel = (PAID_CHANNELS as readonly string[]).includes(channel);
    const r = rows.get(key) ?? {
      week, channel, paidChannel, signups: 0, matured7: 0, paid7: 0, cents7: 0, matured30: 0, cents30: 0, payers: 0, centsToDate: 0,
      spendCents: paidChannel ? (spend[week]?.[channel] ?? null) : null,
    };
    rows.set(key, r);
    r.signups++;
    const age = now.getTime() - a.createdAt.getTime();
    const mine = byCustomer.get(a.id) ?? [];
    const within = (days: number) => mine.filter((t) => t.createdAt.getTime() - a.createdAt.getTime() < days * DAY);
    const all = mine.reduce((s, t) => s + t.cents, 0);
    if (all > 0) r.payers++;
    r.centsToDate += all;
    if (age >= 7 * DAY) {
      r.matured7++;
      const w7 = within(7).reduce((s, t) => s + t.cents, 0);
      if (w7 > 0) r.paid7++;
      r.cents7 += w7;
    }
    if (age >= 30 * DAY) {
      r.matured30++;
      r.cents30 += within(30).reduce((s, t) => s + t.cents, 0);
    }
  }
  // A paid week with spend but no signups still shows, so wasted spend is visible.
  for (const [week, byChannel] of Object.entries(spend)) {
    for (const [channel, cents] of Object.entries(byChannel)) {
      const key = `${week}|${channel}`;
      if (!rows.has(key) && cents > 0) rows.set(key, { week, channel, paidChannel: true, signups: 0, matured7: 0, paid7: 0, cents7: 0, matured30: 0, cents30: 0, payers: 0, centsToDate: 0, spendCents: cents });
    }
  }
  return [...rows.values()].sort((x, y) => (x.week === y.week ? y.signups - x.signups : x.week < y.week ? 1 : -1));
}

/** Reads the weekly ad spend map. */
export async function readSpend(db: PrismaClient): Promise<SpendMap> {
  const row = await db.siteSharedValue.findUnique({ where: { key: SPEND_KEY } });
  const v = row?.value;
  return v && typeof v === "object" && !Array.isArray(v) ? (v as SpendMap) : {};
}

/** Sets (or clears, with null) one week's spend for one paid channel. Returns the new map. */
export async function setSpend(db: PrismaClient, input: { week?: unknown; channel?: unknown; dollars?: unknown }): Promise<SpendMap | { error: string }> {
  const week = String(input.week ?? "");
  const channel = String(input.channel ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || weekOf(new Date(`${week}T18:00:00Z`)) !== week) return { error: "Week must be a Monday (YYYY-MM-DD)." };
  if (!(PAID_CHANNELS as readonly string[]).includes(channel)) return { error: "Unknown paid channel." };
  const raw = input.dollars;
  const cents = raw === null || raw === "" ? null : Math.round(Number(raw) * 100);
  if (cents !== null && (!Number.isFinite(cents) || cents < 0 || cents > 10_000_000)) return { error: "Spend must be between $0 and $100,000." };
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('site-ad-spend'))`;
    const map = await readSpend(tx as unknown as PrismaClient);
    const weekMap = { ...(map[week] ?? {}) };
    if (cents === null) delete weekMap[channel];
    else weekMap[channel] = cents;
    const next = { ...map, [week]: weekMap };
    if (!Object.keys(weekMap).length) delete next[week];
    await tx.siteSharedValue.upsert({ where: { key: SPEND_KEY }, create: { key: SPEND_KEY, value: next }, update: { value: next } });
    return next;
  });
}

/** View "ad-cohorts": the last `weeks` signup weeks (default 8, max 26). */
export async function adCohorts(db: PrismaClient, input: { weeks?: unknown }, deps: { now?: Date; env?: NodeJS.ProcessEnv } = {}) {
  const now = deps.now ?? new Date();
  const weeks = Math.min(26, Math.max(1, Math.floor(Number(input.weeks) || 8)));
  const since = new Date(new Date(`${weekOf(now)}T00:00:00Z`).getTime() - (weeks - 1) * 7 * DAY - DAY); // a day early; weekOf trims
  const ids = await testCustomerIds(db, deps.env ?? process.env, { fresh: true });
  const accounts = await db.$queryRaw<CohortAccount[]>`
    SELECT c.id, c."createdAt", f.source, f."sourceName"
    FROM "SiteCustomer" c
    LEFT JOIN LATERAL (SELECT source, "sourceName" FROM "SiteVisit" v WHERE v."customerId" = c.id ORDER BY v."startedAt" LIMIT 1) f ON true
    WHERE c."createdAt" >= ${since} AND NOT (c.id = ANY(${ids}::text[]))`;
  const minWeek = new Date(`${weekOf(now)}T00:00:00Z`).getTime() - (weeks - 1) * 7 * DAY;
  const inRange = accounts.filter((a) => new Date(`${weekOf(a.createdAt)}T00:00:00Z`).getTime() >= minWeek);
  const topups = inRange.length
    ? await db.$queryRaw<CohortTopup[]>`
        SELECT "customerId", cents, "createdAt" FROM "SiteTopup"
        WHERE "customerId" = ANY(${inRange.map((a) => a.id)}::text[]) AND kind = 'CARDBITS' AND status = ANY(${NET_TOPUP}::text[])`
    : [];
  const spend = await readSpend(db);
  const inWindow: SpendMap = Object.fromEntries(Object.entries(spend).filter(([w]) => new Date(`${w}T00:00:00Z`).getTime() >= minWeek));
  return {
    weeks, tz: TZ, asOf: now.toISOString(), paidChannels: PAID_CHANNELS, breakEvenPayback: 1.2,
    rows: cohortRows(inRange, topups.map((t) => ({ ...t, cents: Number(t.cents) })), inWindow, now),
  };
}
export type AdCohorts = Awaited<ReturnType<typeof adCohorts>>;
