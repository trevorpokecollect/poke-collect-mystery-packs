import { describe, expect, it } from "vitest";
import { adPackBlock } from "../promos/ad-pack";
import { CARDBIT_TP_BUSINESS_UNIT } from "./bottom-strip.server";
import { ratingFor, ratingMode } from "./tp-rating.server";
import storefront from "../../../public/site/assets/cardbit-storefront.js?raw";
import tour from "../../../public/site/js/cardbit-site-tour.js?raw";

const on = { SITE_TP_RATING: "on" }, off = { SITE_TP_RATING: "off" };
const unit = { businessUnitId: CARDBIT_TP_BUSINESS_UNIT };

describe("live Trustpilot rating", () => {
  it("is for staff accounts unless it is turned on or off", () => {
    expect([ratingMode({}), ratingMode(on), ratingMode(off), ratingMode({ SITE_TP_RATING: "yes" })]).toEqual(["staff", "on", "off", "staff"]);
    expect([ratingFor("trevor@cardbit.com", {}), ratingFor("a@gmail.com", {}), ratingFor(null, {})]).toEqual([unit, null, null]);
    expect([ratingFor("a@gmail.com", on), ratingFor(null, on), ratingFor("trevor@cardbit.com", off)]).toEqual([unit, unit, null]);
  });

  // Trevor, Dec 29 2026: "Lets remove the trustpilot widget on the buy box. Just keep it on mail day hits and the tour."
  it("has its place in the tour, and none on pack pages or the free pack page", () => {
    expect(tour).toContain('data-cb-rate="tour"');
    expect(storefront).not.toContain("data-cb-rate");
    expect(adPackBlock(["gold", "mystery"]).html).not.toContain("data-cb-rate");
  });
});
