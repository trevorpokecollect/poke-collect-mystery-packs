import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUspsManifest, manifestCandidates, manifestDesk, refreshManifest, ELSEWHERE } from "./manifest.server";
import { ManifestRejected, type Address, type Manifest, type ManifestInput, type ShippingProvider } from "./shippo.server";
import { brokerShippingAction } from "./broker-api.server";
import type { ShippingDeps } from "./service.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const from: Address = { name: "Cardbit", street1: "100 Test Way", city: "Austin", state: "TX", zip: "78701", country: "US" };
const NOW = new Date("2026-12-14T16:00:00Z");

class FakeShippo implements Partial<ShippingProvider> {
  readonly name = "Shippo";
  test = false;
  calls: ManifestInput[] = [];
  reject: Record<string, string> | null = null;
  answer: Manifest["status"] = "SUCCESS";
  polls = 0;
  async rateCarrierAccount() {
    return "ca_usps";
  }
  async createManifest(input: ManifestInput): Promise<Manifest> {
    this.calls.push(input);
    // Slow enough that two presses overlap.
    await new Promise((r) => setTimeout(r, 40));
    if (this.reject) {
      const hit = Object.fromEntries(Object.entries(this.reject).filter(([t]) => input.transactionIds.includes(t)));
      this.reject = null;
      if (Object.keys(hit).length) throw new ManifestRejected("Invalid transactions", hit);
    }
    return { manifestId: `m_${this.calls.length}`, status: this.answer, documents: this.answer === "SUCCESS" ? ["https://shippo.test/scan.pdf"] : [], transactionIds: input.transactionIds, errors: this.answer === "ERROR" ? ["USPS down"] : [] };
  }
  async getManifest(id: string): Promise<Manifest> {
    this.polls++;
    return { manifestId: id, status: "SUCCESS", documents: ["https://shippo.test/late.pdf"], transactionIds: [], errors: [] };
  }
}

