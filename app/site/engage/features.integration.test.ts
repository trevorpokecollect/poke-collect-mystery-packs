// Pre-launch features (Trevor, Nov 30 2026): F1 missions, F2 Want List alerts + F12 bell, F3 Pokédex,
// F4 profiles, F6 referrals, F8 exchange, F11 events. Runs against TEST_DATABASE_URL.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { applyLedger, balanceOf, postLedger } from "../core/ledger.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { storeAction, storeState } from "../store/store.server";
import { claimMission, missionsView } from "./missions.server";
import { dexView, syncDex } from "./dex.server";
import { UNOPENED_HOLD_MS, recentlyBought, unlocksView } from "./unlocks.server";
import { listNotices, markNoticesRead } from "./notices.server";
import { checkWantAlerts, wantKeyParts } from "./wants.server";
import { CheckoutCodeError, inviteCodeAtCheckout, awardReferralFriend, clawReferralFriend, claimReferral, referralCode, referralFriendAmount, referralView, runReferrals } from "./referrals.server";
import { claimShareReward, shareRewardToday } from "./share-reward.server";
import { clearEventCache, createEvent } from "./events.server";
import { collectorProfile, ensureSlug, profileLinks, setProfilePublic } from "./profiles.server";
import type { Mailer } from "../email/mailer.server";

import { lockedBits } from "../promos/unlock.server";
const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const card = (eventKey: string, quantity: number, name: string) => ({
  eventKey, quantity, title: `${name} - 1/100`, game: "pokemon", setName: "Test Set", number: "1/100",
  name, finish: "Holofoil", language: "English", condition: "Near Mint",
});
const sent: string[] = [];
const mailer: Mailer = { live: false, send: async (m) => { sent.push(m.to + ":" + m.subject); return { id: null }; } };
const deps = { db, mailer, env: { ...process.env, SITE_REFERRALS: "on" } };
const wipe = async () => {
  for (const t of ["siteNotice", "siteMissionClaim", "siteDexEntry", "siteReferral", "siteReferralCode", "siteEvent", "siteEmail"] as const)
    await (db[t] as unknown as { deleteMany: () => Promise<unknown> }).deleteMany();
  await db.siteRequest.deleteMany();
  await db.sitePull.deleteMany();
  await db.siteOpeningFair.deleteMany();
  await db.siteFairSeed.deleteMany();
  await db.siteWant.deleteMany();
  await db.appValue.deleteMany({ where: { key: "site:want-alerts-checked" } });
  await db.siteOpening.deleteMany();
  await db.sitePrice.deleteMany();
  await db.siteCopyEvent.deleteMany();
  await db.siteCopy.deleteMany();
  await db.siteIntakeReceipt.deleteMany();
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  await db.siteTopup.deleteMany({ where: { billingZip: "35758" } });
  await db.siteSession.deleteMany({ where: { id: { startsWith: "s-" } } });
  await db.cardbitXpEvent.deleteMany({ where: { shop: "cardbit-site" } });
  await db.cardbitSparkTxn.deleteMany({ where: { shop: "cardbit-site" } });
  await db.cardbitSparkWallet.deleteMany({ where: { shop: "cardbit-site" } });
  await db.cardbitProfile.deleteMany({ where: { shop: "cardbit-site" } });
  await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@feat.test" } } });
  clearEventCache();
};

