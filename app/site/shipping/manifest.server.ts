// USPS SCAN form / pickup manifest (Trevor, Dec 14 2026: "can we add a manifest print to cardbit for USPS?").
// Packages from Dec 10-11 sat at "Awaiting Item" for days because nothing got an acceptance scan at pickup. A SCAN form
// (PS Form 5630) lists every label on one page with one barcode; the carrier scans it and every package on it is
// accepted at once. Shippo builds it from the label transactions we already bought (POST /manifests/).
//
// Rules: USPS labels bought through Shippo, not delivered, not on a manifest yet, bought in the last LOOKBACK_DAYS.
// Each label is claimed for one manifest (manifestId) before Shippo is called, so two staff pressing the button at
// once never put a label on two forms. Labels Shippo refuses go back to "not manifested" with the reason shown;
// "already_manifested" ones (made in the Shippo app) are marked so they stop showing up.

import type { PrismaClient, SiteShipManifest } from "@prisma/client";
import type { ShippingDeps } from "./service.server";
import { ManifestRejected, type Manifest } from "./shippo.server";

export const LOOKBACK_DAYS = 7;
/** Shippo's limit for one SCAN form is 500 labels; keep each form well under a page-count a carrier will scan. */
export const MAX_LABELS = 500;
/** Marker for labels Shippo says are already on another manifest (made outside Cardbit). */
export const ELSEWHERE = "elsewhere";

export class ManifestError extends Error {
  constructor(message: string, public code: "PROVIDER" | "NOTHING" | "NOT_FOUND" | "FAILED" = "FAILED") {
    super(message);
    this.name = "ManifestError";
  }
}

const OPEN = ["LABEL_PURCHASED", "IN_TRANSIT", "EXCEPTION"];

