// Showcase binders + Trade Matches (Trevor, Dec 12 2026: "We can do a showcase binder. Let's also do a wishlist that
// matches with other collectors binders to encourage more trades").
//
// Binders
// - A collector makes up to MAX_BINDERS binders from cards in their own vault (VAULTED, theirs, not demo stock, not
//   from a sealed pack). Each binder has a title, a cover colour, and two switches:
//     public    — shown on their collector profile (a private profile still limits it to friends);
//     forTrade  — "Open To Trades": its cards are matched against other collectors' Want Lists.
// - Only cards the owner put in a PUBLIC binder are visible through binders. Values are never shown on binders.
// - A card sits in at most one binder (SiteBinderCard.copyId is the key). A card that leaves the vault (sold back,
//   shipped, traded, reversed) simply stops showing and its row is cleaned up the next time the owner looks.
//
// Trade Matches
// - "They have": cards in other collectors' public For Trade binders that match a printing on your Want List.
// - "They want": cards in your vault that match the Want List of a collector who has a public For Trade binder and
//   left "Show My Want List In Trade Matches" on (SiteCustomer.wantsShared). Their Want List itself is never listed;
//   you only learn which of YOUR cards they want.
// - You only match with collectors who could see each other anyway: not blocked either way, account open and not on
//   hold, has a username, and a public profile (or you're friends).
// - Trades still follow the trade rules (trades.server.ts): friends only, cards for cards, trade hold, atomic swap.
//   A match with a non-friend offers Add Friend; a match with a friend opens the trade builder with the cards picked.
// - Adding cards to a public For Trade binder sends a bell notice to collectors who want them (once per card a day).
import type { Prisma, PrismaClient } from "@prisma/client";
import { filterMessage } from "../../play/chat-filter.server";
import { addNotice } from "../notices.server";
import { type EmailDeps, sendEmail } from "../../email/outbox.server";
import { mailerFromEnv } from "../../email/mailer.server";
import { wantMatches, wantKeyParts } from "../wants.server";
import { ensureSlug } from "../profiles.server";
import { SocialError, people } from "./friends.server";
import { profaneText } from "./usernames.server";
import { hasFirstPurchase } from "../../promos/promos.server";
import { activeTier } from "../../play/subscriptions.server";
import { sellBackOffers } from "./sellback-ref.server";
import { staffEmails } from "../../shipping/staff.server";
import { canTrade } from "./trade-eligibility.server";
import { copyPicture } from "../../core/box-cutout.server";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
export const MAX_BINDERS = 12;
export const MAX_CARDS = 180; // 20 pages of 9 pockets
export const POCKETS = 9;
export const THEMES = ["cyan", "mythic", "legendary", "epic", "rare", "uncommon"] as const;
const TIER_ORDER = ["Mythic", "Legendary", "Epic", "Rare", "Uncommon", "Common"];
const MAX_MATCH_PEOPLE = 40;
const NOTIFY_CAP = 60; // bell notices per add
const TRADE_EMAIL_GAP_MS = 12 * 3_600_000;

type CopyRow = { id: string; name: string; setName: string; number: string | null; condition: string; finish: string; language: string; image: string | null; pulledTier: string | null; tcgplayerId: number | null; ownerId: string | null; status: string; demo: boolean; openingId: string | null };
const COPY_SELECT = { id: true, name: true, setName: true, number: true, condition: true, finish: true, language: true, image: true, photos: true, kind: true, sealedType: true, pulledTier: true, tcgplayerId: true, ownerId: true, status: true, demo: true, openingId: true } as const;

/** A card as binders and matches show it. Never a value. id only when the viewer may use it (owner or friend). */
export type BinderCard = { id?: string; name: string; set: string; number: string; condition: string; language: string; image: string | null; tier: string | null; wanted?: boolean };
const tile = (c: CopyRow, withId: boolean, wanted?: boolean): BinderCard => ({
  ...(withId ? { id: c.id } : {}),
  name: c.name,
  set: c.setName,
  number: c.number ?? "",
  condition: c.condition,
  language: c.language,
  image: copyPicture(c),
  tier: null as string | null, // Trevor Dec 13 2026: no tiers in trade (only Live Pulls, Biggest Hits, pools)
  ...(wanted ? { wanted: true } : {}),
});

const cleanTitle = (raw: unknown) => {
  const t = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (t.length < 1) throw new SocialError("title", "Give your binder a name.");
  const hit = filterMessage(t);
  if ((hit && hit.category !== "caps") || profaneText(t)) throw new SocialError("title", "That binder name isn't allowed. Try another.");
  return t;
};
const cleanTheme = (raw: unknown) => ((THEMES as readonly string[]).includes(String(raw)) ? String(raw) : "cyan");
const cleanIds = (raw: unknown, max = MAX_CARDS) =>
  Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64))].slice(0, max) : [];

