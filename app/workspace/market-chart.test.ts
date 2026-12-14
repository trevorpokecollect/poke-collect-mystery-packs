import { afterEach, expect, it, vi } from "vitest";
import { catalogPoint, chartPause, marketChartHistory } from "./market-chart.server";
import { site } from "./sources.server";
vi.mock("./sources.server", () => ({ site: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("reads a dated raw market price from the Card Broker chart for the exact printing", async () => {
  const day = new Date().toISOString().slice(0, 10);
  // A React Router single-fetch response, including a row with no observed market.
  const wire = [
    { _1: 2 },
    "routes/card",
    { _3: 4 },
    "data",
    { _5: 6, _12: 13 },
    "card",
    { _7: 8, _9: 10, _11: 18 },
    "id",
    "card-id",
    "game",
    "pokemon-japan",
    "printing",
    "rows",
    [14, 17],
    [15, 16],
    day,
    20,
    [15, -5],
    "Holofoil",
  ];
  vi.mocked(site).mockResolvedValue({
    items: [
      {
        id: "card-id",
        game: "pokemon-japan",
        printing: "Holofoil",
        tcgplayerId: 32,
      },
    ],
  });
  const fetchChart = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify(wire) + "\n"));
  vi.stubGlobal("fetch", fetchChart);
  const p = {
    key: "32|ja|holofoil|near mint",
    product: 32,
    game: "pokemon-japan",
    finish: "holofoil",
  };
  expect(await marketChartHistory([p])).toEqual({ [p.key]: [[day, 2000]] });
  expect(fetchChart.mock.calls[0][0]).toBe(
    "https://www.cardbroker.app/market/card/card-id.data",
  );
  await marketChartHistory([p]);
  expect(fetchChart).toHaveBeenCalledTimes(1);
});

it("skips an ambiguous catalog match without fetching a chart", async () => {
  const c = { id: "a", game: "pokemon", printing: "Normal", tcgplayerId: 18 };
  vi.mocked(site).mockResolvedValue({ items: [c, { ...c, id: "b" }] });
  const fetchChart = vi.fn();
  vi.stubGlobal("fetch", fetchChart);
  expect(
    await marketChartHistory([
      {
        key: "18|en|normal|near mint",
        product: 18,
        game: "pokemon",
        finish: "normal",
      },
    ]),
  ).toEqual({});
  expect(fetchChart).not.toHaveBeenCalled();
});

it("resolves older Market catalog IDs while rejecting another product with the same name", async () => {
  const p = {
    key: "33|ja|holofoil|near mint",
    product: 33,
    game: "pokemon-japan",
    finish: "holofoil",
  };
  const card = {
    id: "new-id",
    tcgplayerId: 33,
    game: p.game,
    name: "Example - 12/50",
    number: "12/50",
    set: { name: "Test Set" },
    printing: "Holofoil",
  };
  vi.mocked(site).mockResolvedValue({ items: [card] });
  const day = new Date().toISOString().slice(0, 10);
  function response(value: unknown) {
    // Encode the JSON subset of the pinned React Router stream protocol.
    const records: unknown[] = [];
    function put(v: unknown): number {
      if (v === null) return -5;
      const n = records.length;
      records.push(null);
      if (Array.isArray(v)) records[n] = v.map(put);
      else if (typeof v === "object")
        records[n] = Object.fromEntries(
          Object.entries(v as Record<string, unknown>).map(([k, val]) => [
            "_" + put(k),
            put(val),
          ]),
        );
      else records[n] = v;
      return n;
    }
    put(value);
    return new Response(JSON.stringify(records) + "\n");
  }
  const hit = {
    ...card,
    id: "old-id",
    imageUrl: "https://product-images.tcgplayer.com/fit-in/400x400/33.jpg",
  };
  const fetchChart = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(
      response({
        "routes/search": {
          data: {
            cards: [
              hit,
              {
                ...hit,
                id: "wrong",
                imageUrl: "https://product-images.tcgplayer.com/44.jpg",
              },
            ],
          },
        },
      }),
    )
    .mockResolvedValueOnce(
      response({ "routes/card": { data: { card: hit, rows: [[day, 20]] } } }),
    );
  vi.stubGlobal("fetch", fetchChart);
  expect(await marketChartHistory([p])).toEqual({ [p.key]: [[day, 2000]] });
  expect(fetchChart.mock.calls[2][0]).toBe(
    "https://www.cardbroker.app/market/card/old-id.data",
  );
});

it("falls back to the catalog's current market when the Market chart has no history", async () => {
  const fetchedAt = new Date().toISOString();
  const p = {
    key: "700001|en|holofoil|near mint",
    product: 700001,
    game: "pokemon",
    finish: "holofoil",
  };
  vi.mocked(site).mockResolvedValue({
    items: [
      { id: "fresh-id", game: "pokemon", printing: "Holofoil", tcgplayerId: 700001, market: { market: "0.47", fetchedAt } },
      // tcgapi's duplicate Foil row for the same product never decides a Holofoil match.
      { id: "foil-id", game: "pokemon", printing: "Foil", tcgplayerId: 700001, market: { market: "9.99", fetchedAt } },
    ],
  });
  // Market does not know the card, and the same-name search finds nothing.
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  expect(await marketChartHistory([p])).toEqual({ [p.key]: [[fetchedAt.slice(0, 10), 47]] });
});

it("ignores a missing, zero or stale catalog market", async () => {
  const now = Date.parse("2026-11-30T12:00:00Z");
  expect(catalogPoint({ market: null }, now)).toEqual([]);
  expect(catalogPoint({ market: { market: "0", fetchedAt: "2026-11-30T00:00:00Z" } }, now)).toEqual([]);
  expect(catalogPoint({ market: { market: "1.20", fetchedAt: "2026-11-01T00:00:00Z" } }, now)).toEqual([]);
  expect(catalogPoint({ market: { market: "1.205", fetchedAt: "2026-11-25T17:00:00Z" } }, now)).toEqual([["2026-11-25", 121]]);
});

it("gives played copies their printing's market with one lookup per printing", async () => {
  const fetchedAt = new Date().toISOString();
  const base = { product: 700002, game: "pokemon", finish: "holofoil" };
  const nm = { ...base, key: "700002|en|holofoil|near mint" };
  const lp = { ...base, key: "700002|en|holofoil|lightly played" };
  vi.mocked(site).mockResolvedValue({
    items: [{ id: "lp-id", game: "pokemon", printing: "Holofoil", tcgplayerId: 700002, market: { market: "8.05", fetchedAt } }],
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  const point = [[fetchedAt.slice(0, 10), 805]];
  expect(await marketChartHistory([nm, lp])).toEqual({ [nm.key]: point, [lp.key]: point });
  expect(site).toHaveBeenCalledTimes(1);
});

it("backs off after Card Broker's rate limit (429) instead of retrying every printing (Dec 14 2026)", async () => {
  chartPause.reset();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  vi.mocked(site).mockRejectedValue(Object.assign(Error("Cardbroker could not refresh the catalog (429)."), { status: 429, retryAfter: 0 }));
  vi.stubGlobal("fetch", vi.fn());
  const prints = Array.from({ length: 12 }, (_, i) => ({ key: "k" + i, product: 9000 + i, game: "pokemon", finish: "holofoil" }));
  expect(await marketChartHistory(prints)).toEqual({});
  // Only the reads already in flight hit Card Broker; the rest wait out the pause.
  expect(vi.mocked(site).mock.calls.length).toBeLessThanOrEqual(3);
  expect(chartPause.until()).toBeGreaterThan(Date.now() + 25_000);
  expect(warn).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalled();
  // A second Vault view during the pause asks Card Broker nothing.
  vi.mocked(site).mockClear();
  await marketChartHistory(prints);
  expect(site).not.toHaveBeenCalled();
  chartPause.reset();
  warn.mockRestore();
  info.mockRestore();
});
