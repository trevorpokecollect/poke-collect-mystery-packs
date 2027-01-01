// Cardbit Tips in chat (Trevor, Dec 4 2026): every so often Latch posts a short tip about a site feature (Pokédex,
// Missions, Daily Giveaway, Pack Pass, ...) in the Everyone room, so the chat button shows unread and collectors
// learn what the site can do. Each tip has a Learn More button that opens the feature.
//
// Rules:
// - Everyone room only. One tip at most every SITE_CHAT_TIPS_MINUTES (default 60).
// - Never two tips in a row: if nobody has posted since the last tip, the next one waits.
// - Tips rotate in order and skip features that are switched off (Pack Pass not open, giveaway entries off, ...).
// - Runs in every app-site copy and worker, so the post happens inside one transaction holding a Postgres advisory
//   lock (pooler-safe xact lock) and re-checks the last tip time there: only one copy ever posts a given tip.
// - Tips are stored as staff-authored messages (customerId "staff:tips:<tip id>", badge "bot"), so they can't be
//   reported or muted and never link to a profile. Staff can delete one like any message.
// - SITE_CHAT_TIPS=off stops it. Production only, and only while chat is on.
import { mewLive } from "../promos/mew-mode";
import { newYearLive } from "../promos/new-year-mode";
import { buildBotLive } from "../promos/build-bot-mode";
import type { PrismaClient } from "@prisma/client";
import { featureOn } from "../../lib/cardbit-flags.server";
import { SITE_SHOP, siteLeaderboardOn, siteSparksOn } from "../rewards/rewards.server";
import { socialOn } from "../engage/social/flags";
import { passReady } from "../payments/stripe-subscriptions.server";
import { PLAN } from "./plan-brand";
import { onceAcrossCopies } from "../core/lease.server";

type Db = PrismaClient;
type Env = NodeJS.ProcessEnv;

export const TIP_PREFIX = "staff:tips:";
export const TIP_NAME = "Latch";
export const TIP_ICON = "latch";
export const TIP_BADGE = "bot";
const LOCK_KEY = "site-chat-tips";
// Kept here (not imported) so chat.server.ts can import this file without a cycle.
const MAX_LEN = 280; // chat.server.ts MAX_LEN
const GIVEAWAY_SHOP = "cardbit-site"; // promos.server.ts SITE_GIVEAWAY_SHOP
const chatOn = (env: Env) => env.SITE_CHAT === "on";

type Ctx = { env: Env; giveawayOn: boolean; adventOn?: boolean; megaOn?: boolean; dealOn?: boolean; newYearOn?: boolean; buildBotOn?: boolean; mewOn?: boolean };
export type Tip = { id: string; body: string; cta: string; link: string; on?: (c: Ctx) => boolean };

