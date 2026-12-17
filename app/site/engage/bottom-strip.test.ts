import { describe, expect, it } from "vitest";
import { CARDBIT_TP_BUSINESS_UNIT, TP_TEMPLATES, stripFor, stripMode, stripWidget } from "./bottom-strip.server";

describe("bottom strip", () => {
  it("defaults to the staff preview", () => {
    expect(stripMode({})).toBe("staff");
    expect(stripFor(null, {})).toBe(false);
    expect(stripFor("someone@gmail.com", {})).toBe(false);
    expect(stripFor("trevor@cardbit.com", {})).toBe(true);
  });
  it("on = everyone, off = no one", () => {
    expect(stripFor(null, { SITE_BOTTOM_STRIP: "on" })).toBe(true);
    expect(stripFor("trevor@cardbit.com", { SITE_BOTTOM_STRIP: "off" })).toBe(false);
  });
  it("shows only the Trustpilot link (no rating) unless a TrustBox template is set", () => {
    expect(stripWidget({})).toEqual({ businessUnitId: CARDBIT_TP_BUSINESS_UNIT, templateId: null, height: null });
    expect(stripWidget({ TRUSTPILOT_STRIP_TEMPLATE: TP_TEMPLATES.reviewCollector })?.height).toBe("52px");
    expect(stripWidget({ TRUSTPILOT_STRIP_TEMPLATE: TP_TEMPLATES.microCombo })?.height).toBe("24px");
    expect(stripWidget({ TRUSTPILOT_STRIP_TEMPLATE: "nope" })?.templateId).toBeNull();
    expect(stripWidget({ TRUSTPILOT_STRIP_TEMPLATE: "off" })).toBeNull();
  });
});
