// Green RGB Mew Giveaway switch, dates and rates (Trevor, Dec 23 2026: "Hold it for the giveaway"). No imports, so the
// page copy, the home bar, the Buy Cardbits window and the Official Rules can all read the same numbers.
//
// SITE_MEW (Railway):
//   staff (default)  customers see nothing at all and nothing earns entries. Staff accounts can open /mew as a preview
//                    that never saves anything, and that device then also shows the home bar and the Buy window line.
//   on               opens by itself for everyone at 12:00 AM CT on Dec 26, rules and help copy included (staff can still
//                    preview before that).
//   off              gone for everyone, staff included. Entries already earned stay stored.
export type MewMode = "off" | "staff" | "on";
export function mewMode(env: NodeJS.ProcessEnv = process.env): MewMode {
  const v = String(env.SITE_MEW ?? "").trim().toLowerCase();
  return v === "on" || v === "off" ? v : "staff";
}

export const MEW_DAY = "2027-01-29"; // the drawing's day key
export const MEW_FIRST_DAY = "2026-12-26";
export const MEW_LAST_DAY = "2027-01-28"; // last day entries are earned and postcards received (Central)
export const MEW_OPENS_UTC = Date.UTC(2026, 11, 26, 6); // Sat Dec 26, 12:00 AM CT
export const MEW_CLOSES_UTC = Date.UTC(2027, 0, 29, 6); // end of Thu Jan 28, CT
export const MEW_DRAW_UTC = Date.UTC(2027, 0, 30, 2); // Fri Jan 29, 8:00 PM CT
/** The home bar goes away two days after the drawing; /mew stays up with the result. */
export const MEW_BAR_ENDS_UTC = MEW_DRAW_UTC + 2 * 86_400_000;

/** Entries. A postcard equals a $10 (1,000 Cardbits) purchase; it is only described in the Official Rules (Trevor, Dec 23
 *  2026: "Make the postcard entry more hidden"). */
export const MEW_PER_100 = 10; // per 100 purchased Cardbits ($1)
export const MEW_DAILY = 50;
export const MEW_MAIL_IN = 100;
/** More ways to earn entries (Trevor, Dec 23 2026: "should we have other ways to claim entries?"). */
export const MEW_WEEK_DAYS = 7; // every 7th daily claim (they don't have to be in a row) adds MEW_WEEK_BONUS
export const MEW_WEEK_BONUS = 100;
/** The optional Whatnot sign-up, once (Trevor, Dec 26 2026: "Let's add a whatnot sign up to that giveaway", "Make it worth a
 *  ton of entries, but not required"). 20 days of free claims in one go, the biggest single amount on the page. The same
 *  entries come with a collector's first postcard, so nobody needs Whatnot for them (Official Rules G2). */
export const MEW_WHATNOT = 1000;
export const MEW_FRIEND = 500; // to the inviter, when a friend's first top-up earns the Invited Friend Bonus and is $20 or more
export const MEW_FRIEND_MIN = 2000; // Official Rules G2; the invite bonus itself starts at $10 since Jan 2 2027
export const MEW_FRIEND_MAX = 25; // friends per collector
export const MEW_ONCE = 100; // text alerts and a linked Discord account, once each
/** Double Entry Days (Central): purchases and postcards count twice. The free entries don't change. Never announced ahead
 *  (Trevor, Dec 23 2026: "don't show the double entry days"): the dates are in the Official Rules, which have to state how
 *  entries are earned, and the site shows one only on the day itself. */
export const MEW_DOUBLE_DAYS: readonly string[] = ["2026-12-26", "2027-01-15", "2027-01-28"];
/** Double entries for part of a day (Trevor, Dec 29 2026: "let's do double giveaway entries from 4pm to midnight on cardbit top ups",
 *  "for the RGB mew giveaway"). Purchases count twice inside the hours; a postcard received at any time that day does too. */
