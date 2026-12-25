// Cardbit transactional email templates. Table layout + inline styles for mail clients.
// Copy rules: "Cardbits" in customer copy, Title Case headings and buttons, no retail values.

import { bits, esc, siteUrl, usd } from "../brand/html";

// Site-matched dark palette, same as the restyled Klaviyo emails (near-black teal, Latch cyan, apricot).
// Keys mirror the site BRAND object so the templates below read the same.
const BRAND = {
  bg: "#0b1114",
  panel: "#161e21",
  chip: "#101619",
  cobalt: "#00e6e1", // accent + button (cyan)
  onAccent: "#062022",
  apricot: "#FFB65C",
  navy: "#f6faf9", // headings / strong text
  ink: "#d4e0df", // body text
  muted: "#8fa0a2",
  label: "#b6c4c5",
  line: "#2c3a3d",
  ivory: "#101619", // inset boxes (sign-in code)
  kicker: "#0f2a2b", // kicker chip background
  heading: "'Outfit','Trebuchet MS',Arial,sans-serif",
  body: "'Atkinson Hyperlegible Next','Atkinson Hyperlegible',Verdana,Arial,sans-serif",
};
import { PLAN } from "../play/plan-brand";
import { leftLineup } from "../core/lineup";
import { trustpilotConfig } from "../engage/review-ask.server";
import BUTTON_ART from "./button-art.json";

export type EmailCard = { title: string; image?: string | null; offerBits?: number | null };
export type EmailAddress = { name: string; street1: string; street2?: string; city: string; state: string; zip: string };

export type EmailData = {
  signin_code: { code: string; minutes: number; email?: string; returnTo?: string };
  topup_receipt: {
    orderId: string;
    paidCents: number;
    bits: number;
    bonusBits: number;
    /** Bonuses paid with the top-up as their own ledger rows (First Top-Up Bonus, Top-Up Boost...), Dec 18 2026. */
    extras?: { label: string; bits: number }[];
    balanceBits: number;
    paymentLabel: string;
    /** Sales tax paid on top of paidCents (taxed states only), e.g. "Alabama Sales Tax". */
    taxCents?: number;
    taxLabel?: string;
  };
  pack_receipt: {
    orderId: string;
    lines: { name: string; quantity: number; bits: number }[];
    totalBits: number;
    balanceBits: number;
  };
  pack_opened: { packName: string; cards: EmailCard[] };
  buyback_confirmation: { cards: { title: string; bits: number }[]; totalBits: number; balanceBits: number };
  shipment_created: {
    shipmentId: string;
    cards: string[];
    feeKind: "FREE" | "CARDBITS" | "USD";
    /** USD: the postage paid by card. */
    feeCents?: number;
    processBy: string;
    address: EmailAddress;
  };
  shipment_shipped: {
    shipmentId: string;
    cards: string[];
    carrier: string;
    trackingNumber: string;
    trackingUrl: string | null;
  };
  /** review: false = no Trustpilot box here, because the review email asks a few days later (review-followup.server.ts). */
  shipment_delivered: { shipmentId: string; cardCount: number; trackingUrl: string | null; review?: boolean };
  /** The one Trustpilot ask for a delivered package, sent days later (Dec 25 2026, engage/review-followup.server.ts). */
  review_request: { shipmentId: string };
  /** Monthly plan: first payment (first=true) or a renewal. Doubles as the auto-renewal acknowledgment. */
  plan_payment: {
    paymentId: string;
    first: boolean;
    tierName: string;
    paidCents: number;
    bits: number;
    bonusBits: number;
    balanceBits: number;
    renewsAt: string;
    paymentLabel?: string;
  };
  plan_canceled: { tierName: string; perksUntil: string | null; byBreak: boolean };
  /** F2: a Want List card is back in a pack pool or the Card Shop. */
  want_restock: { cards: { title: string; href: string; where: string; image?: string | null }[] };
  /** Dec 13 2026: Want List cards a collector just opened to trades (Trade Market). No values. */
  trade_want: { cards: { title: string; by: string; image?: string | null }[] };
  /** Welcome Pack cards still held while the account is idle: sold back automatically on `deadline` unless the member signs in. */
  /** images: same order as cards (the customer's own card pictures, shown big at the top). */
  welcome_expiring: { cards: string[]; deadline: string; days: number; images?: (string | null)[] };
  /** Daily Giveaway win (Dec 8 2026 rotating prizes): a card in the Vault, or Cardbits credited. */
  giveaway_won: { day: string; kind: "card" | "bits"; title: string; image?: string | null; bits?: number | null; substitute?: boolean; mega?: boolean };
  /** Weekly Leaderboard prize credited automatically when the Week closes (Dec 14 2026). week = its Monday. */
  leaderboard_prize: { week: string; label: string; rank: number; bits: number; balanceBits: number };
  /** F6: referral reward paid (both sides). */
  referral_paid: { bits: number; friend: boolean; balanceBits: number };
  /** Gift card to its recipient. Holds the code, so it's never stored in the outbox (sent by gift delivery). */
  gift_card: { code: string; bits: number; fromName: string; recipientName: string | null; message: string | null; design: string };
  /** Gift Pack (Dec 12 2026) to the friend. Holds the private open link, so it's sent directly, never stored. */
  pack_gift: { fromName: string; recipientName: string | null; packName: string; slug: string; message: string | null; link: string; days: number };
  /** My Vault file for Collectr (Dec 12 2026): the TCGplayer-format CSV as an attachment, to forward to Collectr. */
  /** shipment: the parcel name when the file lists one shipment's cards instead of My Vault (Dec 15 2026). */
  /** Staff-only money alert (Dec 16 2026, money-watch.server.ts). */
  money_alert: { lines: { level: "critical" | "warning"; text: string }[]; checkedAt: string };
  /** Staff: no card fits tonight's Grail Escape (Trevor, Dec 20 2026: skip rather than run a weak card). */
  grail_escape_alert: { day: string; startsAt: string; packs: { title: string; minBits: number; capBits: number; topChaseBits: number }[] };
  vault_export: { cards: number; slabs: number; noId: number; filename: string; csv: string; shipment?: string | null };
  /** Gift card receipt to the buyer (no code: the card goes to the recipient). */
  gift_receipt: {
    orderId: string;
    paidCents: number;
    taxCents?: number;
    taxLabel?: string;
    paymentLabel: string;
    bits: number;
    recipientEmail: string;
    deliverOn: string | null;
    held: boolean;
    maskedCode: string;
  };
};

export type EmailKind = keyof EmailData;

export type MailAttachment = { filename: string; content: string; contentType?: string };
export type Rendered = { subject: string; preheader: string; html: string; text: string; attachments?: MailAttachment[] };

// ---------- layout ----------
// Same structure as the restyled Klaviyo emails: logo row, hero panel (art, kicker chip, heading,
// intro, buttons), optional extra panels, then the "Find Cardbit Online" footer. Every image lives on
// cardbit.com/site/assets/email/ (built by design/site-email/make-assets.py from the site's own art).

/** img = a baked button picture on cardbit.com/site/assets/email/ (newsletter style, Dec 5 2026): Gmail on iPhone
 * re-colors live buttons, a picture keeps its look. w/h are the CSS size. */
type Cta = { label: string; href: string; img?: { file: string; w: number; h: number } };
/** bakedTitle: the title and sub are drawn into the body picture (Gmail on iPhone darkens live text). */
type Panel = { title: string; sub?: string; body?: string; cta?: Cta; base?: string; bakedTitle?: boolean };
type Layout = {
  base: string;
  preheader: string;
  /** Plain-text heading (also the <title>). */
  heading: string;
  /** Heading and intro are drawn into the hero picture (Gmail on iPhone darkens live text); skip the live copies. */
  bakedHeading?: boolean;
  /** Optional HTML heading, e.g. with an accent span. Defaults to the escaped heading. */
  headingHtml?: string;
  kicker?: string;
  hero?: { src: string; alt: string; href?: string };
  /** The customer's own cards shown big at the top instead of a stock hero image. */
  showcase?: { image: string; title: string; href: string }[];
  intro: string;
  body?: string;
  /** Trustpilot review block inside the main card (delivered email). Same ask for everyone. */
  review?: { title: string; sub: string; href: string; cta: string; caption: string };
  cta?: Cta;
  cta2?: Cta;
  panels?: Panel[];
  footnote?: string;
  /** Leave out the Whatnot invite (the delivery email asks for a review, so no promos near it). */
  noPromo?: boolean;
};

const H = BRAND.heading;
const B = BRAND.body;
const SOCIAL = {
  instagram: "https://www.instagram.com/cardbitshop",
  facebook: "https://www.facebook.com/cardbitshop",
  discord: "https://discord.gg/F9Z6jbgj4Y",
  whatnot: "https://www.whatnot.com/invite/pokecollectcards",
};
const ADDRESS = "181 Hughes Road, Suite 5, Madison, AL 35758";
const img = (base: string, file: string) => `${base}/site/assets/email/${file}`;
/** Accent a phrase inside a heading (cyan, like the Klaviyo emails). */
// Dec 8 2026: live headings stay plain white. Gmail on iPhone dark mode turned cyan live text pink (sign-in code
// screenshot), so accent no longer colors anything. Colored words only appear inside baked pictures.
const accent = (t: string) => esc(t);

/** Baked button art from design/site-email/make-buttons.py: primary = solid cyan, secondary = outlined. */
const ART = BUTTON_ART as Record<string, { slug: string; w: number; h: number }>;
export const hasButtonArt = (label: string) => !!ART[label];
function withArt(c: Cta | undefined, solid: boolean): Cta | undefined {
  if (!c || c.img) return c;
  const a = ART[c.label];
  return a ? { ...c, img: { file: `cb-${solid ? "b" : "o"}-${a.slug}.png`, w: a.w, h: a.h } } : c;
}

const imgBtn = (base: string, c: Cta) =>
  `<a href="${esc(c.href)}" style="text-decoration:none"><img src="${img(base, c.img!.file)}" width="${c.img!.w}" height="${c.img!.h}" alt="${esc(c.label)}" style="width:${c.img!.w >= 400 ? "100%" : `${c.img!.w}px`};max-width:${c.img!.w}px;height:auto;border-radius:14px;color:${BRAND.navy};font-family:${H};font-weight:800;font-size:16px"></a>`;

