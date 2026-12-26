// Emote reactions on the site (Trevor, Dec 1 2026). Rules live in ./emotes.ts; this file reads what a member has
// unlocked, sells the Spark Shop emote, and stores reactions on Live Pulls. Chat emotes/reactions are in chat.server.ts.
//
// Safety: every write checks the same chat access as chat (signed in, 18+, not frozen, not on a break, not muted),
// emotes are a fixed list (no free text, so nothing to filter), and reactions are paced (REACT_PER_MINUTE).
// Reactions never change odds, prices, XP, Sparks, spins or the Leaderboard.
import type { PrismaClient } from "@prisma/client";
import { levelForXp } from "../../lib/cardbit-levels";
import { SITE_SHOP, siteSparksOn } from "../rewards/rewards.server";
import { activeTier } from "./subscriptions.server";
import { type EmoteContext, artId, emoteById, emoteCharacter, emoteLock, emoteSparks, emoteTray, groupReactions, isEmoteId } from "./emotes";
import { seasonOn } from "../core/season.server";
import { chatAccess, type Viewer } from "./chat.server";

type Db = PrismaClient;
export const REACT_PER_MINUTE = 30;
const MAX_PULLS = 10; // a Booster has 5 cards; multi-card reactions never need more
const SPARKS_KIND = "emote";

export class EmoteError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
    readonly price?: number,
  ) {
    super(message);
  }
}

/** What this member has unlocked, and which BitBot performs their emotes. */
export async function emoteContext(db: Db, customerId: string) {
  const [profile, tier, claims, bought] = await Promise.all([
    db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, select: { xp: true, iconId: true } }),
    activeTier(db, customerId),
    db.siteMissionClaim.findMany({ where: { customerId }, select: { missionId: true } }),
    db.siteEmoteUnlock.findMany({ where: { customerId }, select: { emote: true } }),
  ]);
  const ctx: EmoteContext = {
    level: levelForXp(profile?.xp ?? 0),
    tier: tier?.id ?? null,
    missions: new Set(claims.map((c) => c.missionId)),
    bought: new Set(bought.map((b) => b.emote)),
    season: seasonOn(),
  };
  return { ctx, iconId: profile?.iconId ?? null, character: emoteCharacter(profile?.iconId) };
}

/** Emote Tray + picker data for a signed-in member. */
export async function emoteView(db: Db, customerId: string) {
  const { ctx, iconId } = await emoteContext(db, customerId);
  const sparksOn = siteSparksOn();
  const balance = sparksOn
    ? (await db.cardbitSparkWallet.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, select: { balance: true } }))?.balance ?? 0
    : null;
  return { ...emoteTray(ctx, iconId), tier: ctx.tier, level: ctx.level, sparksOn, sparks: balance };
}

/** The art id this member sends for `emote`, or throws EmoteError when it's locked or unknown. */
export async function emoteArtFor(db: Db, customerId: string, emote: unknown) {
  const e = emoteById(emote);
  if (!e) throw new EmoteError("unknown", "Pick an emote.");
  const { ctx, character } = await emoteContext(db, customerId);
  const lock = emoteLock(e, ctx);
  if (lock) throw new EmoteError("locked", `${e.name} Is Locked. ${lock.text} to Unlock It.`, 403);
  return { emote: e.id, art: artId(character, e.id) };
}

const REQ = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * Unlock a Spark Shop emote for good. `expected` is the price shown; a different price is refused with the new one.
 * Retrying the same requestId charges once (same idempotency as Spark Shop cards).
 */
export async function buyEmote(db: Db, customerId: string, emote: unknown, expected: unknown, requestId: unknown) {
  if (!siteSparksOn()) throw new EmoteError("off", "The Spark Shop is not open yet.", 404);
  const e = emoteById(emote);
  const priced = e ? emoteSparks(e) : null;
  if (!e || priced === null) throw new EmoteError("unknown", "That emote isn't in the Spark Shop.");
  // Seasonal Spark Shop emotes are sold only while the season is on (an earlier buy is kept for next season).
  if (e.source.kind === "season" && !seasonOn()) throw new EmoteError("season", `${e.name} Is Back Next Winter.`, 409);
  if (typeof requestId !== "string" || !REQ.test(requestId)) throw new EmoteError("bad_request", "Refresh the page and try again.");
  const price = priced;
  if (Number(expected) !== price) throw new EmoteError("price_changed", `${e.name} Now Costs ${price.toLocaleString("en-US")} Sparks. Check It and Try Again.`, 409, price);
  const eventKey = `emote:site:${customerId}:${requestId}`;
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${SITE_SHOP}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
    await tx.$queryRaw`SELECT "customerId" FROM "CardbitSparkWallet" WHERE shop=${SITE_SHOP} AND "customerId"=${customerId} FOR UPDATE`;
    const done = await tx.cardbitSparkTxn.findUnique({ where: { shop_eventKey: { shop: SITE_SHOP, eventKey } } });
    const balanceNow = async () => (await tx.cardbitSparkWallet.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, select: { balance: true } }))?.balance ?? 0;
    if (done) return { replay: true, emote: e.id, sparks: -done.delta, balance: await balanceNow() };
    if (await tx.siteEmoteUnlock.findUnique({ where: { customerId_emote: { customerId, emote: e.id } } })) {
      return { replay: true, emote: e.id, sparks: 0, balance: await balanceNow() }; // already theirs: never charge twice
    }
    const balance = await balanceNow();
    if (balance < price) throw new EmoteError("short", `You Need ${(price - balance).toLocaleString("en-US")} More Sparks for ${e.name}.`, 409, price);
    await tx.cardbitSparkTxn.create({ data: { shop: SITE_SHOP, customerId, eventKey, kind: SPARKS_KIND, delta: -price, source: `emote:${e.id}`, note: `${e.name} emote` } });
    await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, data: { balance: { decrement: price } } });
    await tx.siteEmoteUnlock.create({ data: { customerId, emote: e.id, via: "sparks", sparks: price } });
    return { replay: false, emote: e.id, sparks: price, balance: balance - price };
  });
}

