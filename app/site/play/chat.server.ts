// Cardbit site live chat. Two rooms: "main" for every signed-in 18+ account and "club" for Cardbit
// Club members. Off unless SITE_CHAT=on. Clients poll GET /api/chat while the panel is open.
//
// Emotes (Dec 1 2026): a message can be an emote reaction (sendEmote) and anyone can react to a message with one
// emote (reactToMessage). Both use the same access, mute and pace rules; emotes are a fixed list, never free text.
//
// Safety rules (kept server-side so the UI can't skip them):
// - Signed in, 18+ confirmed, not frozen/closed, not on a cool-off or self-exclusion (a break hides chat).
// - Plain text, 1-280 characters, through the instant filter (chat-filter.server.ts: slurs, threats, links, contact
//   details, payment apps and "DM me", spam, caps), then the AI check (chat-moderation.server.ts) when it's on.
// - One message every 3 seconds, at most 10 a minute, no repeating the same message within a minute.
// - Strikes from the filter and AI check auto-mute repeat offenders; readers can report messages.
// - Staff (SITE_STAFF_EMAILS) can delete any message, mute or ban an author and undo it, all from the chat itself
//   (Trevor, Dec 28 2026). Muted and banned accounts can read only.
// Customer ids are never sent to the browser: staff act on a message id and the server finds the author.
import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { AVATAR_COLORS, defaultColor, levelForXp, withIdle } from "../../lib/cardbit-levels";
import { ageConfirmed } from "../../lib/cardbit-age.server";
import { PlayPaused, assertNotPaused } from "./limits.server";
import { activeTier, activeTiers } from "./subscriptions.server";
import { SITE_SHOP, alias } from "../rewards/rewards.server";
import { staffEmails } from "../shipping/staff.server";
import { PLAN } from "./plan-brand";
import { shownIcon } from "./pass-icons";
import { shownRing } from "./pass-rings";
import { profileLinks } from "../engage/profiles.server";
import { displayNames } from "../engage/social/usernames.server";
import { type FilterHit, filterMessage } from "./chat-filter.server";
import { AUTO_ACTOR, BAN_UNTIL, type Classifier, aiOn, claudeClassify, recordAiHide, recordAiReview, recordFilterBlock } from "./chat-moderation.server";
import { EmoteError, assertReactPace, emoteArtFor } from "./emotes.server";
import { emoteById, groupReactions, isEmoteId, emoteUrl, emoteStillUrl } from "./emotes";
import { tipLink } from "./chat-tips.server";
import { hatIcon, hatHolders, scarfField } from "../engage/santa-hat.server";

type Db = PrismaClient;
export const ROOMS = ["main", "club"] as const;
export type Room = (typeof ROOMS)[number];
export const isRoom = (r: unknown): r is Room => typeof r === "string" && (ROOMS as readonly string[]).includes(r);
export const MAX_LEN = 280;
export const HISTORY = 50;
const GAP_MS = 3_000;
const PER_MINUTE = 10;
export const MUTE_HOURS = [1, 24, 168, 720] as const;

export const chatOn = (env: NodeJS.ProcessEnv = process.env) => env.SITE_CHAT === "on";

// Who's here: readers seen polling in the last minute, per room. Shared through SitePresence so every
// app-site copy counts the same people (Dec 4 2026; it was one process's memory). Each copy writes a reader's
// row at most every 15 s (or on a room change) and reads the counts at most every 5 s.
// Dec 7 2026 (Trevor): "Online" counts EVERY signed-in visitor on the site, not only chat readers: chat readers
// (SitePresence, last minute) plus signed-in visits seen by the page beacon in the last 5 minutes (SiteVisit, the
// same window as Card Broker's Live view). The Pass room counts the Pack Pass members among them, plus anyone
// reading the Pass room (staff).
const ONLINE_MS = 60_000;
export const SITE_ONLINE_MS = 5 * 60_000;
const WRITE_MS = 15_000;
const READ_MS = 5_000;
const wrote = new Map<string, { room: Room; at: number }>();
export function markSeen(db: Db, customerId: string, room: Room, now = Date.now()): Promise<void> {
  const last = wrote.get(customerId);
  if (last && last.room === room && now - last.at < WRITE_MS) return Promise.resolve();
  wrote.set(customerId, { room, at: now });
  if (wrote.size > 5_000) for (const [k, v] of wrote) if (now - v.at > ONLINE_MS) wrote.delete(k);
  const seenAt = new Date(now);
  return db.sitePresence
    .upsert({ where: { customerId }, create: { customerId, room, seenAt }, update: { room, seenAt } })
    .then(() => undefined)
    .catch(() => { wrote.delete(customerId); });
}
const signedInVisits = (db: Db, now: number, customerIds?: string[]) =>
  db.siteVisit
    .findMany({
      where: { customerId: customerIds ? { in: customerIds } : { not: null }, lastSeenAt: { gt: new Date(now - SITE_ONLINE_MS) } },
      orderBy: { lastSeenAt: "desc" },
      select: { customerId: true, lastSeenAt: true },
      take: 10_000,
    })
    .catch(() => [] as { customerId: string | null; lastSeenAt: Date }[]);
