// Ask Latch "site facts": numbers and rules taken straight from the code that runs the site, so answers about
// levels, spins, Sparks, Pack Pass, limits and the Verified Shuffle match what the site actually does.
// Never includes card values, tier value cutoffs, EV or retail prices (internal only).
import { shareHitConfig } from "../engage/share-hit.server";
import { replayOn } from "../engage/replay.server";
import { SITE_GIVEAWAY_SHOP, rotatingFrom, shareEntriesFor, siteRates } from "../../giveaway/site-rates.server";
import { drawWindow } from "../../giveaway/rules";
import { firstShipOn } from "../promos/first-ship.server";
import { signupLockOn } from "../promos/promos.server";
import { spinLockOn, topupLockOn } from "../promos/unlock.server";
import { firstPackCap, firstPackOn } from "../promos/first-pack.server";
import { firstTopupConfig } from "../promos/first-topup.server";
import { CURRENT_TERMS, REFERRAL_TERMS, referralsOn } from "../engage/referrals.server";
import { milestonesOn } from "../promos/milestones.server";
import { welcomePackOn } from "../promos/welcome-pack.server";
import { ADVENT_CARD_MIN_DOORS, LEVELS, MEGA_MAIL_IN_ENTRIES, adventMax } from "../promos/holiday.server";
import { EMOTES, sourceLabel } from "../play/emotes";
import type { PrismaClient } from "@prisma/client";
import { ICONS, MAX_LEVEL, RANKS, SPINNER_TIERS, XP_RULES, xpForLevel } from "../../lib/cardbit-levels";
import { SPARK_RATE_PERCENT, SPARKS_PER_CARDBIT } from "../../lib/cardbit-sparks";
import { STREAK_CARD_BONUS } from "../../lib/cardbit-spinner";
import { SPIN_ACCOUNTS_PER_IP, SPIN_STREAK } from "../../lib/cardbit-spinner.server";
import { MISSIONS } from "../engage/missions.server";
import { PLAN } from "../play/plan-brand";
import { COOL_OFF_HOURS, EXCLUSION_MONTHS, RAISE_DELAY_MS } from "../play/limits.server";
import { SHUFFLE_HOW } from "../play/shuffle-copy";
import { TIERS, firstMonthBonus, firstMonthPct } from "../play/subscriptions.server";
import { MAX_PACKS_PER_ORDER, storeState } from "../store/store.server";
import { htmlToText } from "./knowledge.server";
import { TOPUP_BONUS_FROM_BITS, TOPUP_BONUS_RATE, TOPUP_MIN_BITS, TOPUP_PACKAGES, topupMaxBits } from "../core/ledger.server";
import { EXCLUDED_STATES } from "../region.server";
import { FOUNDING, FOUNDING_TOTAL } from "../waitlist/waitlist.server";
import { MAX_COPIES_PER_POOL } from "../core/restock.server";
import { MAX_ATTEMPTS, WHATNOT_BONUS_BITS, whatnotBonusOn } from "../promos/whatnot-bonus.server";
import { MAILDAY_BITS, MAILDAY_DAYS } from "../promos/mailday";
const HL = LEVELS.standard;

const STATE_LABEL: Record<string, string> = { HI: "Hawaii", ID: "Idaho", NV: "Nevada", UT: "Utah", WA: "Washington" };
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

const n = (v: number) => v.toLocaleString("en-US");
const hours = (h: number) => (h % 24 === 0 ? `${h / 24} day${h === 24 ? "" : "s"}` : `${h} hours`);
const months = (m: number) => (m % 12 === 0 ? `${m / 12} year${m === 12 ? "" : "s"}` : `${m} months`);

