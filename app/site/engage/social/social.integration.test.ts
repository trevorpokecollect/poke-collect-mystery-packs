import { priceKey } from "../../core/stock.server";
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmAge } from "../../../lib/cardbit-age.server";
import { SITE_SHOP } from "../../rewards/rewards.server";
import { listMessages, chatAccess, sendMessage } from "../../play/chat.server";
import { alias, checkUsername, displayNames, setUsername, staffResetUsername, usernameKey, usernameState } from "./usernames.server";
import { answerRequest, block, friendsView, listDirect, reportDirect, sendDirect, sendRequest } from "./friends.server";
import { acceptTrade, closeTrade, proposeTrade, staffUndoTrade, tradeBuilder, tradesView } from "./trades.server";
import { collectorProfile, ensureSlug } from "../profiles.server";

describe("username rules", () => {
  it("allows normal names and blocks bad shapes, slurs, profanity and impersonation", () => {
    for (const ok of ["AshK", "Charizard_Fan", "PikaPal99", "Modern_Mike", "Grapes4u", "peacocks", "Cocoon_Ash"]) expect(checkUsername(ok), ok).toBeNull();
    const bad: [string, string][] = [
      ["ab", "length"], ["a".repeat(17), "length"], ["9lives", "chars"], ["has space", "chars"], ["a__b", "chars"], ["x1", "length"],
      ["CardbitStaff", "impersonation"], ["Cardb1t", "impersonation"], ["Card_Bit_Help", "impersonation"], ["PokeCollect", "impersonation"],
      ["Pokemon_Official", "impersonation"], ["Admin123", "impersonation"], ["Mod_Jake", "impersonation"], ["JakeMod", "impersonation"],
      ["Collector_A1B2", "impersonation"], ["Supp0rtTeam", "impersonation"], ["Latch", "impersonation"],
      ["N1gg3rKing", "hate"], ["fag_lord", "hate"], ["FuckYou", "profane"], ["big_dick", "profane"], ["Sh1tPoster", "profane"],
    ];
    for (const [name, code] of bad) expect(checkUsername(name)?.code, name).toBe(code);
  });
  it("folds look-alikes into one key", () => {
    expect(usernameKey("Tr3v0r_")).toBe(usernameKey("trevor"));
    expect(usernameKey("AshK")).toBe(usernameKey("ashk"));
    expect(usernameKey("Pa1")).toBe(usernameKey("Pal"));
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { SITE_CHAT_AI: "off", SITE_TRADE_HOLD_HOURS: "72" } as NodeJS.ProcessEnv;
const allow = async () => ({ allow: true, reason: "" });

describe.skipIf(!url)("usernames, friends, friend chat and trades", () => {
  type V = { id: string; email: string; frozenAt: Date | null };
  let a: V, b: V, c: V;
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@social.test" } }, select: { id: true } })).map((x) => x.id);
    await db.siteTrade.deleteMany({ where: { OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] } });
    await db.siteDirectMessage.deleteMany({ where: { senderId: { in: ids } } });
    await db.siteFriend.deleteMany({ where: { OR: [{ aId: { in: ids } }, { bId: { in: ids } }] } });
    await db.siteBlock.deleteMany({ where: { blockerId: { in: ids } } });
    await db.siteUsernameChange.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteNotice.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteChatMessage.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteChatFlag.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteDexEntry.deleteMany({ where: { customerId: { in: ids } } });
    const copies = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "soc-" } }, select: { id: true } })).map((x) => x.id);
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
  const card = async (owner: string, name: string, vaultedHoursAgo = 100) => {
    n++;
    const id = `soc-${n}-${Date.now()}`;
    await db.siteCopy.create({
      data: { id, receiptKey: id, printingKey: "p" + id, title: name, game: "pokemon", setName: "Test Set", number: String(n), name, finish: "normal", language: "en", condition: "NM", lookKey: "l" + id, faceKey: "f" + id, status: "VAULTED", ownerId: owner, pulledTier: "Rare" },
    });
    await db.siteCopyEvent.create({ data: { copyId: id, fromStatus: "POOLED", toStatus: "VAULTED", actor: "test", reason: "pack", createdAt: new Date(Date.now() - vaultedHoursAgo * 3_600_000) } });
    return id;
  };
  const befriend = async (x: V, y: V) => {
    const r = await sendRequest(db, x, { username: (await db.siteCustomer.findUniqueOrThrow({ where: { id: y.id } })).username }, env);
    await answerRequest(db, y, r.id, "accept", env);
    return r.id;
  };

  beforeAll(() => {
    process.env.SITE_FRIEND_TRADE_PAID = "off";
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });

  it("Dec 13 2026: no trade hold by default, and friend trades need a purchase on both sides", async () => {
    const { tradeHoldHours } = await import("./trades.server");
    expect(tradeHoldHours({} as NodeJS.ProcessEnv)).toBe(0);
    const fid = await befriend(a, b);
    process.env.SITE_FRIEND_TRADE_PAID = "on";
    try {
      await expect(tradeBuilder(db, a, fid, env)).rejects.toMatchObject({ code: "paid_only" });
    } finally {
      process.env.SITE_FRIEND_TRADE_PAID = "off";
    }
  });
  beforeEach(async () => {
    await wipe();
    a = await make("a@social.test", "AshK");
    b = await make("b@social.test", "BrockRocks");
    c = await make("c@social.test");
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("usernames are unique by look-alike key, rate limited, held after release, and staff can clear and lock", async () => {
    await expect(setUsername(db, c.id, "a5hk", allow, env)).rejects.toMatchObject({ code: "taken" });
    await expect(setUsername(db, c.id, "Bad1", async () => ({ allow: false, reason: "x" }), { ANTHROPIC_API_KEY: "k" } as NodeJS.ProcessEnv)).rejects.toMatchObject({ code: "ai" });
    await setUsername(db, c.id, "Misty_W", allow, env);
    expect((await displayNames(db, [c.id, a.id])).get(c.id)).toBe("Misty_W");
    // usernames are permanent: any later change is refused (support handles change requests with a staff reset)
    await expect(setUsername(db, c.id, "MistyTwo", allow, env)).rejects.toMatchObject({ code: "permanent" });
    expect((await usernameState(db, c.id)).permanent).toBe(true);
    // a staff reset without a lock lets them pick once more
    await staffResetUsername(db, "staff@cardbit.com", c.id, false);
    await setUsername(db, c.id, "Misty_W", allow, env);
    // staff reset: back to the anonymous name, locked
    await staffResetUsername(db, "staff@cardbit.com", c.id, true);
    expect((await displayNames(db, [c.id])).get(c.id)).toBe(alias(c.id));
    await expect(setUsername(db, c.id, "MistyThree", allow, env)).rejects.toMatchObject({ code: "locked" });
    // released name is held for 30 days for everyone else
    const d = await make("d@social.test");
    await expect(setUsername(db, d.id, "misty_w", allow, env)).rejects.toMatchObject({ code: "taken" });
  });

  it("chat shows current usernames and hides blocked authors", async () => {
    await sendMessage(db, a, "main", "hello there", env);
    let msgs = await listMessages(db, await chatAccess(db, b, env), "main", b.id);
    expect(msgs[0].name).toBe("AshK");
    await block(db, b, { messageId: msgs[0].id });
    msgs = await listMessages(db, await chatAccess(db, b, env), "main", b.id);
    expect(msgs).toHaveLength(0);
  });

  it("staff show their username with the Staff badge, or Cardbit Staff without one", async () => {
    const senv = { ...env, SITE_STAFF_EMAILS: "c@social.test" } as NodeJS.ProcessEnv;
    await sendMessage(db, c, "main", "hi from staff", senv);
    let msgs = await listMessages(db, await chatAccess(db, b, senv), "main", b.id);
    expect(msgs[0]).toMatchObject({ name: "Cardbit Staff", badge: "staff" });
    await setUsername(db, c.id, "TrevorT", allow, senv);
    msgs = await listMessages(db, await chatAccess(db, b, senv), "main", b.id);
    expect(msgs[0]).toMatchObject({ name: "TrevorT", badge: "staff" });
  });

  it("friend requests, accept, friend chat with filter and report, block ends everything", async () => {
    await expect(sendRequest(db, c, { username: "AshK" }, env)).rejects.toMatchObject({ code: "username" });
    await expect(sendRequest(db, a, { username: "ashk" }, env)).rejects.toMatchObject({ code: "self" });
    const r = await sendRequest(db, a, { username: "brockrocks" }, env);
    expect(r.status).toBe("sent");
    expect((await friendsView(db, b.id)).incoming).toHaveLength(1);
    // B sending back accepts
    expect((await sendRequest(db, b, { username: "AshK" }, env)).status).toBe("friends");
    const fid = (await friendsView(db, a.id)).friends[0].id;
    await expect(listDirect(db, c as V, fid, env)).rejects.toThrow(); // not theirs
    await sendDirect(db, a, fid, "want to trade?", env);
    await expect(sendDirect(db, a, fid, "my cashapp is $ash", env)).rejects.toMatchObject({ code: "off_platform" });
    const view = await listDirect(db, b, fid, env);
    expect(view.messages.map((m) => m.body)).toEqual(["want to trade?"]);
    expect((await friendsView(db, a.id)).friends[0]).not.toHaveProperty("aId");
    await reportDirect(db, b, view.messages[0].id, "spam");
    expect(await db.siteChatFlag.count({ where: { room: "dm", customerId: a.id, source: "report" } })).toBe(1);
    await block(db, b, { friendId: fid });
    expect((await friendsView(db, a.id)).friends).toHaveLength(0);
    await expect(sendRequest(db, a, { username: "BrockRocks" }, env)).rejects.toMatchObject({ code: "unavailable" });
  });

  it("trades: card for card, both confirm, trade hold, atomic swap and conflicts, history and staff undo", async () => {
    const fid = await befriend(a, b);
    const a1 = await card(a.id, "Pikachu"), a2 = await card(a.id, "Fresh Pull", 1), b1 = await card(b.id, "Charmander");
    const builder = await tradeBuilder(db, a, fid, env);
    expect(builder.mine.find((x) => x.id === a2)?.tradable).toBe(false); // trade hold
    // Trade sheets show Cardbit's current Sell Back offer as a value reference (never retail or market).
    expect(JSON.stringify(builder)).not.toMatch(/retail|market/i);
    expect(builder.mine.find((x) => x.id === a1)?.sellBack).toBeNull(); // no price yet
    const a1Copy = await db.siteCopy.findUniqueOrThrow({ where: { id: a1 } });
    const b1Copy = await db.siteCopy.findUniqueOrThrow({ where: { id: b1 } });
    await db.sitePrice.create({ data: { printingKey: priceKey(a1Copy.printingKey, "NM"), retailBits: 1000, buybackBits: 800 } });
    await db.sitePrice.create({ data: { printingKey: priceKey(b1Copy.printingKey, "NM"), retailBits: 500, buybackBits: 600 } }); // above retail: refused like the vault
    const priced = await tradeBuilder(db, a, fid, env);
    expect(priced.mine.find((x) => x.id === a1)?.sellBack).toBe(800);
    expect(priced.theirs.find((x) => x.id === b1)?.sellBack).toBeNull();
    await expect(proposeTrade(db, a, { friendId: fid, give: [a1], get: [] }, { env })).rejects.toMatchObject({ code: "empty" });
    await expect(proposeTrade(db, a, { friendId: fid, give: [a2], get: [b1] }, { env })).rejects.toMatchObject({ code: "unavailable" });
    await expect(proposeTrade(db, a, { friendId: fid, give: [b1], get: [a1] }, { env })).rejects.toMatchObject({ code: "unavailable" });
    const t = await proposeTrade(db, a, { friendId: fid, give: [a1], get: [b1], requestId: "req-12345678" }, { env });
    const replay = await proposeTrade(db, a, { friendId: fid, give: [a1], get: [b1], requestId: "req-12345678" }, { env });
    expect(replay).toMatchObject({ id: t.id, replay: true });
    // only the recipient can accept
    await expect(acceptTrade(db, a, t.id, { env })).rejects.toMatchObject({ code: "not_found" });
    // excluded-state IP blocks
    await expect(acceptTrade(db, b, t.id, { env, ip: "8.8.8.8", geo: async () => ({ country: "US", region: "WA" }) })).rejects.toMatchObject({ code: "region" });
    // concurrent accepts: exactly one swap
    const results = await Promise.allSettled([acceptTrade(db, b, t.id, { env }), acceptTrade(db, b, t.id, { env })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2); // second is an idempotent replay
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: a1 } })).ownerId).toBe(b.id);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: b1 } })).ownerId).toBe(a.id);
    expect(await db.siteLedger.count({ where: { customerId: { in: [a.id, b.id] } } })).toBe(0); // no Cardbits moved
    // received cards get a fresh trade hold
    expect((await tradeBuilder(db, b, fid, env)).mine.find((x) => x.id === a1)?.tradable).toBe(false);
    // history on both sides
    expect((await tradesView(db, a)).history[0]).toMatchObject({ status: "completed", direction: "sent" });
    expect((await tradesView(db, b)).history[0].youGet[0]).toMatchObject({ name: "Pikachu", sellBack: 800 });
    expect((await tradesView(db, b)).history[0]).toMatchObject({ status: "completed", direction: "received" });
    // staff undo
    await staffUndoTrade(db, "staff@cardbit.com", t.id, "fraud check");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: a1 } })).ownerId).toBe(a.id);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: b1 } })).ownerId).toBe(b.id);
    expect((await db.siteTrade.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("reversed");
  });

  it("a sell-back or shipment before accept makes the trade fail with nothing moved", async () => {
    const fid = await befriend(a, b);
    const a1 = await card(a.id, "Bulbasaur"), b1 = await card(b.id, "Squirtle"), b2 = await card(b.id, "Eevee");
    const t = await proposeTrade(db, a, { friendId: fid, give: [a1], get: [b1, b2] }, { env });
    const t2 = await proposeTrade(db, a, { friendId: fid, give: [a1], get: [b2] }, { env });
    // B sells back b2 (same conditional move the store uses)
    await db.siteCopy.updateMany({ where: { id: b2, ownerId: b.id, status: "VAULTED" }, data: { status: "DRAFT", ownerId: null } });
    await expect(acceptTrade(db, b, t.id, { env })).rejects.toMatchObject({ code: "unavailable" });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: a1 } })).ownerId).toBe(a.id);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: b1 } })).ownerId).toBe(b.id);
    expect((await db.siteTrade.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("failed");
    await closeTrade(db, a, t2.id, "cancel");
    expect((await db.siteTrade.findUniqueOrThrow({ where: { id: t2.id } })).status).toBe("cancelled");
    // frozen accounts can't trade
    const t3 = await proposeTrade(db, a, { friendId: fid, give: [a1], get: [b1] }, { env });
    await db.siteCustomer.update({ where: { id: a.id }, data: { frozenAt: new Date() } });
    await expect(acceptTrade(db, b, t3.id, { env })).rejects.toMatchObject({ code: "on_hold" });
  });

  it("private profiles show to friends; vault shows unless hidden; blocked profiles read as not found", async () => {
    const slug = await ensureSlug(db, a.id);
    await card(a.id, "Mew");
    await db.siteCustomer.update({ where: { id: a.id }, data: { profilePublic: false } });
    expect(await collectorProfile(db, slug, b.id)).toBeNull();
    await befriend(a, b);
    const p = await collectorProfile(db, slug, b.id);
    expect(p?.friend).toBe("friends");
    expect(p?.vault?.cards.map((x) => x.name)).toEqual(["Mew"]);
    await db.siteCustomer.update({ where: { id: a.id }, data: { vaultPublic: false } });
    expect((await collectorProfile(db, slug, b.id))?.vault).toBeNull();
    expect((await collectorProfile(db, slug, a.id))?.vault?.count).toBe(1);
    await block(db, a, { username: "BrockRocks" });
    expect(await collectorProfile(db, slug, b.id)).toBeNull();
  });
});
