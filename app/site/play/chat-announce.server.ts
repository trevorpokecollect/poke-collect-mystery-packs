// Staff announcements in chat (Trevor, Dec 9 2026: "a new feature for a staff announcement in chat").
// Staff post from Card Broker's Chat tab (routes/internal.site-chat.tsx, op "announce"). An announcement:
// - is pinned at the top of the chosen room(s) (Everyone, Pass or both) until it ends: after 1 hour to 7 days, or
//   "until ended" (endsAt null) when staff end it. A newer announcement in a room replaces the one pinned there.
// - is posted once into each room's feed as a staff message (customerId "staff:announce:<id>"), so it counts toward
//   the Chat button's unread number and stays in the history after the pin ends.
// - may carry one button to a cardbit.com page (site paths only, never another site).
// Staff text skips the customer filter (staff may write "cardbit.com/packs"), but stays plain text, 1-280 characters.
import type { PrismaClient } from "@prisma/client";
import { ChatError, MAX_LEN, isRoom, type Room } from "./chat.server";

type Db = PrismaClient;
export const ANNOUNCE_PREFIX = "staff:announce:";
/** Lengths staff can pick, in hours. 0 = until staff end it. */
export const ANNOUNCE_HOURS = [1, 6, 24, 72, 168, 0] as const;
const LABEL_MAX = 24;
const LINK_MAX = 200;

export const announceIdOf = (customerId: string) => (customerId.startsWith(ANNOUNCE_PREFIX) ? customerId.slice(ANNOUNCE_PREFIX.length) : null);

/** Plain text, one line, 1-280 characters. */
export function cleanAnnouncement(raw: unknown): string {
  const body = String(raw ?? "")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F​-‏‪-‮⁦-⁩]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!body) throw new ChatError("empty", "Type the announcement.");
  if ([...body].length > MAX_LEN) throw new ChatError("too_long", `Keep announcements under ${MAX_LEN} characters.`);
  return body;
}

