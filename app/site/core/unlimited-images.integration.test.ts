// Unlimited pictures (Trevor, Nov 30 2026): copies of Unlimited printings listed before Card Broker had a stamp-free
// picture are pointed at it; 1st Edition copies of the same TCGplayer product keep TCGplayer's (stamped) picture.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { receiveSiteIntake } from "./stock.server";
import { DeskError, setUnlimitedImages } from "./stock-desk.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const TCG = "https://product-images.tcgplayer.com/fit-in/1000x1000/42382.jpg";
const OURS = "https://cardbit.cardbroker.app/card-image/unlimited/42382.jpg";
const card = (eventKey: string, finish: string) => ({
  eventKey, quantity: 1, title: `Gengar - 5/62 (${finish})`, game: "pokemon", setName: "Fossil", number: "5/62",
  name: "Gengar", finish, language: "English", condition: "Lightly Played", tcgplayerId: 42382, image: TCG,
});

describe.skipIf(!url)("Unlimited pictures", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await db.siteCopyEvent.deleteMany();
    await db.siteRestock.deleteMany();
    await db.siteCopy.deleteMany();
    await db.siteIntakeReceipt.deleteMany();
  });
  afterAll(() => db.$disconnect());

  it("points only Unlimited copies at the stamp-free picture, once", async () => {
    await receiveSiteIntake(db, card("u:1", "Unlimited Holofoil"));
    await receiveSiteIntake(db, card("u:2", "1st Edition Holofoil"));
    expect(await setUnlimitedImages(db, [{ tcgplayerId: 42382, image: OURS }])).toEqual({ updated: 1 });
    const rows = await db.siteCopy.findMany({ select: { finish: true, image: true }, orderBy: { finish: "asc" } });
    expect(rows).toEqual([{ finish: "1st Edition Holofoil", image: TCG }, { finish: "Unlimited Holofoil", image: OURS }]);
    expect(await setUnlimitedImages(db, [{ tcgplayerId: 42382, image: OURS }])).toEqual({ updated: 0 });
    expect(await setUnlimitedImages(db, [{ tcgplayerId: 99999, image: "https://cardbit.cardbroker.app/card-image/unlimited/99999.jpg" }])).toEqual({ updated: 0 });
  });

  it("changes an Unlimited slab's stock picture and keeps the slab's own photos", async () => {
    const photos = ["https://example.com/front.jpg", "https://example.com/back.jpg"];
    for (const [key, finish] of [["s:1", "Unlimited Holofoil"], ["s:2", "1st Edition Holofoil"]]) await receiveSiteIntake(db, card(key, finish));
    await db.siteCopy.updateMany({ data: { kind: "slab", grader: "PSA", grade: "8", photos } });
    expect(await setUnlimitedImages(db, [{ tcgplayerId: 42382, image: OURS }])).toEqual({ updated: 1 });
    const rows = await db.siteCopy.findMany({ select: { image: true, photos: true }, orderBy: { finish: "asc" } });
    expect(rows).toEqual([{ image: TCG, photos }, { image: OURS, photos }]);
  });

  it("refuses links that aren't that card's Unlimited picture", async () => {
    for (const bad of [
      [{ tcgplayerId: 42382, image: "https://cardbit.cardbroker.app/card-image/unlimited/1.jpg" }],
      [{ tcgplayerId: 42382, image: "http://cardbit.cardbroker.app/card-image/unlimited/42382.jpg" }],
      [{ tcgplayerId: 42382, image: "https://evil.example/x.jpg" }],
      [{ tcgplayerId: "x", image: OURS }],
      "nope",
    ]) await expect(setUnlimitedImages(db, bad)).rejects.toThrow(DeskError);
  });
});
