// New buyer offers (Trevor, Dec 23 2026: "a strategy of converting more new buyers, and making them repeat buyers"; card
// "Build both offers, staff preview first"). Switches, who gets them, the staff preview and the help copy blocks.
//
//   Two-Pack Offer    "Your First $10 Opens Two Packs": the first Cardbits purchase adds twoPackBits() more (300), so $10 plus
//                     the +20% First Top-Up Bonus plus the 500 sign-up Cardbits is 2,000. Paid in two-pack.server.ts.
//                     SITE_TWO_PACK_BITS sets another size (1300 = three packs); the site counts the packs itself.
//   Round Two Bonus   +1,000 Bonus Cardbits on a later top-up of $25 or more within 72 hours of the first one. Paid in
//                     round-two.server.ts. The Buy window also gets a $25 button for these accounts.
//   Round Two, past buyers   the same one-time bonus for accounts that bought once before it opened and never came back for a
//                     second top-up (Dec 24 2026: most of them still visit). SITE_ROUND_TWO_BACK is its switch and
//                     SITE_ROUND_TWO_BACK_FROM its start, with a time zone (2026-12-28T17:00:00-06:00). It runs ROUND_TWO_BACK_DAYS
//                     from there; without a start nobody gets it, staff included, and only the staff preview shows it.
//
// SITE_TWO_PACK_OFFER and SITE_ROUND_TWO (Railway), each on its own:
//   staff (default)  only staff and company accounts. Customers see nothing.
//   half             half of all accounts, picked by a hash of the account id, so an account always gets the same answer and
//                    the two offers split customers differently. Staff always have both.
//   on               everyone.
//   off              nobody, staff included.
//
// Two display changes for people who never bought use the same switch values (Trevor, Dec 23 2026: "Could it be a trust thing?"):
//   SITE_KEEP_CARD   the free Welcome Pack card: the top bar and the results lead with how to keep it (any top-up), with a plain
//                    date. The sell back itself doesn't change; its last 48 hours keep the "Will Be Bought Back @" bar.
//   SITE_HITS_FIRST  Mail Day Hits sits above the packs on the home page instead of above the footer. "on" includes signed-out
//                    visitors; "half" only signed-in accounts.
//
// The new-collector tour and the community (Trevor, Dec 23 2026: "maybe we should have a tutorial like in a game for new people";
// "maybe we're too harsh in what all is locked before a payment"), same switch values:
//   SITE_TOUR        the guided tour after the free Welcome Pack (tour.server.ts).
//   SITE_FREE_CHAT   chat messages, reactions and the Pull of the Week vote open once the free Welcome Pack is opened, with a
//                    longer wait between messages (unlock.server.ts communityLock). Everything that pays out stays locked.
//   SITE_MORE_DEMOS  Demo Openings on the home page and after the free Welcome Pack, for any pack (state account.moreDemos; a
//                    pack picker that opens the usual /demo pages). They spend zero Cardbits and award nothing, exactly like the ones on the pack pages.
//   SITE_HOUR_OFFER  +50% on a first top-up for one hour after "Not Now" on the tour's last step or an unpaid Buy window opened there (hour-offer.server.ts). Not set =
//                    whoever has the tour.
//   SITE_FIRST_HOUR  Double Cardbits (+100% on a first top-up, up to 5,000) for the hour after the free Welcome Pack is opened, in place of
//                    the +20% and of SITE_HOUR_OFFER's +50% (hour-offer.server.ts startFirstHour). Trevor, Dec 30 2026: a test on half
//                    of new accounts. SITE_FIRST_HOUR_FROM = when the half test started, with a time zone; only the results on
//                    /new-buyer-offers use it.
//   SITE_BUY_LOOP    the Buy window tells someone who never paid how many packs a first $10 usually opens (LOOP below; state
//                    account.firstTopup.loop). Dec 23 2026: 95% of them close the window without touching a payment button.
//   SITE_TOUR_TEN    the tour's last step opens on $10 instead of $25, and its button says what that turns into (tour.server.ts
//                    startCents). Dec 24 2026: 70 of the 106 people who tapped Top Up there closed the Buy window without trying to pay.
//   SITE_TOUR_PHOTOS the tour's card step opens on Ship It Home with three big-hit Mail Day photos and has a "Read Our Reviews" link
//                    (tour.server.ts TOUR_HITS). Dec 26 2026.
//   SITE_QUICK_BUY   the short Buy window for someone who never bought (state account.firstTopup.quick): Pay With Card from the first
//                    moment, the total and every way to pay in the first screen, bonus details and promo code one tap away. Dec 24 2026:
//                    half of the people who tapped Top Up on the tour closed the window before it showed a way to pay.
//   SITE_PAY_SHIP    ship by paying the carrier's live postage with a card, Apple Pay or Google Pay instead of 600 Cardbits
//                    (shipping/pay-ship.server.ts; state account.payShip).
//   SITE_WHATNOT_STEP  the Daily Giveaway's Whatnot step as one big "Join Whatnot, Get $25" button, with the username box after
//                    the tap, and the /whatnot-bonus claim form after the tap too (whatnot-step.server.ts). Dec 26 2026.
//   SITE_BANK_CHECK  no forced bank check (3D Secure) on card payments under $100 from someone who never bought or whose account is under
//                    a week old: Stripe asks for it when it sees risk or the bank wants it (core/guard.server.ts threeDSecureFor).
//                    $100 and up, and accounts under review, keep the forced check. Trevor, Dec 29 2026, card "Test on half of new
//                    buyers". Works best with Adaptive 3DS on in Stripe Radar.
//                    SITE_BANK_CHECK_FROM = when the half test started, with a time zone; only the results on /new-buyer-offers use it.
import { createHash } from "node:crypto";
import { isTestEmail } from "../core/test-accounts.server";