/** Copies a collector can put in a binder: in their vault, theirs, real stock, not from an unopened sealed pack. */
async function binderable(db: Db | Tx, ownerId: string, onlyIds?: string[]) {
  const copies = (await db.siteCopy.findMany({
    where: { ownerId, status: "VAULTED", demo: false, ...(onlyIds ? { id: { in: onlyIds } } : {}) },
    select: COPY_SELECT,
    orderBy: { updatedAt: "desc" },
    take: onlyIds ? undefined : 2000,
  })) as CopyRow[];
  const openings = [...new Set(copies.map((c) => c.openingId).filter((x): x is string => !!x))];
  const sealed = new Set(openings.length ? (await db.siteOpening.findMany({ where: { id: { in: openings }, sealed: true }, select: { id: true } })).map((o) => o.id) : []);
  return copies.filter((c) => !(c.openingId && sealed.has(c.openingId)));
}

/** Drop binder rows whose card left this owner's vault. */
async function tidy(db: Db, ownerId: string) {
  const rows = await db.siteBinderCard.findMany({ where: { binder: { customerId: ownerId } }, select: { copyId: true } });
  if (!rows.length) return;
  const ok = new Set((await binderable(db, ownerId, rows.map((r) => r.copyId))).map((c) => c.id));
  const gone = rows.map((r) => r.copyId).filter((id) => !ok.has(id));
  if (gone.length) await db.siteBinderCard.deleteMany({ where: { copyId: { in: gone } } });
}

const sortCards = <T extends { pulledTier: string | null }>(list: T[]) =>
  [...list].sort((a, b) => TIER_ORDER.indexOf(a.pulledTier ?? "Common") - TIER_ORDER.indexOf(b.pulledTier ?? "Common"));

// ---------- My binders ----------

/** The owner's binders (all, public or not) plus their vault cards to add. */
export async function myBinders(db: Db, me: string) {
  await tidy(db, me);
  const [binders, vault, cust] = await Promise.all([
    db.siteBinder.findMany({ where: { customerId: me }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { cards: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] } } }),
    binderable(db, me),
    db.siteCustomer.findUniqueOrThrow({ where: { id: me }, select: { wantsShared: true, profilePublic: true, profileSlug: true } }),
  ]);
  const byId = new Map(vault.map((c) => [c.id, c]));
  const inBinder = new Map<string, string>();
  for (const b of binders) for (const r of b.cards) inBinder.set(r.copyId, b.id);
  return {
    binders: binders.map((b) => ({
      id: b.id,
      title: b.title,
      theme: b.theme,
      forTrade: b.forTrade,
      public: b.public,
      cards: b.cards.map((r) => byId.get(r.copyId)).filter((c): c is CopyRow => !!c).map((c) => tile(c, true)),
    })),
    vault: sortCards(vault).map((c) => ({ ...tile(c, true), binderId: inBinder.get(c.id) ?? null })),
    settings: { wantsShared: cust.wantsShared, profilePublic: cust.profilePublic, profile: "/collector/" + (cust.profileSlug ?? (await ensureSlug(db, me))) },
    limits: { binders: MAX_BINDERS, cards: MAX_CARDS, pockets: POCKETS, themes: THEMES },
  };
}

/** Small view for the Add to Binder sheet (My Vault, pack results): binder list with counts and covers, and which
 *  binder each asked-about card is in. No vault list. */
export async function binderSummary(db: Db, me: string, askIds: unknown = []) {
  await tidy(db, me);
  const ids = cleanIds(askIds, 60);
  const [binders, cust, rows] = await Promise.all([
    db.siteBinder.findMany({ where: { customerId: me }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { cards: { orderBy: [{ position: "asc" }, { createdAt: "asc" }], take: 1 }, _count: { select: { cards: true } } } }),
    db.siteCustomer.findUniqueOrThrow({ where: { id: me }, select: { profileSlug: true } }),
    ids.length ? db.siteBinderCard.findMany({ where: { copyId: { in: ids }, binder: { customerId: me } }, select: { copyId: true, binderId: true } }) : Promise.resolve([]),
  ]);
  const coverIds = binders.map((b) => b.cards[0]?.copyId).filter((x): x is string => !!x);
  const covers = new Map((coverIds.length ? await db.siteCopy.findMany({ where: { id: { in: coverIds } }, select: { id: true, image: true, photos: true, kind: true, sealedType: true, name: true } }) : []).map((c) => [c.id, copyPicture(c)]));
  return {
    binders: binders.map((b) => ({ id: b.id, title: b.title, theme: b.theme, forTrade: b.forTrade, public: b.public, count: b._count.cards, cover: (b.cards[0] && covers.get(b.cards[0].copyId)) || null })),
    inBinder: Object.fromEntries(rows.map((r) => [r.copyId, r.binderId])),
    profile: "/collector/" + (cust.profileSlug ?? (await ensureSlug(db, me))),
    limits: { binders: MAX_BINDERS, cards: MAX_CARDS, themes: THEMES },
  };
}

// ---------- Missions (Dec 12 2026) ----------

/** Binder numbers for Missions: cards in binders, cards in a public Open To Trades binder, and completed trades that
 *  brought in a card from your Want List ("Wish Granted"). Only cards still in the vault count. */
