import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

// On a Double Entry Day the Mew bar also says a live Top-Up Bonus (Dec 26 2026): that bonus's own bar gives way to the
// chases and Free Pack Chance.
const src = readFileSync(new URL("../../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const mew = { phase: "open", boost: 2, per100: 10, push: true, boostEndsAt: inHours(3), closesAt: inHours(300), entries: 0, claimed: false };

function bar(topupBonus: unknown) {
  const ctx = createContext({ state: { mew, topupBonus } }) as Record<string, unknown>;
  runInContext(`${src.slice(src.indexOf("  function mewBar("), src.indexOf("  /* Shop Packs has no promotions strip"))}
    this.html=mewBar();`, ctx);
  return ctx.html as string;
}

describe("Mew bar on a Double Entry Day", () => {
  it("adds the live Top-Up Bonus on its own line", () => {
    const html = bar({ pct: 10, endsAt: inHours(3) });
    expect(html).toContain("<b>20 Entries</b>");
    expect(html).toContain("<small><b>+10% Bonus Cardbits</b>");
  });

  it("says nothing about it when none is live, it has ended, or it needs a minimum top-up", () => {
    for (const t of [null, undefined, { pct: 10, endsAt: inHours(-1) }, { pct: 5, minDollars: 50, endsAt: inHours(3) }]) {
      expect(bar(t)).toContain("<b>20 Entries</b>");
      expect(bar(t)).not.toContain("Bonus Cardbits");
    }
  });
});
