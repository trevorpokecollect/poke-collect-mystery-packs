import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

// The Top-Up Bonus bar shows someone who never bought their own first top-up bonus (Dec 26 2026, for the 10% day on Dec 27).
const src = readFileSync(new URL("../../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const ten = { pct: 10, capBits: null, endsAt: at(10) }, twenty = { pct: 20, capBits: null, endsAt: null };

function bar(topupBonus: Record<string, unknown> | null, firstTopup?: Record<string, unknown>, signedIn = true, fn = "topupBonusBar") {
  const ctx = createContext({ window: {}, state: { topupBonus, account: signedIn ? { firstTopup: firstTopup ?? null } : null } }) as Record<string, unknown>;
  runInContext(`const esc=s=>String(s), icon=()=>'', link=(p,h)=>h;
    ${src.slice(src.indexOf("  function topupBonusBar("), src.indexOf("  /* SITE: Free Pack + Bonus Cardbits Back bar"))}
    this.out=${fn}();`, ctx);
  return ctx.out as string;
}

describe("Top-Up Bonus bar", () => {
  it("is the usual bar for buyers and signed-out visitors", () => {
    for (const html of [bar(ten), bar(ten, undefined, false)]) {
      expect(html).toContain("<h2>+10% Top-Up Bonus</h2>");
      expect(html).toContain("on Every Top-Up. No Cap.");
    }
    expect(bar(null, twenty)).toBe("");
  });

  it("adds the +20% and the event up for someone who never bought", () => {
    const html = bar(ten, twenty);
    expect(html).toContain("<h2>+30% First Top-Up</h2>");
    expect(html).toContain("Your <b>+20%</b> First Top-Up Bonus and <b>+10%</b> Today. $10 = <b>1,300 Cardbits</b>");
  });

  it("says Double Cardbits, with its own end time, and never adds the event to it", () => {
    const ends = at(20), html = bar(ten, { pct: 100, capBits: 5000, endsAt: ends, boost: true, basePct: 20 });
    expect(html).toContain("<h2>Double Cardbits</h2>");
    expect(html).toContain("<b>+100%</b> on Your First Top-Up, Up to 5,000 Extra. $10 = <b>2,000 Cardbits</b>");
    expect(html).toContain(`data-cb-countdown="${ends}"`);
  });

  it("counts the One-Hour Bonus with the event, and goes back to the +20% when its hour ends", () => {
    const ends = at(0.5), hour = { pct: 50, capBits: 2500, boost: true, stacks: true, basePct: 20 };
    expect(bar(ten, { ...hour, endsAt: ends })).toContain("<h2>+60% First Top-Up</h2>");
    expect(bar(ten, { ...hour, endsAt: ends })).toContain(`data-cb-countdown="${ends}"`);
    expect(bar(ten, { ...hour, endsAt: at(-1) })).toContain("<h2>+30% First Top-Up</h2>"); // back to the +20%
  });

  it("leaves Double XP and Double Sparks to their own bar, which only shows when they run", () => {
    const both = { ...ten, also: ["Double XP", "Double Sparks"] };
    for (const f of [undefined, twenty]) expect(bar(both, f)).not.toContain("Double");
    const html = bar(both, twenty, true, "doubleBar");
    expect(html).toContain("<h2>Double XP + Double Sparks</h2>");
    expect(html).toContain("Every Paid Pack Earns <b>2× XP</b> and <b>2× Sparks</b>.");
    expect(html).toContain(`data-cb-countdown="${ten.endsAt}"`);
    const one = bar({ ...ten, also: ["Double Sparks"] }, undefined, false, "doubleBar");
    expect(one).toContain("<h2>Double Sparks</h2>");
    expect(one).not.toContain("double-xp");
    for (const t of [null, ten, { ...ten, also: [] }, { ...both, endsAt: at(-1) }]) expect(bar(t, undefined, true, "doubleBar")).toBe("");
  });

  it("doesn't add anything up with a 20% event", () => expect(bar({ ...ten, pct: 20 }, twenty)).toContain("+20% Top-Up Bonus"));
});
