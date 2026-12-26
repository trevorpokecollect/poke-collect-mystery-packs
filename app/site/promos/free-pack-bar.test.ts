import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

// Free Pack Chance and Free Pack for Every $50 Topped Up share one bar (Dec 26 2026): two bars fit above the packs and the
// chases hold one of them.
const src = readFileSync(new URL("../../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
const later = new Date(Date.now() + 3 * 3_600_000).toISOString(), past = new Date(Date.now() - 60_000).toISOString();
const chance = { title: "Free Pack Chance", endsAt: later, oneIn: {} };
const every = { freePackMin: 50, freePackEvery: true, backPct: null, backCap: null, endsAt: later };

function bars(state: Record<string, unknown>) {
  const ctx = createContext({ window: {}, state: { packs: [], ...state } }) as Record<string, unknown>;
  runInContext(`const esc=s=>String(s), icon=()=>'', wrapperThumb=()=>'';
    ${src.slice(src.indexOf("  function nightDealsBar("), src.indexOf("  /* SITE: Stocking Stuffers bar"))}
    ${src.slice(src.indexOf("  function freePackBar("), src.indexOf("  /* The pack page's line for it"))}
    this.deals=nightDealsBar(); this.free=freePackBar();`, ctx);
  return { deals: ctx.deals as string, free: ctx.free as string };
}

describe("Free Pack bar", () => {
  it("says both offers in one bar, with a Buy Cardbits button, while both are live", () => {
    const { deals, free } = bars({ freePackChance: chance, nightDeals: every });
    expect(deals).toBe("");
    expect(free).toContain("<h2>Free Pack for Every $50</h2>");
    expect(free).toContain("Every <b>$50 in a Top-Up</b> Gets a <b>Free Random Pack</b>. Every Paid Pack Can Win One Too.");
    expect(free).toContain("data-cb-buy-cardbits");
  });

  it("stays as it was when only one of them is live", () => {
    for (const nightDeals of [null, { ...every, endsAt: past }, { ...every, freePackEvery: false }]) {
      const { free } = bars({ freePackChance: chance, nightDeals });
      expect(free).toContain("<h2>Win a Free Pack</h2>");
      expect(free).not.toContain("data-cb-buy-cardbits");
    }
    const alone = bars({ freePackChance: null, nightDeals: every });
    expect(alone.free).toBe("");
    expect(alone.deals).toContain("A Free Pack for Every $50 Topped Up");
  });

  it("keeps the top-up bar when it also carries % Back, so that offer is never lost", () => {
    const { deals, free } = bars({ freePackChance: chance, nightDeals: { ...every, backPct: 5 } });
    expect(deals).toContain("5% Back");
    expect(free).toContain("<h2>Win a Free Pack</h2>");
  });

  it("takes the Mew bar's place on Shop Packs only while the $50 offer runs", () => {
    const mew = (nightDeals: unknown) => {
      const ctx = createContext({ window: {}, state: { nightDeals, mew: { push: true, phase: "open", boost: 2, boostEndsAt: later } } }) as Record<string, unknown>;
      runInContext(`const mewBar=()=>'MEW'; ${src.slice(src.indexOf("  function mewPacksBar("), src.indexOf("\n  }\n", src.indexOf("  function mewPacksBar(")) + 5)} this.html=mewPacksBar();`, ctx);
      return ctx.html as string;
    };
    expect(mew(every)).toBe("");
    for (const other of [null, { ...every, endsAt: past }, { ...every, freePackEvery: false }]) expect(mew(other)).toContain("MEW");
  });
});
