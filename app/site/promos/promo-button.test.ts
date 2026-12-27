// The $35 button (Trevor, Dec 27 2026: "replace the $25 with the $35 button for the promo"): while a Free Pack event runs on an
// amount between $25 and $50, its button stands where $25 is, in both Buy windows, and leaves by itself when the event ends.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mewHtml, previewMew } from "./mew-page";
import { promoButtonBits } from "./topup-spin.server";

const source = readFileSync(new URL("../../../public/site/js/cardbit-site-auth.js", import.meta.url), "utf8");
const pick = (re: RegExp) => { const m = re.exec(source); if (!m) throw new Error(`not found: ${re}`); return m[0]; };
type Account = { buy25?: boolean; topupSpin?: { offer: { minDollars: number; endsAt: string; every?: boolean } | null }; roundTwo?: { bits: number; minDollars: number; endsAt: string } };

/** The Buy window's own amounts for an account. */
function buyWindow(account: Account | null) {
  const code = [
    "const window = { CardbitStoreContext: { state: () => ({ account }) } }, TOPUP_MIN = 1000, TOPUP_MAX = 200000;",
    pick(/const PACKAGES = \[[\s\S]*?\n {2}\];/),
    pick(/const PRESETS = .*;/), pick(/const promoBits = .*;/), pick(/const presets = .*;/), pick(/const classicPackages = .*;/),
    pick(/const validCustom = .*;/), pick(/const liveAcct = .*;/), pick(/const spinOffer = .*;/), pick(/const roundTwo = .*;/), pick(/const roundTwoPay = .*;/),
    "return { sheet: presets(), classic: classicPackages().map((p) => p.cents), roundTwo: roundTwoPay() };",
  ].join("\n");
  return new Function("account", code)(account) as { sheet: number[]; classic: number[]; roundTwo: number };
}
const at = (ms: number) => new Date(Date.now() + ms).toISOString(), H = 3600_000;
const every = (minDollars: number, ms = H): Account["topupSpin"] => ({ offer: { minDollars, endsAt: at(ms), every: true } });
const roundTwo = { bits: 1000, minDollars: 25, endsAt: at(H) };

describe("the Buy window's amounts", () => {
  it("$35 stands where $25 is while the event runs, for accounts with and without the $25 button", () => {
    for (const buy25 of [true, false]) {
      const w = buyWindow({ buy25, topupSpin: every(35) });
      expect(w.sheet).toEqual([1000, 3500, 5000, 10000, 25000, 50000, 100000]);
      expect(w.classic.slice(0, 3)).toEqual([1000, 3500, 5000]);
    }
  });
  it("goes back by itself when the event ends, also on a page left open", () => {
    expect(buyWindow({ buy25: true, topupSpin: every(35, -1000) }).sheet.slice(0, 3)).toEqual([1000, 2500, 5000]);
    expect(buyWindow({ buy25: true, topupSpin: { offer: null } }).classic.slice(0, 3)).toEqual([1000, 2500, 5000]);
    expect(buyWindow({ topupSpin: { offer: null } }).sheet.slice(0, 3)).toEqual([1000, 5000, 10000]);
    expect(buyWindow(null).sheet.slice(0, 2)).toEqual([1000, 5000]);
  });
  it("events on $20, $25 or $50 leave the buttons alone", () => {
    for (const min of [20, 25, 50, 75]) expect(buyWindow({ buy25: true, topupSpin: every(min) }).sheet.slice(0, 3)).toEqual([1000, 2500, 5000]);
  });
  it("Round Two opens on the $35 button during the event and on $25 otherwise", () => {
    expect(buyWindow({ buy25: true, roundTwo, topupSpin: every(35) }).roundTwo).toBe(3500);
    expect(buyWindow({ buy25: true, roundTwo }).roundTwo).toBe(2500);
    expect(buyWindow({ buy25: true, topupSpin: every(35) }).roundTwo).toBe(0);
  });
});

describe("the same rule on the server", () => {
  it("gives $35 for the $35 event and nothing for the others", () => {
    expect([35, 20, 25, 50, 0, null, undefined].map((m) => promoButtonBits(m))).toEqual([3500, null, null, null, null, null, null]);
  });
  it("the Mew page's Buy card follows it", () => {
    const page = (promoBits: number | null) => [...mewHtml({ ...previewMew("open"), path: "/mew", card: "", bits: "", promoBits }).matchAll(/data-mw-buy="(\d+)"/g)].map((m) => Number(m[1]));
    expect(page(3500)).toEqual([1000, 3500, 5000, 10000]);
    expect(page(null)).toEqual([1000, 2500, 5000, 10000]);
  });
});
