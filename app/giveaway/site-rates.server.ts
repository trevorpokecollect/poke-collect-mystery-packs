// cardbit.com Daily Giveaway entry rates (Official Rules B2/B3). Trevor, Dec 8 2026: favor Cardbits spending.
// From the rotating-prize start drawing (SITE_GIVEAWAY_PRIZES_FROM, default the Dec 9 2026 drawing (Trevor, Dec 8 2026: "start tomorrow"), whose Entry
// Period opens 8 PM CT Dec 8) paid entries double to 10 per 100 Cardbits, the daily share bonus drops to 25 and a
// Mail-In postcard is worth 100 entries (the same as a 1,000 Cardbits top-up). Earlier Entry Periods keep the old rates.
export const SITE_GIVEAWAY_SHOP = "cardbit-site";

export const rotatingFrom = (env: NodeJS.ProcessEnv = process.env) =>
  /^\d{4}-\d{2}-\d{2}$/.test(env.SITE_GIVEAWAY_PRIZES_FROM ?? "") ? env.SITE_GIVEAWAY_PRIZES_FROM! : "2026-12-09";

export const SITE_RATES = {
  before: { paidPer100: 5, shareMax: 100, mailIn: 250 },
  after: { paidPer100: 10, shareMax: 25, mailIn: 100 },
} as const;

/** The rates for the Entry Period whose drawing is `day` (YYYY-MM-DD). */
export const siteRates = (day: string) => (day >= rotatingFrom() ? SITE_RATES.after : SITE_RATES.before);

/** Join Our Discord (Trevor, Dec 11 2026): limited-time double entries, 100 instead of 50, through the
 *  Dec 31 2026 drawing's Entry Period (SITE_DISCORD_BOOST_UNTIL, YYYY-MM-DD drawing day); later Entry Periods get 50. */
export const discordBoostUntil = (env: NodeJS.ProcessEnv = process.env) =>
  /^\d{4}-\d{2}-\d{2}$/.test(env.SITE_DISCORD_BOOST_UNTIL ?? "") ? env.SITE_DISCORD_BOOST_UNTIL! : "2026-12-31";
export const DISCORD_ENTRIES = { boost: 100, base: 50 } as const;
export const discordEntriesFor = (day: string) =>
  day <= discordBoostUntil() ? DISCORD_ENTRIES.boost : DISCORD_ENTRIES.base;

/** Share entries for one store's Entry Period: the site caps the Card Broker setting at that period's share maximum. */
export const shareEntriesFor = (store: string, day: string, configured: number) =>
  store === SITE_GIVEAWAY_SHOP ? Math.min(configured, siteRates(day).shareMax) : configured;
