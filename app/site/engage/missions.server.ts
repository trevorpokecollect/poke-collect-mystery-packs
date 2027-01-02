// F1 Missions and Achievements (Trevor picked Nov 30 2026). One-time goals that pay XP, a few Sparks and a badge.
//
// - Progress is read from what already happened (paid openings, best streak, shipments, sell-backs, pulls,
//   Pokédex). Demo Openings and staff-reversed openings never count.
// - Claiming is once per mission (SiteMissionClaim primary key) and pays in the same transaction, so a double
//   click, retry or second tab pays once.
// - Rewards never touch spins, giveaway entries, the Weekly Leaderboard (ranked by Cardbits spent) or pack odds.
import type { PrismaClient } from "@prisma/client";
import { awardXp } from "../../lib/cardbit-levels.server";
import { SITE_SHOP, siteLevelsOn, siteSparksOn } from "../rewards/rewards.server";
import { addNotice } from "./notices.server";
import { COLLECTIONS, GENERATIONS, dexView, syncDex } from "./dex.server";
import { pullsOf } from "./pulls.server";
import { levelForXp } from "../../lib/cardbit-levels";
import { badgeArt } from "./badge-art";
import { LB_WIN, recordWeeklyWins } from "./leaderboard-rings.server";
import { POTW_WIN } from "./pull-of-week.server";
import { EMOTES } from "../play/emotes";
import { claimPeriodMission, isPeriodMission, periodView } from "./periodic.server";
import { SANTA_HAT } from "./santa-hat.server";
import { boostSparks, sparkBoost } from "./events.server";
import { HOLIDAY_TREE } from "./ornaments.server";
import { binderMissionStats } from "./social/binders.server";
import { leftLineup } from "../core/lineup";

/**
 * Gold Rush night (Trevor, Dec 16 2026: "let's do the gold rush but make it 5 packs. Let's create a bitbot reward"):
 * open 5 paid Gold Packs from 6 PM to midnight CT Wed Dec 16 (00:00-06:00Z Dec 17) for the Gold Rush badge, XP, Sparks
 * and Prospix, a BitBot only this mission unlocks (app/lib/cardbit-levels.ts). Shows only during the window, or after
 * if finished. SITE_GOLD_RUSH_WINDOW="<ISO start>,<ISO end>" moves the window (draft-site rehearsal only).
 */
const goldRushWindow = () => {
  const [a, b] = String(process.env.SITE_GOLD_RUSH_WINDOW || "").split(",").map((x) => Date.parse(x));
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? { startUtc: a, endUtc: b } : { startUtc: Date.UTC(2026, 11, 17, 0), endUtc: Date.UTC(2026, 11, 17, 6) };
};
export const GOLD_RUSH = { id: "gold-rush-2026-12-16", packId: "gold", goal: 5, bitbot: "prospix", ...goldRushWindow() };
/**
 * Crown Rush (Trevor, Dec 18 2026: "Let's do crown rush but make it 5 packs"): the Gold Rush mission for the Crown Pack's
 * launch night. Open 5 paid Crown Packs from the 5:05 PM CT launch to midnight CT Fri Dec 18 (23:05Z Dec 18 - 06:00Z
 * Dec 19) for the Crown Rush badge, XP, Sparks and Majestro, a BitBot only this mission unlocks. Same rules as Gold Rush.
 * SITE_CROWN_RUSH_WINDOW="<ISO start>,<ISO end>" moves the window.
 */
const crownRushWindow = () => {
  const [a, b] = String(process.env.SITE_CROWN_RUSH_WINDOW || "").split(",").map((x) => Date.parse(x));
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? { startUtc: a, endUtc: b } : { startUtc: Date.UTC(2026, 11, 18, 23, 5), endUtc: Date.UTC(2026, 11, 19, 6) };
};
export const CROWN_RUSH = { id: "crown-rush-2026-12-18", packId: "crown", goal: 5, bitbot: "majestro", ...crownRushWindow() };
import { bindersOn } from "./social/flags";

type Metric =
  | "packs" | "packTypes" | `pack:${string}` | "streak" | "shipped" | "sellbacks" | "legendary" | "epic" | "vintage" | "japanese"
  | "dex" | "wants" | "spins" | "spinCards" | "level" | "vault" | "topups" | "singles" | "sparkShop" | "pass" | "referrals"
  | "holidayPacks" | "goldRush" | "crownRush" | "username" | "icon" | "friends" | "trades" | "binderCards" | "openForTrade" | "wishTrades" | "chat" | "reactions" | "discord" | "whatnot" | "click" | "lbTop10" | "lbChampion" | "potw" | `collection:${string}` | `gen:${number}`;
