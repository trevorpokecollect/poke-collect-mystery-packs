// F4 public collector profiles (Trevor picked Nov 30 2026): cardbit.com/collector/<slug>.
// Shown under the collector's username (or the anonymous "Collector XXXX" name until they pick one): icon and frame,
// level, badges, best pulls, vault cards, Pokédex and collections. No email, real name, balances or card values.
// The slug is random (it never reveals the account id). A customer can make their profile private (friends still
// see it, Dec 1 2026) and can hide their vault cards from it.
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { defaultColor, levelProgress, rankFor, withIdle } from "../../lib/cardbit-levels";
import { shownIcon } from "../play/pass-icons";
import { shownRing } from "../play/pass-rings";
import { SITE_SHOP } from "../rewards/rewards.server";
import { displayNames } from "./social/usernames.server";
import { onlineSet } from "../play/chat.server";
import { activeTiers } from "../play/subscriptions.server";
import { badgesOf } from "./missions.server";
import { dexView } from "./dex.server";
import { hatIcon, hatHolders, scarfField } from "./santa-hat.server";
import { paidCollector, profileBinders } from "./social/binders.server";
import { bindersOn } from "./social/flags";
import { copyPicture } from "../core/box-cutout.server";

const TIER_ORDER = ["Mythic", "Legendary", "Epic", "Rare", "Uncommon", "Common"];

/** Profile links for these customers (public profiles only), creating slugs as needed. */
export async function profileLinks(db: PrismaClient, customerIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(customerIds.filter((id) => id && !id.startsWith("staff:")))];
  if (!ids.length) return new Map();
  const rows = await db.siteCustomer.findMany({ where: { id: { in: ids }, closedAt: null }, select: { id: true, profileSlug: true, profilePublic: true } });
  const out = new Map<string, string>();
  for (const r of rows) {
    if (!r.profilePublic) continue;
    const slug = r.profileSlug ?? (await ensureSlug(db, r.id));
    out.set(r.id, "/collector/" + slug);
  }
  return out;
}

export async function ensureSlug(db: PrismaClient, customerId: string): Promise<string> {
  for (let i = 0; i < 4; i++) {
    const slug = randomBytes(5).toString("hex");
    try {
      const r = await db.siteCustomer.updateMany({ where: { id: customerId, profileSlug: null }, data: { profileSlug: slug } });
      if (r.count) return slug;
      const existing = await db.siteCustomer.findUnique({ where: { id: customerId }, select: { profileSlug: true } });
      if (existing?.profileSlug) return existing.profileSlug;
    } catch (err) {
      if ((err as { code?: string }).code !== "P2002") throw err; // slug collision: try another
    }
  }
  throw new Error("Could not create a profile link.");
}

export async function setProfilePublic(db: PrismaClient, customerId: string, value: boolean) {
  await db.siteCustomer.update({ where: { id: customerId }, data: { profilePublic: value } });
  return { public: value, href: "/collector/" + (await ensureSlug(db, customerId)) };
}

export type FriendState = "self" | "signed_out" | "none" | "friends" | "incoming" | "outgoing" | "no_username";

/** The public profile for a slug, or null (unknown, private to this viewer, blocked or closed).
 *  The owner always sees their own; friends see a private profile too (community, Trevor Dec 1 2026). */
