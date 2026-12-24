// Dec 6 2026: Card Broker's Refresh Prices timed out (1,000 one-by-one upserts per batch). The feed now writes only
// changed prices and marks unchanged ones checked in one query; results must match the old behavior.
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const secret = "x".repeat(40);

describe.skipIf(!url)("POST /internal/site-prices", () => {
  let db: typeof import("../../db.server").default;
  let action: typeof import("../../routes/internal.site-prices").action;
  const row = (n: number, priceBits: number | null, extra: Record<string, unknown> = {}) => ({
    game: "pokemon", setName: "Test Set", number: String(n), finish: "Normal", language: "English", condition: "Near Mint",
    priceBits, buybackBits: priceBits == null ? null : Math.round(priceBits * 0.9), ...extra,
  });
  const post = async (prices: unknown[]) => {
    const res = await action({
      request: new Request("http://x/internal/site-prices", {
        method: "POST",
        headers: { "x-cardbit-shop": "hhuuev-81.myshopify.com", authorization: "Bearer " + secret, "content-type": "application/json" },
        body: JSON.stringify({ prices }),
      }),
    } as never);
    return (await (res as Response).json()) as { updated: number; skipped: { index: number; error: string }[] };
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    vi.stubEnv("CARDBIT_SITE", "on");
    vi.stubEnv("CARDBIT_SITE_INTAKE_SECRET", secret);
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    db = (await import("../../db.server")).default;
    action = (await import("../../routes/internal.site-prices")).action;
  });
  beforeEach(async () => {
    await db.sitePrice.deleteMany();
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it("creates, changes, confirms unchanged prices and keeps skip reasons", async () => {
    const first = await post([row(1, 1000), row(2, 500), row(3, null), { ...row(4, 100), setName: "" }]);
    expect(first).toEqual({ updated: 3, skipped: [{ index: 3, error: "Missing setName." }] });
    const before = new Map((await db.sitePrice.findMany()).map((p) => [p.printingKey, p]));
    expect(before.size).toBe(3);

    await new Promise((r) => setTimeout(r, 20));
    const second = await post([row(1, 1000), row(2, 700), row(3, null)]);
    expect(second.updated).toBe(3);
    const after = await db.sitePrice.findMany({ orderBy: { printingKey: "asc" } });
    expect(after.map((p) => [p.retailBits, p.buybackBits, p.source])).toEqual(
      expect.arrayContaining([
        [1000, 900, "cardbroker"],
        [700, 630, "cardbroker"],
        [null, null, "cardbroker"],
      ]),
    );
    // Unchanged rows still show they were confirmed by this refresh.
    for (const p of after) expect(p.updatedAt.getTime()).toBeGreaterThan(before.get(p.printingKey)!.updatedAt.getTime());
  });

  it("takes over a staff-set price with the same numbers and keeps the last of repeated keys", async () => {
    await post([row(1, 1000)]);
    const key = (await db.sitePrice.findFirstOrThrow()).printingKey;
    await db.sitePrice.update({ where: { printingKey: key }, data: { source: "staff" } });
    await post([row(1, 1000), row(5, 200), row(5, 300)]);
    expect((await db.sitePrice.findUniqueOrThrow({ where: { printingKey: key } })).source).toBe("cardbroker");
    const five = (await db.sitePrice.findMany()).find((p) => p.printingKey !== key)!;
    expect(five.retailBits).toBe(300);
  });

  it("updates Japanese vintage cards, which have no collector number (Dec 24 2026)", async () => {
    const { priceKey, printingKey } = await import("./stock.server");
    const arbok = { game: "pokemon-japan", setName: "Rocket Gang", number: "", finish: "Holofoil", language: "Japanese", tcgplayerId: 575742, condition: "CGC 8" };
    expect(await post([{ ...arbok, priceBits: 2474, buybackBits: 2227 }])).toEqual({ updated: 1, skipped: [] });
    expect(await post([{ ...arbok, priceBits: 3500, buybackBits: 3150 }])).toEqual({ updated: 1, skipped: [] });
    expect((await db.sitePrice.findUniqueOrThrow({ where: { printingKey: priceKey(printingKey(arbok), "CGC 8") } })).retailBits).toBe(3500);
    // Without a product id, or in an English set, a missing number is still a mistake.
    const { tcgplayerId: _t, ...noId } = arbok;
    expect((await post([{ ...noId, priceBits: 1, buybackBits: 1 }, { ...arbok, game: "pokemon", priceBits: 1, buybackBits: 1 }])).skipped.map((s) => s.error)).toEqual(["Missing number.", "Missing number."]);
  });

  it("handles a full 1,000-row batch quickly when nothing changed", async () => {
    const rows = Array.from({ length: 1000 }, (_, n) => row(n + 10, 100 + n));
    await post(rows);
    const t = Date.now();
    expect((await post(rows)).updated).toBe(1000);
    const ms = Date.now() - t;
    console.log("unchanged 1,000-row batch ms", ms);
    expect(ms).toBeLessThan(3000);
  });
});
