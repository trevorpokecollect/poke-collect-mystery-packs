import { describe, expect, it } from "vitest";
import { madnessMode, madnessWindow } from "./madness";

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
  it("off unless switched on; staff any day", () => {
    expect(madnessMode(at("2026-12-28T18:00:00-06:00"), {})).toBe("off");
    expect(madnessMode(at("2026-12-30T18:00:00-06:00"), { SITE_MADNESS: "staff" })).toBe("staff");
  });
});
