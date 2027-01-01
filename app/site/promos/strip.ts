// Promotions strip on the cardbit.com home page, between Live Pulls and Shop Packs (Trevor, Dec 4 2026: "a thin
// section ... for special promotions ... Gift Cards, the 2000 Cardbit Bonus, then the Christmas Event"; Trevor Dec 4 11:02 PM CT: call it the Holiday Event, say Christmas
// only for dates such as the Christmas Eve Giveaway).
//
// The tiles are built here and sent to the storefront as JSON in data-promos on #cardbit-store; the storefront's
// promoStrip() (scripts/site/patches/promo-strip.json) draws them. Each tile follows its feature's own switch, so
// turning a promo off also takes it off the home page:
//   Welcome Rewards   off by default (Trevor, Dec 9 2026: it squeezed the bar); SITE_PROMO_WELCOME=on brings it back
//   Gift Cards        SITE_GIFT_CARDS=off      (app/routes/gift-cards.tsx)
//   2,000 Bonus       SITE_WHATNOT_BONUS=off   (app/site/promos/whatnot-bonus.server.ts)
//   Holiday Event     HOLIDAY_PATH below: empty until the holiday events (/holiday) ship, which shows a
//                     "Coming Soon" tile that links nowhere. SITE_PROMO_HOLIDAY=off hides it.
// SITE_PROMOS=off hides the whole strip.
import manifest from "../assets-manifest.json";
import { fastUrl } from "../fast-assets";
import { NEW_PACKS } from "../engage/new-packs";
import { newYearLive } from "./new-year-mode";
import { BUILD_BOT_PATH, buildBotLive } from "./build-bot-mode";

const WELCOME_ART = `/site/assets/cardbit-bits-card-emblem.png?v=${(manifest as Record<string, string>)["cardbit-bits-card-emblem.png"]}`;
const WHATNOT_ART = `/site/assets/cardbit-giveaway-whatnot.png?v=${(manifest as Record<string, string>)["cardbit-giveaway-whatnot.png"]}`;

export type Promo = {
  kind: string;
  kicker?: string;
  title: string;
  /** Phone title (three tiles share one row). */
  short: string;
  text: string;
  /** Empty = not clickable yet (shows `cta` as a "Coming Soon" pill). */
  href: string;
  cta: string;
  art?: string;
};

/** The holiday events page (app/routes/holiday.tsx; shows "Opens Monday, Dec 7" until staff turn the Advent on). "" = Coming Soon teaser. */
export const HOLIDAY_PATH = "/holiday";

// public/site/img/promos/* are not in the theme asset manifest; ?v= is the file's sha256 prefix (checked in strip.test.ts).
export const PROMO_ART = {
  gift: "/site/img/promos/gift.webp?v=560df0495e",
  holiday: "/site/img/holiday/v2/gift-pile.webp?v=46dee570e0", // ChatGPT art (Dec 7 2026, icon rule)
  newYear: "/site/img/new-year/icon-countdown.webp?v=5d7f2254f3", // ChatGPT art (Dec 23 2026)
  buildBot: "/site/img/build-bot/kitbash.svg?v=828b903ea5", // BitBot drawn in code (promos/build-bot-art.ts)
};

