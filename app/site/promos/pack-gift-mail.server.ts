// Gift Packs (Dec 12 2026): emails the private open link to the friend. Sent straight through the mailer and never
// stored in the outbox, because the link opens the pack.
import type { SitePackGift } from "@prisma/client";
import { mailerFromEnv } from "../email/mailer.server";
import { renderEmail } from "../email/templates";
import { packName, packSlug } from "../seo-content.server";
import { GIFT_PACK_DAYS, type PackGiftMailer } from "./pack-gifts.server";

/** "Mystery Edition Pack", "Booster Mystery Box", "Slab Pack": the live shelf name, with "Pack" when it has no noun. */
export const giftPackName = (packId: string, title: string) => {
  const name = packName({ id: packId, title });
  return /pack|box/i.test(name) ? name : `${name} Pack`;
};

export function packGiftMailer(env: NodeJS.ProcessEnv = process.env): PackGiftMailer {
  const mailer = mailerFromEnv(env);
  return async (g: SitePackGift, packTitle: string, link: string) => {
    const r = renderEmail("pack_gift", { fromName: g.fromName, recipientName: g.recipientName, packName: giftPackName(g.packId, packTitle), slug: packSlug(g.packId), message: g.message, link, days: GIFT_PACK_DAYS }, env);
    await mailer.send({
      to: g.recipientEmail!,
      subject: r.subject,
      html: r.html,
      text: r.text,
      idempotencyKey: `pack_gift:${g.id}:${g.sendAttempts}`,
      tags: { kind: "pack_gift" },
    });
  };
}
