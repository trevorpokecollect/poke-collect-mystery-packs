import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmAge } from "../../../lib/cardbit-age.server";
import { SITE_SHOP } from "../../rewards/rewards.server";
import { setUsername } from "./usernames.server";
import { answerRequest, block, sendRequest } from "./friends.server";
import { acceptTrade, proposeTrade, tradeBuilder } from "./trades.server";
import { binderAction, binderMissionStats, binderSummary, myBinders, profileBinders, searchTradeBinders, tradeMarket, tradeMatches } from "./binders.server";
import { missionsView } from "../missions.server";
import { collectorProfile, ensureSlug } from "../profiles.server";
import { wantKeyParts } from "../wants.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { SITE_CHAT_AI: "off" } as NodeJS.ProcessEnv;
const allow = async () => ({ allow: true, reason: "" });

describe.skipIf(!url)("showcase binders + trade matches", () => {
  type V = { id: string; email: string; frozenAt: Date | null };
  let a: V, b: V, c: V;
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@binder.test" } }, select: { id: true } })).map((x) => x.id);
    await db.siteBinder.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteWant.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteTrade.deleteMany({ where: { OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] } });
    await db.siteTopup.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteFriend.deleteMany({ where: { OR: [{ aId: { in: ids } }, { bId: { in: ids } }] } });
    await db.siteBlock.deleteMany({ where: { blockerId: { in: ids } } });
    await db.siteUsernameChange.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteNotice.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteDexEntry.deleteMany({ where: { customerId: { in: ids } } });
    const copies = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "bnd-" } }, select: { id: true } })).map((x) => x.id);
    await db.siteCopyEvent.deleteMany({ where: { copyId: { in: copies } } });
    await db.siteCopy.deleteMany({ where: { id: { in: copies } } });
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: SITE_SHOP, customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
  };
  const make = async (email: string, username?: string) => {
    const x = await db.siteCustomer.create({ data: { email } });
    await confirmAge(db, SITE_SHOP, x.id, "prompt");
    if (username) await setUsername(db, x.id, username, allow, env);
    return { id: x.id, email, frozenAt: null };
  };
  let n = 0;
  const create = async (who: string, body: Record<string, unknown>) => (await binderAction(db, who, { action: "create", ...body })) as { created: string };
  const card = async (owner: string, name: string, number = String(++n)) => {
    const id = `bnd-${++n}-${Date.now()}`;
    await db.siteCopy.create({
      data: { id, receiptKey: id, printingKey: "p" + id, title: name, game: "pokemon", setName: "Binder Set", number, name, finish: "Holofoil", language: "English", condition: "NM", lookKey: "l" + id, faceKey: "f" + id, status: "VAULTED", ownerId: owner, pulledTier: "Epic" },
    });
    await db.siteCopyEvent.create({ data: { copyId: id, fromStatus: "POOLED", toStatus: "VAULTED", actor: "test", reason: "pack", createdAt: new Date(Date.now() - 100 * 3_600_000) } });
    return id;
  };
  const want = async (who: string, name: string, number: string) => {
    const key = JSON.stringify(wantKeyParts({ language: "English", setName: "Binder Set", number, name, finish: "Holofoil" }));
    await db.siteWant.create({ data: { customerId: who, cardKey: key } });
  };
  const befriend = async (x: V, y: V) => {
    const r = await sendRequest(db, x, { username: (await db.siteCustomer.findUniqueOrThrow({ where: { id: y.id } })).username }, env);
    await answerRequest(db, y, r.id, "accept", env);
    return r.id;
  };

  beforeAll(() => {
    Object.assign(process.env, { CARDBIT_SITE: "on", SITE_CHAT: "on", SITE_FRIEND_TRADE_PAID: "off" });
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    a = await make("a@binder.test", "AshBinder");
    b = await make("b@binder.test", "BrockBinder");
    c = await make("c@binder.test", "MistyBinder");
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("owners build binders only from their own vault cards; one binder per card; limits and names checked", async () => {
    const mine = await card(a.id, "Pikachu", "25");
    const theirs = await card(b.id, "Eevee", "133");
    const r = await create(a.id, { title: "Best Pulls", theme: "mythic" });
    const r2 = await create(a.id, { title: "Trade Bait", forTrade: true });
    await expect(binderAction(db, a.id, { action: "create", title: "fuck this" })).rejects.toMatchObject({ code: "title" });
    // someone else's card is skipped
    await expect(binderAction(db, a.id, { action: "add", id: r.created, copyIds: [theirs] })).rejects.toMatchObject({ code: "unavailable" });
    await binderAction(db, a.id, { action: "add", id: r.created, copyIds: [mine, theirs] });
    // b can't touch a's binder
    await expect(binderAction(db, b.id, { action: "add", id: r.created, copyIds: [theirs] })).rejects.toMatchObject({ code: "not_found" });
    // adding to another binder moves it
    await binderAction(db, a.id, { action: "add", id: r2.created, copyIds: [mine] });
    const v = await myBinders(db, a.id);
    expect(v.binders.find((x) => x.id === r.created)!.cards).toHaveLength(0);
    expect(v.binders.find((x) => x.id === r2.created)!.cards.map((x) => x.id)).toEqual([mine]);
    expect(v.vault.find((x) => x.id === mine)!.binderId).toBe(r2.created);
    // deleting a binder leaves the card in the vault
    await binderAction(db, a.id, { action: "delete", id: r2.created });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: mine } })).status).toBe("VAULTED");
    expect(await db.siteBinderCard.count({ where: { copyId: mine } })).toBe(0);
  });

  it("profiles show only public binders, without values; cards that leave the vault drop out", async () => {
    const x = await card(a.id, "Charizard", "4");
    const y = await card(a.id, "Mewtwo", "150");
    const pub = await create(a.id, { title: "Show" });
    const priv = await create(a.id, { title: "Secret", public: false });
    await binderAction(db, a.id, { action: "add", id: pub.created, copyIds: [x] });
    await binderAction(db, a.id, { action: "add", id: priv.created, copyIds: [y] });
    const seen = await profileBinders(db, a.id, b.id);
    expect(seen.binders.map((bb) => bb.title)).toEqual(["Show"]);
    expect(JSON.stringify(seen)).not.toMatch(/sellBack|retail|buyback|Bits/);
    expect(seen.binders[0].cards[0].id).toBeUndefined(); // no copy ids for non-friends
    // the owner sees both
    expect((await profileBinders(db, a.id, a.id, { own: true })).binders).toHaveLength(2);
    // sold back: gone from the binder
    await db.siteCopy.update({ where: { id: x }, data: { status: "REMOVED", ownerId: null } });
    expect((await profileBinders(db, a.id, b.id)).binders).toHaveLength(0);
    // collectorProfile carries the binders through
    const slug = await ensureSlug(db, a.id);
    await db.siteCopy.update({ where: { id: x }, data: { status: "VAULTED", ownerId: a.id } });
    const p = await collectorProfile(db, slug, b.id);
    expect(p?.binders?.binders[0].cards[0].name).toBe("Charizard");
  });

  it("matches want lists both ways, respects privacy and blocks, and pre-picks a friend trade", async () => {
    const zard = await card(a.id, "Charizard", "4"); // a has, b wants
    const mew = await card(b.id, "Mew", "151"); // b has, a wants
    await want(b.id, "Charizard", "4");
    await want(a.id, "Mew", "151");
    // nothing matches until a puts the card in a public For Trade binder
    expect((await tradeMatches(db, b.id)).matches).toHaveLength(0);
    const show = await create(a.id, { title: "Show" });
    await binderAction(db, a.id, { action: "add", id: show.created, copyIds: [zard] });
    expect((await tradeMatches(db, b.id)).matches).toHaveLength(0); // showcase binders don't match
    const tb = await create(a.id, { title: "Trades", forTrade: true });
    await binderAction(db, a.id, { action: "add", id: tb.created, copyIds: [zard] });
    // b is told (bell notice) and sees the match; b also holds a card a wants -> two-way
    expect(await db.siteNotice.count({ where: { customerId: b.id, kind: "trade", title: { contains: "Charizard" } } })).toBe(1);
    let m = await tradeMatches(db, b.id);
    expect(m.matches).toHaveLength(1);
    expect(m.matches[0]).toMatchObject({ name: "AshBinder", twoWay: true, friend: "none", canAdd: true });
    expect(m.matches[0].theyHave[0].id).toBeUndefined(); // not friends yet
    expect(m.matches[0].theyWant.map((x) => x.id)).toEqual([mew]);
    // a doesn't see b (b has no For Trade binder, so b's Charizard want isn't exposed... and b holds Mew a wants but not in a binder)
    expect((await tradeMatches(db, a.id)).matches).toHaveLength(0);
    // a turns off want sharing: b no longer sees "wants from your vault"
    await binderAction(db, a.id, { action: "settings", wantsShared: false });
    m = await tradeMatches(db, b.id);
    expect(m.matches[0].theyWant).toHaveLength(0);
    expect(m.matches[0].twoWay).toBe(false);
    await binderAction(db, a.id, { action: "settings", wantsShared: true });
    // private profile hides the match from non-friends
    await db.siteCustomer.update({ where: { id: a.id }, data: { profilePublic: false } });
    expect((await tradeMatches(db, b.id)).matches).toHaveLength(0);
    // friends see it again, with copy ids, and the trade goes through the normal builder rules
    await befriend(b, a);
    m = await tradeMatches(db, b.id);
    expect(m.matches[0].friend).toBe("friends");
    expect(m.matches[0].theyHave[0].id).toBe(zard);
    const t = await proposeTrade(db, b, { friendId: m.matches[0].friendId, give: [mew], get: [zard] }, { env });
    await acceptTrade(db, a, t.id, { env });
    // Wish Granted: both got a card from their Want List in this trade
    expect((await binderMissionStats(db, b.id)).wishTrades).toBe(1);
    expect((await binderMissionStats(db, a.id)).wishTrades).toBe(1); // a wanted the Mew b gave
    // the traded card left a's binder; b no longer matches it (b owns it now)
    expect((await myBinders(db, a.id)).binders.find((x) => x.id === tb.created)!.cards).toHaveLength(0);
    expect((await tradeMatches(db, b.id)).matches).toHaveLength(0);
    // blocks hide everything
    await db.siteCustomer.update({ where: { id: a.id }, data: { profilePublic: true } });
    const z2 = await card(a.id, "Charizard", "4");
    await binderAction(db, a.id, { action: "add", id: tb.created, copyIds: [z2] });
    await want(c.id, "Charizard", "4");
    expect((await tradeMatches(db, c.id)).matches).toHaveLength(1);
    await block(db, c, { username: "AshBinder" });
    expect((await tradeMatches(db, c.id)).matches).toHaveLength(0);
  });

  it("Add to Binder sheet: summary, add/move by id, new binder, and binder missions", async () => {
    const ids = [] as string[];
    for (let i = 0; i < 10; i++) ids.push(await card(a.id, "Bulbasaur", String(100 + i)));
    const other = await card(b.id, "Squirtle", "7");
    let sum = await binderSummary(db, a.id, ids.slice(0, 2));
    expect(sum.binders).toEqual([]);
    expect(sum.inBinder).toEqual({});
    // create + add with the lite view (what the sheet does)
    const lite = (d: typeof db, me: string) => binderSummary(d, me, ids);
    const made = (await binderAction(db, a.id, { action: "create", title: "Grass Types", forTrade: false }, new Date(), lite)) as { created: string } & typeof sum;
    expect(made.binders).toHaveLength(1);
    const r = (await binderAction(db, a.id, { action: "add", id: made.created, copyIds: [...ids.slice(0, 9), other] }, new Date(), lite)) as { added: number; skipped: number } & typeof sum;
    expect(r.added).toBe(9);
    expect(r.skipped).toBe(1); // someone else's card never goes in
    expect(r.binders[0]).toMatchObject({ title: "Grass Types", count: 9, forTrade: false, public: true });
    expect(Object.keys(r.inBinder)).toHaveLength(9);
    expect(r.inBinder[other]).toBeUndefined();
    // moving one card to a new Open To Trades binder
    const tb = await create(a.id, { title: "Trade Bait", forTrade: true });
    await binderAction(db, a.id, { action: "add", id: tb.created, copyIds: [ids[0]] });
    sum = await binderSummary(db, a.id, [ids[0]]);
    expect(sum.inBinder[ids[0]]).toBe(tb.created);
    expect(sum.binders.map((x) => x.count)).toEqual([8, 1]);
    expect(JSON.stringify(sum)).not.toMatch(/bits|price|value/i);
    // b can't see a's summary through its own call
    expect((await binderSummary(db, b.id, ids)).inBinder).toEqual({});
    // missions: 9 cards in binders, one card open for trades
    await binderAction(db, a.id, { action: "add", id: made.created, copyIds: [ids[9]] });
    expect(await binderMissionStats(db, a.id)).toEqual({ binderCards: 10, openForTrade: 1, wishTrades: 0 });
    const v = await missionsView(db, a.id);
    const st = (id: string) => v.missions.find((m) => m.id === id)?.state;
    expect(st("binder-9")).toBe("ready");
    expect(st("binder-54")).toBe("open");
    expect(st("trade-binder")).toBe("ready");
    expect(st("wish-trade")).toBe("open");
    expect(v.missions.find((m) => m.id === "binder-9")).toMatchObject({ sparks: 0 });
    // a private Open To Trades binder doesn't count for Open For Trades
    await binderAction(db, a.id, { action: "update", id: tb.created, public: false });
    expect((await binderMissionStats(db, a.id)).openForTrade).toBe(0);
    // a card that leaves the vault stops counting
    await db.siteCopy.update({ where: { id: ids[1] }, data: { status: "FOR_SALE", ownerId: null } });
    expect((await binderMissionStats(db, a.id)).binderCards).toBe(9);
  });

  it("search finds Open To Trades cards for anyone; paying customers trade without being friends (Dec 13 2026)", async () => {
    const pay = (id: string) => db.siteTopup.create({ data: { customerId: id, baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "TX", billingZip: "75001", status: "CREDITED" } });
    await db.siteCustomer.updateMany({ where: { id: { in: [a.id, b.id, c.id] } }, data: { profilePublic: true } });
    const zard = await card(b.id, "Charizard ex", "199");
    const kept = await card(b.id, "Charizard Base", "4"); // in a Showcase binder: never offered
    const mine = await card(a.id, "Bulbasaur", "1");
    const t = await create(b.id, { title: "Trade Pile", forTrade: true, public: true });
    await binderAction(db, b.id, { action: "add", id: t.created, copyIds: [zard] });
    const s = await create(b.id, { title: "Keepers", forTrade: false, public: true });
    await binderAction(db, b.id, { action: "add", id: s.created, copyIds: [kept] });
    // Anyone signed in can search; only trade cards show.
    let r = await searchTradeBinders(db, a.id, { q: "charizard" });
    expect(r.results.map((x) => x.name)).toEqual(["BrockBinder"]);
    expect(r.results[0].cards.map((x) => x.name)).toEqual(["Charizard ex"]);
    expect(r.paid).toBe(false);
    expect(r.results[0].tradeWith).toBeNull(); // not paid, not friends
    expect(r.results[0].cards[0].id).toBeUndefined();
    expect((await searchTradeBinders(db, a.id, { q: "x" })).results).toEqual([]);
    // Exact printing (Chase card page key)
    const key = JSON.stringify(wantKeyParts({ language: "English", setName: "Binder Set", number: "199", name: "Charizard ex", finish: "Holofoil" }));
    expect((await searchTradeBinders(db, c.id, { key })).results).toHaveLength(1);
    // Card pages ask for every member, also ones who haven't picked a username yet (Dec 14 2026).
    const plain = await make("plain@binder.test");
    expect((await searchTradeBinders(db, plain.id, { key })).results.map((x) => x.name)).toEqual(["BrockBinder"]);
    // Unpaid: no open trade.
    const slug = await ensureSlug(db, b.id);
    await expect(proposeTrade(db, a, { friendId: "p:" + slug, give: [mine], get: [zard] })).rejects.toMatchObject({ code: "paid_only" });
    await pay(a.id);
    await expect(proposeTrade(db, a, { friendId: "p:" + slug, give: [mine], get: [zard] })).rejects.toMatchObject({ code: "not_friends" }); // they haven't paid
    await pay(b.id);
    r = await searchTradeBinders(db, a.id, { q: "charizard" });
    expect(r.results[0].tradeWith).toBe("p:" + slug);
    // A collector in a purchase review can't receive offers: no Offer button, and the builder says so up front (Dec 14 2026).
    await db.siteCustomer.update({ where: { id: b.id }, data: { riskStatus: "review" } });
    expect((await searchTradeBinders(db, a.id, { q: "charizard" })).results[0].tradeWith).toBeNull();
    expect(((await tradeMarket(db, a.id)).collectors as { name: string; tradeWith: unknown }[]).find((x) => x.name === "BrockBinder")?.tradeWith).toBeNull();
    await expect(tradeBuilder(db, a, "p:" + slug, env)).rejects.toMatchObject({ code: "review" });
    await db.siteCustomer.update({ where: { id: b.id }, data: { riskStatus: "ok" } });
    expect(r.results[0].cards[0].id).toBe(zard);
    const bld = await tradeBuilder(db, a, "p:" + slug, env);
    expect(bld.theirs.map((x) => x.id)).toEqual([zard]); // only Open To Trades cards
    await expect(proposeTrade(db, a, { friendId: "p:" + slug, give: [mine], get: [kept] })).rejects.toMatchObject({ code: "unavailable" });
    const off = await proposeTrade(db, a, { friendId: "p:" + slug, give: [mine], get: [zard] });
    // Matches offer the open trade too.
    await want(a.id, "Charizard ex", "199");
    const m = await tradeMatches(db, a.id);
    expect(m.matches[0].tradeWith).toBe("p:" + slug);
    // Blocking stops it at accept time.
    const done = await acceptTrade(db, b, off.id, { env });
    expect(done.status).toBe("completed");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: zard } })).ownerId).toBe(a.id);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: mine } })).ownerId).toBe(b.id);
    const back = await card(a.id, "Squirtle", "7");
    const t2 = await create(a.id, { title: "Mine To Trade", forTrade: true, public: true });
    await binderAction(db, a.id, { action: "add", id: t2.created, copyIds: [back] });
    const aSlug = await ensureSlug(db, a.id);
    const bGive = await card(b.id, "Eevee", "133");
    const off2 = await proposeTrade(db, b, { friendId: "p:" + aSlug, give: [bGive], get: [back] });
    await block(db, a, { username: "BrockBinder" });
    await expect(acceptTrade(db, a, off2.id, { env })).rejects.toMatchObject({ code: "closed" }); // blocking cancels open offers
  });

  it("Trade Market lists only public Open To Trades cards, marks Want List cards, and shows signed-out viewers public profiles only (Dec 13 2026)", async () => {
    const pay = (id: string) => db.siteTopup.create({ data: { customerId: id, baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "TX", billingZip: "75001", status: "CREDITED" } });
    await db.siteCustomer.updateMany({ where: { id: { in: [a.id, b.id, c.id] } }, data: { profilePublic: true } });
    const zard = await card(b.id, "Charizard ex", "199");
    const kept = await card(b.id, "Charizard Base", "4");
    const hidden = await card(b.id, "Mew", "151");
    const cMew = await card(c.id, "Mewtwo", "150");
    const t = await create(b.id, { title: "Trade Pile", forTrade: true, public: true });
    await binderAction(db, b.id, { action: "add", id: t.created, copyIds: [zard] });
    const s = await create(b.id, { title: "Keepers", forTrade: false, public: true });
    await binderAction(db, b.id, { action: "add", id: s.created, copyIds: [kept] });
    const p = await create(b.id, { title: "Off Profile", forTrade: true, public: false });
    await binderAction(db, b.id, { action: "add", id: p.created, copyIds: [hidden] });
    const tc = await create(c.id, { title: "C Trades", forTrade: true, public: true });
    await binderAction(db, c.id, { action: "add", id: tc.created, copyIds: [cMew] });
    await want(a.id, "Charizard ex", "199");
    // Signed in, unpaid: both collectors' trade cards, Want List marked, no ids (can't trade yet), own cards left out.
    let m = await tradeMarket(db, a.id);
    expect(m.cards.map((x) => x.name).sort()).toEqual(["Charizard ex", "Mewtwo"]);
    const z = m.cards.find((x) => x.name === "Charizard ex")!;
    expect(z.wanted).toBe(true);
    expect(z.id).toBeUndefined();
    // Dec 13 2026: Sell Back offer shown as a guide (same as the trade window); never retail or tiers.
    expect(JSON.stringify(m)).not.toMatch(/retail/i);
    expect(m.cards.every((x) => x.tier == null && "sellBack" in x)).toBe(true);
    expect(m.collectors[z.by].name).toBe("BrockBinder");
    expect(m.collectors[z.by].wanted).toBe(1);
    expect(m.paid).toBe(false);
    // C's own view leaves C's cards out.
    expect((await tradeMarket(db, c.id)).cards.map((x) => x.name)).toEqual(["Charizard ex"]);
    // Both paid: ids and the open-trade handle appear.
    await pay(a.id); await pay(b.id);
    m = await tradeMarket(db, a.id);
    const z2 = m.cards.find((x) => x.name === "Charizard ex")!;
    expect(z2.id).toBe(zard);
    expect(m.collectors[z2.by].tradeWith).toBe("p:" + (await ensureSlug(db, b.id)));
    // A private profile: gone for signed-out visitors and non-friends.
    await db.siteCustomer.update({ where: { id: b.id }, data: { profilePublic: false } });
    expect((await tradeMarket(db, null)).cards.map((x) => x.name)).toEqual(["Mewtwo"]);
    expect((await tradeMarket(db, a.id)).cards.map((x) => x.name)).toEqual(["Mewtwo"]);
    // A card that leaves the vault drops out.
    await db.siteCopy.update({ where: { id: cMew }, data: { status: "FOR_SALE", ownerId: null } });
    expect((await tradeMarket(db, null)).cards).toEqual([]);
  });
});
