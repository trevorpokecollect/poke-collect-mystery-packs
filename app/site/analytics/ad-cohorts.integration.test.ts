import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AdSpendError, adCohorts, saveAdSpend, weekOf } from "./ad-cohorts.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe("weekOf", () => {
  it("returns the Monday of the week", () => {
    expect(weekOf("2026-12-06")).toBe("2026-11-30"); // Sunday
    expect(weekOf("2026-11-30")).toBe("2026-11-30"); // Monday
    expect(weekOf("2026-12-02")).toBe("2026-11-30");
  });
});

describe.skipIf(!url)("Ad Cohorts", () => {
  // Monday Dec 14 2037 (far future, so rows other test files leave behind never fall in these weeks), 6 AM CT: every Nov 30–Dec 6 sign-up has had its 7 days; none has had 30.
  const now = new Date("2037-12-14T12:00:00Z");
  const at = (iso: string) => new Date(iso);
  const env = { SITE_STAFF_EMAILS: "staff@adcohort.test" } as unknown as NodeJS.ProcessEnv;
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@adcohort.test" } }, select: { id: true } })).map((c) => c.id);
    await db.siteVisit.deleteMany({ where: { visitorId: { startsWith: "adc-" } } });
    await db.siteTopup.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteSubscriptionPayment.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteSubscription.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
    await db.siteAdSpend.deleteMany();
  };
  const person = async (email: string, createdAt: Date, visit: { source: string; sourceName?: string | null; utmSource?: string | null; preSignup?: boolean }) => {
    const c = await db.siteCustomer.create({ data: { email, createdAt } });
    const visitorId = `adc-${email}`;
    const base = { visitorId, landingPath: "/", exitPath: "/", device: "mobile", browser: "Safari", os: "iOS" };
    // The ad click happens signed out; the account's own visit (after sign-in) comes from "direct".
    if (visit.preSignup)
      await db.siteVisit.create({ data: { ...base, startedAt: new Date(createdAt.getTime() - 60_000), lastSeenAt: createdAt, source: visit.source, sourceName: visit.sourceName ?? null, utmSource: visit.utmSource ?? null } });
    await db.siteVisit.create({
      data: { ...base, customerId: c.id, startedAt: createdAt, lastSeenAt: createdAt, source: visit.preSignup ? "direct" : visit.source, sourceName: visit.preSignup ? null : (visit.sourceName ?? null), utmSource: visit.preSignup ? null : (visit.utmSource ?? null) },
    });
    return c.id;
  };
  const topup = (customerId: string, cents: number, createdAt: Date, status = "CREDITED") =>
    db.siteTopup.create({ data: { customerId, cents, baseBits: cents, bonusBits: 0, status, billingState: "TX", billingZip: "75001", createdAt } });

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(wipe);
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("groups each sign-up week by source and counts money paid within 7 and 30 days against ad spend", async () => {
    // Week of Nov 30: two Meta sign-ups (one through a signed-out ad click on Instagram), one email.
    const a = await person("a@adcohort.test", at("2037-12-01T15:00:00Z"), { source: "social", sourceName: "Instagram", preSignup: true });
    const b = await person("b@adcohort.test", at("2037-12-02T15:00:00Z"), { source: "paid", sourceName: "Meta Ads" });
    const e = await person("e@adcohort.test", at("2037-12-03T15:00:00Z"), { source: "email", sourceName: "Email" });
    await topup(a, 2000, at("2037-12-02T15:00:00Z")); // day 1 → in 7 and 30
    await topup(a, 5000, at("2037-12-10T15:00:00Z")); // day 9 → 30 only
    await topup(b, 1000, at("2037-12-02T15:00:00Z"), "PENDING"); // never paid
    await topup(e, 1000, at("2037-12-04T15:00:00Z"));
    // Week of Dec 7: one Google Ads sign-up with nothing paid yet; staff never count.
    await person("g@adcohort.test", at("2037-12-08T15:00:00Z"), { source: "paid", sourceName: "Google Ads" });
    const s = await person("staff@adcohort.test", at("2037-12-01T16:00:00Z"), { source: "paid", sourceName: "Meta Ads" });
    await topup(s, 99900, at("2037-12-01T17:00:00Z"));

    await saveAdSpend(db, { week: "2037-12-03", platform: "meta", cents: 10000 }, "trevor@cardbit.com"); // any day → its Monday
    await saveAdSpend(db, { week: "2037-11-30", platform: "tiktok", cents: 500 }, null);
    await saveAdSpend(db, { week: "2037-12-07", platform: "google", cents: 2500 }, null);

    const r = await adCohorts(db, { weeks: 3 }, { now, env });
    expect(r.breakEven).toBe(1.2);
    expect(r.weeks.map((w) => w.week)).toEqual(["2037-12-14", "2037-12-07", "2037-11-30"]);
    expect(r.weeks[0].rows).toEqual([]);

    const nov30 = r.weeks[2];
    expect(nov30.final7).toBe(true);
    expect(nov30.final30).toBe(false);
    expect(nov30.total).toMatchObject({ signups: 3, paid7: 2, cents7: 3000, cents30: 8000, spendCents: 10500 });
    const meta = nov30.rows.find((x) => x.source === "meta")!;
    expect(meta).toMatchObject({ signups: 2, paid7: 1, cents7: 2000, cents30: 7000, spendCents: 10000 });
    expect(nov30.rows.find((x) => x.source === "email")).toMatchObject({ signups: 1, paid7: 1, cents7: 1000, spendCents: 0 });
    // Spend with no sign-ups still shows.
    expect(nov30.rows.find((x) => x.source === "tiktok")).toMatchObject({ signups: 0, spendCents: 500 });
    expect(nov30.spend.find((x) => x.platform === "meta")).toMatchObject({ cents: 10000, updatedBy: "trevor@cardbit.com" });

    const dec7 = r.weeks[1];
    expect(dec7.final7).toBe(false);
    expect(dec7.rows).toEqual([expect.objectContaining({ source: "google", signups: 1, paid7: 0, spendCents: 2500 })]);
  });

  it("saving again replaces the week's amount and bad input is refused", async () => {
    await saveAdSpend(db, { week: "2037-12-01", platform: "meta", cents: 100 }, null);
    await saveAdSpend(db, { week: "2037-12-04", platform: "meta", cents: 300, note: "Free Pack campaign" }, null);
    const rows = await db.siteAdSpend.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ weekStart: "2037-11-30", cents: 300, note: "Free Pack campaign" });
    await expect(saveAdSpend(db, { week: "nope", platform: "meta", cents: 1 }, null)).rejects.toBeInstanceOf(AdSpendError);
    await expect(saveAdSpend(db, { week: "2037-12-01", platform: "snap", cents: 1 }, null)).rejects.toBeInstanceOf(AdSpendError);
    await expect(saveAdSpend(db, { week: "2037-12-01", platform: "meta", cents: -5 }, null)).rejects.toBeInstanceOf(AdSpendError);
    await expect(saveAdSpend(db, { week: "2037-12-01", platform: "meta", cents: 1.5 }, null)).rejects.toBeInstanceOf(AdSpendError);
  });
});
