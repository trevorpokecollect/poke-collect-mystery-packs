// Buy & Open (Dec 23 2026): the amount the button picks must be an amount the Buy window accepts. From Dec 8 to Dec 23 the
// window left the First Top-Up Bonus out of its check, so a first-time buyer couldn't pay for any pack over 1,000 Cardbits.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../../../public/site/js/cardbit-site-auth.js", import.meta.url), "utf8");
const pick = (re: RegExp) => { const m = re.exec(source); if (!m) throw new Error(`not found: ${re}`); return m[0]; };

/** The Buy window's own coverFor and amountOk, run with the given bonuses. */
function buyWindow(b: { first?: number; event?: number; boost?: number; newBuyer?: number; signup?: number; roundTwo?: boolean }) {
  const code = [
    "const TOPUP_MIN = 1000, TOPUP_MAX = 200000, BONUS_FROM = 50000; let S = null;",
    pick(/const bonusFor = .*;/),
    pick(/const validCustom = .*;/),
    "const pctOf = (p) => (c) => Math.floor((c * p) / 100);",
    `const firstTopupBonus = pctOf(${b.first ?? 0}), eventBonus = pctOf(${b.event ?? 0}), boostBonus = (c) => Math.min(150, pctOf(${b.boost ?? 0})(c));`,
    `const twoPackBonus = () => ${b.newBuyer ?? 0}, unlockNow = () => ({ signup: ${b.signup ?? 0}, sell: 0 }), roundTwoBonus = (c) => (${!!b.roundTwo} && c >= 2500 ? 1000 : 0);`,
    pick(/const addsUpTo = .*;/),
    pick(/const coverFor = need => \{[\s\S]*?\n {2}\};/),
    pick(/const amountOk = .*;/),
    "return { coverFor, accepts: (amount, need) => { S = { amount, need, pack: {} }; return amountOk(); } };",
  ].join("\n");
  return new Function(code)() as { coverFor: (need: number) => number; accepts: (amount: number, need: number) => boolean };
}

describe("Buy & Open cover", () => {
  it("a first purchase pays $10 for a 1,200-Cardbit pack and $30 for a 3,500-Cardbit one, and the window accepts both", () => {
    const w = buyWindow({ first: 20 });
    expect([w.coverFor(1200), w.coverFor(3500)]).toEqual([1000, 3000]);
    expect([w.accepts(1000, 1200), w.accepts(3000, 3500)]).toEqual([true, true]);
  });

  it("new buyer offers (Dec 23 2026): $10 covers two 1,000-Cardbit packs (three at the bigger size), and $25 covers a Gold", () => {
    expect(buyWindow({ first: 20, newBuyer: 300, signup: 500 }).coverFor(2000)).toBe(1000);
    expect(buyWindow({ first: 20, newBuyer: 1300, signup: 500 }).coverFor(3000)).toBe(1000);
    const two = buyWindow({ roundTwo: true });
    expect([two.coverFor(1000), two.coverFor(2400), two.coverFor(3500)]).toEqual([1000, 2400, 2500]);
    // locked sign-up Cardbits count only for accounts with the offer
    expect(buyWindow({ first: 20, signup: 500 }).coverFor(1700)).toBe(1500);
  });

  it("the window accepts what the button picks at every price, with every bonus, and nothing smaller", () => {
    for (const b of [{ first: 20, newBuyer: 300, signup: 500 }, { first: 20, newBuyer: 1300, signup: 500 }, { roundTwo: true }, { roundTwo: true, event: 10 }, {}, { first: 20 }, { event: 10 }, { first: 20, event: 10 }, { boost: 10 }, { event: 5, boost: 10 }]) {
      const w = buyWindow(b);
      for (let need = 40; need <= 30_000; need += 130) {
        const cover = w.coverFor(need);
        expect(w.accepts(cover, need), `${JSON.stringify(b)} need ${need} cover ${cover}`).toBe(true);
        if (cover > 1000) expect(w.accepts(cover - 100, need)).toBe(false);
      }
    }
  });

  it("says what stays in the balance after the pack, unlocked sign-up Cardbits included, and names boxes as boxes", () => {
    const run = (o: { need: number; cents: number; signup?: number; sell?: number; two?: number; title?: string; count?: number }) => new Function([
      "const num = (n) => Number(n).toLocaleString('en-US'), balance = () => 0;",
      `const twoPackBonus = () => ${o.two ?? 0}, unlockNow = () => ({ signup: ${o.signup ?? 0}, sell: ${o.sell ?? 0} });`,
      `const addsUpTo = (c) => c + Math.floor(c / 5) + (twoPackBonus() ? twoPackBonus() + unlockNow().signup + unlockNow().sell : 0);`,
      pick(/const isBox = .*;/), pick(/const packWords = pack => \{[\s\S]*?\n {2}\};/), pick(/function packNote\(pack, cents, need\) \{[\s\S]*?\n {2}\}/),
      `const p = { title: ${JSON.stringify(o.title ?? "Gold")}, count: ${o.count ?? 1} }; return [packWords(p), packNote(p, ${o.cents}, ${o.need}).replace(/<[^>]+>/g, "")];`,
    ].join("\n"))() as [string, string];
    // $30 first top-up: 3,000 + 600 bonus + 500 sign-up - 3,500 for the pack
    expect(run({ need: 3500, cents: 3000, signup: 500 })).toEqual(["Gold Pack", "Your Pack Opens Right After You Pay. The Other 600 Cardbits Stay in Your Balance."]);
    expect(run({ need: 3500, cents: 3000, signup: 500, sell: 120, title: "Monday Madness" })).toEqual(["Monday Madness", "Your Box Opens Right After You Pay. The Other 720 Cardbits Stay in Your Balance."]);
    expect(run({ need: 3500, cents: 3000 })[1]).toContain("The Other 100 Cardbits");
    expect(run({ need: 2000, cents: 1000, two: 300, signup: 500 })[1]).toBe("Your Pack Opens Right After You Pay."); // already counted once
    expect([run({ need: 1, cents: 1000, title: "Monday Madness", count: 3 })[0], run({ need: 1, cents: 1000, title: "Booster Mystery Box", count: 2 })[0], run({ need: 1, cents: 1000, title: "Booster Mystery Box" })[0], run({ need: 1, cents: 1000, count: 4 })[0]])
      .toEqual(["Monday Madness × 3", "2 Booster Mystery Boxes", "Booster Mystery Box", "4 Gold Packs"]);
  });
});
