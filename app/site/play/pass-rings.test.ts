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
    const none = new Set<string>();
    expect(RINGS.filter((r) => !ringLock(r.id, "plus", none)).length).toBe(11);
    expect(RINGS.filter((r) => !ringLock(r.id, "ultimate", none)).length).toBe(16);
  });
  it("Collector Rings need a claim to pick, then show everywhere; won rings last one week", () => {
    expect(ringLock("collector-gold", null, new Set())?.code).toBe("collector");
    expect(ringLock("collector-gold", null, new Set(["collector-gold"]))).toBeNull();
    expect(shownRing("collector-gold", null)).toBe("collector-gold");
    const now = new Date("2026-12-10T12:00:00Z");
    expect(ringLock("lb-champion", null, new Set())?.code).toBe("won");
    expect(ringLock("lb-champion", null, new Set(["lb-champion"]))).toBeNull();
    expect(shownRing("lb-champion@2026-12-14T06:00:00.000Z", null, now)).toBe("lb-champion");
    expect(shownRing("lb-champion@2026-12-07T06:00:00.000Z", null, now)).toBeNull();
    expect(shownRing("lb-champion", null, now)).toBeNull(); // a won ring saved without its end never shows
    expect(isRingChoice("cobalt@2026-12-14T06:00:00.000Z")).toBe(false);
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
