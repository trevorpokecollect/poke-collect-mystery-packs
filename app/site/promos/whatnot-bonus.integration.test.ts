import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  MAX_ATTEMPTS, WHATNOT_BONUS_BITS, WhatnotClaimError, approveClaim, billClaims, cleanUsername, denyClaim, listClaims, myClaim, orderKeyOf, submitClaim,
} from "./whatnot-bonus.server";
import { partnersPage } from "../partners.server";
import { MISSIONS, claimMission, missionsView } from "../engage/missions.server";
import { siteFacts } from "../help/facts.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe("whatnot bonus input", () => {
  it("cleans usernames and order numbers", () => {
    expect(cleanUsername("  @@Poke_Fan.22 ")).toBe("Poke_Fan.22");
    expect(orderKeyOf("#ab-1234 5678")).toBe("AB12345678");
  });
  it("shows on Partners, as a mission, and in Ask Latch facts", () => {
    const html = partnersPage();
    expect(html).toContain('href="/whatnot-bonus"');
    expect(html).toContain("+2,000<small>Bonus Cardbits</small>");
    expect(html).not.toMatch(/Cardbit on Whatnot|Cardbit's Whatnot/);
    const m = MISSIONS.find((x) => x.id === "whatnot-bonus");
    expect(m?.go?.href).toBe("/whatnot-bonus");
    expect(m?.href).toBeUndefined(); // never click-only: it completes only after staff approve
    expect(siteFacts(true)).toContain("Whatnot Welcome Bonus (cardbit.com/whatnot-bonus");
  });
});