/** Which of these customers are on the site now (friends list "Online" dots). */
export async function onlineSet(db: Db, customerIds: string[], now = Date.now()) {
  if (!customerIds.length) return new Set<string>();
  const [rows, visits] = await Promise.all([
    db.sitePresence
      .findMany({ where: { customerId: { in: customerIds }, seenAt: { gt: new Date(now - ONLINE_MS) } }, select: { customerId: true } })
      .catch(() => [] as { customerId: string }[]),
    signedInVisits(db, now, customerIds),
  ]);
  return new Set([...rows.map((r) => r.customerId), ...visits.map((v) => v.customerId!).filter(Boolean)]);
}
type Here = { customerId: string; room: string };
let recent: { at: number; rows: Here[] } | null = null;
let recentLoad: Promise<Here[]> | null = null;
async function loadPresence(db: Db, now: number): Promise<Here[]> {
  const [chat, visits] = await Promise.all([
    db.sitePresence
      .findMany({ where: { seenAt: { gt: new Date(now - ONLINE_MS) } }, orderBy: { seenAt: "desc" }, select: { customerId: true, room: true, seenAt: true }, take: 5_000 }),
    signedInVisits(db, now),
  ]);
  // Newest first, one row per customer; a chat reader keeps the room they're reading.
  const seen = new Map<string, { room: string; at: number }>();
  for (const r of chat) seen.set(r.customerId, { room: r.room, at: r.seenAt.getTime() });
  for (const v of visits) {
    if (!v.customerId) continue;
    const had = seen.get(v.customerId);
    if (!had) seen.set(v.customerId, { room: "", at: v.lastSeenAt.getTime() });
    else if (v.lastSeenAt.getTime() > had.at) had.at = v.lastSeenAt.getTime();
  }
  const ids = [...seen.keys()];
  const members = await activeTiers(db, ids, new Date(now)).catch(() => new Map());
  return ids
    .map((id) => {
      const s = seen.get(id)!;
      return { customerId: id, room: s.room === "club" || members.has(id) ? "club" : "main", at: s.at };
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, 5_000)
    .map(({ customerId, room }) => ({ customerId, room }));
}
async function recentPresence(db: Db, now: number) {
  if (recent && now - recent.at < READ_MS) return recent.rows;
  if (!recentLoad) {
    recentLoad = loadPresence(db, now)
      .then((rows) => { recent = { at: now, rows }; return rows; })
      .catch(() => recent?.rows ?? [])
      .finally(() => { recentLoad = null; });
  }
  return recentLoad;
}
/** Signed-in collectors on the site now, newest first ("Who's Here" in the chat header). Pass room: members only. */
export async function onlineIn(db: Db, room: Room, now = Date.now(), limit = 60) {
  const rows = await recentPresence(db, now);
  return rows.filter((r) => room === "main" || r.room === room).slice(0, limit).map((r) => r.customerId);
}
export async function onlineCounts(db: Db, now = Date.now()) {
  const rows = await recentPresence(db, now);
  let club = 0;
  for (const r of rows) if (r.room === "club") club++;
  return { main: rows.length, club };
}
export const resetPresenceCache = () => { recent = null; wrote.clear(); };

export class ChatError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
    readonly hit?: FilterHit,
  ) {
    super(message);
  }
}

/** Normalizes a message, or throws ChatError with a customer-facing reason. */
export function cleanBody(raw: unknown): string {
  const body = String(raw ?? "")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F​-‏‪-‮⁦-⁩]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!body) throw new ChatError("empty", "Type a message.");
  if ([...body].length > MAX_LEN) throw new ChatError("too_long", `Keep messages under ${MAX_LEN} characters.`);
  const hit = filterMessage(body);
  if (hit) throw new ChatError(hit.category, hit.message, 400, hit);
  return body;
}

