import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { freeSpinKind } from "../promos/welcome-pack.server";
import { listMode, LIST_RULES } from "../store/pick-list";
import { FRIDAY_ID, fridayAnnounced, fridayMode, fridayWindow, withFridayCopy } from "./friday";

const at = (t: string) => new Date(t);
const ON = { SITE_FRIDAY: "on" };
describe("Friday Five times", () => {
  it("runs noon to midnight Central on Fridays, staff from the midnight before", () => {
    const w = fridayWindow(at("2026-12-30T14:00:00-06:00"), ON);
    expect([w.id, w.start.toISOString(), w.end.toISOString()]).toEqual(["2027-01-01", "2027-01-01T18:00:00.000Z", "2027-01-02T06:00:00.000Z"]);
    const mode = (t: string) => fridayMode(at(t), ON);
    expect(mode("2026-12-31T23:59:59-06:00")).toBe("off");
    expect(mode("2027-01-01T00:00:00-06:00")).toBe("staff");
    expect(mode("2027-01-01T11:59:59-06:00")).toBe("staff");
    expect(mode("2027-01-01T12:00:00-06:00")).toBe("on");
    expect(mode("2027-01-01T23:59:59-06:00")).toBe("on");
    expect(mode("2027-01-02T00:00:00-06:00")).toBe("off");
    expect(mode("2027-01-04T12:00:00-06:00")).toBe("off"); // Monday
  });
  it("keeps Central time through the clock changes, in every week of the year", () => {
    expect(fridayWindow(at("2027-03-15T10:00:00-05:00"), ON).start.toISOString()).toBe("2027-03-19T17:00:00.000Z");
    for (let t = at("2027-01-01T00:00:00Z").getTime(); t < at("2028-01-01T00:00:00Z").getTime(); t += 7 * 3600_000) {
      const w = fridayWindow(new Date(t), ON);
      expect(w.start.toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric" })).toMatch(/^Fri,? 12 PM$/);
      expect(w.end.getTime()).toBeGreaterThan(t);
      expect(w.end.getTime() - t).toBeLessThanOrEqual(7 * 86_400_000 + 3600_000);
    }
  });
  it("its switches: first day, hour, staff only, off", () => {
    expect(fridayWindow(at("2026-12-30T14:00:00-06:00"), { ...ON, SITE_FRIDAY_FROM: "2027-01-02T00:00:00-06:00" }).id).toBe("2027-01-08");
    expect(fridayMode(at("2027-01-01T16:30:00-06:00"), { ...ON, SITE_FRIDAY_HOUR: "17" })).toBe("staff");
    expect(fridayWindow(at("2027-01-01T01:00:00-06:00"), { ...ON, SITE_FRIDAY_HOUR: "noon" }).start.toISOString()).toBe("2027-01-01T18:00:00.000Z");
    expect(fridayMode(at("2027-01-01T18:00:00-06:00"), { SITE_FRIDAY: "staff" })).toBe("staff");
    expect(fridayMode(at("2027-01-01T18:00:00-06:00"), {})).toBe("off");
    expect(listMode(FRIDAY_ID, ON, at("2027-01-01T18:00:00-06:00"))).toBe("on");
    expect(fridayAnnounced(at("2027-01-01T11:00:00-06:00"), { ...ON, SITE_FRIDAY_FROM: "2027-01-01T12:00:00-06:00" })).toBe(false);
    expect(fridayAnnounced(at("2027-01-05T11:00:00-06:00"), { ...ON, SITE_FRIDAY_FROM: "2027-01-01T12:00:00-06:00" })).toBe(true);
  });
  it("the page texts name it only once it is announced, and never say what a pack is worth on average", () => {
    for (const f of ["partials/how-it-works.html", "partials/policies.html", "play/shuffle-copy.ts"]) {
      const text = readFileSync(`app/site/${f}`, "utf8");
      const bare = (s: string) => s.replace(/<li class="hiw-pack hiw-pack-friday-five"[\s\S]*?<\/li>/, "").replace(/<option value="friday-five".*/, "");
      expect(bare(withFridayCopy(text, false))).not.toContain("Friday Five");
      expect(withFridayCopy(text, true)).toContain("Friday Five");
      expect(withFridayCopy(text, true)).not.toContain("<!--friday:");
    }
  });
  it("is never a free pack, whatever the setting says", () => {
    const pack = { id: FRIDAY_ID, active: true, priceBits: 2500, style: "pack", itemKinds: ["card"] };
    for (const SITE_FREE_PACK_SKIP of [undefined, "none", "booster"]) expect(freeSpinKind(pack, new Map(), { SITE_FREE_PACK_SKIP })).toBe(false);
    expect(LIST_RULES[FRIDAY_ID].mix!.minBox).toBe(1100);
  });
});
