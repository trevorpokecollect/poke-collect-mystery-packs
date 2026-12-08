import { describe, expect, it } from "vitest";
import { assertAllowedRegion } from "./region.server";

const geo = (r: { country: string; region?: string; anonymous?: boolean; network?: string }) => async () => ({ region: null, anonymous: false, ...r });
const billing = { country: "US", state: "AL" };

describe("top-up VPN check (Trevor, Dec 6 2026)", () => {
  it("lets carrier / home ISP connections flagged anonymous top up", async () => {
    await expect(assertAllowedRegion({ action: "topup", billing, ip: "8.8.8.8" } as never, geo({ country: "US", region: "AL", anonymous: true, network: "AS7018 AT&T Enterprises, LLC isp" }) as never)).resolves.toMatchObject({ ipChecked: true });
  });
  it("still refuses VPN, hosting and business networks", async () => {
    await expect(assertAllowedRegion({ action: "topup", billing, ip: "8.8.8.8" } as never, geo({ country: "US", region: "TX", anonymous: true, network: "AS9009 M247 Europe SRL hosting" }) as never)).rejects.toMatchObject({ code: "IP_ANONYMOUS" });
    await expect(assertAllowedRegion({ action: "topup", billing, ip: "8.8.8.8" } as never, geo({ country: "US", region: "TX", anonymous: true }) as never)).rejects.toMatchObject({ code: "IP_ANONYMOUS" });
  });
  it("home network still has to be in the US and an open state", async () => {
    await expect(assertAllowedRegion({ action: "topup", billing, ip: "8.8.8.8" } as never, geo({ country: "US", region: "WA", anonymous: true, network: "AS1 Comcast isp" }) as never)).rejects.toMatchObject({ code: "IP_EXCLUDED_STATE" });
  });
});