export const MEW_DOUBLE_HOURS: readonly { day: string; from: number; to: number; all?: true }[] = [
  { day: "2026-12-29", from: Date.UTC(2026, 11, 29, 22), to: Date.UTC(2026, 11, 30, 6) }, // 4 PM to midnight CT
  // all: every way to earn entries counts twice, in this giveaway AND the Daily Giveaway (Trevor, Dec 30 2026: "Let's do double
  // daily giveaway entries and double mew entries, but for all actions", "Starting at noon").
  { day: "2026-12-30", from: Date.UTC(2026, 11, 30, 18), to: Date.UTC(2026, 11, 31, 6), all: true }, // 12 PM to midnight CT
];
/** The hours when every action counts twice in both giveaways, or undefined. */
export const doubleAll = (at: number) => MEW_DOUBLE_HOURS.find((w) => w.all && at >= w.from && at < w.to);
/** Multiplier for everything that isn't a purchase or a postcard (those two have mewBoost and mewMailBoost). */
export const freeBoost = (at: number) => (doubleAll(at) ? 2 : 1);
/** Same for the Whatnot entries that come with a postcard: the whole Central day it was received. */
export const mailFreeBoost = (day: string) => (MEW_DOUBLE_HOURS.some((w) => w.all && w.day === day) ? 2 : 1);
/** The note on a doubled row; mewDoubleCatchUp skips rows that have one. */
export const doubleNote = (x: number, note?: string) => (x > 1 ? { note: `${note ? note + " · " : ""}Double Entries x${x}` } : note ? { note } : {});
const doubleHours = (at?: number) => (at === undefined ? undefined : MEW_DOUBLE_HOURS.find((w) => at >= w.from && at < w.to));
/** Entry multiplier for a purchase credited on one Central day, at one moment of it. */
export const mewBoost = (day: string, at?: number) => (MEW_DOUBLE_DAYS.includes(day) || doubleHours(at) ? 2 : 1);
/** Entry multiplier for a postcard received on one Central day. */
export const mewMailBoost = (day: string) => (MEW_DOUBLE_DAYS.includes(day) || MEW_DOUBLE_HOURS.some((w) => w.day === day) ? 2 : 1);
/** When a Double Entry Day ends (midnight Central; all of them fall in standard time), so a page left open stops saying 2×. */
export const mewBoostEnds = (day: string, at?: number) => (mewBoost(day, at) > 1 ? new Date(Date.parse(`${day}T06:00:00Z`) + 86_400_000).toISOString() : null);
export const MEW_BACKUPS = 5;
/** Approximate retail value in Cardbits (Official Rules G), the Card Shop price on Dec 23 2026. */
export const MEW_ARV_BITS = 264_600;

export type MewPhase = "soon" | "open" | "closed" | "draw";
export function mewPhase(now = Date.now()): MewPhase {
  return now < MEW_OPENS_UTC ? "soon" : now < MEW_CLOSES_UTC ? "open" : now < MEW_DRAW_UTC ? "closed" : "draw";
}
/** Public at all: switched on and past the opening time (it stays public after the drawing, with the result). */
export const mewPublic = (now = Date.now(), env: NodeJS.ProcessEnv = process.env) => mewMode(env) === "on" && now >= MEW_OPENS_UTC;
/** Entries are being earned right now. */
export const mewLive = (now = Date.now(), env: NodeJS.ProcessEnv = process.env) => mewMode(env) === "on" && mewPhase(now) === "open";

/** SITE_MEW_WHATNOT (Railway), the Whatnot step's own switch inside the giveaway:
 *    staff (default)  only staff accounts see it on /mew; no copy, bell notice or postcard entries change for anyone.
 *    on               everyone, with its rules, How It Works, Policies and Ask Latch copy.
 *    off              gone for everyone. Entries already earned stay. */
export const mewWhatnotMode = (env: NodeJS.ProcessEnv = process.env): MewMode => mewMode({ SITE_MEW: env.SITE_MEW_WHATNOT } as unknown as NodeJS.ProcessEnv);
export const mewWhatnotOn = (now = Date.now(), env: NodeJS.ProcessEnv = process.env) => mewPublic(now, env) && mewWhatnotMode(env) === "on";
/** The step's taps are counted under this name (SiteOutboundClick.place), apart from the Daily Giveaway's. */
export const MEW_WHATNOT_PLACE = "mew-whatnot-step";

/** SITE_MEW_PUSH (Railway), the clearer "buying Cardbits earns entries" look (Trevor, Dec 26 2026: "Is there any way to make it more
 *  clear that today you get bonus entries when buying cardbits for the mew giveaway?"): a card and the entries of every amount
 *  in the Buy window, and on a Double Entry Day a bar on Home and Shop Packs with its own Buy button.
 *    staff (default)  only staff accounts get it.    on  everyone.    off  gone; the plain line stays. */
export const mewPushMode = (env: NodeJS.ProcessEnv = process.env): MewMode => mewMode({ SITE_MEW: env.SITE_MEW_PUSH } as unknown as NodeJS.ProcessEnv);

/** Staff preview marker on one device, set by /mew for staff only. It changes what that browser draws, nothing else. */
export const MEW_COOKIE = "cb_mew";
export const mewPreviewCookie = (cookie: string | null | undefined) => /(?:^|;\s*)cb_mew=1(?:;|$)/.test(cookie ?? "");

/** Copy between <!--mew:start--> and <!--mew:end--> (How It Works, Policies, Official Rules) shows from the
 *  opening time on, never before, and stays after the drawing. <!--mewoff:start-->…<!--mewoff:end--> is the wording it
 *  replaces. <!--mewwn:start-->…<!--mewwn:end--> is the Whatnot step's copy, inside or outside a mew block. */
const block = (name: string) => new RegExp(`<!--${name}:start-->[\\s\\S]*?<!--${name}:end-->`, "g");
const marks = (name: string) => new RegExp(`<!--${name}:(?:start|end)-->`, "g");
export const withMewWhatnotCopy = (html: string, on = mewWhatnotOn()) => html.replace(on ? marks("mewwn") : block("mewwn"), "");
export const withMewCopy = (html: string, on = mewPublic(), whatnot = mewWhatnotOn()) =>
  withMewWhatnotCopy(html, on && whatnot).replace(block(on ? "mewoff" : "mew"), "").replace(marks(on ? "mew" : "mewoff"), "");