/** Stable facts (same text all deploy, so it sits in the cached prompt). */
export function siteFacts(plansOpen: boolean): string {
  const levelSteps = [2, 5, 10, 20, 30, 40, 50].map((l) => `Level ${l}: ${n(xpForLevel(l))} XP`).join("; ");
  const states = EXCLUDED_STATES.map((c) => STATE_LABEL[c] ?? c);
  const lines = [
    // These first sections come from the same constants checkout, the region check and the waitlist bonus use,
    // so a change there changes Ask Latch's answer in the same deploy (Dec 4 2026: answers had gone stale).
    "## Buying Cardbits (cardbit.com/cardbits)",
    `- 100 Cardbits = $1. Top-up packages: ${Object.entries(TOPUP_PACKAGES)
      .map(([bits, p]) => `$${n(p.cents / 100)} = ${n(Number(bits) + p.bonus)} Cardbits${p.bonus ? ` (${n(Number(bits))} + ${n(p.bonus)} bonus, ${Math.round((p.bonus / Number(bits)) * 100)}%)` : ""}`)
      .join("; ")}. Custom amounts: any whole-dollar amount from $${n(TOPUP_MIN_BITS / 100)} to $${n(topupMaxBits() / 100)} per purchase (type it in the Buy Cardbits window). Every purchase of $${n(TOPUP_BONUS_FROM_BITS / 100)} or more gets a ${Math.round(TOPUP_BONUS_RATE * 100)}% bonus (for example $1,000 = 105,000 Cardbits); under $${n(TOPUP_BONUS_FROM_BITS / 100)} has no bonus. Purchased Cardbits never expire and can't be cashed out; top-ups are final sale.`,
    "- How to buy: tap Buy Cardbits (or + Buy) in the header. Pick $10, $50, $100, $250, $500 or $1,000, or tap Other for any whole-dollar amount from $10 to $2,000. Apple Pay or Google Pay is one tap with nothing to type; the billing state is filled in from the connection (tap Change if it's wrong). Alabama asks once for a ZIP code for sales tax. The Apple Pay or Google Pay button only shows when that phone or browser can use it; Pay With Card (card, Cash App Pay or Link) is always there and opens by itself when there's no wallet. Tap Other for the keypad. Promo codes go in the Promo Code row; gift card codes are redeemed at cardbit.com/redeem.",
    "- Buy & Open: on a pack page, a signed-in member without enough Cardbits sees a button like \"Buy & Open · $10\". It opens the Buy Cardbits window with the whole-dollar amount that covers the pack ($10 minimum) already picked (on a first Cardbits purchase the +20% First Top-Up Bonus counts toward the pack, so $10 covers a 1,200-Cardbit pack); after the payment is confirmed the pack (or all the packs) opens by itself. Extra Cardbits stay in the balance. Only for purchases of 1,000 Cardbits or more: packs under 1,000 Cardbits are paid from the Cardbits balance only (the button just opens Buy Cardbits). With enough Cardbits, Buy Pack (on pack cards on the home page, Shop Packs and pack pages) buys and opens in one tap with no confirmation window; there's no Open Later / Rip Later option anymore.",
    ...(firstPackOn()
      ? [`- First Pack Guarantee: the first paid pack opened after a member's first credited Cardbits purchase is protected. If the current Sell Back offers for the cards it delivered add up to less than the pack price, the difference is added right away as bonus Cardbits, up to ${n(firstPackCap())}. One pack only (the first after that purchase, even if it covered its price), once per person; not after a refund or chargeback, not when another account with the same payment card or checkout device already got it. Free packs don't count. A staff pack reversal takes the bonus back. Policies: cardbit.com/policies#first-pack.`]
      : []),
    ...(firstTopupConfig().on
      ? [`- First Top-Up Bonus: a member who has never bought Cardbits gets +${firstTopupConfig().pct}% bonus Cardbits on their first Cardbits purchase (rounded down, ${firstTopupConfig().capBits ? `up to ${n(firstTopupConfig().capBits)}` : "no maximum"}; $10 = ${n(1000 + Math.min(firstTopupConfig().capBits || Infinity, Math.floor(10 * firstTopupConfig().pct)))})${firstTopupConfig().hours ? ` if they start the checkout within ${firstTopupConfig().hours} hours of their first pack opening (or of the start of the offer, if later); the countdown shows on pack results and in the Buy Cardbits window` : "; no deadline, it applies whenever they make their first purchase"}. Paid once per person when the purchase is confirmed; not when another account with the same card or checkout device already got it; gift cards don't count; a refund or chargeback takes it back. Policies: cardbit.com/policies#first-topup.`]
      : []),
    ...(referralsOn()
      ? [`- Invite Friends (Dec 7 2026): each member's invite link and code are on Rewards > Invite, and the code is on Share This Pull images. A new member who signs up with the link or enters the code (at sign-in, on Rewards > Invite, or in the checkout Promo Code box; within 7 days, before buying. Typed after their first purchase it is refused with that reason) and whose first Cardbits purchase is $${REFERRAL_TERMS[CURRENT_TERMS].minTopupBits / 100}+ gets an extra +${REFERRAL_TERMS[CURRENT_TERMS].friendPct}% of it (up to ${n(REFERRAL_TERMS[CURRENT_TERMS].friendCapBits)}) on top of the First Top-Up Bonus, added with that purchase; the inviter gets ${n(REFERRAL_TERMS[CURRENT_TERMS].inviterBits)} bonus Cardbits after a 14-day hold. Shared device, card or connection, refunds and chargebacks void it. Referrals from before Dec 8 2026 keep 500 each after a $10+ purchase.`]
      : []),
    ...(replayOn()
      ? ["- Rip Replays (Dec 12 2026): any pack a member has opened (not demo packs or staff-reversed ones) can be shared as a replay link. In Share This Pull (the Share button on the pack results, or on a saved opening in My Vault) tap Share Replay Link. Anyone with the link (cardbit.com/r/...) taps Watch the Rip and sees that opening play again in the normal opening player, then the pulls and an Open Your Own button. It only plays the cards that pack already gave: watching, watching again, skipping or refreshing never changes or adds a card, Cardbits, XP or Sparks. It shows the member's Live Pulls name (\"A Cardbit Collector\" if their profile is private), pack, date, cards and tiers, never card values. The link carries the member's invite code. Save Video makes a short 9:16 video of the rip with music on the member's own device (in browsers that support recording; otherwise share the link). On their own replay page a member sees its views and can tap Stop Sharing; sharing again turns the same link back on. A Shared Hit link opens the hit's replay."]
      : []),
    ...(shareHitConfig().on
      ? [(() => { const h = shareHitConfig(); return `- Shared Hit reward (Dec 12 2026): when a paid pack opening (not a free Welcome Pack or demo) delivers a Rare-or-better card worth ${n(h.minBits)}+ Cardbits, the Share button on the results lights up ("Share Your Hit"). Sharing it from Share This Pull earns ${n(h.bits)} Bonus Cardbits once per opening, ${h.mode === "tap" ? "when they tap Share Image, Save PNG or Copy Link" : "once someone else opens the hit's own link (cardbit.com/h/...) from a different device and internet connection; opening your own link doesn't count. On Instagram Stories add the link as a link sticker (Copy Link in the share window)"}. Within ${h.days} days of the opening, the bonus pays ${h.dailyCap === 1 ? "once per day (Central time); sharing more that day is fine but earns no bonus" : `up to ${h.dailyCap} per day`}, only after the member's first Cardbits purchase. A bell notice says when it's added. Latch can't see or add these rewards.`; })()]
      : []),
    ...(topupLockOn() || signupLockOn()
      ? [`- What the first top-up unlocks (Dec 6 2026): before a member's first confirmed Cardbits purchase (gift card purchases don't count; a paid Pack Pass month counts as that first purchase and releases everything below, including Locked Cardbits and sign-up Cardbits; staff accounts are unlocked), these wait for that purchase: ${signupLockOn() ? "Welcome Rewards Cardbits (200 for email news + 300 for text alerts; joining records them right away and they're added with the first purchase, on top of the First Top-Up Bonus; founders get their 1,000 then too); " : ""}${topupLockOn() ? `claiming one-time mission and badge rewards (missions, badges and Pokédex progress still count, so those rewards are ready to claim after topping up; Daily and Weekly Missions reset, so they stay claimable); Spark Shop card redemptions; bonus code redemptions (gift cards work any time); sending chat messages, emotes, reactions and friend messages (reading chat is open); and trades. Selling back before then adds part of each offer to the balance and holds the rest as Locked Cardbits (the confirm window shows both amounts); the first purchase adds all Locked Cardbits to the balance. ${spinLockOn() ? "Daily Spins, Daily Check-In and Advent doors also wait." : "Daily Spins, Daily Check-In and Advent doors stay open."} ` : ""}Always open with no purchase: the free Welcome Pack, the Daily Giveaway free entry and mail-in entry, opening packs and shipping. A slim bar at the top of the site and the Buy Cardbits window show the bonus and how many Cardbits the first top-up unlocks. Never describe Locked Cardbits as a percentage. Policies: cardbit.com/policies#first-topup-unlocks.`]
      : []),
    ...(welcomePackOn()
      ? [`- Welcome Pack: each new account can open one free pack. It's picked at random from the packs on sale and in stock (usually an everyday pack like Wildcard or Mystery, now and then a premium pack like Gold); there's no way to choose it. To spin, the member must join Cardbit email news and sign up a US mobile number for text alerts (the spin window asks for both; one number per account; they can unsubscribe any time after and keep the cards; the usual 200 + 300 Welcome Rewards Cardbits are recorded too and, while the Signup Lock is on, added with the first Cardbits purchase). It shows as a "Your Free Pack Is Waiting" banner on the Packs page after signing in; the banner's X hides it (and stops the spin window opening by itself), and the pack still waits in the account menu under "Free Pack" until claimed. The cards are the member's to keep, ship or sell back. Shipping rule (Dec 11 2026): until the account makes a Cardbits top-up (gift card purchases don't count) or pays a Pack Pass month, any shipment that includes a Welcome Pack card costs $6 / 600 Cardbits, and no free shipping applies to it (not the 30-card or 10,000-Cardbits value rule, Free First Shipment, Free Shipping Day or Pack Pass); the one exception is a Daily Giveaway prize card, which always ships free, even in a box with Welcome Pack cards (Official Rules B4); after that first top-up the usual shipping rules apply. One per person and one per browser or device, 18+, not in HI, ID, NV, UT or WA, and it can't be opened over a VPN or proxy. A quick automated bot check (Cloudflare) runs before the spin. Welcome Pack auto Sell Back (Dec 9 2026): if the account hasn't made a Cardbits top-up (gift card purchases don't count) or paid a Pack Pass month, Welcome Pack cards still in the vault are sold back automatically 7 days after the pack was opened, at that moment's Sell Back offer (Cardbits go to the balance; while the Top-Up Lock is on, part is held as Locked Cardbits until the first top-up). Signing in or visiting does NOT stop it; only a top-up or paid Pack Pass month keeps the cards (then they're like any other card). Cards requested for shipping are skipped. A reminder email and a bell notice ('Your Card Will Be Bought Back @ <date and time> CT') go out about 2 days before, the sell back never happens sooner than 2 days after that notice, and a bar at the top of the site shows the exact time while signed in. Welcome Packs opened before Dec 6, 2026 11 AM CT had 30 days, but since Dec 11, 2026 (Trevor) they also get 7 days: their reminder went out Dec 11-12 and they sell back no sooner than 2 days after it (from about Dec 13-14). Early Buyback (Dec 11 2026): accounts that never paid and had no visit, sign-in or pack opening for 3+ days may have Welcome Pack cards under 400 Cardbits ($4) bought back early at 100% of the Cardbit price (more than the normal offer), all credited to the balance at once with no Locked Cardbits, plus a bell notice "We Bought Back Your Card at 100%" (no email or text). Paid cards are never affected. It doesn't use up the First Pack Guarantee. Policies: cardbit.com/policies#welcome-pack.`]
      : []),
    "",
    "## Where Cardbit is available",
    `- Cardbit is for people 18 and older in the United States. Buying Cardbits, packs and singles, shipping and trades are available in every state and DC except ${list(states)} (the Excluded States). Anyone can browse from anywhere. Shipping is to U.S. addresses only, never to the Excluded States. If someone asks why a state is excluded, say the Terms list it as an Excluded State and support can answer more; don't guess a reason.`,
    ...(firstShipOn()
      ? ["- Free First Shipment (Dec 6 2026): once an account has spent $25 or more on Cardbits purchases and Pack Pass payments combined (pre-tax, any time, including before Dec 6; gift card purchases, bonus/promo Cardbits and refunded or charged-back payments don't count), one shipment ships free. It's used automatically on the first shipment that would otherwise cost the $6 / 600 Cardbits fee (never on one that already ships free at 30+ cards or 10,000+ Cardbits of card value), before any Pack Pass free shipment. One per account; canceling that shipment restores it. The Ship Together page and My Vault show how much more to spend. Policies: cardbit.com/policies#shipping-policy."]
      : []),
    ...(milestonesOn()
      ? ["- Collector Milestones (Dec 6 2026): one-time rewards for money paid (top-ups + Pack Pass, never free play): Bonus Cardbits, Top-Up Boost, Free Shipments, Collector Rings, from $25 then every $50; claim on Rewards → Collector Milestones. Full schedule: cardbit.com/policies#milestones.", "- Rewards → Community (Dec 6 2026): weekly Community Goals (Sparks for everyone who opened a paid pack that week), Pull of the Week vote (last week's paid pulls worth 5,000+ Cardbits, one per collector, up to 8; vote on Rewards → Community or from the card pinned in chat; winner wears a ring for a week), and Champion/Podium/Top 10 rings for last week's Leaderboard Top 10 (looks only; prizes unchanged). Details: cardbit.com/policies#community."]
      : []),
    "",
    "## Founding Collector bonus (people who joined the waitlist before launch)",
    `- Up to ${n(FOUNDING_TOTAL)} promotional Cardbits plus a Founding Collector badge: ${n(FOUNDING.email)} for the waitlist email and ${n(FOUNDING.sms)} for a U.S. mobile number given on the waitlist with the text-alert box ticked. The phone part does NOT need a text confirmation or a YES reply (changed December 3, 2026).`,
    "- Both parts are added together after the first top-up of any amount (confirmed by the payment processor) on a Cardbit account that uses the same email as the waitlist. Nothing is added before a top-up. Signup rewards already received count toward the total. One bonus per person, email and phone number. Missing bonus after a top-up: email support.",
    "",
    "## Mystery Boxes (Holiday Mystery Box, Dec 2026)",
    "- The Holiday Mystery Box costs 5,000 Cardbits and holds ONE item: a graded slab (e.g. PSA 10), a sealed product or a single card. Its page shows the chance of each kind and the tier odds; it opens with a gift-box animation and plays only the stored result. It is a Holiday Edition sold until the end of December 25 (Central), and only while it appears on the Packs page; if it isn't listed, it isn't on sale yet or has ended. Slabs and sealed go to My Vault and can be shipped or sold back like cards (Sell Back offer shown at the time). Sealed product never counts toward the Pokédex. It is never given as a free Welcome Pack.",
    "- The Grail Pack (limited, Dec 11-25 2026, when it appears on the Packs page) costs 6,500 Cardbits and holds ONE high-value English or Japanese single in any condition. It replaced the Chase Pack, which ended Dec 11 2026; the cards left in the Chase Pack moved into the Grail Pack in a published restock, along with new big chase cards. It stops selling at the end of Dec 25 CT (or sooner if its pool runs out). Like every pack, the pack page shows every card, the tier odds from the packs left and the Top Chase.",
    "- The Slab Pack (when it appears on the Packs page) costs 3,500 Cardbits and holds ONE graded slab (PSA, CGC, BGS, SGC or TAG). It opens like any pack, then the slab spins in 3D (a rendered video of that exact slab, or an animation from its photos); the spin is only a picture of the stored result. The pack page shows the tier odds from the packs left. Slabs go to My Vault and can be shipped (insured over $250, adult signature over $750) or sold back at the offer shown at the time. It is never given as a free Welcome Pack.",
    "- The Booster Mystery Box (when it appears on the Packs page) costs 3,750 Cardbits ($37.50) and holds FIVE different real sealed booster packs (never two of the same product in one box, and never more than 3 Japanese packs in one box). The packs stay factory sealed: Cardbit never opens or searches them, and the cards inside are NOT part of the odds; tiers and values are for the sealed pack itself. Its page shows tier odds two ways from the boxes left: Each Pack (odds for each of the 5 packs, adds up to 100%) and Per Box (chance of at least one pack of that tier in a box). It opens with a box animation (five packs rise out) and plays only the stored result. Packs go to My Vault: keep, ship (open them yourself at home) or sell back at the offer shown at the time. Sealed packs never count toward the Pokédex. It is never given as a free Welcome Pack.",
    "- Shipping: shipments worth more than $250 are insured with the carrier; more than $750 need an adult signature. Slabs and sealed ship in a slab mailer or padded box. Packing (Trevor, Dec 8 2026): every single card ships in a clear sleeve and a top loader, and the cards in each shipment are wrapped in a team bag, on every order.",
    "",
    "## Pack pools",
    `- A pack's pool holds at most ${MAX_COPIES_PER_POOL} copies of any one card (printing); sealed-only Mystery Boxes (like the Booster Mystery Box) have no such limit except that a box pool holds at most 2 copies of any product worth more than 5,000 Cardbits ($50) at a time. A multi-card pack never has two copies of the same printing. Pools are restocked over time; each restock is published as a new pool version on the Verified Shuffle page. Every few days a Fresh Shuffle may swap unpulled cards between packs (and bring in Card Shop cards) for a fresh mix; it is published the same way, as a pool version marked Fresh Shuffle, and never changes cards already pulled.`,
    `- Timed Mythic (Dec 13 2026 to Dec 14 2026 6 AM CT): Umbreon VMAX (Alternate Art Secret) 215/203 is in the Grail Pack from 6 PM CT Sunday Dec 13 to 6 AM CT Monday Dec 14, with a countdown beside it. While it's in, Umbreon ex 161/131 and a few other Grail cards sit out of the pool; they return when the timer ends or the VMAX is pulled. The odds shown always include it.`,
    `- Double Mythic in the Booster Mystery Box (same 12 hours, 6 PM CT Dec 13 to 6 AM CT Dec 14, during the box's Pack Sale): a sealed Gym Heroes Booster Pack [Unlimited Edition] joins the box as a second Mythic next to the Fossil Booster Pack. While it's in, about 60 Legendary, Epic and Rare packs (including one Roaring Skies and one Celestial Storm, worth 1,000 to 10,395 Cardbits each) sit out until 6 AM CT or until Gym Heroes is pulled, then return. Every product still has copies in. With the box 5% off, its average pack value is about 2.5% lower than usual for those 12 hours. The odds shown always include it.`,
    `- Grail Escape (nightly event, 9 PM CT when it's running): one big Card Shop single (the biggest that pack can take that night, usually above its top chase) "escapes" and is added on top of one pack's pool for one hour (the pack rotates through Bit, Wildcard, Mystery, Japanese and Collector). It's published as a pool version marked Grail Escape; the pack tile and page show the card, a countdown and its current chance, and the odds include it. Anyone who opens that pack in the hour can pull it; if someone does, everyone sees who caught it. If nobody does, it's removed in a pool version marked Grail Escape Ended and goes back to the Card Shop. The Grail Pack in the animation is only a theme: the card doesn't come from the Grail Pack's pool. Free Welcome Packs can't draw it.`,
    "",
    "## Levels and XP (cardbit.com/rewards)",
    `- XP comes from paid pack openings: ${XP_RULES.perCardbitsSpent * 100} XP per 100 Cardbits spent ($1 = 100 Cardbits). A daily check-in gives ${XP_RULES.dailyCheckIn} XP. Free spins and free openings don't earn pack XP. Cardbits from sell-backs count the same as any others when spent on packs. On November 30, 2026 pack XP was halved and the XP needed for each level was raised (doubled through Level 30, less above it); everyone's existing XP was doubled at the same time, so no one lost a level.`,
    "- Rewards → Earn XP (cardbit.com/rewards#xp) lists every XP source with live amounts and progress; send people there.",
    "- XP has no cash value and never turns into Cardbits.",
    `- Levels go from 1 to ${MAX_LEVEL}. Total XP needed: ${levelSteps}.`,
    `- Every level got about 5x easier on Dec 6 2026 (Level 2 at 10 XP, Ember Spin at Level 5 = 80 XP, Frost Spin at Level 10 = 420 XP, Gold Rush Spin at Level 20 = 2,540, Dragon Spin at Level 30 = 8,480, Prism Spin at Level 40 = 20,400, Level 50 = 42,400; nobody lost a level). Pack results, pack pages and the Rewards level card show the next unlock ("Level 5 Unlocks Ember Spin · 45 XP Away").`,
    `- Ranks shown beside the level: ${RANKS.map((r) => `${r.name} (Level ${r.minLevel})`).join(", ")}.`,
    `- BitBot icons (the characters are called BitBots; the set is "Latch & the BitBots", formerly "Latch & Friends"): ${ICONS.filter((i) => !i.mission && !i.pass).map((i) => `${i.name} (Level ${i.minLevel})`).join(", ")}, plus Baublebit, a holiday ornament BitBot unlocked only by filling the Holiday Tree (Dec 2026 event). Since Dec 12 2026 there are also 12 mission BitBots, each unlocked by claiming one harder mission on the Rewards page: ${ICONS.filter((i) => i.mission && i.how).map((i) => `${i.name} (${i.how})`).join(", ")}. Mission BitBots are permanent once the mission is claimed. Three Pack Pass BitBots are usable only while subscribed: ${ICONS.filter((i) => i.pass).map((i) => `${i.name} (${i.how})`).join(", ")}; if the plan ends, the icon switches back to initials until the member renews and picks it again. Members can also pick a color for their initials instead. There are 38 BitBots: 22 by level (six to pick at Level 1, then a new one every 5 levels up to Latch Mythic at Level 50), Baublebit, 12 mission BitBots and 3 Pack Pass BitBots. Each member picks an idle animation for their BitBot on the Rewards page: Aura (floats while its element orbits it; the default), Playful (looks around, giggles and winks), Hyped (jumps, then shades on) or Still. Idle animations are free and cosmetic, and play everywhere the icon shows (header, chat, Live Pulls, Leaderboard, friends, profile). Emotes play when the owner reacts.`,
    "",
    "## Emotes (reactions, since December 1, 2026)",
    `- BitBots page (cardbit.com/bitbots): every BitBot in one collection book grouped as Level, Mission and Pack Pass BitBots, the member's collected count, how to get each one with their progress, a Closest to Unlocking row, and Equip + idle animation for owned BitBots. A finished mission BitBot can be claimed there too. Link it when someone asks how to get a BitBot.`,
    `- Getting to the BitBots page (Dec 12 2026): on a computer, click the level badge at the top right to open the Rewards menu (Daily Rewards, Daily Giveaway, Rewards Profile, My BitBots); on a phone, tap the Rewards button at the bottom. My BitBots is also in the account menu and the footer. The Pokédex on both phones and computers has Entries, Collections and Badges buttons that show one part at a time.`,
    `- Rewards > Customize Your Look > Icon tab (since Dec 12 2026) shows only the BitBots the member owns, for a quick switch, plus Initials Color and Holiday Look. Locked BitBots, how to unlock them and idle animations are on the BitBots page (See All BitBots button).`,
    `- Emotes are animated reactions performed by the member's icon BitBot (Latch for initials). Use them in chat (the Emotes button next to the message box), to react to a chat message or a big pull in chat, and on the pack results screen ("React"), where the reaction then shows on those pulls in Live Pulls. Demo Openings play the emote but don't post it.`,
    `- Unlocks: ${EMOTES.map((e) => `${e.name} (${sourceLabel(e)})`).join(", ")}. ${PLAN.name} Pro and Ultimate unlock every emote except Legendary right away; Legendary is Ultimate only. A Spark Shop emote is bought in the Emote Tray (Rewards page, Emotes tab) and is kept for good. Missions are on the Rewards page.`,
    "- Staff Announcements in chat (Dec 9 2026): the Cardbit team can pin an announcement at the top of the Everyone and/or Pass chat room for a set time (it also shows in the chat with an Announcement tag, and pops up once next to the closed Chat button). Hide puts it away in that browser; a new announcement shows again. Only staff can post them.",
    "- Chat profile card (Dec 13 2026): tapping a collector's picture or name in chat opens a small card with View Profile (public profiles only), Ask to Trade (friends, or collectors with a public profile; trading with non-friends needs both collectors to have topped up) and Add Friend (Message if already friends). Staff, Latch and announcements have no card.",
    "- Big pulls in chat (Dec 13 2026): Epic, Legendary and Mythic pulls post in the Everyone room with a card picture; tapping the picture opens the card full size with Find It on the Trade Market. Never values, and never who pulled it (chat pulls stay anonymous).",
    "- Emotes are cosmetic: they never change odds, prices, XP, Sparks, spins, giveaway entries or the Leaderboard. They follow the chat rules and limits.",
    "",
    "## Daily Spins (cardbit.com/rewards)",
    `- Every spin you've unlocked is free once per Cardbit day. Spins unlock by level: ${SPINNER_TIERS.map((t) => `${t.name} (Level ${t.minLevel})`).join(", ")}. Leveling up adds more free spins each day; higher spins have better prizes.`,
    "- Prizes can be a real card from that spin's own prize pool, Sparks, or XP; some Sparks and XP prizes are a range (like 25 to 50 Sparks). The exact odds for each spin are shown on the Rewards page under What You Can Win; send people there rather than quoting numbers.",
    `- Check-in streak: each day in a row adds ${STREAK_CARD_BONUS.perDay * 100}% to the chance of a card prize, up to ${STREAK_CARD_BONUS.maxDays} days (+${Math.round(STREAK_CARD_BONUS.perDay * STREAK_CARD_BONUS.maxDays * 100)}%). Missing a day resets it. The streak bonus applies ONLY to Daily Spins: it never changes pack odds, pack pulls, the Spark Shop or any other prize.`,
    `- Online spins: up to ${SPIN_ACCOUNTS_PER_IP} accounts can spin from one internet connection (IP address) per Cardbit day, and spins are blocked over a VPN, proxy or Tor (turn it off and try again). Shared Wi-Fi with more accounts: spin the next day or use mail-in. Mail-In spins aren't affected.`,
    `- Spin Streak (since December 4, 2026): spinning on back-to-back Cardbit days (any one spin counts, Mail-In too) adds bonus Sparks with the first spin of the day: ${SPIN_STREAK.map((b) => `${b.sparks} on day ${b.day}`).join(" and ")}, repeating every 7 days while the streak lasts. A day without a spin ends it. It's separate from the check-in streak and never changes spin odds.`,
    "- No purchase necessary; the Official Rules describe the free mail-in method.",
    "",
    "## Missions, Achievements and Badges (cardbit.com/rewards, since December 4, 2026)",
    `- The Rewards page has three buttons: Missions (things you do: packs, pulls, streaks, levels, vault, shop, community, following Cardbit), Achievements (Pokédex goals: milestones, the 9 regions and themed collections) and Badges (the full Badge Case). There are ${MISSIONS.length} in all, each with its own badge.`,
    "- Each pays its XP once, plus a few Sparks only when it takes paid activity or a confirmed payment. Free ones (username, icon, friends, trades, chat, reactions, Discord, following Cardbit, Daily Spins, Want List, Spark Shop) pay XP and a badge only. Follow and Join missions can't be checked, so opening the link completes them. Tap Claim when a goal is done; claiming twice never pays twice.",
    "- Daily and Weekly Missions sit at the top of Missions: Daily resets at midnight Central, Weekly runs Monday to Sunday Central. Daily: Check In (5 XP), Spin Once (5 XP), Open a Pack (10 XP + 25 Sparks), Daily Sweep for all three (25 Sparks), Cheer a Hit (emote on Epic/Legendary hits of 3 different collectors; 10 XP + 10 Sparks). Weekly: 10 paid packs (50 XP + 150 Sparks), check in on 5 days (25 XP), 3 new Pokédex entries (25 XP + 100 Sparks), sell back 5 cards (20 XP + 50 Sparks), Talk Shop (chat on 4 days; 3+ words, no repeats; 15 XP + 50 Sparks). Each is claimed once per day or week; no badges. Demo Openings never count.",
    "",
    "## Weekly Leaderboard (cardbit.com/leaderboard)",
    "- Every Cardbit spent on packs is 1 point. The top 10 each week win Cardbits. The week runs Monday 12:00 AM to Sunday 11:59 PM Central. Free spins and free openings don't count; refunded openings are removed. Prizes are added to winners' balances after the week is reviewed.",
    "",
    "## Card condition grades (each pack page has a Condition Guide dropdown in its pool area)",
    "- Near Mint (NM): looks fresh from the pack; at most a tiny edge or corner nick or a light scratch seen up close. Every card shows a condition tag on its picture: NM, LP, MP, HP or DMG.",
    "- Lightly Played (LP): light wear such as small border or corner whitening, light scuffs or scratches; no creases, bends or water damage.",
    "- Moderately Played (MP): clear wear across the card, possibly a small crease. Heavily Played (HP): heavy wear, creases or scuffing, still in one piece. Damaged (DMG): a tear, bend, water damage, writing or a missing piece.",
    "- A card's Cardbit value and sell-back offer use the price for its condition. Which grades each pack takes is listed under Live packs below.",
    "",
    "## Card pages (Nov 30 2026)",
    "- Tapping any card in a pack's pool, on Chase or in Other Printings opens its card page: picture (Show Back flips it), tier, rarity, language and printing, its Card Shop price in Cardbits (the same price it sells for in the Singles shop), the Cardbits sell-back offer for each condition, card details (set, number, rarity, printing, language, conditions, copies available) and Where to Find It: every pack that holds it with its tier, conditions, copies left and live pull odds per pack, plus a Card Shop single if one is listed. Save to Want List is there too.",
    "- Pool cards are outlined in their tier's color.",
    "- One-card pack pages (not Booster) show a slim Top Chase bar: the highest Card Shop price card still in the pool, its multiple of the pack price (\"6.2x Pack Value\" = card Cardbits divided by pack price). It shows only the chase card, its Cardbits and the multiplier (no odds line).",
    "- On pack pages, pool cards are listed from the highest Cardbits down. Each card shows its Card Shop price in Cardbits with its Sell Back offer under it. Per-card pull odds are on the full pool page and card pages; the pack page shows tier odds. A pack's Recent Pulls box shows Recent Hits (Rare and up) with a Show All Pulls button. The number of packs left is shown only once fewer than 100 remain (\"Only N Left\").",
    "",
    "## Sparks and the Spark Shop",
    `- When a paid pack's pulled sell-back value is below the Cardbits paid, you earn Sparks equal to ${SPARK_RATE_PERCENT}% of the difference. Daily Spins can also give Sparks.`,
    "- Sparks have no cash value, can't be transferred, and are spent only in the Spark Shop.",
    `- The Spark Shop is at cardbit.com/sparks (also the Sparks balance in the header). Each card has its own price: about ${n(SPARKS_PER_CARDBIT * 100)} Sparks for every $1 of the card's Cardbit price (${SPARKS_PER_CARDBIT} Sparks per Cardbit), so a 200-Cardbit card costs ${n(200 * SPARKS_PER_CARDBIT)} Sparks. Prices follow card prices and are shown before you confirm.`,
    "- A Spark Shop card goes to My Vault and can be kept, shipped or sold back like any other card. A redemption is final (Sparks aren't returned). Stock is limited and changes as staff restock it.",
    "",
    "## Buying several packs at once (pack pages, signed in)",
    `- Each pack page has a Quantity picker: 3x, 5x and 10x buttons plus a -/+ stepper, up to ${MAX_PACKS_PER_ORDER} packs of that pack per purchase (fewer if fewer packs are left). The total in Cardbits shows above the Buy button.`,
    "- A multi-pack purchase is all or nothing: if the pool can't fill every pack or the balance is short, nothing is bought and no Cardbits are spent. Each pack is still its own purchase with its own cards and Verified Shuffle record. Spend limits, cool-offs and self-exclusion apply to the whole total.",
    "- One tap buys them and rips them back to back (no confirmation window, no Rip Later). Back to back shows Pack 1 of N, then Next Pack (2 of N) on each result, and Skip All jumps to one summary of every pull with a Sell button per card and Sell All. Packs saved sealed earlier stay in My Packs, which has Open All N Packs Back to Back for two or more.",
    "- Skipping, going back or refreshing only replays stored results; nothing is drawn or charged again. Demo Openings are always one free pack, drawn from the pack's live pool by the same rules and chances as a paid opening (no card twice, same per-pack limits like the Booster Mystery Box's 3 Japanese packs), but nothing is reserved or awarded.",
    "",
    "## Selling cards back and My Vault (cardbit.com/vault, signed in)",
    "- Right after a paid opening, the results screen has a Sell button under each card (and Sell All when there are two or more). Demo Openings award no card, so there's nothing to sell.",
    "- My Vault shows 10 cards per page with filters (Pack, Set, Condition, Language) and a Sort menu. Each held card has a Sell Back button and a checkbox; Sell Selected sells the ticked cards and Sell All sells every held card matching the current filters (up to 100 at a time).",
    "- Sell Back Bonus: a time-limited offer (collectors holding a covered card get a \"You Have a Special Offer\" bell notification that opens My Vault) where cards worth up to a stated number of Cardbits sell back for a higher share of their Card Shop price, up to 120% (normally 90%). An offer can be limited to cards certain packs need (e.g. Booster, Wildcard and Bit), and above 100% only cards already in the vault when the offer started qualify (cards bought, pulled or traded for during it don't). My Vault marks qualifying cards with + Bonus and has a Select Bonus Cards button; the confirm window shows the bonus line. The bonus is bonus Cardbits, doesn't stack with Ultimate's +3% (the higher offer wins), doesn't apply to automatic Welcome Pack sell-backs, and covers singles only (never sealed packs or slabs).",
    "- Pack Sales (since Dec 13 2026): staff can put one pack on sale for a set time at a percent off, sometimes with Double XP on that pack only. The pack shows the sale price with the normal price crossed out and a countdown, the site bar shows the deal, and the normal price returns automatically when it ends. Odds, pool and tiers don't change. Cards and sealed packs pulled from a pack bought at a sale price sell back at the normal offer only: no Sell Back Bonus and no Ultimate +3%. The first one: Booster Mystery Box 5% off (3,563 instead of 3,750 Cardbits) + 2x XP on the box, 6 PM CT Dec 13 to 6 AM CT Dec 14.",
    "- Every sale shows the exact Cardbits and needs a confirmation. If an offer changes before confirming, the new offer is shown to confirm again. A multi-card sale is all or nothing. Cards in a shipment request can't be sold back. Accepted sell-backs are final and paid in Cardbits only.",
    "- The Vault Portfolio panel (value and history chart) is below the vault cards.",
    "- No storage fees, ever. Cards can stay in My Vault as long as the member likes. Inactivity rule (Trevor, Dec 6 2026): after 12 months with no activity (signing in, using the site signed in, opening a pack, or any purchase, shipment, Sell Back, reward or Pack Pass payment), held cards are automatically sold back at that day's Sell Back offer and the Cardbits go to the balance (they never expire). Reminder emails go out 60 days, 30 days and 7 days before; any activity restarts the 12 months. Locked cards aren't sold back while locked. Free Welcome Pack cards have a shorter window.",
    "",
    "## Binders and Trade Matches (cardbit.com/friends?tab=binders and ?tab=matches, signed in with a username; also the + Binder button on My Vault cards)",
    "- Up to 12 binders of up to 180 cards (pages of 9 pockets) from the member's own vault cards. Each has a name, cover color and card order. A card sits in one binder at a time and stays in the vault; selling it back, shipping or trading it takes it out of the binder.",
    "- Showcase binders show off cards on the collector profile. Open To Trades binders also match their cards with other collectors' Want Lists. Binders never show card values. Only binders set to Show on My Profile can be seen; a private profile limits them to friends.",
    "- Matches tab: collectors whose Open To Trades binders hold cards from your Want List, and collectors (with an Open To Trades binder) who want cards you hold. Two-way matches first. A bell notice arrives when a Want List card goes into someone's Open To Trades binder. Collectors only see which of their cards you want, never your whole Want List; turn it off with Show My Want List in Trade Matches.",
    "- Search Trade Binders (top of the Matches tab) finds a card (name, set or number) in anyone's Open To Trades binders on profiles you can see. Each Chase card page has an Up For Trade list of collectors with that exact printing in an Open To Trades binder.",
    "- Trades are cards for cards. Friends can trade any vault cards. Open trades (Dec 13 2026): once BOTH collectors have made a purchase (a credited top-up or paid Pack Pass month), they can trade without being friends, but only for cards in the other collector's Open To Trades binders on a public profile. Offer a Trade opens the trade builder with the cards picked. Unpaid collectors can search but need their first top-up to trade with non-friends.",
    "- Trade Market (cardbit.com/trade, Dec 13 2026): every card in a public Open To Trades binder, with the collector's name, icon and level, and a Collectors tab. Search (card, set, number or collector), filters (tier, language, condition, set), My Want List, Can Trade Now, sorts (Newest, Tier, Name, Set & Number). Tap a card for Trade for This Card (opens the trade builder), Add Friend, or their profile. Anyone can browse, even signed out (public profiles only). Never values; cards for cards only. My Vault has a Show Off or Trade Your Cards row linking My Binders and the Trade Market.",
    "- Trading rules update (Dec 13 2026): there is no trade hold any more (cards can be traded as soon as they are in the vault). Every trade, friends included, needs both collectors to have made a purchase (credited Cardbits top-up or paid Pack Pass month). Trade screens and the Trade Market never show tiers; Trade Market cards show Cardbit's current Sell Back offer as a guide, the same number as the trade window.",
    "- Trade extras (Dec 13 2026): Looking For tab in the Trade Market (cardbit.com/trade?tab=wanted): post up to 6 Want List cards + a short note (3 open posts, 5 per day, each up 14 days); collectors holding a match in a public Open To Trades binder get a bell notice and can Offer Your Card. Want List trade alerts: bell + email (at most one email per 12 hours) when a Want List card goes into an Open To Trades binder; remove the card from the Want List to stop. Counter: the collector who receives an offer can counter (the original closes as Countered). Messages: a private 1:1 trade chat on each offer while it's open and 7 days after; chat rules apply (no payments, contact details or meetups), filtered and reportable. Fair Trade Check: About Even / You Give (Get) a Bit More / Lopsided, based on Cardbit sell-back offers, a guide only.",
    "- Ask to Trade (Dec 13 2026): tapping a card in Live Pulls or Biggest Hits Today opens a Pulled Card sheet (card, tier, pack, who pulled it if their profile is public). If it is still in the owner's vault, Ask to Trade sends the owner an anonymous bell notice (never says who asked) and adds the card to the asker's Want List, so they get a Trade Market alert if it goes into an Open To Trades binder. Sold-back cards say they are back with Cardbit; shipped cards say they have left Cardbit. Up to 15 asks a day, one per card. If it is already in an Open To Trades binder the sheet links to the Trade Market instead.",
    "- All Cards (Dec 13 2026): the normal Chase search also shows every English or Japanese card in Cardbit's catalog that Cardbit doesn't have yet, grayed out with a No Listings tag, below the cards in packs or the Card Shop. Every Chase card has a Save button that adds it to the Want List (catalog-only cards up to 500). Saving doesn't mean Cardbit will stock it; alerts still fire if it shows up.",
    "- Navigation (Dec 13 2026): the phone bottom bar's Cards tab (was Card Shop) and the desktop header's Cards link open a menu: My Vault, Card Shop, Chase (Want List + big cards in packs) and Trade Market.",
    "- Add to Binder: the binder button on each card in My Vault, or Add to Binder on pack results (adds the whole pull). Tap a binder to add (moves a card from another binder) or make a new binder there.",
    "- Share Binder (on a profile binder or the binder editor): a link to that binder plus a picture of its first page (Share, Copy Link, Save Image). No values. The link opens only for people who can see the profile. Sharing or saving counts as the once-a-day share reward.",
    "- Binder missions (XP + badge, no Sparks): Binder Starter (9 cards in binders), Binder Curator (54), Open For Trades (a card in an Open To Trades binder shown on the profile), Wish Granted (a completed trade that brought in a Want List card).",
    "",
    "## Limits and Breaks (cardbit.com/account/limits, signed in)",
    "- Anyone signed in can set daily, weekly or monthly limits on top-ups ($1 to $10,000) and on spending (100 to 1,000,000 Cardbits).",
    `- Lowering a limit works right away. Raising or removing one takes effect after ${RAISE_DELAY_MS / 3_600_000} hours.`,
    `- Cool-off breaks: ${COOL_OFF_HOURS.map(hours).join(", ")}. Self-exclusion: ${EXCLUSION_MONTHS.map(months).join(", ")}. Neither can be shortened or canceled once started.`,
    "- During a break, top-ups, pack and single purchases, Daily Spins, Spark Shop redemptions and subscriptions are paused. The Vault, shipping and sell-backs stay available. To also close the account, email support.",
    "- Free, confidential help: call or text 1-800-GAMBLER (1-800-426-2537).",
    "",
    "## Delete Account (cardbit.com/account/delete, signed in; also My Account › Delete Account, on the site and in the iPhone app)",
    "- Permanent. Type DELETE to confirm. Unused Cardbits are forfeited. Cards still in My Vault are given up (returned to stock) unless shipped or sold back first; the customer ticks a box to confirm. Not available while a shipment is being packed. A Pack Pass stops renewing. Name, email, phone and chat messages are erased; order and payment records are kept as the law requires.",
    "",
    "## Redeem a Code (cardbit.com/redeem, signed in; also My Account › Redeem a Code)",
    "- Single-use codes, such as Poke-Collect Black Friday codes (PCBF-XXXXXXXX, emailed by Poke-Collect to customers with one order of $200+ in products after discounts, not counting shipping or tax, placed Nov 27-30, 2026 Central Time), add free promotional Cardbits. PCBF codes add 1,000 Cardbits and must be redeemed by January 25, 2027 at 11:59 PM CT.",
    "- Each code works once, and each account can redeem one code per promotion. A code must be redeemed by the expiry date shown on the redeem page. Codes and redeemed Cardbits have no cash value and can't be transferred; redeemed Cardbits don't expire once in the balance.",
    "- The email link cardbit.com/redeem?code=... fills in the code; signed-out visitors sign in or create an account first and come right back. Lost or not-working codes: email Support@cardbit.com (Cardbit can't look up Poke-Collect orders).",
    "",
    "## Cardbits Gift Cards (cardbit.com/gift-cards, signed in to buy)",
    "- Buy a gift card for someone else: any whole dollar amount from $10 to $500 (100 Cardbits per $1, no bonus, no promo codes). Pick one of four designs (Winter Wonder, Gift Box, Celebrate, Gold Foil), the recipient's email (or 'Send It to Me Instead' to print or hand over), a From name, an optional message and the day it's emailed (today, or up to 60 days ahead at about 9 AM Central). Pay right on the page; the buyer gets a receipt.",
    "- The buyer gets no Cardbits. The same rules as a top-up apply to the buyer: 18+, eligible state, no VPN, Top-Up Limits and breaks, and Alabama sales tax. A payment flagged for review holds the card until staff check it, usually within a day.",
    "- The recipient redeems the code (GIFT-XXXX-XXXX-XXXX) at cardbit.com/redeem with a free Cardbit account (18+, U.S.). The Cardbits are paid Cardbits, show as Gift Card in the history, and never expire. Gift cards never expire, have no fees, are final sale and have no cash value.",
    "- The buyer sees each card's status and code under My Gift Cards on cardbit.com/gift-cards and can fix a wrong email there (the card is sent again) until it's redeemed. Anyone with the code can redeem it, so keep it private. Lost codes or other problems: email Support@cardbit.com.",
    "- You still can't move Cardbits from your own balance to another account; a gift card is a new purchase.",
    "",
    "## Gift Packs (the gift button next to each friend on cardbit.com/friends, which opens cardbit.com/gift-packs)",
    "- A signed-in collector spends their own Cardbits on any pack on sale for a friend. They pick the pack, who it's for (A Cardbit Friend, Email It to Them, or I'll Text or Share It), a From name and an optional message. The pack's price comes out of their balance right away (shown as a Gift Pack in history). Sending needs 18+, an eligible state, and the account's first Cardbits purchase. Up to 10 unopened gifts at a time; you can't open your own.",
    "- Sent to a Cardbit friend: it goes straight to that friend's account (a notice in their bell and an email to their account) and only their account can open it. Otherwise the sender gets a private link (cardbit.com/gift/...) to copy, share or text, and Cardbit emails it once for Email It to Them. Anyone with that link can open it, so keep it private.",
    "- The friend opens the link, signs in or makes a free account (18+, U.S., not in an excluded state) and opens the pack. Cards are drawn from the live pool at that moment, same odds as any opening, and go to the friend's My Vault. Each gift opens once. If the sender has an invite code, the friend is signed up as their invite when eligible.",
    "- If the pack sold out or ended first, the friend picks another pack on sale for the same price or less; the difference goes back to the sender. The sender can cancel an unopened gift any time on cardbit.com/gift-packs, and unopened gifts end after 30 days; either way the full price returns to the sender's balance.",
    "- Gift Packs aren't gift cards: no cash value, the friend can't turn them into Cardbits. Problems: email Support@cardbit.com.",
    "",
    ...(whatnotBonusOn()
      ? [
          "## Whatnot Welcome Bonus (cardbit.com/whatnot-bonus, signed in; also a Rewards mission and the Partners page)",
          `- ${n(WHATNOT_BONUS_BITS)} promotional Bonus Cardbits for collectors new to Whatnot who: 1) sign up for Whatnot with Poke-Collect's invite link (whatnot.com/invite/pokecollectcards, which gives new Whatnot buyers $25 of Whatnot credit), 2) buy anything from Poke-Collect's Whatnot Shop (its Buy It Now listings on Whatnot) with that credit, then 3) enter their Whatnot username and that order number on cardbit.com/whatnot-bonus.`,
          "- The Whatnot Shop and invite are Poke-Collect's. Cardbit doesn't sell or stream on Whatnot and isn't affiliated with Whatnot. Purchases from other Whatnot sellers don't count. Whatnot credit can't be spent on Cardbit.",
          `- Cardbit staff check each claim by hand against Poke-Collect's Whatnot sales, usually within 2 business days, then approve it (the Cardbits are added and a notice appears) or deny it with a reason. A denied claim can be fixed and sent again, up to ${MAX_ATTEMPTS} tries in total. Latch can't see or speed up claims; for questions, email Support@cardbit.com.`,
          `- One bonus per person, Cardbit account, Whatnot account and order. 18+, U.S. only, not available in ${list(EXCLUDED_STATES.map((c) => STATE_LABEL[c] ?? c))}. The order must be one 10-digit Whatnot order number placed on or after December 4, 2026. Established Whatnot accounts (for example ones with a following) and accounts Whatnot has removed don't qualify. Canceled or refunded orders don't qualify, and the bonus can be taken back if the order is canceled or refunded later. The Cardbits are promotional: no cash value, no transfers, and they don't expire once in the balance. Completing it also earns the Whatnot Welcome badge on Rewards.`,
          "",
        ]
      : []),
    "## Mail Day Reward (cardbit.com/mailday; printed on the card in every shipment)",
    `- When a Cardbit shipment arrives, the customer can send one photo showing cards from that shipment and get ${n(MAILDAY_BITS)} promotional Bonus Cardbits, once per shipment, for shipments delivered in the last ${MAILDAY_DAYS} days.`,
    "- How to send it: email the photo to Support@cardbit.com from the email on their Cardbit account (subject Mail Day Photo), or post it on Instagram or Facebook tagging @cardbitshop and message Cardbit their Cardbit username. Including the packing slip in the photo helps.",
    "- Shared photos appear on the Shipped Hits page (cardbit.com/hits) with the collector's Cardbit username, newest first.",
    "- Staff match the photo to a delivered shipment by hand and add the Cardbits, usually within 2 business days. Latch can't see or speed up Mail Day rewards. Sending a photo lets Cardbit share it on its website and social media with the customer's username. The reward is for the photo only and never tied to a review. Bonus Cardbits have no cash value.",
    "",
    // Daily Giveaway (rotating prizes + entry rates, Trevor Dec 8 2026). Rates come from app/giveaway/site-rates.server.ts.
    "## Daily Giveaway (Giveaway button / home banner; Official Rules Part B)",
    `- One winner is drawn every day at 8 PM Central. From the ${rotatingFrom()} drawing the prize changes every day: usually a real card (it goes straight to the winner's My Vault and ships free, even with other cards in the same shipment), sometimes Cardbits; with nothing set it's 10,000 Cardbits. Upcoming prizes are listed in the Prize Schedule at cardbit.com/official-rules#prize-schedule. Never quote a card's dollar value outside the Official Rules.`,
    `- Entries for today's drawing: 1 free daily entry (email news + text alerts on, Whatnot visit once), share once a day ${shareEntriesFor(SITE_GIVEAWAY_SHOP, drawWindow(new Date()).day, 100)}, Facebook 50, Instagram 50 and joining the Cardbit Discord 100 (limited-time double entries through the December 31, 2026 drawing, then 50), each once per account, and buying Cardbits is the biggest way in: ${siteRates(drawWindow(new Date()).day).paidPer100} entries per 100 purchased Cardbits, i.e. per $1, so the $10 minimum top-up earns ${siteRates(drawWindow(new Date()).day).paidPer100 * 10} entries (bonus Cardbits, prizes and buybacks earn none). No purchase necessary: one mail-in postcard per Entry Period is worth ${siteRates(drawWindow(new Date()).day).mailIn} entries (Official Rules B3).`,
    "- A winner can't win the Daily Giveaway again for 30 days. Winners get a bell notice and an email.",
    "",
    // Holiday events (Trevor, Dec 4 2026). Amounts come from app/site/promos/holiday.server.ts (Standard level).
    "## Holiday Event, Dec 7-25 2026 (cardbit.com/holiday; footer Rewards > Holiday Event)",
    `- Holiday Advent Calendar: signed in, open one door a day Dec 7-25 (doors open 12:00 AM and lock 11:59 PM Central). Each door's reward is fixed and shown on the door: Mon/Wed/Fri ${n(HL.weekdayBits)} Bonus Cardbits; Tue/Thu ${n(HL.tueThu.sparks)} Sparks + ${n(HL.tueThu.xp)} XP; Sat/Sun Big Doors ${n(HL.weekend.bits)} Bonus Cardbits + ${n(HL.weekend.sparks)} Sparks; Dec 24 ${n(HL.eve.bits)} Bonus Cardbits. Plus one Bonus Door that can be opened on any one day Dec 7-13 (it is an extra door, not a make-up for Dec 1-6; the calendar starts Dec 7): ${n(HL.catchUp.sparks)} Sparks + ${n(HL.catchUp.xp)} XP. A door not opened on its day locks for good; staff can't reopen it.`,
    `- Door 25 (Dec 25): a real card worth $${HL.card.minBits / 100}-$${HL.card.maxBits / 100} goes to My Vault for anyone who opened at least ${ADVENT_CARD_MIN_DOORS} doors Dec 7-24 (the Bonus Door counts as one) AND has bought Cardbits (a credited top-up, not a gift card, or a paid Pack Pass month) by the time they open Door 25 (rule added Dec 10 2026), or who sent an "Holiday Advent Calendar" mail-in postcard received by Dec 23. Which card is random. Without 10 doors, without a Cardbits purchase (and no postcard), or if the card pool runs out, Door 25 gives ${n(HL.card.fallbackBits)} Bonus Cardbits. Limit 3 accounts per internet connection per door; cool-off and self-exclusion pause doors. Most a collector can earn: ${n(adventMax("standard").bits)} Bonus Cardbits, ${n(adventMax("standard").sparks)} Sparks, ${n(adventMax("standard").xp)} XP and a card.`,
    "- 12 Days of Cardbit (Dec 14-25): one deal a day, shown on cardbit.com/holiday and the site bar: Dec 14 Free Shipping Day (one free ship request per collector, only for accounts that have bought Cardbits with a top-up or paid Pack Pass month; free-only accounts pay the normal fee), Dec 15 Double XP, Dec 16 Double Sparks, Dec 17 Spark Shop 20% Off, Dec 18 5% Bonus Cardbits back on paid packs (max 500 per person), Dec 19 Triple XP, Dec 20 +25 Sparks per Daily Spin and Double Sparks, Dec 21 5% back on Booster Packs (max 500), Dec 22 +10 Mega Giveaway entries per paid pack, Dec 23 Double XP + Double Sparks, Dec 24 +25 Mega entries per paid pack until 8 PM CT, Dec 25 5% back on all paid packs (max 1,000). Deals run 12:00 AM-11:59 PM Central and never change pack odds, prices, top-up bonuses or Sell Back offers. Bonus Cardbits back are taken back if a pack is reversed.",
    `- Christmas Eve Mega Giveaway: join once on cardbit.com/holiday (state + 18+). Entries Dec 7 - Dec 24 7:59 PM CT: 10 per Advent door (20 on Dec 24), 1 per 100 purchased Cardbits topped up (bonus Cardbits never count), the Dec 22/Dec 24 deals, and free mail-in postcards marked "Mega Giveaway" worth ${MEGA_MAIL_IN_ENTRIES} entry each (one per day received, Dec 7-22). Drawing Dec 24 at 8 PM CT: 1st place ${n(HL.mega[0])} Cardbits, 10 runners-up ${n(HL.mega[1])} each. Staff can't win. Official Rules Parts E and F (cardbit.com/official-rules#mega).`,
    "",
    "## Verified Shuffle (cardbit.com/verified-shuffle)",
    htmlToText(SHUFFLE_HOW),
    "- Every pack page has a Provably Fair badge (under the pack name) that opens cardbit.com/verified-shuffle?pack=<pack>: that pack's draw rule, current published pool version, the SHA-256 fingerprint of every card ID in it, a Card List link, a Check the Hash button that recomputes the fingerprint in the browser, how many paid openings carry a Verified Shuffle record, and (signed in) the customer's own openings of that pack.",
  ];
  if (plansOpen) {
    lines.push(
      "",
      `## ${PLAN.name} monthly plans (cardbit.com${PLAN.path})`,
      ...TIERS.map(
        (t) =>
          `- ${t.name}: $${(t.cents / 100).toFixed(2)}/month. Each paid month adds ${n(t.monthlyBits)} Cardbits + ${n(t.bonusBits)} bonus Cardbits, +${t.xpBonusPct}% XP from packs and +${t.sparksBonusPct}% Sparks.`,
      ),
      `- Cosmetic perks: every plan puts a ${PLAN.name} portrait frame (Plus, Pro or Ultimate) around the member's icon and opens the members' chat room. Pro and Ultimate unlock every everyday emote right away; Ultimate also gets the Legendary emote. Emotes are reactions (see Emotes below), never the icon.`,
      `- Icon Rings (Dec 5 2026): Rewards → Customize → Ring picks the ring around a collector's icon (chat, Live Pulls, Leaderboard, profile). 8 still rings are free for everyone (Cobalt, Apricot, Latch Cyan, Mint, Rose, Violet, Duo, Pixel). Animated rings come with ${PLAN.name}: Plus gets Pulse, Orbit and Aurora; Pro adds Prism, Circuit and Ember; Ultimate adds Nova and Galaxy. Members can also pick their plan's frame. "Default" shows the plan frame (or nothing), and "No Ring" removes every ring and frame. A ring the plan no longer covers is kept and comes back on renewal; meanwhile the default shows. Looks only.`,
      `- Opening style (Pro and Ultimate, Rewards page "My Opening Style"): a card sleeve (Neon, Holo, Midnight, Pro Circuit; Gold Legendary is Ultimate only) covers each card until it prints, and a reveal effect in a BitBot's element (default: the member's icon) plays behind the card. Only in the member's own openings; looks only, never changes what is pulled.`,
      `- Other perks: Pro ships one Ship Together shipment free each calendar month (Central time); Ultimate ships two free each calendar month. Ultimate gets +3% Cardbits on all buyback offers (not on cards from a pack bought at a sale price) (never above the card's price); never quote a buyback percentage. Members on any plan get the teal ${PLAN.name} Discord role: link Discord at My Account > Discord (/account/discord), then in the Cardbit Discord open the server menu (tap the server name), choose Linked Roles, tap the role (Pack Pass or their level role), connect Cardbit and tap Finish. Roles update hourly, or right away with Update My Roles on /account/discord. Perks never add spins, entries, points or better odds.`,
      ...(firstMonthPct() > 0 ? [`- First paid month bonus (Dec 6 2026): an account's first paid ${PLAN.name} month adds +${firstMonthPct()}% of that plan's monthly Cardbits as bonus Cardbits (${TIERS.map((t) => `${t.name} +${n(firstMonthBonus(t))}`).join(", ")}), once per account; taken back if that payment is refunded or charged back. A paid month also counts as the first top-up (unlocks everything held). The First Top-Up Bonus on a later first Cardbits purchase still applies.`] : []),
      `- ${PLAN.name} never adds Daily Spins, giveaway entries or leaderboard points. Cancel any time; perks last until the paid month ends. A break (cool-off or self-exclusion) stops renewal.`,
    );
  } else {
    lines.push("", `## ${PLAN.name}`, `- Monthly plans called ${PLAN.name} are coming soon. Don't give prices or perks yet; say they're coming soon.`);
  }
  return lines.join("\n");
}