describe.skipIf(!url)("USPS manifest (integration)", () => {
  let shippo: FakeShippo;
  let deps: ShippingDeps;
  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  const ship = async (id: string, over: Record<string, unknown> = {}, labelAt = new Date("2026-12-14T14:00:00Z")) => {
    await db.siteShipment.create({
      data: {
        id, customerId: "u1", status: "LABEL_PURCHASED", toName: `Name ${id}`, toAddress: {}, cardCount: 1, feeKind: "FREE",
        idempotencyKey: `k-${id}`, processBy: NOW, carrier: "usps", service: "Ground Advantage",
        shippoTransactionId: `tx_${id}`, shippoRateId: `r_${id}`, trackingNumber: `9300${id}`, trackingStatus: "PRE_TRANSIT",
        ...over,
      },
    });
    await db.siteShipmentEvent.create({ data: { shipmentId: id, kind: "label_purchased", actor: "t", createdAt: labelAt } });
  };

  beforeEach(async () => {
    await db.siteShipment.deleteMany();
    await db.siteShipManifest.deleteMany();
    shippo = new FakeShippo();
    deps = { db, provider: shippo as unknown as ShippingProvider, from, now: () => NOW } as unknown as ShippingDeps;
    await ship("a");
    await ship("b", { status: "IN_TRANSIT", trackingStatus: "TRANSIT" }); // marked dropped off, no USPS scan yet
    await ship("old", {}, new Date("2026-12-01T14:00:00Z")); // older than 7 days
    await ship("ups", { carrier: "ups" });
    await ship("done", { status: "DELIVERED", deliveredAt: NOW });
  });

  it("lists only recent, undelivered, unmanifested USPS labels", async () => {
    expect((await manifestCandidates(db, NOW)).map((c) => c.id).sort()).toEqual(["a", "b"]);
  });

  it("makes one SCAN form, marks the labels, and they don't show up again", async () => {
    const m = await createUspsManifest(deps, "staff@x", { pollMs: [] });
    expect(m).toMatchObject({ status: "SUCCESS", labelCount: 2, documents: ["https://shippo.test/scan.pdf"] });
    expect(shippo.calls[0]).toMatchObject({ carrierAccount: "ca_usps", from, shipmentDate: NOW });
    expect(shippo.calls[0].transactionIds.sort()).toEqual(["tx_a", "tx_b"]);
    expect(await manifestCandidates(db, NOW)).toEqual([]);
    expect(await db.siteShipmentEvent.count({ where: { kind: "manifested" } })).toBe(2);
    await expect(createUspsManifest(deps, "staff@x", { pollMs: [] })).rejects.toThrow(/No USPS labels/);
  });

  it("two presses at once never put a label on two forms", async () => {
    const r = await Promise.allSettled([createUspsManifest(deps, "s1", { pollMs: [] }), createUspsManifest(deps, "s2", { pollMs: [] })]);
    const ok = r.filter((x) => x.status === "fulfilled") as PromiseFulfilledResult<Awaited<ReturnType<typeof createUspsManifest>>>[];
    const total = ok.reduce((n, x) => n + x.value.labelCount, 0);
    expect(total).toBe(2);
    const sent = shippo.calls.flatMap((c) => c.transactionIds);
    expect(new Set(sent).size).toBe(sent.length);
  });

  it("drops refused labels with the reason, keeps the rest, and marks already-manifested ones", async () => {
    await ship("c");
    shippo.reject = { tx_a: "already_manifested", tx_b: "address_from_mismatch" };
    const m = await createUspsManifest(deps, "staff@x", { pollMs: [] });
    expect(m.labelCount).toBe(1);
    expect(m.skipped.map((s) => s.reason).sort()).toEqual(["Already on another manifest", "Different ship-from address"]);
    expect(shippo.calls[1].transactionIds).toEqual(["tx_c"]);
    expect((await db.siteShipment.findUniqueOrThrow({ where: { id: "a" } })).manifestId).toBe(ELSEWHERE);
    expect((await manifestCandidates(db, NOW)).map((c) => c.id)).toEqual(["b"]);
  });

  it("a failed manifest gives every label back", async () => {
    shippo.answer = "ERROR";
    await expect(createUspsManifest(deps, "staff@x", { pollMs: [] })).rejects.toThrow(/USPS down/);
    expect((await manifestCandidates(db, NOW)).length).toBe(2);
    expect((await db.siteShipManifest.findFirstOrThrow()).status).toBe("ERROR");
  });

  it("a slow manifest stays QUEUED and Check picks up the PDF", async () => {
    shippo.answer = "QUEUED";
    const m = await createUspsManifest(deps, "staff@x", { pollMs: [] });
    expect(m.status).toBe("QUEUED");
    const r = await refreshManifest(deps, m.id);
    expect(r).toMatchObject({ status: "SUCCESS", documents: ["https://shippo.test/late.pdf"] });
  });

  it("broker intents: manifests, manifest-create, shipment onManifest flag", async () => {
    const desk = (await brokerShippingAction(deps, { intent: "manifests" }, "staff@x")) as Awaited<ReturnType<typeof manifestDesk>>;
    expect(desk).toMatchObject({ supported: true, test: false });
    expect(desk.pending.map((p) => p.id).sort()).toEqual(["a", "b"]);
    const made = (await brokerShippingAction(deps, { intent: "manifest-create", ids: ["a"] }, "staff@x")) as { message: string; pending: unknown[] };
    expect(made.message).toMatch(/1 label/);
    expect(made.pending.length).toBe(1);
    const d = (await brokerShippingAction(deps, { intent: "detail", id: "a" }, "staff@x")) as { shipment: { onManifest: boolean } };
    expect(d.shipment.onManifest).toBe(true);
  });

  it("refuses without Shippo", async () => {
    await expect(createUspsManifest({ ...deps, provider: null }, "staff@x")).rejects.toThrow(/Shippo/);
  });
});