/** A cardbit.com page path ("/packs", "/rewards#potw"), or a full https://cardbit.com URL cut down to its path. */
export function cleanLink(raw: unknown): string | null {
  let link = String(raw ?? "").trim();
  if (!link) return null;
  const full = /^https?:\/\/(www\.)?cardbit\.com(?=[/?#]|$)/i.exec(link);
  if (full) link = link.slice(full[0].length) || "/";
  if (!link.startsWith("/") || link.startsWith("//") || link.length > LINK_MAX || !/^\/[A-Za-z0-9\-._~/?#=&%+:]*$/.test(link)) {
    throw new ChatError("bad_link", "Buttons can only open a cardbit.com page, like /packs.");
  }
  return link;
}

function cleanButton(label: unknown, link: unknown) {
  const l = cleanLink(link);
  const text = String(label ?? "").replace(/\s+/g, " ").trim();
  if (!l) {
    if (text) throw new ChatError("bad_link", "Add the page the button opens, like /packs.");
    return { linkLabel: null, link: null };
  }
  if ([...text].length > LABEL_MAX) throw new ChatError("bad_label", `Keep the button under ${LABEL_MAX} characters.`);
  return { linkLabel: text || "Take a Look", link: l };
}

function cleanRooms(raw: unknown): Room[] {
  if (raw === "both") return ["main", "club"];
  if (isRoom(raw)) return [raw];
  throw new ChatError("bad_room", "Choose a room.");
}

const liveWhere = (now: Date) => ({ endedAt: null, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] });

export async function postAnnouncement(
  db: Db,
  input: { body?: unknown; rooms?: unknown; hours?: unknown; linkLabel?: unknown; link?: unknown },
  actor: string,
  now = new Date(),
) {
  const body = cleanAnnouncement(input.body);
  const rooms = cleanRooms(input.rooms);
  const h = Number(input.hours);
  if (!(ANNOUNCE_HOURS as readonly number[]).includes(h)) throw new ChatError("bad_hours", "Choose how long it stays pinned.");
  const button = cleanButton(input.linkLabel, input.link);
  const by = actor.replace(/^cardbroker:/, "").slice(0, 190) || "staff";
  const made = await db.$transaction(async (tx) => {
    // One at a time per room: two staff posting together can't leave two pins in a room.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('site-chat-announce', 0))`;
    await tx.siteChatAnnouncement.updateMany({
      where: { ...liveWhere(now), rooms: { hasSome: rooms } },
      data: { endedAt: now, endedBy: "replaced" },
    });
    const a = await tx.siteChatAnnouncement.create({
      data: { rooms, body, ...button, startsAt: now, endsAt: h ? new Date(now.getTime() + h * 3_600_000) : null, createdBy: by },
    });
    for (const room of rooms) {
      await tx.siteChatMessage.create({
        data: { room, customerId: ANNOUNCE_PREFIX + a.id, name: "Cardbit Staff", badge: "staff", body, createdAt: now },
      });
    }
    return a;
  });
  cache.clear();
  return { id: made.id, endsAt: made.endsAt?.toISOString() ?? null };
}

export async function endAnnouncement(db: Db, id: unknown, actor: string, now = new Date()) {
  if (typeof id !== "string" || !id || id.length > 64) throw new ChatError("bad_id", "Choose an announcement.");
  const { count } = await db.siteChatAnnouncement.updateMany({
    where: { id, ...liveWhere(now) },
    data: { endedAt: now, endedBy: actor.replace(/^cardbroker:/, "").slice(0, 190) || "staff" },
  });
  cache.clear();
  if (!count) throw new ChatError("gone", "That announcement already ended.", 404);
  return { ok: true };
}

/** Card Broker list: the newest 20, live first. */
export async function listAnnouncements(db: Db, now = new Date()) {
  const rows = await db.siteChatAnnouncement.findMany({ orderBy: { createdAt: "desc" }, take: 20 });
  return {
    hours: ANNOUNCE_HOURS,
    announcements: rows.map((a) => {
      const live = !a.endedAt && a.startsAt <= now && (!a.endsAt || a.endsAt > now);
      return {
        id: a.id,
        rooms: a.rooms,
        body: a.body,
        linkLabel: a.linkLabel,
        link: a.link,
        createdAt: a.createdAt.toISOString(),
        createdBy: a.createdBy,
        endsAt: a.endsAt?.toISOString() ?? null,
        endedAt: a.endedAt?.toISOString() ?? (a.endsAt && a.endsAt <= now ? a.endsAt.toISOString() : null),
        endedBy: a.endedBy,
        live,
      };
    }),
  };
}

export type LiveAnnouncement = { id: string; body: string; linkLabel: string | null; link: string | null; createdAt: string; endsAt: string | null };

// Chat polls every few seconds per reader, so each app copy reads the live pins at most every 5 s.
const CACHE_MS = 5_000;
const cache = new Map<string, { at: number; rows: (LiveAnnouncement & { rooms: string[] })[] }>();
export const resetAnnouncementCache = () => cache.clear();

/** The announcement pinned in a room now, or null. */
export async function liveAnnouncement(db: Db, room: Room, now = Date.now()): Promise<LiveAnnouncement | null> {
  let hit = cache.get("live");
  if (!hit || now - hit.at >= CACHE_MS) {
    const rows = await db.siteChatAnnouncement
      .findMany({ where: liveWhere(new Date(now)), orderBy: { startsAt: "desc" }, take: 10 })
      .catch(() => null);
    if (!rows) return null;
    hit = {
      at: now,
      rows: rows.map((a) => ({ id: a.id, rooms: a.rooms, body: a.body, linkLabel: a.linkLabel, link: a.link, createdAt: a.startsAt.toISOString(), endsAt: a.endsAt?.toISOString() ?? null })),
    };
    cache.set("live", hit);
  }
  const a = hit.rows.find((r) => r.rooms.includes(room) && (!r.endsAt || Date.parse(r.endsAt) > now));
  if (!a) return null;
  const { rooms: _rooms, ...out } = a;
  return out;
}
