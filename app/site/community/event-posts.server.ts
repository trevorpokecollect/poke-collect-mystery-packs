// Timed event announcements (Trevor, Dec 24 2026: "I'm trying to get everything done early so I don't have to work
// later"). At its time each post goes out twice: in the Cardbit Discord #announcements with @everyone (the same webhook
// as the daily door post, DISCORD_ADVENT_WEBHOOK_URL) and as a pinned staff announcement in chat (both rooms).
// Each half is claimed in AppValue before it goes out, so restarts, copies and retries never post twice; a failed half
// frees its claim and the next tick tries again. A post never goes out before its event is live, and never after `until`.
// At most two posts a day ping @everyone; the rest carry `ping: false` (Trevor, Dec 26 2026).
// Every Discord announcement carries pictures (Trevor, Dec 24 2026: "Always add graphics to discord announcements"), so
// `art` is required: files in public/site/img/events/discord, sent as attachments (up to 4 show as one grid).
// Never say how many boxes there are (Trevor, Dec 25 2026: "for any marketing don't show the amount of boxes available").
// Kill switch: SITE_EVENT_POSTS=off.
import type { PrismaClient } from "@prisma/client";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { siteOrigin } from "../core/auth.server";
import { fridayMode } from "../core/friday";
import { MADNESS_ID, madnessMode } from "../core/madness";
import type { EventKind } from "../engage/events.server";
import { spotlightEvents } from "../engage/spotlight.server";
import { postAnnouncement } from "../play/chat-announce.server";
import { xmasEveConfig } from "../promos/christmas-eve.server";
import { doubleAll, mewLive } from "../promos/mew-mode";
import { newYearLive } from "../promos/new-year-mode";
import { partyConfig } from "../promos/party-mode";

type Env = NodeJS.ProcessEnv;
export type EventPost = {
  id: string;
  at: string;
  until: string;
  body: string;
  /** Used instead of `body` when a chase named in it is no longer loaded. */
  plain?: string;
  art: string[];
  pin: { until: string; link: string; label: string };
  live?: (env: Env, now: Date) => boolean;
  /** Chase ids the body names. */
  names?: string[];
  /** A Slab Invasion post: waits until one is live and these slabs (copy ids) are out of Drafts. */
  slabs?: string[];
  /** Waits until this pack is on sale to customers, so switching it off by hand holds the post too. */
  pack?: string;
  /** Waits until a site event of this kind is live. */
  event?: EventKind;
  /** false = no @everyone. At most two posts a day may ping (Trevor, Dec 26 2026: "We need to limit discord to at most 2 pings per day"). */
  ping?: false;
  /** Pinned in chat only, never sent to Discord (so it needs no picture). */
  chatOnly?: true;
};

const during = (e: { startsAt: string; endsAt: string } | null | undefined, now: Date) => Boolean(e) && now.getTime() >= Date.parse(e!.startsAt) && now.getTime() < Date.parse(e!.endsAt);

const partyOn = (env: Env, now: Date) => during(partyConfig(env), now);
const hunt = (env: Env, day: string) => spotlightEvents(env).find((e) => e.id.startsWith(`box-hunt-${day}`));
const tuesdayHunt = (env: Env, now: Date) => during(hunt(env, "2026-12-29"), now);
/** Friday's hunt is several entries (a big one goes in every two hours), so any of them running counts. */
const fridayHunt = (env: Env, now: Date) => spotlightEvents(env).some((e) => e.id.startsWith("box-hunt-2027-01-01") && during(e, now));

