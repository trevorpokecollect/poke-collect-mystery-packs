import type { SiteTopup } from "@prisma/client";
import { taxLabel } from "./sales-tax.server";
import db from "../../db.server";
import { mailerFromEnv } from "../email/mailer.server";
import { sendEmail } from "../email/outbox.server";

/** Customer-facing processor label for receipts. */
export function paymentLabelFor(provider: string | null | undefined) {
  return provider === "coinflow" ? "Paid Through Coinflow" : "Paid Securely Through Stripe";
}

/** Sends the topup_receipt email once per top-up. */
export function topupReceiptSender(env: NodeJS.ProcessEnv = process.env) {
  return async (t: SiteTopup, balance: number, email: string) => {
    await sendEmail(
      { db, mailer: mailerFromEnv(env), env },
      "topup_receipt",
      email,
      { orderId: t.id, paidCents: t.cents, bits: t.baseBits, bonusBits: t.bonusBits, balanceBits: balance, paymentLabel: paymentLabelFor(t.provider), ...(t.taxCents ? { taxCents: t.taxCents, taxLabel: taxLabel(t.taxState || t.billingState) } : {}) },
      t.id,
    );
  };
}
