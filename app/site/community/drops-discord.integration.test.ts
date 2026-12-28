import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { drawWindow } from "../../giveaway/rules";
import { SITE_GIVEAWAY_SHOP as shop, setSiteGiveaway } from "../promos/promos.server";
import { giveawayMessage, mythicMessage, packMessage, runDropsDiscord, runGiveawayDiscord } from "./drops-discord.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = {
  DISCORD_GIVEAWAY_WEBHOOK_URL: "https://discord.example/api/webhooks/1/g",
  DISCORD_DROPS_WEBHOOK_URL: "https://discord.example/api/webhooks/2/d",
  DISCORD_DROPS_ROLE_ID: "1234567890",
} as NodeJS.ProcessEnv;
type Sent = { url: string; body: { content: string; embeds: { title?: string; description?: string; image?: { url: string } }[]; allowed_mentions: { parse: string[]; roles?: string[] } } };
const recorder = (status = 200) => {
  const sent: Sent[] = [];
  const f = vi.fn(async (u: string, init: { body: string }) => {
    sent.push({ url: u, body: JSON.parse(init.body) });
    return new Response("{}", { status });
  }) as unknown as typeof fetch;
  return { f, sent };
};

describe("discord drop messages", () => {
  const origin = "https://cardbit.com";
  it("giveaway post has prize, worth, drawing time, entry link and rules; no mass pings", () => {
    const closesAt = new Date("2026-12-12T02:00:00Z");
    const m = giveawayMessage({ kind: "card", title: "Mega Darkrai ex", subtitle: "Japanese · Near Mint", image: "/media/giveaway/p1/v2", bits: 13200 }, { day: "2026-12-11", closesAt }, origin);
    const e = m.embeds[0] as { title: string; description: string; image: { url: string } };
    expect(e.title).toBe("Win Mega Darkrai ex");
    expect(e.description).toContain("Worth **13,200 Cardbits**");
    expect(e.description).toContain(`<t:${closesAt.getTime() / 1000}:F>`);
    expect(e.description).toContain("https://cardbit.com/?giveaway=open");
    expect(e.description).toContain("No purchase necessary");
    expect(e.description).toContain("https://cardbit.com/official-rules");
    expect(e.image.url).toBe("https://cardbit.com/media/giveaway/p1/v2");
    expect(m.allowed_mentions).toEqual({ parse: [] });
    const bits = giveawayMessage({ kind: "bits", title: "10,000 Cardbits", subtitle: null, image: null, bits: 10000 }, { day: "2026-12-11", closesAt }, origin, "999999");
    expect((bits.embeds[0] as { description: string }).description).not.toContain("Worth");
    expect(bits.content.startsWith("<@&999999>")).toBe(true);
    expect(bits.allowed_mentions).toEqual({ parse: [], roles: ["999999"] });
    const long = giveawayMessage({ kind: "card", title: "Charizard VMAX SV107/SV122 · Holofoil (Shining Fates: Shiny Vault)", subtitle: null, image: null, bits: 11200 }, { day: "2026-12-11", closesAt }, origin);
    expect((long.embeds[0] as { title: string }).title).toBe("Win Charizard VMAX");
  });
  it("pack and mythic posts carry no card values", () => {
    const p = packMessage({ id: "grail", title: "Grail Pack", priceBits: 6500, cardsPerPack: 1, style: "pack", limitedUntil: new Date("2026-12-26T06:00:00Z"), limitedLabel: "Limited" }, origin, null, null);
    expect(p.content).toContain("Grail Pack");
    expect((p.embeds[0] as { description: string }).description).toContain("6,500 Cardbits");
    expect((p.embeds[0] as { description: string }).description).toContain("<t:1798264800:F>");
    const m = mythicMessage({ id: "gold", title: "Gold Pack" }, [{ name: "Umbreon VMAX", setName: "Evolving Skies", image: "https://x.example/a.jpg" }], origin);
    expect(JSON.stringify(m)).not.toMatch(/\$|retail|market/i);
    expect(m.embeds[0].title).toBe("1 New Mythic Card in the Gold Pack");
  });
});