/** Same gate as chat: signed in, 18+, not on hold or a break, not muted. */
export async function assertCanReact(db: Db, v: Viewer) {
  const access = await chatAccess(db, v);
  if (!access.canRead) throw new EmoteError(access.reason, "Sign In and Confirm You're 18+ to React.", 403);
  if (access.mutedUntil) throw new EmoteError("muted", "You're muted for now, so you can't react.", 403);
  return access;
}

async function assertPace(db: Db, customerId: string) {
  const since = new Date(Date.now() - 60_000);
  const [a, b] = await Promise.all([
    db.sitePullReaction.count({ where: { customerId, createdAt: { gte: since } } }),
    db.siteChatReaction.count({ where: { customerId, createdAt: { gte: since } } }),
  ]);
  if (a + b >= REACT_PER_MINUTE) throw new EmoteError("slow_down", "You're reacting too fast. Try again in a minute.", 429);
}
export { assertPace as assertReactPace };

/** Pulls anyone may react to: revealed, paid, non-demo, not reversed (what Live Pulls shows). */
async function livePulls(db: Db, copyIds: string[]) {
  const copies = await db.siteCopy.findMany({ where: { id: { in: copyIds }, demo: false, openingId: { not: null } }, select: { id: true, openingId: true } });
  const openings = copies.length
    ? await db.siteOpening.findMany({
        where: { id: { in: [...new Set(copies.map((c) => c.openingId!))] }, demo: false, sealed: false, revealedAt: { not: null }, reversedAt: null },
        select: { id: true, customerId: true, revealedAt: true },
      })
    : [];
  const byId = new Map(openings.map((o) => [o.id, o]));
  return copies.flatMap((c) => {
    const o = byId.get(c.openingId!);
    return o ? [{ id: c.id, ownerId: o.customerId, revealedAt: o.revealedAt! }] : [];
  });
}

/**
 * React to pulls with an emote, or clear the reaction (emote null). The owner reacts from the results screen to every
 * card of their opening at once (ids = that opening's copies); anyone else reacts to one pull from chat.
 */
export async function reactToPulls(db: Db, v: Viewer, ids: unknown, emote: unknown) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter((x): x is string => typeof x === "string" && /^[a-z0-9]{8,40}$/i.test(x));
  if (!list.length || list.length > MAX_PULLS) throw new EmoteError("bad_id", "Pick a pull.");
  await assertCanReact(db, v);
  const pulls = await livePulls(db, [...new Set(list)]);
  if (pulls.length !== new Set(list).size) throw new EmoteError("gone", "That pull isn't in Live Pulls.", 404);
  const mine = pulls.every((p) => p.ownerId === v.id);
  if (pulls.length > 1 && !mine) throw new EmoteError("bad_id", "React to one pull at a time.");
  if (emote === null) {
    await db.sitePullReaction.deleteMany({ where: { customerId: v.id, copyId: { in: pulls.map((p) => p.id) } } });
    return { cleared: true };
  }
  if (!isEmoteId(emote)) throw new EmoteError("unknown", "Pick an emote.");
  await assertPace(db, v.id);
  const { art } = await emoteArtFor(db, v.id, emote);
  await db.$transaction(
    pulls.map((p) =>
      db.sitePullReaction.upsert({
        where: { copyId_customerId: { copyId: p.id, customerId: v.id } },
        create: { copyId: p.id, customerId: v.id, emote, art, owner: p.ownerId === v.id },
        update: { emote, art, owner: p.ownerId === v.id, createdAt: new Date() },
      }),
    ),
  );
  return { cleared: false, emote, art };
}

/** Reactions per pull: the owner's own reaction (shown on the pull) plus grouped pills from everyone. `mine` = the
 *  viewer's own pick on that pull (owner or not), for the React button on Live Pulls and Biggest Hits Today.
 *  Only reactions made since the card's latest pull count: a card sold back and pulled again keeps its copy id, so the
 *  last collector's reactions used to show on the new pull (Dec 26 2026). */
export async function pullReactions(db: Db, copyIds: string[], viewerId?: string | null) {
  const out = new Map<string, { owner: { emote: string; art: string } | null; pills: ReturnType<typeof groupReactions>; total: number; mine: string | null }>();
  if (!copyIds.length) return out;
  const ids = copyIds.slice(0, 60);
  const all = await db.sitePullReaction.findMany({ where: { copyId: { in: ids } }, select: { copyId: true, customerId: true, emote: true, art: true, owner: true, createdAt: true } });
  if (!all.length) return out;
  const since = new Map((await livePulls(db, [...new Set(all.map((r) => r.copyId))])).map((p) => [p.id, p.revealedAt]));
  const rows = all.filter((r) => since.has(r.copyId) && r.createdAt >= since.get(r.copyId)!);
  for (const id of ids) {
    const mine = rows.filter((r) => r.copyId === id);
    if (!mine.length) continue;
    const own = mine.find((r) => r.owner) ?? null;
    out.set(id, { owner: own ? { emote: own.emote, art: own.art } : null, pills: groupReactions(mine.filter((r) => !r.owner), viewerId), total: mine.length, mine: (viewerId && mine.find((r) => r.customerId === viewerId)?.emote) || null });
  }
  return out;
}
