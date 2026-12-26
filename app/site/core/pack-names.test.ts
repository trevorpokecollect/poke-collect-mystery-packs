import { describe, expect, it } from "vitest";
import { nameLoggedPacks } from "./pack-names";

const titles: Record<string, string> = { prism: "Booster Pack", ember: "Japanese Pack", amethyst: "Wildcard Pack", "booster-box": "Booster Mystery Box" };
const read = (reason: string) => nameLoggedPacks(reason, (id) => titles[id] ?? id);

describe("logged pool moves read with the pack's name (Dec 26 2026)", () => {
  it("names the pack in every kind of pool move", () => {
    expect(read("restock v3538: removed from prism pool")).toBe("restock v3538: removed from Booster Pack pool");
    expect(read("staged to add to ember pool")).toBe("staged to add to Japanese Pack pool");
    expect(read("Fresh Shuffle v12: prism pool → amethyst pool")).toBe("Fresh Shuffle v12: Booster Pack pool → Wildcard Pack pool");
    expect(read("restock v9: Grail Escape added to booster-box pool until 2026-12-26T06:00:00.000Z")).toBe("restock v9: Grail Escape added to Booster Mystery Box pool until 2026-12-26T06:00:00.000Z");
    expect(read("restock v4: held out of prism for Box Hunt (back at 2026-12-26T06:00:00Z)")).toBe("restock v4: held out of Booster Pack for Box Hunt (back at 2026-12-26T06:00:00Z)");
    expect(read("restock v5: back in prism after Box Hunt")).toBe("restock v5: back in Booster Pack after Box Hunt");
  });
  it("leaves everything else alone", () => {
    for (const r of ["buyback 340 Cardbits", "listed: sold back, no pool took it this hour", "pack opening cmabc123", "restock v2: added to old-pack pool"]) expect(read(r)).toBe(r);
  });
});