export async function collectorProfile(db: PrismaClient, slug: string, viewerId?: string | null, at = new Date()) {
  if (!/^[a-f0-9]{6,20}$/.test(slug)) return null;
  const c = await db.siteCustomer.findUnique({ where: { profileSlug: slug }, select: { id: true, profilePublic: true, vaultPublic: true, closedAt: true, createdAt: true, friendRequests: true, username: true } });
  if (!c || c.closedAt) return null;
  const own = viewerId === c.id;
  let friend: FriendState = own ? "self" : viewerId ? "none" : "signed_out";
  let friendId: string | null = null;
  if (viewerId && !own) {
    const [aId, bId] = viewerId < c.id ? [viewerId, c.id] : [c.id, viewerId];
    const [row, blocked, me] = await Promise.all([
      db.siteFriend.findUnique({ where: { aId_bId: { aId, bId } } }),
      db.siteBlock.findFirst({ where: { OR: [{ blockerId: viewerId, blockedId: c.id }, { blockerId: c.id, blockedId: viewerId }] }, select: { blockerId: true } }),
      db.siteCustomer.findUnique({ where: { id: viewerId }, select: { username: true } }),
    ]);
    if (blocked) return null; // blocked either way: the profile reads as not found
    if (row?.status === "accepted") { friend = "friends"; friendId = row.id; }
    else if (row) { friend = row.requesterId === viewerId ? "outgoing" : "incoming"; friendId = row.id; }
    else if (!me?.username) friend = "no_username";
  }
  if (!c.profilePublic && !own && friend !== "friends") return null;
  const [profile, tiers, badges, dex, names] = await Promise.all([
    db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId: c.id } }, select: { xp: true, iconId: true, iconColor: true, iconIdle: true, ringId: true, bestStreak: true } }),
    activeTiers(db, [c.id], at),
    badgesOf(db, c.id),
    dexView(db, c.id),
    displayNames(db, [c.id]),
  ]);
  // Best pulls: highest tier first, then newest; from the latest 500 openings that weren't reversed. Values are never shown.
  // Packs Opened is its own count (Dec 21 2026 fix: it used the 500-row list, so every profile stopped at 500).
  const opened = { customerId: c.id, demo: false, reversedAt: null, revealedAt: { not: null } };
  const [packs, openings] = await Promise.all([
    db.siteOpening.count({ where: opened }),
    db.siteOpening.findMany({ where: opened, select: { id: true, packId: true }, orderBy: { revealedAt: "desc" }, take: 500 }),
  ]);
  const pulls = openings.length
    ? await db.siteCopy.findMany({
        where: { openingId: { in: openings.map((o) => o.id) }, demo: false, pulledTier: { in: ["Mythic", "Legendary", "Epic", "Rare"] } },
        select: { name: true, setName: true, number: true, image: true, photos: true, kind: true, sealedType: true, pulledTier: true, condition: true, createdAt: true, openingId: true },
        take: 300,
      })
    : [];
  pulls.sort((a, b) => TIER_ORDER.indexOf(a.pulledTier ?? "Common") - TIER_ORDER.indexOf(b.pulledTier ?? "Common"));
  // Vault cards (Dec 1 2026): what they hold right now, best tier first. Hidden when they turned it off (not for the owner).
  const showVault = own || c.vaultPublic;
  const sealed = new Set((await db.siteOpening.findMany({ where: { customerId: c.id, sealed: true }, select: { id: true } })).map((o) => o.id));
  const held = showVault
    ? (await db.siteCopy.findMany({ where: { ownerId: c.id, status: "VAULTED", demo: false }, select: { name: true, setName: true, number: true, image: true, photos: true, kind: true, sealedType: true, pulledTier: true, condition: true, openingId: true, updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 600 }))
        .filter((x) => !(x.openingId && sealed.has(x.openingId)))
    : [];
  held.sort((a, b) => TIER_ORDER.indexOf(a.pulledTier ?? "Common") - TIER_ORDER.indexOf(b.pulledTier ?? "Common"));
  const level = levelProgress(profile?.xp ?? 0);
  // Showcase binders (Dec 12 2026): only binders the owner made public; the viewer's Want List cards are marked.
  // Open trades (Dec 13 2026): a paying viewer may trade with a paying owner of a public profile, friends or not.
  const openTrade = bindersOn() && !own && !!viewerId && friend !== "friends" && c.profilePublic && (await paidCollector(db, viewerId).catch(() => false)) && (await paidCollector(db, c.id).catch(() => false));
  const binders = bindersOn() ? await profileBinders(db, c.id, viewerId ?? null, { own, friend: friend === "friends" || openTrade }).catch(() => null) : null;
  return {
    binders,
    openTrade,
    own,
    public: c.profilePublic,
    vaultPublic: c.vaultPublic,
    slug,
    name: names.get(c.id)!,
    hasUsername: !!c.username,
    friend,
    friendId,
    takesRequests: c.friendRequests,
    online: friend === "friends" && (await onlineSet(db, [c.id])).has(c.id),
    iconId: shownIcon(profile?.iconId, tiers.get(c.id)?.id ?? null),
    iconIdle: profile?.iconIdle ?? null, // BitBot idle animation (Dec 4 2026)
    color: profile?.iconColor ?? defaultColor(c.id),
    tier: tiers.get(c.id)?.id ?? null,
    ring: shownRing(profile?.ringId, tiers.get(c.id)?.id ?? null), // Icon Ring (Dec 5 2026)
    ...(await hatHolders(db, [c.id]).then((h) => ({ hat: h.has(c.id), noScarf: h.noScarf.has(c.id) }))), // Santa Hat + Winter Scarf choice (Dec 2026)
    level: level.level,
    stars: level.stars,
    rank: rankFor(level.level),
    since: c.createdAt.toISOString(),
    bestStreak: profile?.bestStreak ?? 0,
    packs,
    badges,
    dex: {
      count: dex.count,
      size: dex.size,
      collections: dex.collections.filter((x: { have: number; total: number }) => x.have >= x.total).map((x: { title: string }) => x.title),
      progress: dex.collections.map((x: { title: string; have: number; total: number }) => ({ title: x.title, have: x.have, total: x.total })),
      recent: [...dex.entries].sort((x: { at: string }, y: { at: string }) => y.at.localeCompare(x.at)).filter((e: { image: string | null }) => e.image).slice(0, 12).map((e: { dex: number; name: string; image: string | null }) => ({ dex: e.dex, name: e.name, image: e.image })),
    },
    best: pulls.slice(0, 8).map((p) => ({ name: p.name, set: p.setName, number: p.number, image: copyPicture(p), tier: p.pulledTier, condition: p.condition })),
    vault: showVault ? { count: held.length, cards: held.slice(0, 36).map((p) => ({ name: p.name, set: p.setName, number: p.number, image: copyPicture(p), tier: p.pulledTier, condition: p.condition })) } : null,
  };
}

