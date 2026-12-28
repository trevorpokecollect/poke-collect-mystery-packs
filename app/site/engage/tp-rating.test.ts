import { describe, expect, it } from "vitest";
import { adPackBlock } from "../promos/ad-pack";
import { CARDBIT_TP_BUSINESS_UNIT } from "./bottom-strip.server";
import { adPackRating, ratingFor, ratingMode, ratingTag } from "./tp-rating.server";

const on = { SITE_TP_RATING: "on" }, off = { SITE_TP_RATING: "off" };
const unit = { businessUnitId: CARDBIT_TP_BUSINESS_UNIT };

describe("live Trustpilot rating", () => {
  it("is for staff accounts unless it is turned on or off", () => {
    expect([ratingMode({}), ratingMode(on), ratingMode(off), ratingMode({ SITE_TP_RATING: "yes" })]).toEqual(["staff", "on", "off", "staff"]);
    expect([ratingFor("trevor@cardbit.com", {}), ratingFor("a@gmail.com", {}), ratingFor(null, {})]).toEqual([unit, null, null]);
    expect([ratingFor("a@gmail.com", on), ratingFor(null, on), ratingFor("trevor@cardbit.com", off)]).toEqual([unit, unit, null]);
  });

  it("opens the free pack page's slot for the staff preview, then for everyone", () => {
    expect([adPackRating(false, {}), adPackRating(true, {}), adPackRating(false, on), adPackRating(true, off)]).toEqual([null, CARDBIT_TP_BUSINESS_UNIT, CARDBIT_TP_BUSINESS_UNIT, null]);
    const page = (rating: string | null) => adPackBlock(["gold", "mystery"], "", false, null, rating).html;
    expect(page(null)).not.toContain("data-cb-rate");
    expect(page(null)).not.toContain("cbfp has-tp");
    const html = page(CARDBIT_TP_BUSINESS_UNIT);
    expect(html).toContain(`data-cb-rate="star" data-bu="${CARDBIT_TP_BUSINESS_UNIT}"`);
    expect(html.indexOf('data-cb-rate="star"')).toBeLessThan(html.indexOf('class="cbfp-go"'));
  });

  it("holds the pack page's space from the first paint only when everyone sees it", () => {
    expect([ratingTag({}), ratingTag(off)]).toEqual(["", ""]);
    expect(ratingTag(on)).toContain("cb-tp-rate");
  });
});
