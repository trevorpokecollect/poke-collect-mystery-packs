// F4 public collector profiles (Trevor picked Nov 30 2026): cardbit.com/collector/<slug>.
// Shown under the same anonymous "Collector XXXX" name as chat and the Leaderboard: icon and frame, level,
// badges, best pulls, Pokédex and finished collections. No email, real name, balances or card values.
// The slug is random (it never reveals the account id). A customer can make their profile private.
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { defaultColor, levelProgress, rankFor } from "../../lib/cardbit-levels";
import { shownIcon } from "../play/pass-icons";
import { SITE_SHOP, alias } from "../rewards/rewards.server";
import { activeTiers } from "../play/subscriptions.server";
import { badgesOf } from "./missions.server";
import { dexView } from "./dex.server";

const TIER_ORDER = ["Legendary", "Epic", "Rare", "Uncommon", "Common"];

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

/** The public profile for a slug, or null (unknown, private or closed). `viewerId` sees their own even if private. */
export async function collectorProfile(db: PrismaClient, slug: string, viewerId?: string | null, at = new Date()) {
  if (!/^[a-f0-9]{6,20}$/.test(slug)) return null;
  const c = await db.siteCustomer.findUnique({ where: { profileSlug: slug }, select: { id: true, profilePublic: true, closedAt: true, createdAt: true } });
  if (!c || c.closedAt) return null;
  const own = viewerId === c.id;
  if (!c.profilePublic && !own) return null;
  const [profile, tiers, badges, dex] = await Promise.all([
    db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId: c.id } }, select: { xp: true, iconId: true, iconColor: true, bestStreak: true } }),
    activeTiers(db, [c.id], at),
    badgesOf(db, c.id),
    dexView(db, c.id),
  ]);
  // Best pulls: highest tier first, then newest; from paid openings that weren't reversed. Values are never shown.
  const openings = await db.siteOpening.findMany({ where: { customerId: c.id, demo: false, reversedAt: null, revealedAt: { not: null } }, select: { id: true, packId: true }, orderBy: { revealedAt: "desc" }, take: 500 });
  const pulls = openings.length
    ? await db.siteCopy.findMany({
        where: { openingId: { in: openings.map((o) => o.id) }, demo: false, pulledTier: { in: ["Legendary", "Epic", "Rare"] } },
        select: { name: true, setName: true, number: true, image: true, pulledTier: true, condition: true, createdAt: true, openingId: true },
        take: 300,
      })
    : [];
  pulls.sort((a, b) => TIER_ORDER.indexOf(a.pulledTier ?? "Common") - TIER_ORDER.indexOf(b.pulledTier ?? "Common"));
  const level = levelProgress(profile?.xp ?? 0);
  return {
    own,
    public: c.profilePublic,
    name: alias(c.id),
    iconId: shownIcon(profile?.iconId, tiers.get(c.id)?.id ?? null),
    color: profile?.iconColor ?? defaultColor(c.id),
    tier: tiers.get(c.id)?.id ?? null,
    level: level.level,
    rank: rankFor(level.level),
    since: c.createdAt.toISOString(),
    bestStreak: profile?.bestStreak ?? 0,
    packs: openings.length,
    badges,
    dex: { count: dex.count, size: dex.size, collections: dex.collections.filter((x: { have: number; total: number }) => x.have >= x.total).map((x: { title: string }) => x.title) },
    best: pulls.slice(0, 8).map((p) => ({ name: p.name, set: p.setName, number: p.number, image: p.image, tier: p.pulledTier, condition: p.condition })),
  };
}

/** Who pulled each card in Live Pulls (Trevor, Dec 1 2026): the same anonymous "Collector XXXX" name, icon, color and
 *  Pack Pass frame that chat and the Leaderboard show, plus the profile link. Private profiles and closed accounts
 *  are left out, so their pulls show an anonymous "Private Collector" badge. Never an email, real name or value. */
export type PullCollector = { name: string; iconId: string | null; color: string; tier: string | null; profile: string };
export async function pullCollectors(db: PrismaClient, customerIds: string[], at = new Date()): Promise<Map<string, PullCollector>> {
  const ids = [...new Set(customerIds.filter((id) => id && !id.startsWith("staff:")))];
  const out = new Map<string, PullCollector>();
  if (!ids.length) return out;
  const rows = await db.siteCustomer.findMany({ where: { id: { in: ids }, closedAt: null, profilePublic: true }, select: { id: true } });
  const shown = rows.map((r) => r.id);
  if (!shown.length) return out;
  const [profiles, tiers, links] = await Promise.all([
    db.cardbitProfile.findMany({ where: { shop: SITE_SHOP, customerId: { in: shown } }, select: { customerId: true, iconId: true, iconColor: true } }),
    activeTiers(db, shown, at),
    profileLinks(db, shown),
  ]);
  for (const id of shown) {
    const href = links.get(id);
    if (!href) continue;
    const p = profiles.find((x) => x.customerId === id);
    const tier = tiers.get(id)?.id ?? null;
    out.set(id, { name: alias(id), iconId: shownIcon(p?.iconId, tier), color: p?.iconColor ?? defaultColor(id), tier, profile: href });
  }
  return out;
}
