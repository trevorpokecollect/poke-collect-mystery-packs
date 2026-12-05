import { describe, expect, it } from "vitest";
import { recordReviewAsk, reviewAskFor, trustpilotConfig } from "./review-ask.server";
import { renderEmail } from "../email/templates";

const NOW = new Date("2026-12-10T12:00:00Z");
const days = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

function fakeDb(opts: { delivered?: { id: string; cardCount: number; deliveredAt: Date } | null; openings?: number; customer?: Record<string, unknown> }) {
  const values = new Map<string, string>();
  const db = {
    siteCustomer: { findUnique: async () => ({ closedAt: null, frozenAt: null, signupMethod: "email", ...opts.customer }) },
    siteShipment: {
      findFirst: async ({ where }: { where: { deliveredAt: { gte: Date } } }) =>
        opts.delivered && opts.delivered.deliveredAt >= where.deliveredAt.gte ? opts.delivered : null,
    },
    siteOpening: { count: async () => opts.openings ?? 0 },
    appValue: {
      findUnique: async ({ where }: { where: { key: string } }) => (values.has(where.key) ? { key: where.key, value: values.get(where.key)! } : null),
      upsert: async ({ where, create }: { where: { key: string }; create: { value: string } }) => values.set(where.key, create.value),
    },
  };
  return db as never;
}

describe("Trustpilot review asks", () => {
  it("asks after a delivery, once", async () => {
    const db = fakeDb({ delivered: { id: "shp1", cardCount: 3, deliveredAt: days(1) } });
    const ask = await reviewAskFor(db, "c1", {}, NOW);
    expect(ask).toMatchObject({ reason: "delivered", key: "delivered:shp1", cardCount: 3 });
    expect(ask!.reviewUrl).toBe("https://www.trustpilot.com/evaluate/cardbit.com");
    await recordReviewAsk(db, "c1", ask!.key, "shown", NOW);
    expect(await reviewAskFor(db, "c1", {}, NOW)).toBeNull();
  });

  it("skips deliveries older than 14 days", async () => {
    expect(await reviewAskFor(fakeDb({ delivered: { id: "s", cardCount: 1, deliveredAt: days(20) } }), "c1", {}, NOW)).toBeNull();
  });

  it("asks at 30 paid pack openings, not before", async () => {
    expect(await reviewAskFor(fakeDb({ openings: 29 }), "c1", {}, NOW)).toBeNull();
    expect(await reviewAskFor(fakeDb({ openings: 30 }), "c1", {}, NOW)).toMatchObject({ reason: "packs", key: "packs30", packs: 30 });
  });

  it("waits 90 days between asks", async () => {
    const db = fakeDb({ openings: 40 });
    await recordReviewAsk(db, "c1", "delivered:old", "dismissed", days(10));
    expect(await reviewAskFor(db, "c1", {}, NOW)).toBeNull();
    expect(await reviewAskFor(db, "c1", {}, new Date(days(10).getTime() + 91 * 86_400_000))).toMatchObject({ reason: "packs" });
  });

  it("never asks demo, frozen or closed accounts, and SITE_REVIEW_ASK=off turns it off", async () => {
    expect(await reviewAskFor(fakeDb({ openings: 50, customer: { signupMethod: "demo" } }), "c1", {}, NOW)).toBeNull();
    expect(await reviewAskFor(fakeDb({ openings: 50, customer: { frozenAt: NOW } }), "c1", {}, NOW)).toBeNull();
    expect(await reviewAskFor(fakeDb({ openings: 50 }), "c1", { SITE_REVIEW_ASK: "off" }, NOW)).toBeNull();
  });

  it("rejects unknown keys", async () => {
    expect(await recordReviewAsk(fakeDb({}), "c1", "epic-pull", "shown", NOW)).toBe(false);
  });

  it("keeps the widget off until it is switched on with a valid business unit id", () => {
    expect(trustpilotConfig({}).widget).toBeNull();
    expect(trustpilotConfig({ TRUSTPILOT_WIDGET: "on" }).widget).toBeNull();
    expect(trustpilotConfig({ TRUSTPILOT_WIDGET: "on", TRUSTPILOT_BUSINESS_UNIT_ID: "5f0c1234abcd5678ef901234" }).widget).toEqual({ businessUnitId: "5f0c1234abcd5678ef901234" });
  });

  it("the delivery email carries the same honest review line for everyone", () => {
    const r = renderEmail("shipment_delivered", { shipmentId: "s1", cardCount: 2, trackingUrl: null }, { CARDBIT_SITE_URL: "https://site.test" });
    expect(r.html).toContain("https://www.trustpilot.com/evaluate/cardbit.com");
    expect(r.text).toContain("our team reads every single one");
    expect(r.text.toLowerCase()).not.toMatch(/5.star|five.star|positive review|if you.re happy|loving/);
    expect(r.html).not.toMatch(/Cardbits for|bonus|reward/i);
  });
});
