// Friends, blocks and 1:1 friend chat (Trevor, Dec 1 2026).
//
// - A friendship is one SiteFriend row per pair (aId < bId). Its id is the only handle the browser ever sees for a
//   friend: customer ids never leave the server.
// - Requests: by exact username, from a chat message, or from a public profile. Both people need a username and
//   chat access (signed in, 18+, not on a break or on hold). Nobody can send requests to someone who turned them off
//   or who blocked them. Limits: 250 friends, 30 waiting requests, 20 new requests a day.
// - Block: removes the friendship and any request, hides their public chat messages from you, and stops requests,
//   friend chat and trades both ways. Blocks are silent (the blocked person isn't told).
// - Friend chat: only between friends. Same rules as public chat: the instant filter, the AI check, pacing,
//   strikes and mutes (a chat mute also mutes friend chat). Either side can report a message; reports go to the same
//   Card Broker Flagged queue (room "dm"). Staff can read reported messages.
import type { Prisma, PrismaClient } from "@prisma/client";
import { AVATAR_COLORS, defaultColor, levelForXp, withIdle } from "../../../lib/cardbit-levels";
import { shownIcon } from "../../play/pass-icons";
import { shownRing } from "../../play/pass-rings";
import { activeTiers } from "../../play/subscriptions.server";
import { SITE_SHOP } from "../../rewards/rewards.server";
import { profileLinks } from "../profiles.server";
import { addNotice } from "../notices.server";
import { ChatError, MAX_LEN, chatAccess, cleanBody, onlineSet, type Viewer } from "../../play/chat.server";
import { type Classifier, aiOn, claudeClassify, recordAiHide, recordAiReview, recordFilterBlock, REPORT_REASONS } from "../../play/chat-moderation.server";
import { alias, usernameKey } from "./usernames.server";
import { hatIcon, hatHolders, scarfField } from "../santa-hat.server";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
export const MAX_FRIENDS = 250;
export const MAX_PENDING = 30;
export const REQUESTS_PER_DAY = 20;
const DM_GAP_MS = 1_500;
const DM_PER_MINUTE = 20;
const DM_HISTORY = 60;

export class SocialError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export const pairOf = (x: string, y: string) => (x < y ? { aId: x, bId: y } : { aId: y, bId: x });
export const otherOf = (row: { aId: string; bId: string }, me: string) => (row.aId === me ? row.bId : row.aId);

/** Blocked either way? */
export async function blockedBetween(db: Db | Tx, x: string, y: string) {
  return !!(await db.siteBlock.findFirst({ where: { OR: [{ blockerId: x, blockedId: y }, { blockerId: y, blockedId: x }] }, select: { blockerId: true } }));
}

/** Ids this customer blocked (to hide their public chat messages). */
export async function blockedIds(db: Db, customerId: string) {
  return new Set((await db.siteBlock.findMany({ where: { blockerId: customerId }, select: { blockedId: true } })).map((r) => r.blockedId));
}

/** Social features need what chat needs, plus a username of their own. */
async function assertSocial(db: Db, v: Viewer, env: NodeJS.ProcessEnv) {
  const access = await chatAccess(db, v, env);
  if (!access.canRead) throw new SocialError(access.reason, access.reason === "age" ? "Confirm you're 18 or older to use Friends." : access.reason === "paused" ? "Friends are paused during your break." : access.reason === "on_hold" ? "This account is on hold. Contact Support@cardbit.com." : "Sign In to use Friends.", 403);
  const me = await db.siteCustomer.findUnique({ where: { id: v.id }, select: { username: true } });
  if (!me?.username) throw new SocialError("username", "Pick a username first.", 403);
  return access;
}

