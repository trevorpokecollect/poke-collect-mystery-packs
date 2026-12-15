// GET /api/vault-export: the signed-in customer's My Vault cards as a TCGplayer-format CSV for Collectr and
// other trackers (Trevor, Dec 12 2026). ?summary=1 returns the counts the Vault panel shows instead of the file.
// POST /api/vault-export (same-origin JSON): emails the file to the account's email as an attachment, the main option
// on phones (Trevor, Dec 12 2026: "most people would be on mobile"), so the collector can forward it to Collectr.
// One email per account every 2 minutes (outbox dedupe key), so repeated taps don't send copies.
// Dec 15 2026 (Trevor): "options for just vault or shipped cards per shipment". ?shipment=<id> (GET) or
// {"shipment":"<id>"} (POST) exports one of the collector's own shipments instead of My Vault; ?summary=1 also lists
// the shipments that can be exported.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { mailerFromEnv } from "../site/email/mailer.server";
import { sendEmail } from "../site/email/outbox.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { ExportSourceMissing, exportShipments, toCsv, vaultExport, type ExportSource } from "../site/store/vault-export.server";
import { gateApi } from "../site/waitlist/gate.server";

const sourceOf = (v: unknown): ExportSource | null => {
  if (v == null || v === "" || v === "vault") return "vault";
  const id = String(v);
  return /^[a-z0-9_-]{6,64}$/i.test(id) ? { shipmentId: id } : null;
};
const shipName = (id: string) => "Parcel · " + id.replace(/[^a-z0-9]/gi, "").slice(-6).toUpperCase();
const fileName = (source: ExportSource, day: string) =>
  source === "vault" ? `cardbit-vault-${day}.csv` : `cardbit-shipment-${source.shipmentId.replace(/[^a-z0-9]/gi, "").slice(-6).toUpperCase()}-${day}.csv`;

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign in to export your Vault." }, 401);
  const params = new URL(request.url).searchParams;
  const source = sourceOf(params.get("shipment"));
  if (!source) return json({ error: "That shipment isn't on your account." }, 404);
  try {
    const out = await vaultExport(db, customer.id, source);
    if (params.get("summary") === "1") {
      return json({
        source: source === "vault" ? "vault" : source.shipmentId,
        included: out.included,
        skipped: out.skipped,
        ...(source === "vault" ? { shipments: await exportShipments(db, customer.id) } : {}),
      });
    }
    const day = new Date().toISOString().slice(0, 10);
    return new Response(toCsv(out.rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName(source, day)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof ExportSourceMissing) return json({ error: e.message }, 404);
    console.warn("[site] vault export failed", e instanceof Error ? e.message : e);
    return json({ error: "Your Vault could not be exported. Try again." }, 503);
  }
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Bad request." }, 400);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign in to email your Vault file." }, 401);
  const body = (await request.json().catch(() => ({}))) as { shipment?: unknown };
  const source = sourceOf(body?.shipment);
  if (!source) return json({ error: "That shipment isn't on your account." }, 404);
  try {
    const out = await vaultExport(db, customer.id, source);
    if (!out.included)
      return json({ error: source === "vault" ? "There are no cards in your Vault to export yet." : "That shipment has no cards to export." }, 409);
    const day = new Date().toISOString().slice(0, 10);
    const row = await sendEmail(
      { db, mailer: mailerFromEnv(), env: process.env },
      "vault_export",
      customer.email,
      { cards: out.included, slabs: out.skipped.slabs, noId: out.skipped.noId, filename: fileName(source, day), csv: toCsv(out.rows), shipment: source === "vault" ? null : shipName(source.shipmentId) },
      `${customer.id}:${source === "vault" ? "" : source.shipmentId + ":"}${Math.floor(Date.now() / 120_000)}`,
    );
    if (row.status === "REJECTED") return json({ error: "We couldn't email your account address. Use Download instead." }, 422);
    return json({ ok: true, to: customer.email, cards: out.included });
  } catch (e) {
    if (e instanceof ExportSourceMissing) return json({ error: e.message }, 404);
    console.warn("[site] vault export email failed", e instanceof Error ? e.message : e);
    return json({ error: "Your Vault file could not be emailed. Try again or use Download." }, 503);
  }
}