export async function binderMissionStats(db: Db, me: string) {
  const rows = await db.siteBinderCard.findMany({ where: { binder: { customerId: me } }, select: { copyId: true, binder: { select: { forTrade: true, public: true } } } });
  const live = rows.length ? new Set((await binderable(db, me, rows.map((r) => r.copyId))).map((c) => c.id)) : new Set<string>();
  const inBinders = rows.filter((r) => live.has(r.copyId));
  const openForTrade = inBinders.filter((r) => r.binder.forTrade && r.binder.public).length;
  const trades = await db.siteTrade.findMany({ where: { status: "completed", OR: [{ fromId: me }, { toId: me }] }, select: { fromId: true, fromCopyIds: true, toCopyIds: true }, take: 500 });
  let wishTrades = 0;
  if (trades.length) {
    const wants = await db.siteWant.findMany({ where: { customerId: me }, select: { cardKey: true } });
    if (wants.length) {
      const got = trades.map((t) => (t.fromId === me ? t.toCopyIds : t.fromCopyIds));
      const copies = (await db.siteCopy.findMany({ where: { id: { in: got.flat() } }, select: COPY_SELECT })) as CopyRow[];
      const byId = new Map(copies.map((c) => [c.id, c]));
      for (const ids of got) if (ids.some((id) => { const c = byId.get(id); return !!c && wants.some((w) => wantMatches(w.cardKey, c)); })) wishTrades++;
    }
  }
  return { binderCards: inBinders.length, openForTrade, wishTrades };
}

async function ownBinder(db: Db | Tx, me: string, id: unknown) {
  if (typeof id !== "string" || id.length > 64) throw new SocialError("bad_id", "Choose a binder.");
  const b = await db.siteBinder.findUnique({ where: { id } });
  if (!b || b.customerId !== me) throw new SocialError("not_found", "That binder is gone.", 404);
  return b;
}

