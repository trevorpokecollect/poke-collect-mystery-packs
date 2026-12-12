// GET /api/vault-export: the signed-in customer's My Vault cards as a TCGplayer-format CSV for Collectr and
// other trackers (Trevor, Dec 12 2026). ?summary=1 returns the counts the Vault panel shows instead of the file.
// POST /api/vault-export (same-origin JSON): emails the file to the account's email as an attachment, the main option
// on phones (Trevor, Dec 12 2026: "most people would be on mobile"), so the collector can forward it to Collectr.
// One email per account every 2 minutes (outbox dedupe key), so repeated taps don't send copies.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { mailerFromEnv } from "../site/email/mailer.server";
import { sendEmail } from "../site/email/outbox.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { toCsv, vaultExport } from "../site/store/vault-export.server";
import { gateApi } from "../site/waitlist/gate.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign in to export your Vault." }, 401);
  try {
    const out = await vaultExport(db, customer.id);
    if (new URL(request.url).searchParams.get("summary") === "1") {
      return json({ included: out.included, skipped: out.skipped });
    }
    const day = new Date().toISOString().slice(0, 10);
    return new Response(toCsv(out.rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="cardbit-vault-${day}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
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
  try {
    const out = await vaultExport(db, customer.id);
    if (!out.included) return json({ error: "There are no cards in your Vault to export yet." }, 409);
    const day = new Date().toISOString().slice(0, 10);
    const row = await sendEmail(
      { db, mailer: mailerFromEnv(), env: process.env },
      "vault_export",
      customer.email,
      { cards: out.included, slabs: out.skipped.slabs, noId: out.skipped.noId, filename: `cardbit-vault-${day}.csv`, csv: toCsv(out.rows) },
      `${customer.id}:${Math.floor(Date.now() / 120_000)}`,
    );
    if (row.status === "REJECTED") return json({ error: "We couldn't email your account address. Use Download instead." }, 422);
    return json({ ok: true, to: customer.email, cards: out.included });
  } catch (e) {
    console.warn("[site] vault export email failed", e instanceof Error ? e.message : e);
    return json({ error: "Your Vault file could not be emailed. Try again or use Download." }, 503);
  }
}