export type Viewer = { id: string; email: string | null; frozenAt: Date | null; closedAt?: Date | null };

export const isStaff = (v: Viewer | null, env: NodeJS.ProcessEnv = process.env) =>
  Boolean(v?.email && staffEmails(env).has(v.email.trim().toLowerCase()));

/** What the viewer may do. Reading needs a signed-in 18+ account that isn't on a break. */
export async function chatAccess(db: Db, v: Viewer | null, env: NodeJS.ProcessEnv = process.env) {
  if (!v) return { canRead: false as const, reason: "sign_in" as const };
  if (v.frozenAt || v.closedAt) return { canRead: false as const, reason: "on_hold" as const };
  try {
    await assertNotPaused(db, v.id);
  } catch (e) {
    if (e instanceof PlayPaused) return { canRead: false as const, reason: "paused" as const };
    throw e;
  }
  if (!(await ageConfirmed(db, SITE_SHOP, v.id))) return { canRead: false as const, reason: "age" as const };
  const staff = isStaff(v, env);
  const [tier, mute] = await Promise.all([activeTier(db, v.id), db.siteChatMute.findUnique({ where: { customerId: v.id } })]);
  const mutedUntil = mute && mute.until > new Date() ? mute.until : null;
  return { canRead: true as const, staff, club: Boolean(tier) || staff, tier: tier?.id ?? null, mutedUntil, banned: !!mutedUntil && mutedUntil >= BAN_UNTIL };
}

type Access = Awaited<ReturnType<typeof chatAccess>>;
const roomAllowed = (a: Access, room: Room) => a.canRead && (room === "main" || ("club" in a && a.club));

