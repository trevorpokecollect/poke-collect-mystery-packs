import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PhoneError, confirmPhoneCode, needsPhone, phoneView, startPhoneCheck } from "./phone-verify.server";
import { withSpinPhoneCopy } from "./spin-phone-copy";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = {
  CARDBIT_SPIN_PHONE: "on", TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_VERIFY_SERVICE_SID: "VA1", SITE_STAFF_EMAILS: "staff@phone.test",
} as NodeJS.ProcessEnv;

/** Fake Twilio: line types by number, code "123456" approves. Records every call. */
function fakeTwilio(types: Record<string, string>) {
  const calls: string[] = [];
  const f = (async (input: string, init?: RequestInit) => {
    const u = String(input);
    calls.push(u);
    const ok = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (u.startsWith("https://lookups.twilio.com/")) {
      const phone = decodeURIComponent(u.split("/PhoneNumbers/")[1].split("?")[0]);
      return ok({ valid: true, line_type_intelligence: { type: types[phone] ?? "mobile", carrier_name: "Test Wireless" } });
    }
    const form = new URLSearchParams(String(init?.body ?? ""));
    if (u.endsWith("/Verifications")) return ok({ status: "pending", to: form.get("To") }, 201);
    if (u.endsWith("/VerificationCheck")) return ok({ status: form.get("Code") === "123456" ? "approved" : "pending" });
    return ok({}, 404);
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("spin phone copy", () => {
  const html = "<p>Spin.<!--phone:start--> Confirm a phone.<!--phone:end--></p>";
  it("shows the phone rule only while the requirement is on", () => {
    expect(withSpinPhoneCopy(html, true)).toBe("<p>Spin. Confirm a phone.</p>");
    expect(withSpinPhoneCopy(html, false)).toBe("<p>Spin.</p>");
  });
  it("exempts staff and skips everyone while the switch is off", () => {
    const c = { email: "a@phone.test", phone: null, phoneVerifiedAt: null };
    expect(needsPhone(c, env)).toBe(true);
    expect(needsPhone({ ...c, email: "Staff@phone.test" }, env)).toBe(false);
    expect(needsPhone(c, { ...env, CARDBIT_SPIN_PHONE: "" })).toBe(false);
    expect(phoneView({ ...c, phone: "+12565550123", phoneVerifiedAt: new Date() }, env)).toEqual({ required: true, verified: true, last4: "0123" });
  });
});

describe.skipIf(!url)("confirmed phone for Daily Spins", () => {
  let a: Awaited<ReturnType<typeof db.siteCustomer.create>>, b: typeof a;
  const wipe = async () => {
    await db.sitePhoneCheck.deleteMany();
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@phone.test" } } });
  };
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    a = await db.siteCustomer.create({ data: { email: "a@phone.test" } });
    b = await db.siteCustomer.create({ data: { email: "b@phone.test" } });
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("texts a code and saves the number only after the right code", async () => {
    const { f } = fakeTwilio({});
    expect(await startPhoneCheck(db, a, "(256) 555-0123", { env, fetch: f, ip: "1.1.1.1" })).toEqual({ sent: true, last4: "0123" });
    expect((await db.siteCustomer.findUniqueOrThrow({ where: { id: a.id } })).phoneVerifiedAt).toBeNull();
    await expect(confirmPhoneCode(db, a, "2565550123", "000000", { env, fetch: f })).rejects.toThrow(/Isn't Right/);
    expect(await confirmPhoneCode(db, a, "2565550123", "123456", { env, fetch: f })).toEqual({ verified: true, last4: "0123" });
    const saved = await db.siteCustomer.findUniqueOrThrow({ where: { id: a.id } });
    expect(saved.phone).toBe("+12565550123");
    expect(needsPhone(saved, env)).toBe(false);
  });

  it("refuses VoIP and landline numbers without sending a code", async () => {
    const { f, calls } = fakeTwilio({ "+12565550111": "nonFixedVoip", "+12565550122": "landline" });
    await expect(startPhoneCheck(db, a, "2565550111", { env, fetch: f })).rejects.toThrow(/Google Voice/);
    await expect(startPhoneCheck(db, a, "2565550122", { env, fetch: f })).rejects.toThrow(/Landlines/);
    expect(calls.some((c) => c.endsWith("/Verifications"))).toBe(false);
    expect(await db.sitePhoneCheck.count({ where: { customerId: a.id, status: "refused" } })).toBe(2);
  });

  it("allows one account per number", async () => {
    const { f } = fakeTwilio({});
    await startPhoneCheck(db, a, "2565550123", { env, fetch: f });
    await confirmPhoneCode(db, a, "2565550123", "123456", { env, fetch: f });
    await expect(startPhoneCheck(db, b, "2565550123", { env, fetch: f })).rejects.toThrow(/Another Cardbit Account/);
    // Racing confirmations: b got a code before a confirmed; the unique number still holds.
    await db.sitePhoneCheck.create({ data: { customerId: b.id, phone: "+12565550123", status: "sent" } });
    await expect(confirmPhoneCode(db, b, "2565550123", "123456", { env, fetch: f })).rejects.toThrow(/Another Cardbit Account/);
  });

  it("won't confirm a number this account never requested a code for", async () => {
    const { f } = fakeTwilio({});
    await startPhoneCheck(db, a, "2565550123", { env, fetch: f });
    await expect(confirmPhoneCode(db, b, "2565550123", "123456", { env, fetch: f })).rejects.toThrow(/Request a New Code/);
  });

  it("limits codes per account per day", async () => {
    const { f } = fakeTwilio({});
    for (let i = 0; i < 5; i++) await startPhoneCheck(db, a, `25655501${String(30 + i)}`, { env, fetch: f });
    await expect(startPhoneCheck(db, a, "2565550199", { env, fetch: f })).rejects.toMatchObject({ status: 429 });
  });

  it("is unavailable, not open, when Twilio keys are missing", async () => {
    const { f } = fakeTwilio({});
    const err = await startPhoneCheck(db, a, "2565550123", { env: { ...env, TWILIO_AUTH_TOKEN: "" }, fetch: f }).catch((e) => e);
    expect(err).toBeInstanceOf(PhoneError);
    expect(err.status).toBe(503);
  });
});
