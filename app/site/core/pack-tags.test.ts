import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PACK_TAGS, packTags, parsePackTags } from "./pack-tags";

describe("pack tags", () => {
  it("keeps the storefront chip list in step with the server list", () => {
    const js = readFileSync(new URL("../../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
    const block = js.slice(js.indexOf("const categoryDefs = {"), js.indexOf("const packCategories"));
    for (const t of PACK_TAGS) expect(block).toMatch(new RegExp(`(?:'${t.key}'|\\b${t.key}):\\{label:'${t.label}'`));
  });

  it("saves in catalog order and rejects unknown keys", () => {
    expect(parsePackTags(["japanese", "psa", "pokemon"])).toEqual(["pokemon", "japanese", "psa"]);
    expect(parsePackTags([])).toBeNull();
    expect(parsePackTags(null)).toBeNull();
    expect(() => parsePackTags(["mega-rare"])).toThrow(/Unknown pack tag/);
    expect(packTags(["nope"])).toBeNull();
  });
});