export const EVENT_POSTS: readonly EventPost[] = [
  {
    id: "2026-12-24-golden-tickets",
    at: "2026-12-24T22:05:00Z",
    until: "2026-12-24T23:00:00Z",
    body: "Golden Tickets are live! Five are hidden in packs until midnight CT. Find one and pick any slab in the Golden Ticket Vault. 100 sealed booster packs are hidden too, and every top-up gets 10% Bonus Cardbits. Mega Giveaway draw at 8 PM CT, then Chase Frenzy. cardbit.com",
    art: ["eve-tickets.jpg", "eve-drop.jpg", "eve-chase.jpg"],
    pin: { until: "2026-12-25T06:00:00Z", link: "/packs", label: "Open a Pack" },
    live: (env, now) => during(xmasEveConfig(env), now),
  },
  {
    id: "2026-12-24-last-call",
    at: "2026-12-25T01:45:00Z",
    until: "2026-12-25T01:57:00Z",
    body: "Last call for the Mega Giveaway! 11 winners at 8 PM CT, 25,000 Cardbits for first. Join free on the Holiday page and open today's door for 20 entries. Chase Frenzy starts at 8 too: Latios PSA 8 in Grail, Mega Dragonite ex in Gold. Rocket's Mewtwo PSA 8 hits Gold at 9. cardbit.com",
    plain: "Last call for the Mega Giveaway! 11 winners at 8 PM CT, 25,000 Cardbits for first. Join free on the Holiday page and open today's door for 20 entries. Chase Frenzy starts at 8 too. cardbit.com",
    names: ["chase-2026-12-24-latios", "chase-2026-12-24-dragonite", "chase-2026-12-24-mewtwo"],
    art: ["eve-mega.jpg", "eve-chase.jpg"],
    pin: { until: "2026-12-25T02:02:00Z", link: "/holiday", label: "Holiday Page" },
  },
  {
    id: "2026-12-25-merry-christmas",
    at: "2026-12-25T17:05:00Z",
    until: "2026-12-25T19:00:00Z",
    body: "Merry Christmas! Every top-up gets 20% Bonus Cardbits today, and every paid pack earns Double XP + Double Sparks, until midnight CT. Door 25 is open on the Holiday page. Tonight from 6 to 10 PM CT, sealed booster boxes are hidden in the Booster Mystery Box. cardbit.com",
    art: ["xmas-topup.jpg", "xmas-xp.jpg", "xmas-door.jpg", "xmas-box.jpg"],
    pin: { until: "2026-12-26T00:05:00Z", link: "/packs", label: "Open a Pack" },
  },
  {
    id: "2026-12-25-box-hunt",
    at: "2026-12-26T00:05:00Z",
    until: "2026-12-26T01:00:00Z",
    body: "Box Hunt is live until 10 PM CT! Sealed booster boxes are in the Booster Mystery Box: Destined Rivals, Perfect Order, MEGA 30th Celebration, Delta Reign, Pitch Black, Mega Dream ex and Aura Seeker. One of each is in at a time, and when one is pulled, the next goes in. cardbit.com",
    art: ["xmas-box.jpg"],
    pin: { until: "2026-12-26T04:00:00Z", link: "/packs", label: "Open a Pack" },
    live: (env, now) => during(spotlightEvents(env).find((e) => e.id.startsWith("box-hunt-2026-12-25")), now),
  },
  {
    id: "2026-12-26-two-events",
    at: "2026-12-26T16:05:00Z",
    until: "2026-12-26T18:00:00Z",
    body: "Two events until midnight CT! A new chase goes into Collector or Chase Packs every 2 hours: Sylveon GX, Rayquaza V, Latios, Mega Charizard X ex, Rocket's Mewtwo and two different Pikachu ex. And every paid pack has a chance to come with a free random pack. cardbit.com",
    art: ["sat-chases.jpg", "sat-free-pack.jpg"],
    pin: { until: "2026-12-27T06:00:00Z", link: "/packs", label: "Open a Pack" },
    live: (env, now) => spotlightEvents(env).some((e) => e.id.startsWith("chase-2026-12-26-") && during(e, now)),
  },
  {
    id: "2026-12-27-slab-invasion",
    at: "2026-12-27T18:05:00Z",
    until: "2026-12-27T20:00:00Z",
    body: "Slab Invasion is live until midnight CT! Graded slabs are hiding in Collector, Chase, Gold, Mystery, Japanese and Booster Packs. More drop at 4 PM and 8 PM. All day: 10% Bonus Cardbits, Double XP, Double Sparks and 20% off your first Pack Pass month. cardbit.com",
    art: ["slab-noon.jpg"],
    pin: { until: "2026-12-27T22:05:00Z", link: "/packs", label: "Open a Pack" },
    slabs: [],
  },
  {
    id: "2026-12-27-slabs-4pm",
    at: "2026-12-27T22:05:00Z",
    until: "2026-12-27T23:30:00Z",
    body: "New slabs just dropped! More graded slabs are hiding in our packs until midnight CT. Next up at 8 PM: Lucario & Melmetal GX, Rayquaza V and Pikachu ex, all PSA 10. Get 10% Bonus Cardbits on every top-up while you wait. cardbit.com",
    art: ["slab-4pm.jpg"],
    ping: false,
    pin: { until: "2026-12-28T02:05:00Z", link: "/packs", label: "Open a Pack" },
    slabs: [],
  },
  {
    id: "2026-12-27-slabs-8pm",
    at: "2026-12-28T02:05:00Z",
    until: "2026-12-28T04:00:00Z",
    body: "The biggest slabs are in! Lucario & Melmetal GX, Rayquaza V and Pikachu ex, all PSA 10, just went into our packs. The Slab Invasion, 10% Bonus Cardbits, Double XP, Double Sparks and 20% off your first Pack Pass month all end at midnight CT. cardbit.com",
    art: ["slab-8pm.jpg"],
    pin: { until: "2026-12-28T06:00:00Z", link: "/packs", label: "Open a Pack" },
    slabs: ["cmxt9js1p0023np3shn7zhuez", "cmxxpibyu1js6pv3q8o34e6re", "cmy25mzir00fpo03tokglfrv3"],
  },
  // Trevor, Dec 27 2026: "do new announcements throughout the day relative to the events".
  {
    id: "2026-12-27-last-call",
    at: "2026-12-28T04:30:00Z",
    until: "2026-12-28T05:45:00Z",
    body: "Last call! Slab Invasion, 10% Bonus Cardbits on every top-up, Double XP, Double Sparks and 20% off your first Pack Pass month all end at midnight CT.",
    art: [],
    ping: false,
    chatOnly: true,
    pin: { until: "2026-12-28T06:00:00Z", link: "/packs", label: "Open a Pack" },
    slabs: [],
  },
  // Monday Madness and the $35 free pack promo (Trevor, Dec 27 2026: "Set up the marketing for tomorrow too", "And website announcements").
  {
    id: "2026-12-28-morning",
    at: "2026-12-28T15:05:00Z",
    until: "2026-12-28T21:00:00Z",
    body: "Free packs, all day! Get a free pack for every $35 you top up, until midnight CT, with no limit. Also today: a New Year rocket with 150 Bonus Cardbits for anyone who has bought Cardbits, and 50 free entries to win an RGB Mew. No purchase necessary to enter to win the Mew.",
    art: [],
    ping: false,
    chatOnly: true,
    pin: { until: "2026-12-28T22:05:00Z", link: "/cardbits?cb_buy=3500", label: "Buy Cardbits" },
    live: (env, now) => newYearLive(now.getTime(), env) && mewLive(now.getTime(), env),
    event: "topup_spin",
  },
  {
    id: "2026-12-28-monday-madness",
    at: "2026-12-28T22:05:00Z",
    until: "2026-12-29T01:00:00Z",
    body: "Monday Madness is open until midnight CT! It's a mystery box with 5 items in every box, a random mix of slabs, singles and booster packs, for 3,500 Cardbits. Also on today: a free pack for every $35 you top up. $70 gets you 2, and there's no limit. cardbit.com",
    art: ["monday-madness.jpg", "monday-free-pack.jpg"],
    pin: { until: "2026-12-29T02:05:00Z", link: "/packs/madness-box", label: "See Monday Madness" },
    live: (env, now) => madnessMode(now, env) === "on",
    pack: MADNESS_ID,
    event: "topup_spin",
  },
  {
    id: "2026-12-28-free-packs",
    at: "2026-12-29T02:05:00Z",
    until: "2026-12-29T03:45:00Z",
    body: "A free pack for every $35 you top up, until midnight CT! $70 gets you 2, $350 gets you 10, and there's no limit. Each one is a random pack from the packs on sale, not a Monday Madness box. The box is open until midnight too, with slabs, singles and booster packs in the mix.",
    art: [],
    ping: false,
    chatOnly: true,
    pin: { until: "2026-12-29T04:00:00Z", link: "/packs", label: "Shop Packs" },
    live: (env, now) => madnessMode(now, env) === "on",
    pack: MADNESS_ID,
    event: "topup_spin",
  },
  {
    id: "2026-12-28-last-call",
    at: "2026-12-29T04:00:00Z",
    until: "2026-12-29T05:45:00Z",
    body: "Last call! Monday Madness closes at midnight CT and won't be back until next Monday. The free pack for every $35 you top up ends at midnight too.",
    art: [],
    ping: false,
    chatOnly: true,
    pin: { until: "2026-12-29T06:00:00Z", link: "/packs/madness-box", label: "See Monday Madness" },
    live: (env, now) => madnessMode(now, env) === "on",
    pack: MADNESS_ID,
    event: "topup_spin",
  },
  // 15% on every top-up and a Box Hunt (Trevor, Dec 28 2026: "Go ahead and setup tomorrow for 15% all day, box hunt at 4pm CT").
  {
    id: "2026-12-29-morning",
    at: "2026-12-29T15:05:00Z",
    until: "2026-12-29T21:00:00Z",
    body: "+15% Bonus Cardbits on every top-up today, until midnight CT. $100 gets you 11,500.",
    art: [],
    ping: false,
    chatOnly: true,
    pin: { until: "2026-12-29T22:05:00Z", link: "/cardbits", label: "Buy Cardbits" },
    event: "topup_bonus",
  },
  {
    id: "2026-12-29-box-hunt",
    at: "2026-12-29T22:05:00Z",
    until: "2026-12-30T01:00:00Z",
    body: "Box Hunt is live! A Prismatic Evolutions Pokémon Center ETB, the Day and Night 30th Celebration UPCs and sealed booster boxes are hidden in the Booster Mystery Box. Every top-up also gets +15% Bonus Cardbits. Both end at midnight CT. cardbit.com",
    art: ["tue-box-hunt.jpg"],
    pin: { until: "2026-12-30T04:00:00Z", link: "/packs/booster-box", label: "Open the Box" },
    live: tuesdayHunt,
    event: "topup_bonus",
  },
  {
    id: "2026-12-29-last-call",
    at: "2026-12-30T04:00:00Z",
    until: "2026-12-30T05:45:00Z",
    body: "Last call: the Box Hunt and +15% on every top-up both end at midnight CT.",
    art: [],
    ping: false,
    chatOnly: true,
    pin: { until: "2026-12-30T06:00:00Z", link: "/packs/booster-box", label: "Open the Box" },
    live: tuesdayHunt,
    event: "topup_bonus",
  },
  // Double XP + Double Sparks all day and Power Surge from 4 PM (Trevor, Dec 29 2026).
  {
    id: "2026-12-30-morning",
    at: "2026-12-30T15:05:00Z",
    until: "2026-12-30T21:00:00Z",
    body: "Double XP and Double Sparks on every paid pack today, until midnight CT. At 4 PM, Power Surge starts and each paid pack can spin up to 10x.",
    art: [],
    ping: false,
    chatOnly: true,
    pin: { until: "2026-12-30T22:05:00Z", link: "/packs", label: "Shop Packs" },
    event: "double_xp",
  },
  // Double entries on every action in both giveaways, noon to midnight CT (Trevor, Dec 30 2026: "make sure the
  // announcements are setup too"). Buying Cardbits leads: "Emphasize that buying cardbits is still the focus".
  {
    id: "2026-12-30-double-entries",
    at: "2026-12-30T18:06:00Z",
    until: "2026-12-30T21:00:00Z",
    body: "2x entries until midnight CT! Every $1 in Cardbits gets you 20 Daily Giveaway entries and 20 RGB Mew entries, and every free way to enter counts 2x too. No purchase necessary. cardbit.com",
    art: ["wed-double-entries.jpg"],
    pin: { until: "2026-12-30T22:05:00Z", link: "/cardbits", label: "Buy Cardbits" },
    live: (env, now) => mewLive(now.getTime(), env) && Boolean(doubleAll(now.getTime())),
  },
  {
    id: "2026-12-30-power-surge",
    at: "2026-12-30T22:05:00Z",
    until: "2026-12-31T01:00:00Z",
    body: "Power Surge is on until midnight CT! After the reveal, every paid pack spins for 2x, 3x, 5x or 10x XP and Sparks. cardbit.com",
    art: ["wed-power-surge.jpg"],
    pin: { until: "2026-12-31T04:00:00Z", link: "/packs", label: "Open a Pack" },
    event: "power_surge",
  },
  {
    id: "2026-12-30-last-call",
    at: "2026-12-31T04:00:00Z",
    until: "2026-12-31T05:45:00Z",
    body: "Last call: Power Surge ends at midnight CT. Tomorrow is New Year's Eve: a free pack for every $35 you top up all day, and a party popper with every paid pack from 4 PM.",
    art: [],
    ping: false,
    chatOnly: true,
    pin: { until: "2026-12-31T06:00:00Z", link: "/packs", label: "Open a Pack" },
    event: "power_surge",
  },
  {
    id: "2026-12-31-morning",
    at: "2026-12-31T15:05:00Z",
    until: "2026-12-31T21:00:00Z",
    body: "It's New Year's Eve! Get a free pack for every $35 you top up, all day until midnight CT. The party starts at 4 PM, and every paid pack comes with a party popper.",
    art: [],
    ping: false,
    chatOnly: true,
    pin: { until: "2026-12-31T22:05:00Z", link: "/cardbits?cb_buy=3500", label: "Get Cardbits" },
    event: "topup_spin",
  },
  {
    id: "2026-12-31-party",
    at: "2026-12-31T22:05:00Z",
    until: "2027-01-01T01:00:00Z",
    body: "The New Year's Eve Party is on until midnight CT! Every paid pack comes with a party popper, and every popper has a prize. A new slab goes in every hour from 6 PM to 11 PM. cardbit.com",
    art: ["thu-party.jpg", "thu-prizes.jpg"],
    pin: { until: "2027-01-01T05:05:00Z", link: "/packs", label: "Open a Pack" },
    live: partyOn,
  },
  {
    id: "2026-12-31-last-hour",
    at: "2027-01-01T05:05:00Z",
    until: "2027-01-01T05:45:00Z",
    body: "Last hour of 2026! If you've bought Cardbits, open a paid pack before midnight CT and a free pack is yours at midnight. The final slab, Umbreon ex Terastal Fest PSA 10, went into the party poppers at 11 PM. cardbit.com",
    art: ["thu-midnight.jpg"],
    pin: { until: "2027-01-01T06:00:00Z", link: "/packs", label: "Open a Pack" },
    live: partyOn,
  },
  // 20% on every top-up all day and a Box Hunt from 4 PM (Trevor, Dec 29 2026: "Friday can be a big box hunt and 20% bonus").
  // One of the biggest items goes in at 4, 6, 8 and 10 PM CT ("Yes, one every 2 hours", Dec 29 2026 5:34 PM CT).
  {
    id: "2027-01-01-morning",
    at: "2027-01-01T15:05:00Z",
    until: "2027-01-01T21:00:00Z",
    body: "Happy New Year! +20% Bonus Cardbits on every top-up today, until midnight CT. $100 gets you 12,000. The Box Hunt starts at 4 PM: Evolving Skies, Paldean Fates and Crown Zenith ETBs and more, with a big drop at 4, 6, 8 and 10 PM.",
    art: [],
    ping: false,
    chatOnly: true,
    pin: { until: "2027-01-01T22:05:00Z", link: "/cardbits", label: "Buy Cardbits" },
    live: (env) => Boolean(hunt(env, "2027-01-01")),
    event: "topup_bonus",
  },
  // The first Friday Five. Waits until customers can buy it (SITE_FRIDAY=on), so nothing names it before Trevor's OK.
  {
    id: "2027-01-01-friday-five",
    at: "2027-01-01T18:06:00Z",
    until: "2027-01-01T21:00:00Z",
    body: "New pack! The Friday Five is here: 5 different cards from across the site for 2,500 Cardbits, sold only on Fridays. Get yours until midnight CT, with +20% Bonus Cardbits on every top-up today. cardbit.com",
    art: ["fri-friday-five.jpg"],
    pin: { until: "2027-01-01T22:05:00Z", link: "/packs/friday-five", label: "Open a Friday Five" },
    live: (env, now) => fridayMode(now, env) === "on",
    pack: "friday-five",
    event: "topup_bonus",
  },
  {
    id: "2027-01-01-box-hunt",
    at: "2027-01-01T22:05:00Z",
    until: "2027-01-02T01:00:00Z",
    body: "The New Year's Box Hunt is live until midnight CT! Evolving Skies, Paldean Fates and Crown Zenith ETBs, a Surging Sparks Booster Box and more are hidden in the Booster Mystery Box. Big drops at 4, 6, 8 and 10 PM. +20% Bonus Cardbits on every top-up. cardbit.com",
    art: ["fri-box-hunt.jpg"],
    pin: { until: "2027-01-02T04:00:00Z", link: "/packs/booster-box", label: "Open the Box" },
    live: fridayHunt,
    event: "topup_bonus",
  },
  {
    id: "2027-01-01-last-call",
    at: "2027-01-02T04:00:00Z",
    until: "2027-01-02T05:45:00Z",
    body: "The last big Box Hunt drop is at 10 PM! The hunt and +20% on every top-up both end at midnight CT.",
    art: [],
    ping: false,
    chatOnly: true,
    pin: { until: "2027-01-02T06:00:00Z", link: "/packs/booster-box", label: "Open the Box" },
    live: fridayHunt,
    event: "topup_bonus",
  },
];

