// "Who's Here" in the chat room (Dec 1 2026): faces and names of collectors seen in the room in the last minute.
// Only public profiles are shown by name (with a profile link); private ones and staff are counted, never named.
// Everyone (Trevor, Dec 23 2026: "let's update the live view to show anyone who is signed in"; SITE_FREE_CHAT accounts see it):
// everybody signed in is listed, free accounts included. Private profiles are one "Private Collectors" row with a count and
// nothing else (`privates`). Blocked collectors stay hidden both ways.
import type { PrismaClient } from "@prisma/client";
import { AVATAR_COLORS, defaultColor, levelForXp, withIdle } from "../../../lib/cardbit-levels";
import { shownIcon } from "../../play/pass-icons";
import { shownRing } from "../../play/pass-rings";
import { activeTiers } from "../../play/subscriptions.server";
import { SITE_SHOP } from "../../rewards/rewards.server";
import { displayNames } from "./usernames.server";
import { hatIcon, hatHolders, scarfField } from "../santa-hat.server";

export async function whoIsHere(db: PrismaClient, ids: string[], viewerId: string, show = 24, everyone = false) {
  if (!ids.length) return { shown: [], more: 0 };
  const [rows, blocks] = await Promise.all([
    db.siteCustomer.findMany({ where: { id: { in: ids }, closedAt: null, ...(everyone ? {} : { profilePublic: true }) }, select: { id: true, profileSlug: true, profilePublic: true } }),
    db.siteBlock.findMany({ where: { OR: [{ blockerId: viewerId, blockedId: { in: ids } }, { blockedId: viewerId, blockerId: { in: ids } }] }, select: { blockerId: true, blockedId: true } }),
  ]);
  const hidden = new Set(blocks.map((b) => (b.blockerId === viewerId ? b.blockedId : b.blockerId)));
  const order = new Map(ids.map((id, i) => [id, i]));
  const isPrivate = (r: { id: string; profilePublic: boolean }) => !r.profilePublic && r.id !== viewerId;
  const privates = everyone ? rows.filter((r) => isPrivate(r) && !hidden.has(r.id)).length : 0;
  const pub = rows.filter((r) => (everyone ? !isPrivate(r) : !!r.profileSlug) && !hidden.has(r.id)).sort((a, b) => Number(b.id === viewerId) - Number(a.id === viewerId) || order.get(a.id)! - order.get(b.id)!).slice(0, show);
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
    return { name: names.get(r.id)!, iconId: hatIcon(hats, r.id, withIdle(shownIcon(p?.iconId, tier), p?.iconIdle)), bg: col.bg, fg: col.fg, tier, ring: shownRing(p?.ringId, tier), level: levelForXp(p?.xp ?? 0), profile: r.profileSlug ? "/collector/" + r.profileSlug : null, you: r.id === viewerId, ...scarfField(hats, r.id) };
  });
  return { shown, more: Math.max(0, ids.length - shown.length - privates), ...(everyone ? { everyone: true, privates } : {}) };
}