type Env = Record<string, string | undefined>;
export type OfferId = "two-pack" | "round-two" | "keep-card" | "hits-first" | "tour" | "free-chat" | "more-demos" | "hour" | "buy-loop" | "tour-ten" | "tour-photos" | "quick-buy" | "pay-ship" | "round-two-back" | "whatnot-step" | "bank-check" | "first-hour";
export type OfferMode = "off" | "staff" | "half" | "on";

export const TWO_PACK_DEFAULT = 300;
export function twoPackBits(env: Env = process.env) {
  const n = Number(env.SITE_TWO_PACK_BITS);
  return Number.isInteger(n) && n >= 100 && n <= 5000 ? n : TWO_PACK_DEFAULT;
}
export const ROUND_TWO = { bits: 1000, minDollars: 25, hours: 72 } as const;
export const ROUND_TWO_BACK_DAYS = 7;
/** A date in a Railway switch, or null. One without a time zone is refused: the server runs on UTC. */
function zonedDate(value: string | undefined) {
  const v = String(value ?? "").trim();
  const at = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(v) ? Date.parse(v) : NaN;
  return Number.isFinite(at) ? new Date(at) : null;
}
export const bankCheckFrom = (env: Env = process.env) => zonedDate(env.SITE_BANK_CHECK_FROM);
export const firstHourFrom = (env: Env = process.env) => zonedDate(env.SITE_FIRST_HOUR_FROM);
/** When Round Two is open to past one-time buyers, or null. A start without a time zone is refused: the server runs on UTC. */
export function roundTwoBackWindow(env: Env = process.env) {
  const at = zonedDate(env.SITE_ROUND_TWO_BACK_FROM);
  return at ? { startsAt: at, endsAt: new Date(at.getTime() + ROUND_TWO_BACK_DAYS * 86_400_000) } : null;
}