function buttons(primaryIn?: Cta, secondaryIn?: Cta, pad = "18px 32px 28px", base = "") {
  const primary = withArt(primaryIn, true);
  const secondary = withArt(secondaryIn, false);
  if (!primary && !secondary) return "";
  if ((primary?.img || !primary) && (secondary?.img || !secondary)) {
    const cells = [primary, secondary].filter((c): c is Cta => !!c).map((c) => `<td class="stack" style="padding:0 10px 10px 0">${imgBtn(base, c)}</td>`).join("");
    return `<tr><td class="pad" style="padding:${pad}"><table role="presentation" cellpadding="0" cellspacing="0" width="${primary?.img && primary.img.w >= 400 ? "100%" : ""}"><tr>${cells}</tr></table></td></tr>`;
  }
  const p = primary
    ? `<td class="btn btn-p stack" style="border-radius:14px;border:2px solid ${BRAND.navy}"><a href="${esc(primary.href)}" style="display:inline-block;padding:14px 23px;font-family:${H};font-weight:800;font-size:16px;color:${BRAND.navy};text-decoration:none;border-radius:14px">${g(esc(primary.label))}</a></td>`
    : "";
  const gap = primary && secondary ? `<td class="stack-gap" style="width:10px;font-size:0">&nbsp;</td>` : "";
  const s = secondary
    ? `<td class="btn stack" style="border-radius:14px;border:1px solid ${BRAND.line}"><a href="${esc(secondary.href)}" style="display:inline-block;padding:14px 22px;font-family:${H};font-weight:800;font-size:15px;color:${BRAND.navy};text-decoration:none;border-radius:14px">${g(esc(secondary.label))}</a></td>`
    : "";
  return `<tr><td class="pad" style="padding:${pad}"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${p}${gap}${s}</tr></table></td></tr>`;
}

const spacer = `<tr><td style="height:16px;font-size:0;line-height:0">&nbsp;</td></tr>`;

function panel(p: Panel) {
  return `${spacer}<tr><td style="background:${BRAND.panel};border:1px solid ${BRAND.line};border-radius:22px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${p.bakedTitle ? `<tr><td style="height:16px;font-size:0;line-height:0">&nbsp;</td></tr>` : `<tr><td class="pad" style="padding:26px 32px 0"><h2 class="h2" style="margin:0 0 6px;font-family:${H};font-weight:800;font-size:24px;line-height:29px;color:${BRAND.navy}">${esc(p.title)}</h2></td></tr>`}
${p.sub && !p.bakedTitle ? `<tr><td class="pad" style="padding:0 32px 6px"><p style="margin:0;font-family:${B};font-size:15px;line-height:23px;color:${BRAND.label}">${p.sub}</p></td></tr>` : ""}
${p.body ? `<tr><td class="pad" style="padding:10px 32px ${p.cta ? "0" : "26px"};font-family:${B};font-size:15px;line-height:23px;color:${BRAND.ink}">${p.body}</td></tr>` : ""}
${p.cta ? buttons(undefined, p.cta, undefined, p.base) : ""}
</table></td></tr>`;
}

// Footer text is a neutral mid gray: Gmail on iPhone inverts live text colors, and mid gray reads about the same
// either way (light grays came out near-black on the dark page, Dec 5 2026 phone test).
const FOOT = "#8c8c8c";
function footer(base: string, footnote?: string, noPromo = false) {
  const icon = (href: string, file: string, alt: string) =>
    `<td style="padding:0 7px"><a href="${href}"><img src="${img(base, file)}" width="36" height="36" alt="${alt}" style="width:36px;height:36px"></a></td>`;
  const link = (href: string, label: string) => `<a href="${href}" style="color:${FOOT};text-decoration:underline">${label}</a>`;
  return `<tr><td class="pad" align="center" style="padding:30px 28px 0">
<div style="font-family:${H};font-weight:800;font-size:15px;color:${FOOT};margin-bottom:12px">Find Cardbit Online</div>
<table role="presentation" cellpadding="0" cellspacing="0"><tr>${icon(SOCIAL.instagram, "cb-icon-instagram-badge.png", "Instagram")}${icon(SOCIAL.facebook, "cb-icon-facebook-badge.png", "Facebook")}${icon(SOCIAL.discord, "cb-icon-discord-badge.png", "Discord")}</tr></table>
${noPromo ? "" : `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:20px"><tr><td style="background:${BRAND.chip};border:1px solid ${BRAND.line};border-radius:14px;padding:11px 16px"><a href="${SOCIAL.whatnot}" style="text-decoration:none;font-family:${B};font-size:14px;color:${BRAND.ink}"><img src="${img(base, "cb-icon-whatnot.png")}" width="22" height="22" alt="" style="display:inline-block;width:22px;height:22px;vertical-align:middle;border-radius:6px;margin-right:8px">${g(`New To Whatnot? <b style="font-family:${H};color:${BRAND.navy}">Get $25 Credit on Whatnot</b>`)}</a></td></tr></table>
<p style="margin:8px 0 0;font-family:${B};font-size:11px;line-height:16px;color:${FOOT}">For eligible new Whatnot accounts. Poke-Collect may earn a reward when you use this invite.</p>`}
<p style="margin:20px 0 0;font-family:${B};font-size:13px;line-height:20px;color:${FOOT}">${link(`${base}/vault`, "My Vault")} &middot; ${link(`${base}/help`, "How It Works")} &middot; ${link(`${base}/pass`, "Pack Pass")} &middot; ${link(`${base}/policies`, "Policies")}</p>
<p style="margin:16px 0 0;font-family:${B};font-size:12px;line-height:19px;color:${FOOT}">${footnote ? `${footnote}<br><br>` : ""}Cardbit LLC &middot; ${ADDRESS}<br>Questions? Reply to this email or write to <a href="mailto:support@cardbit.com" style="color:${FOOT}">support@cardbit.com</a>.</p>
</td></tr>`;
}

// Gmail on iPhone in dark mode re-colors dark emails (light page, erased button labels, invisible white logo).
// Fix (Dec 5 2026, same method as the approved Klaviyo win-back email): every dark background also gets a
// background-image gradient (Gmail leaves images alone), every text run sits in <span class="gs"><span class="gd">
// whose screen/difference blend undoes Gmail's inversion (only Gmail matches `u + .body`), and the logo and social
// icons are baked onto their own dark badges. gmailSafe() applies the first two to the finished HTML.
// The blend only restores neutral colors (dark text on a live cyan button vanished: win-back test Dec 5), so emails
// moving to the newsletter standard (Dec 5 2026) use baked button pictures (imgBtn). Keep this style block exactly like
// the approved newsletter's: Gmail drops the WHOLE block on a selector it doesn't support (e.g. a universal "*").
const g = (html: string) => `<span class="gs"><span class="gd">${html}</span></span>`;
const LEAF =
  /(<(a|h1|h2|p|div|td|span|b)\b[^>]*>)((?:(?!<\/?(?:h1|h2|p|div|td|table|tr|img|span class="gs")\b|<span class="gs"|<span[^>]*display:inline-block)[\s\S])*?)(<\/\2>)/g;
