import type { SiteGiftCard, SiteTopup } from "@prisma/client";
import { taxLabel } from "./sales-tax.server";
import db from "../../db.server";
import { mailerFromEnv } from "../email/mailer.server";
import { sendEmail } from "../email/outbox.server";
import { renderEmail } from "../email/templates";
import { topupBonuses } from "./topup-credit.server";
import { deliverGiftCard, fmtDay, maskCode, type GiftMailer } from "../promos/gift-cards.server";

/** Customer-facing processor label for receipts. */
export function paymentLabelFor(provider: string | null | undefined) {
  return provider === "coinflow" ? "Paid Through Coinflow" : "Paid Securely Through Stripe";
}

/** Emails a gift card (with its code) to the recipient. Sent straight through the mailer, never stored in the outbox. */
export function giftCardMailer(env: NodeJS.ProcessEnv = process.env): GiftMailer {
  const mailer = mailerFromEnv(env);
  return async (g: SiteGiftCard) => {
    const r = renderEmail("gift_card", { code: g.code, bits: g.bits, fromName: g.fromName, recipientName: g.recipientName, message: g.message, design: g.design }, env);
    await mailer.send({
      to: g.recipientEmail,
      subject: r.subject,
      html: r.html,
      text: r.text,
      // A new key after each change (staff resend, new email, failed try) so the provider doesn't swallow it.
      idempotencyKey: `gift_card:${g.id}:${g.updatedAt.getTime()}`,
      tags: { kind: "gift_card" },
    });
  };
}

/** Sends the topup_receipt email once per top-up. A gift card payment gets the gift receipt instead, and the card
 *  itself is emailed to the recipient right away unless it's scheduled or held for review. */
export function topupReceiptSender(env: NodeJS.ProcessEnv = process.env) {
  return async (t: SiteTopup, balance: number, email: string) => {
    const tax = t.taxCents ? { taxCents: t.taxCents, taxLabel: taxLabel(t.taxState || t.billingState) } : {};
    if (t.kind === "GIFT") {
      const g = await db.siteGiftCard.findUnique({ where: { topupId: t.id } });
      if (!g) return;
      await sendEmail(
        { db, mailer: mailerFromEnv(env), env },
        "gift_receipt",
        email,
        {
          orderId: t.id,
          paidCents: t.cents,
          ...tax,
          paymentLabel: paymentLabelFor(t.provider),
          bits: g.bits,
          recipientEmail: g.recipientEmail,
          deliverOn: g.deliverAt && g.deliverAt > new Date() ? fmtDay(g.deliverAt) : null,
          held: g.status === "HELD",
          maskedCode: maskCode(g.code),
        },
        t.id,
      );
      await deliverGiftCard(db, g.id, giftCardMailer(env));
      return;
    }
    const { bonusBits, extras } = await topupBonuses(db, t).catch(() => ({ bonusBits: t.bonusBits, extras: [] }));
    await sendEmail(
      { db, mailer: mailerFromEnv(env), env },
      "topup_receipt",
      email,
      // Bonuses paid as their own rows (First Top-Up Bonus, Invited Friend Bonus, Top-Up Boost) get their own lines (Dec 18 2026).
      { orderId: t.id, paidCents: t.cents, bits: t.baseBits, bonusBits, extras: extras.map(({ label, bits }) => ({ label, bits })), balanceBits: balance, paymentLabel: paymentLabelFor(t.provider), ...tax },
      t.id,
    );
  };
}