const SWITCH: Record<OfferId, string> = { "two-pack": "SITE_TWO_PACK_OFFER", "round-two": "SITE_ROUND_TWO", "keep-card": "SITE_KEEP_CARD", "hits-first": "SITE_HITS_FIRST", "tour": "SITE_TOUR", "free-chat": "SITE_FREE_CHAT", "more-demos": "SITE_MORE_DEMOS", "hour": "SITE_HOUR_OFFER", "buy-loop": "SITE_BUY_LOOP", "tour-ten": "SITE_TOUR_TEN", "tour-photos": "SITE_TOUR_PHOTOS", "quick-buy": "SITE_QUICK_BUY", "pay-ship": "SITE_PAY_SHIP", "round-two-back": "SITE_ROUND_TWO_BACK", "whatnot-step": "SITE_WHATNOT_STEP", "bank-check": "SITE_BANK_CHECK", "first-hour": "SITE_FIRST_HOUR" };

export function offerMode(offer: OfferId, env: Env = process.env): OfferMode {
  const v = String(env[SWITCH[offer]] ?? "").trim().toLowerCase();
  if (offer === "hour" && !v) return offerMode("tour", env);
  return v === "off" || v === "half" || v === "on" ? v : "staff";
}

/** Which half of the test an account is in. Fixed for good, so it can be worked out again for the results. */
export const inOfferHalf = (offer: OfferId, customerId: string) => createHash("sha256").update(`${offer}:${customerId}`).digest()[0] < 128;

/** The One-Hour Bonus is switched off for everyone, those in the middle of their hour included. */
export const hourOfferOff = (env: Env = process.env) => String(env.SITE_HOUR_OFFER ?? "").trim().toLowerCase() === "off";
/** The same for First-Hour Double Cardbits. */
export const firstHourOff = (env: Env = process.env) => String(env.SITE_FIRST_HOUR ?? "").trim().toLowerCase() === "off";

/** Whether this account gets the offer at all (each offer's own rules still apply). */
export function hasOffer(offer: OfferId, customer: { id: string; email: string } | null | undefined, env: Env = process.env) {
  if (offer === "hour" && !String(env.SITE_HOUR_OFFER ?? "").trim()) offer = "tour"; // the same half of the accounts too
  const mode = offerMode(offer, env);
  if (!customer || mode === "off") return false;
  if (mode === "on" || isTestEmail(customer.email, env as NodeJS.ProcessEnv)) return true;
  return mode === "half" && inOfferHalf(offer, customer.id);
}

/** "Half of New Collectors Open 10 or More Packs on Their First $10": measured Dec 23 2026 on the 262 people whose first top-up
 *  was $10, Dec 9 to 20 2026. Packs they paid for with Cardbits after it (sell backs and rewards included, free pack left out),
 *  until they topped up again or 7 days passed: median 10, 54% opened 10 or more. Measure it again before changing it; null
 *  takes the number out of the tour and the Buy window. */
export const LOOP: { cents: number; packs: number } | null = { cents: 1000, packs: 10 };

/** Staff preview on one device, set by /new-buyer-offers: that browser shows a brand-new account ("first", or "first3" for the
 *  three-pack size), one that just spent its first $10 ("second") or one that bought once weeks ago ("back"). It only changes what is drawn. Nothing is paid and no real purchase gets the offer. */
export const OFFER_COOKIE = "cb_offer";
/** The staff preview's sample collector sold one card back: this much of it waits for the first top-up. */
export const PREVIEW_SOLD_BITS = 120;
/** What finishing the tour adds to a first top-up (tour.server.ts). SITE_TOUR_REWARD changes it; 0 turns it off. */
export const TOUR_REWARD_BITS = 500; // Trevor, Dec 23 2026 7:30 PM CT: "Let’s change it to 500 cardbits"
export function tourReward(env: Env = process.env) {
  const n = Number(env.SITE_TOUR_REWARD ?? TOUR_REWARD_BITS);
  return Number.isInteger(n) && n > 0 && n <= 1000 ? n : 0;
}
export type OfferPreview = "first" | "first3" | "second" | "double" | "card" | "cardlast" | "tour" | "hour" | "firsthour" | "loop" | "visit" | "quick" | "back";
export function offerPreview(cookie: string | null | undefined): OfferPreview | null {
  const m = /(?:^|;\s*)cb_offer=(first3?|second|back|double|card(?:last)?|tour|loop|visit|quick|(?:first)?hour(?=\.\d))(?:\.\d{10})?(?:;|$)/.exec(cookie ?? "");
  return m ? (m[1] as OfferPreview) : null;
}
/** The staff preview of the One-Hour Bonus keeps its end in the cookie (cb_offer=hour.<unix seconds>, or firsthour.<unix seconds> for
 *  First-Hour Double Cardbits), so its clock never starts over. */
