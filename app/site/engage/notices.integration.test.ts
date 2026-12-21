// Bell inbox (app/site/engage/notices.server.ts). Runs against TEST_DATABASE_URL.
// Dec 21 2026: a Want List restock burst (40+ alerts at once) pushed a customer's 3 older unread notices below the
// newest 30, so opening the bell never showed or cleared them and the badge stuck at 3.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addNotice, listNotices, markNoticesRead } from "./notices.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe.skipIf(!url)("bell notices", () => {
  beforeEach(async () => {
    await db.siteNotice.deleteMany();
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it("lists unread notices that are older than the newest 30, so opening the bell clears the badge", async () => {
    const me = await db.siteCustomer.create({ data: { email: `bell-${Date.now()}@notices.test` } });
    const t0 = Date.parse("2026-12-21T02:51:00Z");
    // 3 older unread notices, then a burst of 40 newer ones that the customer opens (reads).
    for (let i = 0; i < 3; i++) await addNotice(db, me.id, { kind: "want", title: `Old ${i}`, dedupeKey: `old:${i}`, at: new Date(t0 + i * 1000) });
    for (let i = 0; i < 40; i++) await addNotice(db, me.id, { kind: "want", title: `Burst ${i}`, dedupeKey: `burst:${i}`, at: new Date(t0 + 60_000 + i * 1000) });
    await db.siteNotice.updateMany({ where: { customerId: me.id, title: { startsWith: "Burst" } }, data: { readAt: new Date() } });

    const view = await listNotices(db, me.id, 30);
    expect(view.unread).toBe(3);
    const unreadShown = view.notices.filter((n) => !n.read);
    expect(unreadShown.map((n) => n.title).sort()).toEqual(["Old 0", "Old 1", "Old 2"]);
    expect(view.notices).toHaveLength(33); // newest 30 + the 3 older unread
    // still newest first
    const times = view.notices.map((n) => Date.parse(n.at));
    expect([...times].sort((a, b) => b - a)).toEqual(times);

    // What the bell does on open: mark the unread ones it shows.
    expect(await markNoticesRead(db, me.id, unreadShown.map((n) => n.id))).toBe(3);
    expect((await listNotices(db, me.id, 30)).unread).toBe(0);
  });

  it("with no extra unread rows the list is just the newest notices", async () => {
    const me = await db.siteCustomer.create({ data: { email: `bell2-${Date.now()}@notices.test` } });
    for (let i = 0; i < 35; i++) await addNotice(db, me.id, { kind: "event", title: `N ${i}`, dedupeKey: `n:${i}`, at: new Date(Date.UTC(2026, 11, 20, 0, 0, i)) });
    await markNoticesRead(db, me.id);
    const view = await listNotices(db, me.id, 30);
    expect(view.unread).toBe(0);
    expect(view.notices).toHaveLength(30);
    expect(view.notices[0].title).toBe("N 34");
  });
});