export function homePromos(env: NodeJS.ProcessEnv = process.env, holidayPath: string = HOLIDAY_PATH, now: Date = new Date()): Promo[] {
  if (env.SITE_PROMOS === "off") return [];
  const list: Promo[] = [];
  // Grail Pack launch (Trevor, Dec 11 2026: "make an announcement on cardbit website for the new pack"): first tile
  // while the pack's NEW badge is up (app/site/engage/new-packs.ts). SITE_PROMO_GRAIL=off hides it.
  if (env.SITE_PROMO_GRAIL !== "off" && NEW_PACKS.grail && now.getTime() < Date.parse(NEW_PACKS.grail))
    list.push({
      kind: "grail",
      kicker: "New Pack · Limited",
      title: "The Grail Pack Is Here",
      short: "New Grail Pack",
      text: "One grail card per pack. Ends Dec 25.",
      href: "/packs/grail",
      cta: "Open Grail",
      art: fastUrl("pack-grail.webp"),
    });
  // Welcome Rewards tile (Dec 5 2026) is OFF by default since Trevor, Dec 9 2026: a fourth tile squeezed the bar on
  // phones and the free Welcome Pack now leads sign-ups. SITE_PROMO_WELCOME=on puts it back first in the strip;
  // cardbit-welcome.js still hides it once a signed-in collector has claimed both.
  if (env.SITE_PROMO_WELCOME === "on" && env.CARDBIT_SITE_WELCOME !== "off")
    list.push({
      kind: "welcome",
      kicker: "Welcome Rewards",
      // Signup Lock (Dec 6 2026): the Cardbits unlock with the first top-up, so the tile doesn't say "free".
      title: (env.SITE_SIGNUP_LOCK ?? "on").trim().toLowerCase() !== "off" ? "Unlock 500 Bonus" : "500 Free Cardbits",
      short: (env.SITE_SIGNUP_LOCK ?? "on").trim().toLowerCase() !== "off" ? "Unlock 500 Bonus" : "500 Free Cardbits",
      text: (env.SITE_SIGNUP_LOCK ?? "on").trim().toLowerCase() !== "off" ? "Join email + texts. Unlocks on top-up." : "Join email news or texts.",
      href: "/welcome",
      cta: (env.SITE_SIGNUP_LOCK ?? "on").trim().toLowerCase() !== "off" ? "Join Now" : "Claim Now",
      art: WELCOME_ART,
    });
  if (env.SITE_GIFT_CARDS !== "off")
    list.push({
      kind: "gift",
      kicker: "Holiday Gifts",
      title: "Cardbits Gift Cards",
      short: "Gift Cards",
      text: "Give $10 to $500 in Cardbits.",
      href: "/gift-cards",
      cta: "Send a Gift",
      art: PROMO_ART.gift,
    });
  if (env.SITE_WHATNOT_BONUS !== "off")
    list.push({
      kind: "whatnot",
      kicker: "Whatnot Welcome Bonus",
      title: "Get 2,000 Bonus Cardbits",
      short: "2,000 Bonus Cardbits",
      text: "New to Whatnot? Shop Poke-Collect.",
      href: "/whatnot-bonus",
      cta: "Claim Bonus",
      art: WHATNOT_ART,
    });
  // The New Year Countdown takes the Holiday Event's tile while it runs (Dec 26 - Jan 1).
  if (newYearLive(now.getTime(), env))
    list.push({
      kind: "newyear",
      kicker: "Dec 26 to Jan 1",
      title: "New Year Countdown",
      short: "New Year Countdown",
      text: "Launch a rocket every day.",
      href: "/new-year",
      cta: "Launch Now",
      art: PROMO_ART.newYear,
    });
  // Build-A-BitBot takes the same tile from Jan 2 to Jan 28 2027.
  else if (buildBotLive(now.getTime(), env))
    list.push({
      kind: "buildbot",
      kicker: "Every Day to Jan 28",
      title: "Build-A-BitBot",
      short: "Build-A-BitBot",
      text: "Add a part daily. Get Bonus Cardbits.",
      href: BUILD_BOT_PATH,
      cta: "Build Now",
      art: PROMO_ART.buildBot,
    });
  else if (env.SITE_PROMO_HOLIDAY !== "off")
    list.push({
      kind: "holiday",
      kicker: holidayPath ? "Dec 7 to Christmas" : "This December",
      title: "Holiday Event",
      short: "Holiday Event",
      text: holidayPath
        ? "Advent doors and a Christmas Eve Giveaway."
        : "Advent Calendar, 12 Days and more.",
      href: holidayPath,
      cta: holidayPath ? "See the Event" : "Coming Soon",
      art: PROMO_ART.holiday,
    });
  return list;
}

/** Value for data-promos ("" when there is nothing to show, so the storefront skips the strip). */
export function homePromosAttr(env: NodeJS.ProcessEnv = process.env): string {
  const list = homePromos(env);
  return list.length ? JSON.stringify(list) : "";
}