// Copy rules: truthful for the live site, "Cardbits" wording, Title Case buttons, no card values or odds numbers.
// Keep each body under the chat's 280 characters (checked by chat-tips.test.ts). Links are site paths only.
export const TIPS: readonly Tip[] = [
  {
    id: "pokedex",
    body: "Your Pokédex fills in with every Pokémon species you pull or buy, and entries stay even after you sell back or ship the card. Complete regions and themed collections to earn badges.",
    cta: "Open My Pokédex",
    link: "/pokedex",
  },
  {
    id: "missions",
    body: "Daily and Weekly Missions are on the Rewards page. Check in, spin and open a pack today for XP and Sparks, then tap Claim. There are badges to earn for one-time goals too.",
    cta: "See Missions",
    link: "/rewards",
  },
  {
    id: "giveaway",
    body: "The Daily Giveaway draws a winner every day at 8 PM Central, and the prize changes every day. Grab your free entry, then earn more: buying Cardbits is the biggest way in. No purchase necessary; see the Official Rules.",
    cta: "Enter Free Today",
    link: "/?giveaway=open",
    on: (c) => c.giveawayOn,
  },
  {
    // Whatnot Welcome Bonus (Trevor, Dec 4 2026). The Whatnot shop and invite are Poke-Collect's.
    id: "whatnot-bonus",
    body: "New to Whatnot? Join with Poke-Collect's invite, buy anything from Poke-Collect's Whatnot Shop, then send us your Whatnot username and order number. We'll add 2,000 Bonus Cardbits once staff confirm it.",
    cta: "Claim 2,000 Cardbits",
    link: "/whatnot-bonus",
    on: (c) => c.env.SITE_WHATNOT_BONUS !== "off",
  },
  {
    id: "pass",
    body: `${PLAN.name} adds Cardbits plus bonus Cardbits every month, extra XP and Sparks on paid packs, a portrait frame around your icon and the members' chat room. Cancel any time.`,
    cta: `See ${PLAN.name}`,
    link: PLAN.path,
    on: (c) => passReady(c.env),
  },
  {
    id: "spins",
    body: "Your Daily Spins are free every Cardbit day, and leveling up unlocks more of them. Prizes can be cards, Sparks or XP.",
    cta: "Spin Now",
    link: "/rewards",
    on: (c) => featureOn("CARDBIT_SPINNER", SITE_SHOP, null, c.env),
  },
  {
    id: "vault",
    body: "We hold every card you pull for you in My Vault. Keep it, sell it back for Cardbits, or request shipping to your door.",
    cta: "Open My Vault",
    link: "/vault",
  },
  {
    id: "sparks",
    body: "Low pull? When a paid pack comes in under what you paid, you earn Sparks. Spend them on cards in the Spark Shop.",
    cta: "Visit the Spark Shop",
    link: "/sparks",
    on: (c) => siteSparksOn(c.env),
  },
  {
    id: "friends",
    body: "Met someone cool in chat? Add them as a friend, message them 1:1 and trade cards for cards on Friends & Trades.",
    cta: "Open Friends & Trades",
    link: "/friends",
    on: (c) => socialOn(c.env),
  },
  {
    id: "leaderboard",
    body: "Every Cardbit you spend on packs is a point on the Weekly Leaderboard. The top 10 collectors win Cardbits when the week closes Sunday night.",
    cta: "See the Leaderboard",
    link: "/leaderboard",
    on: (c) => siteLeaderboardOn(c.env),
  },
  {
    id: "emotes",
    body: "Your BitBot can react! Send an emote in chat or react on your pack results. Hype, Love and Unlucky are free, and more unlock with levels, missions and the Spark Shop.",
    cta: "Open Rewards",
    link: "/rewards",
  },
  {
    id: "shuffle",
    body: "Every pack page has a Provably Fair badge. Tap it to see that pack's published pool and check its fingerprint yourself on the Verified Shuffle page.",
    cta: "See Verified Shuffle",
    link: "/verified-shuffle",
  },
  {
    id: "chase",
    body: "Hunting one card? Find it on Chase or any pack page, open its card page to see which packs hold it, and tap Save to Want List to get an email when it's back in stock.",
    cta: "Browse Chase",
    link: "/chase",
  },
  // Holiday events (Trevor, Dec 4 2026). Shown only while each is live (Advent Dec 7-25, Mega to Dec 24 8 PM CT,
  // a 12 Days deal live today).
  {
    id: "advent",
    body: "Holiday Advent Calendar is open! A new door unlocks every day through Dec 25 with Bonus Cardbits, Sparks or XP. Skip a day and that door locks. Open 10 doors and buy Cardbits by Christmas to unlock a Pokémon card behind Door 25.",
    cta: "Open Today's Door",
    link: "/holiday",
    on: (c) => c.adventOn === true,
  },
  {
    id: "new-year",
    body: "The New Year Countdown is on! If you've bought Cardbits, launch one rocket a day through Dec 31 for Bonus Cardbits. Launch 5 of the 6 and the 2027 rocket on New Year's Day gives you 1,000 Bonus Cardbits.",
    cta: "Launch Today's Rocket",
    link: "/new-year",
    on: (c) => c.newYearOn === true,
  },
  {
    id: "build-bot",
    body: "Build-A-BitBot is on through Jan 28! If you've bought Cardbits, add one part a day for 50 Bonus Cardbits, plus 250 more every 5 parts. Add all 20 and Kitbash, an exclusive BitBot, is yours.",
    cta: "Add Today's Part",
    link: "/build-a-bitbot",
    on: (c) => c.buildBotOn === true,
  },
  {
    id: "mew",
    body: "Win an RGB Mew! Claim 50 free entries every day through Jan 28, and every 100 Cardbits you buy add 10 more. Live drawing Friday, Jan 29 at 8 PM Central. No purchase necessary; see the Official Rules.",
    cta: "Enter the Mew Giveaway",
    link: "/mew",
    on: (c) => c.mewOn === true,
  },
  {
    id: "twelve-days",
    body: "It's the 12 Days of Cardbit: a new deal every day through Dec 25, like Free Shipping Day, Double XP and Bonus Cardbits back on packs. Check today's deal before you open.",
    cta: "See Today's Deal",
    link: "/holiday#hd-deals",
    on: (c) => c.dealOn === true,
  },
  {
    id: "mega",
    body: "The Christmas Eve Mega Giveaway draws 11 winners on Dec 24 at 8 PM Central. Earn entries from Advent doors and top-ups, and join once so they count. No purchase necessary; see the Official Rules.",
    cta: "Join the Mega Giveaway",
    link: "/holiday#hd-mega",
    on: (c) => c.megaOn === true,
  },
];