export function previewHourEnds(cookie: string | null | undefined, now = Date.now()) {
  const at = Number(/(?:^|;\s*)cb_offer=(?:first)?hour\.(\d{10})(?:;|$)/.exec(cookie ?? "")?.[1]) * 1000;
  return at > now && at < now + 61 * 60_000 ? new Date(at).toISOString() : null;
}

/** The short Buy window: always in its own preview, in the tour's once everyone has it. */
const quickPreview = (which: OfferPreview, env: Env) => (which === "quick" ? offerMode("quick-buy", env) !== "off" : offerMode("quick-buy", env) === "on");

/** The signed-in state as the preview shows it: a new account after its free Welcome Pack (500 sign-up Cardbits waiting), or
 *  one whose first $10 is spent, just now or weeks ago. Everything else on the account stays real. Only an offer that isn't switched off shows. */
export function previewOffers<T extends object>(account: T, which: OfferPreview, now = Date.now(), env: Env = process.env, ends?: string | null) {
  const back = which === "back", first = which !== "second" && !back, on = offerMode(first ? "two-pack" : back ? "round-two-back" : "round-two", env) !== "off";
  const base = { ...account, offerPreview: which === "double" ? "double" : first ? "first" : "second", bits: first ? 0 : 60, topupLock: null, passInvite: null, welcomeBuyback: null, milestoneBoost: null, buy25: back ? on : offerMode("round-two", env) !== "off" };
  // The free Welcome Pack card with 6 days left, or in its last 2 days, with the offers customers have today (no Two-Pack Offer).
  if (which === "card" || which === "cardlast")
    return { ...base, offerPreview: "card", roundTwo: null, firstPack: { status: "on_buy", capBits: 1200 }, firstTopup: { pct: 20, capBits: 0, lockedBits: 500, signupBits: 500, sellBackBits: 0 }, welcomeBuyback: { at: new Date(now + (which === "card" ? 144 : 36) * 3600_000).toISOString(), cards: 1, keep: true } };
  // The tour and the open chat: a new account right after its free pack, with the offers customers have today, so the Buy
  // window adds up to what the tour's last step says (tour.server.ts PREVIEW_HELD).
  if (which === "tour" || which === "hour" || which === "firsthour" || which === "quick")
    return { ...base, offerPreview: "tour", ...(offerMode("more-demos", env) !== "off" ? { moreDemos: true } : {}), roundTwo: null, topupLock: { sellBackBits: tourReward(env) + PREVIEW_SOLD_BITS }, firstPack: { status: "on_buy", capBits: 1200 }, firstTopup: { pct: 20, capBits: 0, lockedBits: 500 + tourReward(env) + PREVIEW_SOLD_BITS, signupBits: 500, sellBackBits: tourReward(env) + PREVIEW_SOLD_BITS, ...(quickPreview(which, env) ? { quick: true } : {}), ...(which === "hour" && ends ? { pct: 50, capBits: 2500, basePct: 20, boost: true, stacks: true, endsAt: ends } : {}), ...(which === "firsthour" && ends ? { pct: 100, capBits: 5000, basePct: 20, boost: true, endsAt: ends } : {}) }, ...((which === "hour" || which === "firsthour") && ends ? { buy25: true } : {}) };
  // A new account that hasn't opened its free pack (first-visit.ts). welcomePack.sample: the window saves nothing and lands on a Demo Opening.
  if (which === "visit") return { ...base, offerPreview: "visit", buy25: false, roundTwo: null, topupLock: { sellBackBits: 0 }, firstPack: { status: "on_buy", capBits: 1200 }, firstTopup: { pct: 20, capBits: 0, lockedBits: 500, signupBits: 500, sellBackBits: 0 }, welcomePack: { sample: true, needs: { email: true, sms: true } } };
  if (which === "loop") return { ...base, buy25: false, roundTwo: null, firstPack: { status: "on_buy", capBits: 1200 }, firstTopup: { pct: 20, capBits: 0, lockedBits: 500, signupBits: 500, sellBackBits: 0, ...(LOOP && offerMode("buy-loop", env) !== "off" ? { loop: LOOP } : {}) } };
  // Double Cardbits (first-double.server.ts): the 24-hour offer as an account that opened its free pack earlier sees it.
  if (which === "double") return { ...base, buy25: true, roundTwo: null, firstPack: { status: "on_buy", capBits: 1200 }, firstTopup: { pct: 100, capBits: 5000, basePct: 20, boost: true, endsAt: ends ?? new Date(now + 23.6 * 3600_000).toISOString(), lockedBits: 500, signupBits: 500, sellBackBits: 0 } };
  return first
    ? { ...base, roundTwo: null, firstPack: { status: "on_buy", capBits: 1200 }, firstTopup: { pct: 20, capBits: 0, lockedBits: 500, signupBits: 500, sellBackBits: 0, ...(on ? { twoPackBits: which === "first3" ? 1300 : twoPackBits(env) } : {}) } }
    : { ...base, firstPack: null, firstTopup: null, roundTwo: on ? { bits: ROUND_TWO.bits, minDollars: ROUND_TWO.minDollars, endsAt: new Date(now + ((back ? ROUND_TWO_BACK_DAYS * 24 : ROUND_TWO.hours) - 3) * 3600_000).toISOString() } : null };
}