describe.skipIf(!url)("pre-launch features", () => {
  let me: Awaited<ReturnType<typeof db.siteCustomer.create>>;
  const env: Record<string, string | undefined> = {};
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    for (const k of ["CARDBIT_SITE", "CARDBIT_SPARKS", "CARDBIT_LEVELS"]) env[k] = process.env[k];
    process.env.CARDBIT_SITE = "on";
    process.env.CARDBIT_SPARKS = "on";
    process.env.CARDBIT_LEVELS = "on";
  });
  beforeEach(async () => {
    await wipe();
    sent.length = 0;
    me = await db.siteCustomer.create({ data: { email: "me@feat.test" } });
    await postLedger(db, { customerId: me.id, delta: 5000, kind: "ADJUST", idempotencyKey: `seed:${me.id}` });
    await confirmAge(db, "cardbit-site", me.id, "signup");
  });
  afterAll(async () => {
    await wipe();
    await db.sitePack.updateMany({ data: { active: false, limitedUntil: null, limitedLabel: null } });
    await db.$disconnect();
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });

  const openOne = async (name: string, key: string) => {
    await receiveSiteIntake(db, { ...card(key, 1, name), priceBits: 300, buybackBits: 200 });
    await db.siteCopy.updateMany({ where: { status: { in: ["FOR_SALE", "DRAFT"] }, ownerId: null }, data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1 } });
    return storeAction(db, me, { action: "open", requestId: randomUUID(), id: "cobalt" });
  };

  it("F8 exchange: sells vault cards and buys a single in one step, all or nothing, idempotent", async () => {
    await receiveSiteIntake(db, card("fx:mine", 2, "Mew"));
    const mine = await db.siteCopy.findMany({ orderBy: { id: "asc" } });
    await db.sitePrice.create({ data: { printingKey: priceKey(mine[0].printingKey, mine[0].condition), retailBits: 300, buybackBits: 240 } });
    await db.siteCopy.updateMany({ data: { status: "VAULTED", ownerId: me.id } });
    await receiveSiteIntake(db, { ...card("fx:shop", 1, "Charizard"), number: "4/102", title: "Charizard - 4/102" });
    const shopCopy = await db.siteCopy.findFirstOrThrow({ where: { status: "FOR_SALE" } });
    await db.sitePrice.create({ data: { printingKey: priceKey(shopCopy.printingKey, shopCopy.condition), retailBits: 5400, buybackBits: 4000 } });
    const single = (await storeState(db, me)).singles[0];
    const ids = mine.map((c) => c.id);
    // wrong credit or price: nothing moves
    await expect(storeAction(db, me, { action: "exchange", requestId: randomUUID(), id: single.id, copyIds: ids, amount: 400, price: 5400 })).rejects.toMatchObject({ code: "catalog_changed" });
    await expect(storeAction(db, me, { action: "exchange", requestId: randomUUID(), id: single.id, copyIds: ids, amount: 480, price: 5300 })).rejects.toMatchObject({ code: "catalog_changed" });
    expect(await db.siteCopy.count({ where: { ownerId: me.id, status: "VAULTED" } })).toBe(2);
    // short: 5000 + 480 covers 5400, but 5000 + 240 would not
    await expect(storeAction(db, me, { action: "exchange", requestId: randomUUID(), id: single.id, copyIds: [ids[0]], amount: 240, price: 5400 })).rejects.toMatchObject({ code: "insufficient_bits" });
    expect(await balanceOf(db, me.id)).toBe(5000);
    expect(await db.siteCopy.count({ where: { ownerId: me.id, status: "VAULTED" } })).toBe(2);
    const requestId = randomUUID();
    const a = { action: "exchange", requestId, id: single.id, copyIds: ids, amount: 480, price: 5400 };
    const [r1, r2] = await Promise.all([storeAction(db, me, a), storeAction(db, me, a)]);
    expect(r1).toEqual(r2);
    expect(r1).toMatchObject({ credited: 480, charged: 5400, net: -4920, copyId: shopCopy.id });
    expect(await balanceOf(db, me.id)).toBe(5000 + 480 - 5400);
    expect(await db.siteLedger.count({ where: { customerId: me.id, kind: "BUYBACK" } })).toBe(2);
    expect(await db.siteLedger.count({ where: { customerId: me.id, kind: "SINGLE" } })).toBe(1);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: shopCopy.id } })).ownerId).toBe(me.id);
  });

  it("F8 exchange before the first top-up: the sale pays the single in full, half of any leftover is Locked", async () => {
    const was = process.env.SITE_TOPUP_LOCK;
    process.env.SITE_TOPUP_LOCK = "on";
    try {
      await receiveSiteIntake(db, card("fxl:mine", 2, "Mew"));
      const mine = await db.siteCopy.findMany({ orderBy: { id: "asc" } });
      await db.sitePrice.create({ data: { printingKey: priceKey(mine[0].printingKey, mine[0].condition), retailBits: 300, buybackBits: 240 } });
      await db.siteCopy.updateMany({ data: { status: "VAULTED", ownerId: me.id } });
      await receiveSiteIntake(db, { ...card("fxl:shop", 2, "Pikachu"), number: "58/102", title: "Pikachu - 58/102" });
      const shop = await db.siteCopy.findMany({ where: { status: "FOR_SALE" } });
      await db.sitePrice.create({ data: { printingKey: priceKey(shop[0].printingKey, shop[0].condition), retailBits: 300, buybackBits: 200 } });
      const single = (await storeState(db, me)).singles[0];
      const ids = mine.map((c) => c.id);
      // 480 for the two cards, 300 for the single: 180 left over, 90 of it Locked.
      const r = await storeAction(db, me, { action: "exchange", requestId: randomUUID(), id: single.id, copyIds: ids, amount: 480, price: 300 });
      expect(r).toMatchObject({ credited: 390, locked: 90, charged: 300, net: 90 });
      expect(await balanceOf(db, me.id)).toBe(5000 + 480 - 300 - 90);
      expect(await lockedBits(db, me.id)).toBe(90);
    } finally {
      if (was === undefined) delete process.env.SITE_TOPUP_LOCK; else process.env.SITE_TOPUP_LOCK = was;
      await db.siteLockedBits.deleteMany({ where: { customerId: me.id } });
    }
  });

  it("F3 + F1: a pull registers its species for good; missions claim once and pay XP + Sparks", async () => {
    await expect(claimMission(db, me.id, "first-pack")).rejects.toMatchObject({ code: "not_done" });
    const r = await openOne("Charizard ex", "fx:dex");
    let dex = await dexView(db, me.id);
    expect(dex.entries.map((e) => e.name)).toEqual(["Charizard"]);
    expect(dex.collections.find((c) => c.id === "kanto-starters")?.have).toBe(1);
    // sell it back: the Pokédex keeps the entry
    const copyId = (await db.siteCopy.findFirstOrThrow({ where: { openingId: String(r.openingId) } })).id;
    const offer = (await storeState(db, me)).binder.find((c) => c.id === copyId)!.buybackBits as number;
    await storeAction(db, me, { action: "buyback", requestId: randomUUID(), id: copyId, amount: offer });
    await syncDex(db, me.id);
    dex = await dexView(db, me.id);
    expect(dex.count).toBe(1);
    const view = await missionsView(db, me.id);
    expect(view.missions.find((m) => m.id === "first-pack")).toMatchObject({ state: "ready", progress: 1 });
    expect(view.missions.find((m) => m.id === "packs-10")).toMatchObject({ state: "open", progress: 1 });
    const sparksBefore = (await db.cardbitSparkWallet.findUnique({ where: { shop_customerId: { shop: "cardbit-site", customerId: me.id } } }))?.balance ?? 0;
    const [a, b] = await Promise.all([claimMission(db, me.id, "first-pack"), claimMission(db, me.id, "first-pack")]);
    expect([a.already, b.already].sort()).toEqual([false, true]);
    expect(await db.siteMissionClaim.count({ where: { customerId: me.id } })).toBe(1);
    expect(await db.cardbitXpEvent.count({ where: { shop: "cardbit-site", eventKey: `mission:${me.id}:first-pack` } })).toBe(1);
    const sparksAfter = (await db.cardbitSparkWallet.findUniqueOrThrow({ where: { shop_customerId: { shop: "cardbit-site", customerId: me.id } } })).balance;
    expect(sparksAfter - sparksBefore).toBe(100);
    const notices = await listNotices(db, me.id);
    expect(notices.notices[0]).toMatchObject({ kind: "mission", title: "Badge Earned: First Rip" });
    // someone else can't read or mark my notices
    const other = await db.siteCustomer.create({ data: { email: "o@feat.test" } });
    expect(await markNoticesRead(db, other.id, notices.notices.map((n) => n.id))).toBe(0);
    expect((await listNotices(db, other.id)).notices).toHaveLength(0);
    expect(await markNoticesRead(db, me.id)).toBe(1);
  });

  it("Dec 24 2026: a pull the unlock toasts already know about is listed as just bought, for 15 minutes", async () => {
    const r = await openOne("Pikachu", "fx:hold"), id = String(r.openingId);
    expect((await unlocksView(db, me.id)).dex.recent.map((e) => e.name)).toContain("Pikachu"); // known the moment the pack is bought
    const at = (await db.siteOpening.findUniqueOrThrow({ where: { id } })).revealedAt!.getTime();
    expect(await recentlyBought(db, me.id, at + 60_000)).toEqual([{ id, holdMs: UNOPENED_HOLD_MS - 60_000 }]);
    expect(await recentlyBought(db, me.id, at + UNOPENED_HOLD_MS + 1)).toEqual([]);
    const other = await db.siteCustomer.create({ data: { email: "o@feat.test" } });
    expect(await recentlyBought(db, other.id, at + 1000)).toEqual([]);
    await db.siteOpening.update({ where: { id }, data: { reversedAt: new Date() } });
    expect(await recentlyBought(db, me.id, at + 1000)).toEqual([]);
  });

  it("Dec 17 fix: a sold-back Legendary pulled again by someone else stays on the first puller's Pulls missions", async () => {
    await db.sitePack.update({ where: { id: "cobalt" }, data: { tierRules: [{ name: "Common", min: 0 }, { name: "Legendary", min: 100 }] } });
    try {
      const r = await openOne("Charizard ex", "fx:legend");
      const copy = await db.siteCopy.findFirstOrThrow({ where: { openingId: String(r.openingId) } });
      expect(copy.pulledTier).toBe("Legendary");
      expect(await db.sitePull.findMany({ where: { customerId: me.id }, select: { copyId: true, tier: true, backfill: true } })).toEqual([{ copyId: copy.id, tier: "Legendary", backfill: false }]);
      const legendary = async (id: string) => (await missionsView(db, id)).missions.find((m) => m.id === "legendary-1")!;
      expect(await legendary(me.id)).toMatchObject({ state: "ready", progress: 1 });
      // sell it back, it goes back into the pack, and another collector pulls that same copy
      const offer = (await storeState(db, me)).binder.find((c) => c.id === copy.id)!.buybackBits as number;
      await storeAction(db, me, { action: "buyback", requestId: randomUUID(), id: copy.id, amount: offer });
      await db.siteCopy.update({ where: { id: copy.id }, data: { status: "POOLED", packId: "cobalt", ownerId: null, autoRestock: false } });
      const other = await db.siteCustomer.create({ data: { email: "other@feat.test" } });
      await postLedger(db, { customerId: other.id, delta: 5000, kind: "ADJUST", idempotencyKey: `seed:${other.id}` });
      await confirmAge(db, "cardbit-site", other.id, "signup");
      const r2 = await storeAction(db, other, { action: "open", requestId: randomUUID(), id: "cobalt" });
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: copy.id } })).openingId).toBe(String(r2.openingId));
      // both collectors keep the pull; claiming still works for the first one
      expect(await legendary(me.id)).toMatchObject({ state: "ready", progress: 1 });
      expect(await legendary(other.id)).toMatchObject({ state: "ready", progress: 1 });
      expect(await claimMission(db, me.id, "legendary-1")).toMatchObject({ already: false });

      // Openings from before the pull record are filled in from the Verified Shuffle picks, once
      await db.sitePull.deleteMany({ where: { customerId: me.id } });
      expect(await legendary(me.id)).toMatchObject({ state: "claimed", progress: 1 });
      expect(await db.sitePull.findMany({ where: { customerId: me.id }, select: { copyId: true, tier: true, backfill: true } })).toEqual([{ copyId: copy.id, tier: "Legendary", backfill: true }]);
      await missionsView(db, me.id);
      expect(await db.sitePull.count({ where: { customerId: me.id } })).toBe(1);
      // a staff-reversed opening never counts
      await db.siteOpening.update({ where: { id: String(r2.openingId) }, data: { reversedAt: new Date() } });
      expect(await legendary(other.id)).toMatchObject({ state: "open", progress: 0 });
    } finally {
      await db.sitePack.update({ where: { id: "cobalt" }, data: { tierRules: Prisma.DbNull } });
    }
  });

  it("Dec 4 missions: new metrics count, click-only missions pay XP once and no Sparks, free missions never pay Sparks", async () => {
    await openOne("Pikachu", "fx:m1");
    let view = await missionsView(db, me.id);
    const get = (id: string) => view.missions.find((m) => m.id === id)!;
    expect(get("open-cobalt")).toMatchObject({ state: "ready", cat: "Missions", group: "Packs" });
    expect(get("pack-sampler")).toMatchObject({ state: "open", progress: 1, goal: 5 });
    expect(get("dex-1")).toMatchObject({ state: "ready", cat: "Achievements" });
    expect(get("gen-1-25")).toMatchObject({ progress: 1, chain: "gen-1" });
    expect(get("collection-pika-pals").goal).toBe(8);
    expect(get("follow-instagram")).toMatchObject({ state: "open", href: "https://www.instagram.com/cardbitshop", sparks: 0 });
    // every mission id has badge art, ids are unique, and free/social/click missions pay no Sparks
    const { MISSIONS } = await import("./missions.server");
    expect(new Set(MISSIONS.map((m) => m.id)).size).toBe(MISSIONS.length);
    expect(view.missions.filter((m) => !m.art).map((m) => m.id)).toEqual([]);
    expect(MISSIONS.filter((m) => ["Community", "Follow"].includes(m.group) || ["spins", "spinCards", "sparkShop", "click"].includes(m.metric)).filter((m) => m.sparks > 0)).toEqual([]);
    const [a, b] = await Promise.all([claimMission(db, me.id, "follow-instagram"), claimMission(db, me.id, "follow-instagram")]);
    expect([a.already, b.already].sort()).toEqual([false, true]);
    expect(a.sparks + b.sparks).toBe(0);
    expect(await db.cardbitXpEvent.count({ where: { shop: "cardbit-site", eventKey: `mission:${me.id}:follow-instagram` } })).toBe(1);
    await expect(claimMission(db, me.id, "friend-1")).rejects.toMatchObject({ code: "not_done" });
    view = await missionsView(db, me.id);
    expect(get("follow-instagram").state).toBe("claimed");
  });

  it("Jan 2 2027: missions for a pack that's off sale are hidden, unless they're already done", async () => {
    const ids = async (id: string) => (await missionsView(db, id)).missions.map((m) => m.id);
    const was = await db.sitePack.findUnique({ where: { id: "prism" }, select: { active: true } });
    expect(was).not.toBeNull();
    try {
      await db.sitePack.update({ where: { id: "prism" }, data: { active: true } });
      const open = await ids(me.id);
      await db.sitePack.update({ where: { id: "prism" }, data: { active: false } });
      const shut = await ids(me.id);
      const gone = open.filter((x) => !shut.includes(x));
      expect(gone.length).toBeGreaterThan(0);
      await db.siteMissionClaim.create({ data: { customerId: me.id, missionId: gone[0] } });
      expect(await ids(me.id)).toContain(gone[0]);
    } finally {
      await db.sitePack.update({ where: { id: "prism" }, data: { active: was!.active } });
    }
  });

  it("Daily & Weekly missions: count only this period, claim once per period, no badges, Sparks only on paid steps", async () => {
    const { periodView, weekOf, PERIOD_MISSIONS } = await import("./periodic.server");
    expect(weekOf("2026-12-06")).toBe("2026-11-30"); // Sunday -> Monday before
    expect(weekOf("2026-12-07")).toBe("2026-12-07");
    expect(PERIOD_MISSIONS.filter((m) => ["checkin", "spin", "checkinDays"].includes(m.metric) && m.sparks > 0)).toEqual([]);
    let v = await periodView(db, me.id);
    expect(v.missions.find((m) => m.id === "daily-pack")).toMatchObject({ state: "open", progress: 0 });
    await openOne("Bulbasaur", "fx:p1");
    v = await periodView(db, me.id);
    expect(v.missions.find((m) => m.id === "daily-pack")).toMatchObject({ state: "ready", progress: 1 });
    expect(v.missions.find((m) => m.id === "weekly-dex")).toMatchObject({ progress: 1 });
    const before = (await db.cardbitSparkWallet.findUnique({ where: { shop_customerId: { shop: "cardbit-site", customerId: me.id } } }))?.balance ?? 0;
    const [a, b] = await Promise.all([claimMission(db, me.id, "daily-pack"), claimMission(db, me.id, "daily-pack")]);
    expect([a.already, b.already].sort()).toEqual([false, true]);
    expect((await db.cardbitSparkWallet.findUniqueOrThrow({ where: { shop_customerId: { shop: "cardbit-site", customerId: me.id } } })).balance - before).toBe(25);
    await expect(claimMission(db, me.id, "daily-all")).rejects.toMatchObject({ code: "not_done" });
    // a claim from yesterday doesn't block today
    const claim = await db.siteMissionClaim.findFirstOrThrow({ where: { customerId: me.id, missionId: { startsWith: "daily-pack:" } } });
    await db.siteMissionClaim.update({ where: { customerId_missionId: { customerId: me.id, missionId: claim.missionId } }, data: { missionId: "daily-pack:2000-01-01" } });
    expect((await periodView(db, me.id)).missions.find((m) => m.id === "daily-pack")!.state).toBe("ready");
    // periodic claims never show up as badges
    const view = await missionsView(db, me.id);
    expect(view.badges.some((x) => x.id.startsWith("daily"))).toBe(false);
    expect(view.period.missions).toHaveLength(10);
  });

  it("F2: a want that comes into stock gets one bell notice and one email, not repeats", async () => {
    await receiveSiteIntake(db, card("fx:want", 1, "Gengar"));
    const c = await db.siteCopy.findFirstOrThrow();
    await db.siteWant.create({ data: { customerId: me.id, cardKey: JSON.stringify(wantKeyParts(c)) } });
    await db.siteCopy.update({ where: { id: c.id }, data: { status: "DRAFT" } });
    await checkWantAlerts(deps);
    expect((await listNotices(db, me.id)).unread).toBe(0);
    await db.siteCopy.update({ where: { id: c.id }, data: { status: "FOR_SALE" } });
    await checkWantAlerts(deps);
    await checkWantAlerts(deps);
    const n = await listNotices(db, me.id);
    expect(n.notices.filter((x) => x.kind === "want")).toHaveLength(1);
    expect(await db.siteEmail.count({ where: { kind: "want_restock" } })).toBe(1);
  });

  it("F2 on several app-site copies: two clocks running at once still alert once", async () => {
    await receiveSiteIntake(db, card("fx:want2", 1, "Haunter"));
    const c = await db.siteCopy.findFirstOrThrow();
    await db.siteWant.create({ data: { customerId: me.id, cardKey: JSON.stringify(wantKeyParts(c)), createdAt: new Date(Date.now() - 86_400_000) } });
    await Promise.all([checkWantAlerts(deps), checkWantAlerts(deps), checkWantAlerts(deps)]);
    expect((await listNotices(db, me.id)).notices.filter((x) => x.kind === "want")).toHaveLength(1);
    expect(await db.siteEmail.count({ where: { kind: "want_restock" } })).toBe(1);
  });

  it("F2: a card that is here when it's hearted isn't \"back\"; it alerts once it has left and returned", async () => {
    await receiveSiteIntake(db, card("fx:want3", 1, "Gengar"));
    const c = await db.siteCopy.findFirstOrThrow();
    await checkWantAlerts(deps);
    await db.siteWant.create({ data: { customerId: me.id, cardKey: JSON.stringify(wantKeyParts(c)) } });
    const alerts = async () => (await listNotices(db, me.id)).notices.filter((x) => x.kind === "want").length;
    for (const [status, n] of [["FOR_SALE", 0], ["DRAFT", 0], ["FOR_SALE", 1]] as const) {
      await db.siteCopy.update({ where: { id: c.id }, data: { status } });
      await checkWantAlerts(deps);
      expect(await alerts()).toBe(n);
    }
    expect(await db.siteEmail.count({ where: { kind: "want_restock" } })).toBe(1);
  });

  it("F2 reads every saved card, past the oldest 5,000, and the ones never looked at before start quietly", async () => {
    await receiveSiteIntake(db, card("fx:want4", 1, "Mew"));
    const c = await db.siteCopy.findFirstOrThrow();
    const other = await db.siteCustomer.create({ data: { email: "many@feat.test" } });
    const at = (min: number) => new Date(Date.now() - min * 60_000);
    await db.siteWant.createMany({ data: Array.from({ length: 5_001 }, (_, i) => ({ customerId: other.id, cardKey: JSON.stringify(["english", "set", String(i), "holofoil"]), createdAt: at(10_000 - i / 10) })) });
    await db.siteWant.create({ data: { customerId: me.id, cardKey: JSON.stringify(wantKeyParts(c)), createdAt: at(1_000) } });
    const run = async (status: string) => { await db.siteCopy.update({ where: { id: c.id }, data: { status } }); return checkWantAlerts(deps); };
    expect(await run("FOR_SALE")).toEqual({ checked: 5_002, alerted: 0 });
    await run("DRAFT");
    expect(await run("FOR_SALE")).toEqual({ checked: 5_002, alerted: 1 });
  });

  it("invite code typed into the checkout Promo Code box (Dec 11 2026)", async () => {
    process.env.SITE_REFERRALS = "on";
    const inviter = await db.siteCustomer.create({ data: { email: "invc@feat.test" } });
    const code = await referralCode(db, inviter.id);
    // not an invite code: left to the promo check
    expect(await inviteCodeAtCheckout(db, me, "NOTACODE1", 2000)).toBe(false);
    // own code, too small a first top-up, then attached (and idempotent)
    await expect(inviteCodeAtCheckout(db, inviter, code, 2000)).rejects.toThrow(/your own invite code/);
    await expect(inviteCodeAtCheckout(db, me, code, 900)).rejects.toThrow(/\$10 or more/);
    expect(await db.siteReferral.count()).toBe(0);
    expect(await inviteCodeAtCheckout(db, me, ` ${code.toLowerCase()} `, 2000)).toBe(true);
    expect(await inviteCodeAtCheckout(db, me, code, 5000)).toBe(true);
    expect(await db.siteReferral.count({ where: { refereeId: me.id, referrerId: inviter.id } })).toBe(1);
    // a second, different invite code on the same account
    const other = await db.siteCustomer.create({ data: { email: "invc2@feat.test" } });
    await expect(inviteCodeAtCheckout(db, me, await referralCode(db, other.id), 2000)).rejects.toThrow(/already used a friend/);
    // already bought before typing the code (the support case): clear reason, nothing attached
    const late = await db.siteCustomer.create({ data: { email: "late@feat.test" } });
    await postLedger(db, { customerId: late.id, delta: 1000, kind: "TOPUP", idempotencyKey: `tu:${late.id}` });
    const err = await inviteCodeAtCheckout(db, late, code, 5000).catch((e) => e);
    expect(err).toBeInstanceOf(CheckoutCodeError);
    expect(String(err.message)).toMatch(/before its first top-up/);
    expect(await db.siteReferral.count({ where: { refereeId: late.id } })).toBe(0);
    // a real promo code with the same text wins
    await db.sitePromoCode.create({ data: { code: "CLASH77", kind: "FLAT", value: 100 } });
    await db.siteReferralCode.update({ where: { customerId: other.id }, data: { code: "CLASH77" } });
    expect(await inviteCodeAtCheckout(db, late, "CLASH77", 5000)).toBe(false);
    await db.sitePromoCode.deleteMany({ where: { code: "CLASH77" } });
  });

  it("F6 referrals: claim rules, payout after the hold, void on chargeback", async () => {
    const inviter = await db.siteCustomer.create({ data: { email: "inv@feat.test" } });
    const code = await referralCode(db, inviter.id);
    expect(await referralCode(db, inviter.id)).toBe(code);
    await expect(claimReferral(db, inviter, code)).rejects.toMatchObject({ code: "self" });
    const old = await db.siteCustomer.create({ data: { email: "old@feat.test", createdAt: new Date(Date.now() - 10 * 86_400_000) } });
    await expect(claimReferral(db, old, code)).rejects.toMatchObject({ code: "too_late" });
    expect(await claimReferral(db, me, code)).toMatchObject({ already: false });
    expect(await claimReferral(db, me, code)).toMatchObject({ already: true });
    expect((await db.siteReferral.findFirstOrThrow()).terms).toBe(2);
    // Terms 2, minimum $10 since Jan 2 2027: first top-up $10 -> qualified, then the inviter gets 500 after 14 days, once (the friend's extra
    // comes with the top-up itself, so nothing for the friend here); the inviter gets a flat 500
    await postLedger(db, { customerId: me.id, delta: 1000, kind: "TOPUP", idempotencyKey: `tu:${me.id}` });
    expect(await referralView(db, inviter.id, "https://cardbit.com")).toMatchObject({ joined: 1, holding: 0, waiting: 1 });
    await runReferrals(deps);
    expect((await db.siteReferral.findFirstOrThrow()).status).toBe("QUALIFIED");
    expect(await referralView(db, inviter.id, "https://cardbit.com")).toMatchObject({ joined: 1, holding: 1, waiting: 1 });
    const later = new Date(Date.now() + 15 * 86_400_000);
    await Promise.all([runReferrals(deps, later), runReferrals(deps, later)]);
    expect((await db.siteReferral.findFirstOrThrow()).status).toBe("PAID");
    expect(await balanceOf(db, inviter.id)).toBe(500);
    expect(await balanceOf(db, me.id)).toBe(5000 + 1000);
    expect(await db.siteLedger.count({ where: { kind: "BONUS", ref: { startsWith: "referral:" } } })).toBe(1);
    expect(await referralView(db, inviter.id, "https://cardbit.com")).toMatchObject({ bits: 500, friendPct: 20, friendCapBits: 1000, minTopupBits: 1000, holding: 0, paid: 1, earnedBits: 500 });
    // chargeback after payout takes the inviter's bonus back (as far as the balance allows)
    await postLedger(db, { customerId: me.id, delta: -1000, kind: "CHARGEBACK", idempotencyKey: `cb:${me.id}` });
    await runReferrals(deps, later);
    expect((await db.siteReferral.findFirstOrThrow()).status).toBe("REVERSED");
    expect(await balanceOf(db, inviter.id)).toBe(0);
    // a friend whose first top-up is under $10 doesn't qualify
    const small = await db.siteCustomer.create({ data: { email: "small@feat.test" } });
    await claimReferral(db, small, code);
    await postLedger(db, { customerId: small.id, delta: 900, kind: "TOPUP", idempotencyKey: `tu:${small.id}` });
    await runReferrals(deps);
    expect(await db.siteReferral.findUniqueOrThrow({ where: { refereeId: small.id } })).toMatchObject({ status: "VOID", voidReason: "first top-up under $10" });
    // a second friend whose top-up is charged back during the hold is voided, nothing paid
    const friend2 = await db.siteCustomer.create({ data: { email: "f2@feat.test" } });
    await claimReferral(db, friend2, code);
    await postLedger(db, { customerId: friend2.id, delta: 5000, kind: "TOPUP", idempotencyKey: `tu:${friend2.id}` });
    await runReferrals(deps);
    await postLedger(db, { customerId: friend2.id, delta: -5000, kind: "CHARGEBACK", idempotencyKey: `cb:${friend2.id}` });
    await runReferrals(deps, later);
    expect((await db.siteReferral.findUniqueOrThrow({ where: { refereeId: friend2.id } })).status).toBe("VOID");
    expect(await balanceOf(db, inviter.id)).toBe(0);
  });

  it("F6 referrals (Dec 4): shared connection/device/card or a refund voids the bonus", async () => {
    const inviter = await db.siteCustomer.create({ data: { email: "inv2@feat.test" } });
    const code = await referralCode(db, inviter.id);
    const later = new Date(Date.now() + 15 * 86_400_000);
    const topup = (customerId: string, extra: Record<string, string>) =>
      db.siteTopup.create({ data: { customerId, baseBits: 1000, bonusBits: 0, cents: 1000, status: "CREDITED", billingState: "AL", billingZip: "35758", ...extra } });
    const friend = async (n: string) => { const f = await db.siteCustomer.create({ data: { email: `${n}@feat.test` } }); await claimReferral(db, f, code); return f; };
    const fund = (id: string) => postLedger(db, { customerId: id, delta: 2000, kind: "TOPUP", idempotencyKey: `tu:${id}` });
    const status = async (id: string) => (await db.siteReferral.findUniqueOrThrow({ where: { refereeId: id } }));

    const sameIp = await friend("ip"); await fund(sameIp.id);
    await db.siteSession.create({ data: { id: "s-inv2", customerId: inviter.id, ip: "203.0.113.9", expiresAt: later } });
    await db.siteSession.create({ data: { id: "s-ip", customerId: sameIp.id, ip: "203.0.113.9", expiresAt: later } });
    const sameCard = await friend("card"); await fund(sameCard.id);
    await topup(inviter.id, { cardFingerprint: "fpA" }); await topup(sameCard.id, { cardFingerprint: "fpA" });
    const sameDevice = await friend("dev"); await fund(sameDevice.id);
    await topup(inviter.id, { deviceId: "devA" }); await topup(sameDevice.id, { deviceId: "devA" });
    const refunded = await friend("ref"); await fund(refunded.id);
    const clean = await friend("clean"); await fund(clean.id);
    await db.siteSession.create({ data: { id: "s-clean", customerId: clean.id, ip: "198.51.100.4", expiresAt: later } });

    await runReferrals(deps);
    await postLedger(db, { customerId: refunded.id, delta: -1000, kind: "REFUND", idempotencyKey: `rf:${refunded.id}` });
    await runReferrals(deps, later);
    expect(await status(sameIp.id)).toMatchObject({ status: "VOID", voidReason: "same internet connection as inviter" });
    expect(await status(sameCard.id)).toMatchObject({ status: "VOID", voidReason: "same payment card as inviter" });
    expect(await status(sameDevice.id)).toMatchObject({ status: "VOID", voidReason: "same device as inviter" });
    expect(await status(refunded.id)).toMatchObject({ status: "VOID" });
    expect(await status(clean.id)).toMatchObject({ status: "PAID" });
    expect(await balanceOf(db, inviter.id)).toBe(500);
    // a refund after payout takes both bonuses back
    await postLedger(db, { customerId: clean.id, delta: -1000, kind: "REFUND", idempotencyKey: `rf:${clean.id}` });
    await runReferrals(deps, later);
    expect((await status(clean.id)).status).toBe("REVERSED");
    expect(await balanceOf(db, inviter.id)).toBe(0);
  });

  it("referrals (Dec 7): claims before the change keep 500 + 500 after a $10+ top-up", async () => {
    const inviter = await db.siteCustomer.create({ data: { email: "inv3@feat.test" } });
    const code = await referralCode(db, inviter.id);
    const old = await db.siteCustomer.create({ data: { email: "t1@feat.test" } });
    await claimReferral(db, old, code);
    await db.siteReferral.update({ where: { refereeId: old.id }, data: { terms: 1 } }); // what the migration gives existing rows
    await postLedger(db, { customerId: old.id, delta: 1000, kind: "TOPUP", idempotencyKey: `tu:${old.id}` });
    await runReferrals(deps);
    await runReferrals(deps, new Date(Date.now() + 15 * 86_400_000));
    expect((await db.siteReferral.findUniqueOrThrow({ where: { refereeId: old.id } })).status).toBe("PAID");
    expect(await balanceOf(db, inviter.id)).toBe(500);
    expect(await balanceOf(db, old.id)).toBe(1500);
    expect(await referralView(db, inviter.id, "https://cardbit.com")).toMatchObject({ earnedBits: 500 });
  });

  it("referrals (Dec 7): invited friend's extra +20% (max 1,000) on a first top-up of $10+, once, taken back on refund", async () => {
    expect([referralFriendAmount(999), referralFriendAmount(1000), referralFriendAmount(2000), referralFriendAmount(4999), referralFriendAmount(5000), referralFriendAmount(50000)]).toEqual([0, 200, 400, 999, 1000, 1000]);
    const inviter = await db.siteCustomer.create({ data: { email: "inv4@feat.test" } });
    const code = await referralCode(db, inviter.id);
    const credit = async (customerId: string, baseBits: number, extra: Record<string, string> = {}) => {
      const t = await db.siteTopup.create({ data: { customerId, baseBits, bonusBits: 0, cents: baseBits, status: "PENDING", billingState: "AL", billingZip: "35758", ...extra } });
      return db.$transaction(async (tx) => {
        await tx.siteTopup.update({ where: { id: t.id }, data: { status: "CREDITED" } });
        await applyLedger(tx, { customerId, delta: baseBits, kind: "TOPUP", idempotencyKey: `topup:${t.id}:base` });
        return { t, paid: await awardReferralFriend(tx, t, deps.env) };
      });
    };
    const friend = await db.siteCustomer.create({ data: { email: "f4@feat.test" } });
    await claimReferral(db, friend, code);
    const first = await credit(friend.id, 3000);
    expect(first.paid).toBe(600);
    expect(await db.$transaction((tx) => awardReferralFriend(tx, first.t, deps.env))).toBe(0); // replay: once
    expect((await credit(friend.id, 10000)).paid).toBe(0); // second top-up: nothing
    expect(await balanceOf(db, friend.id)).toBe(3000 + 600 + 10000);
    expect(await referralView(db, friend.id, "https://cardbit.com")).toMatchObject({ invitedTerms: 2, friendBonusBits: 600 });
    expect(await db.$transaction((tx) => clawReferralFriend(tx, first.t, "REFUND"))).toBe(600);
    expect(await db.$transaction((tx) => clawReferralFriend(tx, first.t, "REFUND"))).toBe(0);
    // under $10, an uninvited account, and a friend sharing the inviter's card get nothing
    const small = await db.siteCustomer.create({ data: { email: "f5@feat.test" } });
    await claimReferral(db, small, code);
    expect((await credit(small.id, 900)).paid).toBe(0);
    const ten = await db.siteCustomer.create({ data: { email: "f9@feat.test" } });
    await claimReferral(db, ten, code);
    expect((await credit(ten.id, 1000)).paid).toBe(200);
    const solo = await db.siteCustomer.create({ data: { email: "f6@feat.test" } });
    expect((await credit(solo.id, 5000)).paid).toBe(0);
    await db.siteTopup.create({ data: { customerId: inviter.id, baseBits: 1000, bonusBits: 0, cents: 1000, status: "CREDITED", billingState: "AL", billingZip: "35758", cardFingerprint: "fpZ" } });
    const twin = await db.siteCustomer.create({ data: { email: "f7@feat.test" } });
    await claimReferral(db, twin, code);
    expect((await credit(twin.id, 5000, { cardFingerprint: "fpZ" })).paid).toBe(0);
    // old-terms referrals never get the extra
    const old = await db.siteCustomer.create({ data: { email: "f8@feat.test" } });
    await claimReferral(db, old, code);
    await db.siteReferral.update({ where: { refereeId: old.id }, data: { terms: 1 } });
    expect((await credit(old.id, 5000)).paid).toBe(0);
  });

  it("daily share reward: 50 Sparks + 10 XP once per Central day, never Cardbits", async () => {
    const before = await balanceOf(db, me.id);
    const day = new Date("2026-12-05T03:00:00Z"); // Dec 4 9 PM CT
    const results = await Promise.all([claimShareReward(db, me.id, day), claimShareReward(db, me.id, day), claimShareReward(db, me.id, day)]);
    expect(results.filter((r) => !r.already)).toHaveLength(1);
    expect(results.find((r) => !r.already)).toMatchObject({ xp: 10, sparks: 50 });
    expect(await claimShareReward(db, me.id, new Date("2026-12-05T05:30:00Z"))).toMatchObject({ already: true }); // still Dec 4 CT
    expect(await claimShareReward(db, me.id, new Date("2026-12-05T06:30:00Z"))).toMatchObject({ already: false }); // Dec 5 CT
    expect(await db.cardbitSparkTxn.aggregate({ where: { shop: "cardbit-site", customerId: me.id, kind: "share" }, _sum: { delta: true } })).toMatchObject({ _sum: { delta: 100 } });
    expect(await db.cardbitXpEvent.count({ where: { shop: "cardbit-site", customerId: me.id, kind: "share" } })).toBe(2);
    expect(await balanceOf(db, me.id)).toBe(before);
    expect(await shareRewardToday(db, me.id, new Date("2026-12-05T06:30:00Z"))).toMatchObject({ claimed: true });
  });

  it("F11: a live Double Sparks event doubles a paid opening's Sparks", async () => {
    const base = await openOne("Ditto", "fx:ev1");
    const baseSparks = (base.rewards as { sparks: number }).sparks;
    expect(baseSparks).toBeGreaterThan(0);
    await createEvent(db, "test", { kind: "double_sparks", startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 3_600_000).toISOString() });
    const boosted = await openOne("Ditto", "fx:ev2");
    expect((boosted.rewards as { sparks: number }).sparks).toBe(baseSparks * 2);
    await expect(createEvent(db, "test", { kind: "double_odds", startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 1000).toISOString() })).rejects.toThrow();
  });

  it("Dec 16 2026: a site-wide Double Sparks also doubles mission, Pokédex, Daily/Weekly and share Sparks; a pack-only one doesn't", async () => {
    const { periodView } = await import("./periodic.server");
    await openOne("Bulbasaur", "fx:sb1");
    await createEvent(db, "test", { kind: "double_sparks", packId: "gold", startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect((await periodView(db, me.id)).missions.find((m) => m.id === "daily-pack")).toMatchObject({ sparks: 25, sparksBoost: undefined });
    await createEvent(db, "test", { kind: "double_sparks", startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect((await periodView(db, me.id)).missions.find((m) => m.id === "daily-pack")).toMatchObject({ sparks: 50, sparksBoost: 2 });
    expect((await missionsView(db, me.id)).missions.find((m) => m.id === "first-pack")).toMatchObject({ sparks: 200, sparksBoost: 2 });
    expect(await claimMission(db, me.id, "first-pack")).toMatchObject({ already: false, sparks: 200 });
    expect(await claimMission(db, me.id, "daily-pack")).toMatchObject({ already: false, sparks: 50 });
    expect(await claimMission(db, me.id, "first-pack")).toMatchObject({ already: true, sparks: 200 }); // a repeat never pays again
    const claimed = (await missionsView(db, me.id)).missions.find((m) => m.id === "first-pack")!;
    expect(claimed).toMatchObject({ state: "claimed", sparks: 200, sparksBoost: undefined });
    expect(await claimShareReward(db, me.id)).toMatchObject({ already: false, sparks: 100 });
    expect(await db.cardbitSparkTxn.aggregate({ where: { shop: "cardbit-site", customerId: me.id, kind: { in: ["mission", "share"] } }, _sum: { delta: true } })).toMatchObject({ _sum: { delta: 350 } });
  });

  it("F4: profiles show the alias only, can be made private, and link only when public", async () => {
    await openOne("Pikachu", "fx:pf");
    const slug = await ensureSlug(db, me.id);
    expect(await ensureSlug(db, me.id)).toBe(slug);
    const p = await collectorProfile(db, slug, null);
    expect(p).toMatchObject({ own: false, packs: 1, dex: { count: 1 } });
    expect(p!.name).toMatch(/^Collector [0-9A-F]{4}$/);
    expect(JSON.stringify(p)).not.toContain("me@feat.test");
    expect((await profileLinks(db, [me.id])).get(me.id)).toBe("/collector/" + slug);
    await setProfilePublic(db, me.id, false);
    expect(await collectorProfile(db, slug, null)).toBeNull();
    expect(await collectorProfile(db, slug, me.id)).toMatchObject({ own: true, public: false });
    expect((await profileLinks(db, [me.id])).has(me.id)).toBe(false);
  });

  it("Dec 21 2026: Packs Opened on a profile keeps counting past 500", async () => {
    const now = new Date();
    await db.siteOpening.createMany({ data: Array.from({ length: 507 }, (_, i) => ({ customerId: me.id, packId: "gold", priceBits: 100, revealedAt: now, ...(i === 0 ? { demo: true } : i === 1 ? { reversedAt: now } : i === 2 ? { revealedAt: null } : {}) })) });
    expect((await collectorProfile(db, await ensureSlug(db, me.id), null))!.packs).toBe(504);
  });
});
