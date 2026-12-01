import { afterEach, expect, it, vi } from "vitest";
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
    },
    {
      key: played,
      product: 99,
      game: "pokemon-japan",
      finish: "reverse holofoil",
    },
  ]);
});
it("omits history when market display is disabled", async () => {
  vi.stubEnv("CARDBIT_TCGPLAYER_MARKET_APPROVED", "false");
  expect(await vaultMarketHistory(["65|en|normal|near mint"])).toBeNull();
});
