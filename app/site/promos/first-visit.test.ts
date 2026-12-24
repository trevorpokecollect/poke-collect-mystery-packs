// First visit (Dec 24 2026): who sees it, and that the staff preview saves nothing.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { appNavTags } from "../shell.server";
import { offerPreview, previewOffers } from "./buyer-offers";
import { firstVisitMode, firstVisitOn, firstVisitTag } from "./first-visit";

const js = (name: string) => readFileSync(new URL(`../../../public/site/js/${name}.js`, import.meta.url), "utf8");
const req = (cookie = "") => new Request("https://cardbit.com/", { headers: cookie ? { cookie } : {} });
/** What <html> carries after the tag ran in a browser with these cookies. */
const fv = (env: Record<string, string>, cookie = "") => {
  const dataset: Record<string, string> = {};
  const code = /<script>([\s\S]*)<\/script>/.exec(firstVisitTag(env))?.[1];
  if (code) vm.runInNewContext(code, { document: { cookie, documentElement: { dataset } } });
  return dataset.fv;
};

describe("switch", () => {
  const staff = { SITE_FIRST_VISIT: "staff" }, off = { SITE_FIRST_VISIT: " OFF " };
  it("is on for everyone by default", () => {
    expect([firstVisitMode({}), firstVisitMode({ SITE_FIRST_VISIT: "half" }), firstVisitMode(staff), firstVisitMode(off)]).toEqual(["on", "on", "staff", "off"]);
    expect([fv({}), firstVisitOn(req(), {})]).toEqual(["1", true]);
  });
  it("staff: only a device with the preview cookie; off: nobody", () => {
    expect([fv(staff), fv(staff, "a=1; cb_first=1; b=2"), fv(staff, "cb_first=10"), fv(staff, "xcb_first=1")]).toEqual([undefined, "1", undefined, undefined]);
    expect([firstVisitOn(req(), staff), firstVisitOn(req("a=1; cb_first=1"), staff), firstVisitOn(req("cb_first="), staff)]).toEqual([false, true, false]);
    expect([fv(off, "cb_first=1"), firstVisitOn(req("cb_first=1"), off)]).toEqual([undefined, false]);
  });
  it("is set in <head> ahead of the scripts that read it", () => {
    const head = appNavTags();
    expect(head.indexOf('dataset.fv="1"')).toBeGreaterThan(-1);
    expect(head.indexOf('dataset.fv="1"')).toBeLessThan(head.indexOf("cardbit-site-appnav.js"));
  });
});

describe("staff preview", () => {
  it("draws a new account whose free pack window saves nothing", () => {
    expect([offerPreview("cb_offer=visit"), offerPreview("cb_offer=visitor")]).toEqual(["visit", null]);
    const a = previewOffers({ id: "s", bits: 9000, welcomePack: null }, "visit", Date.now(), {}) as Record<string, any>;
    expect(a.welcomePack).toEqual({ sample: true, needs: { email: true, sms: true } });
    expect([a.bits, a.offerPreview, a.roundTwo]).toEqual([0, "visit", null]);
  });
  it("only a preview account gets the sample window", () => {
    expect(js("cardbit-site-multi")).toContain("welcomePack?.sample === true");
    expect(readFileSync(new URL("../store/store.server.ts", import.meta.url), "utf8")).not.toMatch(/sample: true/);
  });
});

describe("the reel", () => {
  it("shows every pack's own picture", () => {
    const src = js("cardbit-site-multi");
    const slugOf = /const slugOf = (p => \{.*\});?\n/.exec(src)![1];
    const thumbs = Object.fromEntries(["mystery", "sapphire", "pixel", "crown", "gold", "vintage"].map((k) => [k, k]));
    const f = vm.runInNewContext(`(${slugOf.replace(/;$/, "")})`, { window: { cardbitPackThumbs: thumbs } }) as (p: { title: string }) => string;
    expect(["Sapphire Pack", "Pixel Edition", "Crown Pack", "Gold Pack", "Something New Pack"].map((title) => f({ title }))).toEqual(["sapphire", "pixel", "crown", "gold", "mystery"]);
  });
});
