import { describe, expect, it } from "vitest";
import { refreshTracking, type ShippingDeps } from "./service.server";

// Dec 16 2026: two server copies handled the same Shippo tracking event at once; the loser hit the unique dedupeKey
// (P2002) and the webhook answered 500. It must read as an already-handled duplicate.
describe("tracking dedupe race", () => {
  const shipment = { id: "s1", status: "IN_TRANSIT", carrier: "usps", trackingNumber: "9400", items: [] };
  const dupe = Object.assign(new Error("Unique constraint failed on the fields: (`dedupeKey`)"), {
    code: "P2002",
    meta: { modelName: "SiteShipmentEvent", target: ["dedupeKey"] },
  });
  const deps = (err: Error) =>
    ({
      db: {
        siteShipment: { findFirst: async () => shipment, findUniqueOrThrow: async () => shipment },
        $transaction: async () => { throw err; },
      },
      provider: { track: async () => ({ status: "TRANSIT", at: "2026-12-16T07:04:00Z" }) },
    }) as unknown as ShippingDeps;

  it("answers a lost dedupeKey race as a duplicate, not an error", async () => {
    await expect(refreshTracking(deps(dupe), "9400", "usps", "shippo")).resolves.toEqual({ ok: true, status: "IN_TRANSIT" });
  });

  it("still throws other database errors", async () => {
    await expect(refreshTracking(deps(new Error("boom")), "9400", "usps", "shippo")).rejects.toThrow("boom");
  });
});