/** Posts already in Discord whose words or pictures changed later: the same message is edited once, in place, with the
 *  post's current body and pictures. An edit never pings anyone. Trevor, Dec 25 2026: "for any marketing don't show the
 *  amount of boxes available", said after the 11:05 AM post was up. */
export const EVENT_POST_EDITS: readonly { id: string; messageId: string; until: string }[] = [
  { id: "2026-12-25-merry-christmas", messageId: "1586067303865258154", until: "2026-12-26T06:00:00Z" },
];

export const eventPostsConfigured = (env: Env = process.env) => Boolean(env.DISCORD_ADVENT_WEBHOOK_URL) && env.SITE_EVENT_POSTS !== "off";

const KEY = (id: string, half: "discord" | "pin" | "edit") => `cardbit-site:event-post:${id}:${half}`;
const claim = (db: PrismaClient, key: string, now: Date) =>
  db.appValue.create({ data: { key, value: JSON.stringify({ at: now.toISOString() }) } }).then(() => true, () => false);
const free = (db: PrismaClient, key: string) => db.appValue.delete({ where: { key } }).catch(() => undefined);

/** True while every chase the post names is still loaded: in the list, free, and not canceled or skipped. */
async function namesLoaded(db: PrismaClient, names: string[], env: Env) {
  const events = spotlightEvents(env).filter((e) => names.includes(e.id));
  if (events.length < names.length) return false;
  const [copies, rows] = await Promise.all([
    db.siteCopy.findMany({ where: { id: { in: events.map((e) => e.copyId) } }, select: { ownerId: true, status: true } }),
    db.appValue.findMany({ where: { key: { in: names.map((n) => "cardbit-site:spotlight:" + n) } } }),
  ]);
  return copies.length === events.length && copies.every((c) => !c.ownerId && ["DRAFT", "FOR_SALE"].includes(c.status)) && !rows.some((r) => /"status":"(CANCELED|SKIPPED)"/.test(r.value));
}