/** "Missions" are things you do; "Achievements" are Pokédex goals (Trevor, Dec 4 2026: a button for each on Rewards). */
export type MissionCat = "Missions" | "Achievements";
export type MissionGroup = "Packs" | "Pulls" | "Daily" | "Levels" | "Vault" | "Shop" | "Community" | "Follow" | "Pokédex" | "Regions" | "Collections";
export type Mission = {
  id: string; title: string; detail: string; metric: Metric; goal: number; xp: number; sparks: number; badge: string; group: MissionGroup;
  /** Tiered missions share a chain: Rewards shows the next unfinished step of each chain. */
  chain?: string;
  /** Outside actions (follow us, join Discord) can't be checked, so they're click-only: opening the link completes them. */
  href?: string;
  /** A cardbit.com page that starts the mission (opens in the same tab and never completes it; progress is checked). */
  go?: { href: string; label: string };
  /** Limited-time (Dec 2026 Santa Hat): progress counts only inside the window; hidden outside it unless finished or claimed. */
  limited?: { startUtc: number; endUtc: number; perk?: string };
  /** Badge art when the mission has no collectible badge file (Gold Rush uses its BitBot). */
  art?: string;
};
export const CAT_OF: Record<MissionGroup, MissionCat> = {
  Packs: "Missions", Pulls: "Missions", Daily: "Missions", Levels: "Missions", Vault: "Missions", Shop: "Missions", Community: "Missions", Follow: "Missions",
  "Pokédex": "Achievements", Regions: "Achievements", Collections: "Achievements",
};

// Rewards rules (Dec 4 2026 expansion):
// - Sparks ≈ 500 per US$1 of Spark Shop card value; they stay small (badges are the main prize).
// - Sparks only for goals that take paid activity or a payment we've confirmed (packs, pulls, Pokédex, shipping, sell-backs,
//   top-ups, Card Shop buys, a Pack Pass payment, a paid referral) or existing streak/level milestones. Anything free and
//   repeatable on a second account (social, follows, spins, extra streak steps, Want List) pays XP and a badge only.
// - Level badges pay no XP (no loop where a badge's XP earns the next level badge).
const M = (group: MissionGroup, id: string, title: string, detail: string, metric: Metric, goal: number, xp: number, sparks: number, badge = title, extra: Partial<Mission> = {}): Mission =>
  ({ id, group, title, detail, metric, goal, xp, sparks, badge, ...extra });
const tiers = (group: MissionGroup, chain: string, metric: Metric, rows: [id: string, title: string, detail: string, goal: number, xp: number, sparks: number][]) =>
  rows.map(([id, title, detail, goal, xp, sparks]) => M(group, id, title, detail, metric, goal, xp, sparks, title, { chain }));
const n = (x: number) => x.toLocaleString("en-US");

const PACK_TYPES: [packId: string, name: string][] = [["cobalt", "Mystery"], ["prism", "Booster"], ["gold", "Gold"], ["ember", "Japanese"], ["amethyst", "Wildcard"]];

/** Pack Sampler once the Wildcard Pack is gone (core/lineup.ts): any five kinds of pack count. */
const SAMPLER_ANY = "Open 5 different kinds of paid packs.";