// ---- Live packs ---------------------------------------------------------------------------------

type PackFacts = { at: number; text: string };
let packCache: PackFacts | null = null;
let packCacheLite: PackFacts | null = null;
const PACK_TTL_MS = 5 * 60_000;
const TOP_TIERS = ["Mythic", "Legendary", "Epic"];

const CT = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT";
const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

/**
 * What the pack pages show right now: price, cards per pack, conditions, limited end time, packs left, tier
 * chances (the same numbers the pack page shows) and top-tier card names. `full` = false (coming-soon page)
 * keeps only what the shelf will show at opening: names, prices, cards per pack, conditions, end times.
 */
export async function packFacts(db: PrismaClient, now = Date.now(), full = true): Promise<string> {
  const cached = full ? packCache : packCacheLite;
  if (cached && now - cached.at < PACK_TTL_MS) return cached.text;
  let text = "";
  try {
    const { packs } = await storeState(db, null);
    text = packs
      .map((p) => {
        const tierChance = Object.entries(p.tierChance ?? {}).filter(([tier, x]) => tier !== "Unassigned" && x > 0);
        const top = p.cards
          .filter((c) => c.tier && TOP_TIERS.includes(c.tier))
          .map((c) => `${c.name}${c.set ? ` (${c.set})` : ""} [${c.tier}]`)
          .filter((v, i, a) => a.indexOf(v) === i)
          .slice(0, 12);
        return [
          `- ${p.title}: ${n(p.priceBits)} Cardbits ($${(p.priceBits / 100).toFixed(2)}), ${p.cardsPerPack} card${p.cardsPerPack === 1 ? "" : "s"} per pack${full ? `, ${p.remaining > 0 ? `${n(p.remaining)} packs left` : "sold out until the next restock"}` : ""}.`,
          p.limited ? `  Limited-time pack: sold only until ${CT(p.limited.until)}, then it leaves the shelf.` : "",
          p.conditions == null
            ? "  Card condition: may include played cards (Near Mint down to Damaged). Each card's condition shows on the reveal and in My Vault; its value and sell-back offer use that condition's price."
            : p.conditions.length > 1
              ? `  Card condition: ${p.conditions.slice(0, -1).join(", ")} or ${p.conditions[p.conditions.length - 1]}. The pack page's Condition Guide dropdown explains each grade.`
              : `  Card condition: ${p.conditions[0] ?? "Near Mint"} only.`,
          full && tierChance.length
            ? p.cardsPerPack > 1 && Object.keys(p.tierPerCard ?? {}).length
              ? `  Tier odds for each of the ${p.cardsPerPack} cards right now (as shown on the pack page; they add up to 100%): ${Object.entries(p.tierPerCard ?? {}).filter(([tier, x]) => tier !== "Unassigned" && x > 0).map(([tier, x]) => `${tier} ${pct(x)}`).join(", ")}. Chance of at least one Rare or better card in a pack: ${pct(p.hitChance ?? 0)}. Chance of at least one card of each tier: ${tierChance.map(([tier, x]) => `${tier} ${pct(x)}`).join(", ")}.`
              : `  Chance of at least one card of each tier in one pack right now (as shown on the pack page): ${tierChance.map(([tier, x]) => `${tier} ${pct(x)}`).join(", ")}.`
            : "",
          full && top.length ? `  Top cards in the pool now: ${top.join("; ")}.` : "",
        ]
          .filter(Boolean)
          .join("\n");
      })
      .join("\n");
  } catch (e) {
    console.warn("[help] pack facts failed", (e as Error).message);
  }
  if (full) packCache = { at: now, text };
  else packCacheLite = { at: now, text };
  return text;
}

export const resetPackFacts = () => {
  packCache = null;
  packCacheLite = null;
};