/** Who pulled each card in Live Pulls (Trevor, Dec 1 2026): the same name (username or "Collector XXXX"), icon, color and
 *  Pack Pass frame that chat and the Leaderboard show, plus the profile link. Private profiles and closed accounts
 *  are left out, so their pulls show an anonymous "Private Collector" badge. Never an email, real name or value. */
export type PullCollector = { name: string; iconId: string | null; color: string; tier: string | null; ring: string | null; profile: string; noScarf?: true };
export async function pullCollectors(db: PrismaClient, customerIds: string[], at = new Date()): Promise<Map<string, PullCollector>> {
  const ids = [...new Set(customerIds.filter((id) => id && !id.startsWith("staff:")))];
  const out = new Map<string, PullCollector>();
  if (!ids.length) return out;
  const rows = await db.siteCustomer.findMany({ where: { id: { in: ids }, closedAt: null, profilePublic: true }, select: { id: true } });
  const shown = rows.map((r) => r.id);
  if (!shown.length) return out;
  const [profiles, tiers, links, names, hats] = await Promise.all([
    db.cardbitProfile.findMany({ where: { shop: SITE_SHOP, customerId: { in: shown } }, select: { customerId: true, iconId: true, iconColor: true, iconIdle: true, ringId: true } }),
    activeTiers(db, shown, at),
    profileLinks(db, shown),
    displayNames(db, shown),
    hatHolders(db, shown),
  ]);
  for (const id of shown) {
    const href = links.get(id);
    if (!href) continue;
    const p = profiles.find((x) => x.customerId === id);
    const tier = tiers.get(id)?.id ?? null;
    out.set(id, { name: names.get(id)!, iconId: hatIcon(hats, id, withIdle(shownIcon(p?.iconId, tier), p?.iconIdle)), color: p?.iconColor ?? defaultColor(id), tier, ring: shownRing(p?.ringId, tier), profile: href, ...scarfField(hats, id) });
  }
  return out;
}