export const MISSIONS: Mission[] = [
  // ---- Missions ----
  ...tiers("Packs", "packs", "packs", [
    ["first-pack", "First Rip", "Open your first paid pack.", 1, 10, 100],
    ["packs-10", "Pack Ripper", "Open 10 paid packs.", 10, 50, 250],
    ["packs-25", "Pack Regular", "Open 25 paid packs.", 25, 75, 400],
    ["packs-50", "Pack Veteran", "Open 50 paid packs.", 50, 150, 750],
    ["packs-100", "Pack Centurion", "Open 100 paid packs.", 100, 250, 1000],
    ["packs-250", "Pack Machine", "Open 250 paid packs.", 250, 400, 1500],
    ["packs-500", "Pack Legend", "Open 500 paid packs.", 500, 600, 2500],
    ["packs-1000", "Thousand Rips", "Open 1,000 paid packs.", 1000, 1000, 4000],
  ]),
  ...PACK_TYPES.map(([id, name]) => M("Packs", "open-" + id, name + " Opener", `Open a paid ${name} Pack.`, `pack:${id}`, 1, 15, 100)),
  M("Packs", "pack-sampler", "Pack Sampler", "Open one of each: Mystery, Booster, Gold, Japanese and Wildcard.", "packTypes", 5, 50, 300),
  M("Packs", "booster-10", "Booster Binge", "Open 10 paid Booster Packs.", "pack:prism", 10, 75, 400),
  M("Packs", "gold-10", "Gold Standard", "Open 10 paid Gold Packs.", "pack:gold", 10, 100, 500),
  M("Packs", "japanese-10", "Import Fan", "Open 10 paid Japanese Packs.", "pack:ember", 10, 75, 400),
  ...tiers("Pulls", "epic", "epic", [
    ["epic-1", "Epic Find", "Pull an Epic tier card from a paid pack.", 1, 25, 150],
    ["epic-10", "Epic Hoard", "Pull 10 Epic tier cards.", 10, 100, 500],
  ]),
  ...tiers("Pulls", "legendary", "legendary", [
    ["legendary-1", "Legend Hunter", "Pull a Legendary tier card.", 1, 50, 250],
    ["legendary-5", "Legend Collector", "Pull 5 Legendary tier cards.", 5, 150, 750],
    ["legendary-25", "Living Legend", "Pull 25 Legendary tier cards.", 25, 400, 2000],
  ]),
  ...tiers("Pulls", "vintage", "vintage", [
    ["vintage-1", "Old School", "Pull a vintage card from a paid pack.", 1, 25, 150],
    ["vintage-10", "Time Traveler", "Pull 10 vintage cards.", 10, 100, 500],
  ]),
  M("Pulls", "japanese-pulls-25", "Across the Sea", "Pull 25 Japanese cards from paid packs.", "japanese", 25, 75, 400),
  ...tiers("Daily", "streak", "streak", [
    ["streak-3", "Warming Up", "Reach a 3-day Daily Rewards streak.", 3, 10, 0],
    ["streak-7", "On a Roll", "Reach a 7-day Daily Rewards streak.", 7, 50, 250],
    ["streak-14", "Two Weeks Strong", "Reach a 14-day Daily Rewards streak.", 14, 50, 0],
    ["streak-30", "Dedicated", "Reach a 30-day Daily Rewards streak.", 30, 150, 750],
    ["streak-60", "Unstoppable", "Reach a 60-day Daily Rewards streak.", 60, 150, 0],
    ["streak-100", "Centurion Streak", "Reach a 100-day Daily Rewards streak.", 100, 250, 0],
  ]),
  ...tiers("Daily", "spins", "spins", [
    ["spins-10", "Spinner", "Spin 10 Daily Spins.", 10, 10, 0],
    ["spins-100", "Wheel Master", "Spin 100 Daily Spins.", 100, 50, 0],
  ]),
  M("Daily", "spin-card", "Lucky Spin", "Win a card from a Daily Spin.", "spinCards", 1, 25, 0),
  ...tiers("Levels", "level", "level", [
    ["level-5", "Collector Rank", "Reach Level 5.", 5, 0, 100],
    ["level-10", "Curator Rank", "Reach Level 10.", 10, 0, 250],
    ["level-20", "Archivist Rank", "Reach Level 20.", 20, 0, 500],
    ["level-30", "Vaultkeeper Rank", "Reach Level 30.", 30, 0, 1000],
    ["level-40", "Legend Rank", "Reach Level 40.", 40, 0, 1500],
    ["level-50", "Mythic Rank", "Reach Level 50.", 50, 0, 2500],
  ]),
  ...tiers("Vault", "ship", "shipped", [
    ["first-ship", "Mail Day", "Get your first shipment of cards sent to you.", 1, 25, 100],
    ["ship-5", "Regular Mail", "Get 5 shipments of cards sent to you.", 5, 75, 300],
    ["ship-25", "Postmaster", "Get 25 shipments of cards sent to you.", 25, 200, 800],
  ]),
  ...tiers("Vault", "sellback", "sellbacks", [
    ["sellback-1", "Quick Flip", "Sell back a card for Cardbits.", 1, 10, 50],
    ["sellback-10", "Trader", "Sell back 10 cards for Cardbits.", 10, 50, 250],
    ["sellback-50", "Deal Maker", "Sell back 50 cards for Cardbits.", 50, 100, 500],
    ["sellback-250", "Market Maker", "Sell back 250 cards for Cardbits.", 250, 300, 1500],
  ]),
  ...tiers("Vault", "vault", "vault", [
    ["vault-25", "Binder Builder", "Keep 25 cards in My Vault at once.", 25, 50, 250],
    ["vault-100", "Vault Hoarder", "Keep 100 cards in My Vault at once.", 100, 150, 600],
  ]),
  ...tiers("Vault", "wants", "wants", [
    ["want-1", "Wishful", "Save a card to your Want List.", 1, 10, 50],
    ["want-10", "Wish Lister", "Save 10 cards to your Want List.", 10, 15, 0],
  ]),
  M("Shop", "topup-1", "Powered Up", "Buy Cardbits for the first time.", "topups", 1, 25, 150),
  ...tiers("Shop", "singles", "singles", [
    ["single-1", "Card Shopper", "Buy a single from Cardbit in the Trade Market.", 1, 15, 100],
    ["singles-10", "Shop Regular", "Buy 10 singles from Cardbit in the Trade Market.", 10, 75, 300],
  ]),
  M("Shop", "sparkshop-1", "Spark Redeemer", "Get a card in the Spark Shop.", "sparkShop", 1, 25, 0),
  M("Shop", "pass-1", "Pack Pass Member", "Start a Pack Pass plan.", "pass", 1, 50, 250),
  ...tiers("Shop", "referrals", "referrals", [
    ["referral-1", "Recruiter", "Invite a friend who signs up and makes a first top-up of $10 or more that clears the 14-day hold.", 1, 50, 250],
    ["referral-5", "Ambassador", "Invite 5 friends who each make a first top-up of $10 or more that clears the 14-day hold.", 5, 150, 750],
  ]),
  M("Community", "username", "Name Tag", "Pick your username.", "username", 1, 5, 0),
  M("Community", "icon", "New Look", "Pick an icon color or a BitBot icon on Rewards.", "icon", 1, 5, 0),
  ...tiers("Community", "friends", "friends", [
    ["friend-1", "New Friend", "Add a friend.", 1, 10, 0],
    ["friends-5", "Squad Up", "Have 5 friends.", 5, 25, 0],
  ]),
  ...tiers("Community", "trades", "trades", [
    ["trade-1", "First Trade", "Complete a card trade with a friend.", 1, 15, 0],
    ["trades-10", "Trade Master", "Complete 10 card trades.", 10, 50, 0],
  ]),
  // Binders + Trade Matches (Trevor, Dec 12 2026): XP and a badge only (free and repeatable, so no Sparks).
  ...tiers("Community", "binders", "binderCards", [
    ["binder-9", "Binder Starter", "Fill a binder page: put 9 cards in your binders.", 9, 10, 0],
    ["binder-54", "Binder Curator", "Put 54 cards in your binders (6 full pages).", 54, 25, 0],
  ]),
  M("Community", "trade-binder", "Open For Trades", "Put a card in a binder that's Open To Trades and shown on your profile.", "openForTrade", 1, 10, 0, "Open For Trades", { go: { href: "/friends?tab=binders", label: "My Binders" } }),
  M("Community", "wish-trade", "Wish Granted", "Complete a trade that gets you a card from your Want List.", "wishTrades", 1, 25, 0, "Wish Granted", { go: { href: "/friends?tab=matches", label: "Trade Matches" } }),
  ...tiers("Community", "chat", "chat", [
    ["chat-10", "Chatterbox", "Send 10 messages in chat.", 10, 10, 0],
    ["chat-100", "Town Crier", "Send 100 messages in chat.", 100, 25, 0],
  ]),
  M("Community", "react-10", "Hype Squad", "React to 10 chat messages or pulls with an emote.", "reactions", 10, 10, 0),
  // Weekly winners (Dec 6 2026): badges for finishing last week's Leaderboard in the Top 10 or at #1, and for winning
  // Pull of the Week. XP only (the Leaderboard's prizes are in the Official Rules). Rings: leaderboard-rings.server.ts.
  M("Community", "lb-top10", "Top 10 Finish", "Finish a week in the Weekly Leaderboard's Top 10.", "lbTop10", 1, 25, 0),
  M("Community", "lb-champion", "Weekly Champion", "Finish a week at #1 on the Weekly Leaderboard.", "lbChampion", 1, 50, 0),
  M("Community", "potw-win", "Pull of the Week", "Have your hit voted Pull of the Week.", "potw", 1, 50, 0),
  M("Community", "discord-link", "Linked Up", "Link your Discord account from My Account.", "discord", 1, 15, 0),
  // Whatnot Welcome Bonus (Dec 4 2026): staff-approved claim on /whatnot-bonus (Poke-Collect's Whatnot shop and link).
  // The 2,000 Bonus Cardbits come with the approval; the mission adds XP and the badge.
  M("Shop", "whatnot-bonus", "Whatnot Welcome", "Join Whatnot with Poke-Collect's link, buy from Poke-Collect's Whatnot Shop, then claim 2,000 Bonus Cardbits.", "whatnot", 1, 25, 0, "Whatnot Welcome", { go: { href: "/whatnot-bonus", label: "Get Started" } }),
  // Click-only (Trevor: outside actions can't be verified): opening the link completes the mission.
  M("Follow", "follow-instagram", "Insta Fan", "Follow Cardbit on Instagram.", "click", 1, 10, 0, "Insta Fan", { href: "https://www.instagram.com/cardbitshop" }),
  M("Follow", "follow-facebook", "Facebook Fan", "Follow Cardbit on Facebook.", "click", 1, 10, 0, "Facebook Fan", { href: "https://www.facebook.com/cardbitshop" }),
  M("Follow", "join-discord", "Discord Member", "Join the Cardbit Discord server.", "click", 1, 10, 0, "Discord Member", { href: "https://discord.gg/F9Z6jbgj4Y" }),

  // Winter event (Trevor, Dec 4 2026; 25 paid packs, any pack): the exclusive Santa Hat for your icon + its badge.
  M("Packs", SANTA_HAT.id, "Santa Hat", `Open ${SANTA_HAT.goal} paid packs, any pack. Your icon wears the hat everywhere, for good. It can't be bought.`,
    "holidayPacks", SANTA_HAT.goal, 150, 0, "Santa Hat", { limited: { startUtc: SANTA_HAT.startUtc, endUtc: SANTA_HAT.endUtc, perk: "Your icon now wears the Santa Hat everywhere it shows." } }),
  // Holiday Tree (Trevor, Dec 5 2026): every paid pack hangs an ornament; 12 fill the tree and unlock Baublebit.
  M("Packs", HOLIDAY_TREE.id, "Full Tree", `Open ${HOLIDAY_TREE.goal} paid packs, any pack, to hang all ${HOLIDAY_TREE.goal} ornaments on your Holiday Tree. Unlocks Baublebit, a BitBot you can't get any other way.`,
    "holidayPacks", HOLIDAY_TREE.goal, 100, 0, "Full Tree", { limited: { startUtc: HOLIDAY_TREE.startUtc, endUtc: HOLIDAY_TREE.endUtc, perk: "Baublebit joined your BitBots. Pick it in Customize." } }),

  M("Packs", GOLD_RUSH.id, "Gold Rush", `Open ${GOLD_RUSH.goal} paid Gold Packs during tonight's Gold Rush (6 PM to midnight CT). Unlocks Prospix, a BitBot exclusive to this event.`,
    "goldRush", GOLD_RUSH.goal, 150, 250, "Gold Rush", { art: "/site/assets/cardbit-icon-prospix.svg", limited: { startUtc: GOLD_RUSH.startUtc, endUtc: GOLD_RUSH.endUtc, perk: "Prospix joined your BitBots. Pick it in Customize." } }),
  M("Packs", CROWN_RUSH.id, "Crown Rush", `Open ${CROWN_RUSH.goal} paid Crown Packs during tonight's Crown Rush (launch to midnight CT). Unlocks Majestro, a BitBot exclusive to this event.`,
    "crownRush", CROWN_RUSH.goal, 150, 250, "Crown Rush", { art: "/site/assets/cardbit-icon-majestro.svg", limited: { startUtc: CROWN_RUSH.startUtc, endUtc: CROWN_RUSH.endUtc, perk: "Majestro joined your BitBots. Pick it in Customize." } }),

  // ---- Achievements (Pokédex) ----
  ...tiers("Pokédex", "dex", "dex", [
    ["dex-1", "First Entry", "Register your first Pokémon in your Pokédex.", 1, 10, 50],
    ["dex-10", "Rookie Researcher", "Register 10 Pokémon in your Pokédex.", 10, 25, 100],
    ["dex-25", "Researcher", "Register 25 Pokémon in your Pokédex.", 25, 50, 250],
    ["dex-50", "Field Notes", "Register 50 Pokémon in your Pokédex.", 50, 100, 400],
    ["dex-100", "Field Expert", "Register 100 Pokémon in your Pokédex.", 100, 150, 750],
    ["dex-151", "Survey Lead", "Register 151 Pokémon in your Pokédex.", 151, 200, 1000],
    ["dex-250", "Professor", "Register 250 Pokémon in your Pokédex.", 250, 300, 1500],
    ["dex-400", "Senior Professor", "Register 400 Pokémon in your Pokédex.", 400, 400, 2000],
    ["dex-500", "Dex Scholar", "Register 500 Pokémon in your Pokédex.", 500, 500, 2500],
    ["dex-750", "Dex Master", "Register 750 Pokémon in your Pokédex.", 750, 750, 3500],
    ["dex-1025", "Living Dex", `Register all ${n(1025)} Pokémon in your Pokédex.`, 1025, 1500, 7500],
  ]),
  ...GENERATIONS.flatMap((g): Mission[] => {
    const size = g.to - g.from + 1;
    return [
      M("Regions", `gen-${g.gen}-25`, `${g.region} Explorer`, `Register 25 Pokémon from Gen ${g.gen} (${g.region}).`, `gen:${g.gen}`, 25, 50, 200, `${g.region} Explorer`, { chain: `gen-${g.gen}` }),
      M("Regions", `gen-${g.gen}-all`, `${g.region} Complete`, `Register all ${size} Pokémon from Gen ${g.gen} (${g.region}).`, `gen:${g.gen}`, size, 500, 2500, `${g.region} Champion`, { chain: `gen-${g.gen}` }),
    ];
  }),
  ...COLLECTIONS.map((c): Mission => ({
    id: "collection-" + c.id, group: "Collections", title: c.title, detail: `Collect every Pokémon in ${c.title}: any card of each counts.`,
    metric: `collection:${c.id}`, goal: c.dex.length, xp: 75, sparks: 300, badge: c.badge,
  })),
];