const tipById = new Map(TIPS.map((t) => [t.id, t]));
export const isTipAuthor = (customerId: string) => customerId.startsWith(TIP_PREFIX);
/** Learn More button for a stored tip message (null for anything else, or a tip since retired). */
export function tipLink(customerId: string): { cta: string; link: string } | null {
  if (!isTipAuthor(customerId)) return null;
  const t = tipById.get(customerId.slice(TIP_PREFIX.length));
  return t ? { cta: t.cta, link: t.link } : null;
}

export const tipsOn = (env: Env = process.env) => chatOn(env) && env.SITE_CHAT_TIPS !== "off";
export function tipMinutes(env: Env = process.env) {
  const m = Number(env.SITE_CHAT_TIPS_MINUTES);
  return Number.isFinite(m) && m >= 10 ? Math.min(m, 24 * 60) : 60;
}

/** The next tip after `lastId` whose feature is on (wraps around). */
export function nextTip(lastId: string | null, ctx: Ctx): Tip | null {
  const live = TIPS.filter((t) => !t.on || t.on(ctx));
  if (!live.length) return null;
  const at = lastId ? TIPS.findIndex((t) => t.id === lastId) : -1;
  if (at < 0) return live[0];
  for (let i = 1; i <= TIPS.length; i++) {
    const t = TIPS[(at + i) % TIPS.length];
    if (live.includes(t)) return t;
  }
  return live[0];
}

/**
 * Posts the next tip if one is due. Safe to call from every copy at once: only one posts.
 * Returns the tip id posted, or null with nothing written.
 */
export async function postTipIfDue(db: Db, env: Env = process.env, now = Date.now()): Promise<string | null> {
  if (!tipsOn(env)) return null;
  const giveawayOn = Boolean((await db.cardbitGiveawayConfig.findUnique({ where: { shop: GIVEAWAY_SHOP }, select: { enabled: true } }).catch(() => null))?.enabled);
  const at = new Date(now);
  let hol: { advent?: boolean; mega?: boolean } = {};
  try { hol = JSON.parse((await db.appValue.findUnique({ where: { key: "cardbit-site:holiday" } }).catch(() => null))?.value ?? "{}"); } catch { /* off */ }
  const dealOn = (await db.siteEvent.count({ where: { series: "12days-2026", startsAt: { lte: at }, endsAt: { gt: at } } }).catch(() => 0)) > 0;
  const ctx: Ctx = {
    env, giveawayOn, dealOn,
    newYearOn: newYearLive(now, env),
    buildBotOn: buildBotLive(now, env),
    mewOn: mewLive(now, env),
    adventOn: hol.advent === true && at >= new Date("2026-12-07T06:00:00Z") && at < new Date("2026-12-26T06:00:00Z"),
    megaOn: hol.mega === true && at >= new Date("2026-12-07T06:00:00Z") && at < new Date("2026-12-25T02:00:00Z"),
  };
  const gapMs = tipMinutes(env) * 60_000;
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${LOCK_KEY}, 0))`;
    const lastTip = await tx.siteChatMessage.findFirst({
      where: { room: "main", customerId: { startsWith: TIP_PREFIX } },
      orderBy: { createdAt: "desc" },
      select: { customerId: true, createdAt: true },
    });
    if (lastTip && now - lastTip.createdAt.getTime() < gapMs) return null;
    // Quiet room: don't stack tips on top of each other.
    // Latch's welcomes (badge "bot", Dec 7 2026) count as Latch talking too.
    const newest = await tx.siteChatMessage.findFirst({ where: { room: "main", deletedAt: null }, orderBy: { createdAt: "desc" }, select: { customerId: true, badge: true } });
    if (!newest || isTipAuthor(newest.customerId) || newest.badge === TIP_BADGE) return null;
    const tip = nextTip(lastTip ? lastTip.customerId.slice(TIP_PREFIX.length) : null, ctx);
    if (!tip) return null;
    await tx.siteChatMessage.create({
      data: { room: "main", customerId: TIP_PREFIX + tip.id, name: TIP_NAME, iconId: TIP_ICON, iconColor: null, badge: TIP_BADGE, level: null, body: [...tip.body].slice(0, MAX_LEN).join(""), createdAt: new Date(now) },
    });
    return tip.id;
  });
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
/** Production only: checks every 5 minutes (first check 3 minutes after boot). SITE_CHAT_TIPS=off disables it. */
export function startChatTipsClock(db: Db) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || process.env.SITE_CHAT_TIPS === "off") return;
  const tick = () => {
    if (running) return;
    running = true;
    void onceAcrossCopies(db, "chat-tips", 5 * 60_000, () => postTipIfDue(db))
      .then((id) => id && console.log(`[chat-tips] posted ${id}`))
      .catch((e) => console.error("[chat-tips] tip check failed", (e as Error).message))
      .finally(() => (running = false));
  };
  setTimeout(tick, 3 * 60_000).unref?.();
  timer = setInterval(tick, 5 * 60_000);
  timer.unref?.();
}
