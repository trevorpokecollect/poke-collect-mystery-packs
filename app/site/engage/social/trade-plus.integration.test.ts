// Dec 13 2026 (Trevor: "Let's do 1 3 4 and 5" + All Cards): Want List trade alerts, Looking For posts,
// counter-offers + trade chat, and catalog Want List cards.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmAge } from "../../../lib/cardbit-age.server";
import { SITE_SHOP } from "../../rewards/rewards.server";
import { setUsername } from "./usernames.server";
import { answerRequest, block, sendRequest } from "./friends.server";
import { acceptTrade, proposeTrade, reportTradeMessage, sendTradeMessage, tradeBuilder, tradeMessages, tradesView } from "./trades.server";
import { binderAction, notifyWanters } from "./binders.server";
import { closePost, createPost, marketPosts } from "./trade-posts.server";
import { cardsForKeys, resolveCatalogCard, searchCatalog, type CatalogFetch } from "../catalog.server";
import { wantKeyParts } from "../wants.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { SITE_CHAT_AI: "off", SITE_CHAT: "on" } as NodeJS.ProcessEnv;
const allow = async () => ({ allow: true, reason: "" });

describe.skipIf(!url)("trade alerts, Looking For posts, counters + trade chat, All Cards", () => {
  type V = { id: string; email: string; frozenAt: Date | null };
  let a: V, b: V, c: V;
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@tradeplus.test" } }, select: { id: true } })).map((x) => x.id);
    const trades = (await db.siteTrade.findMany({ where: { OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] }, select: { id: true } })).map((t) => t.id);
    await db.siteChatFlag.deleteMany({ where: { OR: [{ customerId: { in: ids } }, { reporterId: { in: ids } }] } });
    await db.siteTradeMessage.deleteMany({ where: { threadId: { in: trades } } });
    await db.siteTradePost.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteBinder.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteWant.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteTrade.deleteMany({ where: { id: { in: trades } } });
    await db.siteTopup.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteFriend.deleteMany({ where: { OR: [{ aId: { in: ids } }, { bId: { in: ids } }] } });
    await db.siteBlock.deleteMany({ where: { blockerId: { in: ids } } });
    await db.siteUsernameChange.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteNotice.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteEmail.deleteMany({ where: { to: { endsWith: "@tradeplus.test" } } });
    await db.siteCatalogRef.deleteMany({ where: { setName: "Catalog Only Set" } });
    const copies = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "tpl-" } }, select: { id: true } })).map((x) => x.id);
    await db.siteCopyEvent.deleteMany({ where: { copyId: { in: copies } } });
    await db.siteCopy.deleteMany({ where: { id: { in: copies } } });
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: SITE_SHOP, customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
  };
  const make = async (email: string, username: string) => {
    const x = await db.siteCustomer.create({ data: { email, profilePublic: true } });
    await confirmAge(db, SITE_SHOP, x.id, "prompt");
    await setUsername(db, x.id, username, allow, env);
    return { id: x.id, email, frozenAt: null };
  };
  let n = 0;
  const card = async (owner: string, name: string, number: string) => {
    const id = `tpl-${++n}-${Date.now()}`;
    await db.siteCopy.create({
      data: { id, receiptKey: id, printingKey: "p" + id, title: name, game: "pokemon", setName: "Trade Plus Set", number, name, finish: "Holofoil", language: "English", condition: "NM", lookKey: "l" + id, faceKey: "f" + id, status: "VAULTED", ownerId: owner, pulledTier: "Epic" },
    });
    await db.siteCopyEvent.create({ data: { copyId: id, fromStatus: "POOLED", toStatus: "VAULTED", actor: "test", reason: "pack", createdAt: new Date(Date.now() - 100 * 3_600_000) } });
    return id;
  };
  const keyOf = (name: string, number: string, setName = "Trade Plus Set") => JSON.stringify(wantKeyParts({ language: "English", setName, number, name, finish: "Holofoil" }));
  const want = (who: string, name: string, number: string) => db.siteWant.create({ data: { customerId: who, cardKey: keyOf(name, number) } });
  const befriend = async (x: V, y: V) => {
    const r = await sendRequest(db, x, { username: (await db.siteCustomer.findUniqueOrThrow({ where: { id: y.id } })).username }, env);
    await answerRequest(db, y, r.id, "accept", env);
  };
  const tradeBinder = async (who: string, copyIds: string[]) => {
    const t = (await binderAction(db, who, { action: "create", title: "Trade Pile", forTrade: true, public: true })) as { created: string };
    if (copyIds.length) await binderAction(db, who, { action: "add", id: t.created, copyIds });
  };
  const friendRow = async (x: V, y: V) => {
    const f = await db.siteFriend.findFirstOrThrow({ where: { OR: [{ aId: x.id, bId: y.id }, { aId: y.id, bId: x.id }] } });
    return f.id;
  };

  beforeAll(() => {
    Object.assign(process.env, { CARDBIT_SITE: "on", SITE_CHAT: "on", SITE_FRIEND_TRADE_PAID: "off" });
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    a = await make("a@tradeplus.test", "AshPlus");
    b = await make("b@tradeplus.test", "BrockPlus");
    c = await make("c@tradeplus.test", "MistyPlus");
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("counter-offer closes the original as Countered, shares its thread, and only the receiver can counter", async () => {
    await befriend(a, b);
    const fid = await friendRow(a, b);
    const mine = await card(a.id, "Bulbasaur", "1");
    const theirs = await card(b.id, "Charmander", "4");
    const extra = await card(b.id, "Squirtle", "7");
    const off = await proposeTrade(db, a, { friendId: fid, give: [mine], get: [theirs] });
    // The sender can't counter their own offer.
    await expect(proposeTrade(db, a, { friendId: fid, give: [mine], get: [extra], counterOf: off.id })).rejects.toBeTruthy();
    const bld = await tradeBuilder(db, b, fid, env, new Date(), off.id);
    expect(bld.mine.map((x: { id: string }) => x.id)).toContain(theirs);
    const ctr = await proposeTrade(db, b, { friendId: fid, give: [extra], get: [mine], counterOf: off.id });
    expect((await db.siteTrade.findUniqueOrThrow({ where: { id: off.id } })).status).toBe("countered");
    const row = await db.siteTrade.findUniqueOrThrow({ where: { id: ctr.id } });
    expect(row.parentId).toBe(off.id);
    expect(row.threadId).toBe(off.id);
    // The original can't be accepted or countered again.
    await expect(acceptTrade(db, b, off.id, { env })).rejects.toBeTruthy();
    await expect(proposeTrade(db, b, { friendId: fid, give: [extra], get: [mine], counterOf: off.id })).rejects.toMatchObject({ status: 409 });
    const view = await tradesView(db, a);
    const all = JSON.stringify(view);
    expect(all).toContain("Countered");
    const done = await acceptTrade(db, a, ctr.id, { env });
    expect(done.status).toBe("completed");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: extra } })).ownerId).toBe(a.id);
  });

  it("trade chat: only the two traders, filtered, reportable, closes 7 days after the last offer, blocks stop it", async () => {
    await befriend(a, b);
    const fid = await friendRow(a, b);
    const off = await proposeTrade(db, a, { friendId: fid, give: [await card(a.id, "Bulbasaur", "1")], get: [await card(b.id, "Charmander", "4")] });
    const t0 = new Date();
    const sent = await sendTradeMessage(db, a, off.id, "Would you add a Squirtle?", env, undefined, t0);
    expect(sent.messages).toHaveLength(1);
    await expect(sendTradeMessage(db, a, off.id, "too fast", env, undefined, new Date(t0.getTime() + 200))).rejects.toMatchObject({ code: "slow_down" });
    await expect(sendTradeMessage(db, c, off.id, "hi", env)).rejects.toMatchObject({ status: 404 });
    await expect(tradeMessages(db, c, off.id)).rejects.toMatchObject({ status: 404 });
    await expect(sendTradeMessage(db, b, off.id, "pay me on venmo @brock", env, undefined, new Date(t0.getTime() + 5000))).rejects.toBeTruthy();
    expect((await db.siteNotice.findMany({ where: { customerId: b.id, title: "Trade Message" } })).length).toBe(1);
    const read = await tradeMessages(db, b, off.id);
    expect(read.messages[0]).toMatchObject({ mine: false, body: "Would you add a Squirtle?" });
    expect(await db.siteTradeMessage.count({ where: { threadId: off.id, readAt: null } })).toBe(0);
    await reportTradeMessage(db, b, read.messages[0].id, "spam");
    expect(await db.siteChatFlag.count({ where: { room: "trade", reporterId: b.id } })).toBe(1);
    await expect(reportTradeMessage(db, a, read.messages[0].id, "spam")).rejects.toBeTruthy(); // can't report your own
    // Declined/expired long ago: chat closes after 7 days.
    await db.siteTrade.update({ where: { id: off.id }, data: { status: "declined", decidedAt: new Date(t0.getTime() - 8 * 86_400_000) } });
    await expect(sendTradeMessage(db, a, off.id, "still there?", env, undefined, new Date(t0.getTime() + 10_000))).rejects.toMatchObject({ code: "closed" });
    expect((await tradeMessages(db, a, off.id)).canWrite).toBe(false);
    await db.siteTrade.update({ where: { id: off.id }, data: { decidedAt: new Date() } });
    await block(db, b, { username: "AshPlus" });
    await expect(sendTradeMessage(db, a, off.id, "hello again", env, undefined, new Date(t0.getTime() + 20_000))).rejects.toBeTruthy();
  });

  it("Want List alerts: bell + one email per 12 hours when a wanted card goes into a public Open To Trades binder", async () => {
    const zard = await card(b.id, "Charizard ex", "199");
    const mew = await card(b.id, "Mew", "151");
    await want(a.id, "Charizard ex", "199");
    await want(a.id, "Mew", "151");
    await tradeBinder(b.id, []);
    const sent: { subject: string; to: string }[] = [];
    const deps = { db, mailer: { live: true, send: async (m: { subject: string; to: string }) => (sent.push(m), { id: "m" + sent.length }) }, env: {} };
    const now = new Date();
    expect(await notifyWanters(db, b.id, [zard], now, deps as never)).toBe(1);
    expect(sent).toHaveLength(1);
    const bell = await db.siteNotice.findFirstOrThrow({ where: { customerId: a.id } });
    expect(bell.title).toBe("Up For Trade: Charizard ex");
    expect(bell.href).toBe("/trade?wanted=1");
    const mail = await db.siteEmail.findFirstOrThrow({ where: { kind: "trade_want" } });
    expect(JSON.stringify(mail.payload)).not.toMatch(/bits|sellBack|retail|\$/i);
    // Same 12-hour slot: bell only, no second email.
    await notifyWanters(db, b.id, [mew], new Date(now.getTime() + 60_000), deps as never);
    expect(sent).toHaveLength(1);
    expect(await db.siteNotice.count({ where: { customerId: a.id } })).toBe(2);
    // Private owner: a non-friend wanter gets nothing.
    await db.siteCustomer.update({ where: { id: b.id }, data: { profilePublic: false } });
    await want(c.id, "Mew", "151");
    expect(await notifyWanters(db, b.id, [mew], new Date(now.getTime() + 13 * 3_600_000), deps as never)).toBe(0);
  });

  it("Looking For posts need Want List cards, respect limits and visibility, mark cards you hold, and notify holders", async () => {
    const pay = (id: string) => db.siteTopup.create({ data: { customerId: id, baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "TX", billingZip: "75001", status: "CREDITED" } });
    const zard = await card(b.id, "Charizard ex", "199");
    await tradeBinder(b.id, [zard]);
    await card(a.id, "Charizard ex", "199"); // A owns one too: never shown to A as "you have"
    const k = keyOf("Charizard ex", "199");
    await expect(createPost(db, a.id, { keys: [k], note: "Need this!" })).rejects.toMatchObject({ code: "not_wanted" });
    await db.siteWant.create({ data: { customerId: a.id, cardKey: k } });
    await expect(createPost(db, a.id, { keys: [k], note: "dm me at ash@example.com" })).rejects.toBeTruthy();
    const p = await createPost(db, a.id, { keys: [k], note: "Need this for my binder" });
    // B holds it in a public Open To Trades binder: one notice.
    const bell = await db.siteNotice.findMany({ where: { customerId: b.id, title: "Someone Wants Your Card" } });
    expect(bell).toHaveLength(1);
    // B sees the post with their copy marked; no values anywhere.
    let posts = await marketPosts(db, b.id);
    expect(posts).toHaveLength(1);
    expect(posts[0].cards[0].have).toEqual([zard]);
    expect(posts[0].youHave).toBe(1);
    expect(posts[0].tradeWith).toBeNull(); // not friends, not paid
    expect(JSON.stringify(posts)).not.toMatch(/sellBack|retail|bits/i);
    await pay(a.id); await pay(b.id);
    posts = await marketPosts(db, b.id);
    expect(posts[0].tradeWith).toMatch(/^p:/);
    // Own view: first, marked mine, no "have".
    const own = await marketPosts(db, a.id);
    expect(own[0]).toMatchObject({ mine: true, youHave: 0 });
    // Signed out sees public posts; a private poster disappears for non-friends.
    expect(await marketPosts(db, null)).toHaveLength(1);
    await db.siteCustomer.update({ where: { id: a.id }, data: { profilePublic: false } });
    expect(await marketPosts(db, null)).toHaveLength(0);
    expect(await marketPosts(db, c.id)).toHaveLength(0);
    // Limits: 3 open at once.
    await createPost(db, a.id, { keys: [k] });
    await createPost(db, a.id, { keys: [k] });
    await expect(createPost(db, a.id, { keys: [k] })).rejects.toMatchObject({ code: "too_many" });
    await closePost(db, a.id, p.id);
    await expect(closePost(db, a.id, p.id)).rejects.toMatchObject({ code: "closed" });
    await expect(closePost(db, b.id, (await db.siteTradePost.findFirstOrThrow({ where: { customerId: a.id, closedAt: null } })).id)).rejects.toBeTruthy();
    await createPost(db, a.id, { keys: [k] });
    await expect(createPost(db, a.id, { keys: [k] })).rejects.toBeTruthy(); // 3 open again
  });

  it("All Cards: search + save resolve through Card Broker, and catalog-only cards show on posts and alerts", async () => {
    const calls: string[] = [];
    const raw = { name: "Ancient Mew", setName: "Catalog Only Set", number: "SM-P1", printing: "Holofoil", language: "English", rarity: "Promo", tcgplayerId: 991_000 + (Date.now() % 1000), image: "https://img.test/mew.jpg" };
    const fetcher: CatalogFetch = async (path) => (calls.push(path), { cards: [raw, { ...raw }] });
    const q = "ancient mew " + Date.now();
    const r = await searchCatalog(q, fetcher);
    expect(r.cards).toHaveLength(1); // duplicates folded
    expect(JSON.stringify(r)).not.toMatch(/price|market|bits/i);
    expect((await searchCatalog("m", fetcher)).cards).toEqual([]); // too short, no call
    expect(calls).toHaveLength(1);
    const saved = await resolveCatalogCard(db, { tcgplayerId: raw.tcgplayerId, finish: "Holofoil" }, fetcher);
    await expect(resolveCatalogCard(db, { tcgplayerId: "x" }, fetcher)).rejects.toMatchObject({ code: "bad_card" });
    const info = await cardsForKeys(db, [saved.key]);
    expect(info.get(saved.key)).toMatchObject({ name: "Ancient Mew", set: "Catalog Only Set", image: "https://img.test/mew.jpg" });
    // A post for a card Cardbit never stocked.
    await db.siteWant.create({ data: { customerId: a.id, cardKey: saved.key } });
    await createPost(db, a.id, { keys: [saved.key], note: "Old promo" });
    const posts = await marketPosts(db, c.id);
    expect(posts[0].cards[0]).toMatchObject({ name: "Ancient Mew", have: [] });
  });
});
