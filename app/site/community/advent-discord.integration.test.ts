import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { adventDoorMessage, runAdventDiscord } from "./advent-discord.server";
import { setHolidaySettings } from "../promos/holiday.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { DISCORD_ADVENT_WEBHOOK_URL: "https://discord.example/api/webhooks/1/x" } as NodeJS.ProcessEnv;
const ok = () => vi.fn(async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;

describe("advent discord copy", () => {
  it("has a post with door art for every door Dec 8-25", () => {
    for (let d = 8; d <= 25; d++) {
      const m = adventDoorMessage(d, "https://cardbit.com")!;
      expect(m.content).toContain(`Door ${d}`);
      expect(m.content).toContain("https://cardbit.com/holiday");
      expect(m.embeds[0].image.url).toBe(`https://cardbit.com/site/img/holiday/discord/door-${d}.jpg`);
    }
    expect(adventDoorMessage(26)).toBeNull();
  });
});

describe.skipIf(!url)("advent discord post", () => {
  beforeEach(async () => {
    await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:advent-discord:" } } });
    await db.appValue.deleteMany({ where: { key: "cardbit-site:holiday" } });
    await setHolidaySettings(db, "test", { advent: true, mega: true, level: "standard" });
  });
  afterAll(async () => { await db.$disconnect(); });

  it("posts once a day from 9 AM CT, retries after a failure, and stays quiet when off", async () => {
    const early = new Date("2026-12-08T14:30:00Z"); // 8:30 AM CT
    const nine = new Date("2026-12-08T15:05:00Z"); // 9:05 AM CT
    const f = ok();
    expect(await runAdventDiscord(db, f, env, early)).toBe("not-due");
    const bad = vi.fn(async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    expect(await runAdventDiscord(db, bad, env, nine)).toBe("failed");
    const [a, b] = await Promise.all([runAdventDiscord(db, f, env, nine), runAdventDiscord(db, f, env, nine)]);
    expect([a, b].sort()).toEqual(["already-posted", "posted"]);
    expect(f).toHaveBeenCalledTimes(1);
    const body = JSON.parse((f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0][1].body as string);
    expect(body.content).toContain("Door 8");
    expect(await runAdventDiscord(db, f, env, new Date("2026-12-08T23:00:00Z"))).toBe("already-posted");
    expect(await runAdventDiscord(db, f, { ...env, SITE_DISCORD_ADVENT: "off" }, new Date("2026-12-09T15:05:00Z"))).toBe("off");
    await setHolidaySettings(db, "test", { advent: false });
    expect(await runAdventDiscord(db, f, env, new Date("2026-12-09T15:05:00Z"))).toBe("advent-off");
    expect(await runAdventDiscord(db, f, env, new Date("2026-12-26T15:05:00Z"))).toBe("advent-off");
  });
});