describe.skipIf(!url)("discord giveaway + drops posts", () => {
  let n = 0;
  const copy = (retailBits: number, extra: Record<string, unknown> = {}) =>
    db.siteCopy.create({
      data: {
        receiptKey: "dropsdc:" + ++n, printingKey: "dd-pk-" + n, title: "Umbreon VMAX " + n, game: "pokemon", setName: "Evolving Skies",
        number: "215", name: "Umbreon VMAX", finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: "l" + n, faceKey: "f" + n,
        status: "POOLED", retailBits, ...extra,
      },
    });
  beforeEach(async () => {
    await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:discord-drops:" } } });
    const ids = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "dropsdc:" } }, select: { id: true } })).map((c) => c.id);
    await db.siteCopyEvent.deleteMany({ where: { copyId: { in: ids } } });
    await db.siteCopy.deleteMany({ where: { id: { in: ids } } });
    await db.siteRestock.deleteMany({ where: { packId: { startsWith: "dd-" } } });
    await db.siteEvent.deleteMany({ where: { title: { startsWith: "DD " } } });
    await db.sitePack.deleteMany({ where: { id: { startsWith: "dd-" } } });
    for (const t of [db.cardbitGiveawayEvent, db.cardbitGiveawayRound, db.cardbitGiveawayConfig] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }[])
      await t.deleteMany({ where: { shop } });
  });
  afterAll(async () => { await db.$disconnect(); });

  it("posts each Daily Giveaway drawing once, retries a failed send, and skips the last hour", async () => {
    const now = new Date(drawWindow(new Date()).opensAt.getTime() + 5 * 60_000); // 8:05 PM CT
    expect(await runGiveawayDiscord(db, recorder().f, env, now)).toBe("entries-off");
    await setSiteGiveaway(db, "test", { enabled: true, rulesUrl: "https://cardbit.com/official-rules", freeInstructions: "Mail a postcard." });
    const bad = recorder(500);
    expect(await runGiveawayDiscord(db, bad.f, env, now)).toBe("already-posted-or-failed");
    const ok = recorder();
    const results = await Promise.all([runGiveawayDiscord(db, ok.f, env, now), runGiveawayDiscord(db, ok.f, env, now)]);
    expect(results.filter((r) => r === "posted")).toHaveLength(1);
    expect(ok.sent).toHaveLength(1);
    expect(ok.sent[0].url).toBe("https://discord.example/api/webhooks/1/g?wait=true");
    expect(ok.sent[0].body.embeds[0].title).toMatch(/^Win /);
    expect(await runGiveawayDiscord(db, ok.f, env, new Date(now.getTime() + 60 * 60_000))).toBe("already-posted");
    // Next day's drawing in its last hour: not announced.
    const late = new Date(drawWindow(now).closesAt.getTime() + 23.5 * 60 * 60_000);
    expect(await runGiveawayDiscord(db, ok.f, env, late)).toBe("too-late");
    expect(await runGiveawayDiscord(db, ok.f, { ...env, SITE_DISCORD_GIVEAWAY: "off" }, now)).toBe("off");
  });

  it("drops: seeds what's live, then posts new packs, first-time Mythic restocks and new events once", async () => {
    const t0 = new Date();
    await db.sitePack.create({ data: { id: "dd-old", title: "DD Old Pack", priceBits: 1000, active: true } });
    expect((await runDropsDiscord(db, recorder().f, env, t0)).state).toBe("seeded");

    const ladder = [{ name: "Common", min: 0 }, { name: "Mythic", min: 20000 }];
    await db.sitePack.create({ data: { id: "dd-new", title: "DD Grail Pack", priceBits: 6500, active: false, tierRules: ladder } });
    const t1 = new Date(t0.getTime() + 60_000);
    // Staff Test / switched-off packs stay quiet.
    let r = recorder();
    await runDropsDiscord(db, r.f, env, t1);
    expect(r.sent.filter((s) => s.body.content.includes("DD "))).toHaveLength(0);

    await db.sitePack.update({ where: { id: "dd-new" }, data: { active: true } });
    const fresh = await copy(30000, { packId: "dd-new" });
    const moved = await copy(40000, { packId: "dd-new" });
    const cheap = await copy(500, { packId: "dd-new" });
    await db.siteCopyEvent.create({ data: { copyId: fresh.id, fromStatus: "DRAFT", toStatus: "POOLED", actor: "staff", reason: "restock" } });
    await db.siteCopyEvent.createMany({ data: [1, 2].map(() => ({ copyId: moved.id, fromStatus: "DRAFT", toStatus: "POOLED", actor: "staff", reason: "shuffle" })) });
    await db.siteRestock.create({
      data: { packId: "dd-new", status: "LIVE", version: 2, poolHash: "x", addIds: [fresh.id, moved.id, cheap.id], tiers: { Mythic: 2, Common: 1 }, tierRules: ladder, liveAt: new Date(t1.getTime() + 1000) },
    });
    await db.siteEvent.create({ data: { kind: "double_xp", title: "DD Double XP Weekend", startsAt: new Date(t1.getTime() + 1000), endsAt: new Date(t1.getTime() + 86_400_000) } });
    // The old pack (on sale before seeding) gets its Starting Pool baseline later, with a Mythic in it: not a restock.
    const oldMythic = await copy(50000, { packId: "dd-old" });
    await db.siteCopyEvent.create({ data: { copyId: oldMythic.id, fromStatus: "DRAFT", toStatus: "POOLED", actor: "staff", reason: "old intake" } });
    await db.siteRestock.create({
      data: { packId: "dd-old", status: "LIVE", version: 1, note: "Starting Pool", poolHash: "y", addIds: [oldMythic.id], tiers: { Mythic: 1 }, tierRules: ladder, liveAt: new Date(t1.getTime() + 1000) },
    });

    const t2 = new Date(t1.getTime() + 120_000);
    r = recorder();
    await runDropsDiscord(db, r.f, env, t2);
    const mine = r.sent.filter((s) => JSON.stringify(s.body).includes("DD "));
    expect(mine.every((s) => s.url === "https://discord.example/api/webhooks/2/d?wait=true")).toBe(true);
    const pack = mine.find((s) => s.body.content.includes("**DD Grail Pack** is live"));
    expect(pack?.body.content.startsWith("<@&1234567890>")).toBe(true);
    expect(pack?.body.allowed_mentions).toEqual({ parse: [], roles: ["1234567890"] });
    // A brand-new pack posts only "New pack": its launch pool is not also a Mythic restock (Dec 11 2026 fix).
    expect(mine.find((s) => s.body.content.includes("Mythic restock"))).toBeUndefined();
    expect(mine.find((s) => s.body.content.includes("DD Double XP Weekend"))).toBeTruthy();
    expect(mine.find((s) => s.body.content.includes("DD Old Pack"))).toBeUndefined();
    expect(mine).toHaveLength(2);

    r = recorder();
    await runDropsDiscord(db, r.f, env, new Date(t2.getTime() + 120_000));
    expect(r.sent.filter((s) => JSON.stringify(s.body).includes("DD "))).toHaveLength(0);

    // A real restock after the launch: only first-time Mythics count (the shuffled one isn't new).
    const t3 = new Date(t2.getTime() + 300_000);
    const later = await copy(35000, { packId: "dd-new" });
    await db.siteCopyEvent.create({ data: { copyId: later.id, fromStatus: "DRAFT", toStatus: "POOLED", actor: "staff", reason: "restock" } });
    await db.siteRestock.create({
      data: { packId: "dd-new", status: "LIVE", version: 3, poolHash: "z", addIds: [later.id, moved.id], tiers: { Mythic: 2 }, tierRules: ladder, liveAt: new Date(t3.getTime() - 1000) },
    });
    r = recorder();
    await runDropsDiscord(db, r.f, env, t3);
    const third = r.sent.filter((s) => JSON.stringify(s.body).includes("DD "));
    expect(third).toHaveLength(1);
    expect(third[0].body.content).toContain("Mythic restock");
    expect(third[0].body.embeds[0].title).toBe("1 New Mythic Card in the DD Grail Pack");
  });

  it("drops: the all-day $35 Free Pack starts at midnight and is announced at 9:05 AM CT, once", async () => {
    const id = "evt_topup_spin_20261228"; // from its migration
    const key = { where: { key: { endsWith: "event:" + id } } };
    await db.appValue.deleteMany(key);
    const about = async (iso: string) => {
      const r = recorder();
      await runDropsDiscord(db, r.f, env, new Date(iso));
      return r.sent.filter((s) => JSON.stringify(s.body).includes("Free Pack for Every $35")).length;
    };
    await about("2026-12-28T05:00:00Z"); // the first run only remembers what is live
    expect(await about("2026-12-28T06:25:00Z")).toBe(0);
    expect(await about("2026-12-28T15:04:00Z")).toBe(0);
    expect(await about("2026-12-28T15:05:00Z")).toBe(1);
    expect(await about("2026-12-28T15:07:00Z")).toBe(0);
    await db.appValue.deleteMany(key);
  });
});
