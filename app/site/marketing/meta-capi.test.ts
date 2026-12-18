import { describe, expect, it, vi } from "vitest";
import { adMatchFromRequest, firstPurchasePayload, isFirstTopup, metaCapiConfig, passAdMetadata, passPurchasePayload, purchasePayload, sendMetaPassPurchase, sendMetaPurchase, sendMetaSignup, signupPayload } from "./meta-capi.server";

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
    // Gift cards are money paid too (Dec 6 2026); a zero-dollar row never goes.
    expect(purchasePayload({ ...topup, kind: "GIFT" })!.custom_data).toMatchObject({ value: 50, currency: "USD", content_name: "Cardbits Gift Card" });
    expect(purchasePayload({ ...topup, kind: "OTHER" })).toBeNull();
    expect(purchasePayload({ ...topup, cents: 0 })).toBeNull();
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

  it("sends the first Pack Pass payment with its value, only with ad consent", async () => {
    const c = "cb_consent=granted; _fbp=fb.1.1733300000000.123456789";
    const md = passAdMetadata(req(c, { "user-agent": "UA" }), "1.2.3.4");
    expect(md).toEqual({ ad_ok: "1", ad_fbp: "fb.1.1733300000000.123456789", ad_ip: "1.2.3.4", ad_ua: "UA" });
    expect(passAdMetadata(req(c, { "sec-gpc": "1" }), "1.2.3.4")).toEqual({});
    const p = passPurchasePayload({ paymentId: "stripe:pi_1", customerId: "c1", cents: 2499, plan: "Plus", metadata: { site: "cardbit", ...md } })!;
    expect(p).toMatchObject({ event_name: "Purchase", event_id: "stripe:pi_1", custom_data: { value: 24.99, currency: "USD", content_name: "Pack Pass Plus" } });
    expect(p.user_data).toMatchObject({ client_ip_address: "1.2.3.4", client_user_agent: "UA", fbp: "fb.1.1733300000000.123456789" });
    expect(passPurchasePayload({ paymentId: "x", customerId: "c1", cents: 2499, plan: "Plus", metadata: { site: "cardbit" } })).toBeNull();
    const ok = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    expect(await sendMetaPassPurchase({ paymentId: "stripe:pi_1", customerId: "c1", cents: 2499, plan: "Plus", metadata: md }, { env, fetch: ok })).toBe("sent");
    expect(JSON.parse(ok.mock.calls[0][1].body).data[0].custom_data.value).toBe(24.99);
  });

  it("sends FirstPurchase beside Purchase only for a first top-up, with its own event id", async () => {
    const f = firstPurchasePayload(topup)!;
    expect(f).toMatchObject({ event_name: "FirstPurchase", event_id: "first:t1", custom_data: { value: 50, currency: "USD" } });
    expect(firstPurchasePayload({ ...topup, adMatch: null })).toBeNull();
    const ok = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    await sendMetaPurchase(topup, { env, fetch: ok, first: true });
    expect(JSON.parse(ok.mock.calls[0][1].body).data.map((e: { event_name: string }) => e.event_name)).toEqual(["Purchase", "FirstPurchase"]);
    await sendMetaPurchase(topup, { env, fetch: ok });
    expect(JSON.parse(ok.mock.calls[1][1].body).data.map((e: { event_name: string }) => e.event_name)).toEqual(["Purchase"]);
  });

  it("counts only earlier paid top-ups when deciding first", async () => {
    const where: Record<string, unknown>[] = [];
    const db = (n: number) => ({ siteTopup: { count: async (a: { where: Record<string, unknown> }) => (where.push(a.where), n) } });
    const t = { id: "t1", customerId: "c1", createdAt: new Date("2026-12-13T12:00:00Z") };
    expect(await isFirstTopup(db(0), t)).toBe(true);
    expect(await isFirstTopup(db(1), t)).toBe(false);
    expect(where[0]).toMatchObject({ customerId: "c1", id: { not: "t1" }, status: { not: "PENDING" }, createdAt: { lt: t.createdAt } });
  });

  it("sends CompleteRegistration for a consenting new sign-up only", async () => {
    const m = { fbp: "fb.1.1733300000000.123456789" };
    const p = signupPayload({ customerId: "c9", method: "email", ip: "1.2.3.4", userAgent: "UA", adMatch: m })!;
    expect(p.event_name).toBe("CompleteRegistration");
    expect(p.event_id).toBe("signup:c9");
    expect((p.user_data.external_id as string[])[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(p)).not.toContain("@");
    expect(signupPayload({ customerId: "c9", adMatch: null })).toBeNull();
    expect(signupPayload({ customerId: "c9", method: "demo", adMatch: m })).toBeNull();
    const ok = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    expect(await sendMetaSignup({ customerId: "c9", adMatch: m }, { env, fetch: ok })).toBe("sent");
    expect(JSON.parse(ok.mock.calls[0][1].body).data[0].event_name).toBe("CompleteRegistration");
    expect(await sendMetaSignup({ customerId: "c9", adMatch: null }, { env, fetch: ok })).toBe("skipped");
  });
});
