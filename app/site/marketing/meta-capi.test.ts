import { describe, expect, it, vi } from "vitest";
import { adMatchFromRequest, metaCapiConfig, purchasePayload, sendMetaPurchase } from "./meta-capi.server";

const req = (cookie: string, headers: Record<string, string> = {}) => new Request("https://cardbit.com/checkout/cardbits", { headers: { cookie, ...headers } });
const env = { CARDBIT_SITE_META_PIXEL_ID: "1821159102548156", CARDBIT_SITE_META_CAPI_TOKEN: "EAAtesttokentesttokentesttoken" } as unknown as NodeJS.ProcessEnv;
const topup = { id: "t1", customerId: "c1", cents: 5000, kind: "CARDBITS", ip: "1.2.3.4", userAgent: "UA", adMatch: { fbp: "fb.1.1733300000000.123456789", fbc: "fb.1.1733300000000.IwAR0abcdefghijk" }, updatedAt: new Date() };

describe("meta capi", () => {
  it("saves ad cookie ids only with ad consent and no GPC", () => {
    const c = "cb_consent=granted; _fbp=fb.1.1733300000000.123456789; _fbc=fb.1.1733300000000.IwAR0abcdefghijk";
    expect(adMatchFromRequest(req(c))).toEqual({ fbp: "fb.1.1733300000000.123456789", fbc: "fb.1.1733300000000.IwAR0abcdefghijk" });
    expect(adMatchFromRequest(req(c, { "sec-gpc": "1" }))).toBeNull();
    expect(adMatchFromRequest(req(c.replace("granted", "denied")))).toBeNull();
    expect(adMatchFromRequest(req("_fbp=fb.1.1733300000000.123456789"))).toBeNull();
    expect(adMatchFromRequest(req("cb_consent=granted; _fbp=<script>"))).toEqual({});
  });

  it("builds a deduplicated Purchase with no email and a hashed account id", () => {
    const p = purchasePayload(topup)!;
    expect(p.event_id).toBe("t1");
    expect(p.custom_data).toMatchObject({ value: 50, currency: "USD" });
    expect((p.user_data.external_id as string[])[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(p)).not.toContain("c1\"");
    expect(purchasePayload({ ...topup, adMatch: null })).toBeNull();
    expect(purchasePayload({ ...topup, kind: "GIFT" })).toBeNull();
  });

  it("is off without a token and never throws", async () => {
    expect(metaCapiConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(await sendMetaPurchase(topup, { env: {} as NodeJS.ProcessEnv })).toBe("off");
    const ok = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    expect(await sendMetaPurchase(topup, { env, fetch: ok })).toBe("sent");
    expect(ok.mock.calls[0][0]).toBe("https://graph.facebook.com/v26.0/1821159102548156/events");
    const bad = vi.fn().mockRejectedValue(new Error("down"));
    expect(await sendMetaPurchase(topup, { env, fetch: bad })).toBe("error");
  });
});
