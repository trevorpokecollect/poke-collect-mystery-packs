import { describe, expect, it } from "vitest";
import { cssBundle, storefrontShell } from "./shell.server";
import { cssBundle as joinCss } from "../../scripts/site/serve.mjs";

describe("css bundle (Dec 14 2026 speed pass)", () => {
  it("turns the run of /site/ stylesheets into one link whose files join back in order", () => {
    const html = storefrontShell({});
    const links = html.match(/<link rel="stylesheet"[^>]*>/g) ?? [];
    const bundle = links.find((l) => l.includes("cb-bundle.css"));
    expect(bundle).toBeTruthy();
    const f = /f=([^&"]+)/.exec(bundle!)![1];
    expect(f.split(",").length).toBeGreaterThanOrEqual(2);
    const css = joinCss(f);
    expect(typeof css).toBe("string");
    expect(css.length).toBeGreaterThan(1000);
  });
  it("leaves single links and other markup alone, and refuses odd names", () => {
    const one = '<link rel="stylesheet" href="/site/css/a.css?v=1">';
    expect(cssBundle("<style>x</style>" + one + "<style>y</style>" + one)).toBe("<style>x</style>" + one + "<style>y</style>" + one);
    const two = '<link rel="stylesheet" href="/site/css/a.css?v=1">\n<link rel="stylesheet" href="/site/assets/b-c.css?v=2">';
    expect(cssBundle(two)).toMatch(/^<link rel="stylesheet" href="\/site\/assets\/cb-bundle\.css\?f=css\/a,assets\/b-c&amp;v=[0-9a-f]{10}">$/);
    expect(cssBundle(two, { SITE_CSS_BUNDLE: "off" })).toBe(two);
    expect(joinCss("css/../x")).toBeNull();
    expect(joinCss("css/nope-not-here")).toBeNull();
  });
});
