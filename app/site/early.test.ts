// Early top-ups (Dec 3 2026): /early and Buy Cardbits while coming-soon mode is on.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const st = vi.hoisted(() => ({ customer: null as null | Record<string, unknown>, balance: 0, waitlist: null as null | Record<string, unknown> }));
vi.mock("../db.server", () => ({
  default: {
    siteWallet: { findUnique: vi.fn(async () => ({ balance: st.balance })) },
    siteWaitlist: { findUnique: vi.fn(async () => st.waitlist) },
    siteTopup: { findFirst: vi.fn(async () => null) },
    siteMarketing: { findUnique: vi.fn(async () => null) },
    siteLedger: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("./core/auth.server", async (orig) => ({
  ...(await orig<typeof import("./core/auth.server")>()),
  currentCustomer: vi.fn(async () => st.customer),
}));

import { loader as earlyLoader } from "../routes/early";
import { action as checkoutAction, loader as checkoutLoader } from "../routes/checkout.cardbits";

const get = (path: string) => ({ request: new Request("https://cardbit.com" + path), params: {}, context: {} }) as never;
const post = (fields: Record<string, string>) =>
  ({ request: new Request("https://cardbit.com/checkout/cardbits", { method: "POST", body: new URLSearchParams(fields) }), params: {}, context: {} }) as never;
const ENV = ["CARDBIT_SITE", "CARDBIT_WAITLIST", "CARDBIT_EARLY_TOPUP"] as const;

beforeEach(() => {
  process.env.CARDBIT_SITE = "on";
  process.env.CARDBIT_WAITLIST = "on";
  process.env.CARDBIT_EARLY_TOPUP = "on";
  st.customer = null;
  st.balance = 0;
  st.waitlist = null;
});
afterEach(() => { for (const k of ENV) delete process.env[k]; });

describe("/early", () => {
  it("sends a signed-out visitor to sign in and back", async () => {
    const res = (await earlyLoader(get("/early"))) as Response;
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/sign-in?return_to=%2Fearly");
  });

  it("shows the balance, every package and the founding note to a waitlist member", async () => {
    st.customer = { id: "c1", email: "fan@example.com" };
    st.balance = 1200;
    st.waitlist = { id: "w1", customerId: null, emailBonusAt: null, smsBonusAt: null };
    const res = (await earlyLoader(get("/early"))) as Response;
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Top Up Early");
    expect(html).toContain("1,200 Cardbits");
    expect(html).toContain("Packs open Friday, December 4 at 5 PM CT.");
    for (const a of ["1000", "5000", "10000", "50000"]) expect(html).toContain(`/checkout/cardbits?amount=${a}&amp;return_to=%2Fearly`);
    expect(html).toContain("52,500 Cardbits");
    expect(html).toContain("Your first top-up unlocks 400 bonus Cardbits");
  });

  it("is closed when early top-ups are off, and points to packs after launch", async () => {
    delete process.env.CARDBIT_EARLY_TOPUP;
    expect(((await earlyLoader(get("/early"))) as Response).headers.get("location")).toBe("/");
    delete process.env.CARDBIT_WAITLIST;
    expect(((await earlyLoader(get("/early"))) as Response).headers.get("location")).toBe("/packs");
  });
});

describe("Buy Cardbits before launch", () => {
  it("opens with early top-ups on and always returns to /early", async () => {
    const res = (await checkoutLoader(get("/checkout/cardbits?amount=1000&return_to=%2Fpacks"))) as Response;
    expect(res.status).toBe(303);
    const back = decodeURIComponent(decodeURIComponent(res.headers.get("location")!));
    expect(back).toContain("return_to=/early");
    expect(back).not.toContain("/packs");
  });

  it("stays closed with early top-ups off", async () => {
    delete process.env.CARDBIT_EARLY_TOPUP;
    expect(((await checkoutLoader(get("/checkout/cardbits?amount=1000"))) as Response).headers.get("location")).toBe("/");
    const api = (await checkoutAction(post({ amount: "1000" }))) as Response;
    expect(api.status).toBe(403);
  });
});
