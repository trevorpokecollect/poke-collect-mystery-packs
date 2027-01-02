// Past Winners in the Daily Giveaway window (Trevor, Jan 1 2027: "a feature that shows the previous daily giveaway winners
// profile in case people want to trade"). Each past drawing's prize with the winner's picture, username, profile link and, when
// this viewer can send them an offer, a Trade link.
//
// Who is named: only what the viewer could already see on the site. A private profile (unless they are friends), a closed or
// frozen account and anyone blocked either way is "Private Collector" with no link. Never an email, a real name or a value.
// Trade: the Trade Market's rules (binders.server.ts tradeMarket). Friends trade as friends; anyone else needs a purchase on both
// sides and at least one card in the winner's public Open To Trades binders, or the trade builder would open empty.
//
// Switch: SITE_GIVEAWAY_WINNERS (past-winners-copy.ts), staff only until it is turned on.
import type { PrismaClient } from "@prisma/client";
import { memo } from "../core/memo.server";
import { isTestEmail } from "../core/test-accounts.server";
import { ensureSlug } from "../engage/profiles.server";
import { openTradeCardIds, paidCollector, visibleOwners } from "../engage/social/binders.server";
import { bindersOn, socialOn, tradesOn } from "../engage/social/flags";
import { people } from "../engage/social/friends.server";
import { canTrade } from "../engage/social/trade-eligibility.server";
import { SITE_SHOP, prizeTitles } from "./giveaway-prizes.server";
import { pastWinnersMode } from "./past-winners-copy";

export const PAST_WINNERS = 10;

export function pastWinnersOn(customer: { email: string } | null | undefined, env: NodeJS.ProcessEnv = process.env) {
  const mode = pastWinnersMode(env);
  if (mode === "off" || !socialOn(env)) return false;
  return mode === "on" || isTestEmail(customer?.email, env);
}

/** The part that is the same for every viewer. Kept for a minute: many people open the window right after a drawing. */
async function board(db: PrismaClient) {
  const rounds = await db.cardbitGiveawayRound.findMany({
    where: { shop: SITE_SHOP, closedAt: { not: null }, winnerId: { not: null } },
    orderBy: { day: "desc" },
    take: PAST_WINNERS,
    select: { day: true, winnerId: true, prizeCopyId: true },
  });
  const ids = [...new Set(rounds.map((r) => r.winnerId!))];
  const trades = tradesOn() && bindersOn();
  const [titles, who, customers, trade] = await Promise.all([
    prizeTitles(db, rounds.map((r) => r.day)),
    people(db, ids),
    db.siteCustomer.findMany({ where: { id: { in: ids }, closedAt: null, frozenAt: null }, select: { id: true, username: true, profilePublic: true } }),
    Promise.all(ids.map(async (id) => {
      if (!trades) return [id, { can: false, paid: false, cards: new Set<string>() }] as const;
      const [can, paid, cards] = await Promise.all([canTrade(db, id), paidCollector(db, id), openTradeCardIds(db, id)]);
      return [id, { can, paid, cards }] as const;
    })),
  ]);
  return { rounds, titles, who, customers: new Map(customers.map((c) => [c.id, c])), trade: new Map(trade) };
}

export async function pastWinners(db: PrismaClient, viewerId: string | null) {
  const b = await memo("giveaway/past-winners", { ttlMs: 60_000 }, () => board(db));
  const ids = [...new Set(b.rounds.map((r) => r.winnerId!))];
  const others = ids.filter((id) => id !== viewerId);
  const [vis, blocks, mePaid, meCan] = await Promise.all([
    visibleOwners(db, viewerId, others),
    viewerId ? db.siteBlock.findMany({ where: { OR: [{ blockerId: viewerId, blockedId: { in: others } }, { blockedId: viewerId, blockerId: { in: others } }] }, select: { blockerId: true, blockedId: true } }) : [],
    viewerId ? paidCollector(db, viewerId) : false,
    viewerId ? canTrade(db, viewerId) : false,
  ]);
  const blocked = new Set(blocks.map((x) => (x.blockerId === viewerId ? x.blockedId : x.blockerId)));
  const friendsNeedPaid = process.env.SITE_FRIEND_TRADE_PAID !== "off";
  const out = [];
  for (const r of b.rounds) {
    const id = r.winnerId!, c = b.customers.get(id), p = b.who.get(id), v = vis.get(id), yours = id === viewerId;
    const prize = b.titles.get(r.day) ?? null;
    const base = { day: r.day, prize: prize && { title: prize.title, kind: prize.kind, image: prize.image }, yours };
    // visibleOwners leaves out collectors who never picked a username: their public profile still shows as "Collector 4F2A".
    const shown = !!p && !!c && (yours || !!v || (!c.username && c.profilePublic && !blocked.has(id)));
    if (!shown) { out.push({ ...base, winner: null }); continue; }
    const slug = v?.slug ?? (await ensureSlug(db, id));
    const t = b.trade.get(id)!;
    const friends = v?.friend === "friends";
    const open = !yours && !!v && meCan && mePaid && t.can && t.paid;
    const tradeWith = friends && v?.friendId && !yours && meCan && t.can && (!friendsNeedPaid || (mePaid && t.paid)) ? v.friendId
      : open && !friends && c.profilePublic && t.cards.size ? "p:" + slug : null;
    out.push({
      ...base,
      winner: {
        name: p.name, iconId: p.iconId, bg: p.bg, fg: p.fg, tier: p.tier, ring: p.ring, level: p.level, noScarf: p.noScarf,
        profile: "/collector/" + slug,
        upForTrade: c.profilePublic ? t.cards.size : 0,
        prizeUp: c.profilePublic && !!r.prizeCopyId && t.cards.has(r.prizeCopyId),
        tradeWith,
      },
    });
  }
  return out;
}