/** USPS labels that still need a manifest, oldest label first. */
export async function manifestCandidates(db: PrismaClient, now: Date) {
  const since = new Date(now.getTime() - LOOKBACK_DAYS * 864e5);
  const rows = await db.siteShipment.findMany({
    where: {
      carrier: "usps",
      shippoTransactionId: { not: null },
      manifestId: null,
      status: { in: OPEN },
      deliveredAt: null,
      events: { some: { kind: "label_purchased", createdAt: { gte: since } } },
    },
    select: {
      id: true, toName: true, trackingNumber: true, service: true, cardCount: true, status: true, shippoTransactionId: true, shippoRateId: true,
      events: { where: { kind: "label_purchased" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
    },
    take: MAX_LABELS,
  });
  return rows
    .map((r) => ({ ...r, labelAt: r.events[0]?.createdAt ?? null }))
    .sort((a, b) => (a.labelAt?.getTime() ?? 0) - (b.labelAt?.getTime() ?? 0));
}

export function manifestView(m: SiteShipManifest) {
  return {
    id: m.id,
    status: m.status,
    labelCount: m.labelCount,
    documents: Array.isArray(m.documents) ? (m.documents as string[]) : [],
    skipped: Array.isArray(m.skipped) ? (m.skipped as { shipmentId: string; tracking: string | null; reason: string }[]) : [],
    error: m.error,
    test: m.test,
    createdBy: m.createdBy,
    createdAt: m.createdAt.toISOString(),
  };
}

/** The desk card: what would go on a manifest now, plus the last few manifests to reprint. */
export async function manifestDesk(deps: Pick<ShippingDeps, "db" | "provider" | "now">) {
  const now = deps.now?.() ?? new Date();
  const [pending, recent] = await Promise.all([
    manifestCandidates(deps.db, now),
    deps.db.siteShipManifest.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  return {
    supported: Boolean(deps.provider?.createManifest),
    test: Boolean(deps.provider?.test),
    pending: pending.map((p) => ({ id: p.id, toName: p.toName, trackingNumber: p.trackingNumber, service: p.service, cardCount: p.cardCount, labelAt: p.labelAt?.toISOString() ?? null })),
    manifests: recent.map(manifestView),
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Builds one USPS SCAN form for every pending label (or the given shipment ids among them).
 * Returns the manifest row; status QUEUED means Shippo is still making the PDF (call refreshManifest).
 */
export async function createUspsManifest(
  deps: Pick<ShippingDeps, "db" | "provider" | "from" | "now">,
  actor: string,
  opts: { shipmentIds?: string[]; pollMs?: number[] } = {},
) {
  const { db, provider } = deps;
  if (!provider?.createManifest || !provider.rateCarrierAccount) throw new ManifestError("USPS manifests need Shippo as the label provider.", "PROVIDER");
  const now = deps.now?.() ?? new Date();
  let pending = await manifestCandidates(db, now);
  if (opts.shipmentIds?.length) {
    const want = new Set(opts.shipmentIds);
    pending = pending.filter((p) => want.has(p.id));
  }
  if (!pending.length) throw new ManifestError("No USPS labels need a manifest right now.", "NOTHING");

  const row = await db.siteShipManifest.create({ data: { shipDate: now, createdBy: actor, test: Boolean(provider.test) } });
  // Claim each label for this manifest. A label another staff member just claimed is left out.
  await db.siteShipment.updateMany({ where: { id: { in: pending.map((p) => p.id) }, manifestId: null }, data: { manifestId: row.id } });
  const claimed = await db.siteShipment.findMany({
    where: { manifestId: row.id },
    select: { id: true, trackingNumber: true, shippoTransactionId: true, shippoRateId: true },
  });
  if (!claimed.length) {
    await db.siteShipManifest.update({ where: { id: row.id }, data: { status: "ERROR", error: "Another manifest took these labels." } });
    throw new ManifestError("Another manifest just took these labels. Refresh.", "NOTHING");
  }

  const byTx = new Map(claimed.map((c) => [c.shippoTransactionId!, c]));
  const skipped: { shipmentId: string; tracking: string | null; reason: string }[] = [];
  const release = async (ids: string[], marker: string | null = null) => {
    if (ids.length) await db.siteShipment.updateMany({ where: { id: { in: ids }, manifestId: row.id }, data: { manifestId: marker } });
  };

  try {
    const rateId = claimed.find((c) => c.shippoRateId)?.shippoRateId;
    const carrierAccount = rateId ? await provider.rateCarrierAccount(rateId) : null;
    if (!carrierAccount) throw new ManifestError("Couldn't find the USPS account these labels were bought on.");

    let txIds = [...byTx.keys()];
    let result: Manifest | null = null;
    // Shippo refuses the whole request if any label is ineligible; drop those and try once more with the rest.
    for (let attempt = 0; attempt < 2 && !result; attempt++) {
      try {
        result = await provider.createManifest({ carrierAccount, shipmentDate: now, from: deps.from, transactionIds: txIds });
      } catch (err) {
        if (!(err instanceof ManifestRejected) || attempt === 1) throw err;
        const elsewhere: string[] = [];
        const refused: string[] = [];
        for (const [tx, reason] of Object.entries(err.reasons)) {
          const c = byTx.get(tx);
          if (!c) continue;
          skipped.push({ shipmentId: c.id, tracking: c.trackingNumber, reason: reasonText(reason) });
          (reason.includes("already_manifested") ? elsewhere : refused).push(c.id);
        }
        await release(refused);
        await release(elsewhere, ELSEWHERE);
        txIds = txIds.filter((t) => !err.reasons[t]);
        if (!txIds.length) throw new ManifestError("Shippo couldn't put any of these labels on a manifest.");
      }
    }
    let m = result!;
    for (const wait of opts.pollMs ?? [2000, 3000, 5000]) {
      if (m.status !== "QUEUED") break;
      await sleep(wait);
      m = await provider.getManifest!(m.manifestId);
    }
    const kept = txIds.map((t) => byTx.get(t)!).filter(Boolean);
    if (m.status === "ERROR") {
      await release(kept.map((k) => k.id));
      await db.siteShipManifest.update({
        where: { id: row.id },
        data: { status: "ERROR", shippoManifestId: m.manifestId, carrierAccount, error: m.errors.join(" ") || "Shippo couldn't make the manifest.", skipped },
      });
      throw new ManifestError(`Shippo couldn't make the manifest. ${m.errors.join(" ")}`.trim());
    }
    const saved = await db.$transaction(async (tx) => {
      await tx.siteShipmentEvent.createMany({
        data: kept.map((k) => ({ shipmentId: k.id, kind: "manifested", actor, detail: { manifestId: row.id, shippoManifestId: m.manifestId } })),
      });
      return tx.siteShipManifest.update({
        where: { id: row.id },
        data: { status: m.status, shippoManifestId: m.manifestId, carrierAccount, documents: m.documents, labelCount: kept.length, skipped },
      });
    });
    return manifestView(saved);
  } catch (err) {
    // Anything unexpected: give every still-claimed label back so it can go on the next manifest.
    const still = await db.siteShipment.findMany({ where: { manifestId: row.id }, select: { id: true } });
    const done = await db.siteShipManifest.findUnique({ where: { id: row.id }, select: { status: true } });
    if (done?.status === "CREATING") {
      await release(still.map((s) => s.id));
      await db.siteShipManifest.update({ where: { id: row.id }, data: { status: "ERROR", error: err instanceof Error ? err.message : String(err), skipped } });
    }
    if (err instanceof ManifestError) throw err;
    throw new ManifestError(`Shippo couldn't make the manifest: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Re-checks a QUEUED manifest (Shippo still building the PDF). */
export async function refreshManifest(deps: Pick<ShippingDeps, "db" | "provider">, id: string) {
  const row = await deps.db.siteShipManifest.findUnique({ where: { id } });
  if (!row) throw new ManifestError("Manifest not found.", "NOT_FOUND");
  if (row.status !== "QUEUED" || !row.shippoManifestId || !deps.provider?.getManifest) return manifestView(row);
  const m = await deps.provider.getManifest(row.shippoManifestId);
  if (m.status === "QUEUED") return manifestView(row);
  if (m.status === "ERROR") {
    await deps.db.siteShipment.updateMany({ where: { manifestId: row.id }, data: { manifestId: null } });
    return manifestView(await deps.db.siteShipManifest.update({ where: { id }, data: { status: "ERROR", error: m.errors.join(" ") || "Shippo couldn't make the manifest." } }));
  }
  return manifestView(await deps.db.siteShipManifest.update({ where: { id }, data: { status: "SUCCESS", documents: m.documents } }));
}

const REASONS: Record<string, string> = {
  already_manifested: "Already on another manifest",
  test_mode_mismatch: "Test label",
  transaction_not_success: "Label wasn't issued",
  provider_mismatch: "Not a USPS label",
  carrier_account_mismatch: "Bought on a different USPS account",
  address_from_mismatch: "Different ship-from address",
  transaction_too_old: "Label too old",
  shipment_too_old: "Label too old",
  shipment_too_new: "Label dated in the future",
  outside_submission_date_window: "Outside USPS's manifest window",
  not_eligible: "Not eligible",
  not_found: "Not found in Shippo",
};
export const reasonText = (r: string) => r.split(", ").map((x) => REASONS[x] ?? x.replace(/_/g, " ")).join(", ");
