import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmAge } from "../../lib/cardbit-age.server";
import { SITE_SHOP } from "../rewards/rewards.server";
import { startCoolOff } from "./limits.server";
import { startSubscription, creditSubscriptionPayment } from "./subscriptions.server";
import { ChatError, chatAccess, cleanBody, clearMessages, deleteMessage, listMessages, markSeen, muteAuthor, mutedList, onlineCounts, onlineIn, onlineSet, resetPresenceCache, sendMessage, unmuteAuthor } from "./chat.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { SITE_STAFF_EMAILS: "staff@chat.test" } as NodeJS.ProcessEnv;

describe("chat message rules", () => {
  it("cleans text and blocks links and contact details", () => {
    expect(cleanBody("  hi   there ​ ")).toBe("hi there");
    for (const bad of ["see https://x.io", "www.example.org", "join discord.gg/abc", "buy at cards.shop", "me@mail.com", "call 256-555-0100", "", "x".repeat(281)])
      expect(() => cleanBody(bad), bad).toThrow(ChatError);
    expect(cleanBody("Pulled a Charizard ex 199/165!")).toBe("Pulled a Charizard ex 199/165!");
  });
});

describe.skipIf(!url)("chat online counts (shared across app-site copies)", () => {
  it("counts readers seen in the last minute, per room, from the DB", async () => {
    await db.sitePresence.deleteMany({ where: { customerId: { startsWith: "on-" } } });
    resetPresenceCache();
    const t = Date.now();
    await markSeen(db, "on-1", "main", t);
    await markSeen(db, "on-2", "club", t);
    await markSeen(db, "on-3", "main", t - 61_000);
    // Another copy (fresh memory) sees the same readers.
    resetPresenceCache();
    const c = await onlineCounts(db, t);
    expect(c.main).toBeGreaterThanOrEqual(2);
    expect(c.club).toBeGreaterThanOrEqual(1);
    expect([...(await onlineSet(db, ["on-1", "on-2", "on-3"], t))].sort()).toEqual(["on-1", "on-2"]);
    expect(await onlineIn(db, "club", t)).toContain("on-2");
    expect(await onlineIn(db, "club", t)).not.toContain("on-1");
    resetPresenceCache();
    expect(await onlineSet(db, ["on-1", "on-2"], t + 61_000)).toEqual(new Set());
    await db.sitePresence.deleteMany({ where: { customerId: { startsWith: "on-" } } });
  });

  it("counts every signed-in visitor on the site (page beacon, last 5 minutes), not only chat readers", async () => {
    const clean = async () => {
      await db.sitePresence.deleteMany({ where: { customerId: { startsWith: "sv-" } } });
      await db.siteVisit.deleteMany({ where: { customerId: { startsWith: "sv-" } } });
    };
    await clean();
    resetPresenceCache();
    const t = Date.now();
    const visit = (customerId: string | null, ago: number) =>
      db.siteVisit.create({ data: { visitorId: "v-" + Math.random(), customerId, landingPath: "/", exitPath: "/", source: "direct", device: "desktop", lastSeenAt: new Date(t - ago) } });
    await visit("sv-browsing", 2 * 60_000); // on the site, chat closed
    await visit("sv-gone", 6 * 60_000); // left more than 5 minutes ago
    await visit(null, 10_000); // signed out: not counted
    await markSeen(db, "sv-reader", "main", t); // chat reader with no page beacon yet
    await visit("sv-reader", 30_000); // and also a visit: counted once
    resetPresenceCache();
    const ids = await onlineIn(db, "main", t, 10_000);
    expect(ids).toContain("sv-browsing");
    expect(ids).toContain("sv-reader");
    expect(ids).not.toContain("sv-gone");
    expect(ids.filter((x) => x === "sv-reader")).toHaveLength(1);
    expect(await onlineIn(db, "club", t, 10_000)).not.toContain("sv-browsing");
    expect([...(await onlineSet(db, ["sv-browsing", "sv-gone"], t))]).toEqual(["sv-browsing"]);
    await clean();
  });
});