export function gmailSafe(html: string) {
  const [head, ...rest] = html.split("<body");
  let body = "<body" + rest.join("<body");
  body = body.replace(/background:(#[0-9a-fA-F]{3,6})(?=[;"])/g, "background-color:$1;background-image:linear-gradient($1,$1)");
  body = body.replace(LEAF, (m, open: string, _tag: string, inner: string, close: string) =>
    !inner.trim() || inner.trim() === "&nbsp;" || /display:none|class="g[sd]"/.test(open) ? m : `${open}${g(inner)}${close}`,
  );
  return head + quoteSafe(wrapLoose(body));
}

/**
 * A reply or forward drops our <style> block and every class name and keeps only the inline styles (raw reply checked
 * Dec 24 2026); the Gmail app also drops them for mailboxes that aren't Gmail. The gs/gd blend is gone there, so on a
 * dark-mode iPhone inline white came out as #202124 on the dark panel (Trevor's Dec 24 2026 screenshot of a customer's
 * reply). So every inline text color is FOOT, the gray that stays readable inverted or not (4.5 to 1 or better both
 * ways), and the bright color comes from a class on a span right around the words. No style block = gray, never dark.
 * Templates keep writing BRAND colors inline; this moves them. A new live text color must be added to TEXT_CLASS.
 */
const TEXT_CLASS: Record<string, string> = {
  "#ffffff": "tx",
  [BRAND.navy]: "tn",
  [BRAND.ink]: "ti",
  [BRAND.label]: "tl",
  [BRAND.muted]: "tm",
};
const INLINE_COLOR = /(?<![-\w])color:\s*(#[0-9a-fA-F]{3,6})/;
function quoteSafe(body: string) {
  const bright = walk(body, (text, at) => {
    const cls = at.hidden || !at.color ? undefined : TEXT_CLASS[at.color];
    return cls ? `<span class="${cls}">${text}</span>` : text;
  });
  return bright.replace(new RegExp(INLINE_COLOR.source, "g"), (m, c: string) => (TEXT_CLASS[c.toLowerCase()] ? `color:${FOOT}` : m));
}

/**
 * Catch-all after LEAF: any visible text run still outside a gs/gd pair (text next to a nested block, like a gift
 * message with the sender's name in its own div) gets its own pair. Without it Gmail dark mode turned that text
 * near-black (Trevor's Dec 14 2026 screenshots: gift message, Vault steps). unwrappedText() is the test's check.
 */
const VOID = new Set(["img", "br", "meta", "link", "hr", "input", "wbr", "col", "source"]);
/** Where a text run sits: inside a gs/gd pair, inside something hidden, and the inline color it inherits. */
type TextAt = { blend: boolean; hidden: boolean; color?: string };
function walk(body: string, onText: (text: string, at: TextAt) => string) {
  const stack: ({ tag: string } & TextAt)[] = [];
  let out = "";
  let i = 0;
  while (i < body.length) {
    const lt = body.indexOf("<", i);
    const end = lt === -1 ? body.length : lt;
    if (end > i) {
      const text = body.slice(i, end);
      const at = stack.at(-1) ?? { blend: false, hidden: false };
      out += text.replace(/&nbsp;|\s/g, "") ? onText(text, at) : text;
    }
    if (lt === -1) break;
    const gt = body.indexOf(">", lt);
    const tag = body.slice(lt, gt + 1);
    out += tag;
    i = gt + 1;
    const m = /^<(\/?)([a-zA-Z0-9]+)/.exec(tag);
    if (!m || tag.startsWith("<!")) continue;
    const name = m[2].toLowerCase();
    if (m[1]) {
      const at = stack.map((f) => f.tag).lastIndexOf(name);
      if (at >= 0) stack.length = at;
    } else if (!VOID.has(name) && !tag.endsWith("/>")) {
      const up = stack.at(-1);
      stack.push({
        tag: name,
        blend: !!up?.blend || /class="g[sd]"/.test(tag),
        hidden: !!up?.hidden || name === "style" || name === "title" || name === "script" || /display:none/.test(tag),
        color: INLINE_COLOR.exec(tag)?.[1].toLowerCase() ?? up?.color,
      });
    }
  }
  return out;
}
const wrapLoose = (body: string) => walk(body, (text, at) => (at.blend || at.hidden ? text : g(text)));
/** Visible text runs that Gmail dark mode would darken (no gs/gd pair around them). Empty = safe. */
export function unwrappedText(html: string) {
  const found: string[] = [];
  walk(html.slice(html.indexOf("<body")), (text, at) => {
    if (!at.blend && !at.hidden) found.push(text.trim());
    return text;
  });
  return found;
}
/** Inline colors of the visible text: what is left when a reply drops the style block. Only FOOT is safe. */
export function inlineTextColors(html: string) {
  const found = new Set<string>();
  walk(html.slice(html.indexOf("<body")), (text, at) => {
    if (!at.hidden) found.add(at.color ?? `none: ${text.trim()}`);
    return text;
  });
  return [...found];
}

// Up to five real card pictures in a row on the teal glow, sized so they fit a phone.
function showcase(cards: { image: string; title: string; href: string }[]) {
  const list = cards.slice(0, 5);
  const n = list.length;
  const max = n === 1 ? 210 : n === 2 ? 170 : n === 3 ? 150 : 104;
  const cells = list
    .map(
      (c) =>
        `<td width="${Math.floor(100 / n)}%" align="center" valign="bottom" style="padding:0 5px"><a href="${esc(c.href)}"><img src="${esc(c.image)}" width="${max}" alt="${esc(c.title)}" style="width:100%;max-width:${max}px;border-radius:${n > 3 ? 6 : 9}px;box-shadow:0 10px 24px rgba(0,0,0,.55)"></a></td>`,
    )
    .join("");
  return `<tr><td align="center" bgcolor="#0d3b3d" style="border-radius:22px 22px 0 0;padding:34px 22px 30px;background:#0d3b3d;background-image:radial-gradient(70% 90% at 50% 60%,#0f5a5c 0%,#0b2a2c 55%,#0b1114 100%)"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:${n === 1 ? 260 : 556}px"><tr>${cells}</tr></table></td></tr>`;
}

/**
 * Trustpilot review block: the official Trustpilot logo (white, brand-assets 4.1.0, unaltered, baked on the block
 * color) and five official empty (0-star) Trustpilot star squares as one link to the review page. Empty stars on
 * purpose: a filled 5-star image would read as our rating (Trustpilot's brand rules ban static star-rating images
 * and require any rating shown to be accurate). Every star goes to the same page; the customer picks the rating there.
 */
function reviewBlock(base: string, r: NonNullable<Layout["review"]>) {
  // Title, copy, logo, stars and caption are all one picture (Gmail on iPhone darkens live text); alt carries the words.
  return `<tr><td class="pad" style="padding:22px 32px 0"><a href="${esc(r.href)}" style="text-decoration:none"><img src="${img(base, "cb-tp-review.png")}" width="536" alt="${esc(`${r.title}. ${r.sub} ${r.caption}.`)}" style="width:100%;max-width:536px;color:${BRAND.ink};font-family:${B};font-size:15px"></a></td></tr>
<tr><td class="pad" style="padding:18px 32px 0">${imgBtn(base, { label: r.cta, href: r.href, img: { file: "cb-btn-write-review.png", w: 536, h: 64 } })}</td></tr>`;
}

// The <style> block exactly as Klaviyo sends it in the emails Trevor approved in iPhone Gmail dark mode (Dec 12 2026
// "Mythic Pulls" email): no @import, "@media (max-width: 520px)" with spaces, every declaration closed with ";".
// Site emails used to carry an @import font line and "@media(" here; Gmail most likely dropped the whole block, so the
// gs/gd blend never ran, and white live text came out dark gray on the dark page (Trevor's Want List Alert screenshot,
// Dec 14 2026). Web fonts load from the <link> after it (Gmail ignores the link; Apple Mail uses it).
// site-shipping-email.test.ts checks this block. Keep it under 8 KB (Gmail drops a bigger block).
export const GMAIL_STYLE = `<style>
html, body { margin: 0 !important; padding: 0 !important; background: ${BRAND.bg}; }
table { border-spacing: 0; border-collapse: separate; mso-table-lspace: 0; mso-table-rspace: 0; }
img { border: 0; outline: none; display: block; height: auto; }
a { color: ${BRAND.navy}; }
.tx { color: #ffffff; }
.tn { color: ${BRAND.navy}; }
.ti { color: ${BRAND.ink}; }
.tl { color: ${BRAND.label}; }
.tm { color: ${BRAND.muted}; }
u + .body .gs { background: #000; mix-blend-mode: screen; }
u + .body .gd { background: #000; mix-blend-mode: difference; }
@media (max-width: 520px) {
  .pad { padding-left: 20px !important; padding-right: 20px !important; }
  .h1 { font-size: 32px !important; line-height: 36px !important; }
  .h2 { font-size: 22px !important; line-height: 27px !important; }
  .stack { display: block !important; width: 100% !important; box-sizing: border-box; }
  .stack-gap { display: block !important; height: 10px !important; width: 100% !important; }
  .btn, .btn a { display: block !important; text-align: center !important; }
}
</style>`;

function layout(o: Layout) {
  const base = o.base;
  const hero = o.hero
    ? `<tr><td style="border-radius:22px 22px 0 0;font-size:0;line-height:0"><a href="${esc(o.hero.href ?? `${base}/`)}"><img src="${esc(o.hero.src)}" width="600" alt="${esc(o.hero.alt)}" style="width:100%;max-width:600px;border-radius:22px 22px 0 0"></a></td></tr>`
    : o.showcase?.length
      ? showcase(o.showcase)
      : "";
  const top = o.hero || o.showcase?.length;
  const kicker = o.kicker
    ? `<tr><td class="pad" style="padding:${top ? "28px" : "30px"} 32px 0"><span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${BRAND.kicker};color:${BRAND.navy};font-family:${H};font-weight:800;font-size:13px;letter-spacing:.3px">${esc(o.kicker)}</span></td></tr>`
    : "";
  const topPad = o.kicker ? "0" : "30px";
  return gmailSafe(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${esc(o.heading)}</title>
${GMAIL_STYLE}
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@800&amp;family=Atkinson+Hyperlegible+Next:wght@400;700&amp;display=swap" rel="stylesheet">
</head>
<body class="body" style="margin:0;padding:0;background:${BRAND.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${BRAND.bg}">${esc(o.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${BRAND.bg}" style="background:${BRAND.bg}"><tr><td align="center" style="padding:24px 12px 40px;color:${FOOT}">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px">
<tr><td class="pad" style="padding:6px 28px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td align="left"><a href="${esc(base)}/"><img src="${img(base, "cardbit-email-logo-badge.png")}" width="164" height="44" alt="cardbit" style="width:164px;height:44px"></a></td>
<td align="right"><a href="${esc(base)}/" style="text-decoration:none"><img src="${img(base, "cb-pill-visit-cardbit.png")}" width="${ART["Visit Cardbit"].w}" height="${ART["Visit Cardbit"].h}" alt="Visit Cardbit" style="width:${ART["Visit Cardbit"].w}px;height:${ART["Visit Cardbit"].h}px;color:${BRAND.navy};font-family:${H};font-weight:800;font-size:13px"></a></td>
</tr></table></td></tr>
<tr><td style="background:${BRAND.panel};border:1px solid ${BRAND.line};border-radius:22px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${hero}${kicker}
${o.bakedHeading ? "" : `<tr><td class="pad" style="padding:${topPad} 32px 0"><h1 class="h1" style="margin:14px 0 12px;font-family:${H};font-weight:800;font-size:38px;line-height:42px;letter-spacing:-1px;color:${BRAND.navy}">${o.headingHtml ?? esc(o.heading)}</h1></td></tr>
<tr><td class="pad" style="padding:0 32px 6px"><p style="margin:0;font-family:${B};font-size:17px;line-height:27px;color:${BRAND.ink}">${o.intro}</p></td></tr>`}
${o.body ? `<tr><td class="pad" style="padding:16px 32px 0;font-family:${B};font-size:15px;line-height:23px;color:${BRAND.ink}">${o.body}</td></tr>` : ""}
${o.review ? reviewBlock(base, o.review) : ""}
${buttons(o.cta, o.cta2, undefined, base) || `<tr><td style="height:28px;font-size:0;line-height:0">&nbsp;</td></tr>`}
</table></td></tr>
${(o.panels ?? []).map((p) => panel({ base, ...p })).join("")}
${footer(base, o.footnote, o.noPromo)}
</table></td></tr></table></body></html>`);
}

const row = (left: string, right: string, strong = false) =>
  `<tr><td style="padding:11px 12px 11px 0;border-bottom:1px solid ${BRAND.line};font-family:${H};font-weight:800;font-size:14px;color:${BRAND.label}">${left}</td><td align="right" style="padding:11px 0;border-bottom:1px solid ${BRAND.line};font-family:${strong ? H : B};font-weight:${strong ? 800 : 400};font-size:${strong ? 17 : 15}px;color:${BRAND.navy}">${right}</td></tr>`;
const table = (rows: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${rows}</table>`;
/** A highlighted tile (two side by side on desktop, stacked on phones), like the Klaviyo bonus tiles. */
const tiles = (items: { big: string; title: string; text: string; color?: string }[]) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${items
    .map(
      (t, i) =>
        `${i ? `<td class="stack-gap" style="width:10px;font-size:0">&nbsp;</td>` : ""}<td class="stack" valign="top" style="width:50%;background:${BRAND.chip};border:1px solid ${BRAND.line};border-radius:16px;padding:16px 18px"><div style="font-family:${H};font-weight:800;font-size:24px;line-height:28px;color:${BRAND.navy}">${t.big}</div><div style="margin-top:4px;font-family:${H};font-weight:800;font-size:15px;color:${BRAND.navy}">${t.title}</div><div style="margin-top:4px;font-family:${B};font-size:13px;line-height:19px;color:${BRAND.label}">${t.text}</div></td>`,
    )
    .join("")}</tr></table>`;
const list = (items: string[], max = 40) => {
  const shown = items
    .slice(0, max)
    .map((t) => `<tr><td style="padding:9px 0;border-bottom:1px solid ${BRAND.line};font-family:${B};font-size:15px;color:${BRAND.ink}">${esc(t)}</td></tr>`)
    .join("");
  const more = items.length > max ? `<tr><td style="padding:9px 0;font-family:${B};font-size:14px;color:${BRAND.muted}">and ${items.length - max} more</td></tr>` : "";
  return table(shown + more);
};
const small = (t: string) => `<p style="margin:14px 0 0;font-family:${B};font-size:13px;line-height:20px;color:${BRAND.muted}">${t}</p>`;
const addressHtml = (a: EmailAddress) =>
  `${esc(a.name)}<br>${esc(a.street1)}${a.street2 ? `<br>${esc(a.street2)}` : ""}<br>${esc(a.city)}, ${esc(a.state)} ${esc(a.zip)}`;
const addressText = (a: EmailAddress) =>
  `${a.name}\n${a.street1}${a.street2 ? `\n${a.street2}` : ""}\n${a.city}, ${a.state} ${a.zip}`;
const carrierName = (c: string) =>
  ({ usps: "USPS", ups: "UPS", fedex: "FedEx", dhl_express: "DHL Express" })[c.toLowerCase()] ?? c.toUpperCase();
const textFooter = (base: string) =>
  `\n\n—\nMy Vault: ${base}/vault · How It Works: ${base}/help · Policies: ${base}/policies\nInstagram & Facebook: @cardbitshop · Discord: ${SOCIAL.discord}\nCardbit LLC · ${ADDRESS}\nQuestions? Reply or write to support@cardbit.com.`;
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Chicago",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric" });

/**
 * The Trustpilot ask, the same for every customer: no reward, no "how was it?" gate first, never asks for a good or
 * 5-star review (Trustpilot guidelines + FTC 16 CFR 465). Upbeat wording is fine (Trevor, Dec 5 2026).
 * The words are drawn into cb-tp-review.png, so a change here needs new art (design/site-email/make-review-art.py).
 */
const reviewAsk = (href: string): NonNullable<Layout["review"]> => ({
  title: "Share Your Experience",
  sub: "Your review helps other collectors discover Cardbit, and our team reads every single one. It only takes a minute!",
  caption: "Tap the stars to review us on Trustpilot",
  cta: "Write A Review",
  href,
});

/** Pack shelf panel: the always-on cardbit.com/packs lineup (art: design/site-email/packs-shelf/). Limited packs are
 * left out of the picture because emails outlive them; the copy points to /packs for those. */
const editionsPanel = (base: string): Panel => {
  // Collector takes Wildcard's place when the lineup changes (core/lineup.ts, Dec 26 2026).
  const now = leftLineup("amethyst");
  const names = now ? "Mystery, Booster, Collector, Gold and Japanese Packs" : "Mystery, Booster, Gold, Japanese and Wildcard Packs";
  return {
    title: "Shop Every Pack",
    sub: `${names}, plus the Booster Mystery Box. Limited packs rotate in on the Packs page.`,
    body: `<a href="${base}/packs"><img src="${img(base, now ? "cb-packs-shelf-v3.jpg" : "cb-packs-shelf-v2.jpg")}" width="536" alt="${names} and the Booster Mystery Box" style="width:100%;max-width:536px;border-radius:14px"></a>`,
    cta: { label: "Browse Pack Editions", href: `${base}/packs` },
  };
};

// ---------- templates ----------

export function renderEmail<K extends EmailKind>(kind: K, data: EmailData[K], env: NodeJS.ProcessEnv = process.env): Rendered {
  const base = siteUrl(env);
  const tf = textFooter(base);
  const hero = (file: string, alt: string, href?: string) => ({ src: img(base, file), alt, href });
  switch (kind) {
    case "signin_code": {
      const d = data as EmailData["signin_code"];
      const preheader = `Your Cardbit sign-in code is ${d.code}`;
      // One-tap link: the code and email ride in the #fragment, so they never reach server logs, and the
      // page asks for a tap before signing in (mail scanners that open links can't use it up).
      const link = d.email && d.code
        ? `${base}/sign-in/link${d.returnTo ? `?rt=${encodeURIComponent(d.returnTo)}` : ""}#c=${encodeURIComponent(d.code)}&e=${encodeURIComponent(d.email)}`
        : null;
      return {
        subject: `${d.code} Is Your Cardbit Sign-In Code`,
        preheader,
        html: layout({
          base,
          preheader,
          kicker: "Secure Sign-In",
          heading: "Your Sign-In Code",
          intro: link
            ? `Tap the button to sign in, or enter this code. It expires in ${d.minutes} minutes.`
            : `Enter this code to sign in to Cardbit. It expires in ${d.minutes} minutes.`,
          body: `<div style="font-family:${H};font-weight:800;font-size:42px;letter-spacing:12px;color:${BRAND.navy};background:${BRAND.ivory};border:1px solid ${BRAND.line};border-radius:16px;padding:20px 0 20px 12px;text-align:center">${esc(d.code)}</div>`,
          cta: link ? { label: "Sign In To Cardbit", href: link } : undefined,
          footnote: "Didn't ask for this? You can ignore it. Nobody can sign in without the code, and Cardbit will never ask you for it.",
        }),
        text: `Your Cardbit sign-in code: ${d.code}\n\n${link ? `Or sign in with this link: ${link}\n\n` : ""}It expires in ${d.minutes} minutes. Didn't ask for this? Ignore this email. Cardbit will never ask you for the code.${tf}`,
      };
    }
    case "topup_receipt": {
      const d = data as EmailData["topup_receipt"];
      const extras = (d.extras ?? []).filter((x) => x.bits > 0);
      const total = d.bits + d.bonusBits + extras.reduce((s, x) => s + x.bits, 0);
      const preheader = `${bits(total)} added to your balance.`;
      return {
        subject: `Receipt: ${bits(total)} Added`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: hero("cb-hero-cardbits-v2.jpg", "Latch stands under a shower of Cardbits.", `${base}/packs`),
          kicker: "Top-Up Receipt",
          heading: `${bits(total)} Added`,
          headingHtml: `${accent(bits(total))} Added`,
          intro: `Thanks for topping up. Your Cardbits are ready to spend on packs and singles.`,
          body: table(
            (d.taxCents
              ? row("Cardbits Price", esc(usd(d.paidCents))) +
                row(d.taxLabel || "Sales Tax", esc(usd(d.taxCents))) +
                row("Total Paid", esc(usd(d.paidCents + d.taxCents)))
              : row("Paid", esc(usd(d.paidCents)))) +
              row("Payment", esc(d.paymentLabel)) +
              row("Cardbits", esc(bits(d.bits))) +
              (d.bonusBits ? row("Bonus Cardbits", esc(`+${bits(d.bonusBits)}`)) : "") +
              extras.map((x) => row(esc(x.label), esc(`+${bits(x.bits)}`))).join("") +
              row("New Balance", esc(bits(d.balanceBits)), true),
          ) + small(`Order ${esc(d.orderId)}. Top-ups are final sale. Purchased Cardbits never expire.`),
          cta: { label: "Open A Pack", href: `${base}/packs` },
          cta2: { label: "Browse The Card Shop", href: `${base}/shop` },
          panels: [editionsPanel(base)],
        }),
        text: `Cardbits added\n\n${d.taxCents ? `Cardbits price: ${usd(d.paidCents)}\n${d.taxLabel || "Sales Tax"}: ${usd(d.taxCents)}\nTotal paid: ${usd(d.paidCents + d.taxCents)} (${d.paymentLabel})` : `Paid: ${usd(d.paidCents)} (${d.paymentLabel})`}\nCardbits: ${bits(d.bits)}${d.bonusBits ? `\nBonus Cardbits: +${bits(d.bonusBits)}` : ""}${extras.map((x) => `\n${x.label}: +${bits(x.bits)}`).join("")}\nNew balance: ${bits(d.balanceBits)}\n\nOrder ${d.orderId}. Top-ups are final sale. Purchased Cardbits never expire.\n\nOpen a pack: ${base}/packs${tf}`,
      };
    }
    case "pack_receipt": {
      const d = data as EmailData["pack_receipt"];
      const count = d.lines.reduce((n, l) => n + l.quantity, 0);
      const preheader = `${count} pack${count === 1 ? "" : "s"} ready to open.`;
      return {
        subject: `Receipt: ${count} Pack${count === 1 ? "" : "s"} Ready To Open`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: hero("cb-hero-pack.jpg", "Latch holds up a sealed Cardbit pack.", `${base}/vault`),
          kicker: "Pack Receipt",
          heading: count === 1 ? "Your Pack Is Ready" : "Your Packs Are Ready",
          intro: `The cards in every pack are already set aside for you. Open ${count === 1 ? "it" : "them"} whenever you like.`,
          body: table(
            d.lines.map((l) => row(esc(`${l.quantity} × ${l.name}`), esc(bits(l.bits)))).join("") +
              row("Total", esc(bits(d.totalBits))) +
              row("Balance", esc(bits(d.balanceBits)), true),
          ) + small(`Order ${esc(d.orderId)}.`),
          cta: { label: count === 1 ? "Open My Pack" : "Open My Packs", href: `${base}/vault` },
        }),
        text: `Your packs are ready\n\n${d.lines.map((l) => `${l.quantity} x ${l.name}: ${bits(l.bits)}`).join("\n")}\nTotal: ${bits(d.totalBits)}\nBalance: ${bits(d.balanceBits)}\n\nOrder ${d.orderId}.\nOpen them: ${base}/vault${tf}`,
      };
    }
    case "pack_opened": {
      const d = data as EmailData["pack_opened"];
      const lead = d.cards[0]?.title ?? "your cards";
      const preheader = `You pulled ${lead}${d.cards.length > 1 ? ` and ${d.cards.length - 1} more` : ""}.`;
      // Their actual pulls go up top; the list below then skips the small pictures.
      const pics = d.cards.filter((c) => c.image);
      const cards = d.cards
        .map(
          (c) =>
            `<tr>${c.image && !pics.length ? `<td width="76" valign="top" style="padding:12px 14px 12px 0;border-bottom:1px solid ${BRAND.line}"><img src="${esc(c.image)}" width="64" alt="" style="width:64px;border-radius:5px"></td>` : ""}<td valign="middle" style="padding:12px 0;border-bottom:1px solid ${BRAND.line};font-family:${H};font-weight:800;font-size:16px;line-height:21px;color:${BRAND.navy}">${esc(c.title)}${c.offerBits ? `<br><span style="font-family:${B};font-weight:400;font-size:13px;color:${BRAND.label}">Sell Back offer today: <b style="color:${BRAND.navy}">${esc(bits(c.offerBits))}</b></span>` : ""}</td></tr>`,
        )
        .join("");
      return {
        subject: `You Pulled ${lead}`,
        preheader,
        html: layout({
          base,
          preheader,
          ...(pics.length
            ? { showcase: pics.map((c) => ({ image: c.image!, title: c.title, href: `${base}/vault` })) }
            : { hero: hero("cb-hero-pulls.jpg", "A fan of cards from the Cardbit catalog.", `${base}/vault`) }),
          kicker: `${d.packName} Opened`,
          heading: "Your Pulls Are In Your Vault",
          intro: `Keep them, ship them home, or sell them back for Cardbits.`,
          body: table(cards),
          cta: { label: "Go To My Vault", href: `${base}/vault` },
          cta2: { label: "Open Another Pack", href: `${base}/packs` },
          footnote: "Sell Back offers change daily. You'll see the current offer before you confirm.",
        }),
        text: `${d.packName} opened\n\n${d.cards.map((c) => `- ${c.title}${c.offerBits ? ` (Sell Back offer today: ${bits(c.offerBits)})` : ""}`).join("\n")}\n\nYour cards are in your vault: ${base}/vault\nSell Back offers change daily.${tf}`,
      };
    }
    case "buyback_confirmation": {
      const d = data as EmailData["buyback_confirmation"];
      const preheader = `${bits(d.totalBits)} added to your balance.`;
      return {
        subject: `Sell Back Complete: ${bits(d.totalBits)} Added`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: hero("cb-hero-desk.jpg", "Latch at the desk holding three Cardbits.", `${base}/packs`),
          kicker: "Sell Back Complete",
          heading: `${bits(d.totalBits)} Added`,
          headingHtml: `${accent(bits(d.totalBits))} Added`,
          intro: `You sold ${d.cards.length === 1 ? "a card" : `${d.cards.length} cards`} back to Cardbit. The Cardbits are already in your balance.`,
          body: table(
            d.cards.map((c) => row(esc(c.title), esc(bits(c.bits)))).join("") +
              row("Total", esc(bits(d.totalBits))) +
              row("New Balance", esc(bits(d.balanceBits)), true),
          ),
          cta: { label: "Spend Cardbits", href: `${base}/packs` },
          cta2: { label: "Go To My Vault", href: `${base}/vault` },
        }),
        text: `Sell Back complete\n\n${d.cards.map((c) => `- ${c.title}: ${bits(c.bits)}`).join("\n")}\nTotal: ${bits(d.totalBits)}\nNew balance: ${bits(d.balanceBits)}${tf}`,
      };
    }
    case "shipment_created": {
      const d = data as EmailData["shipment_created"];
      const n = d.cards.length;
      const fee = d.feeKind === "FREE" ? "Free shipping" : d.feeKind === "CARDBITS" ? "600 Cardbits" : `$${((d.feeCents ?? 0) / 100).toFixed(2)}`;
      const preheader = `We'll ship ${n} card${n === 1 ? "" : "s"} by ${fmtDate(d.processBy)}.`;
      const view = `${base}/shipments/${encodeURIComponent(d.shipmentId)}`;
      return {
        subject: `Shipment Requested: ${n} Card${n === 1 ? "" : "s"}`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: hero("cb-hero-ship.jpg", "Latch next to a face-down stack of sleeved cards.", view),
          kicker: "Shipment Requested",
          heading: "We're Packing Your Cards",
          intro: `Your cards have left your vault and are reserved for this shipment. We'll ship by <strong style="color:${BRAND.navy}">${esc(fmtDate(d.processBy))}</strong>. You'll get tracking as soon as the label prints.`,
          body: tiles([
            { big: String(n), title: n === 1 ? "Card" : "Cards", text: "Sleeved and top-loaded" },
            { big: d.feeKind === "FREE" ? "Free" : esc(fee), title: "Shipping", text: d.feeKind === "FREE" ? "Free shipping" : "Paid when you requested it",  },
          ]),
          cta: { label: "View Shipment", href: view },
          panels: [
            { title: "Shipping To", body: addressHtml(d.address) },
            { title: n === 1 ? "The Card" : "The Cards", body: list(d.cards) },
          ],
          footnote: "If USPS or the carrier confirms a package lost, we refund the full value of the cards in Cardbits. If tracking shows delivered but the package was stolen or damaged, please file a claim with the carrier.",
        }),
        text: `We're packing your cards\n\nWe'll ship by ${fmtDate(d.processBy)}.\nShipping: ${fee}\n\nShipping to:\n${addressText(d.address)}\n\nCards:\n${d.cards.map((c) => `- ${c}`).join("\n")}\n\n${view}${tf}`,
      };
    }
    case "shipment_shipped": {
      const d = data as EmailData["shipment_shipped"];
      const preheader = `${carrierName(d.carrier)} tracking ${d.trackingNumber}`;
      return {
        subject: "Your Cards Have Shipped",
        preheader,
        html: layout({
          base,
          preheader,
          hero: hero("cb-hero-ship.jpg", "Latch next to a face-down stack of sleeved cards.", d.trackingUrl ?? `${base}/shipments/${encodeURIComponent(d.shipmentId)}`),
          kicker: "Shipped",
          heading: "Your Cards Are On The Way",
          intro: `${carrierName(d.carrier)} has your package.`,
          body: table(row("Carrier", esc(carrierName(d.carrier))) + row("Tracking", esc(d.trackingNumber), true)),
          cta: d.trackingUrl ? { label: "Track Package", href: d.trackingUrl } : undefined,
          cta2: { label: "View Shipment", href: `${base}/shipments/${encodeURIComponent(d.shipmentId)}` },
          panels: [{ title: "In This Package", body: list(d.cards) }],
        }),
        text: `Your cards are on the way\n\n${carrierName(d.carrier)} tracking: ${d.trackingNumber}${d.trackingUrl ? `\n${d.trackingUrl}` : ""}\n\nIn this package:\n${d.cards.map((c) => `- ${c}`).join("\n")}${tf}`,
      };
    }
    case "shipment_delivered": {
      const d = data as EmailData["shipment_delivered"];
      const ask = d.review !== false;
      const preheader = ask ? "Your cards made it home. Tell other collectors how it went." : "Your cards made it home.";
      const review = trustpilotConfig(env).reviewUrl;
      const cards = `${d.cardCount} card${d.cardCount === 1 ? "" : "s"}`;
      return {
        subject: "Your Cards Made It Home!",
        preheader,
        html: layout({
          base,
          preheader,
          noPromo: true,
          hero: hero("cb-hero-delivered-v2.jpg", "Your Cards Made It Home! Tracking shows your package arrived. We hope your cards look even better in person.", `${base}/vault`),
          bakedHeading: true,
          heading: "Your Cards Made It Home!",
          headingHtml: `Your Cards ${accent("Made It Home!")}`,
          intro: `Tracking shows your ${cards} arrived. We hope they look even better in person.`,
          review: ask ? reviewAsk(review) : undefined,
          cta2: d.trackingUrl ? { label: "See Tracking", href: d.trackingUrl } : undefined,
          panels: [
            {
              title: "Ready For Your Next Rip?",
              sub: "Fresh packs are waiting. Every card you pull is yours to keep, ship or sell back.",
              body: `<a href="${base}/packs"><img src="${img(base, "cb-packs-row.jpg")}" width="536" alt="Ready For Your Next Rip? Fresh packs are waiting. Every card you pull is yours to keep, ship or sell back." style="width:100%;max-width:536px;border-radius:16px"></a>`,
              cta: { label: "Open A Pack", href: `${base}/packs` },
              base,
              bakedTitle: true,
            },
          ],
          footnote: "Package missing or damaged? File a claim with the carrier, and write to us if you need help.",
        }),
        text: `Your cards made it home!\n\nTracking shows your ${cards} arrived. We hope they look even better in person.${d.trackingUrl ? `\n${d.trackingUrl}` : ""}${ask ? `\n\nShare your experience: your review helps other collectors discover Cardbit, and our team reads every single one. It only takes a minute!\nWrite a review on Trustpilot: ${review}` : ""}\n\nReady for your next rip? ${base}/packs${tf}`,
      };
    }
    case "review_request": {
      // Only the ask: no promos, no rewards, and nothing about a Mail Day photo or its Cardbits.
      const preheader = "Tell other collectors about your experience. It takes about a minute.";
      const review = trustpilotConfig(env).reviewUrl;
      const intro = "You've had a few days with your cards. How was everything, from order to mailbox?";
      return {
        subject: "How Did Your Cardbit Order Go?",
        preheader,
        html: layout({
          base,
          preheader,
          noPromo: true,
          hero: hero("cb-hero-review.jpg", `How Did We Do? ${intro}`, review),
          bakedHeading: true,
          heading: "How Did We Do?",
          intro,
          review: reviewAsk(review),
          footnote: "You get this once after a Cardbit package arrives, and never more than once every 90 days. Need help with your order? Reply to this email. To stop emails like this one, reply &ldquo;unsubscribe&rdquo;.",
        }),
        text: `How did we do?\n\n${intro}\n\nYour review helps other collectors discover Cardbit, and our team reads every single one. It only takes a minute!\nWrite a review on Trustpilot: ${review}\n\nYou get this once after a Cardbit package arrives, and never more than once every 90 days. Need help with your order? Reply to this email. To stop emails like this one, reply "unsubscribe".${tf}`,
      };
    }
    case "plan_payment": {
      const d = data as EmailData["plan_payment"];
      const plan = `${PLAN.name} ${d.tierName}`;
      const total = d.bits + d.bonusBits;
      const renews = fmtDay(d.renewsAt);
      const manage = `${base}${PLAN.path}`;
      const terms = `Your plan renews automatically every month at ${usd(d.paidCents)}, charged to the same payment method, until you cancel. Next renewal: ${renews}. Cancel any time at ${manage} or by emailing support@cardbit.com, at least a day before your renewal date to avoid the next charge. Perks last through the month you paid for.`;
      const preheader = `${bits(total)} added. Renews ${renews}.`;
      const label = d.paymentLabel ?? "Paid Securely Through Stripe";
      return {
        subject: d.first ? `Welcome To ${plan}` : `Receipt: ${plan} Renewed`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: hero("cb-hero-pass.jpg", "Latch in the Pack Pass Plus, Ultimate and Pro frames.", manage),
          kicker: d.first ? `${PLAN.name} Member` : `${PLAN.name} Renewal`,
          heading: d.first ? `Welcome To ${plan}` : `${plan} Renewed`,
          headingHtml: d.first ? `Welcome To ${accent(plan)}` : `${accent(plan)} Renewed`,
          intro: d.first ? "Thanks for joining. This month's Cardbits are in your balance and your member perks are on." : "Thanks for staying. This month's Cardbits are in your balance.",
          body:
            tiles([
              { big: esc(bits(total)), title: "Added This Month", text: d.bonusBits ? `Includes +${esc(bits(d.bonusBits))} bonus` : "Ready to spend" },
              { big: esc(renews.replace(/, \d{4}$/, "")), title: "Next Renewal", text: esc(usd(d.paidCents)),  },
            ]) +
            `<div style="height:14px"></div>` +
            table(
              row("Paid", esc(usd(d.paidCents))) +
                row("Payment", esc(label)) +
                row("Cardbits", esc(bits(d.bits))) +
                (d.bonusBits ? row("Bonus Cardbits", esc(`+${bits(d.bonusBits)}`)) : "") +
                row("New Balance", esc(bits(d.balanceBits)), true),
            ) +
            small(`${esc(terms)} Payment ${esc(d.paymentId)}.`),
          cta: { label: "Manage My Plan", href: manage },
          cta2: { label: "Open A Pack", href: `${base}/packs` },
        }),
        text: `${d.first ? `Welcome to ${plan}` : `${plan} renewed`}\n\nPaid: ${usd(d.paidCents)} (${label})\nCardbits: ${bits(d.bits)}${d.bonusBits ? `\nBonus Cardbits: +${bits(d.bonusBits)}` : ""}\nNew balance: ${bits(d.balanceBits)}\nNext renewal: ${renews}\n\n${terms}\nPayment ${d.paymentId}.${tf}`,
      };
    }
    case "plan_canceled": {
      const d = data as EmailData["plan_canceled"];
      const plan = `${PLAN.name} ${d.tierName}`;
      const until = d.perksUntil ? fmtDay(d.perksUntil) : null;
      const intro = `${d.byBreak ? "Because you started a break, " : ""}your ${plan} plan won't renew and you won't be charged again.${until ? ` Your perks last until ${until}.` : ""}`;
      const preheader = "You won't be charged again.";
      return {
        subject: `${plan} Renewal Canceled`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: hero("cb-hero-pass.jpg", "Latch in the Pack Pass Plus, Ultimate and Pro frames.", `${base}${PLAN.path}`),
          kicker: PLAN.name,
          heading: "Renewal Canceled",
          intro: esc(intro),
          body: `<p style="margin:0;font-family:${B};font-size:15px;line-height:23px;color:${BRAND.label}">Cardbits already added stay in your balance and never expire. You can join again any time.</p>`,
          cta: d.byBreak ? undefined : { label: "See Plans", href: `${base}${PLAN.path}` },
        }),
        text: `Renewal canceled\n\n${intro}\nCardbits already added stay in your balance.${tf}`,
      };
    }
    case "want_restock": {
      const d = data as EmailData["want_restock"];
      const n = d.cards.length;
      const first = d.cards[0]?.title ?? "A card";
      const preheader = n === 1 ? `${first} is back on Cardbit.` : `${n} cards from your Want List are back.`;
      // The wanted cards themselves go up top (no stock picture).
      const pics = d.cards.filter((c) => c.image).slice(0, 5);
      const rows = d.cards
        .slice(0, 8)
        .map(
          (c) =>
            `<tr>${c.image && !pics.length ? `<td width="76" valign="top" style="padding:12px 14px 12px 0;border-bottom:1px solid ${BRAND.line}"><a href="${esc(c.href)}"><img src="${esc(c.image)}" width="64" alt="" style="width:64px;border-radius:5px"></a></td>` : ""}<td style="padding:12px 0;border-bottom:1px solid ${BRAND.line}"><a href="${esc(c.href)}" style="font-family:${H};font-weight:800;font-size:16px;color:${BRAND.navy};text-decoration:none">${esc(c.title)}</a><br><span style="font-family:${B};color:${BRAND.label};font-size:13px">${esc(c.where)}</span></td></tr>`,
        )
        .join("");
      return {
        subject: n === 1 ? `Back On Cardbit: ${first}` : `${n} Want List Cards Are Back`,
        preheader,
        html: layout({
          base,
          preheader,
          ...(pics.length ? { showcase: pics.map((c) => ({ image: c.image!, title: c.title, href: c.href })) } : {}),
          kicker: "Want List Alert",
          heading: n === 1 ? "A Card You Want Is Back" : "Cards You Want Are Back",
          intro: `${n === 1 ? "A card" : "Cards"} on your Want List just landed in a pack or the Card Shop. Copies can go quickly.`,
          body: table(rows) + (n > 8 ? small(`and ${n - 8} more`) : ""),
          cta: { label: n === 1 ? "See The Card" : "See My Want List", href: n === 1 ? d.cards[0].href : `${base}/chase` },
          footnote: "You get this because you added these cards to your Want List. Remove a card from your Want List to stop its alerts.",
        }),
        text: `${preheader}\n\n${d.cards.map((c) => `${c.title} (${c.where}): ${c.href}`).join("\n")}\n\nRemove a card from your Want List to stop its alerts.${tf}`,
      };
    }
    case "trade_want": {
      const d = data as EmailData["trade_want"];
      const n = d.cards.length;
      const first = d.cards[0]?.title ?? "A card";
      const href = `${base}/trade?wanted=1`;
      const preheader = n === 1 ? `${first} is up for trade on Cardbit.` : `${n} cards from your Want List are up for trade.`;
      // Newsletter standard (Trevor Dec 13 2026: "look more like the website and other emails"): pill, headline,
      // steps and buttons are pictures; card tiles look like the site's cards (picture on a dark chip, white name).
      const heading = n === 1 ? "A Card You Want Is Up For Trade" : "Cards You Want Are Up For Trade";
      const shown = d.cards.slice(0, 6);
      // No <a> around the tile table: HTML parsers (Klaviyo, Gmail) empty an <a> that wraps a table, so the picture
      // and the name get their own links.
      const tile = (c: (typeof shown)[number]) =>
        `<td width="50%" valign="top" style="padding:0 5px 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="background:${BRAND.chip};border:1.5px solid #1f5354;border-radius:16px;padding:14px 12px 14px">${
          c.image ? `<a href="${esc(href)}"><img src="${esc(c.image)}" width="170" alt="${esc(c.title)}" style="width:100%;max-width:170px;border-radius:9px;margin:0 auto 12px"></a>` : ""
        }<a href="${esc(href)}" style="text-decoration:none;font-family:${H};font-weight:800;font-size:16px;line-height:21px;color:#ffffff">${esc(c.title)}</a><div style="margin-top:4px;font-family:${B};font-size:13px;line-height:18px;color:${FOOT}">Up for trade by ${esc(c.by)}</div></td></tr></table></td>`;
      const rowsHtml: string[] = [];
      for (let i = 0; i < shown.length; i += 2) {
        const pair = shown.slice(i, i + 2);
        // A lone last card sits centered, like the site's card grids.
        rowsHtml.push(
          pair.length === 2
            ? `<tr>${pair.map(tile).join("")}</tr>`
            : `<tr><td colspan="2" align="center"><table role="presentation" width="50%" cellpadding="0" cellspacing="0"><tr>${tile(pair[0]).replace('width="50%"', 'width="100%"')}</tr></table></td></tr>`,
        );
      }
      const more = n > shown.length ? `<p style="margin:4px 0 0;font-family:${B};font-size:14px;line-height:20px;color:${FOOT};text-align:center">and ${n - shown.length} more in the Trade Market</p>` : "";
      return {
        subject: n === 1 ? `Up For Trade: ${first}` : `${n} Want List Cards Are Up For Trade`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: hero(n === 1 ? "cb-hero-trade-want.jpg" : "cb-hero-trade-wants.jpg", `${heading}. ${n === 1 ? "A collector just put it in an Open To Trades binder." : "Collectors just put them in Open To Trades binders."}`, href),
          bakedHeading: true,
          heading,
          intro: "",
          body: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -5px">${rowsHtml.join("")}</table>${more}`,
          cta: { label: "Open Trade Market", href },
          cta2: { label: "See My Want List", href: `${base}/chase` },
          panels: [
            {
              title: "How Trading Works",
              body: `<a href="${esc(href)}"><img src="${img(base, "cb-trade-steps.jpg")}" width="536" alt="How trading works: card for card. 1. Offer cards from your vault. 2. They accept, decline or counter. 3. Cards swap and both vaults update right away." style="width:100%;max-width:536px"></a>`,
              base,
              bakedTitle: true,
            },
          ],
          footnote: "You get this because these cards are on your Want List. Remove a card from your Want List to stop its alerts.",
        }),
        text: `${preheader}\n\n${d.cards.map((c) => `${c.title} (up for trade by ${c.by})`).join("\n")}\n\nOpen the Trade Market: ${href}\n\nRemove a card from your Want List to stop its alerts.${tf}`,
      };
    }
    case "welcome_expiring": {
      const d = data as EmailData["welcome_expiring"];
      const n = d.cards.length;
      const preheader = `${n === 1 ? "Your free card will be bought back" : "Your free cards will be bought back"} on ${d.deadline}. Top up to keep ${n === 1 ? "it" : "them"}.`;
      const intro = `Your free Welcome Pack ${n === 1 ? "card is" : "cards are"} still in your vault. Unless your account tops up, Welcome Pack cards are sold back automatically ${d.days} days after the pack was opened, and the Cardbits go to your balance. Top up any amount or request shipping before ${d.deadline} to keep ${n === 1 ? "it" : "them"}.`;
      const heading = n === 1 ? "Your Free Card Is Waiting" : "Your Free Cards Are Waiting";
      // Newsletter standard (Trevor, Dec 5 2026): pill, headline and buttons are pictures; live text is plain white or gray.
      const pics = d.cards.map((title, i) => ({ title, image: d.images?.[i] ?? null })).filter((c) => c.image);
      const white = (t: string) => `<p style="margin:0 0 4px;font-family:${B};font-size:17px;line-height:27px;color:#ffffff">${t}</p>`;
      const cardRows = d.cards
        .slice(0, 8)
        .map((t) => `<tr><td style="padding:10px 0;border-bottom:1px solid ${BRAND.line};font-family:${B};font-weight:700;font-size:15px;line-height:21px;color:#ffffff">${esc(t)}</td></tr>`)
        .join("");
      const more = n > 8 ? `<tr><td style="padding:10px 0;font-family:${B};font-size:14px;color:${FOOT}">and ${n - 8} more</td></tr>` : "";
      return {
        subject: `Keep Your Free Welcome Pack ${n === 1 ? "Card" : "Cards"}`,
        preheader,
        html: layout({
          base,
          preheader,
          ...(pics.length
            ? { showcase: pics.map((c) => ({ image: c.image!, title: c.title, href: `${base}/vault` })) }
            : { hero: hero("cb-hero-pulls.jpg", "A fan of cards from the Cardbit catalog.", `${base}/vault`) }),
          bakedHeading: true,
          heading,
          intro: esc(intro),
          body:
            `<a href="${base}/vault" style="text-decoration:none"><img src="${img(base, n === 1 ? "cb-head-welcome-card.png" : "cb-head-welcome-cards.png")}" width="536" alt="Welcome Pack. ${esc(heading)}. Still in your vault from your free Welcome Pack." style="width:100%;max-width:536px;color:#ffffff;font-family:${H};font-size:24px"></a>` +
            `<div style="height:14px;font-size:0;line-height:0">&nbsp;</div>` +
            white(`${n === 1 ? "Your card will be bought back" : "Your cards will be bought back"} on <b>${esc(d.deadline)}</b>. Top up any amount, or request shipping, before then to keep ${n === 1 ? "it" : "them"}. Otherwise ${n === 1 ? "it sells" : "they sell"} back at that day's offer and the Cardbits go to your balance.`) +
            `<div style="height:8px;font-size:0;line-height:0">&nbsp;</div>` +
            table(cardRows + more),
          cta: { label: "Go To My Vault", href: `${base}/vault` },
          footnote: "Only free Welcome Pack cards are sold back this way, and only on accounts that haven't topped up. Cards from packs you paid for stay in your vault.",
        }),
        text: `${intro}\n\n${d.cards.map((t) => `- ${t}`).join("\n")}\n\nYour vault: ${base}/vault${tf}`,
      };
    }
    case "giveaway_won": {
      const d = data as EmailData["giveaway_won"];
      const card = d.kind === "card" && !d.substitute;
      const prize = card ? d.title : bits(d.bits ?? 0);
      const when = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric" }).format(new Date(d.day + "T12:00:00Z"));
      const img = d.image ? (d.image.startsWith("/") ? base + d.image : d.image) : null; // uploaded prize photos are site paths
      const intro = card
        ? `You won the ${when} Daily Giveaway. ${d.title} is already in your Vault. Ship it home free, keep it there, or sell it back for Cardbits.`
        : d.substitute
          ? `You won the ${when} Daily Giveaway. The prize card couldn't be delivered, so under the Official Rules we added ${bits(d.bits ?? 0)} (its full value) to your balance.`
          : `You won the ${d.mega ? "Christmas Eve Mega" : `${when} Daily`} Giveaway. We added ${bits(d.bits ?? 0)} to your balance.`;
      const preheader = `You won ${prize}.`;
      return {
        subject: `You Won The ${d.mega ? "Mega" : "Daily"} Giveaway: ${prize}`,
        preheader,
        html: layout({
          base,
          preheader,
          ...(card && img
            ? { showcase: [{ image: img, title: d.title, href: `${base}/vault` }] }
            : { hero: hero("cb-hero-cardbits-v2.jpg", "Latch stands under a shower of Cardbits.", `${base}/vault`) }),
          kicker: d.mega ? "Mega Giveaway Winner" : "Daily Giveaway Winner",
          heading: `You Won ${prize}`,
          intro: esc(intro),
          body: card ? small("Giveaway prize cards ship free. Request shipping from My Vault; we pack and send within 48 hours.") : "",
          cta: card ? { label: "Ship My Prize", href: `${base}/vault` } : { label: "Open A Pack", href: `${base}/packs` },
          cta2: { label: "Today's Giveaway", href: `${base}/?giveaway=open` },
          footnote: "No purchase necessary to enter or win. See the Official Rules at cardbit.com/official-rules.",
        }),
        text: `${intro}\n\n${card ? `Ship it free from My Vault: ${base}/vault\n` : ""}Official Rules: ${base}/official-rules${tf}`,
      };
    }
    case "leaderboard_prize": {
      // Redesign (Trevor, Dec 14 2026: "needs a massive overhaul"): newsletter standard. The ring they wear this week
      // as the hero; pill, "You Finished #N", the prize, the ladder and buttons are pictures
      // (design/site-email/make-leaderboard-art.py); live text is plain white or gray.
      const d = data as EmailData["leaderboard_prize"];
      const ring = d.rank === 1 ? "lb-champion" : d.rank <= 3 ? "lb-podium" : "lb-top10";
      const ringName = d.rank === 1 ? "Champion Ring" : d.rank <= 3 ? "Podium Ring" : "Top 10 Ring";
      const heading = `You Finished #${d.rank}: +${bits(d.bits)}`;
      const intro = `You finished #${d.rank} on the Cardbit Weekly Leaderboard for ${d.label}, and ${bits(d.bits)} are already in your balance.`;
      const preheader = `#${d.rank} on the Weekly Leaderboard for ${d.label}: +${bits(d.bits)} added, plus the ${ringName} this week.`;
      const headArt = d.rank >= 1 && d.rank <= 10 ? `cb-head-lb-${d.rank}.png` : null;
      return {
        subject: `You Finished #${d.rank} On The Weekly Leaderboard: +${bits(d.bits)}`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: hero(`cb-hero-${ring}.jpg`, `The ${ringName}, yours to wear on Cardbit this week.`, `${base}/leaderboard`),
          bakedHeading: !!headArt,
          heading,
          intro: esc(intro),
          body:
            (headArt
              ? `<a href="${base}/leaderboard" style="text-decoration:none"><img src="${img(base, headArt)}" width="536" alt="Weekly Leaderboard. You Finished #${d.rank}. +${esc(bits(d.bits))}. Added to your balance when the week closed." style="width:100%;max-width:536px;color:#ffffff;font-family:${H};font-size:24px"></a>` +
                `<div style="height:10px;font-size:0;line-height:0">&nbsp;</div>`
              : "") +
            table(
              row("Week", esc(d.label)) +
                row("Prize", esc(`+${bits(d.bits)}`), true) +
                row("New Balance", esc(bits(d.balanceBits)), true) +
                row("This Week", esc(`${ringName} unlocked`)),
            ) +
            `<div style="height:12px;font-size:0;line-height:0">&nbsp;</div>` +
            `<p style="margin:0;font-family:${B};font-size:15px;line-height:23px;color:#b6c4c5">Wear your ${esc(ringName)} all week: Rewards, then Customize, then Ring.</p>`,
          cta: { label: "Open A Pack", href: `${base}/packs` },
          cta2: { label: "See The Leaderboard", href: `${base}/leaderboard` },
          panels: [
            {
              title: "New Week, New Race",
              bakedTitle: true,
              base,
              body: `<a href="${base}/leaderboard" style="text-decoration:none"><img src="${img(base, "cb-lb-ladder.png")}" width="536" alt="New Week, New Race. This week's board is open. #1 wins 5,000 Cardbits, #2 3,000, #3 2,000, #4 and #5 1,000 each, #6 to #10 500 each." style="width:100%;max-width:536px;color:#ffffff;font-family:${H};font-size:22px"></a>`,
            },
          ],
          footnote: "Every Cardbit spent on paid packs counts toward your score. Demo Openings and free spins don't. No purchase necessary: see the Official Rules at cardbit.com/official-rules.",
        }),
        text: `${intro}\nNew balance: ${bits(d.balanceBits)}\nYou can wear the ${ringName} all week (Rewards > Customize > Ring).\n\nThis week's Leaderboard: ${base}/leaderboard\nOfficial Rules: ${base}/official-rules${tf}`,
      };
    }
    case "referral_paid": {
      const d = data as EmailData["referral_paid"];
      const intro = d.friend
        ? `Thanks for joining through a friend. We added ${bits(d.bits)} to your balance.`
        : `A friend you invited made their first purchase. We added ${bits(d.bits)} to your balance.`;
      const preheader = `${bits(d.bits)} added as a referral bonus.`;
      return {
        subject: `Referral Bonus: ${bits(d.bits)} Added`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: hero("cb-hero-cardbits-v2.jpg", "Latch stands under a shower of Cardbits.", `${base}/packs`),
          kicker: "Referral Bonus",
          heading: `${bits(d.bits)} Added`,
          headingHtml: `${accent(bits(d.bits))} Added`,
          intro: esc(intro),
          body: table(row("New Balance", esc(bits(d.balanceBits)), true)),
          cta: { label: "Open A Pack", href: `${base}/packs` },
          cta2: d.friend ? undefined : { label: "Invite More Friends", href: `${base}/account` },
          footnote: "Referral Cardbits are promotional and follow the Referral Terms in our Policies.",
        }),
        text: `${intro}\nBalance: ${bits(d.balanceBits)}${tf}`,
      };
    }
    case "money_alert": {
      const d = data as EmailData["money_alert"];
      const crit = d.lines.filter((l) => l.level === "critical").length;
      // Urgent lines first; a refused write changed nothing, so refusals alone never read as money leaking (Dec 17 2026).
      d.lines = [...d.lines].sort((a, b) => (a.level === b.level ? 0 : a.level === "critical" ? -1 : 1));
      const onlyRefused = !crit && d.lines.every((l) => l.text.startsWith("Refused"));
      // checkedAt arrives already formatted ("Dec 17, 9:34 PM CT"); an ISO time is formatted here.
      const checked = /^\d{4}-\d{2}-\d{2}T/.test(d.checkedAt) ? fmtDate(d.checkedAt) : d.checkedAt;
      const preheader = d.lines.map((l) => l.text).join(" · ").slice(0, 140);
      return {
        subject: `${crit ? "URGENT: " : ""}Cardbit ${onlyRefused ? "Safety Check" : "Money"} Alert (${d.lines.length} ${d.lines.length === 1 ? "issue" : "issues"})`,
        preheader,
        html: layout({
          base,
          preheader,
          kicker: "Staff Alert",
          heading: crit ? "Money Is Leaking: Check Now" : onlyRefused ? "Safety Check Blocked A Change" : "Pack Value Out Of Range",
          intro: `Checked ${esc(checked)}. ${onlyRefused ? "The pool safety check refused these changes, so nothing moved." : "Nothing was changed automatically except what the pool safety check refused."}`,
          noPromo: true,
          body:
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">` +
            d.lines
              .map((l) => `<tr><td valign="top" style="padding:0 0 10px;font-family:${B};font-size:16px;line-height:25px;color:#ffffff">${l.level === "critical" ? "URGENT: " : ""}${esc(l.text)}</td></tr>`)
              .join("") +
            `</table>` +
            `<p style="margin:8px 0 0;font-family:${B};font-size:16px;line-height:25px;color:#ffffff">Card Broker Pools: <a href="https://cardbit.cardbroker.app/staff/cardbit" style="color:#ffffff;text-decoration:underline">cardbit.cardbroker.app/staff/cardbit</a></p>`,
        }),
        text: `${d.lines.map((l) => (l.level === "critical" ? "URGENT: " : "") + l.text).join("\n")}\nChecked ${checked}${tf}`,
      };
    }
    case "grail_escape_alert": {
      const d = data as EmailData["grail_escape_alert"];
      const n = (v: number) => Math.max(0, v).toLocaleString("en-US");
      const lines = d.packs.map((p) =>
        p.capBits < p.minBits
          ? `${p.title}: tonight it can't take a card above its top chase (top chase ${n(p.topChaseBits)}, needs ${n(p.minBits)}+, +3% EV allows up to ${n(p.capBits)}).`
          : `${p.title}: list a card or ready slab worth ${n(p.minBits)} to ${n(p.capBits)} Cardbits (top chase ${n(p.topChaseBits)}).`,
      );
      const preheader = `No card fits tonight's Grail Escape. ${lines[0] ?? ""}`.slice(0, 140);
      return {
        subject: "Cardbit Staff Alert: No Card For Tonight's Grail Escape",
        preheader,
        html: layout({
          base,
          preheader,
          kicker: "Staff Alert",
          heading: "Grail Escape Needs A Card",
          intro: `No Card Shop single or ready Draft slab fits tonight's Grail Escape (${esc(d.startsAt)}). It will be skipped unless one is listed before the start. The card must be worth at least 15,000 Cardbits and 25% more than the pack's top chase, and add at most 3% to the pack's EV.`,
          noPromo: true,
          body:
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">` +
            lines.map((l) => `<tr><td valign="top" style="padding:0 0 10px;font-family:${B};font-size:16px;line-height:25px;color:#ffffff">${esc(l)}</td></tr>`).join("") +
            `</table>` +
            `<p style="margin:8px 0 0;font-family:${B};font-size:16px;line-height:25px;color:#ffffff">Card Broker: <a href="https://cardbit.cardbroker.app/staff/cardbit" style="color:#ffffff;text-decoration:underline">cardbit.cardbroker.app/staff/cardbit</a></p>`,
        }),
        text: `No card fits tonight's Grail Escape (${d.startsAt}).\n${lines.join("\n")}${tf}`,
      };
    }
    case "vault_export": {
      const d = data as EmailData["vault_export"];
      const n = `${d.cards.toLocaleString("en-US")} ${d.cards === 1 ? "Card" : "Cards"}`;
      const left = [d.slabs ? `${d.slabs} graded ${d.slabs === 1 ? "slab" : "slabs"}` : "", d.noId ? `${d.noId} ${d.noId === 1 ? "card" : "cards"} without a TCGplayer match` : ""].filter(Boolean).join(" and ");
      const ship = d.shipment ? String(d.shipment) : "";
      const what = ship ? "Shipment" : "Vault";
      const preheader = `Forward this email to import@getcollectr.com to add ${ship ? "these cards" : "your Vault"} to Collectr.`;
      const steps = [
        "Forward this email, with the file attached, to import@getcollectr.com.",
        "Send it from the email address on your Collectr account. If that's a different address, download the file and send it from there.",
        "Collectr adds the cards to your portfolio, usually in 2 to 3 business days.",
      ];
      return {
        subject: `Your ${what} File for Collectr (${n})`,
        preheader,
        html: layout({
          base,
          preheader,
          kicker: "My Vault",
          heading: `Your ${what} File Is Attached`,
          intro: `${esc(d.filename)} lists the ${esc(n.toLowerCase())} ${ship ? `in your shipment ${esc(ship)}` : "in your Vault"} with each card's TCGplayer product, printing, condition and language.`,
          body:
            // Numbered rows, not <ol>: Gmail dark mode darkens list numbers and the blend fix can't reach them.
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">` +
            steps
              .map(
                (t, i) =>
                  `<tr><td width="26" valign="top" style="padding:0 0 10px;font-family:${H};font-weight:800;font-size:16px;line-height:25px;color:#ffffff">${i + 1}.</td><td valign="top" style="padding:0 0 10px;font-family:${B};font-size:16px;line-height:25px;color:#ffffff">${esc(t)}</td></tr>`,
              )
              .join("") +
            `</table>` +
            small(`${left ? `Not in the file: ${esc(left)}. ` : ""}Other collection trackers that import TCGplayer or Collectr files can use it too. It's a snapshot, so ask for a new one from My Vault after new pulls. Collectr is a separate app with its own terms.`),
          cta: { label: "Go To My Vault", href: `${base}/vault` },
          footnote: "You asked for this file from My Vault on cardbit.com. Didn't ask for it? You can ignore this email.",
        }),
        text: `Your ${what.toLowerCase()} file for Collectr is attached (${d.filename}, ${n}${ship ? `, ${ship}` : ""}).\n\n1. ${steps[0]}\n2. ${steps[1]}\n3. ${steps[2]}\n\n${left ? `Not in the file: ${left}. ` : ""}Other trackers that import TCGplayer or Collectr files can use it too. Ask for a new one from My Vault after new pulls: ${base}/vault${tf}`,
        attachments: [{ filename: d.filename, content: Buffer.from(d.csv, "utf8").toString("base64"), contentType: "text/csv" }],
      };
    }
    case "gift_card": {
      const d = data as EmailData["gift_card"];
      const hi = d.recipientName ? `${d.recipientName}, ` : "";
      const preheader = `${d.fromName} sent you ${bits(d.bits)} to open packs on Cardbit.`;
      const redeem = `${base}/redeem?code=${encodeURIComponent(d.code)}`;
      const note = d.message
        ? `<div style="margin:0 0 18px;padding:16px 18px;border-left:3px solid ${BRAND.apricot};background:${BRAND.chip};border-radius:12px;font-family:${B};font-size:16px;line-height:25px;color:#ffffff"><p style="margin:0;font-family:${B};font-size:16px;line-height:25px;color:#ffffff">&ldquo;${esc(d.message)}&rdquo;</p><div style="margin-top:8px;font-family:${H};font-weight:800;font-size:14px;color:${BRAND.navy}">${esc(d.fromName)}</div></div>`
        : "";
      return {
        subject: `${d.fromName} Sent You a Cardbits Gift Card`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: { src: `${base}/site/assets/gift/${esc(d.design)}.jpg`, alt: "Cardbits Gift Card", href: redeem },
          kicker: "Gift Card",
          heading: `${bits(d.bits)} For You`,
          headingHtml: `${accent(bits(d.bits))} For You`,
          intro: `${esc(hi)}${esc(d.fromName)} sent you a Cardbits gift card. Use it to open mystery packs of Pokémon cards on Cardbit, keep the cards you pull in your Vault, or have them shipped to you.`,
          body:
            note +
            `<div style="font-family:${H};font-weight:800;font-size:13px;letter-spacing:.3px;color:${BRAND.label};margin-bottom:6px">Your Gift Card Code</div>` +
            `<div style="font-family:${H};font-weight:800;font-size:28px;letter-spacing:4px;color:${BRAND.navy};background:${BRAND.ivory};border:1px solid ${BRAND.line};border-radius:16px;padding:18px 0;text-align:center">${esc(d.code)}</div>` +
            small(`Worth ${esc(bits(d.bits))} (100 Cardbits = $1). Tap Redeem, sign in or create a free account, and the Cardbits land in your balance. The code never expires. Keep it private: anyone with the code can redeem it.`),
          cta: { label: "Redeem Gift Card", href: redeem },
          cta2: { label: "See How It Works", href: `${base}/help` },
          panels: [editionsPanel(base)],
          footnote: "Cardbit is for collectors 18 and older in the US (not available in HI, ID, NV, UT or WA). Gift card Cardbits are store credit: no cash value, not refundable to the recipient. Gift Card Terms are in our Policies.",
        }),
        text: `${hi}${d.fromName} sent you a Cardbits gift card worth ${bits(d.bits)}.${d.message ? `\n\n"${d.message}"\n— ${d.fromName}` : ""}\n\nYour code: ${d.code}\nRedeem: ${redeem}\n\nSign in or create a free account and the Cardbits land in your balance. The code never expires. Keep it private: anyone with the code can redeem it.\n\nCardbit is for collectors 18+ in the US (not available in HI, ID, NV, UT or WA).${tf}`,
      };
    }
    case "pack_gift": {
      const d = data as EmailData["pack_gift"];
      const hi = d.recipientName ? `${d.recipientName}, ` : "";
      const preheader = `${d.fromName} sent you a ${d.packName} of Pokémon cards to open on Cardbit.`;
      const note = d.message
        ? `<div style="margin:0 0 18px;padding:16px 18px;border-left:3px solid ${BRAND.apricot};background:${BRAND.chip};border-radius:12px;font-family:${B};font-size:16px;line-height:25px;color:#ffffff"><p style="margin:0;font-family:${B};font-size:16px;line-height:25px;color:#ffffff">&ldquo;${esc(d.message)}&rdquo;</p><div style="margin-top:8px;font-family:${H};font-weight:800;font-size:14px;color:${BRAND.navy}">${esc(d.fromName)}</div></div>`
        : "";
      return {
        subject: `${d.fromName} Sent You a ${d.packName}`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: { src: img(base, `cb-gift-${esc(d.slug)}.jpg`), alt: d.packName, href: d.link },
          kicker: "Gift Pack",
          heading: `A ${d.packName} For You`,
          intro: `${esc(hi)}${esc(d.fromName)} bought you a ${esc(d.packName)} on Cardbit. Open it online to see what Pokémon ${d.slug === "booster" ? "cards" : d.slug.endsWith("box") ? "items" : "card"} you get. Keep what you pull in your Vault, sell it back for Cardbits, or have it shipped to you.`,
          body:
            note +
            small(`Tap Open My Gift Pack, then sign in or create a free account. It's already paid for. Open it within ${d.days} days; after that the Cardbits go back to ${esc(d.fromName)}. Keep this email private: anyone with the link can open the pack.`),
          cta: { label: "Open My Gift Pack", href: d.link },
          cta2: { label: "See How It Works", href: `${base}/help` },
          footnote: "Cardbit is for collectors 18 and older in the US (not available in HI, ID, NV, UT or WA). Gift Pack Terms are in our Policies.",
        }),
        text: `${hi}${d.fromName} bought you a ${d.packName} on Cardbit.${d.message ? `\n\n"${d.message}"\n— ${d.fromName}` : ""}\n\nOpen it here: ${d.link}\n\nSign in or create a free account. It's already paid for. Open it within ${d.days} days; after that the Cardbits go back to ${d.fromName}. Keep this link private: anyone with it can open the pack.\n\nCardbit is for collectors 18+ in the US (not available in HI, ID, NV, UT or WA).${tf}`,
      };
    }
    case "gift_receipt": {
      const d = data as EmailData["gift_receipt"];
      const preheader = `Your ${bits(d.bits)} gift card for ${d.recipientEmail}.`;
      const when = d.held
        ? "We're double-checking this payment, which usually takes less than a day. The gift card is emailed as soon as it's verified."
        : d.deliverOn
          ? `It will be emailed to ${esc(d.recipientEmail)} on ${esc(d.deliverOn)} at about 9 AM Central.`
          : `It's on its way to ${esc(d.recipientEmail)} now.`;
      return {
        subject: `Receipt: ${bits(d.bits)} Gift Card`,
        preheader,
        html: layout({
          base,
          preheader,
          hero: hero("cb-hero-cardbits-v2.jpg", "Latch stands under a shower of Cardbits.", `${base}/gift-cards`),
          kicker: "Gift Card Receipt",
          heading: "Thanks For Your Gift",
          intro: when,
          body:
            table(
              (d.taxCents
                ? row("Gift Card", esc(usd(d.paidCents))) + row(d.taxLabel || "Sales Tax", esc(usd(d.taxCents))) + row("Total Paid", esc(usd(d.paidCents + d.taxCents)))
                : row("Paid", esc(usd(d.paidCents)))) +
                row("Payment", esc(d.paymentLabel)) +
                row("Recipient", esc(d.recipientEmail)) +
                row("Card", esc(d.maskedCode)) +
                row("Gift Card Value", esc(bits(d.bits)), true),
            ) + small(`Order ${esc(d.orderId)}. Gift cards are final sale and never expire. Typed the wrong email? Change it on your Gift Cards page before it's redeemed.`),
          cta: { label: "My Gift Cards", href: `${base}/gift-cards#mine` },
        }),
        text: `Thanks for your gift.\n\n${when.replace(/<[^>]+>/g, "")}\n\nPaid: ${usd(d.paidCents + (d.taxCents ?? 0))} (${d.paymentLabel})\nRecipient: ${d.recipientEmail}\nCard: ${d.maskedCode}\nValue: ${bits(d.bits)}\n\nOrder ${d.orderId}. Gift cards are final sale and never expire.\nMy Gift Cards: ${base}/gift-cards#mine${tf}`,
      };
    }
  }
  throw new Error(`Unknown email kind ${String(kind)}`);
}
