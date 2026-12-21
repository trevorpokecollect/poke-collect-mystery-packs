import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { postAnnouncement, resetAnnouncementCache } from "./chat-announce.server";
import { CHAT_PIN_HIDE, hiddenPins, hidePin } from "./chat-pins.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe.skipIf(!url)("hidden chat pins", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  const clean = async () => {
    await db.sitePlayEvent.deleteMany({ where: { kind: CHAT_PIN_HIDE } });
    await db.siteChatAnnouncement.deleteMany({});
    resetAnnouncementCache();
  };
  beforeEach(clean);
  afterAll(async () => {
    await clean();
    await db.$disconnect();
  });
  const announce = (body: string) => postAnnouncement(db, { body, rooms: "main", hours: 1 }, "cardbroker:trevor@cardbit.com");

  it("hides one announcement for one account; the next one shows", async () => {
    const a = await announce("First");
    await hidePin(db, "pin_c1", "ann", a.id);
    await hidePin(db, "pin_c1", "ann", a.id);
    expect(await hiddenPins(db, "pin_c1")).toEqual({ ann: [a.id], potw: [] });
    expect(await hiddenPins(db, "pin_c2")).toEqual({ ann: [], potw: [] });
    const b = await announce("Second");
    expect((await hiddenPins(db, "pin_c1")).ann).not.toContain(b.id);
    await hidePin(db, "pin_c1", "ann", b.id);
    expect((await hiddenPins(db, "pin_c1")).ann.sort()).toEqual([a.id, b.id].sort());
  });

  it("hides the vote through Sunday night Central, then the next vote gets a new key", async () => {
    await hidePin(db, "pin_c1", "potw", undefined, new Date("2026-12-21T21:40:00Z"));
    await hidePin(db, "pin_c1", "potw", undefined, new Date("2026-12-28T05:59:00Z")); // Sunday 11:59 PM CT
    expect((await hiddenPins(db, "pin_c1")).potw).toEqual(["2026-12-14"]);
    await hidePin(db, "pin_c1", "potw", undefined, new Date("2026-12-28T06:01:00Z")); // Monday 12:01 AM CT
    expect((await hiddenPins(db, "pin_c1")).potw).toEqual(["2026-12-21", "2026-12-14"]);
  });

  it("refuses unknown pins and announcements", async () => {
    await expect(hidePin(db, "pin_c1", "ann", "nope")).rejects.toMatchObject({ code: "bad_id" });
    await expect(hidePin(db, "pin_c1", "toString", "x")).rejects.toMatchObject({ code: "bad_pin" });
  });
});
