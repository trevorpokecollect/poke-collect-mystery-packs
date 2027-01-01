// One-time wiring for the standalone site. Imported by entry.server; no-op unless CARDBIT_SITE=on.
import { ledgerFeePayer } from "./core/fees.server";
import { registerSiteShipping } from "./shipping/wire.server";
import { sqlCopyStore } from "./shipping/sql-copy-store";

if (process.env.CARDBIT_SITE === "on") registerSiteShipping({ copies: sqlCopyStore(), fees: ledgerFeePayer });

// Shippo tracking (Dec 5 2026): adds the Live track_updated webhook if it's missing, then re-reads tracking for
// open shipments hourly as a safety net. SITE_TRACKING_SYNC=off stops it.
import { startTrackingClock } from "./shipping/tracking-sync.server";
import { siteShippingDeps } from "./shipping/wire.server";
import dbForTracking from "../db.server";
startTrackingClock(dbForTracking, () => siteShippingDeps(process.env, "shippo"));
// Pay to Ship (Dec 23 2026): every 5 minutes, finish any paid postage whose shipment or refund didn't go through at once.
import { startPostageSweep } from "./shipping/pay-ship.server";
import { siteStripe, siteStripeConfig } from "./payments/stripe-site.server";
startPostageSweep(dbForTracking, () => siteShippingDeps(), () => { const c = siteStripeConfig(); return c ? siteStripe(c) : null; });

// Hourly automatic buyback restock (verified restocks). Production only; SITE_AUTO_RESTOCK=off disables it.
import db from "../db.server";
import { startAutoRestockClock } from "./core/restock.server";
startAutoRestockClock(db);

// Nightly Cardbits balance check (read-only; emails staff on a mismatch). SITE_LEDGER_CHECK=off disables it.
import { startLedgerCheckClock } from "./core/ledger-check.server";
startLedgerCheckClock(db);
import { startPromiseCheckClock } from "./core/promise-check.server";
startPromiseCheckClock(db);

// Klaviyo marketing sync (consent + flow events) every 5 minutes. Off unless KLAVIYO_PRIVATE_KEY is set; KLAVIYO_SYNC=off stops it.
import { startKlaviyoClock } from "./marketing/klaviyo.server";
startKlaviyoClock(db);

// Daily sales tax nexus check (read-only; emails staff when a state reaches 70/90/100% of its threshold). SITE_NEXUS_ALERTS=off disables it.
import { startNexusClock } from "./core/nexus.server";
startNexusClock(db);

// Discord community: hourly rank-role sync (Linked Roles) and the opt-in live pulls feed every 2 minutes.
// Each is off until its keys are set; SITE_DISCORD_ROLES=off / SITE_DISCORD_PULLS=off disable them.
import { startDiscordClocks } from "./community/discord.server";
startDiscordClocks(db);

// Pre-launch features (Trevor, Nov 30 2026): Want List restock alerts every 10 minutes (SITE_WANT_ALERTS=off disables)
// and referral payouts hourly (SITE_REFERRALS=off disables).
import { mailerFromEnv } from "./email/mailer.server";
import { startWantAlertClock } from "./engage/wants.server";
startWantAlertClock(() => ({ db, mailer: mailerFromEnv(), env: process.env }));
import { startReferralClock } from "./engage/referrals.server";
import { startLeaderboardPrizeClock } from "./engage/leaderboard-prizes.server";
startReferralClock(() => ({ db, mailer: mailerFromEnv(), env: process.env }));
startLeaderboardPrizeClock(() => ({ db, mailer: mailerFromEnv(), env: process.env }));

// Money watch + pool safety check alerts (Trevor, Dec 16 2026): every 10 min, emails staff when a pack is over its range,
// positive-loop, paying out >150% in the last hour, or a pool write was refused/overridden. SITE_MONEY_WATCH=off stops it.
import { startMoneyWatchClock } from "./core/money-watch.server";
startMoneyWatchClock(() => ({ db, mailer: mailerFromEnv(), env: process.env }));

// Welcome Pack cards on accounts that never topped up (Trevor, Dec 5 + Dec 9 2026): hourly, reminder 2 days before, then the free cards are
// sold back automatically 7 days after the claim unless the account tops up (Dec 9 2026). SITE_WELCOME_EXPIRY=off stops it.
import { startWelcomeExpiryClock } from "./promos/welcome-expiry.server";
startWelcomeExpiryClock(() => ({ db, mailer: mailerFromEnv(), env: process.env }));

// Early Buyback (Trevor, Dec 11 2026): one pass per SITE_EARLY_BUYBACK run id buys back free Welcome Pack cards under $4
// at 100% from accounts that never paid and were inactive 3+ days, with a bell notice only. Unset or "off" = nothing.
import { startEarlyBuyback } from "./promos/early-buyback.server";
startEarlyBuyback(db);

// Grail Escape (Dec 11 2026) was retired Dec 21 2026 (Trevor): its nightly clock no longer starts.
import { startSpotlightClock } from "./engage/spotlight.server";
startSpotlightClock(db);

// Christmas Eve Golden Ticket + Sealed Pack Drop (Dec 24 2026): locks prizes, releases leftovers. SITE_XMAS_EVE unset = off.
import { startXmasEveClock } from "./promos/christmas-eve.server";
startXmasEveClock(db);
// New Year's Eve Party Poppers (Dec 31 2026): holds the prizes, the midnight Free Pack, releases leftovers. SITE_NYE unset = off.
import { startPartyClock } from "./promos/party-poppers.server";
startPartyClock(db);

