import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { WELCOME_PREFIX, postWelcomeIfDue } from "./chat-welcome.server";
import { postTipIfDue } from "./chat-tips.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { CARDBIT_SITE: "on", SITE_CHAT: "on" } as NodeJS.ProcessEnv;
let n = 0;
const member = (username: string, at: number, extra: Record<string, unknown> = {}) =>
  db.siteCustomer.create({ data: { email: `welcome-${++n}-${Date.now()}@test.local`, username, usernameKey: `wk-${n}-${Date.now()}`, usernameAt: new Date(at), ...extra } });
const clean = async () => {
  await db.siteChatMessage.deleteMany({ where: { room: "main" } });
  await db.siteCustomer.deleteMany({ where: { email: { startsWith: "welcome-" } } });
};

describe.skipIf(!url)("Latch welcomes new usernames in chat", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(clean);
  afterAll(async () => {
    await clean();
    await db.$disconnect();
  });

  it("greets new public names once, batches a burst, waits out the gap, and skips private/on-hold/late names", async () => {
    const t = Date.now();
    expect(await postWelcomeIfDue(db, env, t)).toBeNull(); // nobody new
    await member("AshK", t - 60_000);
    await member("Hidden1", t - 50_000, { profilePublic: false });
    await member("OnHold", t - 40_000, { frozenAt: new Date() });
    await member("OldTimer", t - 2 * 3_600_000);
    expect(await postWelcomeIfDue(db, env, t)).toEqual(["AshK"]);
    const msg = await db.siteChatMessage.findFirst({ where: { customerId: { startsWith: WELCOME_PREFIX } } });
    expect(msg?.name).toBe("Latch");
    expect(msg?.badge).toBe("bot");
    expect(msg?.body).toContain("Welcome to Cardbit, AshK!");
    // Inside the gap: new names wait, then all come together.
    await member("Misty9", t + 10_000);
    await member("Brock7", t + 20_000);
    expect(await postWelcomeIfDue(db, env, t + 30_000)).toBeNull();
    expect(await postWelcomeIfDue(db, env, t + 2 * 60_000 + 1)).toEqual(["Misty9", "Brock7"]);
    const second = await db.siteChatMessage.findFirst({ where: { customerId: { startsWith: WELCOME_PREFIX } }, orderBy: { createdAt: "desc" } });
    expect(second?.body).toContain("Misty9 and Brock7");
    // Never greets the same name twice.
    expect(await postWelcomeIfDue(db, env, t + 10 * 60_000)).toBeNull();
    // A tip never lands right on top of a welcome.
    expect(await postTipIfDue(db, env, t + 10 * 60_000)).toBeNull();
  });

  it("only one of many copies posts, and SITE_CHAT_WELCOME=off stops it", async () => {
    const t = Date.now();
    await member("Gary1", t - 5_000);
    expect(await postWelcomeIfDue(db, { ...env, SITE_CHAT_WELCOME: "off" }, t)).toBeNull();
    const results = await Promise.all(Array.from({ length: 5 }, () => postWelcomeIfDue(db, env, t)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await db.siteChatMessage.count({ where: { customerId: { startsWith: WELCOME_PREFIX } } })).toBe(1);
  });

  it("names up to five, then counts the rest", async () => {
    const { welcomeBody } = await import("./chat-welcome.server");
    expect(welcomeBody(["A1a", "B2b", "C3c", "D4d", "E5e", "F6f", "G7g"])).toBe("Welcome to Cardbit, A1a, B2b, C3c, D4d, E5e and 2 more new collectors! Say hi, everyone! What are you all hoping to pull?");
  });
});
