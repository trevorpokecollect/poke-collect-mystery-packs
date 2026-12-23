// Dec 22 2026: Card Broker's Stock filters ask which packs on sale can draw a card. This runs the real route with the
// real store catalog, so a shared-pool pack's borrowed cards, value floor and an ended pack all count as they do live.
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { receiveSiteIntake } from "./stock.server";

const url = process.env.TEST_DATABASE_URL;
const secret = "x".repeat(40);
const PACKS = ["sf-src", "sf-ended", "sf-shared"];

describe.skipIf(!url)("POST /internal/site-stock filters", () => {
  let db: typeof import("../../db.server").default;
  let action: typeof import("../../routes/internal.site-stock").action;
  const list = async (body: Record<string, unknown>) => {
    const res = (await action({
      request: new Request("http://x/internal/site-stock", {
        method: "POST",
        headers: { "x-cardbit-shop": "hhuuev-81.myshopify.com", authorization: "Bearer " + secret, "content-type": "application/json" },
        body: JSON.stringify({ q: "sfcard", ...body }),
      }),
    } as never)) as Response;
    expect(res.status).toBe(200);
    return (await res.json()) as { total: number; copies: { name: string; drawnBy?: string[] }[]; onSale?: { id: string; cards: number }[] };
  };
  const clean = async () => {
    await db.siteCopy.deleteMany({ where: { packId: { in: PACKS } } });
    await db.sitePack.deleteMany({ where: { id: { in: PACKS } } });
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    vi.stubEnv("CARDBIT_SITE", "on");
    vi.stubEnv("CARDBIT_SITE_INTAKE_SECRET", secret);
    vi.stubEnv("SITE_BLEND_PACKS", "sf-shared=sf-src,sf-ended*|min500");
    vi.stubEnv("SITE_BLEND_MIN_PACKS", "1");
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    db = (await import("../../db.server")).default;
    action = (await import("../../routes/internal.site-stock")).action;
    await clean();
    const past = new Date(Date.now() - 86_400_000);
    await db.sitePack.createMany({
      data: [
        { id: "sf-src", title: "Source", priceBits: 1000, active: true, sortOrder: 1 },
        { id: "sf-ended", title: "Ended", priceBits: 1000, active: true, limitedEnds: true, limitedUntil: past },
        { id: "sf-shared", title: "Shared", priceBits: 1000, active: true, sortOrder: 2 },
      ],
    });
    for (const [i, [name, bits, packId]] of ([["Alpha", 100, "sf-src"], ["Beta", 900, "sf-src"], ["Gamma", 200, "sf-ended"], ["Delta", 1200, "sf-ended"]] as const).entries()) {
      const r = await receiveSiteIntake(db, {
        eventKey: `sf:${Date.now()}:${i}`, quantity: 1, title: `Sfcard ${name}`, game: "pokemon", setName: "Filter Set", number: `${i + 1}/9`,
        name, finish: "Normal", language: "English", condition: "Near Mint", tcgplayerId: 88000 + i, priceBits: bits,
      });
      await db.siteCopy.update({ where: { id: r.copies[0].id }, data: { status: "POOLED", packId } });
    }
  });
  afterAll(async () => {
    await clean();
    await db.$disconnect();
    vi.unstubAllEnvs();
  });

  it("matches what the store sells", async () => {
    const all = await list({ pools: true, sort: "name" });
    expect(all.copies.map((c) => [c.name, c.drawnBy])).toEqual([["Alpha", ["sf-src"]], ["Beta", ["sf-src", "sf-shared"]], ["Delta", ["sf-shared"]], ["Gamma", []]]);
    expect(all.onSale?.map((p) => p.id)).not.toContain("sf-ended");
    expect((await list({ from: "sf-shared", sort: "low" })).copies.map((c) => c.name)).toEqual(["Beta", "Delta"]);
    expect((await list({ from: "none" })).copies.map((c) => c.name)).toEqual(["Gamma"]);
    expect((await list({ pack: "sf-ended", minBits: 1000 })).copies.map((c) => c.name)).toEqual(["Delta"]);
  });
  it("Pools lists an ended pack only while cards are staged for it (Dec 23 2026)", async () => {
    const pools = async () => {
      const res = (await action({
        request: new Request("http://x/internal/site-stock", {
          method: "POST",
          headers: { "x-cardbit-shop": "hhuuev-81.myshopify.com", authorization: "Bearer " + secret, "content-type": "application/json" },
          body: JSON.stringify({ intent: "restocks" }),
        }),
      } as never)) as Response;
      return ((await res.json()) as { packs: { packId: string }[] }).packs.map((p) => p.packId).filter((id) => PACKS.includes(id)).sort();
    };
    expect(await pools()).toEqual(["sf-shared", "sf-src"]);
    const open = await db.siteRestock.create({ data: { packId: "sf-ended" } });
    try {
      expect(await pools()).toEqual(["sf-shared", "sf-src"]); // left open with no cards in it
      const gamma = await db.siteCopy.findFirstOrThrow({ where: { packId: "sf-ended", name: "Gamma" } });
      await db.siteCopy.update({ where: { id: gamma.id }, data: { restockId: open.id } });
      expect(await pools()).toEqual(["sf-ended", "sf-shared", "sf-src"]);
      await db.siteCopy.update({ where: { id: gamma.id }, data: { restockId: null } });
    } finally {
      await db.siteRestock.deleteMany({ where: { packId: "sf-ended" } });
    }
  });
  it("leaves the old request as it was", async () => {
    const plain = await list({});
    expect(plain.total).toBe(4);
    expect(plain).not.toHaveProperty("onSale");
    expect(plain.copies[0]).not.toHaveProperty("drawnBy");
  });
});
