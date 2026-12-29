import { describe, expect, it } from "vitest";
import { madnessMode, madnessTeaser, madnessWindow } from "./madness";

const FROM = { SITE_MADNESS: "on", SITE_MADNESS_FROM: "2026-12-28T16:00:00-06:00" };
const at = (s: string) => new Date(s);

describe("Monday Madness box Mondays", () => {
  it("the first Monday starts at 4 PM Central and ends at midnight", () => {
    const w = madnessWindow(at("2026-12-27T12:00:00-06:00"), FROM);
    expect([w.id, w.start.toISOString(), w.end.toISOString()]).toEqual(["2026-12-28", "2026-12-28T22:00:00.000Z", "2026-12-29T06:00:00.000Z"]);
    expect(madnessMode(at("2026-12-28T12:59:00-06:00"), FROM)).toBe("off");
    expect(madnessMode(at("2026-12-28T13:00:00-06:00"), FROM)).toBe("staff");
    expect(madnessMode(at("2026-12-28T15:59:59-06:00"), FROM)).toBe("staff");
    expect(madnessMode(at("2026-12-28T16:00:00-06:00"), FROM)).toBe("on");
    expect(madnessMode(at("2026-12-28T23:59:59-06:00"), FROM)).toBe("on");
    expect(madnessMode(at("2026-12-29T00:00:00-06:00"), FROM)).toBe("off");
    expect(madnessMode(at("2026-12-28T00:30:00-06:00"), { ...FROM, SITE_MADNESS_PREP_H: "16" })).toBe("staff");
    // The first one: staff try it from Sunday afternoon.
    expect(madnessMode(at("2026-12-27T14:40:00-06:00"), { ...FROM, SITE_MADNESS_PREP_H: "30" })).toBe("staff");
    expect(madnessMode(at("2026-12-27T14:40:00-06:00"), FROM)).toBe("off");
  });
  it("later Mondays run midnight to midnight Central, also when the clocks change", () => {
    const w = madnessWindow(at("2026-12-29T00:00:00-06:00"), FROM);
    expect([w.id, w.start.toISOString(), w.end.toISOString()]).toEqual(["2027-01-04", "2027-01-04T06:00:00.000Z", "2027-01-05T06:00:00.000Z"]);
    const summer = madnessWindow(at("2027-03-15T10:00:00-05:00"), FROM); // the day after clocks went forward
    expect([summer.id, summer.start.toISOString(), summer.end.toISOString()]).toEqual(["2027-03-15", "2027-03-15T05:00:00.000Z", "2027-03-16T05:00:00.000Z"]);
    const sundayNight = madnessWindow(at("2027-03-14T23:30:00-05:00"), FROM);
    expect(sundayNight.id).toBe("2027-03-15");
  });
  it("the dark countdown runs only in the day before the first opening, and waits a few minutes for the box", () => {
    const teaser = (t: string, shown = false, env: Record<string, string> = FROM) => madnessTeaser(shown, at(t), env);
    const four = { at: "2026-12-28T22:00:00.000Z" };
    expect(teaser("2026-12-27T15:59:00-06:00")).toBeNull();
    expect(teaser("2026-12-28T13:00:00-06:00")).toEqual(four);
    expect(teaser("2026-12-28T15:59:59-06:00", true)).toEqual(four); // staff see it too, above the box
    expect(teaser("2026-12-28T16:00:10-06:00")).toEqual(four); // the box is not on the shelf yet
    expect(teaser("2026-12-28T16:00:10-06:00", true)).toBeNull();
    expect(teaser("2026-12-28T16:05:00-06:00")).toBeNull();
    expect(teaser("2027-01-03T20:00:00-06:00")).toBeNull(); // later Mondays have no countdown
    expect(teaser("2026-12-28T13:00:00-06:00", false, { ...FROM, SITE_MADNESS: "staff" })).toBeNull();
    expect(teaser("2026-12-28T13:00:00-06:00", false, { SITE_MADNESS: "on" })).toBeNull();
  });
  it("a staff preview ends by itself and never holds back the Monday opening", () => {
    const env = { ...FROM, SITE_MADNESS_PREVIEW: "2026-12-31T00:00:00-06:00" };
    expect(madnessMode(at("2026-12-30T10:00:00-06:00"), env)).toBe("staff");
    expect(madnessMode(at("2026-12-31T00:00:00-06:00"), env)).toBe("off");
    expect(madnessMode(at("2027-01-04T00:00:00-06:00"), env)).toBe("on");
    expect(madnessMode(at("2027-01-04T10:00:00-06:00"), { ...FROM, SITE_MADNESS_PREVIEW: "2027-01-06T00:00:00-06:00" })).toBe("on");
    expect(madnessMode(at("2026-12-30T10:00:00-06:00"), { ...FROM, SITE_MADNESS_PREVIEW: "soon" })).toBe("off");
    expect(madnessMode(at("2026-12-30T10:00:00-06:00"), { SITE_MADNESS_PREVIEW: "2026-12-31T00:00:00-06:00" })).toBe("off");
  });

  it("off unless switched on; staff any day", () => {
    expect(madnessMode(at("2026-12-28T18:00:00-06:00"), {})).toBe("off");
    expect(madnessMode(at("2026-12-30T18:00:00-06:00"), { SITE_MADNESS: "staff" })).toBe("staff");
  });
});