describe.skipIf(!url)("whatnot bonus claims", () => {
  let a = "";
  let b = "";
  const cust = (id: string) => ({ id, frozenAt: null, closedAt: null, signupMethod: "email" });
  const balance = async (id: string) => (await db.siteWallet.findUnique({ where: { customerId: id } }))?.balance ?? 0;
  const good = { username: "@CardFan_1", orderNumber: "WN-100200", state: "AL", age: "on" };

  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    a = (await db.siteCustomer.upsert({ where: { email: "wn-a@example.com" }, update: { frozenAt: null, closedAt: null }, create: { email: "wn-a@example.com" } })).id;
    b = (await db.siteCustomer.upsert({ where: { email: "wn-b@example.com" }, update: {}, create: { email: "wn-b@example.com" } })).id;
    await db.siteWhatnotClaim.deleteMany({});
    await db.siteLedger.deleteMany({ where: { customerId: { in: [a, b] } } });
    await db.siteWallet.deleteMany({ where: { customerId: { in: [a, b] } } });
    await db.siteNotice.deleteMany({ where: { customerId: { in: [a, b] } } });
    await db.siteMissionClaim.deleteMany({ where: { customerId: { in: [a, b] } } });
    await db.cardbitAgeConfirmation.deleteMany({ where: { customerId: { in: [a, b] } } });
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it("takes a claim, records 18+, and approving credits 2,000 BONUS Cardbits exactly once", async () => {
    const c = await submitClaim(db, cust(a), good);
    expect(c).toMatchObject({ status: "PENDING", username: "CardFan_1", bits: WHATNOT_BONUS_BITS });
    expect(await db.cardbitAgeConfirmation.count({ where: { customerId: a } })).toBe(1);
    const [r1, r2] = await Promise.all([approveClaim(db, "cardbroker:staff@x.com", { id: c.id }), approveClaim(db, "cardbroker:other@x.com", { id: c.id }).catch((e) => e)]);
    expect(r1.status).toBe("APPROVED");
    expect(await balance(a)).toBe(2000);
    const rows = await db.siteLedger.findMany({ where: { customerId: a } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "BONUS", delta: 2000, ref: "promo:whatnot" });
    expect(r2 instanceof Error ? r2.message : r2.status).toMatch(/APPROVED|reviewed/);
    const again = await approveClaim(db, "x", { id: c.id });
    expect(again.replay).toBe(true);
    expect(await balance(a)).toBe(2000);
    expect((await myClaim(db, a))?.status).toBe("APPROVED");
    await expect(submitClaim(db, cust(a), { ...good, username: "other", orderNumber: "WN-9999" })).rejects.toThrow(/already received/i);
    // Mission completes from the approved claim
    const v = await missionsView(db, a);
    expect(v.missions.find((m) => m.id === "whatnot-bonus")?.state).toBe("ready");
    expect((await claimMission(db, a, "whatnot-bonus")).already).toBe(false);
  });

  it("blocks a second account using the same Whatnot username or order number", async () => {
    await submitClaim(db, cust(a), good);
    await expect(submitClaim(db, cust(b), { ...good, username: "cardfan_1", orderNumber: "OTHER-1" })).rejects.toThrow(/username has already been used/i);
    await expect(submitClaim(db, cust(b), { ...good, username: "someoneelse", orderNumber: "wn 100200" })).rejects.toThrow(/order number has already been used/i);
    await expect(submitClaim(db, cust(a), good)).rejects.toThrow(/already waiting/i);
  });

  it("enforces 18+, excluded states, connection location, and frozen or demo accounts", async () => {
    await expect(submitClaim(db, cust(a), { ...good, age: undefined })).rejects.toMatchObject({ field: "age" });
    await expect(submitClaim(db, cust(a), { ...good, state: "WA" })).rejects.toMatchObject({ field: "state", status: 403 });
    await expect(submitClaim(db, cust(a), good, { ip: "1.2.3.4", geo: async () => ({ country: "US", region: "UT" }) })).rejects.toThrow(/outside the area/i);
    await expect(submitClaim(db, cust(a), good, { ip: "1.2.3.4", geo: async () => ({ country: "CA", region: "ON" }) })).rejects.toThrow(/outside the area/i);
    await expect(submitClaim(db, { ...cust(a), frozenAt: new Date() }, good)).rejects.toBeInstanceOf(WhatnotClaimError);
    await expect(submitClaim(db, { ...cust(a), signupMethod: "demo" }, good)).rejects.toThrow(/demo/i);
    await expect(submitClaim(db, cust(a), good, { env: { SITE_WHATNOT_BONUS: "off" } as NodeJS.ProcessEnv })).rejects.toThrow(/paused/i);
    const ok = await submitClaim(db, cust(a), good, { ip: "1.2.3.4", geo: async () => ({ country: "US", region: "TX" }) });
    expect((await db.siteWhatnotClaim.findUnique({ where: { id: ok.id } }))?.ipRegion).toBe("TX");
  });

  it("deny shows a reason and allows a fixed resend up to the limit; approved claims can't be denied", async () => {
    const c = await submitClaim(db, cust(a), good);
    await expect(denyClaim(db, "s", { id: c.id, reason: "" })).rejects.toThrow(/reason/i);
    await denyClaim(db, "s", { id: c.id, reason: "No Poke-Collect order with that number." });
    expect(await balance(a)).toBe(0);
    const mine = await myClaim(db, a);
    expect(mine).toMatchObject({ status: "DENIED", denyReason: "No Poke-Collect order with that number.", canResubmit: true });
    const notice = await db.siteNotice.findFirst({ where: { customerId: a } });
    expect(notice?.body).toContain("No Poke-Collect order");
    for (let i = 2; i <= MAX_ATTEMPTS; i++) {
      const r = await submitClaim(db, cust(a), { ...good, orderNumber: "WN-10020" + i });
      expect(r.attempts).toBe(i);
      await denyClaim(db, "s", { id: r.id, reason: "Still not found." });
    }
    await expect(submitClaim(db, cust(a), { ...good, orderNumber: "WN-777" })).rejects.toThrow(/can't be sent again/i);
    const b1 = await submitClaim(db, cust(b), { ...good, username: "bee", orderNumber: "B-5555" });
    await approveClaim(db, "s", { id: b1.id });
    await expect(denyClaim(db, "s", { id: b1.id, reason: "oops" })).rejects.toThrow(/Adjust Balance/);
  });

  it("refuses to approve a frozen or closed account", async () => {
    const c = await submitClaim(db, cust(a), good);
    await db.siteCustomer.update({ where: { id: a }, data: { frozenAt: new Date() } });
    await expect(approveClaim(db, "s", { id: c.id })).rejects.toThrow(/frozen/i);
    expect(await balance(a)).toBe(0);
  });

  it("lists the queue with counts and approvals per month", async () => {
    const c1 = await submitClaim(db, cust(a), good);
    await submitClaim(db, cust(b), { ...good, username: "bee", orderNumber: "B-5555" });
    await approveClaim(db, "cardbroker:trevor@x.com", { id: c1.id }, new Date("2026-12-05T18:00:00Z"));
    const pending = await listClaims(db, { view: "pending" });
    expect(pending.claims.map((c) => c.username)).toEqual(["bee"]);
    expect(pending.claims[0].customer?.email).toBe("wn-b@example.com");
    expect(pending.counts).toMatchObject({ pending: 1, approved: 1, denied: 0, bitsGiven: 2000, approvedByMonth: [{ month: "2026-12", approved: 1 }] });
    expect((await listClaims(db, { view: "all", q: "@CARDFAN" })).claims).toHaveLength(1);
    expect((await listClaims(db, { view: "all", q: "b-5555" })).claims[0].username).toBe("bee");
    // Bill feed: approved claims only, Central day and month of approval (Dec 5 18:00 UTC = Dec 5 noon CT).
    const bill = await billClaims(db);
    expect(bill.claims).toHaveLength(1);
    expect(bill.claims[0]).toMatchObject({ day: "2026-12-05", month: "2026-12", bits: 2000, username: "CardFan_1", email: "wn-a@example.com", approvedBy: "cardbroker:trevor@x.com" });
  });
});
