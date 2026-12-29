import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { topupPackage } from "./coinflow.server";
import { createStripeCheckout, handleSiteStripeEvent } from "./stripe-site.server";
import { isUnknownTaxZip, taxStates, taxesTopup, zipMatchesState } from "./sales-tax.server";
import { nexusReport } from "../core/nexus.server";
import { topupReceiptSender } from "./receipts.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const config = { secretKey: "sk_test_x", webhookSecret: "whsec_x", live: false };
const AL = { SITE_TAX_STATES: "AL" } as never;

describe("sales tax switch", () => {
  it("is off unless SITE_TAX_STATES lists the state", () => {
    expect(taxStates({} as never)).toEqual([]);
    expect(taxesTopup("AL", {} as never)).toBe(false);
    expect(taxesTopup("AL", AL)).toBe(true);
    expect(taxesTopup("TX", AL)).toBe(false);
    expect(taxStates({ SITE_TAX_STATES: " al, x1 ,GA" } as never)).toEqual(["AL", "GA"]);
  });
  it("only accepts Alabama ZIPs for Alabama", () => {
    expect(zipMatchesState("AL", "35758")).toBe(true);
    expect(zipMatchesState("AL", "36925")).toBe(true);
    expect(zipMatchesState("AL", "37201")).toBe(false);
    expect(zipMatchesState("TX", "75001")).toBe(true);
  });
});

describe("a ZIP Stripe Tax can't place", () => {
  it("is told apart from other Stripe errors", () => {
    expect(isUnknownTaxZip(new Error("Automatic tax calculation in Checkout requires a valid address on the Customer. Add a valid address to the Customer or set `customer_update[address]` to 'auto'."))).toBe(true);
    expect(isUnknownTaxZip({ code: "customer_tax_location_invalid", message: "x" })).toBe(true);
    expect(isUnknownTaxZip(new Error("Your card was declined."))).toBe(false);
    expect(isUnknownTaxZip(null)).toBe(false);
  });
});

function fakeStripe(taxCents: number) {
  const calls: Record<string, unknown[]> = { create: [], update: [], customer: [] };
  return {
    calls,
    stripe: {
      customers: {
        list: async () => ({ data: [] }),
        create: async (p: unknown) => (calls.customer.push(p), { id: "cus_1" }),
        update: async (id: string, p: unknown) => (calls.update.push([id, p]), { id }),
      },
      checkout: {
        sessions: {
          create: async (p: { line_items: { price_data: { unit_amount: number } }[] }) => {
            calls.create.push(p);
            const sub = p.line_items[0].price_data.unit_amount;
            return { client_secret: "cs_1_secret_x", url: "https://checkout.stripe.test", amount_total: sub + taxCents, total_details: { amount_tax: taxCents } };
          },
        },
      },
    } as never,
  };
}

describe("checkout session", () => {
  const t = { id: "t1", customerId: "c1", baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "AL", billingZip: "35758" } as never;
  it("turns on Stripe Tax for an Alabama top-up and reports the tax", async () => {
    const f = fakeStripe(90);
    const r = await createStripeCheckout(f.stripe, t, "a@b.test", { success: "s", cancel: "c" }, "automatic", "elements", AL);
    expect(r).toEqual({ clientSecret: "cs_1_secret_x", totalCents: 1090, taxCents: 90 });
    const p = f.calls.create[0] as Record<string, any>;
    expect(p.automatic_tax).toEqual({ enabled: true });
    expect(p.customer).toBe("cus_1");
    expect(p.customer_email).toBeUndefined();
    expect(p.line_items[0].price_data.tax_behavior).toBe("exclusive");
    expect(p.line_items[0].price_data.product_data.tax_code).toBe("txcd_99999999");
    expect(f.calls.update[0]).toEqual(["cus_1", { address: { country: "US", state: "AL", postal_code: "35758" } }]);
  });
  it("leaves other states and a switched-off site untaxed", async () => {
    for (const [tt, env] of [[{ ...(t as object), billingState: "TX", billingZip: "75001" }, AL], [t, {}]] as const) {
      const f = fakeStripe(0);
      await createStripeCheckout(f.stripe, tt as never, "a@b.test", { success: "s", cancel: "c" }, "automatic", "elements", env as never);
      const p = f.calls.create[0] as Record<string, any>;
      expect(p.automatic_tax).toBeUndefined();
      expect(p.customer_email).toBe("a@b.test");
      expect(f.calls.update).toEqual([]);
    }
  });
});