describe.skipIf(!url)("live chat", () => {
  let a: { id: string; email: string; frozenAt: Date | null };
  let b: typeof a;
  let staff: typeof a;
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@chat.test" } }, select: { id: true } })).map((c) => c.id);
    await db.siteChatMessage.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteChatMute.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteChatFlag.deleteMany({ where: { customerId: { in: ids } } });
    await db.sitePlayEvent.deleteMany({ where: { customerId: { in: ids } } });
    await db.sitePlayControl.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteSubscriptionPayment.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteSubscription.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteLedger.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteWallet.deleteMany({ where: { customerId: { in: ids } } });
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: SITE_SHOP, customerId: { in: ids } } });
    await db.cardbitProfile.deleteMany({ where: { shop: SITE_SHOP, customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
  };
  const make = async (email: string) => {
    const c = await db.siteCustomer.create({ data: { email } });
    await confirmAge(db, SITE_SHOP, c.id, "prompt");
    return { id: c.id, email, frozenAt: null };
  };
  const prevSubs = process.env.SITE_SUBSCRIPTIONS;
  beforeAll(() => {
    process.env.SITE_SUBSCRIPTIONS = "on";
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    a = await make("a@chat.test");
    b = await make("b@chat.test");
    staff = await make("staff@chat.test");
  });
  afterAll(async () => {
    await wipe();
    process.env.SITE_SUBSCRIPTIONS = prevSubs;
    await db.$disconnect();
  });

  it("posts to the main room with rate limits and hides customer ids", async () => {
    await sendMessage(db, a, "main", "hello", env);
    await expect(sendMessage(db, a, "main", "again", env)).rejects.toMatchObject({ code: "slow_down" });
    await db.siteChatMessage.updateMany({ where: { customerId: a.id }, data: { createdAt: new Date(Date.now() - 10_000) } });
    await expect(sendMessage(db, a, "main", "HELLO", env)).rejects.toMatchObject({ code: "repeat" });
    const msgs = await listMessages(db, await chatAccess(db, b, env), "main");
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ body: "hello", badge: null, canModerate: false });
    expect(JSON.stringify(msgs)).not.toContain(a.id);
  });

  it("keeps the Club room for members and badges them", async () => {
    await expect(sendMessage(db, a, "club", "hi club", env)).rejects.toMatchObject({ code: "club_only" });
    expect(await listMessages(db, await chatAccess(db, a, env), "club")).toEqual([]);
    await startSubscription(db, { customerId: a.id, tier: "pro", provider: "coinflow", providerRef: "chat_sub" });
    await creditSubscriptionPayment(db, { providerRef: "chat_sub", paymentId: "chat_pay", cents: 4999 });
    await sendMessage(db, a, "club", "hi club", env);
    const msgs = await listMessages(db, await chatAccess(db, staff, env), "club");
    expect(msgs[0]).toMatchObject({ badge: "pro", canModerate: true });
  });

  it("lets staff delete and mute; muted and paused accounts can't post", async () => {
    await sendMessage(db, a, "main", "rude", env);
    const id = (await db.siteChatMessage.findFirstOrThrow({ where: { customerId: a.id } })).id;
    await expect(deleteMessage(db, b, id, env)).rejects.toMatchObject({ code: "forbidden" });
    await muteAuthor(db, staff, id, 24, env);
    expect(await listMessages(db, await chatAccess(db, b, env), "main")).toEqual([]);
    await db.siteChatMessage.updateMany({ where: { customerId: a.id }, data: { createdAt: new Date(Date.now() - 10_000) } });
    await expect(sendMessage(db, a, "main", "sorry", env)).rejects.toMatchObject({ code: "muted" });
    await startCoolOff(db, b.id, 24);
    expect(await chatAccess(db, b, env)).toMatchObject({ canRead: false, reason: "paused" });
    await sendMessage(db, staff, "main", "Be kind, everyone.", env);
    expect((await listMessages(db, await chatAccess(db, staff, env), "main"))[0]).toMatchObject({ name: "Cardbit Staff", badge: "staff" });
  });

  it("a staff mute clears messages from hours ago, says what it did, and can be lifted from the list", async () => {
    // Dec 28 2026: Trevor muted someone whose messages were 5 hours old; nothing visibly happened.
    const old = await db.siteChatMessage.create({ data: { room: "main", customerId: a.id, name: "A", body: "five hours ago", createdAt: new Date(Date.now() - 5 * 3_600_000) } });
    await db.siteChatMessage.create({ data: { room: "club", customerId: a.id, name: "A", body: "other room", createdAt: new Date(Date.now() - 3 * 3_600_000) } });
    const ancient = await db.siteChatMessage.create({ data: { room: "main", customerId: a.id, name: "A", body: "two days ago", createdAt: new Date(Date.now() - 48 * 3_600_000) } });
    expect(await muteAuthor(db, staff, old.id, 24, env)).toMatchObject({ banned: false, removed: 2 });
    const seen = await listMessages(db, await chatAccess(db, staff, env), "main");
    expect(seen.map((m) => m.id)).toEqual([ancient.id]);
    expect(seen[0]).toMatchObject({ muted: { banned: false } });
    expect(JSON.stringify(await listMessages(db, await chatAccess(db, b, env), "main"))).not.toContain('"muted"'); // staff only
    const mine = (await mutedList(db, staff, env)).filter((m) => !m.banned);
    expect(JSON.stringify(mine)).not.toContain(a.id);
    await expect(mutedList(db, b, env)).rejects.toMatchObject({ code: "forbidden" });
    await expect(unmuteAuthor(db, b, { id: old.id }, env)).rejects.toMatchObject({ code: "forbidden" });
    const row = await db.siteChatMute.findUniqueOrThrow({ where: { customerId: a.id } });
    await unmuteAuthor(db, staff, { key: mine.find((m) => m.until === row.until.toISOString())!.key }, env);
    await sendMessage(db, a, "main", "back again", env);
  });

  it("staff ban from chat: can read, can't post, until unbanned; staff can't be banned", async () => {
    await sendMessage(db, a, "main", "rude", env);
    const id = (await db.siteChatMessage.findFirstOrThrow({ where: { customerId: a.id } })).id;
    await expect(muteAuthor(db, b, id, "ban", env)).rejects.toMatchObject({ code: "forbidden" });
    await expect(clearMessages(db, b, id, env)).rejects.toMatchObject({ code: "forbidden" });
    await expect(muteAuthor(db, staff, id, 5, env)).rejects.toMatchObject({ code: "bad_hours" });
    expect(await muteAuthor(db, staff, id, "ban", env)).toMatchObject({ banned: true, removed: 1 });
    expect(await chatAccess(db, a, env)).toMatchObject({ canRead: true, banned: true });
    await expect(sendMessage(db, a, "main", "still here", env)).rejects.toThrow(/banned/);
    await unmuteAuthor(db, staff, { id }, env);
    expect(await chatAccess(db, a, env)).toMatchObject({ mutedUntil: null, banned: false });
    const other = await make("staff2@chat.test");
    const env2 = { SITE_STAFF_EMAILS: "staff@chat.test,staff2@chat.test" } as NodeJS.ProcessEnv;
    await sendMessage(db, other, "main", "hello from staff", env2);
    const sid = (await db.siteChatMessage.findFirstOrThrow({ where: { customerId: other.id } })).id;
    await expect(muteAuthor(db, staff, sid, "ban", env2)).rejects.toMatchObject({ code: "staff" });
  });

  it("clears an author's messages without muting them", async () => {
    await sendMessage(db, a, "main", "oops", env);
    const id = (await db.siteChatMessage.findFirstOrThrow({ where: { customerId: a.id } })).id;
    expect(await clearMessages(db, staff, id, env)).toMatchObject({ removed: 1 });
    expect(await chatAccess(db, a, env)).toMatchObject({ mutedUntil: null });
  });

  it("quotes replies, stamps levels, and hides a quote once staff remove the original", async () => {
    await db.cardbitProfile.create({ data: { shop: SITE_SHOP, customerId: a.id, xp: 5000 } });
    await sendMessage(db, a, "main", "Pulled a Snorlax!", env);
    const [orig] = await listMessages(db, await chatAccess(db, b, env), "main");
    expect(orig.level).toBeGreaterThan(1);
    expect(orig.reply).toBeNull();
    await sendMessage(db, b, "main", "Nice one", env, orig.id);
    let rows = await listMessages(db, await chatAccess(db, b, env), "main");
    expect(rows[1]).toMatchObject({ body: "Nice one", level: 1, reply: { id: orig.id, name: orig.name, body: "Pulled a Snorlax!" } });
    await expect(sendMessage(db, b, "club", "x", env, orig.id)).rejects.toThrow(ChatError);
    await deleteMessage(db, staff, orig.id, env);
    rows = await listMessages(db, await chatAccess(db, b, env), "main");
    expect(rows).toHaveLength(1);
    expect(rows[0].reply).toMatchObject({ removed: true, body: null });
    await expect(new Promise((r) => setTimeout(r, 3100)).then(() => sendMessage(db, b, "main", "again", env, orig.id))).rejects.toMatchObject({ code: "reply_gone" });
  });
});
