// Vault TCGplayer market per condition (Trevor 2026-12-07: "The TCGplayer market value in the vault is not calculating
// conditioned cards correctly"). TCGplayer's sold market in our feeds is per printing, which is the Near Mint price, so
// played copies showed the Near Mint value. Same rule as Poke-Collect's condition market (Trevor 2026-12-03, Card
// Broker app/lib/pricing/condition-market.ts):
//   condition market = printing market x (median shipped listing in the condition / median shipped Near Mint listing),
//   both with 3+ listings in the last 7 days; Lightly Played at most 80% of Near Mint; each condition at most the one
//   above it. Cards without enough listings use the default shares. Japanese Lightly Played is 80% of Near Mint.
// Pure.

export const CONDITION_ORDER = ["near mint", "lightly played", "moderately played", "heavily played", "damaged"] as const;
const DEFAULT_SHARE: Record<string, number> = {
  "near mint": 1, "lightly played": 0.7, "moderately played": 0.5, "heavily played": 0.35, damaged: 0.25,
};
const SHARE_CAP: Record<string, number> = { "lightly played": 0.8 };
const JAPANESE_SHARE: Record<string, number> = { "lightly played": 0.8 };
const MIN_LISTINGS = 3;
const MAX_AGE = 7 * 86400000;

/** One condition's listing summary from Card Broker's catalog (tcgapi, English only). */
export type ConditionRow = { condition: string; medianShipped: unknown; sampleCount: unknown; fetchedAt: unknown };

const CONDITION_ALIASES: Record<string, string> = {
  nm: "near mint", lp: "lightly played", mp: "moderately played", hp: "heavily played", dmg: "damaged",
};
export const conditionName = (c: string) => {
  const k = c.trim().toLowerCase();
  return CONDITION_ALIASES[k] ?? k;
};

/** The held condition's share of its printing's (Near Mint) market. Unknown conditions keep the full market. */
export function conditionShare(condition: string, game: string, rows: ConditionRow[] | null | undefined, now = Date.now()): number {
  const wanted = conditionName(condition);
  const at = CONDITION_ORDER.indexOf(wanted as (typeof CONDITION_ORDER)[number]);
  if (at <= 0) return 1;
  if (game === "pokemon-japan" && JAPANESE_SHARE[wanted] !== undefined) return JAPANESE_SHARE[wanted];
  const usable = (name: string) => {
    const r = (game === "pokemon-japan" ? [] : rows ?? []).find((x) => conditionName(String(x.condition ?? "")) === name);
    const value = Number(r?.medianShipped), count = Number(r?.sampleCount), fetched = Date.parse(String(r?.fetchedAt ?? ""));
    return r && value > 0 && count >= MIN_LISTINGS && Number.isFinite(fetched) && fetched <= now + 86400000 && now - fetched <= MAX_AGE
      ? value
      : null;
  };
  const nm = usable("near mint");
  let above = 1;
  for (const name of CONDITION_ORDER.slice(1, at + 1)) {
    const own = usable(name);
    let share = nm !== null && own !== null ? own / nm : DEFAULT_SHARE[name];
    share = Math.min(share, SHARE_CAP[name] ?? 1, above);
    above = Math.round(share * 10000) / 10000;
  }
  return above;
}

/** Scales a printing's market history (cents) to one condition. */
export const scaleHistory = (points: [string, number][], share: number): [string, number][] =>
  share === 1 ? points : points.map(([day, cents]) => [day, Math.round(cents * share)]);