describe.skipIf(!url)("taxed top-up ledger", () => {
  let customerId = "";
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await db.siteTopup.deleteMany();
    await db.siteLedger.deleteMany();
    await db.siteWallet.deleteMany();
    await db.siteCustomer.deleteMany({ where: { email: "tax@stripe.test" } });
    customerId = (await db.siteCustomer.create({ data: { email: "tax@stripe.test" } })).id;
  });
  afterAll(() => db.$disconnect());

  it("credits only the pre-tax Cardbits, records tax apart, and refunds in proportion", async () => {
    const t = await db.siteTopup.create({ data: { customerId, ...topupPackage(1000)!, provider: "stripe", billingState: "AL", billingZip: "35758" } });
    const session = { id: "cs_t", status: "complete", payment_status: "paid", mode: "payment", currency: "usd", amount_total: 1090, total_details: { amount_tax: 90 }, payment_intent: "pi_t", metadata: { topupId: t.id, customerId, site: "cardbit-site" } };
    const stripe = { checkout: { sessions: { retrieve: async () => session } } } as never;
    const ev = { livemode: false, type: "checkout.session.completed", data: { object: { id: "cs_t" } } } as never;
    let receipt: Record<string, unknown> | null = null;
    const onCredited = async (topup: { taxCents: number }) => void (receipt = { taxCents: topup.taxCents });
    expect(await handleSiteStripeEvent({ db, onCredited: onCredited as never }, stripe, config, ev)).toBe("credited");
    expect(await balanceOf(db, customerId)).toBe(1000);
    expect(receipt).toEqual({ taxCents: 90 });
    let row = await db.siteTopup.findUniqueOrThrow({ where: { id: t.id } });
    expect([row.cents, row.taxCents, row.taxState]).toEqual([1000, 90, "AL"]);

    // Half the charge refunded (incl. half the tax): half the Cardbits come back, $0.45 tax refunded.
    const half = { livemode: false, type: "charge.refunded", data: { object: { payment_intent: "pi_t", amount_refunded: 545 }, previous_attributes: { amount_refunded: 0 } } } as never;
    expect(await handleSiteStripeEvent({ db }, stripe, config, half)).toBe("refunded");
    expect(await balanceOf(db, customerId)).toBe(500);
    row = await db.siteTopup.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.taxRefundedCents).toBe(45);
    // The rest: everything back, tax fully refunded.
    const rest = { livemode: false, type: "charge.refunded", data: { object: { payment_intent: "pi_t", amount_refunded: 1090 }, previous_attributes: { amount_refunded: 545 } } } as never;
    expect(await handleSiteStripeEvent({ db }, stripe, config, rest)).toBe("refunded");
    expect(await balanceOf(db, customerId)).toBe(0);
    row = await db.siteTopup.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.taxRefundedCents).toBe(90);
  });

  it("rejects a session whose pre-tax amount doesn't match the top-up", async () => {
    const t = await db.siteTopup.create({ data: { customerId, ...topupPackage(1000)!, provider: "stripe", billingState: "AL", billingZip: "35758" } });
    const session = { id: "cs_x", status: "complete", payment_status: "paid", mode: "payment", currency: "usd", amount_total: 1090, total_details: { amount_tax: 0 }, payment_intent: "pi_x", metadata: { topupId: t.id, customerId, site: "cardbit-site" } };
    const stripe = { checkout: { sessions: { retrieve: async () => session } } } as never;
    const ev = { livemode: false, type: "checkout.session.completed", data: { object: { id: "cs_x" } } } as never;
    expect(await handleSiteStripeEvent({ db }, stripe, config, ev)).toBe("rejected:amount_mismatch");
    expect(await balanceOf(db, customerId)).toBe(0);
  });

  it("nexus report lists Alabama as collecting with the tax totals", async () => {
    await db.siteTopup.create({ data: { customerId, ...topupPackage(1000)!, provider: "stripe", status: "CREDITED", billingState: "AL", billingZip: "35758", taxCents: 90, taxState: "AL" } });
    const r = await nexusReport(db, new Date(Date.now() + 1000), AL); // the report ends just before "now", so a top-up made this millisecond is left out
    expect(r.collecting).toEqual(["AL"]);
    const ytd = r.taxCollected[0].periods[0];
    expect([ytd.taxableCents, ytd.taxCents, ytd.txns]).toEqual([1000, 90, 1]);
    // AL's nexus progress counts the pre-tax price only.
    expect(r.rows.find((x) => x.state === "AL")!.periods[0].charged.cents).toBe(1000);
  });
});

describe("receipt", () => {
  it("is exported", () => expect(typeof topupReceiptSender).toBe("function"));
});

describe("page copy", () => {
  it("shows the Alabama tax copy only while the switch is on", async () => {
    const { withTaxCopy } = await import("./sales-tax.server");
    const html = "a<!--tax:on-->ON<!--tax:off-->OFF<!--tax:end-->b";
    expect(withTaxCopy(html, AL)).toBe("aONb");
    expect(withTaxCopy(html, {} as never)).toBe("aOFFb");
  });
});
