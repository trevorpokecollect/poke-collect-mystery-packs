import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { statSync } from "node:fs";
import { join } from "node:path";
import { MAX_LEN } from "../play/chat.server";
import { ART_DIR, EVENT_POSTS, eventDiscordMessage, runEventPosts } from "./event-posts.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const [golden, lastCall, merry, boxHunt] = EVENT_POSTS;
const xmas = JSON.stringify({ id: "test-eve", startsAt: "2026-12-24T22:00:00Z", endsAt: "2026-12-25T06:00:00Z", drop: { count: 1, bitsPer: 1000, copyIds: ["copy-one"] } });
const hunt = JSON.stringify([{ id: "box-hunt-2026-12-25", packId: "holiday", copyIds: ["copy-box-1"], startsAt: "2026-12-26T00:00:00.000Z", endsAt: "2026-12-26T04:00:00.000Z", label: "Box Hunt" }]);
const env = { DISCORD_ADVENT_WEBHOOK_URL: "https://discord.example/api/webhooks/1/x", SITE_XMAS_EVE: xmas, SITE_BOX_HUNT: hunt } as unknown as NodeJS.ProcessEnv;
const ok = () => vi.fn(async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
const sent = (f: typeof fetch) => (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.map((c) => JSON.parse((c[1].body as FormData).get("payload_json") as string));
const pictures = (f: typeof fetch) => (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.map((c) => [...(c[1].body as FormData).entries()].filter(([k]) => k.startsWith("files[")).map(([, v]) => v as File));
const at = (iso: string, min = 0) => new Date(Date.parse(iso) + min * 60_000);

describe("event post copy", () => {
  it("fits a chat pin, sits inside its window and links to cardbit.com", () => {
    for (const p of EVENT_POSTS) {
      for (const b of [p.body, p.plain ?? p.body]) {
        expect([...b].length).toBeLessThanOrEqual(MAX_LEN);
        expect(eventDiscordMessage(b, "https://cardbit.com").content).toMatch(/^@everyone .* <https:\/\/cardbit\.com>$/s);
      }
      expect(Date.parse(p.at)).toBeLessThan(Date.parse(p.until));
      expect(Date.parse(p.pin.until)).toBeGreaterThan(Date.parse(p.at));
    }
    expect(new Set(EVENT_POSTS.map((p) => p.id)).size).toBe(EVENT_POSTS.length);
  });
  it("has one to four pictures, all in the build and small enough for Discord", () => {
    for (const p of EVENT_POSTS) {
      expect(p.art.length).toBeGreaterThan(0);
      expect(p.art.length).toBeLessThanOrEqual(4);
      expect(p.art.reduce((n, a) => n + statSync(join(ART_DIR, a)).size, 0)).toBeLessThan(4_000_000);
    }
  });
  it("goes out at the CT times Trevor approved", () => {
    const ct = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" });
    expect(EVENT_POSTS.map((p) => ct(p.at).replace(/\s/g, " "))).toEqual(["Thu 4:05 PM", "Thu 7:45 PM", "Fri 11:05 AM", "Fri 6:05 PM"]);
  });
});

describe.skipIf(!url)("event posts", () => {
  beforeEach(async () => {
    await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:event-post:" } } });
    await db.siteChatMessage.deleteMany({});
    await db.siteChatAnnouncement.deleteMany({});
  });
  afterAll(async () => { await db.$disconnect(); });
  const pins = () => db.siteChatAnnouncement.findMany({ orderBy: { createdAt: "asc" } });

  it("posts once to Discord and chat, with the pin ending on time", async () => {
    const f = ok();
    expect(await runEventPosts(db, f, env, at(golden.at, -1))).toEqual([]);
    const both = await Promise.all([runEventPosts(db, f, env, at(golden.at)), runEventPosts(db, f, env, at(golden.at))]);
    expect(both.flat().sort()).toEqual([`${golden.id}: discord posted`, `${golden.id}: pinned`]);
    expect(await runEventPosts(db, f, env, at(golden.at, 2))).toEqual([]);
    expect(sent(f)).toHaveLength(1);
    expect(sent(f)[0].allowed_mentions).toEqual({ parse: ["everyone"] });
    expect(pictures(f)[0].map((x) => [x.name, x.type])).toEqual(golden.art.map((a) => [a, "image/jpeg"]));
    expect(pictures(f)[0].every((x) => x.size > 20_000)).toBe(true);
    const p = await pins();
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ body: golden.body, rooms: ["main", "club"], link: "/packs", linkLabel: "Open a Pack" });
    expect(p[0].endsAt?.toISOString()).toBe("2026-12-25T06:00:00.000Z");
  });

  it("waits until the event is live, and never posts late", async () => {
    const f = ok();
    expect((await runEventPosts(db, f, { ...env, SITE_XMAS_EVE: "" }, at(golden.at)))[0]).toContain("waiting");
    expect((await runEventPosts(db, f, { ...env, SITE_BOX_HUNT: "" }, at(boxHunt.at)))[0]).toContain("waiting");
    expect(sent(f)).toHaveLength(0);
    expect(await runEventPosts(db, f, env, new Date(golden.until))).toEqual([]);
    expect(await runEventPosts(db, f, { ...env, SITE_EVENT_POSTS: "off" }, at(merry.at))).toEqual([]);
    expect(await runEventPosts(db, f, env, at(boxHunt.at))).toHaveLength(2);
  });

  it("tries again after Discord refuses, without pinning twice", async () => {
    const bad = vi.fn(async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    expect(await runEventPosts(db, bad, env, at(merry.at))).toEqual([`${merry.id}: discord failed`, `${merry.id}: pinned`]);
    const f = ok();
    expect(await runEventPosts(db, f, env, at(merry.at, 1))).toEqual([`${merry.id}: discord posted`]);
    expect(await pins()).toHaveLength(1);
  });

  it("drops the card names when a named chase isn't loaded, and replaces the earlier pin", async () => {
    const f = ok();
    await runEventPosts(db, f, env, at(golden.at));
    await runEventPosts(db, f, env, at(lastCall.at));
    expect(sent(f)[1].content).toContain("Chase Frenzy starts at 8 too. <https://cardbit.com>");
    const p = await pins();
    expect(p.map((x) => Boolean(x.endedAt))).toEqual([true, false]);
    expect(p[1].endsAt?.toISOString()).toBe("2026-12-25T02:02:00.000Z");
  });
});
