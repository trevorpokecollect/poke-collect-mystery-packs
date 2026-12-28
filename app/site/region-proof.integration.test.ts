// Delivered-order proof (Dec 28 2026): who a connection in an excluded state stops, and every way around it we could think of.
import { execFileSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;
type Geo = { country: string; region?: string; anonymous?: boolean; network?: string };
const h = vi.hoisted(() => ({ db: null as unknown as PrismaClient, customer: null as null | Record<string, unknown>, geo: null as null | Geo, stripe: null as unknown }));
vi.mock("../db.server", async () => {
  const { PrismaClient: P } = await import("@prisma/client");
  h.db = new P({ datasources: { db: { url: process.env.TEST_DATABASE_URL || "postgresql://localhost/unconfigured_test" } } });
  return { default: h.db };
});
vi.mock("./core/auth.server", async (orig) => ({ ...(await orig<typeof import("./core/auth.server")>()), currentCustomer: vi.fn(async () => h.customer) }));
vi.mock("./region.server", async (orig) => ({ ...(await orig<typeof import("./region.server")>()), geoLookupFor: () => async () => h.geo }));
vi.mock("./payments/stripe-site.server", async (orig) => ({ ...(await orig<typeof import("./payments/stripe-site.server")>()), siteStripe: () => h.stripe }));

import { action } from "../routes/checkout.cardbits";
import { resetRateLimits } from "./core/guard.server";
import { provenState, regionProofFor, regionProofMode } from "./region-proof.server";
import { assertAllowedRegion } from "./region.server";

const EMAIL = "proof@cardbit.test", OTHER = "proof-other@cardbit.test";
const post = (fields: Record<string, string>) =>
  action({ request: new Request("https://cardbit.com/checkout/cardbits", { method: "POST", headers: { Accept: "application/json", "x-real-ip": "8.8.8.8" }, body: new URLSearchParams(fields) }), params: {}, context: {} } as never) as Promise<Response>;

describe("switch", () => {
  it("is off unless it says on or log", () => {
    for (const v of [undefined, "", "off", "true", "1", "staff"]) expect(regionProofMode({ SITE_REGION_PROOF: v } as never)).toBe("off");
    expect(regionProofMode({ SITE_REGION_PROOF: " ON " } as never)).toBe("on");
    expect(regionProofMode({ SITE_REGION_PROOF: "log" } as never)).toBe("log");
  });
  it("runs no lookup when off, and refuses when the lookup fails", async () => {
    expect(regionProofFor({} as never, "c", {} as never)).toBeUndefined();
    const db = { siteCustomer: { findUnique: async () => { throw new Error("db down"); } } };
    await expect(regionProofFor(db as never, "c", { SITE_REGION_PROOF: "on" } as never)!("WA")).resolves.toBe(false);
  });
});

describe("what proof can and can't skip", () => {
  const proof = vi.fn(async () => true);
  const go = (geo: Geo, state = "OR") => assertAllowedRegion({ action: "topup", billing: { country: "US", state }, ip: "8.8.8.8" } as never, (async () => ({ region: null, anonymous: false, ...geo })) as never, proof);
  beforeEach(() => proof.mockClear());
  it("skips only the excluded-state connection check", async () => {
    await expect(go({ country: "US", region: "WA" })).resolves.toMatchObject({ ipChecked: true });
    expect(proof).toHaveBeenCalledWith("WA");
  });
  it("never a VPN, a foreign connection or an excluded billing state, and isn't asked for an open state", async () => {
    await expect(go({ country: "US", region: "WA", anonymous: true, network: "AS9009 M247 hosting" })).rejects.toMatchObject({ code: "IP_ANONYMOUS" });
    await expect(go({ country: "CA", region: "BC" })).rejects.toMatchObject({ code: "IP_NOT_US" });
    await expect(go({ country: "US", region: "WA" }, "WA")).rejects.toMatchObject({ code: "EXCLUDED_STATE" });
    await go({ country: "US", region: "OR" });
    expect(proof).not.toHaveBeenCalled();
  });
});

describe.skipIf(!url)("delivered-order proof", () => {
  let id = "", other = "";
  const topup = (customerId: string, status = "CREDITED", cents = 1000) =>
    h.db.siteTopup.create({ data: { customerId, status, cents, baseBits: cents, bonusBits: 0, provider: "stripe", billingState: "OR", billingZip: "" } as never });
  const ship = (customerId: string, over: Record<string, unknown> = {}, address: Record<string, unknown> = {}) =>
    h.db.siteShipment.create({ data: {
      customerId, status: "DELIVERED", toName: "A", addressValidated: true, cardCount: 1, feeKind: "CARDBITS", idempotencyKey: `rp-${Math.random()}`,
      processBy: new Date(), deliveredAt: new Date("2026-12-20"), toAddress: { name: "A", street1: "1 Main St", city: "Portland", state: "OR", zip: "97201", country: "US", ...address }, ...over,
    } as never });

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    Object.assign(process.env, { CARDBIT_SITE: "on", SITE_PAYMENT_PROVIDER: "stripe", SITE_STRIPE_SECRET_KEY: "sk_test_x", SITE_STRIPE_WEBHOOK_SECRET: "whsec_x", SITE_STRIPE_PUBLISHABLE_KEY: "pk_test_x" });
  });
  beforeEach(async () => {
    process.env.SITE_REGION_PROOF = "on";
    h.geo = { country: "US", region: "WA" };
    let n = 0;
    h.stripe = { customers: { list: async () => ({ data: [] }), create: async () => ({ id: "cus_1" }), update: async () => ({}) }, checkout: { sessions: {
      create: async (p: { metadata: unknown }) => ({ id: `cs_test_rp${++n}`, status: "open", payment_status: "unpaid", metadata: p.metadata, client_secret: "s" }), retrieve: async () => null, update: async () => ({}) } } };
    await resetRateLimits(h.db);
    await h.db.siteTopup.deleteMany();
    await h.db.siteShipment.deleteMany();
    await h.db.siteCustomer.deleteMany({ where: { email: { in: [EMAIL, OTHER] } } });
    const c = await h.db.siteCustomer.create({ data: { email: EMAIL } });
    id = c.id; h.customer = { ...c };
    other = (await h.db.siteCustomer.create({ data: { email: OTHER } })).id;
  });
  afterAll(async () => {
    for (const k of ["SITE_REGION_PROOF", "SITE_PAYMENT_PROVIDER", "SITE_STRIPE_SECRET_KEY", "SITE_STRIPE_WEBHOOK_SECRET", "SITE_STRIPE_PUBLISHABLE_KEY"]) delete process.env[k];
    await h.db.$disconnect();
  });

  it("lets a proven account top up, and records where the connection really looked", async () => {
    await topup(id); await ship(id);
    const r = await post({ amount: "1000", state: "OR" });
    expect(r.status).toBe(200);
    const { embedded } = await r.json();
    expect(await h.db.siteTopup.findUniqueOrThrow({ where: { id: embedded.topupId } })).toMatchObject({ billingState: "OR", ipRegion: "WA", status: "PENDING" });
  });

  it("with no state sent, asks a proven account for it and still refuses everyone else", async () => {
    expect((await post({ amount: "1000" })).status).toBe(403);
    await topup(id); await ship(id);
    const r = await post({ amount: "1000" });
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ code: "state" });
  });

  it("refuses at checkout when off or log-only, with no proof, or over a VPN", async () => {
    expect((await post({ amount: "1000", state: "OR" })).status).toBe(403);
    await topup(id); await ship(id);
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    process.env.SITE_REGION_PROOF = "log";
    expect((await post({ amount: "1000", state: "OR" })).status).toBe(403);
    expect(info.mock.calls.flat().join(" ")).toMatch(/\[region-proof\] would allow ip_state=WA delivered=OR/);
    expect(info.mock.calls.flat().join(" ")).not.toMatch(/8\.8\.8\.8|@/);
    info.mockRestore();
    delete process.env.SITE_REGION_PROOF;
    expect((await post({ amount: "1000", state: "OR" })).status).toBe(403);
    process.env.SITE_REGION_PROOF = "on";
    h.geo = { country: "US", region: "WA", anonymous: true, network: "AS9009 M247 hosting" };
    expect((await post({ amount: "1000", state: "OR" })).status).toBe(403);
    h.geo = { country: "US", region: "WA" };
    expect((await post({ amount: "1000", state: "WA" })).status).toBe(403);
  });

  it("needs a real paid top-up in good standing", async () => {
    await ship(id);
    expect(await provenState(h.db, id)).toBeNull();
    for (const s of ["PENDING", "REFUNDED"]) await topup(id, s);
    await topup(id, "CREDITED", 0);
    await topup(other);
    expect(await provenState(h.db, id)).toBeNull();
    await topup(id);
    expect(await provenState(h.db, id)).toBe("OR");
    await topup(id, "CHARGEBACK_WON");
    expect(await provenState(h.db, id)).toBe("OR");
    await topup(id, "CHARGEBACK");
    expect(await provenState(h.db, id)).toBeNull();
  });

  it("needs this account's own delivery, verified by the carrier, to an open state", async () => {
    await topup(id);
    await ship(other);
    for (const s of ["PAID", "LABEL_PURCHASED", "IN_TRANSIT", "RETURNED", "EXCEPTION", "CANCELED"]) await ship(id, { status: s });
    await ship(id, { addressValidated: false });
    await ship(id, { deliveredAt: null });
    expect(await provenState(h.db, id)).toBeNull();
    await ship(id, { deliveredAt: new Date("2026-12-01") });
    expect(await provenState(h.db, id)).toBe("OR");
    for (const [i, a] of [{ state: "WA" }, { state: "" }, { state: "BC", country: "CA" }].entries()) {
      await ship(id, { deliveredAt: new Date(`2026-12-2${i + 1}`) }, a);
      expect(await provenState(h.db, id)).toBeNull(); // the newest delivery decides
    }
  });

  it("not for accounts on hold, closed or under review", async () => {
    await topup(id); await ship(id);
    for (const data of [{ frozenAt: new Date() }, { frozenAt: null, closedAt: new Date() }, { closedAt: null, riskStatus: "review" }]) {
      await h.db.siteCustomer.update({ where: { id }, data });
      expect(await provenState(h.db, id)).toBeNull();
    }
    expect(await provenState(h.db, "nobody")).toBeNull();
  });
});
