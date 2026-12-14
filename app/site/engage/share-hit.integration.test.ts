// Shared Hit reward (Trevor, Dec 12 2026): 200 Bonus Cardbits once per paid opening with a Rare-or-better card worth
// 2,000+ Cardbits, for sharing it. Runs against TEST_DATABASE_URL.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { qualifyingCard, shareHitInfo, shareHitReport, shareHitTarget, startShareHit, visitShareHit } from "./share-hit.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const ORIGIN = "https://cardbit.com";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const req = (vid: string | null, ip: string, ua = UA) =>
  new Request(ORIGIN + "/api/share-hit", { method: "POST", headers: { "user-agent": ua, "x-real-ip": ip, ...(vid ? { cookie: `cb_vid=${vid}` } : {}) } });
const now = new Date("2026-12-12T18:00:00Z");
const env = { SITE_TOPUP_LOCK: "off" } as Record<string, string | undefined>;

const wipe = async () => {
  await db.siteShareHit.deleteMany();
  await db.siteReplay.deleteMany();
  await db.siteNotice.deleteMany();
  await db.siteCopyEvent.deleteMany();
  await db.siteCopy.deleteMany();
  await db.siteIntakeReceipt.deleteMany();
  await db.sitePrice.deleteMany();
  await db.siteOpening.deleteMany();
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  await db.siteVisit.deleteMany({ where: { landingPath: "/sh-test" } });
  await db.siteSession.deleteMany({ where: { id: { startsWith: "sh-" } } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@sharehit.test" } } });
};

describe.skipIf(!url)("Shared Hit reward", () => {
  let me: Awaited<ReturnType<typeof db.siteCustomer.create>>;
  let n = 0;
  const saved: Record<string, string | undefined> = {};
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    for (const k of ["SITE_TOPUP_LOCK", "SHARE_HIT_PAY"]) saved[k] = process.env[k];
    process.env.SITE_TOPUP_LOCK = "off";
    delete process.env.SHARE_HIT_PAY;
  });
  beforeEach(async () => {
    await wipe();
    me = await db.siteCustomer.create({ data: { email: "me@sharehit.test" } });
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });

  /** A revealed opening for `me` holding one card with this tier and price. */
  const opening = async (o: { tier: string; retail: number; priceBits?: number; demo?: boolean; at?: Date; who?: string }) => {
    const key = `sh:${++n}`;
    await receiveSiteIntake(db, { eventKey: key, quantity: 1, title: `Card ${n} - ${n}/100`, game: "pokemon", setName: "Test Set", number: `${n}/100`, name: `Card ${n}`, finish: "Holofoil", language: "English", condition: "Near Mint" });
    const copy = await db.siteCopy.findFirstOrThrow({ where: { receiptKey: { startsWith: key } } });
    await db.sitePrice.upsert({ where: { printingKey: priceKey(copy.printingKey, copy.condition) }, create: { printingKey: priceKey(copy.printingKey, copy.condition), retailBits: o.retail, buybackBits: Math.round(o.retail * 0.9) }, update: { retailBits: o.retail } });
    const at = o.at ?? new Date(now.getTime() - 60_000);
    const op = await db.siteOpening.create({ data: { customerId: o.who ?? me.id, packId: "cobalt", priceBits: o.priceBits ?? 1000, demo: !!o.demo, revealedAt: at, createdAt: at } });
    await db.siteCopy.update({ where: { id: copy.id }, data: { status: "VAULTED", ownerId: o.who ?? me.id, openingId: op.id, pulledTier: o.tier } });
    return op;
  };

  it("qualifies only paid, non-demo, recent openings with a Rare+ card worth 2,000+", async () => {
    const good = await opening({ tier: "Rare", retail: 2000 });
    expect(await qualifyingCard(db, good.id, "cobalt", env)).toMatchObject({ tier: "Rare", valueBits: 2000 });
    expect(await shareHitInfo(db, me, good.id, ORIGIN, env, now)).toMatchObject({ hit: true, eligible: true, status: "ready", bits: 200 });
    for (const [o, reason] of [
      [await opening({ tier: "Uncommon", retail: 5000 }), "no_hit"],
      [await opening({ tier: "Epic", retail: 1999 }), "no_hit"],
      [await opening({ tier: "Epic", retail: 9000, priceBits: 0 }), "not_paid"], // free Welcome Pack
      [await opening({ tier: "Epic", retail: 9000, demo: true }), "not_paid"],
      [await opening({ tier: "Epic", retail: 9000, at: new Date(now.getTime() - 8 * 86_400_000) }), "too_old"],
    ] as const) expect(await shareHitInfo(db, me, o.id, ORIGIN, env, now)).toMatchObject({ hit: false, eligible: false, reason });
    // someone else's opening is invisible
    const other = await db.siteCustomer.create({ data: { email: "other@sharehit.test" } });
    const theirs = await opening({ tier: "Epic", retail: 9000, who: other.id });
    expect(await shareHitInfo(db, me, theirs.id, ORIGIN, env, now)).toMatchObject({ hit: false, reason: "not_found" });
  });

  it("visit mode: pays 200 once when someone else opens the link; self, bots and the same connection don't count", async () => {
    const o = await opening({ tier: "Legendary", retail: 25000 });
    const linked = await startShareHit(db, me, o.id, req("vid-sharer-000000001", "9.9.9.9"), ORIGIN, env, now, false);
    expect(linked).toMatchObject({ ok: true, mode: "visit", status: "pending", paidNow: 0 });
    // tapping Share again keeps the same link and pays nothing in visit mode
    const again = await startShareHit(db, me, o.id, req("vid-sharer-000000001", "9.9.9.9"), ORIGIN, env, now, true);
    expect(again.ok && again.link).toBe(linked.ok && linked.link);
    const token = (linked.ok ? linked.link! : "").split("/h/")[1];
    expect(await shareHitTarget(db, token, async () => "ABC2345")).toMatch(/^\/r\/[A-Za-z0-9_-]+\?hit=.+&ref=ABC2345/); // lands on the hit's Rip Replay

    // sharer's own browser, connection, other signed-in browser, sign-in IP, a bot and a cookieless hit: no pay
    await db.siteVisit.create({ data: { visitorId: "vid-sharer-laptop-0002", customerId: me.id, landingPath: "/sh-test", exitPath: "/", source: "direct", device: "desktop" } });
    await db.siteSession.create({ data: { id: "sh-1", customerId: me.id, ip: "7.7.7.7", expiresAt: new Date(now.getTime() + 86_400_000) } });
    for (const r of [req("vid-sharer-000000001", "1.2.3.4"), req("vid-friend-000000001", "9.9.9.9"), req("vid-sharer-laptop-0002", "1.2.3.4"), req("vid-friend-000000001", "7.7.7.7"), req("vid-friend-000000001", "1.2.3.4", "facebookexternalhit/1.1"), req(null, "1.2.3.4")])
      expect(await visitShareHit(db, token, r, env, now)).toMatchObject({ counted: false });
    expect(await balanceOf(db, me.id)).toBe(0);

    // a real friend: paid once, even with two at once
    const [a, b] = await Promise.all([visitShareHit(db, token, req("vid-friend-000000001", "1.2.3.4"), env, now), visitShareHit(db, token, req("vid-friend-000000002", "5.6.7.8"), env, now)]);
    expect([a.counted, b.counted].filter(Boolean)).toHaveLength(1);
    expect(await balanceOf(db, me.id)).toBe(200);
    const ledger = await db.siteLedger.findMany({ where: { customerId: me.id } });
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ kind: "BONUS", delta: 200, idempotencyKey: `share-hit:${o.id}` });
    expect(await db.siteNotice.count({ where: { customerId: me.id, title: "Shared Hit Reward" } })).toBe(1);
    expect(await shareHitInfo(db, me, o.id, ORIGIN, env, now)).toMatchObject({ status: "paid", paidBits: 200 });
    expect(await visitShareHit(db, token, req("vid-friend-000000003", "4.4.4.4"), env, now)).toMatchObject({ counted: false, why: "paid" });
    // Rows carry the real createdAt, so the report window spans both the fixed test clock and today.
    const report = await shareHitReport(db, new Date(Math.min(now.getTime(), Date.now()) - 86_400_000), new Date(Math.max(now.getTime(), Date.now()) + 86_400_000));
    expect(report).toMatchObject({ shared: 1, paid: 1, paidBits: 200 });
    expect(report.linkOpens).toBeGreaterThanOrEqual(9);

    // once per day (Trevor, Dec 12 2026): a second big hit the same day can still be shared, but promises and pays nothing
    const second = await opening({ tier: "Epic", retail: 7000 });
    expect(await shareHitInfo(db, me, second.id, ORIGIN, env, now)).toMatchObject({ hit: true, eligible: false, reason: "daily_done" });
    const l2 = await startShareHit(db, me, second.id, req("vid-sharer-000000001", "9.9.9.9"), ORIGIN, env, now, true);
    expect(l2).toMatchObject({ ok: false, reason: "daily_done" });
    // the next Central day the bonus is open again
    const tomorrow = new Date(now.getTime() + 86_400_000);
    expect(await shareHitInfo(db, me, second.id, ORIGIN, env, tomorrow)).toMatchObject({ eligible: true, reason: null });
  });

  it("tap mode: pays on the Share tap once per opening, capped per Central day", async () => {
    const tap = { ...env, SHARE_HIT_PAY: "tap", SHARE_HIT_DAILY_CAP: "2" };
    const ops = [await opening({ tier: "Epic", retail: 6000 }), await opening({ tier: "Epic", retail: 6000 }), await opening({ tier: "Epic", retail: 6000 })];
    // opening the dialog ("link") never pays
    expect(await startShareHit(db, me, ops[0].id, req("v-aaaaaaaaaaaaaaaa", "1.1.1.1"), ORIGIN, tap, now, false)).toMatchObject({ paidNow: 0, status: "pending" });
    const r = await Promise.all([1, 2, 3].map(() => startShareHit(db, me, ops[0].id, req("v-aaaaaaaaaaaaaaaa", "1.1.1.1"), ORIGIN, tap, now, true)));
    expect(r.filter((x) => x.ok && x.paidNow === 200)).toHaveLength(1);
    expect(await startShareHit(db, me, ops[1].id, req("v-aaaaaaaaaaaaaaaa", "1.1.1.1"), ORIGIN, tap, now, true)).toMatchObject({ paidNow: 200 });
    expect(await startShareHit(db, me, ops[2].id, req("v-aaaaaaaaaaaaaaaa", "1.1.1.1"), ORIGIN, tap, now, true)).toMatchObject({ ok: false, reason: "daily_done" });
    expect(await balanceOf(db, me.id)).toBe(400);
  });

  it("before the first top-up the button still lights up but nothing pays", async () => {
    const o = await opening({ tier: "Epic", retail: 6000 });
    process.env.SITE_TOPUP_LOCK = "on";
    try {
      expect(await shareHitInfo(db, me, o.id, ORIGIN, env, now)).toMatchObject({ hit: true, eligible: false, reason: "locked" });
      expect(await startShareHit(db, me, o.id, req("v-bbbbbbbbbbbbbbbb", "1.1.1.1"), ORIGIN, env, now, true)).toMatchObject({ ok: false, reason: "locked" });
    } finally { process.env.SITE_TOPUP_LOCK = "off"; }
  });
});
