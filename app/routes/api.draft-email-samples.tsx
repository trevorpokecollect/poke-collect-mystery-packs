// DRAFT SITE ONLY (never merge to cardbit-site): POST /api/draft-email-samples?key=<DRAFT_EMAIL_SAMPLES_KEY>&to=<addr>
// renders sample copies of every site email kind and sends them through the real Resend mailer, so Gmail on a phone
// shows exactly what customers get. 404 unless CARDBIT_DRAFT_SITE=on; DraftMailer still limits recipients to
// CARDBIT_DRAFT_MAIL_ONLY. Images and links point at live cardbit.com.
import { mailerFromEnv } from "../site/email/mailer.server";
import { GMAIL_STYLE, renderEmail, type EmailData, type EmailKind } from "../site/email/templates";

// The style block site emails sent before the fix (control copy for side-by-side checks): ?old=1
const OLD_STYLE = `<style>
@import url('https://fonts.googleapis.com/css2?family=Outfit:wght@800&family=Atkinson+Hyperlegible+Next:wght@400;700&display=swap');
html,body{margin:0!important;padding:0!important;background:#0b1114}
table{border-spacing:0;border-collapse:separate;mso-table-lspace:0pt;mso-table-rspace:0pt}
img{border:0;outline:none;display:block;height:auto}
a{color:#f6faf9}
u + .body .gs{background:#000;mix-blend-mode:screen}
u + .body .gd{background:#000;mix-blend-mode:difference}
@media(max-width:520px){.pad{padding-left:20px!important;padding-right:20px!important}.h1{font-size:32px!important;line-height:36px!important}.h2{font-size:22px!important;line-height:27px!important}.stack{display:block!important;width:100%!important;box-sizing:border-box}.stack-gap{display:block!important;height:10px!important;width:100%!important}.btn,.btn a{display:block!important;text-align:center!important}}
</style>`;

const U = "https://cdn.klaviyomail.com/company/VxYnct/images/1c2dccc4-3cd3-46eb-8cd1-3058dcd521d9.jpeg";
const P = "https://cdn.klaviyomail.com/company/VxYnct/images/6b38def7-724d-4a06-a521-b36d28337922.jpeg";
const Z = "https://cdn.klaviyomail.com/company/VxYnct/images/c7f53a05-cc11-472c-a81b-af3bec381d8d.jpeg";
const B = "https://cardbit.com";
const addr = { name: "Sample Collector", street1: "1 Main St", city: "Austin", state: "TX", zip: "78701" };

