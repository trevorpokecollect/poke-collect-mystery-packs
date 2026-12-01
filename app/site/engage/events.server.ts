// F11 limited editions and events (Trevor picked Nov 30 2026).
//
// - Events: staff schedule Double XP or Double Sparks windows (SiteEvent). During one, paid pack openings earn
//   that multiple of their pack XP or opening Sparks. Nothing else changes: no effect on spins, giveaway entries,
//   the Weekly Leaderboard (Cardbits spent) or pack odds. Demo Openings still earn nothing.
// - Limited packs: staff can mark a pack Limited until a date (SitePack.limitedUntil + limitedLabel). It shows a
//   Limited badge and countdown; when the date passes the badge goes away. Staff still decide when to retire it.
// Staff manage both from Card Broker through /internal/site-admin (ops "events", "event-create", "event-end", "pack-limited").
import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;
export const EVENT_KINDS = { double_xp: "Double XP", double_sparks: "Double Sparks" } as const;
export type EventKind = keyof typeof EVENT_KINDS;
const MAX_MULTIPLIER = 3;
const MAX_DAYS = 14;

let cache: { at: number; rows: { kind: string; multiplier: number; startsAt: Date; endsAt: Date; title: string; id: string }[] } | null = null;
const CACHE_MS = 30_000;

async function upcoming(db: Db, now: Date) {
  if (cache && now.getTime() - cache.at < CACHE_MS) return cache.rows;
  const rows = await db.siteEvent.findMany({
    where: { endsAt: { gt: now }, startsAt: { lt: new Date(now.getTime() + 7 * 86_400_000) } },
    orderBy: { startsAt: "asc" },
    select: { id: true, kind: true, title: true, multiplier: true, startsAt: true, endsAt: true },
  });
  cache = { at: now.getTime(), rows };
  return rows;
}
export const clearEventCache = () => { cache = null; };

/** The multiplier for a kind right now (1 when no event). Overlapping events of one kind don't stack: the highest wins. */
export async function eventMultiplier(db: Db, kind: EventKind, now = new Date()) {
  const rows = await upcoming(db, now);
  const live = rows.filter((r) => r.kind === kind && r.startsAt <= now && r.endsAt > now);
  return live.length ? Math.min(MAX_MULTIPLIER, Math.max(1, ...live.map((r) => r.multiplier))) : 1;
}

/** Live and upcoming (next 7 days) events for the site banner. */
export async function eventsView(db: Db, now = new Date()) {
  const rows = await upcoming(db, now);
  return rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, multiplier: r.multiplier, live: r.startsAt <= now, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString() }));
}

export class EventError extends Error {}

export async function createEvent(db: PrismaClient, actor: string, b: Record<string, unknown>) {
  const kind = String(b.kind ?? "") as EventKind;
  if (!(kind in EVENT_KINDS)) throw new EventError("Pick Double XP or Double Sparks.");
  const multiplier = Number(b.multiplier ?? 2);
  if (!Number.isFinite(multiplier) || multiplier <= 1 || multiplier > MAX_MULTIPLIER) throw new EventError(`Multiplier must be above 1 and at most ${MAX_MULTIPLIER}.`);
  const startsAt = new Date(String(b.startsAt ?? ""));
  const endsAt = new Date(String(b.endsAt ?? ""));
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) throw new EventError("Set a start and an end after it.");
  if (endsAt.getTime() - startsAt.getTime() > MAX_DAYS * 86_400_000) throw new EventError(`Events last at most ${MAX_DAYS} days.`);
  if (endsAt <= new Date()) throw new EventError("That end time has already passed.");
  const title = String(b.title ?? "").trim().slice(0, 60) || `${EVENT_KINDS[kind]}${multiplier === 2 ? "" : ` ×${multiplier}`}`;
  const row = await db.siteEvent.create({ data: { kind, title, multiplier, startsAt, endsAt, createdBy: actor.slice(0, 120) } });
  clearEventCache();
  return row;
}

export async function endEvent(db: PrismaClient, id: unknown) {
  const now = new Date();
  const ev = typeof id === "string" ? await db.siteEvent.findUnique({ where: { id } }) : null;
  if (!ev) throw new EventError("Event not found.");
  // Ending a scheduled event before it starts removes it; ending a live one stops it now.
  if (ev.startsAt > now) await db.siteEvent.delete({ where: { id: ev.id } });
  else if (ev.endsAt > now) await db.siteEvent.update({ where: { id: ev.id }, data: { endsAt: now } });
  clearEventCache();
  return { ok: true };
}

export async function listEvents(db: PrismaClient) {
  return db.siteEvent.findMany({ orderBy: { startsAt: "desc" }, take: 50 });
}

export async function setPackLimited(db: PrismaClient, b: Record<string, unknown>) {
  const packId = String(b.packId ?? "");
  const pack = await db.sitePack.findUnique({ where: { id: packId }, select: { id: true } });
  if (!pack) throw new EventError("Pack not found.");
  if (b.until == null || b.until === "") {
    await db.sitePack.update({ where: { id: packId }, data: { limitedUntil: null, limitedLabel: null } });
    return { packId, limitedUntil: null };
  }
  const until = new Date(String(b.until));
  if (Number.isNaN(until.getTime()) || until <= new Date()) throw new EventError("Pick a future end date.");
  const label = String(b.label ?? "").trim().slice(0, 32) || "Limited";
  await db.sitePack.update({ where: { id: packId }, data: { limitedUntil: until, limitedLabel: label } });
  return { packId, limitedUntil: until.toISOString(), label };
}
