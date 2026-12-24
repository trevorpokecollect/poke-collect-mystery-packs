import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adMatchFromRequest } from "../marketing/meta-capi.server";
import { carriedChoice, choiceToCarry, withCarriedChoice } from "./app-choice.server";
import { appChoiceTag } from "./app-chrome";

const now = 1798146000000, click = "IwAR" + "x".repeat(60), ip = "203.0.113.7", secret = { GOOGLE_CLIENT_SECRET: "test-only" }, on = { ...secret, SITE_APP_CHOICE: "on" };
beforeEach(() => vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-only"));
afterEach(() => vi.unstubAllEnvs());
const inApp = (cookie: string, query = "", from = ip) => new Request(`https://cardbit.com/auth/app-choice${query}`, { headers: { cookie, "x-real-ip": from } });
const arrive = (cc: string | null, headers: Record<string, string> = {}, path = "/auth/google/app") =>
  new Request(`https://cardbit.com${path}?return_to=${encodeURIComponent(`/packs?free-pack=1&fbclid=${click}&utm_source=meta`)}&age=1${cc ? `&cc=${cc}` : ""}`, { headers: { "x-real-ip": ip, ...headers } });

describe("the ad cookie choice that goes along to Chrome or Safari", () => {
  it("is off for customers until SITE_APP_CHOICE=on, and can be tried from the free pack page's own link", () => {
    const yes = "a=1; cb_consent=granted";
    expect(choiceToCarry(inApp(yes), now, secret)).toBeNull();
    expect(choiceToCarry(inApp(yes, "?try=1"), now, { ...secret, SITE_APP_CHOICE: "off" })).toBeNull();
    expect(choiceToCarry(inApp(yes, "?try=1"), now, secret)).toMatch(/^1-/);
    expect(choiceToCarry(inApp(yes + "; cb_chrome=1"), now, secret)).toMatch(/^1-/);
    expect(choiceToCarry(inApp(yes), now, on)).toMatch(/^1-1798146000000-[\w-]{24}$/);
    expect(appChoiceTag({ SITE_APP_CHOICE: "off" })).toBe("");
    expect(appChoiceTag({})).toContain("free-pack-page=1");
    expect(appChoiceTag(on)).toBe(`<script>document.documentElement.dataset.cc="1"</script>`);
  });
  it("keeps a yes, with the ad click's id for the sign-up report", () => {
    const [consent, fbc, ...rest] = carriedChoice(arrive(choiceToCarry(inApp("cb_consent=granted"), now, on)), now + 5000);
    expect(consent).toBe("cb_consent=granted; Path=/; Max-Age=31536000; SameSite=Lax; Secure");
    expect(fbc).toBe(`_fbc=fb.1.${now}.${click}; Path=/; Max-Age=7776000; SameSite=Lax; Secure`);
    expect(rest).toEqual([]);
    const back = new Request("https://cardbit.com/auth/google/callback", { headers: { cookie: [consent, fbc].map((c) => c.split(";")[0]).join("; ") } });
    expect(adMatchFromRequest(back)).toEqual({ fbc: `fb.1.${now}.${click}` });
  });
  it("keeps a no, and sets nothing else", () => {
    expect(carriedChoice(arrive(choiceToCarry(inApp("cb_consent=denied"), now, on)), now)).toEqual(["cb_consent=denied; Path=/; Max-Age=31536000; SameSite=Lax; Secure"]);
  });
  it("carries nothing for someone who hasn't chosen", () => {
    for (const cookie of ["", "cb_consent=", "cb_consent=maybe", "xcb_consent=granted"]) expect(choiceToCarry(inApp(cookie), now, on), cookie).toBeNull();
    expect(carriedChoice(arrive(null), now)).toEqual([]);
  });
  it("takes no link's word for it: made up, changed, old, or from another connection", () => {
    const no = choiceToCarry(inApp("cb_consent=denied"), now, on)!, yes = choiceToCarry(inApp("cb_consent=granted"), now, on)!;
    for (const cc of ["1", `1-${now}`, `1-${now}-${"A".repeat(24)}`, no.replace(/^0/, "1"), yes.replace(String(now), String(now + 1)), yes + "A"]) expect(carriedChoice(arrive(cc), now + 10), cc).toEqual([]);
    expect(carriedChoice(arrive(yes), now + 31 * 60_000)).toEqual([]);
    expect(carriedChoice(arrive(yes, { "x-real-ip": "198.51.100.9" }), now)).toEqual([]);
  });
  it("carries nothing without the servers' shared secret, or signed with another", () => {
    const yes = choiceToCarry(inApp("cb_consent=granted"), now, on);
    expect(choiceToCarry(inApp("cb_consent=granted"), now, { SITE_APP_CHOICE: "on" })).toBeNull();
    expect(carriedChoice(arrive(yes), now, {})).toEqual([]);
    expect(carriedChoice(arrive(yes), now, { GOOGLE_CLIENT_SECRET: "other" })).toEqual([]);
  });
  it("never replaces a choice made here or a privacy signal", () => {
    const yes = choiceToCarry(inApp("cb_consent=granted"), now, on);
    expect(carriedChoice(arrive(yes, { cookie: "x=1; cb_consent=denied" }), now)).toEqual([]);
    expect(carriedChoice(arrive(yes, { "sec-gpc": "1" }), now)).toEqual([]);
  });
  it("adds to the page's own cookies instead of replacing them", () => {
    const res = withCarriedChoice(arrive(choiceToCarry(inApp("cb_consent=denied"), Date.now(), on)), new Response(null, { status: 303, headers: { Location: "https://accounts.google.com/x", "Set-Cookie": "cb_oauth=1" } }));
    expect([res.status, res.headers.get("location"), res.headers.getSetCookie().length]).toEqual([303, "https://accounts.google.com/x", 2]);
    const plain = new Response("x");
    expect(withCarriedChoice(arrive(null), plain)).toBe(plain);
  });
});
