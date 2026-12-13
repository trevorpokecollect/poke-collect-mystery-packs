// "Looking For" posts in the Trade Market (Trevor, Dec 13 2026). A collector lists up to 6 printings they're hunting
// (any card in Card Broker's catalog, not only cards Cardbit stocks) with a short note. Collectors who have one can
// offer a trade straight from the post. Rules:
// - Cards only: a post never shows or asks for values, Cardbits or money. The note goes through the chat filter
//   (links, contact details, off-platform payment talk, slurs) and the username profanity list.
// - Each card on a post is also on the poster's Want List, so Trade Matches and alerts keep working after it closes.
// - Up to 3 open posts, 5 new a day; a post closes after 14 days or when its owner closes it.
// - Visibility matches the Trade Market: public profiles for everyone, private profiles for friends only, blocks hide
//   both ways. Signed-out visitors see public posts.
// - When a post goes up, collectors who already have one of its cards in a public Open To Trades binder get a bell
//   notice (once per post).
import type { PrismaClient } from "@prisma/client";
import { filterMessage } from "../../play/chat-filter.server";
import { addNotice } from "../notices.server";
import { wantMatches } from "../wants.server";
import { ensureSlug } from "../profiles.server";
import { cardsForKeys } from "../catalog.server";
import { SocialError, people } from "./friends.server";
import { profaneText } from "./usernames.server";
import { paidCollector, visibleOwners } from "./binders.server";

type Db = PrismaClient;
export const POST_MAX_CARDS = 6;
export const POST_NOTE_MAX = 140;
export const POST_MAX_OPEN = 3;
export const POST_PER_DAY = 5;
export const POST_DAYS = 14;
const DAY = 86_400_000;
const COPY = { id: true, name: true, setName: true, number: true, finish: true, language: true, tcgplayerId: true, ownerId: true } as const;

async function poster(db: Db, me: string) {
  const c = await db.siteCustomer.findUnique({ where: { id: me }, select: { username: true, closedAt: true, frozenAt: true } });
  if (!c || c.closedAt) throw new SocialError("sign_in", "Sign In to post.", 401);
  if (c.frozenAt) throw new SocialError("on_hold", "This account is on hold. Contact Support@cardbit.com.", 403);
  if (!c.username) throw new SocialError("username", "Pick a username first.", 403);
  return c.username;
}