/** Card for a person in friends lists: name, icon, frame, level, online, profile link. Never ids or emails. */
export async function people(db: Db, ids: string[]) {
  const [customers, profiles, tiers, links] = await Promise.all([
    db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, username: true, closedAt: true } }),
    db.cardbitProfile.findMany({ where: { shop: SITE_SHOP, customerId: { in: ids } }, select: { customerId: true, iconId: true, iconColor: true, iconIdle: true, ringId: true, xp: true } }),
    activeTiers(db, ids),
    profileLinks(db, ids).catch(() => new Map<string, string>()),
  ]);
  const [online, hats] = await Promise.all([onlineSet(db, ids), hatHolders(db, ids)]);
  const out = new Map<string, { name: string; iconId: string | null; bg: string; fg: string; tier: string | null; ring: string | null; level: number; online: boolean; profile: string | null; closed: boolean; noScarf?: true }>();
  for (const id of ids) {
    const c = customers.find((x) => x.id === id);
    const p = profiles.find((x) => x.customerId === id);
    const tier = tiers.get(id)?.id ?? null;
    const col = AVATAR_COLORS.find((x) => x.id === (p?.iconColor ?? defaultColor(id))) ?? AVATAR_COLORS[0];
    out.set(id, { name: c?.username ?? alias(id), iconId: hatIcon(hats, id, withIdle(shownIcon(p?.iconId, tier), p?.iconIdle)), bg: col.bg, fg: col.fg, tier, ring: shownRing(p?.ringId, tier), level: levelForXp(p?.xp ?? 0), online: online.has(id), profile: links.get(id) ?? null, closed: !!c?.closedAt, ...scarfField(hats, id) });
  }
  return out;
}

/** Everything the Friends panel shows. */
export async function friendsView(db: Db, me: string) {
  const rows = await db.siteFriend.findMany({ where: { OR: [{ aId: me }, { bId: me }] }, orderBy: { createdAt: "desc" }, take: MAX_FRIENDS + MAX_PENDING * 4 });
  const blocks = await db.siteBlock.findMany({ where: { blockerId: me }, orderBy: { createdAt: "desc" }, take: 200 });
  const ids = [...new Set([...rows.map((r) => otherOf(r, me)), ...blocks.map((b) => b.blockedId)])];
  const who = await people(db, ids);
  const accepted = rows.filter((r) => r.status === "accepted");
  const unreadRows = accepted.length
    ? await db.siteDirectMessage.groupBy({ by: ["friendId"], where: { recipientId: me, readAt: null, deletedAt: null, friendId: { in: accepted.map((r) => r.id) } }, _count: { _all: true } })
    : [];
  const lastRows = accepted.length
    ? await db.siteDirectMessage.groupBy({ by: ["friendId"], where: { friendId: { in: accepted.map((r) => r.id) }, deletedAt: null }, _max: { createdAt: true } })
    : [];
  const unread = new Map(unreadRows.map((r) => [r.friendId, r._count._all]));
  const last = new Map(lastRows.map((r) => [r.friendId, r._max.createdAt?.toISOString() ?? null]));
  const card = (r: (typeof rows)[number]) => {
    const p = who.get(otherOf(r, me))!;
    return { id: r.id, ...p, since: (r.acceptedAt ?? r.createdAt).toISOString() };
  };
  const friends = accepted
    .map((r) => ({ ...card(r), unread: unread.get(r.id) ?? 0, lastAt: last.get(r.id) ?? null }))
    .filter((f) => !f.closed)
    .sort((x, y) => Number(y.online) - Number(x.online) || (y.lastAt ?? "").localeCompare(x.lastAt ?? "") || x.name.localeCompare(y.name));
  return {
    friends,
    incoming: rows.filter((r) => r.status === "pending" && r.requesterId !== me).map(card),
    outgoing: rows.filter((r) => r.status === "pending" && r.requesterId === me).map(card),
    // Blocked people are listed by name only, with an Unblock handle that is the block's position (no ids).
    blocked: blocks.map((b, i) => ({ ref: "b" + i + "-" + b.createdAt.getTime().toString(36), name: who.get(b.blockedId)?.name ?? "Collector" })),
    unread: [...unread.values()].reduce((a, b) => a + b, 0),
  };
}