/** A Slab Invasion is live now and none of these slabs is still waiting in Drafts. */
async function slabsIn(db: PrismaClient, ids: string[], now: Date) {
  const [live, waiting] = await Promise.all([
    db.siteEvent.count({ where: { kind: "slab_invasion", startsAt: { lte: now }, endsAt: { gt: now } } }),
    ids.length ? db.siteCopy.count({ where: { id: { in: ids }, status: "DRAFT" } }) : 0,
  ]);
  return live > 0 && !waiting;
}

/** The post's pack is on sale and its event is live. A post that names neither is always ready. */
async function onSale(db: PrismaClient, p: Pick<EventPost, "pack" | "event">, now: Date) {
  const [pack, event] = await Promise.all([
    p.pack ? db.sitePack.count({ where: { id: p.pack, active: true } }) : 1,
    p.event ? db.siteEvent.count({ where: { kind: p.event, startsAt: { lte: now }, endsAt: { gt: now } } }) : 1,
  ]);
  return pack > 0 && event > 0;
}

export function eventDiscordMessage(body: string, origin = siteOrigin(), ping = true) {
  return {
    username: "Cardbit",
    avatar_url: `${origin}/site/img/app/icon-192.png`,
    // The angle brackets keep Discord from adding the site's link preview under the post's own pictures.
    content: `${ping ? "@everyone " : ""}${body.replace(/\bcardbit\.com$/, "<https://cardbit.com>")}`,
    allowed_mentions: { parse: ping ? ["everyone"] : ([] as string[]) },
  };
}