const samples: { [K in EmailKind]: EmailData[K] } = {
  signin_code: { code: "482913", minutes: 10, email: "sample@example.com" },
  topup_receipt: { orderId: "ord_sample", paidCents: 10000, bits: 10000, bonusBits: 500, balanceBits: 12500, paymentLabel: "Visa •4242" },
  pack_receipt: { orderId: "ord_sample2", lines: [{ name: "Booster Pack", quantity: 2, bits: 2598 }], totalBits: 2598, balanceBits: 9902 },
  pack_opened: { packName: "Gold Pack", cards: [{ title: "Pikachu ex 276/217", image: P, offerBits: 4800 }, { title: "Umbreon ex 161/131", image: U }] },
  giveaway_won: { day: "2026-12-14", kind: "card", title: "Umbreon ex 161/131", image: U, bits: 9000 },
  buyback_confirmation: { cards: [{ title: "Zekrom ex 166/086", bits: 1200 }], totalBits: 1200, balanceBits: 2400 },
  shipment_created: { shipmentId: "shp_sample", cards: ["Pikachu ex 276/217", "Umbreon ex 161/131"], feeKind: "CARDBITS", processBy: "2026-12-16T00:00:00Z", address: addr },
  shipment_shipped: { shipmentId: "shp_sample", cards: ["Pikachu ex 276/217"], carrier: "usps", trackingNumber: "9400100000000000000000", trackingUrl: "https://tools.usps.com/" },
  shipment_delivered: { shipmentId: "shp_sample", cardCount: 2, trackingUrl: null },
  plan_payment: { paymentId: "pay_sample", first: true, tierName: "Pro", paidCents: 4999, bits: 4999, bonusBits: 151, balanceBits: 5150, renewsAt: "2027-01-14T18:00:00Z" },
  plan_canceled: { tierName: "Pro", perksUntil: "2027-01-14T18:00:00Z", byBreak: false },
  want_restock: {
    cards: [
      { title: "Pikachu ex 276/217 · Holofoil (ME: Ascended Heroes)", href: `${B}/chase`, where: "In the Card Shop", image: P },
      { title: "Umbreon ex 161/131", href: `${B}/chase`, where: "In the Gold Pack pack pool", image: U },
      { title: "Zekrom ex 166/086", href: `${B}/chase`, where: "In the Card Shop", image: Z },
    ],
  },
  welcome_expiring: { cards: ["Pikachu ex 276/217", "Zekrom ex 166/086"], images: [P, Z], deadline: "Sunday, January 4 at 11:00 AM CT", days: 30 },
  referral_paid: { bits: 500, friend: false, balanceBits: 1700 },
  leaderboard_prize: { week: "2026-12-07", label: "Dec 7-13", rank: 1, bits: 5000, balanceBits: 6700 },
  gift_card: { code: "GIFT-SAMP-LEXX-JK23", bits: 5000, fromName: "Sam", recipientName: "Ash", message: "Happy holidays & good pulls!", design: "winter" },
  gift_receipt: { orderId: "top_sample", paidCents: 5000, paymentLabel: "Paid Securely Through Stripe", bits: 5000, recipientEmail: "ash@example.com", deliverOn: "Fri, December 25, 2026", held: false, maskedCode: "GIFT-••••-••••-JK23" },
  vault_export: { cards: 3, slabs: 1, noId: 0, filename: "cardbit-vault.csv", csv: "a,b\n1,2" },
  trade_want: { cards: [{ title: "Umbreon ex 161/131", by: "ashk", image: U }, { title: "Pikachu ex 276/217", by: "misty", image: P }] },
  pack_gift: { fromName: "Sam", recipientName: "Ash", packName: "Gold Pack", slug: "gold", message: "Happy holidays & good pulls!", link: `${B}/gift/SAMPLELINKNOTREAL`, days: 30 },
};

export async function action({ request }: { request: Request }) {
  const env = process.env;
  const url = new URL(request.url);
  if (env.CARDBIT_DRAFT_SITE !== "on" || !env.DRAFT_EMAIL_SAMPLES_KEY || url.searchParams.get("key") !== env.DRAFT_EMAIL_SAMPLES_KEY) return new Response("Not found", { status: 404 });
  const to = url.searchParams.get("to") ?? "";
  const only = (url.searchParams.get("kinds") ?? "").split(",").filter(Boolean);
  const tag = url.searchParams.get("tag") ?? "TEST";
  const mailer = mailerFromEnv(env);
  const out: Record<string, string> = {};
  for (const kind of Object.keys(samples) as EmailKind[]) {
    if (only.length && !only.includes(kind)) continue;
    const site = url.searchParams.get("base") || B; // ?base=<this draft URL> to show pictures not yet on cardbit.com
    const r = renderEmail(kind, samples[kind] as never, { ...env, CARDBIT_SITE_URL: site, SITE_ORIGIN: site });
    const html = url.searchParams.get("old") === "1" ? r.html.replace(GMAIL_STYLE, OLD_STYLE).replace(/<link href="https:\/\/fonts[^>]*>\n?/, "") : r.html;
    try {
      const res = await mailer.send({ to, subject: `[${tag}] ${r.subject}`, html, text: r.text, attachments: r.attachments, idempotencyKey: `draft-sample:${tag}:${kind}:${to}`, tags: { kind } });
      out[kind] = res.id ?? "skipped";
    } catch (e) {
      out[kind] = `error: ${(e as Error).message}`;
    }
    await new Promise((r2) => setTimeout(r2, 600));
  }
  return new Response(JSON.stringify(out, null, 1), { headers: { "Content-Type": "application/json" } });
}

export const loader = () => new Response("Not found", { status: 404 });
