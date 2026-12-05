// "Who's Here" in the chat room (Dec 1 2026): faces and names of collectors seen in the room in the last minute.
// Only public profiles are shown by name (with a profile link); private ones and staff are counted, never named.
import type { PrismaClient } from "@prisma/client";
import { AVATAR_COLORS, defaultColor, levelForXp, withIdle } from "../../../lib/cardbit-levels";
import { shownIcon } from "../../play/pass-icons";
import { shownRing } from "../../play/pass-rings";
import { activeTiers } from "../../play/subscriptions.server";
import { SITE_SHOP } from "../../rewards/rewards.server";
import { displayNames } from "./usernames.server";
import { hatIcon, hatHolders, scarfField } from "../santa-hat.server";

export async function whoIsHere(db: PrismaClient, ids: string[], viewerId: string, show = 24) {
  if (!ids.length) return { shown: [], more: 0 };
  const [rows, blocks] = await Promise.all([
    db.siteCustomer.findMany({ where: { id: { in: ids }, closedAt: null, profilePublic: true }, select: { id: true, profileSlug: true } }),
    db.siteBlock.findMany({ where: { OR: [{ blockerId: viewerId, blockedId: { in: ids } }, { blockedId: viewerId, blockerId: { in: ids } }] }, select: { blockerId: true, blockedId: true } }),
  ]);
  const hidden = new Set(blocks.map((b) => (b.blockerId === viewerId ? b.blockedId : b.blockerId)));
  const order = new Map(ids.map((id, i) => [id, i]));
  const pub = rows.filter((r) => r.profileSlug && !hidden.has(r.id)).sort((a, b) => Number(b.id === viewerId) - Number(a.id === viewerId) || order.get(a.id)! - order.get(b.id)!).slice(0, show);
  const pids = pub.map((r) => r.id);
  const [profiles, tiers, names, hats] = await Promise.all([
    db.cardbitProfile.findMany({ where: { shop: SITE_SHOP, customerId: { in: pids } }, select: { customerId: true, iconId: true, iconColor: true, iconIdle: true, ringId: true, xp: true } }),
    activeTiers(db, pids),
    displayNames(db, pids),
    hatHolders(db, pids),
  ]);
  const shown = pub.map((r) => {
    const p = profiles.find((x) => x.customerId === r.id);
    const tier = tiers.get(r.id)?.id ?? null;
    const col = AVATAR_COLORS.find((x) => x.id === (p?.iconColor ?? defaultColor(r.id))) ?? AVATAR_COLORS[0];
    return { name: names.get(r.id)!, iconId: hatIcon(hats, r.id, withIdle(shownIcon(p?.iconId, tier), p?.iconIdle)), bg: col.bg, fg: col.fg, tier, ring: shownRing(p?.ringId, tier), level: levelForXp(p?.xp ?? 0), profile: "/collector/" + r.profileSlug, you: r.id === viewerId, ...scarfField(hats, r.id) };
  });
  return { shown, more: Math.max(0, ids.length - shown.length) };
}
