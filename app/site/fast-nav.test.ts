// Fast page switching (Trevor, Dec 13 2026): back-forward cache friendly pages, prefetch rules and the kill switch.
import { afterEach, describe, expect, it } from "vitest";
import { appNavTags, htmlResponse } from "./shell.server";

afterEach(() => { delete process.env.SITE_FAST_NAV; });

describe("fast page switching", () => {
  it("site pages may be kept for Back/Forward but never by a shared cache", () => {
    expect(htmlResponse("<p>x</p>").headers.get("Cache-Control")).toBe("private, no-cache");
  });

  it("adds Chrome prefetch rules that skip API, checkout, sign-in and staff addresses", () => {
    const tags = appNavTags();
    const rules = /<script type="speculationrules">([\s\S]*?)<\/script>/.exec(tags);
    expect(rules).not.toBeNull();
    const json = JSON.parse(rules![1]);
    const not = json.prefetch[0].where.and[1].not.href_matches as string[];
    for (const p of ["/api/*", "/checkout/*", "/sign-in*", "/sign-out*", "/staff/*"]) expect(not).toContain(p);
    expect(json.prefetch[0].eagerness).toBe("moderate");
    expect(json.prerender).toBeUndefined(); // HTML only: nothing runs before the visitor opens the page
    expect(tags).toContain('addEventListener("pageshow"');
  });

  it("SITE_FAST_NAV=off restores no-store, drops the rules and tells the page scripts", () => {
    process.env.SITE_FAST_NAV = "off";
    expect(htmlResponse("<p>x</p>").headers.get("Cache-Control")).toBe("no-store");
    const tags = appNavTags();
    expect(tags).not.toContain("speculationrules");
    expect(tags).toContain('dataset.fastNav="off"');
  });
});
