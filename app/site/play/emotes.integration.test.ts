import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmAge } from "../../lib/cardbit-age.server";
import { SITE_SHOP } from "../rewards/rewards.server";
import { ChatError, listMessages, chatAccess, reactToMessage, sendEmote, sendMessage } from "./chat.server";
import { EmoteError, buyEmote, emoteView, pullReactions, reactToPulls } from "./emotes.server";
import { biggestHitsToday, chatPulls, recentPulls } from "../store/store.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe.skipIf(!url)("emote reactions (Dec 1 2026)", () => {
  type V = { id: string; email: string; frozenAt: Date | null };
  let a: V, b: V;
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@emote.test" } }, select: { id: true } })).map((c) => c.id);
    const msgs = (await db.siteChatMessage.findMany({ where: { customerId: { in: ids } }, select: { id: true } })).map((m) => m.id);
    await db.siteChatReaction.deleteMany({ where: { OR: [{ customerId: { in: ids } }, { messageId: { in: msgs } }] } });
    await db.siteChatMessage.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteChatMute.deleteMany({ where: { customerId: { in: ids } } });
    await db.sitePullReaction.deleteMany({ where: { customerId: { in: ids } } });
    const opens = (await db.siteOpening.findMany({ where: { customerId: { in: ids } }, select: { id: true } })).map((o) => o.id);
    await db.siteCopy.deleteMany({ where: { openingId: { in: opens } } });
    await db.sitePull.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteOpening.deleteMany({ where: { id: { in: opens } } });
    await db.siteEmoteUnlock.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteMissionClaim.deleteMany({ where: { customerId: { in: ids } } });
    await db.cardbitSparkTxn.deleteMany({ where: { shop: SITE_SHOP, customerId: { in: ids } } });
    await db.cardbitSparkWallet.deleteMany({ where: { shop: SITE_SHOP, customerId: { in: ids } } });
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: SITE_SHOP, customerId: { in: ids } } });
    await db.cardbitProfile.deleteMany({ where: { shop: SITE_SHOP, customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
  };
  const make = async (email: string): Promise<V> => {
    const c = await db.siteCustomer.create({ data: { email } });
    await confirmAge(db, SITE_SHOP, c.id, "prompt");
    return { id: c.id, email, frozenAt: null };
  };
  let n = 0;
  const pull = async (owner: V, opts: { demo?: boolean; revealed?: boolean; tier?: string; minutesAgo?: number } = {}) => {
    const at = new Date(Date.now() - (opts.minutesAgo ?? 0) * 60_000), tier = opts.tier ?? "Epic";
    const o = await db.siteOpening.create({ data: { customerId: owner.id, packId: "emote-test-pack", priceBits: opts.demo ? 0 : 1000, demo: !!opts.demo, revealedAt: opts.revealed === false ? null : at } });
    const c = await db.siteCopy.create({
      data: {
        receiptKey: `emote-test:${Date.now()}:${n++}`, printingKey: "pk-emote", title: "Test Card", game: "pokemon", setName: "Test", number: "1/1", name: "Test Card", finish: "holo",
        language: "English", condition: "Near Mint", lookKey: "lk", faceKey: "fk", status: "VAULTED", ownerId: owner.id, openingId: o.id, demo: !!opts.demo, pulledTier: tier,
      },
    });
    await db.sitePull.create({ data: { openingId: o.id, copyId: c.id, customerId: owner.id, tier, language: "English", era: "Modern" } });
    return c.id;
  };
  const prevSparks = process.env.CARDBIT_SPARKS, prevChat = process.env.SITE_CHAT, prevSite = process.env.CARDBIT_SITE;
  beforeAll(() => {
    process.env.CARDBIT_SPARKS = "on";
    process.env.CARDBIT_SITE = "on";
    process.env.SITE_CHAT = "on";
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    a = await make("a@emote.test");
    b = await make("b@emote.test");
  });
  afterAll(async () => {
    await wipe();
    const put = (k: string, v: string | undefined) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
    put("CARDBIT_SPARKS", prevSparks); put("CARDBIT_SITE", prevSite); put("SITE_CHAT", prevChat);
    await db.$disconnect();
  });

  it("sends an emote message as the sender's BitBot and refuses locked emotes", async () => {
    await db.cardbitProfile.create({ data: { shop: SITE_SHOP, customerId: a.id, iconId: "zappix-lol", xp: 0 } });
    await sendEmote(db, a, "main", "hype");
    const access = await chatAccess(db, b);
    const msgs = await listMessages(db, access, "main", b.id);
    const m = msgs.find((x) => x.emote)!;
    expect(m.emote).toMatchObject({ id: "hype", art: "zappix-hype" });
    expect(m.body).toBe("");
    expect(m.iconId).toBe("zappix~aura"); // the old emote icon shows as the character with the default idle animation
    await expect(sendEmote(db, a, "main", "lol")).rejects.toMatchObject({ code: "locked" });
    await expect(sendEmote(db, a, "main", "nope")).rejects.toBeInstanceOf(ChatError);
  });

  it("paces emotes with messages and blocks muted collectors", async () => {
    await sendEmote(db, a, "main", "love");
    await expect(sendEmote(db, a, "main", "love")).rejects.toMatchObject({ code: "slow_down" });
    await db.siteChatMute.create({ data: { customerId: b.id, until: new Date(Date.now() + 3_600_000), byEmail: "staff@emote.test" } });
    await expect(sendEmote(db, b, "main", "hype")).rejects.toMatchObject({ code: "muted" });
    const msg = await db.siteChatMessage.findFirstOrThrow({ where: { customerId: a.id } });
    await expect(reactToMessage(db, b, "main", msg.id, "hype")).rejects.toMatchObject({ code: "muted" });
  });

  it("reacts to messages once per person (change, clear) and shows the viewer's pill", async () => {
    await sendMessage(db, a, "main", "Look at my pull!", { SITE_CHAT_AI: "off" } as NodeJS.ProcessEnv);
    const msg = await db.siteChatMessage.findFirstOrThrow({ where: { customerId: a.id } });
    await reactToMessage(db, b, "main", msg.id, "hype");
    await reactToMessage(db, a, "main", msg.id, "hype");
    await reactToMessage(db, b, "main", msg.id, "love"); // replaces b's Hype
    let m = (await listMessages(db, await chatAccess(db, b), "main", b.id)).find((x) => x.id === msg.id)!;
    expect(m.reactions.map((r) => [r.emote, r.n, r.mine])).toEqual([["hype", 1, false], ["love", 1, true]]);
    await reactToMessage(db, b, "main", msg.id, null);
    m = (await listMessages(db, await chatAccess(db, b), "main", b.id)).find((x) => x.id === msg.id)!;
    expect(m.reactions.map((r) => r.emote)).toEqual(["hype"]);
    await expect(reactToMessage(db, b, "main", msg.id, "cool")).rejects.toMatchObject({ code: "locked" });
    await expect(reactToMessage(db, b, "club", msg.id, "hype")).rejects.toMatchObject({ code: "club_only" });
  });

  it("stores the owner's results-screen reaction on their pulls and lets others react to one pull", async () => {
    const c1 = await pull(a), c2 = await pull(a);
    await reactToPulls(db, a, [c1, c2], "sad");
    await reactToPulls(db, b, c1, "love");
    await expect(reactToPulls(db, b, [c1, c2], "love")).rejects.toMatchObject({ code: "bad_id" }); // not theirs
    const r = await pullReactions(db, [c1, c2], b.id);
    expect(r.get(c1)).toMatchObject({ owner: { emote: "sad", art: "latch-sad" }, total: 2 });
    expect(r.get(c1)!.pills.find((p) => p.emote === "love")!.mine).toBe(true);
    expect(r.get(c2)).toMatchObject({ owner: { emote: "sad" }, total: 1 });
    const feed = await recentPulls(db, 24, "emote-test-pack");
    expect(feed.find((p) => p.id === c1)!.reactions).toMatchObject({ owner: { emote: "sad" }, total: 2 });
    await reactToPulls(db, a, [c1, c2], null);
    expect((await pullReactions(db, [c2])).get(c2)).toBeUndefined();
  });

  it("keeps one reaction per collector per pull, marks the viewer's own, and shows counts on Biggest Hits Today", async () => {
    const c1 = await pull(a);
    await db.siteCopy.update({ where: { id: c1 }, data: { retailBits: 9_000_000, image: "https://example.com/c.jpg" } });
    await Promise.all([reactToPulls(db, b, c1, "love"), reactToPulls(db, b, c1, "love")]); // double tap
    await reactToPulls(db, b, c1, "hype"); // changed their mind
    const seen = (await pullReactions(db, [c1], b.id)).get(c1)!;
    expect(seen).toMatchObject({ owner: null, total: 1, mine: "hype" });
    expect(seen.pills.map((p) => [p.emote, p.n])).toEqual([["hype", 1]]);
    expect((await pullReactions(db, [c1], a.id)).get(c1)!.mine).toBeNull();
    const hit = (await biggestHitsToday(db, 12)).find((p) => p.id === c1)!;
    expect(hit.reactions).toMatchObject({ owner: null, total: 1 });
    expect(JSON.stringify(hit.reactions)).not.toContain(b.id); // counts only, never who
    await reactToPulls(db, b, c1, null);
    expect((await biggestHitsToday(db, 12)).find((p) => p.id === c1)!.reactions).toBeNull();
  });

  it("starts a re-pulled card with no reactions: the last pull's never carry over", async () => {
    const id = await pull(a, { tier: "Mythic", minutesAgo: 30 });
    await reactToPulls(db, a, id, "hype");
    await reactToPulls(db, b, id, "love");
    await db.sitePullReaction.updateMany({ where: { copyId: id }, data: { createdAt: new Date(Date.now() - 20 * 60_000) } });
    expect((await pullReactions(db, [id], b.id)).get(id)).toMatchObject({ total: 2, mine: "love" });
    // a sells it back and b pulls the same physical card a moment ago: same copy id, new opening
    const o = await db.siteOpening.create({ data: { customerId: b.id, packId: "emote-test-pack", priceBits: 1000, revealedAt: new Date(Date.now() - 1000) } });
    await db.siteCopy.update({ where: { id }, data: { openingId: o.id, ownerId: b.id } });
    await db.sitePull.create({ data: { openingId: o.id, copyId: id, customerId: b.id, tier: "Mythic", language: "English", era: "Modern" } });
    expect((await pullReactions(db, [id], b.id)).get(id)).toBeUndefined();
    expect((await recentPulls(db, 24, "emote-test-pack")).find((p) => p.id === id)!.reactions).toBeNull();
    const chat = (await chatPulls(db)).filter((p) => p.id === id);
    expect(chat).toHaveLength(1); // its newest pull only
    expect(chat[0]).toMatchObject({ tier: "Mythic", reactions: null, at: o.revealedAt!.toISOString() });
    await reactToPulls(db, a, id, "sad"); // a reacts again: replaces the old row and counts for the new pull
    expect((await pullReactions(db, [id], a.id)).get(id)).toMatchObject({ owner: null, total: 1, mine: "sad" });
  });

  it("keeps Mythics in chat for an hour and Epics and Legendaries for 10 minutes, however busy Live Pulls is", async () => {
    const mythic = await pull(a, { tier: "Mythic", minutesAgo: 50 }), old = await pull(a, { tier: "Mythic", minutesAgo: 70 });
    const epic = await pull(a, { minutesAgo: 8 }), oldEpic = await pull(a, { minutesAgo: 15 }), legendary = await pull(a, { tier: "Legendary", minutesAgo: 2 });
    const demo = await pull(a, { tier: "Mythic", demo: true }), sealed = await pull(a, { tier: "Mythic", revealed: false });
    const rares: string[] = [];
    for (let i = 0; i < 25; i++) rares.push(await pull(a, { tier: "Rare" }));
    await reactToPulls(db, b, mythic, "love");
    const mine = new Set([mythic, old, epic, oldEpic, legendary, demo, sealed, ...rares]);
    const chat = (await chatPulls(db)).filter((p) => mine.has(p.id));
    expect(chat.map((p) => p.id)).toEqual([legendary, epic, mythic]);
    expect(chat[2].reactions).toMatchObject({ total: 1 });
    expect(JSON.stringify(chat)).not.toContain(a.id); // never who pulled it
    expect((await recentPulls(db, 24, "emote-test-pack")).some((p) => p.id === mythic)).toBe(false); // why chat needs its own feed
  });

  it("never takes reactions on demo or unrevealed pulls", async () => {
    const demo = await pull(a, { demo: true }), sealed = await pull(a, { revealed: false });
    await expect(reactToPulls(db, a, demo, "hype")).rejects.toMatchObject({ code: "gone" });
    await expect(reactToPulls(db, a, sealed, "hype")).rejects.toMatchObject({ code: "gone" });
  });

  it("sells the Spark Shop emote once per request, never twice, and checks the price and balance", async () => {
    const rid = "req_emote_test_000001";
    await expect(buyEmote(db, a.id, "shock", 2500, rid)).rejects.toMatchObject({ code: "short" });
    await db.cardbitSparkWallet.create({ data: { shop: SITE_SHOP, customerId: a.id, balance: 3000 } });
    await expect(buyEmote(db, a.id, "shock", 100, rid)).rejects.toMatchObject({ code: "price_changed" });
    await expect(buyEmote(db, a.id, "hype", 0, rid)).rejects.toBeInstanceOf(EmoteError);
    const [x, y] = await Promise.all([buyEmote(db, a.id, "shock", 2500, rid), buyEmote(db, a.id, "shock", 2500, rid)]);
    expect([x.replay, y.replay].sort()).toEqual([false, true]);
    const again = await buyEmote(db, a.id, "shock", 2500, "req_emote_test_000002");
    expect(again).toMatchObject({ replay: true, sparks: 0 });
    expect((await db.cardbitSparkWallet.findUniqueOrThrow({ where: { shop_customerId: { shop: SITE_SHOP, customerId: a.id } } })).balance).toBe(500);
    const view = await emoteView(db, a.id);
    expect(view.emotes.find((e) => e.id === "shock")!.unlocked).toBe(true);
    await sendEmote(db, a, "main", "shock");
  });

  it("unlocks the Cool emote with the Pack Ripper mission", async () => {
    expect((await emoteView(db, b.id)).emotes.find((e) => e.id === "cool")!.unlocked).toBe(false);
    await db.siteMissionClaim.create({ data: { customerId: b.id, missionId: "packs-10" } });
    expect((await emoteView(db, b.id)).emotes.find((e) => e.id === "cool")!.unlocked).toBe(true);
  });
});