/** Finds the customer a request or block is aimed at: {username} | {messageId} (public chat) | {profile} (slug). */
export async function resolveTarget(db: Db, input: { username?: unknown; messageId?: unknown; profile?: unknown; friendId?: unknown }, me: string) {
  let id: string | null = null;
  if (typeof input.username === "string" && input.username.trim()) {
    const key = usernameKey(input.username.trim().replace(/^@/, "").slice(0, 32));
    id = (await db.siteCustomer.findUnique({ where: { usernameKey: key }, select: { id: true, closedAt: true } }))?.id ?? null;
  } else if (typeof input.messageId === "string" && input.messageId.length <= 64) {
    const m = await db.siteChatMessage.findFirst({ where: { id: input.messageId, deletedAt: null }, select: { customerId: true, badge: true } });
    id = m && m.badge !== "staff" && !m.customerId.startsWith("staff:") ? m.customerId : null;
  } else if (typeof input.profile === "string" && /^[a-f0-9]{6,20}$/.test(input.profile)) {
    id = (await db.siteCustomer.findUnique({ where: { profileSlug: input.profile }, select: { id: true } }))?.id ?? null;
  } else if (typeof input.friendId === "string" && input.friendId.length <= 64) {
    const f = await db.siteFriend.findUnique({ where: { id: input.friendId } });
    id = f && (f.aId === me || f.bId === me) ? otherOf(f, me) : null;
  }
  if (!id) throw new SocialError("not_found", "We couldn't find that collector.", 404);
  if (id === me) throw new SocialError("self", "That's you!");
  const c = await db.siteCustomer.findUnique({ where: { id }, select: { closedAt: true } });
  if (!c || c.closedAt) throw new SocialError("not_found", "We couldn't find that collector.", 404);
  return id;
}

export async function sendRequest(db: Db, v: Viewer, target: Parameters<typeof resolveTarget>[1], env: NodeJS.ProcessEnv = process.env, now = new Date()) {
  await assertSocial(db, v, env);
  const to = await resolveTarget(db, target, v.id);
  const them = await db.siteCustomer.findUnique({ where: { id: to }, select: { friendRequests: true, username: true, frozenAt: true } });
  if (await blockedBetween(db, v.id, to)) throw new SocialError("unavailable", "You can't send this collector a friend request.", 403);
  if (!them?.username) throw new SocialError("no_username", "This collector hasn't picked a username yet, so they can't use Friends.", 403);
  const pair = pairOf(v.id, to);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"site-friend:" + pair.aId + ":" + pair.bId}, 0))`;
    const existing = await tx.siteFriend.findUnique({ where: { aId_bId: pair } });
    if (existing?.status === "accepted") return { status: "friends" as const, id: existing.id };
    if (existing && existing.requesterId === v.id) return { status: "sent" as const, id: existing.id };
    if (existing) {
      // They already asked you: sending back accepts.
      await assertRoom(tx, v.id, to);
      await tx.siteFriend.update({ where: { id: existing.id }, data: { status: "accepted", acceptedAt: now } });
      await addNotice(tx, to, { kind: "friend", title: "Friend Request Accepted", body: `${(await nameOf(tx, v.id))} accepted your friend request.`, href: "/friends", dedupeKey: "friend-accept:" + existing.id });
      return { status: "friends" as const, id: existing.id };
    }
    if (!them.friendRequests || them.frozenAt) throw new SocialError("closed", "This collector isn't taking friend requests.", 403);
    const [pending, today] = await Promise.all([
      tx.siteFriend.count({ where: { requesterId: v.id, status: "pending" } }),
      tx.siteFriend.count({ where: { requesterId: v.id, createdAt: { gte: new Date(now.getTime() - 86_400_000) } } }),
    ]);
    if (pending >= MAX_PENDING) throw new SocialError("too_many", "You have a lot of requests waiting. Cancel some first.", 429);
    if (today >= REQUESTS_PER_DAY) throw new SocialError("slow_down", "You've sent a lot of friend requests today. Try again tomorrow.", 429);
    await assertRoom(tx, v.id, to);
    const row = await tx.siteFriend.create({ data: { ...pair, requesterId: v.id, createdAt: now } });
    await addNotice(tx, to, { kind: "friend", title: "New Friend Request", body: `${(await nameOf(tx, v.id))} wants to be friends.`, href: "/friends", dedupeKey: "friend-req:" + row.id });
    return { status: "sent" as const, id: row.id };
  });
}

const nameOf = async (db: Db | Tx, id: string) => (await db.siteCustomer.findUnique({ where: { id }, select: { username: true } }))?.username ?? alias(id);

async function assertRoom(tx: Tx, x: string, y: string) {
  for (const id of [x, y]) {
    const n = await tx.siteFriend.count({ where: { status: "accepted", OR: [{ aId: id }, { bId: id }] } });
    if (n >= MAX_FRIENDS) throw new SocialError("full", id === x ? `You've reached ${MAX_FRIENDS} friends.` : "This collector's friends list is full.", 409);
  }
}

