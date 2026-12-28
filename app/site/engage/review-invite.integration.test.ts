// Trustpilot invitations after a delivery (Dec 28 2026). Runs against TEST_DATABASE_URL.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { OutgoingMail } from "../email/mailer.server";
import { shipmentNotifier } from "../email/outbox.server";
import { recordReviewAsk, reviewAskFor } from "./review-ask.server";
import { deliveryEmailAsks, mailDayAsked, mailDayAsks, sendDueInvites } from "./review-invite.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { SITE_REVIEW_INVITES: "on", TRUSTPILOT_AFS_EMAIL: "cardbit.com+t@invite.trustpilot.com", CARDBIT_SITE_URL: "https://site.test" } as NodeJS.ProcessEnv;
const T0 = new Date("2026-12-30T18:00:00Z");
const at = (days: number) => new Date(T0.getTime() + days * 86_400_000);
let n = 0;

async function clean() {
  await db.siteShipment.deleteMany({ where: { toEmail: { endsWith: "@invite-test.example" } } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@invite-test.example" } } });
  await db.siteEmail.deleteMany({ where: { to: { endsWith: "@invite-test.example" } } });
  await db.appValue.deleteMany({ where: { key: { startsWith: "site-review-" } } });
}
const customer = (data: Record<string, unknown> = {}) => db.siteCustomer.create({ data: { email: `c${++n}@invite-test.example`, name: "Sam Lee", ...data } });
const ship = (c: { id: string; email: string }, deliveredAt: Date) =>
  db.siteShipment.create({ data: { customerId: c.id, status: "DELIVERED", toName: "Sam Lee", toEmail: c.email, toAddress: {}, cardCount: 2, feeKind: "FREE", idempotencyKey: `inv-${++n}`, processBy: T0, deliveredAt } });
const box = () => {
  const mails: OutgoingMail[] = [];
  return { mails, mailer: { live: true, send: async (m: OutgoingMail) => (mails.push(m), { id: "x" }) } };
};

describe.skipIf(!url)("Trustpilot invitations after a delivery", () => {
  beforeEach(clean);
  afterAll(async () => { await clean(); await db.$disconnect(); });

  it("invites once, 3 days after the delivery, and the delivery email doesn't ask too", async () => {
    const c = await customer(), s = await ship(c, T0), { mails, mailer } = box();
    expect(await deliveryEmailAsks(db, s, env, T0)).toBe(false);
    expect(await deliveryEmailAsks(db, s, env, T0)).toBe(false); // a second tracking update changes nothing
    expect(await sendDueInvites({ db, mailer, env }, at(2.9))).toMatchObject({ sent: 0 });
    expect(await sendDueInvites({ db, mailer, env }, at(3.1))).toMatchObject({ sent: 1 });
    expect(await sendDueInvites({ db, mailer, env }, at(3.2))).toMatchObject({ sent: 0 });
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe(env.TRUSTPILOT_AFS_EMAIL);
    expect(mails[0].html).toContain(c.email);
    expect(await reviewAskFor(db, c.id, env, at(4))).toBeNull();
  });

  it("asks nobody twice in 90 days, and asks again after that", async () => {
    const c = await customer();
    expect(await deliveryEmailAsks(db, await ship(c, T0), env, T0)).toBe(false);
    await deliveryEmailAsks(db, await ship(c, at(60)), env, at(60));
    await deliveryEmailAsks(db, await ship(c, at(95)), env, at(95));
    const rows = await db.appValue.findMany({ where: { key: { startsWith: "site-review-invite:" } } });
    expect(rows.map((r) => JSON.parse(r.value).dueAt).sort()).toEqual([at(3).toISOString(), at(98).toISOString()]);
  });

  it("counts a delivery email from before the switch as an ask", async () => {
    const old = await customer(), fresh = await customer();
    await ship(old, at(-10));
    await ship(fresh, at(-100));
    expect(await deliveryEmailAsks(db, await ship(old, T0), env, T0)).toBe(false);
    expect(await deliveryEmailAsks(db, await ship(fresh, T0), env, T0)).toBe(false);
    const rows = await db.appValue.findMany({ where: { key: { startsWith: "site-review-invite:" } } });
    expect(rows.map((r) => JSON.parse(r.value).customerId)).toEqual([fresh.id]);
  });

  it("lets our own email ask once the month is full", async () => {
    const [a, b] = [await customer(), await customer()], one = { ...env, SITE_REVIEW_INVITE_CAP: "1" };
    expect(await deliveryEmailAsks(db, await ship(a, T0), one, T0)).toBe(false);
    expect(await deliveryEmailAsks(db, await ship(b, T0), one, T0)).toBe(true);
    expect(await deliveryEmailAsks(db, await ship(b, at(1)), one, at(1))).toBe(false); // already asked yesterday
  });

  it("two packages delivered at the same moment lead to one invitation", async () => {
    const c = await customer(), ships = [await ship(c, T0), await ship(c, T0), await ship(c, T0)];
    expect(await Promise.all(ships.map((s) => deliveryEmailAsks(db, s, env, T0)))).toEqual([false, false, false]);
    expect(await db.appValue.count({ where: { key: { startsWith: "site-review-invite:" } } })).toBe(1);
  });

  it("never invites staff, closed or demo accounts, but does invite frozen ones", async () => {
    const staff = await customer({ email: "tester@cardbit.com" }).catch(() => db.siteCustomer.findUniqueOrThrow({ where: { email: "tester@cardbit.com" } }));
    try {
      expect(await deliveryEmailAsks(db, { id: "x1", customerId: staff.id, toEmail: staff.email }, env, T0)).toBe(false);
      for (const data of [{ closedAt: T0 }, { signupMethod: "demo" }]) expect(await deliveryEmailAsks(db, await ship(await customer(data), T0), env, T0)).toBe(false);
      expect(await db.appValue.count({ where: { key: { startsWith: "site-review-invite:" } } })).toBe(0);
      await deliveryEmailAsks(db, await ship(await customer({ frozenAt: T0 }), T0), env, T0);
      expect(await db.appValue.count({ where: { key: { startsWith: "site-review-invite:" } } })).toBe(1);
    } finally {
      await db.siteCustomer.deleteMany({ where: { id: staff.id } });
    }
  });

  it("checks the account again on the day, retries a failed send, and drops old ones", async () => {
    const gone = await customer(), kept = await customer(), { mails, mailer } = box();
    await deliveryEmailAsks(db, await ship(gone, T0), env, T0);
    await deliveryEmailAsks(db, await ship(kept, T0), env, T0);
    await db.siteCustomer.update({ where: { id: gone.id }, data: { closedAt: at(1) } });
    const down = { live: true, send: async () => { throw new Error("mail down"); } };
    expect(await sendDueInvites({ db, mailer: down, env }, at(3.1))).toEqual({ sent: 0, skipped: 1, failed: 1 });
    expect(await sendDueInvites({ db, mailer, env }, at(3.2))).toEqual({ sent: 1, skipped: 0, failed: 0 });
    expect(mails[0].html).toContain(kept.email);
    await deliveryEmailAsks(db, await ship(await customer(), T0), env, T0);
    expect(await sendDueInvites({ db, mailer, env }, at(40))).toEqual({ sent: 0, skipped: 1, failed: 0 });
  });

  it("the Mail Day reply replaces an invitation that hasn't gone out, and stays quiet after one that has", async () => {
    const early = await customer(), late = await customer(), { mails, mailer } = box();
    const [s1, s2] = [await ship(early, T0), await ship(late, T0)];
    for (const s of [s1, s2]) await deliveryEmailAsks(db, s, env, T0);
    expect(await mailDayAsks(db, early.id, early.email, env, at(1))).toBe(true);
    await mailDayAsked(db, early.id, early.email, s1.id, env, at(1));
    expect(await mailDayAsks(db, early.id, early.email, env, at(2))).toBe(false);
    expect(await sendDueInvites({ db, mailer, env }, at(3.1))).toEqual({ sent: 1, skipped: 0, failed: 0 });
    expect(mails[0].html).toContain(late.email);
    expect(await mailDayAsks(db, late.id, late.email, env, at(4))).toBe(false);
    expect(await mailDayAsks(db, late.id, late.email, {}, at(4))).toBe(true); // switched off: as today
  });

  it("switched off, a delivery sends exactly today's email and writes no notes", async () => {
    const c = await customer(), s = await ship(c, T0), { mails, mailer } = box();
    await shipmentNotifier({ db, mailer, env: { CARDBIT_SITE_URL: "https://site.test" } as NodeJS.ProcessEnv })("shipment_delivered", { ...s, items: [] });
    expect(mails[0].html).toContain("https://www.trustpilot.com/evaluate/cardbit.com");
    expect((await db.siteEmail.findFirstOrThrow({ where: { to: c.email } })).payload).toEqual({ shipmentId: s.id, cardCount: 2, trackingUrl: null });
    expect(await db.appValue.count({ where: { key: { startsWith: "site-review-" } } })).toBe(0);
    expect(await reviewAskFor(db, c.id, {}, at(1))).toMatchObject({ reason: "delivered" });
  });

  it("the 30th-pack card waits its 90 days too", async () => {
    const c = await customer();
    await recordReviewAsk(db, c.id, "delivered:abc", "shown", T0);
    expect(await reviewAskFor(db, c.id, env, at(30))).toBeNull();
  });
});