export const ART_DIR = join(process.cwd(), "public", "site", "img", "events", "discord");

/** The webhook request: the message plus its pictures. A picture that can't be read is left out, never the post. */
async function discordRequest(p: EventPost, body: string, edit = false): Promise<RequestInit> {
  const form = new FormData();
  const files = await Promise.all(p.art.map((name) => readFile(join(ART_DIR, name)).catch(() => null)));
  const { content, allowed_mentions, ...who } = eventDiscordMessage(body, undefined, p.ping !== false);
  // An edit keeps only the pictures it lists, so the new ones take the place of the old ones.
  const attachments = files.flatMap((file, i) => (file ? [{ id: i, filename: p.art[i] }] : []));
  form.set("payload_json", JSON.stringify(edit ? { content, allowed_mentions, attachments } : { ...who, content, allowed_mentions }));
  files.forEach((file, i) => {
    if (file) form.set(`files[${i}]`, new Blob([new Uint8Array(file)], { type: "image/jpeg" }), p.art[i]);
    else console.error("[event-posts] picture missing", p.id, p.art[i]);
  });
  return { method: edit ? "PATCH" : "POST", body: form };
}

/** Edits whatever in EVENT_POST_EDITS hasn't been edited yet. A refused edit is tried again on the next tick. */
export async function runEventPostEdits(db: PrismaClient, fetcher: typeof fetch = fetch, env: Env = process.env, now = new Date(), edits = EVENT_POST_EDITS) {
  if (!eventPostsConfigured(env)) return [];
  const out: string[] = [];
  for (const e of edits) {
    const p = EVENT_POSTS.find((x) => x.id === e.id), key = KEY(e.id, "edit");
    if (!p || now.getTime() < Date.parse(p.at) || now.getTime() >= Date.parse(e.until)) continue;
    if ((await db.appValue.findUnique({ where: { key }, select: { key: true } })) || !(await claim(db, key, now))) continue;
    const res = await fetcher(`${env.DISCORD_ADVENT_WEBHOOK_URL}/messages/${e.messageId}`, await discordRequest(p, p.body, true)).catch(() => null);
    // 4xx = the message is gone or isn't this webhook's: trying again can't help, so the claim stays.
    if (!res?.ok && !(res && res.status >= 400 && res.status < 500 && res.status !== 429)) await free(db, key);
    out.push(`${e.id}: ${res?.ok ? "discord edited" : `discord edit failed (${res ? `HTTP ${res.status}` : "network"})`}`);
  }
  if (out.length) console.log("[event-posts]", out.join("; "));
  return out;
}

