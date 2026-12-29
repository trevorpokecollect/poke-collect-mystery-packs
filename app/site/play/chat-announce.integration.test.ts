import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ChatError, listMessages } from "./chat.server";
import {
  ANNOUNCE_PREFIX,
  cleanAnnouncement,
  cleanLink,
  endAnnouncement,
  listAnnouncements,
  liveAnnouncement,
  postAnnouncement,
  resetAnnouncementCache,
} from "./chat-announce.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const reader = { canRead: true, staff: false, club: true, tier: null, mutedUntil: null, banned: false } as const;

describe("announcement text and button rules", () => {
  it("keeps staff text plain, allows cardbit.com mentions, and limits length", () => {
    expect(cleanAnnouncement("  New packs   drop at 8 PM on cardbit.com/packs! ")).toBe("New packs drop at 8 PM on cardbit.com/packs!");
    expect(() => cleanAnnouncement("   ")).toThrow(ChatError);
    expect(() => cleanAnnouncement("x".repeat(281))).toThrow(ChatError);
  });
  it("buttons open cardbit.com pages only", () => {
    expect(cleanLink("/packs")).toBe("/packs");
    expect(cleanLink("https://cardbit.com/rewards#potw")).toBe("/rewards#potw");
    expect(cleanLink("https://www.cardbit.com")).toBe("/");
    expect(cleanLink("")).toBeNull();
    for (const bad of ["https://evil.com/x", "//evil.com", "javascript:alert(1)", "https://cardbit.com.evil.io/x", "/a b", "/x\"onmouseover"])
      expect(() => cleanLink(bad), bad).toThrow(ChatError);
  });
});

describe.skipIf(!url)("staff announcements in chat", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  const clean = async () => {
    await db.siteChatAnnouncement.deleteMany({});
    await db.siteChatMessage.deleteMany({ where: { customerId: { startsWith: ANNOUNCE_PREFIX } } });
    resetAnnouncementCache();
  };
  beforeEach(clean);
  afterAll(async () => {
    await clean();
    await db.$disconnect();
  });

  it("pins in the chosen rooms, posts once into each feed, and ends on time", async () => {
    const t0 = new Date(Date.now() - 60_000);
    const a = await postAnnouncement(db, { body: "Holiday packs are live!", rooms: "both", hours: 1, linkLabel: "See Packs", link: "/packs" }, "cardbroker:trevor@cardbit.com", t0);
    expect(a.endsAt).toBe(new Date(t0.getTime() + 3_600_000).toISOString());
    const main = await liveAnnouncement(db, "main");
    expect(main).toMatchObject({ id: a.id, body: "Holiday packs are live!", linkLabel: "See Packs", link: "/packs" });
    expect((await liveAnnouncement(db, "club"))?.id).toBe(a.id);
    const feed = await listMessages(db, reader, "main");
    const posted = feed.filter((m) => "announce" in m && m.announce);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ body: "Holiday packs are live!", badge: "staff", name: "Cardbit Staff", canModerate: false });
    expect(await db.siteChatMessage.count({ where: { customerId: ANNOUNCE_PREFIX + a.id } })).toBe(2); // one per room
    // An hour later the pin is gone (the feed message stays).
    resetAnnouncementCache();
    expect(await liveAnnouncement(db, "main", t0.getTime() + 3_600_001)).toBeNull();
    expect(await db.siteChatMessage.count({ where: { customerId: ANNOUNCE_PREFIX + a.id, deletedAt: null } })).toBe(2);
    const list = await listAnnouncements(db, new Date(t0.getTime() + 3_600_001));
    expect(list.announcements[0]).toMatchObject({ id: a.id, live: false, createdBy: "trevor@cardbit.com", rooms: ["main", "club"] });
  });

  it("a newer announcement replaces the one in that room only; staff can end one early", async () => {
    const pass = await postAnnouncement(db, { body: "Pass members: double XP tonight", rooms: "club", hours: 0 }, "cardbroker:emily@poke-collect.com");
    const first = await postAnnouncement(db, { body: "First", rooms: "main", hours: 24 }, "cardbroker:a@b.c");
    const second = await postAnnouncement(db, { body: "Second", rooms: "main", hours: 24 }, "cardbroker:a@b.c");
    resetAnnouncementCache();
    expect((await liveAnnouncement(db, "main"))?.id).toBe(second.id);
    expect((await liveAnnouncement(db, "club"))?.id).toBe(pass.id);
    expect(pass.endsAt).toBeNull(); // until ended
    const rows = await listAnnouncements(db);
    expect(rows.announcements.find((r) => r.id === first.id)).toMatchObject({ live: false, endedBy: "replaced" });
    await endAnnouncement(db, pass.id, "cardbroker:emily@poke-collect.com");
    expect(await liveAnnouncement(db, "club")).toBeNull();
    await expect(endAnnouncement(db, pass.id, "x")).rejects.toThrow(ChatError);
  });

  it("two staff posting at once leave exactly one pin per room", async () => {
    await Promise.all(Array.from({ length: 6 }, (_, i) => postAnnouncement(db, { body: "Race " + i, rooms: "main", hours: 6 }, "cardbroker:s@t.u")));
    const live = await db.siteChatAnnouncement.count({ where: { endedAt: null } });
    expect(live).toBe(1);
  });

  it("rejects bad input without posting anything", async () => {
    await expect(postAnnouncement(db, { body: "Hi", rooms: "vip", hours: 1 }, "x")).rejects.toThrow("Choose a room.");
    await expect(postAnnouncement(db, { body: "Hi", rooms: "main", hours: 5 }, "x")).rejects.toThrow(ChatError);
    await expect(postAnnouncement(db, { body: "Hi", rooms: "main", hours: 1, link: "https://evil.com" }, "x")).rejects.toThrow(ChatError);
    await expect(postAnnouncement(db, { body: "Hi", rooms: "main", hours: 1, linkLabel: "Go" }, "x")).rejects.toThrow(ChatError);
    expect(await db.siteChatAnnouncement.count()).toBe(0);
  });
});
