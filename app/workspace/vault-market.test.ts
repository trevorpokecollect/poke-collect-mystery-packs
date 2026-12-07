import { afterEach, expect, it, vi } from "vitest";
vi.mock("./market-chart.server", () => ({
  catalogMarketNow: vi.fn(async () => ({})),
  marketChartHistory: vi.fn(async (prints: { key: string }[]) =>
    Object.fromEntries(prints.map((p) => [p.key, [["2026-12-06", 1000], ["2026-12-07", 2000]]])),
  ),
  printingConditions: vi.fn(async () => []),
}));
import { marketPrintings, vaultMarketHistory } from "./vault-market.server";
afterEach(() => vi.unstubAllEnvs());
it("selects unique keyed English and Japanese printings in every condition", () => {
  const good = "99|ja|reverse holofoil|near mint";
  const played = "99|ja|reverse holofoil|lightly played";
  expect(
    marketPrintings([
      good,
      good,
      played,
      "99|bad|normal|near mint",
      "invalid",
      "4000000000|en|normal|near mint",
    ]),
  ).toEqual([
    {
      key: good,
      product: 99,
      game: "pokemon-japan",
      finish: "reverse holofoil",
      condition: "near mint",
    },
    {
      key: played,
      product: 99,
      game: "pokemon-japan",
      finish: "reverse holofoil",
      condition: "lightly played",
    },
  ]);
});
it("omits history when market display is disabled", async () => {
  vi.stubEnv("CARDBIT_TCGPLAYER_MARKET_APPROVED", "false");
  expect(await vaultMarketHistory(["65|en|normal|near mint"])).toBeNull();
});

it("scales each held condition's history from its printing's market", async () => {
  vi.stubEnv("CARDBIT_TCGPLAYER_MARKET_APPROVED", "true");
  vi.stubEnv("CARDBIT_MARKET_DATABASE_URL", "");
  const history = await vaultMarketHistory([
    "65|en|normal|near mint",
    "65|en|normal|lightly played",
    "65|en|normal|damaged",
    "77|ja|holofoil|lightly played",
  ]);
  expect(history).toEqual({
    "65|en|normal|near mint": [["2026-12-06", 1000], ["2026-12-07", 2000]],
    "65|en|normal|lightly played": [["2026-12-06", 700], ["2026-12-07", 1400]],
    "65|en|normal|damaged": [["2026-12-06", 250], ["2026-12-07", 500]],
    "77|ja|holofoil|lightly played": [["2026-12-06", 800], ["2026-12-07", 1600]],
  });
});