/** Sends whatever is due. Returns one line per due post (for logs and tests). */
export async function runEventPosts(db: PrismaClient, fetcher: typeof fetch = fetch, env: Env = process.env, now = new Date(), posts: readonly EventPost[] = EVENT_POSTS) {
  if (!eventPostsConfigured(env)) return [];
  const out: string[] = [];
  for (const p of posts) {
    if (now.getTime() < Date.parse(p.at) || now.getTime() >= Date.parse(p.until)) continue;
    const done = new Set((await db.appValue.findMany({ where: { key: { in: [KEY(p.id, "discord"), KEY(p.id, "pin")] } }, select: { key: true } })).map((r) => r.key));
    if (done.size === 2 || (p.chatOnly && done.has(KEY(p.id, "pin")))) continue;
    if ((p.live && !p.live(env, now)) || (p.slabs && !(await slabsIn(db, p.slabs, now))) || !(await onSale(db, p, now))) { out.push(`${p.id}: waiting, the event is not live`); console.error(`[event-posts] ${p.id} is waiting: its event is not live`); continue; }
    const body = p.names && p.plain && !(await namesLoaded(db, p.names, env)) ? p.plain : p.body;
    if (!p.chatOnly && !done.has(KEY(p.id, "discord")) && (await claim(db, KEY(p.id, "discord"), now))) {
      const res = await fetcher(`${env.DISCORD_ADVENT_WEBHOOK_URL}?wait=true`, await discordRequest(p, body)).catch(() => null);
      if (res?.ok) out.push(`${p.id}: discord posted`);
      else {
        // No answer at all may still have posted, so only a clear refusal is tried again.
        if (res) await free(db, KEY(p.id, "discord"));
        console.error("[event-posts] discord failed", p.id, res ? `HTTP ${res.status}` : "network");
        out.push(`${p.id}: discord failed`);
      }
    }
    if (!done.has(KEY(p.id, "pin")) && (await claim(db, KEY(p.id, "pin"), now))) {
      try {
        const a = await postAnnouncement(db, { body, rooms: "both", hours: 24, linkLabel: p.pin.label, link: p.pin.link }, "site:event-posts", now);
        await db.siteChatAnnouncement.update({ where: { id: a.id }, data: { endsAt: new Date(p.pin.until) } });
        out.push(`${p.id}: pinned`);
      } catch (e) {
        await free(db, KEY(p.id, "pin"));
        console.error("[event-posts] pin failed", p.id, (e as Error).message);
        out.push(`${p.id}: pin failed`);
      }
    }
  }
  if (out.length) console.log("[event-posts]", out.join("; "));
  return out;
}