/** Accept or decline a request sent to you; cancel one you sent; or remove a friend. */
export async function answerRequest(db: Db, v: Viewer, friendId: unknown, action: "accept" | "decline" | "cancel" | "remove", env: NodeJS.ProcessEnv = process.env, now = new Date()) {
  if (action === "accept") await assertSocial(db, v, env);
  if (typeof friendId !== "string" || friendId.length > 64) throw new SocialError("bad_id", "Choose a collector.");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "SiteFriend" WHERE id = ${friendId} FOR UPDATE`;
    const row = await tx.siteFriend.findUnique({ where: { id: friendId } });
    if (!row || (row.aId !== v.id && row.bId !== v.id)) throw new SocialError("not_found", "That request is gone.", 404);
    const other = otherOf(row, v.id);
    if (action === "accept") {
      if (row.status !== "pending" || row.requesterId === v.id) throw new SocialError("not_pending", "That request is gone.", 409);
      if (await blockedBetween(tx, v.id, other)) throw new SocialError("unavailable", "You can't add this collector.", 403);
      await assertRoom(tx, v.id, other);
      await tx.siteFriend.update({ where: { id: row.id }, data: { status: "accepted", acceptedAt: now } });
      await addNotice(tx, other, { kind: "friend", title: "Friend Request Accepted", body: `${await nameOf(tx, v.id)} accepted your friend request.`, href: "/friends", dedupeKey: "friend-accept:" + row.id });
      return { status: "friends" };
    }
    if (action === "decline" && (row.status !== "pending" || row.requesterId === v.id)) throw new SocialError("not_pending", "That request is gone.", 409);
    if (action === "cancel" && (row.status !== "pending" || row.requesterId !== v.id)) throw new SocialError("not_pending", "That request is gone.", 409);
    if (action === "remove" && row.status !== "accepted") throw new SocialError("not_friends", "You aren't friends.", 409);
    await endFriendship(tx, row, `${action} by ${v.id}`, now);
    return { status: "none" };
  });
}

/** Deletes the friendship and cancels its open trades (friend chat history stays for reports and staff). */
async function endFriendship(tx: Tx, row: { id: string }, reason: string, now: Date) {
  await tx.siteTrade.updateMany({ where: { friendId: row.id, status: "pending" }, data: { status: "cancelled", reason: "friendship_ended", decidedAt: now } });
  await tx.siteFriend.delete({ where: { id: row.id } });
  void reason;
}

/** Block someone (by username, chat message, profile or friend handle). Silent; ends friendship, requests and trades. */
export async function block(db: Db, v: Viewer, target: Parameters<typeof resolveTarget>[1], now = new Date()) {
  const other = await resolveTarget(db, target, v.id);
  const pair = pairOf(v.id, other);
  await db.$transaction(async (tx) => {
    await tx.siteBlock.upsert({ where: { blockerId_blockedId: { blockerId: v.id, blockedId: other } }, create: { blockerId: v.id, blockedId: other, createdAt: now }, update: {} });
    const row = await tx.siteFriend.findUnique({ where: { aId_bId: pair } });
    if (row) await endFriendship(tx, row, "block", now);
    await tx.siteTrade.updateMany({ where: { status: "pending", OR: [{ fromId: v.id, toId: other }, { fromId: other, toId: v.id }] }, data: { status: "cancelled", reason: "blocked", decidedAt: now } });
  });
  return { blocked: true };
}

export async function unblock(db: Db, v: Viewer, ref: unknown) {
  const blocks = await db.siteBlock.findMany({ where: { blockerId: v.id }, orderBy: { createdAt: "desc" }, take: 200 });
  const hit = blocks.find((b, i) => "b" + i + "-" + b.createdAt.getTime().toString(36) === ref);
  if (!hit) throw new SocialError("not_found", "That block is gone.", 404);
  await db.siteBlock.delete({ where: { blockerId_blockedId: { blockerId: v.id, blockedId: hit.blockedId } } });
  return { blocked: false };
}

export async function setFriendRequests(db: Db, customerId: string, on: boolean) {
  await db.siteCustomer.update({ where: { id: customerId }, data: { friendRequests: on } });
  return { friendRequests: on };
}

// ---------- Friend chat ----------

/** The friendship row if `me` is in it and it's accepted and unblocked. */
async function friendRow(db: Db | Tx, me: string, friendId: unknown) {
  if (typeof friendId !== "string" || friendId.length > 64) throw new SocialError("bad_id", "Choose a friend.");
  const row = await db.siteFriend.findUnique({ where: { id: friendId } });
  if (!row || (row.aId !== me && row.bId !== me) || row.status !== "accepted") throw new SocialError("not_friends", "You can only chat with friends.", 403);
  return row;
}

export async function listDirect(db: Db, v: Viewer, friendId: unknown, env: NodeJS.ProcessEnv = process.env) {
  await assertSocial(db, v, env);
  const row = await friendRow(db, v.id, friendId);
  const other = otherOf(row, v.id);
  const rows = await db.siteDirectMessage.findMany({ where: { friendId: row.id, deletedAt: null }, orderBy: { createdAt: "desc" }, take: DM_HISTORY });
  await db.siteDirectMessage.updateMany({ where: { friendId: row.id, recipientId: v.id, readAt: null }, data: { readAt: new Date() } });
  const who = (await people(db, [other])).get(other)!;
  return {
    friend: { id: row.id, ...who },
    messages: rows.reverse().map((m) => ({ id: m.id, mine: m.senderId === v.id, body: m.body, createdAt: m.createdAt.toISOString(), read: !!m.readAt })),
  };
}

export async function sendDirect(db: Db, v: Viewer, friendId: unknown, raw: unknown, env: NodeJS.ProcessEnv = process.env, classify: Classifier = claudeClassify) {
  const access = await assertSocial(db, v, env);
  if (access.mutedUntil) throw new SocialError("muted", "You're muted in chat for now, including friend chat.", 403);
  const row = await friendRow(db, v.id, friendId);
  const other = otherOf(row, v.id);
  if (await blockedBetween(db, v.id, other)) throw new SocialError("not_friends", "You can only chat with friends.", 403);
  let body: string;
  try {
    body = cleanBody(raw);
  } catch (e) {
    if (e instanceof ChatError && e.hit?.strike && !access.staff) {
      await recordFilterBlock(db, v.id, "dm", String(raw ?? "").slice(0, 1000), e.hit);
    }
    if (e instanceof ChatError) throw new SocialError(e.code, e.message, e.status);
    throw e;
  }
  const pace = async (tx: Db | Tx) => {
    const recent = await tx.siteDirectMessage.findMany({ where: { senderId: v.id, createdAt: { gte: new Date(Date.now() - 60_000) } }, orderBy: { createdAt: "desc" }, select: { body: true, createdAt: true } });
    if (recent[0] && Date.now() - recent[0].createdAt.getTime() < DM_GAP_MS) throw new SocialError("slow_down", "Slow down a little.", 429);
    if (recent.length >= DM_PER_MINUTE) throw new SocialError("slow_down", "You're sending messages too fast. Try again in a minute.", 429);
  };
  await pace(db);
  const verdict = access.staff || !aiOn(env)
    ? null
    : await classify({
        body,
        room: "dm",
        context: (await db.siteDirectMessage.findMany({ where: { friendId: row.id, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 4, select: { senderId: true, body: true } }))
          .reverse()
          .map((m) => ({ name: m.senderId === v.id ? "author" : "friend", body: m.body })),
      });
  if (verdict?.action === "hide") {
    const until = await recordAiHide(db, v.id, "dm", body, verdict);
    throw new SocialError("held", "That message wasn't sent because it breaks the chat rules." + (until ? " You're muted in chat for now." : ""), 422);
  }
  const created = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"site-dm:" + v.id}, 0))`;
    await pace(tx);
    await friendRow(tx, v.id, row.id);
    return tx.siteDirectMessage.create({ data: { friendId: row.id, senderId: v.id, recipientId: other, body: [...body].slice(0, MAX_LEN).join("") }, select: { id: true } });
  });
  if (verdict?.action === "review") await recordAiReview(db, v.id, "dm", created.id, body, verdict);
  return created;
}