const cleanNote = (raw: unknown) => {
  const note = String(raw ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  if (!note) return null;
  if ([...note].length > POST_NOTE_MAX) throw new SocialError("too_long", `Keep the note under ${POST_NOTE_MAX} characters.`);
  const hit = filterMessage(note);
  if (hit) throw new SocialError(hit.category, hit.message);
  if (profaneText(note)) throw new SocialError("profane", "Keep the note friendly.");
  return note;
};

export async function createPost(db: Db, me: string, input: { keys?: unknown; note?: unknown }, now = new Date()) {
  const name = await poster(db, me);
  const keys = [...new Set(Array.isArray(input.keys) ? input.keys.filter((k): k is string => typeof k === "string" && k.length <= 400) : [])];
  if (!keys.length) throw new SocialError("empty", "Pick at least one card you're looking for.");
  if (keys.length > POST_MAX_CARDS) throw new SocialError("too_many", `Up to ${POST_MAX_CARDS} cards per post.`);
  const note = cleanNote(input.note);
  const wants = new Set((await db.siteWant.findMany({ where: { customerId: me, cardKey: { in: keys } }, select: { cardKey: true } })).map((w) => w.cardKey));
  if (keys.some((k) => !wants.has(k))) throw new SocialError("not_wanted", "Save each card to your Want List first.", 409);
  const info = await cardsForKeys(db, keys);
  if (keys.some((k) => !info.has(k))) throw new SocialError("unknown_card", "One of these cards can't be shown. Pick it again from All Cards.", 409);
  const [open, today] = await Promise.all([
    db.siteTradePost.count({ where: { customerId: me, closedAt: null, expiresAt: { gt: now } } }),
    db.siteTradePost.count({ where: { customerId: me, createdAt: { gte: new Date(now.getTime() - DAY) } } }),
  ]);
  if (open >= POST_MAX_OPEN) throw new SocialError("too_many", `You can have ${POST_MAX_OPEN} open posts. Close one first.`, 429);
  if (today >= POST_PER_DAY) throw new SocialError("slow_down", "You've posted a lot today. Try again tomorrow.", 429);
  const post = await db.siteTradePost.create({ data: { customerId: me, note, cardKeys: keys, createdAt: now, expiresAt: new Date(now.getTime() + POST_DAYS * DAY) } });
  await notifyHolders(db, me, name, post.id, keys).catch((e) => console.error("[trade-posts] notify failed", e));
  return { id: post.id };
}

export async function closePost(db: Db, me: string, id: unknown, now = new Date()) {
  if (typeof id !== "string" || id.length > 64) throw new SocialError("bad_id", "Choose a post.");
  const n = await db.siteTradePost.updateMany({ where: { id, customerId: me, closedAt: null }, data: { closedAt: now } });
  if (!n.count) throw new SocialError("closed", "That post is already closed.", 409);
  return { closed: true };
}

/** Collectors holding a wanted card in a public Open To Trades binder get one notice per post. */
async function notifyHolders(db: Db, me: string, name: string, postId: string, keys: string[]) {
  const rows = await db.siteBinderCard.findMany({ where: { binder: { forTrade: true, public: true, customerId: { not: me } } }, select: { copyId: true, binder: { select: { customerId: true } } }, take: 20000 });
  if (!rows.length) return 0;
  const ownerOf = new Map(rows.map((r) => [r.copyId, r.binder.customerId]));
  const copies = await db.siteCopy.findMany({ where: { id: { in: rows.map((r) => r.copyId) }, status: "VAULTED", demo: false }, select: COPY });
  const holders = new Set(copies.filter((c) => c.ownerId && ownerOf.get(c.id) === c.ownerId && keys.some((k) => wantMatches(k, c))).map((c) => c.ownerId!));
  let sent = 0;
  for (const h of [...holders].slice(0, 40)) {
    if (!(await visibleOwners(db, h, [me])).has(me)) continue; // the holder must be able to see the poster
    if (await addNotice(db, h, { kind: "trade", title: "Someone Wants Your Card", body: `${name} is looking for a card you have up for trade.`, href: "/trade?tab=wanted", dedupeKey: `post-have:${postId}` })) sent++;
  }
  return sent;
}

/** Open Looking For posts the viewer may see (their own first), with "You Have It" cards and a trade handle. */
export async function marketPosts(db: Db, viewerId: string | null, now = new Date()) {
  const rows = await db.siteTradePost.findMany({ where: { closedAt: null, expiresAt: { gt: now } }, orderBy: { createdAt: "desc" }, take: 400 });
  const authors = [...new Set(rows.map((r) => r.customerId))];
  const vis = await visibleOwners(db, viewerId, authors);
  const shown = rows.filter((r) => r.customerId === viewerId || vis.has(r.customerId)).slice(0, 200);
  if (!shown.length) return [];
  const ids = [...new Set(shown.map((r) => r.customerId))];
  const info = await cardsForKeys(db, [...new Set(shown.flatMap((r) => r.cardKeys))]);
  const [who, mePaid, pub, mine] = await Promise.all([
    people(db, ids),
    viewerId ? paidCollector(db, viewerId) : Promise.resolve(false),
    db.siteCustomer.findMany({ where: { id: { in: ids }, profilePublic: true }, select: { id: true } }).then((l) => new Set(l.map((c) => c.id))),
    viewerId ? db.siteCopy.findMany({ where: { ownerId: viewerId, status: "VAULTED", demo: false }, select: COPY, take: 3000 }) : Promise.resolve([]),
  ]);
  const paid = new Map<string, boolean>();
  const out = [];
  for (const r of shown) {
    const own = r.customerId === viewerId;
    const v = vis.get(r.customerId);
    const p = who.get(r.customerId)!;
    const slug = v?.slug ?? (await ensureSlug(db, r.customerId));
    if (!own && !paid.has(r.customerId)) paid.set(r.customerId, mePaid && pub.has(r.customerId) ? await paidCollector(db, r.customerId) : false);
    const friends = v?.friend === "friends";
    const tradeWith = own ? null : friends && v?.friendId ? v.friendId : paid.get(r.customerId) ? "p:" + slug : null;
    const cards = r.cardKeys.flatMap((k) => {
      const c = info.get(k);
      if (!c) return [];
      const have = own ? [] : mine.filter((m) => wantMatches(k, m)).map((m) => m.id);
      return [{ key: k, name: c.name, set: c.set, number: c.number, finish: c.finish, language: c.language, image: c.image, rarity: c.rarity, have: have.slice(0, 10) }];
    });
    out.push({
      id: r.id,
      mine: own,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      author: { name: p.name, iconId: p.iconId, bg: p.bg, fg: p.fg, tier: p.tier, ring: p.ring, level: p.level, noScarf: p.noScarf, profile: "/collector/" + slug, friend: v?.friend ?? "none", canAdd: !!viewerId && !own && v?.friend === "none" && !!v?.takesRequests },
      tradeWith,
      cards,
      youHave: cards.reduce((n, c) => n + (c.have.length ? 1 : 0), 0),
    });
  }
  out.sort((a, b) => Number(b.mine) - Number(a.mine) || b.youHave - a.youHave || b.createdAt.localeCompare(a.createdAt));
  return out;
}
