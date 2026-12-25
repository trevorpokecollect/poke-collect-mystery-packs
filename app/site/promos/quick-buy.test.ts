import { afterEach, describe, expect, it } from "vitest";
import { mergeStep } from "../payments/checkout-steps.server";
import { hasOffer, inOfferHalf, offerPreview, previewOffers } from "./buyer-offers";
import { quickStatsHtml, buyWindow } from "./tour-stats.server";

const env = (v?: string) => ({ SITE_QUICK_BUY: v }) as Record<string, string | undefined>;
const account = { id: "a", bits: 40, firstTopup: null };

describe("the short Buy window (SITE_QUICK_BUY)", () => {
  afterEach(() => { delete process.env.SITE_QUICK_BUY; });

  it("is for staff only until it is switched on, and splits customers by a fixed half", () => {
    const people = Array.from({ length: 400 }, (_, i) => ({ id: `c${i}`, email: `c${i}@gmail.com` }));
    expect(people.some((c) => hasOffer("quick-buy", c, env()))).toBe(false);
    expect(people.some((c) => hasOffer("quick-buy", c, env("off")))).toBe(false);
    expect(people.every((c) => hasOffer("quick-buy", c, env("on")))).toBe(true);
    const half = people.filter((c) => hasOffer("quick-buy", c, env("half")));
    expect(half.length).toBeGreaterThan(160);
    expect(half.length).toBeLessThan(240);
    expect(half.every((c) => inOfferHalf("quick-buy", c.id))).toBe(true);
  });

  it("has its own staff preview, and joins the tour's preview once everyone has it", () => {
    expect(offerPreview("a=1; cb_offer=quick; b=2")).toBe("quick");
    const quick = (which: "quick" | "tour" | "loop", v?: string) => (previewOffers(account, which, Date.now(), env(v)) as unknown as { firstTopup: { quick?: boolean } }).firstTopup.quick;
    expect(quick("quick")).toBe(true);
    expect(quick("quick", "off")).toBeUndefined();
    expect(quick("tour")).toBeUndefined();
    expect(quick("tour", "half")).toBeUndefined();
    expect(quick("tour", "on")).toBe(true);
    expect(quick("loop", "on")).toBeUndefined();
  });

  it("records that a window was the short one, once, next to the other steps", () => {
    const at = new Date("2026-12-26T18:00:00Z"), later = new Date("2026-12-26T18:00:09Z");
    const s = mergeStep(mergeStep(mergeStep(null, "short", "", at), "closed", "", later), "short", "", later);
    expect(s).toEqual({ short: at.toISOString(), closed: later.toISOString() });
  });

  it("shows both halves on the staff page", () => {
    const row = (status: string, steps: object) => ({ cents: 1000, status, createdAt: new Date("2026-12-26T18:00:00Z"), checkoutSteps: steps });
    const s = { mode: "half" as const, short: buyWindow([[row("CREDITED", { short: "x", card: "x", tap: "x" })], [row("PENDING", { short: "x", closed: "2026-12-26T18:00:02Z" })]]), usual: buyWindow([[row("PENDING", {})]]) };
    expect(quickStatsHtml(s)).toBe("<p><b>Short Window:</b> 2 people opened it, 1 (50%) closed it without trying to pay (half within 2 seconds), 1 (50%) paid.<br><b>Usual Window:</b> 1 person opened it, 1 (100%) closed it without trying to pay, 0 (0%) paid.</p>");
    expect(quickStatsHtml(null)).toBe("");
  });
});
