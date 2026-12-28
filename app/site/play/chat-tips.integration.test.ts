import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TIPS, TIP_PREFIX, postTipIfDue } from "./chat-tips.server";
import { listMessages } from "./chat.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { CARDBIT_SITE: "on", SITE_CHAT: "on" } as NodeJS.ProcessEnv;
const say = (body: string, at: number) => db.siteChatMessage.create({ data: { room: "main", customerId: "tips-cust", name: "Collector", body, createdAt: new Date(at) } });

describe.skipIf(!url)("Cardbit Tips in chat", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await db.siteChatMessage.deleteMany({ where: { room: "main" } });
  });
  afterAll(async () => {
    await db.siteChatMessage.deleteMany({ where: { room: "main" } });
    await db.$disconnect();
  });

  it("posts once per gap, never twice in a row, and rotates", async () => {
    const t0 = Date.now() - 10 * 3_600_000;
    expect(await postTipIfDue(db, env, t0)).toBeNull(); // empty room: nothing to follow
    await say("hi all", t0);
    const first = await postTipIfDue(db, env, t0 + 1000);
    expect(first).toBe(TIPS[0].id);
    // Nobody spoke since: the next one waits even after the gap.
    expect(await postTipIfDue(db, env, t0 + 2 * 3_600_000)).toBeNull();
    await say("pulled a holo", t0 + 2 * 3_600_000);
    // Inside the gap: waits.
    expect(await postTipIfDue(db, env, t0 + 1000 + 30 * 60_000)).toBeNull();
    const second = await postTipIfDue(db, env, t0 + 2 * 3_600_000 + 1000);
    expect(second).toBe(TIPS[1].id);
  });

  it("only one of many simultaneous copies posts", async () => {
    const t = Date.now() - 3_600_000;
    await say("anyone here?", t);
    const results = await Promise.all(Array.from({ length: 8 }, () => postTipIfDue(db, env, t + 1000)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await db.siteChatMessage.count({ where: { customerId: { startsWith: TIP_PREFIX } } })).toBe(1);
  });

  it("is off with SITE_CHAT_TIPS=off and skips the giveaway when entries are off", async () => {
    const t = Date.now() - 3_600_000;
    await say("yo", t);
    expect(await postTipIfDue(db, { ...env, SITE_CHAT_TIPS: "off" }, t + 1000)).toBeNull();
    await db.siteChatMessage.create({ data: { room: "main", customerId: TIP_PREFIX + "missions", name: "Latch", badge: "bot", body: "x", createdAt: new Date(t - 2 * 3_600_000) } });
    await say("yo again", t + 500);
    await db.cardbitGiveawayConfig.deleteMany({ where: { shop: "cardbit-site" } });
    expect(await postTipIfDue(db, { ...env, SITE_WHATNOT_BONUS: "off" }, t + 1000)).toBe("vault"); // giveaway, paused Whatnot bonus, closed Pass and Daily Spins (flag off) skipped
  });

  it("shows tips in chat as Latch with a Learn More link, without a profile", async () => {
    const t = Date.now() - 60_000;
    await say("hello", t - 1000);
    await postTipIfDue(db, env, t);
    const access = { canRead: true as const, staff: false, club: false, tier: null, mutedUntil: null, banned: false };
    const msgs = await listMessages(db, access, "main", "viewer-1");
    const tip = msgs.find((m) => m.badge === "bot")!;
    expect(tip.name).toBe("Latch");
    expect(tip.profile).toBeNull();
    expect(tip.tip).toEqual({ cta: TIPS[0].cta, link: TIPS[0].link });
    expect(msgs.find((m) => m.badge !== "bot")).not.toHaveProperty("tip");
  });
});
