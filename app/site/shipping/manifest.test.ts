import { describe, expect, it } from "vitest";
import { ManifestRejected, ShippoClient } from "./shippo.server";
import { reasonText } from "./manifest.server";

const from = { name: "Cardbit", street1: "1 A St", city: "Madison", state: "AL", zip: "35758", country: "US" };
const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

describe("Shippo manifest client", () => {
  it("posts the SCAN form request and reads the PDF links", async () => {
    let sent: { url: string; body: Record<string, unknown> } | null = null;
    const c = new ShippoClient("shippo_live_x", (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(String(init.body)) };
      return new Response(JSON.stringify({ object_id: "m1", status: "SUCCESS", documents: ["https://shippo-delivery.s3.amazonaws.com/m1.pdf"], transactions: ["t1"] }), { status: 201 });
    }) as typeof fetch);
    const m = await c.createManifest({ carrierAccount: "ca1", shipmentDate: new Date("2026-12-14T16:00:00Z"), from, transactionIds: ["t1"] });
    expect(sent!.url).toBe("https://api.goshippo.com/manifests/");
    expect(sent!.body).toMatchObject({ carrier_account: "ca1", shipment_date: "2026-12-14T16:00:00.000Z", transactions: ["t1"], async: false });
    expect(m).toMatchObject({ manifestId: "m1", status: "SUCCESS", documents: ["https://shippo-delivery.s3.amazonaws.com/m1.pdf"] });
  });

  it("turns Shippo's 'Invalid transactions' 404 into per-label reasons", async () => {
    const c = new ShippoClient("shippo_live_x", reply(404, {
      detail: "Invalid transactions: t1, t2",
      transactions: { t1: { reason: "already_manifested", manifest_object_id: "m0" }, t2: { reason: "address_from_mismatch" } },
    }) as unknown as typeof fetch);
    const err = await c.createManifest({ carrierAccount: "ca1", shipmentDate: new Date(), from, transactionIds: ["t1", "t2"] }).catch((e) => e);
    expect(err).toBeInstanceOf(ManifestRejected);
    expect(err.reasons).toEqual({ t1: "already_manifested", t2: "address_from_mismatch" });
    expect(reasonText("transaction_too_old")).toBe("Label too old");
  });

  it("reads the carrier account off a rate", async () => {
    const c = new ShippoClient("shippo_live_x", reply(200, { object_id: "r1", carrier_account: "ca_usps" }) as unknown as typeof fetch);
    expect(await c.rateCarrierAccount("r1")).toBe("ca_usps");
  });
});