// Pack lineup changes at a set time (Dec 26 and 28 2026: Collector and Grail back, Wildcard out). SITE_LINEUP=on; else nothing.
import { startLineupClock } from "./core/lineup.server";
startLineupClock(db);

// List packs (Dec 23 2026): the rules pick each pack's card list and keep it fresh. SITE_LIST_PACKS unset = nothing.
import { startPickListClock } from "./core/pick-list.server";
startPickListClock(db);

// Madness Box (Trevor, Dec 27 2026): on sale every Monday, midnight to midnight CT. SITE_MADNESS unset = off sale.
import { startMadnessClock } from "./core/madness.server";
startMadnessClock(db);

// Friday Five (Trevor, Dec 30 2026): on sale every Friday, noon to midnight CT. SITE_FRIDAY unset = off sale.
import { startFridayClock } from "./core/friday.server";
startFridayClock(db);

// Headline giveaway prize hold (Trevor, Dec 23 2026: the green Mew): keeps it out of the Card Shop and every pack.
// SITE_PRIZE_HOLD=off returns it to Drafts.
import { startPrizeHoldClock } from "./promos/prize-hold.server";
startPrizeHoldClock(db);
// The green Mew's drawing (Fri Jan 29 2027, 8 PM CT). Does nothing before then or while SITE_MEW isn't "on".
import { startMewClock } from "./promos/mew.server";
startMewClock(db);

// Founding Collector bonuses due to accounts that already topped up (Dec 3 2026: waitlist phones earn the
// text bonus without confirming). Every 10 minutes; SITE_FOUNDING_BACKFILL=off disables it.
import { startFoundingBackfillClock } from "./waitlist/waitlist.server";
startFoundingBackfillClock(db);

// Cardbit Tips (Trevor, Dec 4 2026): Latch posts a short feature tip in the Everyone chat room about once an hour
// (never two in a row; one copy posts, under an advisory lock). SITE_CHAT_TIPS=off disables; SITE_CHAT_TIPS_MINUTES sets the gap.
import { startChatTipsClock } from "./play/chat-tips.server";
startChatTipsClock(db);

// Latch welcomes new collectors (Trevor, Dec 7 2026): names picked since the last welcome are greeted together in the
// Everyone room, at most every SITE_CHAT_WELCOME_MINUTES (default 2). SITE_CHAT_WELCOME=off disables it.
import { startChatWelcomeClock } from "./play/chat-welcome.server";
startChatWelcomeClock(db);

// Cardbits Gift Cards (Trevor, Dec 4 2026): emails scheduled gift cards on their day and retries failed sends every
// 5 minutes (SITE_GIFT_DELIVERY=off stops it). Paid-now cards are emailed right when the payment settles.
import { startGiftCardClock } from "./promos/gift-cards.server";
import { giftCardMailer } from "./payments/receipts.server";
startGiftCardClock(db, () => giftCardMailer());
// Gift Packs (Trevor, Dec 12 2026): every 10 minutes, unopened gifts past 30 days go back to their senders and failed
// gift emails are retried (SITE_GIFT_PACKS_CLOCK=off stops it).
import { startPackGiftClock } from "./promos/pack-gifts.server";
import { packGiftMailer } from "./promos/pack-gift-mail.server";
import { siteOrigin as packGiftOrigin } from "./core/auth.server";
startPackGiftClock(db, packGiftOrigin, () => packGiftMailer());
// Slab 360° videos (Trevor, Dec 8 2026): listed slabs are queued for the PC render worker every 2 minutes, and a slab
// is marked ready for packs once its video lands. SITE_SLAB_AUTO_RENDER=off stops it.
import { startSlabRenderClock } from "./slabs/renders.server";
startSlabRenderClock(db);
// Slab Invasion (Dec 14 2026): slabs into the event's packs while it runs, back to Drafts when it ends. SITE_SLAB_INVASION=off stops it.
import { startSlabInvasionClock } from "./engage/slab-invasion.server";
startSlabInvasionClock(db);
// Trustpilot invitation 3 days after a delivery (Dec 28 2026): hourly. Off unless SITE_REVIEW_INVITES is staff or on and
// TRUSTPILOT_AFS_EMAIL is set.
import { startReviewInviteClock } from "./engage/review-invite.server";
startReviewInviteClock(() => ({ db, mailer: mailerFromEnv(), env: process.env }));
// Permanent slabs (Trevor, Dec 21 2026): a set number of Epic-or-better slabs always in the regular packs, topped up every
// 10 minutes. SITE_PERMANENT_SLABS="grail=13,gold=10,..." turns it on ("dry:" in front only logs the plan); unset = off.
import { startPermanentSlabsClock } from "./engage/permanent-slabs.server";
startPermanentSlabsClock(db);
// Seasonal theme (Dec 5 2026): keeps the staff Winter Theme switch fresh in every copy (re-read every 30 s).
import { loadSeasonMode, watchSeason } from "./core/season.server";
if (process.env.CARDBIT_SITE === "on") {
  watchSeason(db);
  loadSeasonMode(db).catch(() => {});
}
