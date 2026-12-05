import { describe, expect, it } from "vitest";
import { assertWelcomeRegion } from "./region.server";

describe("assertWelcomeRegion (free Welcome Pack)", () => {
  const geo = (r: { country: string; region?: string; anonymous?: boolean } | null) => async () => r;
  it("blocks VPNs, non-US and excluded states; passes allowed states, unknowns and lookup failures", async () => {
    await expect(assertWelcomeRegion("8.8.8.8", geo({ country: "US", region: "Texas", anonymous: true }))).rejects.toMatchObject({ code: "IP_ANONYMOUS" });
    await expect(assertWelcomeRegion("8.8.8.8", geo({ country: "CA" }))).rejects.toMatchObject({ code: "IP_NOT_US" });
    await expect(assertWelcomeRegion("8.8.8.8", geo({ country: "US", region: "WA" }))).rejects.toMatchObject({ code: "IP_EXCLUDED_STATE" });
    await expect(assertWelcomeRegion("8.8.8.8", geo({ country: "US", region: "AL" }))).resolves.toBeUndefined();
    await expect(assertWelcomeRegion("8.8.8.8", geo(null))).resolves.toBeUndefined();
    await expect(assertWelcomeRegion("8.8.8.8", async () => { throw new Error("down"); })).resolves.toBeUndefined();
    await expect(assertWelcomeRegion("10.0.0.1", geo({ country: "CA" }))).resolves.toBeUndefined();
    await expect(assertWelcomeRegion("8.8.8.8", null)).resolves.toBeUndefined();
  });
});