const BINDER_MISSIONS = new Set(["binder-9", "binder-54", "trade-binder", "wish-trade"]);
const SHIPPED = ["IN_TRANSIT", "DELIVERED", "LABEL_PURCHASED"];

async function metrics(db: PrismaClient, customerId: string) {
  await syncDex(db, customerId);
  const openings = await db.siteOpening.findMany({ where: { customerId, demo: false, reversedAt: null, priceBits: { gt: 0 } }, select: { id: true, packId: true, createdAt: true } });
  const ids = openings.map((o) => o.id);
  const holidayPacks = openings.filter((o) => o.createdAt.getTime() >= SANTA_HAT.startUtc && o.createdAt.getTime() < SANTA_HAT.endUtc).length;
  const goldRush = openings.filter((o) => o.packId === GOLD_RUSH.packId && o.createdAt.getTime() >= GOLD_RUSH.startUtc && o.createdAt.getTime() < GOLD_RUSH.endUtc).length;
  const crownRush = openings.filter((o) => o.packId === CROWN_RUSH.packId && o.createdAt.getTime() >= CROWN_RUSH.startUtc && o.createdAt.getTime() < CROWN_RUSH.endUtc).length;
  const byPack = new Map<string, number>();
  for (const o of openings) byPack.set(o.packId, (byPack.get(o.packId) ?? 0) + 1);
  // Pulls come from the permanent pull record: SiteCopy.openingId moves when a sold-back card is pulled again
  // (Dec 17 2026 fix: "the legendary pulls mission loses progress").
  const pulled = await pullsOf(db, customerId, ids);
  await recordWeeklyWins(db).catch((e) => console.warn("[missions] weekly wins", (e as Error).message));
  const wins = await db.sitePlayEvent.findMany({ where: { customerId, kind: { in: [LB_WIN, POTW_WIN] } }, select: { kind: true, detail: true } });
  const lbRanks = wins.filter((w) => w.kind === LB_WIN).map((w) => Number((w.detail as { rank?: unknown } | null)?.rank) || 99);
  const [profile, customer, shipped, sellbacks, wants, dex, spins, spinCards, vault, topups, singles, sparkShop, pass, referrals, friends, trades, chat, chatReacts, pullReacts, discord, whatnot] = await Promise.all([
    db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, select: { bestStreak: true, streak: true, xp: true, iconId: true, iconColor: true } }),
    db.siteCustomer.findUnique({ where: { id: customerId }, select: { username: true } }),
    db.siteShipment.count({ where: { customerId, status: { in: SHIPPED } } }),
    db.siteLedger.count({ where: { customerId, kind: "BUYBACK", delta: { gt: 0 } } }),
    db.siteWant.count({ where: { customerId } }),
    dexView(db, customerId),
    db.cardbitSpin.count({ where: { shop: SITE_SHOP, customerId } }),
    db.cardbitSpin.count({ where: { shop: SITE_SHOP, customerId, prizeKind: "card" } }),
    db.siteCopy.count({ where: { ownerId: customerId, status: "VAULTED", demo: false } }),
    db.siteLedger.count({ where: { customerId, kind: "TOPUP", delta: { gt: 0 } } }),
    db.siteLedger.count({ where: { customerId, kind: "SINGLE", delta: { lt: 0 } } }),
    db.cardbitSparkTxn.count({ where: { shop: SITE_SHOP, customerId, kind: "shop", delta: { lt: 0 } } }),
    db.siteSubscriptionPayment.count({ where: { customerId, status: "CREDITED" } }),
    db.siteReferral.count({ where: { referrerId: customerId, status: "PAID" } }),
    db.siteFriend.count({ where: { status: "accepted", OR: [{ aId: customerId }, { bId: customerId }] } }),
    db.siteTrade.count({ where: { status: "completed", OR: [{ fromId: customerId }, { toId: customerId }] } }),
    db.siteChatMessage.count({ where: { customerId, deletedAt: null, emote: null } }),
    db.siteChatReaction.count({ where: { customerId } }),
    db.sitePullReaction.count({ where: { customerId } }),
    db.siteDiscordLink.count({ where: { customerId } }),
    db.siteWhatnotClaim.count({ where: { customerId, status: "APPROVED" } }),
  ]);
  const binders = bindersOn() ? await binderMissionStats(db, customerId) : { binderCards: 0, openForTrade: 0, wishTrades: 0 };
  const value = (m: Metric): number => {
    if (m === "packs") return ids.length;
    if (m === "packTypes") return leftLineup("amethyst") ? byPack.size : PACK_TYPES.filter(([id]) => byPack.has(id)).length;
    if (m.startsWith("pack:")) return byPack.get(m.slice(5)) ?? 0;
    if (m === "streak") return Math.max(profile?.bestStreak ?? 0, profile?.streak ?? 0);
    if (m === "shipped") return shipped;
    if (m === "sellbacks") return sellbacks;
    if (m === "legendary") return pulled.filter((c) => c.tier === "Legendary" || c.tier === "Mythic").length;
    if (m === "epic") return pulled.filter((c) => c.tier === "Epic").length;
    if (m === "vintage") return pulled.filter((c) => c.era === "Vintage").length;
    if (m === "japanese") return pulled.filter((c) => c.language.toLowerCase() === "japanese").length;
    if (m === "wants") return wants;
    if (m === "dex") return dex.count;
    if (m === "spins") return spins;
    if (m === "spinCards") return spinCards;
    if (m === "level") return levelForXp(profile?.xp ?? 0);
    if (m === "vault") return vault;
    if (m === "topups") return topups;
    if (m === "singles") return singles;
    if (m === "sparkShop") return sparkShop;
    if (m === "pass") return pass;
    if (m === "referrals") return referrals;
    if (m === "holidayPacks") return holidayPacks;
    if (m === "goldRush") return goldRush;
    if (m === "crownRush") return crownRush;
    if (m === "username") return customer?.username ? 1 : 0;
    if (m === "icon") return profile?.iconId || profile?.iconColor ? 1 : 0;
    if (m === "friends") return friends;
    if (m === "trades") return trades;
    if (m === "binderCards") return binders.binderCards;
    if (m === "openForTrade") return binders.openForTrade;
    if (m === "wishTrades") return binders.wishTrades;
    if (m === "chat") return chat;
    if (m === "reactions") return chatReacts + pullReacts;
    if (m === "discord") return discord;
    if (m === "whatnot") return whatnot;
    if (m === "click") return 0;
    if (m === "lbTop10") return lbRanks.filter((r) => r <= 10).length;
    if (m === "lbChampion") return lbRanks.filter((r) => r === 1).length;
    if (m === "potw") return wins.filter((w) => w.kind === POTW_WIN).length;
    if (m.startsWith("gen:")) return dex.gens.find((g) => g.gen === Number(m.slice(4)))?.have ?? 0;
    const c = dex.collections.find((x) => "collection:" + x.id === m);
    return c ? c.have : 0;
  };
  return { value, dex };
}

