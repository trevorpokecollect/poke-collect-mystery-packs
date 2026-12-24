// Staff previews end with their tab (Dec 24 2026): who keeps one, who loses it, and that customers never see any of it.
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { appNavTags } from "../shell.server";
import { previewLink, staffPreviewTag } from "./staff-preview";

/** Runs the tag in a tab: the cookies left, whether the strip shows, and the address afterwards. */
const run = (cookies: Record<string, string>, at = "/", tab: Record<string, string> = {}) => {
  const jar = { ...cookies }, ready: Array<() => void> = [], strip: Array<{ href?: string }> = [];
  const [pathname, query] = at.split("?"), location = { pathname, search: query ? "?" + query : "", hash: "" };
  let url = at;
  const document = {
    get cookie() { return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; "); },
    set cookie(v: string) { delete jar[v.split("=")[0]]; },
    addEventListener: (_: string, f: () => void) => ready.push(f),
    createElement: () => ({ style: {} }),
    body: { prepend: (a: { href?: string }) => strip.push(a) },
  };
  const sessionStorage = { getItem: (k: string) => tab[k] ?? null, setItem: (k: string, v: string) => { tab[k] = v; }, removeItem: (k: string) => { delete tab[k]; } };
  vm.runInNewContext(/<script>([\s\S]*)<\/script>/.exec(staffPreviewTag())![1], { document, location, sessionStorage, history: { state: null, replaceState: (_: unknown, __: string, to: string) => { url = to; } } });
  ready.forEach((f) => f());
  return { cookies: Object.keys(jar), strip: strip.map((a) => a.href), url, tab };
};
const ON = { cb_site: "x", cb_offer: "visit", cb_first: "1" };

describe("staff preview", () => {
  it("does nothing for customers", () => {
    for (const jar of [{}, { cb_site: "x" }, { cb_site: "x", cb_offer: "" }] as Record<string, string>[]) expect(run(jar, "/packs?free-pack=1")).toEqual({ cookies: Object.keys(jar), strip: [], url: "/packs?free-pack=1", tab: {} });
  });
  it("stays on in the tab it started in, with a strip that ends it, and tidies the address", () => {
    const start = run(ON, previewLink("/packs?free-pack=1"));
    expect(start).toEqual({ cookies: ["cb_site", "cb_offer", "cb_first"], strip: ["/new-buyer-offers?stop=1"], url: "/packs?free-pack=1", tab: { "cb-preview": "1" } });
    expect(run(ON, previewLink("/demo/cobalt")).url).toBe("/demo/cobalt");
    expect(run(ON, "/", start.tab)).toMatchObject({ cookies: ["cb_site", "cb_offer", "cb_first"], strip: ["/new-buyer-offers?stop=1"] });
    expect(run({ cb_offer: "hour.1798141123" }, "/", start.tab).strip).toHaveLength(1);
  });
  it("ends in any other tab: signed in as before, no preview, nothing left of its page", () => {
    expect(run(ON, "/", { cbStoreSnap: "{}" })).toEqual({ cookies: ["cb_site"], strip: [], url: "/", tab: {} });
  });
  it("the page that lists the previews keeps the one that is on", () => {
    expect(run(ON, "/new-buyer-offers").cookies).toContain("cb_offer");
  });
  it("runs before the scripts and tags that read the cookies", () => {
    const head = appNavTags(), at = head.indexOf("cb-preview");
    expect(at).toBeGreaterThan(-1);
    for (const later of ["dataset.fv", "dataset.ac", "<script src"]) expect(at).toBeLessThan(head.indexOf(later));
  });
});
