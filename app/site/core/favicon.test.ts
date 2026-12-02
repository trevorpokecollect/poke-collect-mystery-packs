import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FAVICON_TAGS } from "./favicon";
import { simplePage } from "./simple-page";

// Every HTML page cardbit.com serves must carry the Cardbit favicon set (Dec 2 2026: /pass showed the old "R" icon).
// Not cardbit.com pages: emails, Shopify app-proxy pages (own store favicon) and the meta-refresh redirect.
const EXEMPT = [
  "app/site/email/",
  "app/giveaway/legacy/",
  "app/routes/proxy.market.tsx",
  "app/pricing/Planner.tsx",
  "app/site/core/oauth-routes.server.ts",
];

function walk(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("favicon", () => {
  it("lists the ico, PNG sizes, apple-touch-icon and manifest", () => {
    for (const href of ["/favicon.ico?v=", "favicon-16.png", "favicon-32.png", "favicon-48.png", "favicon-96.png", "icon-180.png", "/site/manifest.webmanifest"]) {
      expect(FAVICON_TAGS).toContain(href);
    }
  });

  it("is in the simple page shell (Pack Pass, sign-in, checkout)", () => {
    expect(simplePage("Pack Pass", "<main></main>")).toContain(FAVICON_TAGS);
  });

  it("is in every file that renders an HTML document", () => {
    const missing = walk("app")
      .filter((f) => !EXEMPT.some((e) => f.startsWith(e)))
      .filter((f) => /<!doctype html>/i.test(readFileSync(f, "utf8")))
      .filter((f) => !/FAVICON_(TAGS|V)/.test(readFileSync(f, "utf8")));
    expect(missing).toEqual([]);
  });
});