export async function listMessages(db: Db, access: Access, room: Room, viewerId?: string) {
  if (!roomAllowed(access, room)) return [];
  const staff = "staff" in access && access.staff;
  const rows = await db.siteChatMessage.findMany({
    where: { room, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: HISTORY,
    select: { id: true, customerId: true, name: true, iconId: true, iconColor: true, badge: true, level: true, body: true, emote: true, replyToId: true, replyName: true, replyBody: true, createdAt: true },
  });
  // Emote reactions on messages (Dec 1 2026), grouped per emote with the viewer's own pick marked.
  const reactRows = rows.length ? await db.siteChatReaction.findMany({ where: { messageId: { in: rows.map((r) => r.id) } } }).catch(() => []) : [];
  // A quote of a message staff removed shows as removed, never the removed text.
  const quoted = [...new Set(rows.map((r) => r.replyToId).filter((x): x is string => !!x))];
  const live = new Set(
    quoted.length ? (await db.siteChatMessage.findMany({ where: { id: { in: quoted }, deletedAt: null }, select: { id: true } })).map((r) => r.id) : [],
  );
  // F4: names link to public collector profiles (staff and private profiles get no link).
  const authors = rows.filter((r) => r.badge !== "staff").map((r) => r.customerId);
  const links = await profileLinks(db, authors).catch(() => new Map<string, string>());
  // Usernames (Dec 1 2026): show each author's current name, so a rename or a staff reset applies to old messages too.
  const names = await displayNames(db, authors).catch(() => new Map<string, string>());
  // BitBot idle animations (Dec 4 2026): every message shows its author's current idle style, old messages too.
  const authorIds = [...new Set(rows.map((r) => r.customerId))];
  // Icon Rings (Dec 5 2026): each author's current ring pick, judged against the plan they had when they sent it.
  const looks = authorIds.length ? await db.cardbitProfile.findMany({ where: { shop: SITE_SHOP, customerId: { in: authorIds } }, select: { customerId: true, iconIdle: true, ringId: true } }).catch(() => []) : [];
  const idles = new Map(looks.map((p) => [p.customerId, p.iconIdle]));
  const rings = new Map(looks.map((p) => [p.customerId, p.ringId]));
  const hats = await hatHolders(db, authorIds); // Santa Hat (Dec 2026)
  // Staff (Trevor, Dec 1 2026): a staff member who picked a username shows it, still with the Staff badge; without one,
  // "Cardbit Staff". Never the anonymous alias for staff.
  const staffIds = [...new Set(rows.filter((r) => r.badge === "staff").map((r) => r.customerId))];
  const staffNames = new Map(
    (staffIds.length ? await db.siteCustomer.findMany({ where: { id: { in: staffIds }, username: { not: null } }, select: { id: true, username: true } }).catch(() => []) : []).map((c) => [c.id, c.username!]),
  );
  // Staff see who is already muted or banned, on the message itself.
  const mutes = new Map((staff && authorIds.length ? await db.siteChatMute.findMany({ where: { customerId: { in: authorIds }, until: { gt: new Date() } } }).catch(() => []) : []).map((m) => [m.customerId, m.until]));
  // Blocked collectors' messages are hidden from the person who blocked them.
  const blocked = viewerId ? new Set((await db.siteBlock.findMany({ where: { blockerId: viewerId }, select: { blockedId: true } })).map((b) => b.blockedId)) : new Set<string>();
  return rows.reverse().filter((r) => !blocked.has(r.customerId)).map(({ customerId, iconColor, replyToId, replyName, replyBody, emote, ...r }) => {
    r.iconId = hatIcon(hats, customerId, withIdle(shownIcon(r.iconId?.split("~")[0]), idles.get(customerId))); // old emote icons show the character; current idle animation
    if (r.badge !== "staff" && names.has(customerId)) r.name = names.get(customerId)!;
    if (r.badge === "staff") r.name = staffNames.get(customerId) ?? "Cardbit Staff";
    const c = AVATAR_COLORS.find((x) => x.id === iconColor) ?? AVATAR_COLORS[0];
    const profile = r.badge === "staff" ? null : links.get(customerId) ?? null;
    const reply = replyToId ? (live.has(replyToId) ? { id: replyToId, name: replyName, body: replyBody } : { id: replyToId, name: null, body: null, removed: true }) : null;
    const em = emote ? emoteById(emote.slice(emote.lastIndexOf("-") + 1)) : null;
    const emoteOut = emote && em ? { id: em.id, name: em.name, art: emote, url: emoteUrl(emote), still: emoteStillUrl(emote) } : null;
    const reactions = groupReactions(reactRows.filter((x) => x.messageId === r.id && !blocked.has(x.customerId)), viewerId);
    // Cardbit Tips (Dec 4 2026): Latch's feature tips carry a Learn More button to the feature.
    const tip = tipLink(customerId);
    // Staff announcements (Dec 9 2026, chat-announce.server.ts) post into the feed as "staff:announce:<id>".
    const ring = shownRing(rings.get(customerId), r.badge === "staff" ? null : r.badge);
    return { ...r, ring, emote: emoteOut, reactions, reply, bg: c.bg, fg: c.fg, createdAt: r.createdAt.toISOString(), canModerate: staff, ...(mutes.has(customerId) ? { muted: { until: mutes.get(customerId)!.toISOString(), banned: mutes.get(customerId)! >= BAN_UNTIL } } : {}), mine: !!viewerId && customerId === viewerId, profile, ...scarfField(hats, customerId), ...(tip ? { tip } : {}), ...(customerId.startsWith("staff:announce:") ? { announce: true } : {}) };
  });
}

const recentFor = (db: Pick<Db, "siteChatMessage">, customerId: string, now: number) =>
  db.siteChatMessage.findMany({
    where: { customerId, createdAt: { gte: new Date(now - 60_000) } },
    orderBy: { createdAt: "desc" },
    select: { body: true, createdAt: true },
  });
// gapMs: the longer wait for accounts that never paid (unlock.server.ts FREE_CHAT_GAP_MS).
function assertPace(recent: { body: string; createdAt: Date }[], body: string, now: number, gapMs = GAP_MS) {
  const since = recent[0] ? now - recent[0].createdAt.getTime() : Infinity;
  if (since < gapMs) throw new ChatError("slow_down", gapMs > GAP_MS ? `You can send your next message in ${Math.ceil((gapMs - since) / 1000)} seconds.` : "Slow down a little.", 429);
  if (recent.length >= PER_MINUTE) throw new ChatError("slow_down", "You're sending messages too fast. Try again in a minute.", 429);
  if (recent.some((r) => r.body.toLowerCase() === body.toLowerCase())) throw new ChatError("repeat", "You just sent that.", 429);
}
const mutedNote = (until: Date | null) => (until ? " You're muted in chat for now." : "");

export async function sendMessage(
  db: Db,
  v: Viewer,
  room: Room,
  raw: unknown,
  env: NodeJS.ProcessEnv = process.env,
  replyTo?: unknown,
  classify: Classifier = claudeClassify,
  gapMs?: number,
) {
  const access = await chatAccess(db, v, env);
  if (!access.canRead) throw new ChatError(access.reason, "You can't use chat right now.", 403);
  if (!roomAllowed(access, room)) throw new ChatError("club_only", `The ${PLAN.short} room is for ${PLAN.name} members.`, 403);
  if (access.mutedUntil) throw new ChatError("muted", access.banned ? "You're banned from chat." : "You're muted in chat for now.", 403);
  let body: string;
  try {
    body = cleanBody(raw);
  } catch (e) {
    if (e instanceof ChatError && e.hit?.strike && !access.staff) {
      const until = await recordFilterBlock(db, v.id, room, String(raw ?? "").slice(0, 1000), e.hit);
      throw new ChatError(e.code, e.message + mutedNote(until), 400);
    }
    throw e;
  }
  // Cheap pace check first so spam never reaches the AI check; repeated inside the locked transaction below.
  assertPace(await recentFor(db, v.id, Date.now()), body, Date.now(), gapMs);
  const target = typeof replyTo === "string" && replyTo
    ? await db.siteChatMessage.findFirst({ where: { id: replyTo, room, deletedAt: null }, select: { id: true, name: true, body: true, emote: true } })
    : null;
  if (target && !target.body && target.emote) target.body = `${emoteById(target.emote.slice(target.emote.lastIndexOf("-") + 1))?.name ?? "An"} Emote`;
  if (replyTo && !target) throw new ChatError("reply_gone", "That message is gone.", 404);

  const verdict = access.staff || !aiOn(env)
    ? null
    : await classify({
        body,
        room,
        replyTo: target ? { name: target.name, body: target.body } : null,
        context: (await db.siteChatMessage.findMany({ where: { room, deletedAt: null, emote: null }, orderBy: { createdAt: "desc" }, take: 4, select: { name: true, body: true } })).reverse(),
      });
  if (verdict?.action === "hide") {
    const until = await recordAiHide(db, v.id, room, body, verdict);
    throw new ChatError("held", "That message wasn't posted because it breaks the chat rules." + mutedNote(until), 422);
  }

  const created = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"site-chat:" + v.id}, 0))`;
    const now = Date.now();
    assertPace(await recentFor(tx, v.id, now), body, now, gapMs);
    const profile = await tx.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId: v.id } } });
    const iconId = withIdle(shownIcon(profile?.iconId, access.tier), profile?.iconIdle); // Pass emotes only while the plan allows them; animated idle (Dec 4 2026)
    return tx.siteChatMessage.create({
      data: {
        room,
        customerId: v.id,
        name: access.staff
          ? ((await tx.siteCustomer.findUnique({ where: { id: v.id }, select: { username: true } }))?.username ?? "Cardbit Staff")
          : (await displayNames(tx, [v.id])).get(v.id) ?? alias(v.id),
        iconId,
        iconColor: profile?.iconColor ?? defaultColor(v.id),
        badge: access.staff ? "staff" : access.tier,
        level: access.staff ? null : levelForXp(profile?.xp ?? 0),
        body,
        ...(target ? { replyToId: target.id, replyName: target.name, replyBody: [...target.body].slice(0, 90).join("") } : {}),
      },
      select: { id: true },
    });
  });
  if (verdict?.action === "review") await recordAiReview(db, v.id, room, created.id, body, verdict);
  return created;
}

export async function deleteMessage(db: Db, staff: Viewer, id: unknown, env: NodeJS.ProcessEnv = process.env) {
  if (!isStaff(staff, env)) throw new ChatError("forbidden", "Staff only.", 403);
  if (typeof id !== "string") throw new ChatError("bad_id", "Choose a message.");
  const { count } = await db.siteChatMessage.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), deletedBy: staff.email } });
  return count === 1;
}

/**
 * A staff mute or ban also clears the author's messages from the last 24 hours, in both rooms. It was one hour until
 * Dec 28 2026: Trevor muted someone 5 hours after they posted, everything stayed up, and the mute looked broken.
 */
export const CLEAR_MS = 24 * 3_600_000;
export const authorMessages = (customerId: string) => ({ customerId, deletedAt: null, createdAt: { gte: new Date(Date.now() - CLEAR_MS) } });

async function authorOf(db: Db, staff: Viewer, id: unknown, env: NodeJS.ProcessEnv) {
  if (!isStaff(staff, env)) throw new ChatError("forbidden", "Staff only.", 403);
  const msg = typeof id === "string" ? await db.siteChatMessage.findUnique({ where: { id }, select: { customerId: true, name: true } }) : null;
  if (!msg) throw new ChatError("bad_id", "That message is gone.", 404);
  if (msg.customerId === staff.id) throw new ChatError("self", "You can't mute yourself.");
  if (msg.customerId.startsWith("staff:")) throw new ChatError("staff", "Staff messages can't be muted.");
  const who = await db.siteCustomer.findUnique({ where: { id: msg.customerId }, select: { email: true } });
  if (who?.email && staffEmails(env).has(who.email.trim().toLowerCase())) throw new ChatError("staff", "Staff can't be muted or banned.");
  const name = (await displayNames(db, [msg.customerId]).catch(() => new Map<string, string>())).get(msg.customerId) ?? msg.name;
  return { customerId: msg.customerId, name };
}
const clearAuthor = (db: Pick<Db, "siteChatMessage">, customerId: string, staff: Viewer) =>
  db.siteChatMessage.updateMany({ where: authorMessages(customerId), data: { deletedAt: new Date(), deletedBy: staff.email } });

/** Mutes the author of a message for some hours, or bans them (hours "ban"), and clears their last 24 hours of messages. */
export async function muteAuthor(db: Db, staff: Viewer, id: unknown, hours: unknown, env: NodeJS.ProcessEnv = process.env) {
  if (!isStaff(staff, env)) throw new ChatError("forbidden", "Staff only.", 403);
  const ban = hours === "ban";
  const h = Number(hours);
  if (!ban && !(MUTE_HOURS as readonly number[]).includes(h)) throw new ChatError("bad_hours", "Choose how long to mute.");
  const { customerId, name } = await authorOf(db, staff, id, env);
  const until = ban ? BAN_UNTIL : new Date(Date.now() + h * 3_600_000);
  const set = { until, byEmail: staff.email!, reason: ban ? "ban" : "staff" };
  const [, cleared] = await db.$transaction([
    db.siteChatMute.upsert({ where: { customerId }, create: { customerId, ...set }, update: set }),
    clearAuthor(db, customerId, staff),
  ]);
  return { name, until, banned: ban, removed: cleared.count };
}

/** Clears an author's last 24 hours of messages without muting them. */
export async function clearMessages(db: Db, staff: Viewer, id: unknown, env: NodeJS.ProcessEnv = process.env) {
  const { customerId, name } = await authorOf(db, staff, id, env);
  return { name, removed: (await clearAuthor(db, customerId, staff)).count };
}

// Staff name a muted account by this key, so customer ids stay out of the browser here too.
const muteKey = (customerId: string) => createHash("sha256").update("chat-mute:" + customerId).digest("hex").slice(0, 32);
const liveMutes = (db: Db) => db.siteChatMute.findMany({ where: { until: { gt: new Date() } }, orderBy: { updatedAt: "desc" }, take: 500 });

/** Everyone muted or banned now, newest first, for the staff list in chat. */
export async function mutedList(db: Db, staff: Viewer, env: NodeJS.ProcessEnv = process.env) {
  if (!isStaff(staff, env)) throw new ChatError("forbidden", "Staff only.", 403);
  const rows = await liveMutes(db);
  const names = await displayNames(db, rows.map((r) => r.customerId)).catch(() => new Map<string, string>());
  return rows.map((r) => ({ key: muteKey(r.customerId), name: names.get(r.customerId) ?? alias(r.customerId), until: r.until.toISOString(), banned: r.until >= BAN_UNTIL, auto: r.byEmail === AUTO_ACTOR }));
}

/** Lifts a mute or ban, by the staff list's key or by one of the author's messages. Cleared messages stay cleared. */
export async function unmuteAuthor(db: Db, staff: Viewer, by: { id?: unknown; key?: unknown }, env: NodeJS.ProcessEnv = process.env) {
  if (!isStaff(staff, env)) throw new ChatError("forbidden", "Staff only.", 403);
  const customerId = typeof by.key === "string" && by.key
    ? (await liveMutes(db)).find((r) => muteKey(r.customerId) === by.key)?.customerId
    : typeof by.id === "string" ? (await db.siteChatMessage.findUnique({ where: { id: by.id }, select: { customerId: true } }))?.customerId : undefined;
  if (!customerId) throw new ChatError("bad_id", "They aren't muted anymore.", 404);
  await db.siteChatMute.deleteMany({ where: { customerId } });
  return { name: (await displayNames(db, [customerId]).catch(() => new Map<string, string>())).get(customerId) ?? alias(customerId) };
}

/**
 * Send an emote reaction as a chat message (Dec 1 2026): the sender's BitBot performs it once, then rests. Same access
 * and mute rules and the same pace limit as typed messages (sending the same emote twice is fine; it's still paced).
 * Emotes are a fixed list, so there's nothing for the filter or the AI check to read.
 */
export async function sendEmote(db: Db, v: Viewer, room: Room, emote: unknown, env: NodeJS.ProcessEnv = process.env, gapMs?: number) {
  const access = await chatAccess(db, v, env);
  if (!access.canRead) throw new ChatError(access.reason, "You can't use chat right now.", 403);
  if (!roomAllowed(access, room)) throw new ChatError("club_only", `The ${PLAN.short} room is for ${PLAN.name} members.`, 403);
  if (access.mutedUntil) throw new ChatError("muted", access.banned ? "You're banned from chat." : "You're muted in chat for now.", 403);
  if (!isEmoteId(emote)) throw new ChatError("emote", "Pick an emote.");
  let art: string;
  try {
    art = (await emoteArtFor(db, v.id, emote)).art;
  } catch (e) {
    if (e instanceof EmoteError) throw new ChatError(e.code, e.message, e.status);
    throw e;
  }
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"site-chat:" + v.id}, 0))`;
    const now = Date.now();
    assertPace((await recentFor(tx, v.id, now)).map((r) => ({ ...r, body: r.body || "\u0000emote" })), "\u0001", now, gapMs);
    const profile = await tx.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId: v.id } } });
    return tx.siteChatMessage.create({
      data: {
        room,
        customerId: v.id,
        name: access.staff
          ? ((await tx.siteCustomer.findUnique({ where: { id: v.id }, select: { username: true } }))?.username ?? "Cardbit Staff")
          : (await displayNames(tx, [v.id])).get(v.id) ?? alias(v.id),
        iconId: withIdle(shownIcon(profile?.iconId), profile?.iconIdle),
        iconColor: profile?.iconColor ?? defaultColor(v.id),
        badge: access.staff ? "staff" : access.tier,
        level: access.staff ? null : levelForXp(profile?.xp ?? 0),
        body: "",
        emote: art,
      },
      select: { id: true },
    });
  });
}

