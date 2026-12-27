// What each ad brought in: the people, their new accounts and payments, and who tapped the Whatnot invite.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adDays, adResults, adResultsHtml, adSince, type AdResult } from "./ad-results.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const MEW = "adres_mew", FREE = "adres_free_pack";
const ago = (hours: number) => new Date(Date.now() - hours * 3600_000);

describe("the days it covers", () => {
  it("starts at midnight in Chicago", () => {
    const now = new Date("2026-12-30T16:00:00Z"); // Wed 10 AM CT
    expect([adSince(1, now), adSince(5, now)].map((d) => d.toISOString())).toEqual(["2026-12-30T06:00:00.000Z", "2026-12-26T06:00:00.000Z"]);
    expect([null, "5", "0", "-3", "999", "x"].map(adDays)).toEqual([7, 5, 7, 1, 30, 7]);
  });
});

describe("the staff text", () => {
  const now = new Date("2026-12-30T16:00:00Z"), row = (r: Partial<AdResult>): AdResult => ({ ad: "x", people: 10, joined: 0, bought: 0, cents: 0, taps: 0, ...r });
  it("names each ad safely and says what has no ad tag", () => {
    const html = adResultsHtml([row({ ad: "<b>x", people: 1, joined: 1, bought: 1, cents: 123450, taps: 1 }), row({ ad: "", people: 1200 })], 5, "/new-buyer-offers", now);
    expect(html).toContain("Since Dec 26.");
    expect(html).toContain("<b>&#60;b&#62;x:</b> 1 person, 1 new account, 1 bought ($1,235), 1 tapped the Whatnot invite.");
    expect(html).toContain("<b>Mew Page, No Ad Tag:</b> 1,200 people, 0 new accounts, 0 bought, 0 tapped the Whatnot invite.");
    expect(html).not.toContain('class="main"'); // 5 days has no button of its own
  });
  it("lists the ten biggest ads, and says so when there are none", () => {
    const html = adResultsHtml([...Array.from({ length: 12 }, (_, i) => row({ ad: `ad${i}` })), row({ ad: "" })], 7, "/p", now);
    expect(html).toContain("2 smaller ones aren’t listed.");
    expect(html).toContain("No Ad Tag");
    expect(html).toContain('<a class="main" aria-current="true" style="flex-basis:calc(50% - 8px)" href="/p?days=7#ads">7 Days</a>');
    expect(adResultsHtml([], 1, "/p", now)).toContain("Today.</b> Nobody new came from an ad yet.");
  });
});

