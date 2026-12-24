import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import manifest from "./assets-manifest.json";

// Asset URLs carry ?v=<hash> from this manifest, so a stale hash leaves browsers on an old cached file.
describe("site asset manifest", () => {
  it("matches every asset's current contents", () => {
    const stale = Object.entries(manifest as Record<string, string>).filter(([name, hash]) =>
      createHash("sha256").update(readFileSync(new URL(`../../public/site/assets/${name}`, import.meta.url))).digest("hex").slice(0, 10) !== hash);
    expect(stale.map(([name]) => name)).toEqual([]);
  });

  // window.cardbitAssets drops the "cardbit-" prefix. asset('cardbit-…') misses the map and falls back to /assets/, a 404
  // (Share This Pull lost its Latch pictures this way).
  it("has every picture the scripts ask for by name", () => {
    // The old home film (.cb-workshop): no page draws it any more, so its file was never brought over.
    const unused = ["latch-home-960.mp4"];
    const missing = ["assets", "js"].flatMap((dir) => {
      const folder = new URL(`../../public/site/${dir}/`, import.meta.url);
      return readdirSync(folder).filter((file) => file.endsWith(".js")).flatMap((file) =>
        [...readFileSync(new URL(file, folder), "utf8").matchAll(/\basset\((['"])([^'"]+\.(?:webp|png|jpe?g|svg|mp4|wav))\1\)/g)]
          .map((match) => match[2])
          .filter((name) => !unused.includes(name))
          .filter((name) => name.startsWith("cardbit-") || !((`cardbit-${name}` in manifest) || name in manifest))
          .map((name) => `${file}: ${name}`));
    });
    expect(missing).toEqual([]);
  });

  // Trevor, Dec 23 2026: Cardbits are never drawn as coins; banners use the Cardbit tile or a stack of them.
  it("never uses the old coin art", () => {
    for (const dir of ["assets", "js"]) {
      const folder = new URL(`../../public/site/${dir}/`, import.meta.url);
      for (const file of readdirSync(folder).filter((name) => name.endsWith(".js"))) expect(readFileSync(new URL(file, folder), "utf8"), file).not.toMatch(/topup-coins|cbt-coin/);
    }
  });

  // The tour's styles stay on the page after it loads, so a bare ".cbt-x" rule there also restyles a banner that uses the same
  // name (the 12 Days and top-up banners lost their pictures). Names both use sit under :where(.cbt), the tour's own box.
  it("keeps the tour's styles off the store's banners", () => {
    const css = readFileSync(new URL("../../public/site/css/cardbit-site-tour.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const bare = new Set([...css.matchAll(/(?:^|[{},])\s*\.(cbt-[a-z0-9-]+)/g)].map((match) => match[1]));
    expect(bare.size).toBeGreaterThan(10);
    const store = readFileSync(new URL("../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
    const used = [...store.matchAll(/class="([^"]*)"/g)].flatMap((match) => match[1].split(/\s+/));
    expect([...new Set(used)].filter((name) => bare.has(name))).toEqual([]);
  });
});
