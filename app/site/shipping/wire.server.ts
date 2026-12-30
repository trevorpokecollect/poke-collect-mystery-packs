// Wiring for the site's shipping service. The lead registers the SiteCopy store and the wallet
// fee payer once at startup with registerSiteShipping(); routes call siteShippingDeps().

import { claimHolidayShip, holidayShipFor } from "../promos/holiday-ship.server";
import { welcomeShipFeeCopyIds } from "../promos/welcome-buyback.server";
import prisma from "../../db.server";
import { defaultGeoLookup } from "../region.server";
import { claimFreeShip, passFreeShip } from "../play/pass-perks.server";
import { claimLevelShip, levelShipCount } from "../rewards/level-rewards.server";
import { claimFirstShip, firstShipFree } from "../promos/first-ship.server";
import { claimMilestoneShip, milestoneShipReady } from "../promos/milestones.server";
import { mailerFromEnv } from "../email/mailer.server";
import { shipmentNotifier } from "../email/outbox.server";
import { fromAddressFromEnv, type ShippingDeps } from "./service.server";
import { shipHoldFor } from "./hold.server";
import { easypostFromEnv } from "./easypost.server";
import { shippoFromEnv, type ShippingProvider } from "./shippo.server";
import type { CopyStore, FeePayer } from "./types";
import { postagePaid, refundPostageFor } from "./pay-ship.server";
import { embeddedCheckout, siteStripe, siteStripeConfig, topupProvider } from "../payments/stripe-site.server";

let registered: { copies: CopyStore; fees: FeePayer } | null = null;

export function registerSiteShipping(parts: { copies: CopyStore; fees: FeePayer }) {
  registered = parts;
}

/** Pay to Ship needs live rates and Stripe's in-window card form. */
export function payShipReady(env: NodeJS.ProcessEnv = process.env) {
  return topupProvider(env) === "stripe" && embeddedCheckout(siteStripeConfig(env)) && labelProviderFromEnv(env) !== null;
}

/** Site routes are dark unless this service runs as the standalone site. */
export function siteEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.CARDBIT_SITE === "on";
}

export type LabelProviderName = "shippo" | "easypost";

/** CARDBIT_LABEL_PROVIDER picks who buys labels: "shippo" (default) or "easypost". */
export function labelProviderName(env: NodeJS.ProcessEnv = process.env): LabelProviderName {
  return (env.CARDBIT_LABEL_PROVIDER ?? "").trim().toLowerCase() === "easypost" ? "easypost" : "shippo";
}

export function labelProviderFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  which: LabelProviderName = labelProviderName(env),
): ShippingProvider | null {
  return which === "easypost" ? easypostFromEnv(env) : shippoFromEnv(env);
}

/**
 * `provider` forces one provider (each tracking webhook re-reads from the provider that sent it,
 * so labels bought before a switch keep tracking).
 */
export function siteShippingDeps(env: NodeJS.ProcessEnv = process.env, provider?: LabelProviderName): ShippingDeps {
  if (!registered) throw new Error("Site shipping isn't wired: call registerSiteShipping() at startup.");
  const mailer = mailerFromEnv(env);
  return {
    db: prisma,
    copies: registered.copies,
    fees: { ...registered.fees, verifyUsd: (paymentRef, cents, customerId) => postagePaid(prisma, paymentRef, cents, customerId) },
    provider: labelProviderFromEnv(env, provider ?? labelProviderName(env)),
    geo: defaultGeoLookup(env),
    notify: shipmentNotifier({ db: prisma, mailer, env }),
    from: fromAddressFromEnv(env),
    services: env.CARDBIT_SHIP_SERVICES ? env.CARDBIT_SHIP_SERVICES.split(",").map((s) => s.trim()) : undefined,
    passShip: { available: (customerId, now) => passFreeShip(prisma, customerId, now), claim: claimFreeShip },
    // Free First Shipment, then this month's Level Reward free shipment (Dec 30 2026; it ends with the month), then any
    // Free Shipment won from Collector Milestones (Dec 6 2026, never expires); same fee-only rule.
    firstShip: {
      available: async (customerId) => {
        const first = await firstShipFree(prisma, customerId, env);
        if (first?.status === "ready") return first;
        if ((await levelShipCount(prisma, customerId, env)) > 0) return { status: "ready", spentCents: first?.spentCents ?? 0, needCents: 0 };
        return (await milestoneShipReady(prisma, customerId, env)) ? { status: "ready", spentCents: first?.spentCents ?? 0, needCents: 0 } : first;
      },
      claim: async (tx, customerId, shipmentId, now) => (await claimFirstShip(tx, customerId, shipmentId, now)) || (await claimLevelShip(tx, customerId, shipmentId, now, env)) || claimMilestoneShip(tx, customerId, shipmentId, now),
    },
    // Free Shipping Day (Dec 10 2026): buyers only, one free ship request per customer per event.
    holidayShip: { available: (customer, now) => holidayShipFor(prisma, customer, now, { fresh: true }), claim: claimHolidayShip },
    // Welcome Pack cards of never-paid accounts ship for the regular fee (Dec 11 2026).
    welcomeFee: (customer, copyIds) => welcomeShipFeeCopyIds(prisma, customer, copyIds, env),
    refundPostage: async (shipmentId) => {
      const config = siteStripeConfig(env);
      if (!config) throw new Error("Stripe isn't set up.");
      return refundPostageFor({ db: prisma }, siteStripe(config), shipmentId);
    },
    hold: (input, now) => shipHoldFor(prisma, input, now),
  };
}