/** How It Works and Policies copy between <!--two-pack:start--> and <!--two-pack:end--> (same for round-two, round-two-back and tour) shows once any
 *  customer can get the offer, never during the staff preview. The one for past buyers names its dates, so it also needs a start. */
export const offerCopyOn = (offer: OfferId, env: Env = process.env) => ["half", "on"].includes(offerMode(offer, env)) && (offer !== "round-two-back" || !!roundTwoBackWindow(env));
const ctDate = (d: Date) => `${d.toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }).replace(" at ", ", ").replace(":00", "")} CT`;
export function roundTwoBackDates(env: Env = process.env) {
  const w = roundTwoBackWindow(env);
  return w ? { from: ctDate(w.startsAt), to: ctDate(w.endsAt) } : null;
}
export function withOfferCopy(html: string, on: (offer: OfferId) => boolean = offerCopyOn) {
  for (const offer of ["two-pack", "round-two", "round-two-back", "tour", "hour", "first-hour", "pay-ship"] as const)
    html = on(offer) ? html.replace(new RegExp(`<!--${offer}:(?:start|end)-->`, "g"), "") : html.replace(new RegExp(`<!--${offer}:start-->[\\s\\S]*?<!--${offer}:end-->`, "g"), "");
  const packs = Math.floor((1700 + twoPackBits()) / 1000); // $10 + 20% + 500 sign-up Cardbits + this bonus, in 1,000-Cardbit packs
  const back = roundTwoBackDates();
  return html.replaceAll("[BACK_FROM]", back?.from ?? "").replaceAll("[BACK_TO]", back?.to ?? "").replaceAll("[TOUR_BITS]", tourReward().toLocaleString("en-US")).replaceAll("[OFFER_BITS]", twoPackBits().toLocaleString("en-US")).replaceAll("[OFFER_TOTAL]", (1700 + twoPackBits()).toLocaleString("en-US")).replaceAll("[OFFER_PACKS]", packWord(packs));
}
export const packWord = (n: number) => ["", "One", "Two", "Three", "Four", "Five"][n] ?? String(n);