describe.skipIf(!url)("who an ad brought in", () => {
  const wipe = async () => {
    const customers = { email: { contains: "@adres." } };
    const mine = { customerId: { in: (await db.siteCustomer.findMany({ where: customers, select: { id: true } })).map((c) => c.id) } };
    await db.siteOutboundClick.deleteMany({ where: { visitorId: { startsWith: "adres-" } } });
    await db.siteVisit.deleteMany({ where: { visitorId: { startsWith: "adres-" } } });
    await db.siteTopup.deleteMany({ where: mine });
    await db.siteCustomer.deleteMany({ where: customers });
  };
  beforeEach(wipe);
  afterAll(async () => { await wipe(); await db.$disconnect(); });

  let n = 0;
  const browser = () => `adres-${++n}`;
  const paid = (utmCampaign: string) => ({ source: "paid", sourceName: "Meta Ads", utmCampaign, landingPath: utmCampaign === MEW ? "/mew" : "/" });
  const direct = (landingPath: string) => ({ source: "direct", landingPath });
  const visit = (visitorId: string, from: { source: string; landingPath: string }, hours: number, customerId?: string, staff = false) =>
    db.siteVisit.create({ data: { visitorId, customerId, staff, exitPath: "/", device: "mobile", startedAt: ago(hours), ...from } });
  const account = async (hours: number) => (await db.siteCustomer.create({ data: { email: `p${++n}-${Date.now()}@adres.test`, createdAt: ago(hours) } })).id;
  const tap = (visitorId: string, customerId: string | null, dest = "whatnot-invite", hours = 5, staff = false) => db.siteOutboundClick.create({ data: { visitorId, customerId, dest, staff, place: "mew-whatnot-step", createdAt: ago(hours) } });
  const topup = (customerId: string, cents: number, status = "CREDITED") => db.siteTopup.create({ data: { customerId, baseBits: cents, bonusBits: 0, cents, status, billingState: "TX", billingZip: "75001", createdAt: ago(4) } });
  /** What this test added, whatever else the database holds. */
  const added = async (run: () => Promise<unknown>) => {
    const read = async () => new Map((await adResults(db, 3)).map((r) => [r.ad, [r.people, r.joined, r.bought, r.cents, r.taps]]));
    const before = await read();
    await run();
    const after = await read();
    return (ad: string) => (after.get(ad) ?? [0, 0, 0, 0, 0]).map((v, i) => v - (before.get(ad)?.[i] ?? 0));
  };

  it("joins people, accounts, payments and Whatnot taps to the ad that brought them", async () => {
    const of = await added(async () => {
      const [a, b, c] = [browser(), browser(), browser()];
      // Signed in inside the app, bought twice, tapped twice: once before signing in and once after.
      await visit(a, paid(MEW), 8);
      const buyer = await account(7);
      await visit(a, direct("/"), 6, buyer);
      await tap(a, null, "whatnot-invite", 7.5);
      await tap(a, buyer);
      await topup(buyer, 1000);
      await topup(buyer, 2500, "REFUNDED");
      // Only looked, and tapped the invite without an account.
      await visit(b, paid(MEW), 8);
      await tap(b, null);
      // Opened the Whatnot shop, which is not the invite, and a Buy window without paying.
      const looked = await account(7);
      await visit(c, paid(MEW), 8, looked);
      await tap(c, looked, "whatnot-shop");
      await topup(looked, 1000, "PENDING");
      const free = browser(), pack = await account(7);
      await visit(free, paid(FREE), 8, pack);
      await topup(pack, 5000);
    });
    expect(of(MEW)).toEqual([3, 2, 1, 3500, 2]);
    expect(of(FREE)).toEqual([1, 1, 1, 5000, 0]);
    expect(of("")).toEqual([0, 0, 0, 0, 0]);
  });

  it("keeps a sign-in finished in Chrome apart, unless the ad's own browser signed in too", async () => {
    const of = await added(async () => {
      // The account is made a moment before Chrome's first visit.
      const chrome = browser(), only = await account(7.01);
      await visit(browser(), paid(MEW), 7.1);
      await visit(chrome, direct("/mew"), 7, only);
      await tap(chrome, only);
      const both = await account(7.01), app = browser();
      await visit(app, paid(MEW), 7.1);
      await visit(browser(), direct("/mew"), 7, both);
      await visit(app, direct("/"), 6, both);
      await tap(app, both);
    });
    expect(of("")).toEqual([2, 1, 0, 0, 1]);
    expect(of(MEW)).toEqual([2, 1, 0, 0, 1]);
  });

  it("leaves out earlier members, staff, test accounts, older visits and people who knew the site already", async () => {
    const of = await added(async () => {
      const [member, staff, known, old, test] = [browser(), browser(), browser(), browser(), browser()];
      const before = await account(400);
      await visit(member, paid(MEW), 8, before);
      await tap(member, before);
      await topup(before, 9000);
      await visit(staff, paid(MEW), 8, undefined, true);
      await tap(staff, null, "whatnot-invite", 5, true);
      await visit(known, direct("/"), 200);
      await visit(known, paid(MEW), 8, await account(7));
      await visit(old, paid(MEW), 24 * 5);
      await tap(old, null);
      const tester = await db.siteCustomer.create({ data: { email: `t${Date.now()}@adres.poke-collect.com`, createdAt: ago(7) } });
      await visit(test, paid(MEW), 8, tester.id);
      await tap(test, tester.id);
    });
    expect(of(MEW)).toEqual([0, 0, 0, 0, 0]);
  });
});
