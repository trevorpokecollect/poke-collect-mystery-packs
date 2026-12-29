// Buy Cardbits one-tap sheet (Dec 5 2026): billing state from the connection (no typing before Apple Pay /
// Google Pay), ZIP only where top-ups are taxed, and amount / promo changes applied to the SAME pending top-up
// and open Stripe session, so the wallet button always charges what the sheet shows and credits exactly that.
import { execFileSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const h = vi.hoisted(() => ({
  db: null as unknown as PrismaClient,
  customer: null as null | Record<string, unknown>,
  geo: { country: "US", region: "TX" } as null | { country: string; region?: string },
  stripe: null as unknown as Record<string, unknown>,
}));
vi.mock("../../db.server", async () => {
  const { PrismaClient: P } = await import("@prisma/client");
  h.db = new P({ datasources: { db: { url: process.env.TEST_DATABASE_URL || "postgresql://localhost/unconfigured_test" } } });
  return { default: h.db };
});
vi.mock("../core/auth.server", async (orig) => ({ ...(await orig<typeof import("../core/auth.server")>()), currentCustomer: vi.fn(async () => h.customer) }));
vi.mock("../region.server", async (orig) => ({ ...(await orig<typeof import("../region.server")>()), geoLookupFor: () => async () => h.geo }));
vi.mock("./stripe-site.server", async (orig) => ({ ...(await orig<typeof import("./stripe-site.server")>()), siteStripe: () => h.stripe }));

import { action } from "../../routes/checkout.cardbits";
import { balanceOf } from "../core/ledger.server";
import { resetRateLimits } from "../core/guard.server";
import { FIRST_CODES, _resetFirstCodes } from "../promos/first-code.server";
import { savePromo } from "../promos/promo-codes.server";
import { handleSiteStripeEvent } from "./stripe-site.server";

type Sess = { id: string; status: string; payment_status: string; ui_mode: string; metadata: Record<string, string>; amount_total: number; total_details: { amount_tax: number }; payment_method_options: { card: { request_three_d_secure: string } }; line_items?: unknown };
let sessions: Map<string, Sess>;
let failUpdate = false;
let failCreate: Error | null = null;
const fakeStripe = () => ({
  customers: { list: async () => ({ data: [] }), create: async () => ({ id: "cus_1" }), update: async () => ({}) },
  checkout: {
    sessions: {
      create: async (p: { metadata: Record<string, string>; line_items: { price_data: { unit_amount: number } }[]; payment_method_options: { card: { request_three_d_secure: string } } }) => {
        if (failCreate) throw failCreate;
        const id = `cs_test_${sessions.size + 1}`;
        const amount = p.line_items[0].price_data.unit_amount;
        sessions.set(id, { id, status: "open", payment_status: "unpaid", ui_mode: "elements", metadata: p.metadata, amount_total: amount, total_details: { amount_tax: 0 }, payment_method_options: p.payment_method_options });
        return { ...sessions.get(id), client_secret: `${id}_secret_abc` };
      },
      retrieve: async (id: string) => sessions.get(id),
      update: async (id: string, p: { line_items: { price_data: { unit_amount: number } }[] }) => {
        if (failUpdate) throw new Error("stripe down");
        const s = sessions.get(id)!;
        s.amount_total = p.line_items[0].price_data.unit_amount;
        s.line_items = p.line_items;
        return s;
      },
    },
  },
});

const post = (fields: Record<string, string>) =>
  action({ request: new Request("https://cardbit.com/checkout/cardbits", { method: "POST", headers: { Accept: "application/json", "x-real-ip": "8.8.8.8" }, body: new URLSearchParams(fields) }), params: {}, context: {} } as never) as Promise<Response>;

describe.skipIf(!url)("Buy Cardbits sheet", () => {
  let customerId = "";
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    Object.assign(process.env, {
      CARDBIT_SITE: "on", SITE_PAYMENT_PROVIDER: "stripe", SITE_STRIPE_SECRET_KEY: "sk_test_x", SITE_STRIPE_WEBHOOK_SECRET: "whsec_x", SITE_STRIPE_PUBLISHABLE_KEY: "pk_test_x", SITE_TAX_STATES: "AL",
    });
  });
  beforeEach(async () => {
    sessions = new Map(); failUpdate = false; failCreate = null; h.stripe = fakeStripe(); h.geo = { country: "US", region: "TX" };
    await resetRateLimits(h.db);
    await h.db.siteTopup.deleteMany();
    await h.db.siteLedger.deleteMany();
    await h.db.siteWallet.deleteMany();
    await h.db.siteCustomer.deleteMany({ where: { email: "sheet@cardbit.test" } });
    const c = await h.db.siteCustomer.create({ data: { email: "sheet@cardbit.test" } });
    customerId = c.id;
    h.customer = { ...c };
  });
  afterAll(async () => {
    for (const k of ["SITE_PAYMENT_PROVIDER", "SITE_STRIPE_SECRET_KEY", "SITE_STRIPE_WEBHOOK_SECRET", "SITE_STRIPE_PUBLISHABLE_KEY", "SITE_TAX_STATES"]) delete process.env[k];
    await h.db.$disconnect();
  });

  it("takes the billing state from the connection when the sheet sends none, with no ZIP", async () => {
    const r = await post({ amount: "1000" });
    expect(r.status).toBe(200);
    const { embedded } = await r.json();
    expect(embedded).toMatchObject({ state: "TX", stateFromIp: true, amount: 1000, cents: 1000, bits: 1000 });
    const t = await h.db.siteTopup.findUniqueOrThrow({ where: { id: embedded.topupId } });
    expect(t).toMatchObject({ billingState: "TX", billingZip: "", cents: 1000, ipRegion: "TX" });
  });

  it("asks for the state when the connection can't place the shopper, and blocks excluded states", async () => {
    h.geo = null;
    const r = await post({ amount: "1000" });
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ code: "state" });
    h.geo = { country: "US", region: "NV" };
    const nv = await post({ amount: "1000" });
    expect(nv.status).toBe(403);
    expect((await nv.json()).error).toMatch(/NV/);
    expect(await h.db.siteTopup.count()).toBe(0);
  });

  it("needs a ZIP only for a taxed state (Alabama)", async () => {
    h.geo = { country: "US", region: "AL" };
    const r = await post({ amount: "1000" });
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ code: "zip", state: "AL" });
    const ok = await post({ amount: "1000", state: "AL", zip: "35758" });
    expect(ok.status).toBe(200);
  });

  it("asks for the ZIP again when it isn't a real one, and stays 'unavailable' for other Stripe errors", async () => {
    failCreate = new Error("Automatic tax calculation in Checkout requires a valid address on the Customer. Add a valid address to the Customer.");
    const typo = await post({ amount: "1000", state: "AL", zip: "36338" });
    expect(typo.status).toBe(400);
    expect(await typo.json()).toMatchObject({ code: "zip", state: "AL", error: expect.stringMatching(/Couldn't Find That ZIP/) });
    failCreate = new Error("stripe down");
    expect((await post({ amount: "1000", state: "AL", zip: "36330" })).status).toBe(502);
    failCreate = null;
    expect((await post({ amount: "1000", state: "AL", zip: "36330" })).status).toBe(200);
  });

  it("a first top-up code from an email, sent by the window or typed later: saved on the account, nothing added to the checkout, paid once credited", async () => {
    const env = { on: process.env.SITE_FIRST_TOPUP_BONUS, hours: process.env.SITE_FIRST_TOPUP_HOURS }, code = FIRST_CODES[0];
    process.env.SITE_FIRST_TOPUP_BONUS = "on"; delete process.env.SITE_FIRST_TOPUP_HOURS;
    const offer = { pct: 50, capBits: 2500, boost: true, stacks: true, basePct: 20 };
    try {
      const early = await post({ amount: "1000", promo: code }); // no row yet: like any unknown code
      expect([early.status, await early.json()]).toEqual([400, { error: "That promo code isn't valid.", code: "promo" }]);
      await savePromo(h.db, { code, kind: "PERCENT", value: 50, maxBonusBits: 2500, firstTopupOnly: true, startsAt: new Date(Date.now() - 3600e3).toISOString(), endsAt: new Date(Date.now() + 3600e3).toISOString() }, "test");
      const { embedded } = await (await post({ amount: "1000" })).json(); // opened without it
      expect(embedded).not.toHaveProperty("firstTopup");
      const session = embedded.clientSecret.split("_secret_")[0];
      const typed = await (await post({ intent: "amount", amount: "1000", promo: code.toLowerCase(), topup: embedded.topupId, session })).json();
      expect(typed.updated).toMatchObject({ amount: 1000, bits: 1000, promo: null, firstTopup: offer });
      const again = await (await post({ amount: "2500", promo: code })).json(); // sent again by another tab
      expect(again.embedded).toMatchObject({ amount: 2500, bits: 2500, promo: null, firstTopup: offer });
      const t = await h.db.siteTopup.findUniqueOrThrow({ where: { id: again.embedded.topupId } });
      expect(t).toMatchObject({ promoCode: null, promoBits: 0, bonusBits: 0 });
      const id = again.embedded.clientSecret.split("_secret_")[0];
      Object.assign(sessions.get(id)!, { status: "complete", payment_status: "paid", mode: "payment", currency: "usd", payment_intent: "pi_code" });
      const paid = { livemode: false, type: "checkout.session.completed", data: { object: { id } } } as never;
      expect(await handleSiteStripeEvent({ db: h.db }, h.stripe as never, { secretKey: "sk_test_x", webhookSecret: "whsec_x", live: false }, paid)).toBe("credited");
      expect(await balanceOf(h.db, customerId)).toBe(2500 + 1250);
      const used = await post({ amount: "1000", promo: code });
      expect([used.status, await used.json()]).toEqual([400, { error: "That promo code is for your first top-up only.", code: "promo" }]);
    } finally {
      process.env.SITE_FIRST_TOPUP_BONUS = env.on ?? "off"; if (env.hours) process.env.SITE_FIRST_TOPUP_HOURS = env.hours;
      await h.db.sitePromoCode.deleteMany({ where: { code } }); await h.db.appValue.deleteMany({ where: { key: `first-code:${customerId}` } }); _resetFirstCodes();
    }
  });

  it("changes the amount on the same top-up and session; the paid session then credits the new amount once", async () => {
    const { embedded } = await (await post({ amount: "1000" })).json();
    const session = embedded.clientSecret.split("_secret_")[0];
    const r = await post({ intent: "amount", amount: "5000", topup: embedded.topupId, session });
    expect(r.status).toBe(200);
    expect((await r.json()).updated).toMatchObject({ topupId: embedded.topupId, amount: 5000, cents: 5000, bits: 5000 });
    expect(sessions.get(session)!.amount_total).toBe(5000);
    expect(await h.db.siteTopup.count()).toBe(1);
    // Customer pays the updated session.
    Object.assign(sessions.get(session)!, { status: "complete", payment_status: "paid", mode: "payment", currency: "usd", payment_intent: "pi_sheet" });
    const ev = { livemode: false, type: "checkout.session.completed", data: { object: { id: session } } } as never;
    const config = { secretKey: "sk_test_x", webhookSecret: "whsec_x", live: false };
    expect(await handleSiteStripeEvent({ db: h.db }, h.stripe as never, config, ev)).toBe("credited");
    expect(await handleSiteStripeEvent({ db: h.db }, h.stripe as never, config, ev)).toBe("replay");
    expect(await balanceOf(h.db, customerId)).toBe(5000);
    // A paid session can't be changed any more: the sheet starts over.
    const late = await post({ intent: "amount", amount: "10000", topup: embedded.topupId, session });
    expect(await late.json()).toEqual({ restart: true });
  });

  it("restarts for another customer's top-up, an unknown session or a different 3-D Secure rule", async () => {
    const { embedded } = await (await post({ amount: "1000" })).json();
    const session = embedded.clientSecret.split("_secret_")[0];
    expect(await (await post({ intent: "amount", amount: "5000", topup: embedded.topupId, session: "cs_test_nope" })).json()).toEqual({ restart: true });
    const other = await h.db.siteCustomer.create({ data: { email: "other-sheet@cardbit.test" } });
    h.customer = { ...other };
    expect(await (await post({ intent: "amount", amount: "5000", topup: embedded.topupId, session })).json()).toEqual({ restart: true });
    await h.db.siteCustomer.delete({ where: { id: other.id } });
    // Returning buyer: under $100 uses automatic 3DS, $100+ always asks, so crossing $100 needs a new session.
    const old = await h.db.siteCustomer.update({ where: { id: customerId }, data: { createdAt: new Date(Date.now() - 30 * 864e5) } });
    await h.db.siteTopup.create({ data: { customerId, baseBits: 1000, bonusBits: 0, cents: 1000, provider: "stripe", status: "CREDITED", billingState: "TX", billingZip: "", paymentId: "stripe:pi_old" } });
    h.customer = { ...old };
    const first = (await (await post({ amount: "5000" })).json()).embedded;
    const s2 = first.clientSecret.split("_secret_")[0];
    expect(await (await post({ intent: "amount", amount: "10000", topup: first.topupId, session: s2 })).json()).toEqual({ restart: true });
    expect((await (await post({ intent: "amount", amount: "2500", topup: first.topupId, session: s2 })).json()).updated.amount).toBe(2500);
  });

  it("SITE_BANK_CHECK: a first purchase under $100 leaves the bank check to Stripe, and moving to $100 or back starts over", async () => {
    const tds = (x: { topupId: string }) => [...sessions.values()].find((s) => s.metadata.topupId === x.topupId)!.payment_method_options.card.request_three_d_secure;
    expect(tds((await (await post({ amount: "1000" })).json()).embedded)).toBe("any"); // not switched on: as before
    process.env.SITE_BANK_CHECK = "on";
    try {
      const first = (await (await post({ amount: "1000" })).json()).embedded;
      expect(tds(first)).toBe("automatic");
      const session = first.clientSecret.split("_secret_")[0];
      expect((await (await post({ intent: "amount", amount: "5000", topup: first.topupId, session })).json()).updated.amount).toBe(5000);
      expect(await (await post({ intent: "amount", amount: "10000", topup: first.topupId, session })).json()).toEqual({ restart: true });
      const big = (await (await post({ amount: "10000" })).json()).embedded;
      expect(tds(big)).toBe("any");
      expect(await (await post({ intent: "amount", amount: "1000", topup: big.topupId, session: big.clientSecret.split("_secret_")[0] })).json()).toEqual({ restart: true });
    } finally {
      delete process.env.SITE_BANK_CHECK;
    }
  });

  it("keeps the old amount when the promo code is bad or Stripe fails", async () => {
    const { embedded } = await (await post({ amount: "1000" })).json();
    const session = embedded.clientSecret.split("_secret_")[0];
    const bad = await post({ intent: "amount", amount: "5000", promo: "NOPE123", topup: embedded.topupId, session });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ code: "promo" });
    failUpdate = true;
    const down = await post({ intent: "amount", amount: "5000", topup: embedded.topupId, session });
    expect(down.status).toBe(502);
    const t = await h.db.siteTopup.findUniqueOrThrow({ where: { id: embedded.topupId } });
    expect(t).toMatchObject({ cents: 1000, baseBits: 1000 });
    expect(sessions.get(session)!.amount_total).toBe(1000);
  });

  it("adds the 5% bonus from $500 when the amount changes", async () => {
    const old = await h.db.siteCustomer.update({ where: { id: customerId }, data: { createdAt: new Date(Date.now() - 30 * 864e5) } });
    h.customer = { ...old };
    const { embedded } = await (await post({ amount: "10000" })).json();
    const session = embedded.clientSecret.split("_secret_")[0];
    const r = await (await post({ intent: "amount", amount: "100000", topup: embedded.topupId, session })).json();
    expect(r.updated).toMatchObject({ amount: 100000, bits: 105000, cents: 100000 });
  });
});