/** Packs a mission asks for that can't be bought now (off sale, e.g. the Booster Pack since Dec 2026). */
async function packsAway(db: PrismaClient) {
  const ids = [...new Set(MISSIONS.flatMap((m) => (m.metric.startsWith("pack:") ? [m.metric.slice(5)] : [])))];
  return new Set((await db.sitePack.findMany({ where: { id: { in: ids }, active: false }, select: { id: true } })).map((p) => p.id));
}

export async function missionsView(db: PrismaClient, customerId: string) {
  const [{ value, dex }, away, claims, period, boost] = await Promise.all([metrics(db, customerId), packsAway(db), db.siteMissionClaim.findMany({ where: { customerId } }), periodView(db, customerId), sparkBoost(db)]);
  const claimed = new Map(claims.map((c) => [c.missionId, c]));
  const now = Date.now();
  const missions = MISSIONS.filter((m) => {
    if (BINDER_MISSIONS.has(m.id) && !bindersOn() && !claimed.has(m.id)) return false; // SITE_BINDERS=off
    // A pack that isn't on sale (Wildcard, Booster): its missions stay only for collectors who finished them, until it's back.
    if (m.metric.startsWith("pack:") && (away.has(m.metric.slice(5)) || (m.id === "open-amethyst" && leftLineup("amethyst")))) return claimed.has(m.id) || value(m.metric) >= m.goal;
    // Limited missions show only during their window, or once finished (claim any time) or claimed.
    if (!m.limited || (now >= m.limited.startUtc && now < m.limited.endUtc) || claimed.has(m.id)) return true;
    return value(m.metric) >= m.goal;
  }).map((m) => (m.id === "pack-sampler" && leftLineup("amethyst") ? { ...m, detail: SAMPLER_ANY } : m)).map((m) => {
    const progress = Math.min(value(m.metric), m.goal);
    const c = claimed.get(m.id);
    return {
      ...(m.limited ? { limited: true, endsAt: new Date(m.limited.endUtc).toISOString(), perk: m.limited.perk ?? null } : {}),
      id: m.id, cat: CAT_OF[m.group], group: m.group, chain: m.chain ?? null, href: m.href ?? null, go: m.go ?? null, title: m.title, detail: m.detail, goal: m.goal, progress,
      xp: siteLevelsOn() ? m.xp : 0, sparks: c ? c.sparks : siteSparksOn() ? boostSparks(m.sparks, boost) : 0, sparksBoost: !c && boost > 1 && m.sparks > 0 && siteSparksOn() ? boost : undefined, badge: m.badge, art: badgeArt(m.id) ?? m.art ?? null,
      emote: EMOTES.find((e) => e.source.kind === "mission" && e.source.mission === m.id)?.name ?? null, // Dec 1 2026: emote unlocks
      state: c ? "claimed" : progress >= m.goal ? "ready" : "open",
      claimedAt: c ? c.claimedAt.toISOString() : null,
    };
  }).sort((a, b) => Number(!!b.limited && b.state !== "claimed") - Number(!!a.limited && a.state !== "claimed")); // open limited missions lead their list
  return {
    missions,
    period, // Daily and Weekly missions (Dec 4 2026), shown at the top of Missions
    ready: missions.filter((m) => m.state === "ready").length + period.missions.filter((m) => m.state === "ready").length,
    badges: missions.filter((m) => m.state === "claimed").map((m) => ({ id: m.id, badge: m.badge, art: m.art, at: m.claimedAt })),
    dex,
  };
}