/** Owner actions: create, update, delete, add, remove, order. Returns the fresh myBinders view. */
export async function binderAction(db: Db, me: string, body: Record<string, unknown>, now = new Date(), view: (db: Db, me: string) => Promise<object> = myBinders) {
  switch (body.action) {
    case "create": {
      const n = await db.siteBinder.count({ where: { customerId: me } });
      if (n >= MAX_BINDERS) throw new SocialError("too_many", `Up to ${MAX_BINDERS} binders.`);
      const b = await db.siteBinder.create({ data: { customerId: me, title: cleanTitle(body.title), theme: cleanTheme(body.theme), forTrade: body.forTrade === true, public: body.public !== false, sortOrder: n } });
      return { created: b.id, ...(await view(db, me)) };
    }
    case "update": {
      const b = await ownBinder(db, me, body.id);
      const data: Prisma.SiteBinderUpdateInput = {};
      if (body.title !== undefined) data.title = cleanTitle(body.title);
      if (body.theme !== undefined) data.theme = cleanTheme(body.theme);
      if (typeof body.forTrade === "boolean") data.forTrade = body.forTrade;
      if (typeof body.public === "boolean") data.public = body.public;
      await db.siteBinder.update({ where: { id: b.id }, data });
      if ((data.forTrade === true || data.public === true) && (data.forTrade ?? b.forTrade) && (data.public ?? b.public)) {
        const ids = (await db.siteBinderCard.findMany({ where: { binderId: b.id }, select: { copyId: true } })).map((r) => r.copyId);
        await notifyWanters(db, me, ids, now).catch(() => {});
      }
      return view(db, me);
    }
    case "delete": {
      const b = await ownBinder(db, me, body.id);
      await db.siteBinder.delete({ where: { id: b.id } }); // cards cascade out; the cards themselves stay in the vault
      return view(db, me);
    }
    case "add": {
      const b = await ownBinder(db, me, body.id);
      const ids = cleanIds(body.copyIds);
      if (!ids.length) throw new SocialError("empty", "Pick at least one card.");
      const ok = new Set((await binderable(db, me, ids)).map((c) => c.id));
      const usable = ids.filter((id) => ok.has(id));
      if (!usable.length) throw new SocialError("unavailable", "Those cards aren't in your vault any more.", 409);
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "SiteBinder" WHERE id = ${b.id} FOR UPDATE`;
        const count = await tx.siteBinderCard.count({ where: { binderId: b.id } });
        const moving = await tx.siteBinderCard.findMany({ where: { copyId: { in: usable } }, select: { copyId: true, binderId: true } });
        const fresh = usable.filter((id) => !moving.some((m) => m.copyId === id && m.binderId === b.id));
        if (count + fresh.length > MAX_CARDS) throw new SocialError("full", `A binder holds up to ${MAX_CARDS} cards.`);
        let pos = count;
        for (const copyId of fresh)
          await tx.siteBinderCard.upsert({ where: { copyId }, create: { copyId, binderId: b.id, position: pos++ }, update: { binderId: b.id, position: pos++ } });
      });
      if (b.forTrade && b.public) await notifyWanters(db, me, usable, now).catch(() => {});
      return { added: usable.length, skipped: ids.length - usable.length, ...(await view(db, me)) };
    }
    case "remove": {
      const ids = cleanIds(body.copyIds);
      await db.siteBinderCard.deleteMany({ where: { copyId: { in: ids }, binder: { customerId: me } } });
      return view(db, me);
    }
    case "order": {
      const b = await ownBinder(db, me, body.id);
      const ids = cleanIds(body.copyIds);
      const rows = await db.siteBinderCard.findMany({ where: { binderId: b.id }, select: { copyId: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
      const rest = rows.map((r) => r.copyId).filter((id) => !ids.includes(id));
      const order = [...ids.filter((id) => rows.some((r) => r.copyId === id)), ...rest];
      await db.$transaction(order.map((copyId, i) => db.siteBinderCard.updateMany({ where: { copyId, binderId: b.id }, data: { position: i } })));
      return view(db, me);
    }
    case "settings": {
      if (typeof body.wantsShared === "boolean") await db.siteCustomer.update({ where: { id: me }, data: { wantsShared: body.wantsShared } });
      return view(db, me);
    }
    default:
      throw new SocialError("bad_action", "Unknown action.");
  }
}

// ---------- Who can see whom ----------

/** Of these owners, the ones this viewer may see binders/matches from (open, not on hold, username, not blocked,
 *  public profile or friends). Also returns each one's friendship with the viewer. */
export async function visibleOwners(db: Db, viewerId: string | null, ownerIds: string[]) {
  const ids = [...new Set(ownerIds.filter((x) => x && x !== viewerId))];
  if (!ids.length) return new Map<string, { friendId: string | null; friend: "friends" | "outgoing" | "incoming" | "none"; slug: string | null; takesRequests: boolean }>();
  const custs = await db.siteCustomer.findMany({
    where: { id: { in: ids }, closedAt: null, frozenAt: null, username: { not: null } },
    select: { id: true, profilePublic: true, profileSlug: true, friendRequests: true },
  });
  const blocks = viewerId ? await db.siteBlock.findMany({ where: { OR: [{ blockerId: viewerId, blockedId: { in: ids } }, { blockedId: viewerId, blockerId: { in: ids } }] }, select: { blockerId: true, blockedId: true } }) : [];
  const blocked = new Set(blocks.map((b) => (b.blockerId === viewerId ? b.blockedId : b.blockerId)));
  const friends = viewerId
    ? await db.siteFriend.findMany({ where: { OR: [{ aId: viewerId, bId: { in: ids } }, { bId: viewerId, aId: { in: ids } }] }, select: { id: true, aId: true, bId: true, status: true, requesterId: true } })
    : [];
  const out = new Map<string, { friendId: string | null; friend: "friends" | "outgoing" | "incoming" | "none"; slug: string | null; takesRequests: boolean }>();
  for (const c of custs) {
    if (blocked.has(c.id)) continue;
    const f = friends.find((r) => r.aId === c.id || r.bId === c.id);
    const state = f?.status === "accepted" ? "friends" : f ? (f.requesterId === viewerId ? "outgoing" : "incoming") : "none";
    if (!c.profilePublic && state !== "friends") continue;
    out.set(c.id, { friendId: f?.id ?? null, friend: state, slug: c.profileSlug, takesRequests: c.friendRequests });
  }
  return out;
}

// ---------- Profile ----------

/** Public binders for a collector profile. `viewerId` (signed in) gets their Want List cards marked. The caller has
 *  already decided the viewer may see this profile. */
export async function profileBinders(db: Db, ownerId: string, viewerId: string | null, opts: { own?: boolean; friend?: boolean } = {}) {
  const binders = await db.siteBinder.findMany({
    where: { customerId: ownerId, ...(opts.own ? {} : { public: true }) },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { cards: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
  });
  if (!binders.length) return { binders: [], wantedCount: 0, forTradeWanted: 0 };
  const copies = await binderable(db, ownerId, binders.flatMap((b) => b.cards.map((r) => r.copyId)));
  const byId = new Map(copies.map((c) => [c.id, c]));
  const wants = viewerId && !opts.own ? await db.siteWant.findMany({ where: { customerId: viewerId }, select: { cardKey: true } }) : [];
  const isWanted = (c: CopyRow) => wants.some((w) => wantMatches(w.cardKey, c));
  let wantedCount = 0, forTradeWanted = 0;
  const out = binders.map((b) => {
    const cards = b.cards.map((r) => byId.get(r.copyId)).filter((c): c is CopyRow => !!c).map((c) => {
      const w = wants.length ? isWanted(c) : false;
      if (w) { wantedCount++; if (b.forTrade) forTradeWanted++; }
      return tile(c, !!opts.friend && b.forTrade, w);
    });
    return { id: b.id, title: b.title, theme: b.theme, forTrade: b.forTrade, public: b.public, cards };
  });
  return { binders: out.filter((b) => b.cards.length || opts.own), wantedCount, forTradeWanted };
}

// ---------- Trade Matches ----------

/** Everyone whose For Trade binders hold cards on my Want List, and who wants cards I hold. Two-way matches first. */
export async function tradeMatches(db: Db, me: string) {
  const [myWants, myVault, mine] = await Promise.all([
    db.siteWant.findMany({ where: { customerId: me }, select: { cardKey: true } }),
    binderable(db, me),
    db.siteCustomer.findUnique({ where: { id: me }, select: { username: true } }),
  ]);
  // 1) Cards in other collectors' public For Trade binders that match my wants.
  const want4 = new Set<string>();
  for (const w of myWants) {
    try {
      const p = JSON.parse(w.cardKey);
      if (Array.isArray(p) && p.length >= 4) want4.add(JSON.stringify(p.slice(0, 4)));
    } catch { /* bad key */ }
  }
  const tradeRows = await db.siteBinderCard.findMany({ where: { binder: { forTrade: true, public: true, customerId: { not: me } } }, select: { copyId: true, binder: { select: { customerId: true } } }, take: 20000 });
  const tradeCopies = tradeRows.length
    ? ((await db.siteCopy.findMany({ where: { id: { in: tradeRows.map((r) => r.copyId) }, status: "VAULTED", demo: false }, select: COPY_SELECT })) as CopyRow[])
    : [];
  const binderOwner = new Map(tradeRows.map((r) => [r.copyId, r.binder.customerId]));
  const theyHave = new Map<string, CopyRow[]>();
  for (const c of tradeCopies) {
    const owner = binderOwner.get(c.id);
    if (!owner || c.ownerId !== owner) continue; // traded away or moved since it was binned
    if (!want4.has(JSON.stringify(wantKeyParts(c)))) continue;
    if (!myWants.some((w) => wantMatches(w.cardKey, c))) continue;
    const list = theyHave.get(owner) ?? [];
    list.push(c);
    theyHave.set(owner, list);
  }
  // 2) Collectors with a public For Trade binder who share their wants: which of MY vault cards do they want?
  const traders = [...new Set(tradeRows.map((r) => r.binder.customerId))];
  const sharing = traders.length ? (await db.siteCustomer.findMany({ where: { id: { in: traders }, wantsShared: true }, select: { id: true } })).map((c) => c.id) : [];
  const theirWants = sharing.length && myVault.length ? await db.siteWant.findMany({ where: { customerId: { in: sharing } }, select: { customerId: true, cardKey: true } }) : [];
  const myByKey = new Map<string, CopyRow[]>();
  for (const c of myVault) {
    const k = JSON.stringify(wantKeyParts(c));
    const l = myByKey.get(k) ?? [];
    l.push(c);
    myByKey.set(k, l);
  }
  const theyWant = new Map<string, CopyRow[]>();
  for (const w of theirWants) {
    let k: string;
    try {
      const p = JSON.parse(w.cardKey);
      if (!Array.isArray(p) || p.length < 4) continue;
      k = JSON.stringify(p.slice(0, 4));
    } catch {
      continue;
    }
    const hits = (myByKey.get(k) ?? []).filter((c) => wantMatches(w.cardKey, c));
    if (!hits.length) continue;
    const list = theyWant.get(w.customerId) ?? [];
    for (const h of hits) if (!list.some((x) => x.id === h.id)) list.push(h);
    theyWant.set(w.customerId, list);
  }
  // 3) Only people who could see each other anyway.
  const owners = [...new Set([...theyHave.keys(), ...theyWant.keys()])];
  const vis = await visibleOwners(db, me, owners);
  const shown = owners.filter((o) => vis.has(o));
  const who = await people(db, shown);
  for (const o of shown) if (!vis.get(o)!.slug) vis.get(o)!.slug = (await ensureSlug(db, o)).toString();
  // Open trades (Dec 13 2026): paying customers can trade with anyone whose Open To Trades binders they can see.
  const mePaid = await paidCollector(db, me);
  const openOk = new Map<string, boolean>();
  if (mePaid) {
    const pub = new Set((await db.siteCustomer.findMany({ where: { id: { in: shown }, profilePublic: true }, select: { id: true } })).map((c) => c.id));
    for (const o of shown) openOk.set(o, pub.has(o) && (await paidCollector(db, o)));
  }
  const canGet = await tradableSet(db, shown);
  const list = shown
    .map((o) => {
      const v = vis.get(o)!;
      const p = who.get(o)!;
      const friends = v.friend === "friends";
      const have = sortCards(theyHave.get(o) ?? []).slice(0, 24);
      const want = sortCards(theyWant.get(o) ?? []).slice(0, 24);
      return {
        name: p.name, iconId: p.iconId, bg: p.bg, fg: p.fg, tier: p.tier, ring: p.ring, level: p.level, online: friends && p.online, noScarf: p.noScarf,
        profile: "/collector/" + v.slug,
        slug: v.slug,
        friend: v.friend,
        friendId: friends ? v.friendId : v.friend === "incoming" ? v.friendId : null,
        canAdd: v.friend === "none" && v.takesRequests && !!mine?.username,
        tradeWith: !canGet.has(o) ? null : friends && v.friendId ? v.friendId : openOk.get(o) ? "p:" + v.slug : null,
        theyHave: have.map((c) => tile(c, friends || !!openOk.get(o))),
        theyWant: want.map((c) => tile(c, true)), // my own cards: ids are mine
        twoWay: have.length > 0 && want.length > 0,
      };
    })
    .sort((a, b) => Number(b.twoWay) - Number(a.twoWay) || b.theyHave.length - a.theyHave.length || b.theyWant.length - a.theyWant.length || a.name.localeCompare(b.name))
    .slice(0, MAX_MATCH_PEOPLE);
  return {
    matches: list,
    paid: mePaid,
    wants: myWants.length,
    hasTradeBinder: !!(await db.siteBinder.findFirst({ where: { customerId: me, forTrade: true, public: true, cards: { some: {} } }, select: { id: true } })),
    counts: { people: list.length, twoWay: list.filter((m) => m.twoWay).length },
  };
}

/** How many collectors match right now (for the tab pill). Cheap enough: reuses tradeMatches. */
export async function matchCount(db: Db, me: string) {
  return (await tradeMatches(db, me)).counts.people;
}

/** Bell notice (and an email, at most one per 12 hours) to collectors who want these cards, now that they're in a
 *  public For Trade binder and so on the Trade Market (Trevor, Dec 13 2026: Want List alerts for the Trade Market). */
export async function notifyWanters(db: Db, ownerId: string, copyIds: string[], now = new Date(), email: EmailDeps | null | undefined = undefined) {
  if (!copyIds.length) return 0;
  const copies = (await db.siteCopy.findMany({ where: { id: { in: copyIds }, ownerId, status: "VAULTED", demo: false }, select: COPY_SELECT })) as CopyRow[];
  if (!copies.length) return 0;
  const keys = new Map(copies.map((c) => [c.id, JSON.stringify(wantKeyParts(c))]));
  // Want keys start with the 4 parts (5th = optional catalog id): match on the prefix, then confirm with wantMatches.
  const wants = await db.siteWant.findMany({ where: { customerId: { not: ownerId } }, select: { customerId: true, cardKey: true }, take: 20000 });
  const hits: { customerId: string; copy: CopyRow; key: string }[] = [];
  for (const w of wants) {
    let k4: string;
    try {
      const p = JSON.parse(w.cardKey);
      if (!Array.isArray(p) || p.length < 4) continue;
      k4 = JSON.stringify(p.slice(0, 4));
    } catch {
      continue;
    }
    for (const c of copies) if (keys.get(c.id) === k4 && wantMatches(w.cardKey, c)) hits.push({ customerId: w.customerId, copy: c, key: w.cardKey });
  }
  if (!hits.length) return 0;
  const owner = await db.siteCustomer.findUnique({ where: { id: ownerId }, select: { username: true, profilePublic: true } });
  if (!owner?.username) return 0;
  // Each wanter must be able to see the owner (same rule as matches, seen from the wanter's side).
  const wanters = [...new Set(hits.map((h) => h.customerId))];
  const allowed = new Set<string>();
  for (const w of wanters) if ((await visibleOwners(db, w, [ownerId])).has(ownerId)) allowed.add(w);
  const day = now.toISOString().slice(0, 10);
  let sent = 0;
  const mail = new Map<string, { title: string; by: string; image: string | null }[]>();
  for (const h of hits) {
    if (sent >= NOTIFY_CAP) break;
    if (!allowed.has(h.customerId)) continue;
    const n = await addNotice(db, h.customerId, {
      kind: "trade",
      title: `Up For Trade: ${h.copy.name}`,
      body: `${owner.username} put a card from your Want List up for trade. See it on the Trade Market.`,
      href: "/trade?wanted=1",
      dedupeKey: `binder-match:${ownerId}:${h.key}:${day}`,
    });
    if (n) {
      sent++;
      const list = mail.get(h.customerId) ?? [];
      if (!list.some((c) => c.title === h.copy.name + " · " + h.copy.setName)) list.push({ title: h.copy.name + " · " + h.copy.setName, by: owner.username, image: h.copy.image });
      mail.set(h.customerId, list);
    }
  }
  const deps = email === undefined ? (process.env.NODE_ENV === "test" ? null : { db: db as PrismaClient, mailer: mailerFromEnv() }) : email;
  if (deps && mail.size) {
    const slot = Math.floor(now.getTime() / TRADE_EMAIL_GAP_MS);
    const send = async () => {
      const custs = await db.siteCustomer.findMany({ where: { id: { in: [...mail.keys()] }, closedAt: null, frozenAt: null }, select: { id: true, email: true } });
      for (const c of custs) {
        if (!c.email) continue;
        // One email per wanter per 12-hour slot; later matches in the slot are bell notices only.
        await sendEmail(deps, "trade_want", c.email, { cards: mail.get(c.id)! }, `${c.id}:${slot}`).catch((e) => console.error("[trade-want] email failed", e));
      }
    };
    // Tests pass deps and wait; the live site sends after answering, so adding cards to a binder stays quick.
    if (email) await send();
    else void send().catch((e) => console.error("[trade-want] email failed", e));
  }
  return sent;
}

// ---------- Open trades + binder search (Trevor, Dec 13 2026) ----------
// "Is there a way to search for all cards listed in people's binders? ... We shouldn't lock it to strictly friends
// either, we should restrict it to just paying customers." Anyone signed in can search Open To Trades binders; trading
// with a collector who isn't a friend needs a paid first purchase (top-up or Pack Pass) on BOTH sides, and only cards in
// the other collector's public Open To Trades binders can be asked for. Friend trades are unchanged.

/** A paying customer: a credited top-up or paid order, or an active Pack Pass. Staff count for testing. */
/** Collectors (of `ids`) who could receive a trade right now; others get no "Offer a Trade" button (Dec 14 2026). */
async function tradableSet(db: Db | Tx, ids: string[]) {
  const ok = await Promise.all(ids.map(async (id) => [id, await canTrade(db, id)] as const));
  return new Set(ok.filter(([, y]) => y).map(([id]) => id));
}

export async function paidCollector(db: Db | Tx, id: string) {
  const c = await db.siteCustomer.findUnique({ where: { id }, select: { email: true } });
  if (!c) return false;
  if (c.email && staffEmails().has(c.email.trim().toLowerCase())) return true;
  if (await hasFirstPurchase(db as Db, id)) return true;
  return !!(await activeTier(db as Db, id).catch(() => null));
}

/** Copies a collector offers to anyone: in their vault, in a public Open To Trades binder, on a public profile. */
export async function openTradeCardIds(db: Db | Tx, ownerId: string) {
  const owner = await db.siteCustomer.findUnique({ where: { id: ownerId }, select: { profilePublic: true } });
  if (!owner?.profilePublic) return new Set<string>();
  const rows = await db.siteBinderCard.findMany({ where: { binder: { customerId: ownerId, forTrade: true, public: true } }, select: { copyId: true } });
  if (!rows.length) return new Set<string>();
  const ok = await binderable(db, ownerId, rows.map((r) => r.copyId));
  return new Set(ok.map((c) => c.id));
}

/** Search every Open To Trades binder the viewer may see, by text (name, set or number) or by an exact Want List key
 *  (Chase card pages). Grouped by collector, never values. `tradeWith` is the handle the trade builder takes. */
export async function searchTradeBinders(db: Db, me: string, input: { q?: unknown; key?: unknown }) {
  const q = String(input.q ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const key = typeof input.key === "string" && input.key.length <= 400 ? input.key : "";
  if (q.length < 2 && !key) return { query: q, results: [], paid: await paidCollector(db, me) };
  const rows = await db.siteBinderCard.findMany({ where: { binder: { forTrade: true, public: true, customerId: { not: me } } }, select: { copyId: true, binder: { select: { customerId: true } } }, take: 20000 });
  const owner = new Map(rows.map((r) => [r.copyId, r.binder.customerId]));
  const words = q.toLowerCase().split(" ").filter(Boolean);
  const copies = rows.length
    ? ((await db.siteCopy.findMany({
        where: {
          id: { in: rows.map((r) => r.copyId) },
          status: "VAULTED",
          demo: false,
          ...(words.length && !key ? { AND: words.map((w) => ({ OR: [{ name: { contains: w, mode: "insensitive" as const } }, { setName: { contains: w, mode: "insensitive" as const } }, { number: { startsWith: w, mode: "insensitive" as const } }] })) } : {}),
        },
        select: COPY_SELECT,
        take: 2000,
      })) as CopyRow[])
    : [];
  const hits = copies.filter((c) => c.ownerId && owner.get(c.id) === c.ownerId && (!key || wantMatches(key, c)));
  const byOwner = new Map<string, CopyRow[]>();
  for (const c of hits) { const l = byOwner.get(c.ownerId!) ?? []; l.push(c); byOwner.set(c.ownerId!, l); }
  const vis = await visibleOwners(db, me, [...byOwner.keys()]);
  const shown = [...byOwner.keys()].filter((o) => vis.has(o));
  const [who, mePaid, canGet] = await Promise.all([people(db, shown), paidCollector(db, me), tradableSet(db, shown)]);
  const paid = new Map(await Promise.all(shown.map(async (o) => [o, await paidCollector(db, o)] as const)));
  const results = [];
  for (const o of shown) {
    const v = vis.get(o)!;
    const p = who.get(o)!;
    if (!v.slug) v.slug = (await ensureSlug(db, o)).toString();
    const friends = v.friend === "friends";
    const open = mePaid && !!paid.get(o) && (await db.siteCustomer.findUnique({ where: { id: o }, select: { profilePublic: true } }))?.profilePublic;
    const canTrade = friends || !!open;
    const cards = sortCards(byOwner.get(o) ?? []).slice(0, 12);
    results.push({
      name: p.name, iconId: p.iconId, bg: p.bg, fg: p.fg, tier: p.tier, ring: p.ring, level: p.level, online: friends && p.online, noScarf: p.noScarf,
      profile: "/collector/" + v.slug,
      slug: v.slug,
      friend: v.friend,
      tradeWith: !canGet.has(o) ? null : friends && v.friendId ? v.friendId : open ? "p:" + v.slug : null,
      count: byOwner.get(o)!.length,
      cards: cards.map((c) => tile(c, canTrade)),
    });
  }
  results.sort((a, b) => Number(!!b.tradeWith) - Number(!!a.tradeWith) || b.count - a.count || a.name.localeCompare(b.name));
  return { query: q, results: results.slice(0, 30), paid: mePaid };
}

// ---------- Trade Market (Trevor, Dec 13 2026) ----------
// "The trade marketplace should show all cards that have been selected to trade as well as collector profiles. It needs
// to have a great search feature and filters to find the cards you want." Every card in a public Open To Trades binder
// on a profile the viewer may see (signed out: public profiles only), plus one row per collector. Cards for cards only:
// nothing here is ever priced, bought or sold. Search, filters and sort run in the browser on this list.
const MARKET_CAP = 3000;
export async function tradeMarket(db: Db, viewerId: string | null) {
  const rows = await db.siteBinderCard.findMany({
    where: { binder: { forTrade: true, public: true, ...(viewerId ? { customerId: { not: viewerId } } : {}) } },
    select: { copyId: true, createdAt: true, binder: { select: { customerId: true } } },
    orderBy: { createdAt: "desc" },
    take: 20000,
  });
  const ownerOf = new Map(rows.map((r) => [r.copyId, r.binder.customerId]));
  const addedAt = new Map(rows.map((r) => [r.copyId, r.createdAt]));
  const copies = rows.length
    ? ((await db.siteCopy.findMany({ where: { id: { in: rows.map((r) => r.copyId) }, status: "VAULTED", demo: false }, select: COPY_SELECT })) as CopyRow[])
    : [];
  const live = copies.filter((c) => c.ownerId && ownerOf.get(c.id) === c.ownerId);
  const vis = await visibleOwners(db, viewerId, [...new Set(live.map((c) => c.ownerId!))]);
  const shown = [...vis.keys()];
  const [who, mePaid, pub, wants, mine] = await Promise.all([
    people(db, shown),
    viewerId ? paidCollector(db, viewerId) : Promise.resolve(false),
    shown.length ? db.siteCustomer.findMany({ where: { id: { in: shown }, profilePublic: true }, select: { id: true } }).then((l) => new Set(l.map((c) => c.id))) : Promise.resolve(new Set<string>()),
    viewerId ? db.siteWant.findMany({ where: { customerId: viewerId }, select: { cardKey: true } }) : Promise.resolve([] as { cardKey: string }[]),
    viewerId ? openTradeCardIds(db, viewerId).then((s) => s.size) : Promise.resolve(0),
  ]);
  const me = viewerId ? await db.siteCustomer.findUnique({ where: { id: viewerId }, select: { username: true } }) : null;
  const friendRule = process.env.SITE_FRIEND_TRADE_PAID !== "off"; // Dec 13 2026: friend trades need both paid too
  const theyPaid = new Map(await Promise.all(shown.map(async (o) => [o, mePaid ? await paidCollector(db, o) : false] as const)));
  const canGet = viewerId ? await tradableSet(db, shown) : new Set<string>();
  const paid = new Map(shown.map((o) => [o, !!theyPaid.get(o) && pub.has(o)] as const));
  const collectors: Array<Record<string, unknown>> = [];
  const keyOf = new Map<string, number>();
  for (const o of shown) {
    const v = vis.get(o)!;
    const p = who.get(o)!;
    if (!v.slug) v.slug = (await ensureSlug(db, o)).toString();
    const friends = v.friend === "friends";
    const tradeWith = !canGet.has(o) ? null : friends && v.friendId && (!friendRule || theyPaid.get(o)) ? v.friendId : paid.get(o) ? "p:" + v.slug : null;
    keyOf.set(o, collectors.length);
    collectors.push({
      name: p.name, iconId: p.iconId, bg: p.bg, fg: p.fg, tier: p.tier, ring: p.ring, level: p.level, online: friends && p.online, noScarf: p.noScarf,
      profile: "/collector/" + v.slug,
      friend: v.friend,
      canAdd: !!viewerId && v.friend === "none" && v.takesRequests && !!me?.username,
      tradeWith,
      // Can't receive offers right now (purchase review, hold, break...): the sheet says so instead of "after their first purchase".
      cantTrade: !!viewerId && !canGet.has(o),
      count: 0,
      wanted: 0,
    });
  }
  const isWanted = (c: CopyRow) => wants.length > 0 && wants.some((w) => wantMatches(w.cardKey, c));
  const cards = [];
  for (const c of live) {
    const k = keyOf.get(c.ownerId!);
    if (k == null) continue;
    const col = collectors[k];
    const w = isWanted(c);
    col.count = (col.count as number) + 1;
    if (w) col.wanted = (col.wanted as number) + 1;
    if (cards.length >= MARKET_CAP) continue;
    cards.push({ ...tile(c, !!col.tradeWith, w), _id: c.id, finish: c.finish, by: k, added: (addedAt.get(c.id) ?? new Date(0)).toISOString() });
  }
  cards.sort((a, b) => b.added.localeCompare(a.added));
  // Trevor Dec 13 2026 ("the cardbit values show up in the actual trade window ... it may help guidance" / "Let's do that"):
  // the same Sell Back offer the trade window shows, as a value reference on Trade Market cards.
  const refs = cards.length ? await db.siteCopy.findMany({ where: { id: { in: live.slice(0, MARKET_CAP * 2).map((c) => c.id) } }, select: { id: true, printingKey: true, condition: true, retailBits: true } }) : [];
  const offers = await sellBackOffers(db as Db, refs);
  const withValue = cards.map((c) => ({ ...c, sellBack: offers.get((c as { _id?: string })._id ?? "") ?? null }));
  for (const c of withValue) delete (c as { _id?: string })._id;
  return {
    signedIn: !!viewerId,
    username: !!me?.username,
    paid: mePaid,
    wants: wants.length,
    myOpenCards: mine,
    collectors,
    cards: withValue,
  };
}
