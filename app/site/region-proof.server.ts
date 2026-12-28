// A connection that ipinfo places in an excluded state (HI, ID, NV, UT, WA) no longer stops an account that has already
// shown it is somewhere else (Trevor, Dec 28 2026: "Allow accounts with a delivered order"). Oregon regulars were
// refused because their phone carrier's connection showed as Washington.
//
// Proof = a paid top-up still in good standing AND a shipment the carrier delivered to an allowed state. The state picked
// in the Buy window is never proof: the list leaves out the excluded states, so anyone there could pick a neighbour.
// Only the "connection is in an excluded state" check is skipped. US-only, VPN/proxy and every address check still apply.
//
// SITE_REGION_PROOF: "on" = the rule works; "log" = still refuses, and logs who would have been let through; anything
// else = off. Staff accounts skip the connection check already, so "log" is how this is previewed on the live site.

import type { PrismaClient } from "@prisma/client";
import { EXCLUDED_STATES, US_STATES, type RegionProof } from "./region.server";

type Db = Pick<PrismaClient, "siteTopup" | "siteShipment" | "siteCustomer">;

export type RegionProofMode = "on" | "log" | "off";

export function regionProofMode(env: NodeJS.ProcessEnv = process.env): RegionProofMode {
  const v = (env.SITE_REGION_PROOF ?? "").trim().toLowerCase();
  return v === "on" || v === "log" ? v : "off";
}

const PAID = ["CREDITED", "CHARGEBACK_WON"];
const DISPUTED = ["CHARGEBACK", "CHARGEBACK_LOST"];

/** The allowed state this account's cards were delivered to, or null when it has not proved one. */
export async function provenState(db: Db, customerId: string): Promise<string | null> {
  const customer = await db.siteCustomer.findUnique({ where: { id: customerId }, select: { frozenAt: true, closedAt: true, riskStatus: true } });
  if (!customer || customer.frozenAt || customer.closedAt || customer.riskStatus === "review") return null;
  const [paid, disputed, delivered] = await Promise.all([
    db.siteTopup.findFirst({ where: { customerId, status: { in: PAID }, cents: { gt: 0 } }, select: { id: true } }),
    db.siteTopup.findFirst({ where: { customerId, status: { in: DISPUTED } }, select: { id: true } }),
    // The newest delivery only: someone who has since moved is judged by where their cards go now.
    db.siteShipment.findFirst({
      where: { customerId, status: "DELIVERED", addressValidated: true, deliveredAt: { not: null } },
      orderBy: { deliveredAt: "desc" },
      select: { toAddress: true },
    }),
  ]);
  if (!paid || disputed || !delivered) return null;
  const to = (delivered.toAddress && typeof delivered.toAddress === "object" ? delivered.toAddress : {}) as { state?: unknown; country?: unknown };
  const state = String(to.state ?? "").trim().toUpperCase();
  if (String(to.country ?? "").trim().toUpperCase() !== "US" || !US_STATES.has(state)) return null;
  return (EXCLUDED_STATES as readonly string[]).includes(state) ? null : state;
}

/** For assertAllowedRegion's third argument. Undefined when the rule is off, so nothing extra runs. */
export function regionProofFor(db: Db, customerId: string, env: NodeJS.ProcessEnv = process.env): RegionProof | undefined {
  const mode = regionProofMode(env);
  if (mode === "off") return undefined;
  return async (ipState) => {
    let home: string | null = null;
    try {
      home = await provenState(db, customerId);
    } catch (e) {
      console.error("[region-proof] check failed, still refused", (e as Error).message);
      return false;
    }
    if (!home) return false;
    console.info(`[region-proof] ${mode === "on" ? "allowed" : "would allow"} ip_state=${ipState} delivered=${home} cust=${customerId}`);
    return mode === "on";
  };
}
