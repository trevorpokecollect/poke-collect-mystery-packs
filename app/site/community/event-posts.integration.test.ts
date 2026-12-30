import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { statSync } from "node:fs";
import { join } from "node:path";
import { MAX_LEN } from "../play/chat.server";
import { ART_DIR, EVENT_POSTS, eventDiscordMessage, runEventPostEdits, runEventPosts } from "./event-posts.server";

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
        if (!p.chatOnly) expect(eventDiscordMessage(b, "https://cardbit.com").content).toMatch(/^@everyone .* <https:\/\/cardbit\.com>$/s);
      }
      expect(Date.parse(p.at)).toBeLessThan(Date.parse(p.until));
      expect(Date.parse(p.pin.until)).toBeGreaterThan(Date.parse(p.at));
    }
    expect(new Set(EVENT_POSTS.map((p) => p.id)).size).toBe(EVENT_POSTS.length);
  });
  it("has one to four pictures, all in the build and small enough for Discord", () => {
    for (const p of EVENT_POSTS.filter((x) => !x.chatOnly)) {
      expect(p.art.length).toBeGreaterThan(0);
      expect(p.art.length).toBeLessThanOrEqual(4);
      expect(p.art.reduce((n, a) => n + statSync(join(ART_DIR, a)).size, 0)).toBeLessThan(4_000_000);
    }
  });
  it("never says how many boxes there are (Trevor, Dec 25 2026)", () => {
    for (const p of EVENT_POSTS) for (const b of [p.body, p.plain ?? ""]) expect(b).not.toMatch(/\d+ (sealed )?(booster )?box/i);
  });
  it("goes out at the CT times Trevor approved", () => {
    const ct = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" });
    expect(EVENT_POSTS.map((p) => ct(p.at).replace(/\s/g, " "))).toEqual(["Thu 4:05 PM", "Thu 7:45 PM", "Fri 11:05 AM", "Fri 6:05 PM", "Sat 10:05 AM", "Sun 12:05 PM", "Sun 4:05 PM", "Sun 8:05 PM", "Sun 10:30 PM", "Mon 9:05 AM", "Mon 4:05 PM", "Mon 8:05 PM", "Mon 10:00 PM", "Tue 9:05 AM", "Tue 4:05 PM", "Tue 10:00 PM", "Wed 9:05 AM", "Wed 12:06 PM", "Wed 4:05 PM", "Wed 10:00 PM", "Thu 9:05 AM", "Thu 4:05 PM", "Thu 11:05 PM", "Fri 9:05 AM", "Fri 12:06 PM", "Fri 4:05 PM", "Fri 10:00 PM"]);
  });
  it("pings @everyone at most twice a day (Trevor, Dec 26 2026)", () => {
    const days = new Map<string, number>();
    for (const p of EVENT_POSTS) if (p.ping !== false) { const d = new Date(p.at).toLocaleDateString("en-US", { timeZone: "America/Chicago" }); days.set(d, (days.get(d) ?? 0) + 1); }
    expect(Math.max(...days.values())).toBeLessThanOrEqual(2);
  });
  it("holds the Saturday post until one of its chases is on", () => {
    const sat = EVENT_POSTS.find((p) => p.id === "2026-12-26-two-events")!, now = new Date(sat.at);
    const chase = (id: string, startsAt: string, endsAt: string) => ({ SITE_BOX_HUNT: JSON.stringify([{ id, packId: "collector", copyIds: ["c1"], startsAt, endsAt, label: "Umbreon V TAG 10", rounds: 1, bar: false }]) }) as unknown as NodeJS.ProcessEnv;
    expect(sat.live!({} as NodeJS.ProcessEnv, now)).toBe(false);
    expect(sat.live!(chase("chase-2026-12-26-umbreon", "2026-12-26T18:00:00.000Z", "2026-12-26T20:00:00.000Z"), now)).toBe(false);
    expect(sat.live!(chase("chase-2026-12-24-latios", "2026-12-26T16:00:00.000Z", "2026-12-26T18:00:00.000Z"), now)).toBe(false);
    expect(sat.live!(chase("chase-2026-12-26-umbreon", "2026-12-26T16:00:00.000Z", "2026-12-26T18:00:00.000Z"), now)).toBe(true);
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

  it("edits a post that is already up once, in place, with its new words and pictures", async () => {
    const edits = [{ id: merry.id, messageId: "123", until: "2026-12-26T06:00:00Z" }];
    const down = vi.fn(async () => new Response("no", { status: 503 })) as unknown as typeof fetch;
    expect(await runEventPostEdits(db, down, env, at(merry.at, 60), edits)).toEqual([`${merry.id}: discord edit failed (HTTP 503)`]);
    const f = ok();
    const both = await Promise.all([runEventPostEdits(db, f, env, at(merry.at, 61), edits), runEventPostEdits(db, f, env, at(merry.at, 61), edits)]);
    expect(both.flat()).toEqual([`${merry.id}: discord edited`]);
    const [url, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    expect([url, init.method]).toEqual([`${env.DISCORD_ADVENT_WEBHOOK_URL}/messages/123`, "PATCH"]);
    expect(sent(f)[0].content).toBe(eventDiscordMessage(merry.body).content);
    expect(sent(f)[0].attachments).toEqual(merry.art.map((filename, id) => ({ id, filename })));
    expect(pictures(f)[0]).toHaveLength(merry.art.length);
    expect(await runEventPostEdits(db, f, env, at(merry.at, 62), edits)).toEqual([]);
    expect(await runEventPostEdits(db, ok(), env, at("2026-12-26T06:00:00Z"), edits)).toEqual([]);
    expect(await pins()).toHaveLength(0);
  });
  it("a post that can't be edited is left alone", async () => {
    const gone = vi.fn(async () => new Response("no", { status: 404 })) as unknown as typeof fetch;
    const edits = [{ id: merry.id, messageId: "123", until: "2026-12-26T06:00:00Z" }];
    expect(await runEventPostEdits(db, gone, env, at(merry.at, 60), edits)).toEqual([`${merry.id}: discord edit failed (HTTP 404)`]);
    expect(await runEventPostEdits(db, gone, env, at(merry.at, 61), edits)).toEqual([]);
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

  it("holds a Slab Invasion post until the event is live and its named slabs are out of Drafts", async () => {
    const [noon, four, big, last] = EVENT_POSTS.filter((p) => p.slabs), f = ok(), run = (iso: string) => runEventPosts(db, f, env, at(iso, 1));
    const wipe = () => Promise.all([db.siteEvent.deleteMany({ where: { id: "evt_post_slabs" } }), db.siteCopy.deleteMany({ where: { id: { in: big.slabs } } })]);
    await wipe();
    expect((await run(noon.at))[0]).toContain("waiting");
    await db.siteEvent.create({ data: { id: "evt_post_slabs", kind: "slab_invasion", title: "Slab Invasion", multiplier: 1, startsAt: at("2026-12-27T18:00:00Z"), endsAt: at("2026-12-28T06:00:00Z") } });
    expect(await run(noon.at)).toEqual([`${noon.id}: discord posted`, `${noon.id}: pinned`]);
    expect(await run(four.at)).toEqual([`${four.id}: discord posted`, `${four.id}: pinned`]);
    expect(sent(f).map((m) => [m.content.startsWith("@everyone"), m.allowed_mentions.parse])).toEqual([[true, ["everyone"]], [false, []]]);
    for (const id of big.slabs!) await db.siteCopy.create({ data: { id, receiptKey: id, printingKey: id, title: id, game: "pokemon", setName: "Test Set", number: "1/999", name: id, finish: "Holofoil", language: "English", condition: "PSA 10", lookKey: id, faceKey: id, kind: "slab", status: "DRAFT", retailBits: 30_000 } });
    expect((await run(big.at))[0]).toContain("waiting");
    await db.siteCopy.updateMany({ where: { id: { in: big.slabs } }, data: { status: "POOLED" } });
    expect(await run(big.at)).toEqual([`${big.id}: discord posted`, `${big.id}: pinned`]);
    // The last call is pinned in chat, once, and never goes to Discord.
    const before = sent(f).length;
    expect(await run(last.at)).toEqual([`${last.id}: pinned`]);
    expect(await run(last.at)).toEqual([]);
    expect(sent(f)).toHaveLength(before);
    await wipe();
  });

  it("holds the Monday Madness posts until the box is on sale and its free pack promo is live", async () => {
    const [box, packs, last] = ["monday-madness", "free-packs", "last-call"].map((n) => EVENT_POSTS.find((p) => p.id === `2026-12-28-${n}`)!), f = ok();
    const on = { ...env, SITE_MADNESS: "on", SITE_MADNESS_FROM: "2026-12-28T16:00:00-06:00" } as NodeJS.ProcessEnv;
    const run = (iso: string, e = on) => runEventPosts(db, f, e, at(iso, 1));
    const wasActive = (await db.sitePack.findUniqueOrThrow({ where: { id: "madness-box" } })).active;
    const sale = (active: boolean) => db.sitePack.update({ where: { id: "madness-box" }, data: { active } });
    const event = { id: "evt_topup_spin_20261228" };
    const promo = await db.siteEvent.findUniqueOrThrow({ where: event });
    expect([box.at > promo.startsAt.toISOString(), last.pin.until]).toEqual([true, promo.endsAt.toISOString().replace(".000", "")]);
    await sale(true);
    expect((await run(box.at, { ...on, SITE_MADNESS: "off" }))[0]).toContain("waiting");
    expect((await run(box.at, { ...on, SITE_MADNESS: "staff" }))[0]).toContain("waiting");
    await sale(false);
    expect((await run(box.at))[0]).toContain("waiting");
    await sale(true);
    await db.siteEvent.update({ where: event, data: { endsAt: at("2026-12-28T22:01:00Z") } });
    expect((await run(box.at))[0]).toContain("waiting");
    await db.siteEvent.update({ where: event, data: { endsAt: promo.endsAt } });
    expect(sent(f)).toHaveLength(0);
    expect(await run(box.at)).toEqual([`${box.id}: discord posted`, `${box.id}: pinned`]);
    expect(await run(packs.at)).toEqual([`${packs.id}: pinned`]);
    expect(await run(last.at)).toEqual([`${last.id}: pinned`]);
    expect(await run(last.at)).toEqual([]);
    expect(sent(f).map((m) => m.allowed_mentions.parse)).toEqual([["everyone"]]);
    expect((await pins()).map((p) => [p.link, p.endsAt?.toISOString()])).toEqual([["/packs/madness-box", "2026-12-29T02:05:00.000Z"], ["/packs", "2026-12-29T04:00:00.000Z"], ["/packs/madness-box", "2026-12-29T06:00:00.000Z"]]);
    await sale(wasActive);
  });

  it("posts Wednesday's Power Surge once with one ping, and only while its events are live", async () => {
    const [morning, surge, last] = ["morning", "power-surge", "last-call"].map((n) => EVENT_POSTS.find((p) => p.id === `2026-12-30-${n}`)!), f = ok();
    const run = (iso: string) => runEventPosts(db, f, env, at(iso, 1));
    const ids = { id: { in: ["evt_post_xp", "evt_post_surge"] } };
    await db.siteEvent.deleteMany({ where: ids });
    expect((await run(morning.at))[0]).toContain("waiting");
    expect((await run(surge.at))[0]).toContain("waiting");
    await db.siteEvent.create({ data: { id: "evt_post_xp", kind: "double_xp", title: "Double XP", multiplier: 2, startsAt: at("2026-12-30T06:00:00Z"), endsAt: at("2026-12-31T06:00:00Z") } });
    await db.siteEvent.create({ data: { id: "evt_post_surge", kind: "power_surge", title: "Power Surge", multiplier: 1, startsAt: at("2026-12-30T22:00:00Z"), endsAt: at("2026-12-31T06:00:00Z") } });
    expect(await run(morning.at)).toEqual([`${morning.id}: pinned`]);
    expect(await run(surge.at)).toEqual([`${surge.id}: discord posted`, `${surge.id}: pinned`]);
    expect(await run(surge.at)).toEqual([]);
    expect(await run(last.at)).toEqual([`${last.id}: pinned`]);
    expect(sent(f).map((m) => m.allowed_mentions.parse)).toEqual([["everyone"]]);
    await db.siteEvent.deleteMany({ where: ids });
  });

  it("posts Wednesday's double entries once at noon with its picture, and only while the Mew giveaway is on", async () => {
    const p = EVENT_POSTS.find((x) => x.id === "2026-12-30-double-entries")!, f = ok(), T = at(p.at, 1);
    const only = (e: NodeJS.ProcessEnv, now = T) => runEventPosts(db, f, e, now, [p]);
    expect(await only({ ...env, SITE_MEW: "on" }, at("2026-12-30T17:59:00Z"))).toEqual([]);
    expect((await only({ ...env, SITE_MEW: "off" }))[0]).toContain("waiting");
    expect(await only({ ...env, SITE_MEW: "on" })).toEqual([`${p.id}: discord posted`, `${p.id}: pinned`]);
    expect(await only({ ...env, SITE_MEW: "on" })).toEqual([]);
    expect(sent(f).map((m) => m.allowed_mentions.parse)).toEqual([["everyone"]]);
  });

  it("posts the New Year's Eve party twice, and only while the party is on", async () => {
    const [party, last] = ["party", "last-hour"].map((n) => EVENT_POSTS.find((p) => p.id === `2026-12-31-${n}`)!), f = ok();
    const SITE_NYE = JSON.stringify({ id: "nye-2026", startsAt: "2026-12-31T22:00:00Z", endsAt: "2027-01-01T06:00:00Z", big: { bitsPer: 200000, prizes: [] }, sealed: { bitsPer: 80000, copyIds: [] } });
    const run = (iso: string, e: NodeJS.ProcessEnv) => runEventPosts(db, f, e, at(iso, 1));
    expect((await run(party.at, env))[0]).toContain("waiting");
    expect((await run(last.at, env))[0]).toContain("waiting");
    const on = { ...env, SITE_NYE };
    expect(await run(party.at, on)).toEqual([`${party.id}: discord posted`, `${party.id}: pinned`]);
    expect(await run(party.at, on)).toEqual([]);
    expect(await run(last.at, on)).toEqual([`${last.id}: discord posted`, `${last.id}: pinned`]);
    expect(sent(f)).toHaveLength(2);
  });

  it("posts the Friday Five once at noon, and only when customers can buy it", async () => {
    const p = EVENT_POSTS.find((x) => x.id === "2027-01-01-friday-five")!, f = ok();
    const run = (SITE_FRIDAY: string, iso = p.at) => runEventPosts(db, f, { ...env, SITE_FRIDAY, SITE_FRIDAY_FROM: "2027-01-01T12:00:00-06:00" }, at(iso, 1), [p]);
    const row = { kind: "topup_bonus", title: "20%", multiplier: 20, startsAt: at("2027-01-01T06:00:00Z"), endsAt: at("2027-01-02T06:00:00Z") };
    await db.siteEvent.deleteMany({ where: { id: "evt_post_five" } });
    await db.siteEvent.create({ data: { id: "evt_post_five", ...row } });
    const was = await db.sitePack.findUnique({ where: { id: "friday-five" }, select: { active: true } });
    if (was) await db.sitePack.update({ where: { id: "friday-five" }, data: { active: true } });
    else await db.sitePack.create({ data: { id: "friday-five", title: "Friday Five", priceBits: 2500, cardsPerPack: 5, active: true } });
    expect((await run("staff"))[0]).toContain("waiting");
    expect((await run("off"))[0]).toContain("waiting");
    expect(await run("on", "2027-01-01T17:59:00Z")).toEqual([]);
    expect(await run("on")).toEqual([`${p.id}: discord posted`, `${p.id}: pinned`]);
    expect(await run("on")).toEqual([]);
    expect(sent(f).map((m) => m.allowed_mentions.parse)).toEqual([["everyone"]]);
    if (was) await db.sitePack.update({ where: { id: "friday-five" }, data: was });
    else await db.sitePack.delete({ where: { id: "friday-five" } });
    await db.siteEvent.deleteMany({ where: { id: "evt_post_five" } });
  });

  it("posts Friday's Box Hunt once, and only with the hunt and the 20% on", async () => {
    const [morning, box, last] = ["morning", "box-hunt", "last-call"].map((n) => EVENT_POSTS.find((p) => p.id === `2027-01-01-${n}`)!), f = ok();
    const SITE_BOX_HUNT = JSON.stringify([["10pm", "2027-01-02T04"], ["4pm", "2027-01-01T22"], ["6pm", "2027-01-02T00"], ["8pm", "2027-01-02T02"]].map(([t, h]) =>
      ({ id: `box-hunt-2027-01-01-${t}`, packId: "booster-box", copyIds: [`copy-box-${t}`], startsAt: `${h}:00:00.000Z`, endsAt: "2027-01-02T06:00:00.000Z", label: "Box Hunt" })));
    const on = { ...env, SITE_BOX_HUNT }, run = (p: { at: string }, e: NodeJS.ProcessEnv, min = 1) => runEventPosts(db, f, e, at(p.at, min));
    expect((await run(box, on))[0]).toContain("waiting");
    const id = "evt_post_bonus_fri";
    await db.siteEvent.create({ data: { id, kind: "topup_bonus", title: "20% Bonus", multiplier: 1.2, startsAt: at("2027-01-01T06:00:00Z"), endsAt: at("2027-01-02T06:00:00Z") } });
    expect((await run(morning, env))[0]).toContain("waiting");
    expect(await run(morning, on)).toEqual([`${morning.id}: pinned`]);
    expect((await run(box, env))[0]).toContain("waiting");
    expect(await run(box, on)).toEqual([`${box.id}: discord posted`, `${box.id}: pinned`]);
    expect(await run(last, on)).toEqual([`${last.id}: pinned`]);
    expect(sent(f)).toHaveLength(1);
    await db.siteEvent.deleteMany({ where: { id } });
  });

  it("pins Monday morning's note only while the free pack promo, the countdown and the Mew giveaway are on", async () => {
    const p = EVENT_POSTS.find((x) => x.id === "2026-12-28-morning")!, f = ok();
    const on = { ...env, SITE_NEW_YEAR: "on", SITE_MEW: "on" }, event = { id: "evt_topup_spin_20261228" };
    const { startsAt } = await db.siteEvent.findUniqueOrThrow({ where: event });
    await db.siteEvent.update({ where: event, data: { startsAt: at("2026-12-28T22:00:00Z") } });
    expect((await runEventPosts(db, f, on, at(p.at)))[0]).toContain("waiting");
    await db.siteEvent.update({ where: event, data: { startsAt: at("2026-12-28T06:00:00Z") } });
    expect((await runEventPosts(db, f, { ...on, SITE_MEW: "off" }, at(p.at)))[0]).toContain("waiting");
    expect(await runEventPosts(db, f, on, at(p.at))).toEqual([`${p.id}: pinned`]);
    expect((await pins()).at(-1)?.link).toBe("/cardbits?cb_buy=3500");
    expect(sent(f)).toHaveLength(0);
    await db.siteEvent.update({ where: event, data: { startsAt } });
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