export class MissionError extends Error {
  constructor(public code: string, message: string, public status = 409) { super(message); }
}

/** Claim a finished mission once. Pays XP and Sparks in one transaction; a repeat claim returns the first result. */
export async function claimMission(db: PrismaClient, customerId: string, missionId: string) {
  if (isPeriodMission(missionId)) {
    try { return await claimPeriodMission(db, customerId, missionId); }
    catch (e) { const x = e as { code?: string; status?: number; message: string }; if (x.code) throw new MissionError(x.code, x.message, x.status); throw e; }
  }
  const m = MISSIONS.find((x) => x.id === missionId);
  if (!m) throw new MissionError("unknown", "That mission doesn't exist.", 404);
  const done = await db.siteMissionClaim.findUnique({ where: { customerId_missionId: { customerId, missionId } } });
  if (done) return { already: true, xp: done.xp, sparks: done.sparks, badge: m.badge };
  // Click-only missions (outside actions we can't check) complete when the collector opens the link.
  if (m.metric !== "click") {
    const { value } = await metrics(db, customerId);
    if (value(m.metric) < m.goal) throw new MissionError("not_done", "Finish this mission first.");
  }
  const xp = siteLevelsOn() ? m.xp : 0;
  const sparks = siteSparksOn() ? boostSparks(m.sparks, await sparkBoost(db)) : 0;
  try {
    await db.$transaction(async (tx) => {
      await tx.siteMissionClaim.create({ data: { customerId, missionId, xp, sparks } });
      if (xp) await awardXp(tx, { shop: SITE_SHOP, customerId, eventKey: `mission:${customerId}:${missionId}`, kind: "mission", xp, source: missionId });
      if (sparks) {
        await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${SITE_SHOP}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
        await tx.$queryRaw`SELECT "customerId" FROM "CardbitSparkWallet" WHERE shop=${SITE_SHOP} AND "customerId"=${customerId} FOR UPDATE`;
        await tx.cardbitSparkTxn.create({ data: { shop: SITE_SHOP, customerId, eventKey: `spark:mission:${customerId}:${missionId}`, kind: "mission", delta: sparks, source: missionId, note: m.title } });
        await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, data: { balance: { increment: sparks } } });
      }
      await addNotice(tx, customerId, { kind: "mission", title: `Badge Earned: ${m.badge}`, body: [m.limited?.perk, xp && `+${xp} XP`, sparks && `+${sparks.toLocaleString("en-US")} Sparks`].filter(Boolean).join(" · ") || null, href: "/rewards#missions", dedupeKey: `mission:${missionId}` });
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") {
      const first = await db.siteMissionClaim.findUniqueOrThrow({ where: { customerId_missionId: { customerId, missionId } } });
      return { already: true, xp: first.xp, sparks: first.sparks, badge: m.badge };
    }
    throw err;
  }
  return { already: false, xp, sparks, badge: m.badge };
}

/** Badges a customer has earned (for the public collector profile). */
export async function badgesOf(db: PrismaClient, customerId: string) {
  const claims = await db.siteMissionClaim.findMany({ where: { customerId }, orderBy: { claimedAt: "asc" } });
  return claims.flatMap((c) => {
    const m = MISSIONS.find((x) => x.id === c.missionId);
    return m ? [{ id: m.id, badge: m.badge, group: m.group, cat: CAT_OF[m.group], art: badgeArt(m.id) ?? m.art ?? null, at: c.claimedAt.toISOString() }] : [];
  });
}

/** Every badge in display order, for the collector profile's Badge Case (earned ones are filled in from badgesOf). */
// Limited badges (Santa Hat) aren't empty slots for everyone: the profile shows them only once earned.
export const LIMITED_BADGES = MISSIONS.filter((m) => m.limited).map((m) => ({ id: m.id, badge: m.badge, group: m.group, cat: CAT_OF[m.group], art: badgeArt(m.id) ?? m.art ?? null }));
export const BADGE_CASE = MISSIONS.filter((m) => !m.limited).map((m) => ({ id: m.id, badge: m.badge, group: m.group, cat: CAT_OF[m.group], art: badgeArt(m.id) ?? m.art ?? null }));
