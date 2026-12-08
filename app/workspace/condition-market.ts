// Vault TCGplayer value for played copies (Trevor 2026-12-07: "Can it not show the actual market prices for the actual
// condition? Using a percentage of NM isn't correct" -> chose "Median listing with shipping").
// TCGplayer's sold Market Price in our feeds is per printing (the Near Mint price). For a played copy the Vault shows
// TCGplayer's median listing with shipping in that exact condition, from Card Broker's tcgapi condition rows (English
// cards only). Japanese cards have no condition data, so Japanese Lightly Played keeps Trevor's 80% of Near Mint
// (2026-12-03); other played Japanese copies, and English copies with no listings in their condition, show no value.
// Pure.

/** One condition's TCGplayer listing summary from Card Broker's catalog (tcgapi). */
export type ConditionRow = { condition: string; medianShipped: unknown; sampleCount?: unknown; fetchedAt: unknown };

const CONDITION_ALIASES: Record<string, string> = {
  nm: "near mint", lp: "lightly played", mp: "moderately played", hp: "heavily played", dmg: "damaged",
};
export const conditionName = (c: string) => {
  const k = c.trim().toLowerCase();
  return CONDITION_ALIASES[k] ?? k;
};
export const isNearMint = (c: string) => conditionName(c) === "near mint";

const DAY = 86400000;
/** Rows are used when fetched within the last 14 days (Card Broker refreshes a card's rows after a day). */
export function conditionPoint(condition: string, rows: ConditionRow[] | null | undefined, now = Date.now()): [string, number][] {
  const wanted = conditionName(condition);
  const row = (rows ?? []).find((r) => conditionName(String(r.condition ?? "")) === wanted);
  const value = Number(row?.medianShipped), at = Date.parse(String(row?.fetchedAt ?? ""));
  if (!row || !Number.isFinite(value) || value <= 0 || !Number.isFinite(at) || at > now + DAY || at < now - 14 * DAY) return [];
  return [[new Date(at).toISOString().slice(0, 10), Math.round(value * 100)]];
}

/** Japanese played copies: Lightly Played is 80% of the printing's market; no other played condition has a value. */
export function japanesePlayed(condition: string, nearMint: [string, number][]): [string, number][] {
  return conditionName(condition) === "lightly played" ? nearMint.map(([day, cents]) => [day, Math.round(cents * 0.8)]) : [];
}