/** Report a friend-chat message you received. Goes to the Flagged queue with the text; one report per message. */
export async function reportDirect(db: Db, v: Viewer, messageId: unknown, reason: unknown) {
  if (typeof messageId !== "string" || messageId.length > 64) throw new SocialError("bad_id", "Choose a message.");
  const m = await db.siteDirectMessage.findFirst({ where: { id: messageId, recipientId: v.id, deletedAt: null } });
  if (!m) throw new SocialError("gone", "That message is gone.", 404);
  const why = (REPORT_REASONS as readonly string[]).includes(reason as string) ? (reason as string) : "other";
  const recent = await db.siteChatFlag.count({ where: { source: "report", reporterId: v.id, createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
  if (recent >= 20) throw new SocialError("slow_down", "You've sent a lot of reports. Staff will catch up soon.", 429);
  await db.siteChatFlag
    .create({ data: { source: "report", category: why, room: "dm", customerId: m.senderId, messageId: m.id, body: m.body, reporterId: v.id, reason: "Friend chat report" } })
    .catch((e) => {
      if ((e as { code?: string }).code !== "P2002") throw e;
    });
  return { reported: true };
}

/** Unread friend-chat count for the chat toggle badge. */
export const unreadDirect = (db: Db, me: string) => db.siteDirectMessage.count({ where: { recipientId: me, readAt: null, deletedAt: null } });

/** "Collectors to Add": people active in chat or with recent pulls who have a username, a public profile and take
 *  requests, minus friends, pending requests and blocks either way. Shown as cards with an Add Friend button. */
export async function suggestions(db: Db, me: string, now = new Date(), limit = 8) {
  const since = new Date(now.getTime() - 7 * 86_400_000);
  const [chatters, pullers] = await Promise.all([
    db.siteChatMessage.groupBy({ by: ["customerId"], where: { createdAt: { gte: since }, deletedAt: null, badge: { not: "staff" } }, _max: { createdAt: true }, orderBy: { _max: { createdAt: "desc" } }, take: 60 }),
    db.siteOpening.groupBy({ by: ["customerId"], where: { createdAt: { gte: since }, demo: false, reversedAt: null }, _max: { createdAt: true }, orderBy: { _max: { createdAt: "desc" } }, take: 60 }),
  ]);
  const ids = [...new Set([...chatters.map((c) => c.customerId), ...pullers.map((p) => p.customerId)])].filter((id) => id !== me && !id.startsWith("staff:"));
  if (!ids.length) return [];
  const [rels, blocks, eligible] = await Promise.all([
    db.siteFriend.findMany({ where: { OR: [{ aId: me, bId: { in: ids } }, { bId: me, aId: { in: ids } }] }, select: { aId: true, bId: true } }),
    db.siteBlock.findMany({ where: { OR: [{ blockerId: me, blockedId: { in: ids } }, { blockedId: me, blockerId: { in: ids } }] }, select: { blockerId: true, blockedId: true } }),
    db.siteCustomer.findMany({ where: { id: { in: ids }, closedAt: null, frozenAt: null, profilePublic: true, friendRequests: true, username: { not: null } }, select: { id: true, profileSlug: true } }),
  ]);
  const skip = new Set([...rels.map((r) => otherOf(r, me)), ...blocks.map((b) => (b.blockerId === me ? b.blockedId : b.blockerId))]);
  const pick = eligible.filter((c) => !skip.has(c.id) && c.profileSlug);
  const order = new Map(ids.map((id, i) => [id, i]));
  pick.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const top = pick.slice(0, limit);
  const who = await people(db, top.map((c) => c.id));
  const chatted = new Set(chatters.map((c) => c.customerId));
  return top.map((c) => {
    const p = who.get(c.id)!;
    return { name: p.name, iconId: p.iconId, bg: p.bg, fg: p.fg, tier: p.tier, ring: p.ring, level: p.level, profile: p.profile, ...(p.noScarf ? { noScarf: true as const } : {}), slug: c.profileSlug, why: chatted.has(c.id) ? "Active in Chat" : "Opened Packs This Week" };
  });
}
