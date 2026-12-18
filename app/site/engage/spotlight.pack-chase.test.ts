// Pack Chase (Trevor, Dec 18 2026: Base Set booster pack chase in the Booster Mystery Box, 6-8 PM CT).
import { describe, expect, it } from "vitest";
import { boxHuntEvents } from "./spotlight.server";
import { isBoosterBox, sealedCutPicture } from "../core/box-cutout.server";

const cfg = (x: object) => ({ SITE_BOX_HUNT: JSON.stringify({ id: "base-set-chase-2026-12-18", copyIds: ["c1"], startsAt: "2026-12-19T00:00:00.000Z", endsAt: "2026-12-19T02:00:00.000Z", label: "Base Set Chase", ...x }) });

describe("Pack Chase config", () => {
  it("one round, restocks keep running, and value holds keep the box's EV", () => {
    const ev = boxHuntEvents(cfg({ rounds: 1, holdValue: true }));
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ id: "base-set-chase-2026-12-18-1", packId: "booster-box", copyId: "c1", fromDraft: true, keepTargetEv: true, label: "Base Set Chase" });
    expect(ev[0].autoHold).toEqual({ minBits: 1_000, maxBits: 4_999, maxShare: 0.5 });
  });
  it("Box Hunt default is unchanged: restocks run, no holds, six rounds per box", () => {
    const ev = boxHuntEvents(cfg({}));
    expect(ev).toHaveLength(6);
    expect(ev[0].keepTargetEv).toBe(true);
    expect(ev[0].autoHold).toBeUndefined();
  });
  it("a booster pack is not a booster box, and its TCGplayer shot is cut out for the bar", () => {
    expect(isBoosterBox("sealed", null, "Base Set Booster Pack [Revised Unlimited Edition]")).toBe(false);
    expect(isBoosterBox("sealed", "Booster Box", "Chilling Reign Booster Box")).toBe(true);
    expect(sealedCutPicture("https://product-images.tcgplayer.com/fit-in/437x437/138130.jpg", "sealed")).toBe("/api/card-image?cut=box&u=" + encodeURIComponent("https://product-images.tcgplayer.com/fit-in/1000x1000/138130.jpg"));
    expect(sealedCutPicture("/api/card-image?cut=box&u=x", "sealed")).toBe("/api/card-image?cut=box&u=x");
    expect(sealedCutPicture("https://product-images.tcgplayer.com/fit-in/1000x1000/1.jpg", "card")).toBe("https://product-images.tcgplayer.com/fit-in/1000x1000/1.jpg");
  });
});
