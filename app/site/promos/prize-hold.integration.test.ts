import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { unpooledFree } from "../core/restock.server";
import { movePool, removeCopies, setListing } from "../core/stock-desk.server";
import { holdPrizes } from "./prize-hold.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe.skipIf(!url)("headline prize hold", () => {
  let n = 0;
  const copy = (extra: Record<string, unknown> = {}) => {
    n++;
    return db.siteCopy.create({ data: { receiptKey: "hold-t:" + n, printingKey: "hold-pk", title: "Mew", game: "pokemon", setName: "Set", number: "G/RGB", name: "Mew", finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: "hl" + n, faceKey: "hf" + n, status: "DRAFT", ...extra } });
  };
  const status = async (id: string) => (await db.siteCopy.findUniqueOrThrow({ where: { id } })).status;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    const ids = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "hold-t:" } }, select: { id: true } })).map((c) => c.id);
    await db.siteCopyEvent.deleteMany({ where: { copyId: { in: ids } } });
    await db.siteCopy.deleteMany({ where: { id: { in: ids } } });
  });
  afterAll(() => db.$disconnect());

  it("takes a free copy from Drafts or the Card Shop, once, and nothing can fill, list, stage or delete it", async () => {
    const d = await copy(), s = await copy({ status: "FOR_SALE" });
    expect((await holdPrizes(db, [d.id, s.id], {})).moved).toHaveLength(2);
    expect((await holdPrizes(db, [d.id, s.id], {})).moved).toHaveLength(0);
    expect(await db.siteCopyEvent.count({ where: { copyId: { in: [d.id, s.id] } } })).toBe(2);
    expect(await db.siteCopy.count({ where: { id: { in: [d.id, s.id] }, ...unpooledFree() } })).toBe(0);
    await setListing(db, "t", [d.id], true);
    await setListing(db, "t", [s.id], false);
    await movePool(db, "t", [d.id, s.id], "no-such-pack").catch(() => null);
    expect((await removeCopies(db, "t", [d.id, s.id], "x")).removed).toBe(0);
    expect(await status(d.id)).toBe("PRIZE");
    expect(await status(s.id)).toBe("PRIZE");
  });

  it("leaves sold, pooled and staged copies alone, and a copy a customer once had", async () => {
    const pooled = await copy({ status: "POOLED", packId: "p" }), staged = await copy({ restockId: "r" }), back = await copy();
    await db.siteCopyEvent.create({ data: { copyId: back.id, fromStatus: "PRIZE", toStatus: "VAULTED", actor: "customer:x", reason: "mew giveaway" } });
    const r = await holdPrizes(db, [pooled.id, staged.id, back.id, "missing"], {});
    expect(r.moved).toHaveLength(0);
    expect(r.problems.map((p) => p.id).sort()).toEqual([pooled.id, staged.id].sort());
    expect(await status(back.id)).toBe("DRAFT");
  });

  it("goes back to Drafts when the hold is switched off", async () => {
    const d = await copy();
    await holdPrizes(db, [d.id], {});
    await holdPrizes(db, [d.id], { SITE_PRIZE_HOLD: "off" } as never);
    expect(await status(d.id)).toBe("DRAFT");
  });
});
