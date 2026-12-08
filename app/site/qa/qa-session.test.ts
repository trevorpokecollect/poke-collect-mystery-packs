import { describe, expect, it } from "vitest";
import { qaAuthorized, qaRefusal } from "./qa-session.server";

const TOKEN = "t".repeat(40);
const env = (extra: Record<string, string> = {}) =>
  ({ SITE_QA_TOKEN: TOKEN, SITE_QA_EMAILS: "support+qa-member@poke-collect.com, Support+QA-Staff@poke-collect.com, qa@example.com", SITE_STAFF_EMAILS: "support+qa-staff@poke-collect.com", ...extra }) as NodeJS.ProcessEnv;
const req = (auth?: string) => new Request("https://cardbit.com/internal/qa-session", { method: "POST", headers: auth ? { authorization: auth } : {} });

describe("nightly check QA sessions", () => {
  it("needs the exact Bearer token, and is off without a long token", () => {
    expect(qaAuthorized(req(`Bearer ${TOKEN}`), env())).toBe(true);
    expect(qaAuthorized(req(`Bearer ${TOKEN}x`), env())).toBe(false);
    expect(qaAuthorized(req(), env())).toBe(false);
    expect(qaAuthorized(req("Bearer short"), env({ SITE_QA_TOKEN: "short" }))).toBe(false);
    expect(qaAuthorized(req("Bearer "), env({ SITE_QA_TOKEN: "" }))).toBe(false);
  });

  it("only listed test accounts, and staff only when allowed", () => {
    expect(qaRefusal("support+qa-member@poke-collect.com", env())).toBeNull();
    expect(qaRefusal("  SUPPORT+QA-MEMBER@poke-collect.com ", env())).toBeNull();
    expect(qaRefusal("someone@poke-collect.com", env())).toBe("not_listed");
    expect(qaRefusal("qa@example.com", env())).toBe("not_test_account");
    expect(qaRefusal("qa@example.com", env({ SITE_TEST_EMAILS: "qa@example.com" }))).toBeNull();
    expect(qaRefusal("support+qa-staff@poke-collect.com", env())).toBe("staff_not_allowed");
    expect(qaRefusal("support+qa-staff@poke-collect.com", env({ SITE_QA_ALLOW_STAFF: "on" }))).toBeNull();
    expect(qaRefusal(42, env())).toBe("not_listed");
    expect(qaRefusal("support+qa-member@poke-collect.com", env({ SITE_QA_EMAILS: "" }))).toBe("not_listed");
  });
});
