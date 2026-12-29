import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clearEventCache, createEvent, endEvent, eventsView } from "../engage/events.server";
import { resetMemo } from "../core/memo.server";
import { bigRestockView } from "./big-restock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const H = 3600_000;

describe.skipIf(!url)("Massive Restock event", () => {
  beforeAll(async () => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); await db.siteEvent.deleteMany(); await db.siteCopy.deleteMany(); }, 120_000);
  afterAll(async () => { await db.siteEvent.deleteMany(); await db.siteCopy.deleteMany(); await db.$disconnect(); });

  it("shows listings inside its window, stays out of the public event list, and ends on demand", async () => {
    const copy = (n: number, hoursAgo: number, status = "POOLED") => db.siteCopy.create({ data: { receiptKey: `t:${n}`, printingKey: `k${n}`, title: `Card ${n}`, game: "pokemon", setName: "S", number: String(n), name: `Card ${"abcdef"[n]}`, finish: "Holofoil", language: "English", condition: "Near Mint", image: "/x.webp", lookKey: "l", faceKey: "f", status, createdAt: new Date(Date.now() - hoursAgo * H) } });
    const made = [await copy(0, 1), await copy(1, 2), await copy(2, 3), await copy(3, 30), await copy(4, 1, "VAULTED")];
    const packs = [{ id: "gold", remaining: 5, cards: made.map((c, i) => ({ id: c.id, name: c.name, image: c.image, kind: "card", priceBits: 1000 - i, editionId: "gold" })) }];
    expect(await bigRestockView(db, packs)).toBeNull();
    const t = { startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + H).toISOString() };
    await expect(createEvent(db, "t", { kind: "big_restock", multiplier: 100, ...t })).rejects.toThrow(/1 to 72/);
    await expect(createEvent(db, "t", { kind: "big_restock", multiplier: 18, packId: "gold", ...t })).rejects.toThrow(/every pack/);
    const ev = await createEvent(db, "t", { kind: "big_restock", multiplier: 18, ...t });
    expect(ev.title).toBe("Massive Restock");
    expect((await bigRestockView(db, packs))?.cards.map((c) => c.id)).toEqual(made.slice(0, 3).map((c) => c.id));
    expect(await eventsView(db)).toEqual([]);
    // Two left: too few to call massive, so the banner hides.
    expect(await bigRestockView(db, [{ ...packs[0], cards: packs[0].cards.slice(1) }])).toBeNull();
    await endEvent(db, ev.id);
    clearEventCache(); resetMemo();
    expect(await bigRestockView(db, packs)).toBeNull();
  });
});
