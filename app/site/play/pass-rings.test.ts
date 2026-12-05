import { describe, expect, it } from "vitest";
import { RINGS, isRingChoice, ringLock, ringPicker, shownRing } from "./pass-rings";
import { passClientJson } from "./pass-icons";
import { existsSync } from "node:fs";

describe("Icon Rings", () => {
  it("free rings are for everyone, animated rings by plan", () => {
    expect(ringLock("cobalt", null)).toBeNull();
    expect(ringLock("pulse", null)?.code).toBe("plus");
    expect(ringLock("pulse", "plus")).toBeNull();
    expect(ringLock("prism", "plus")?.code).toBe("pro");
    expect(ringLock("prism", "pro")).toBeNull();
    expect(ringLock("nova", "pro")?.code).toBe("ultimate");
    expect(ringLock("nova", "ultimate")).toBeNull();
    expect(RINGS.filter((r) => !ringLock(r.id, "plus")).length).toBe(11);
    expect(RINGS.filter((r) => !ringLock(r.id, "ultimate")).length).toBe(16);
  });
  it("member frames only for that plan; no ring is always allowed", () => {
    expect(ringLock("pro", "pro")).toBeNull();
    expect(ringLock("pro", "ultimate")?.code).toBe("pro");
    expect(ringLock("none", null)).toBeNull();
    expect(isRingChoice("winter")).toBe(false);
    expect(isRingChoice("bogus")).toBe(false);
  });
  it("a pick the plan no longer covers shows the default, and comes back on renewal", () => {
    expect(shownRing("galaxy", "ultimate")).toBe("galaxy");
    expect(shownRing("galaxy", null)).toBeNull();
    expect(shownRing("none", "ultimate")).toBe("none");
    expect(shownRing(null, "pro")).toBeNull();
    expect(ringPicker("galaxy", null).saved).toBe("galaxy");
  });
  it("every ring has art and reaches the browser config", () => {
    const cfg = JSON.parse(passClientJson(false));
    for (const r of RINGS) {
      expect(existsSync(`public${cfg.frames[r.id]}`)).toBe(true);
      expect(existsSync(`public${cfg.framesSm[r.id]}`)).toBe(true);
      expect(cfg.rings[r.id]).toBe(r.name + " Ring");
    }
    expect(cfg.frames.pro).toBe("/site/img/pass/frames/pro.svg");
  });
});