/** Add (or change, or clear with emote null) the viewer's emote reaction on a message in this room. */
export async function reactToMessage(db: Db, v: Viewer, room: Room, id: unknown, emote: unknown, env: NodeJS.ProcessEnv = process.env) {
  const access = await chatAccess(db, v, env);
  if (!access.canRead) throw new ChatError(access.reason, "You can't use chat right now.", 403);
  if (!roomAllowed(access, room)) throw new ChatError("club_only", `The ${PLAN.short} room is for ${PLAN.name} members.`, 403);
  if (access.mutedUntil) throw new ChatError("muted", access.banned ? "You're banned from chat." : "You're muted in chat for now.", 403);
  const msg = typeof id === "string" ? await db.siteChatMessage.findFirst({ where: { id, room, deletedAt: null }, select: { id: true } }) : null;
  if (!msg) throw new ChatError("bad_id", "That message is gone.", 404);
  if (emote === null) {
    await db.siteChatReaction.deleteMany({ where: { messageId: msg.id, customerId: v.id } });
    return { cleared: true };
  }
  if (!isEmoteId(emote)) throw new ChatError("emote", "Pick an emote.");
  try {
    await assertReactPace(db, v.id);
    const { art } = await emoteArtFor(db, v.id, emote);
    await db.siteChatReaction.upsert({
      where: { messageId_customerId: { messageId: msg.id, customerId: v.id } },
      create: { messageId: msg.id, customerId: v.id, emote, art },
      update: { emote, art, createdAt: new Date() },
    });
  } catch (e) {
    if (e instanceof EmoteError) throw new ChatError(e.code, e.message, e.status);
    throw e;
  }
  return { cleared: false };
}
