import { describe, expect, it } from "vitest";
import { isTestEmail, testCustomerIds } from "./test-accounts.server";

describe("test accounts (Dec 5 2026)", () => {
  it("covers staff, SITE_TEST_EMAILS and company domains, nobody else", () => {
    const env = { SITE_STAFF_EMAILS: "boss@example.com", SITE_TEST_EMAILS: " Demo@Example.net " };
    expect(isTestEmail("boss@example.com", env)).toBe(true);
    expect(isTestEmail("demo@example.net", env)).toBe(true);
    expect(isTestEmail("trevor+test@cardbit.com", env)).toBe(true);
    expect(isTestEmail("someone@poke-collect.com", env)).toBe(true);
    expect(isTestEmail("shopper@gmail.com", env)).toBe(false);
    expect(isTestEmail("me@notcardbit.com", env)).toBe(false);
    expect(isTestEmail(null, env)).toBe(false);
  });
  it("looks ids up by email list and company domains", async () => {
    let seen: unknown;
    const db = { siteCustomer: { findMany: async (q: unknown) => { seen = q; return [{ id: "a" }, { id: "b" }]; } } } as never;
    expect(await testCustomerIds(db, { SITE_TEST_EMAILS: "x@y.z" }, { fresh: true })).toEqual(["a", "b"]);
    expect(JSON.stringify(seen)).toContain("@cardbit.com");
    expect(JSON.stringify(seen)).toContain("x@y.z");
  });
});

describe("test phone numbers", () => {
  it("are only the reserved 555-0100 to 555-0199 range", async () => {
    const { isTestPhone } = await import("./test-accounts.server");
    expect(isTestPhone("+12565550101")).toBe(true);
    expect(isTestPhone("+12565550199")).toBe(true);
    expect(isTestPhone("+12565550200")).toBe(false);
    expect(isTestPhone("+12566909985")).toBe(false);
    expect(isTestPhone(null)).toBe(false);
  });
});
