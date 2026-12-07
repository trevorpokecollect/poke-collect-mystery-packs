// Printable packing slip (Trevor 2026-12-07: "high end, better looking, shows our logo, very professional").
// One letter page per ~14 cards, printed from Card Broker's Orders desk (intent "slip", opened from a blob URL)
// or the site's own staff desk. The customer keeps it, so the card list leads; the small Location column is
// for the packer (same B-R-S-C code as the sleeve labels). The logo and fonts are inlined as data URIs because
// the blob page has no cardbit.com origin to load them from.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SiteShipment, SiteShipmentItem } from "@prisma/client";
import { BRAND, esc, usd } from "../brand/html";
import type { Address } from "./shippo.server";
import { FAVICON_TAGS } from "../core/favicon";
import { shelfAddress } from "../core/stock.server";

const CYAN = "#00E7E2"; // the emblem's accent, used only for bars and rules (too light for text on white)
const SHIP_FROM = ["Cardbit", "181 Hughes Road, Suite 5", "Madison, AL 35758"];

const assetCache = new Map<string, string>();
/** public/ file → data URI, read once. "" when the file is missing (the slip still prints, without it). */
function inline(rel: string, mime: string) {
  if (!assetCache.has(rel)) {
    let uri = "";
    try {
      uri = `data:${mime};base64,${readFileSync(join(process.cwd(), "public", rel)).toString("base64")}`;
    } catch {
      uri = "";
    }
    assetCache.set(rel, uri);
  }
  return assetCache.get(rel)!;
}

/** "B1-R2-S7-C14" (Box, Row, Slot, Card): the code printed on the sleeve label. */
export function slipLocation(slot: number | null, pocket: number | null) {
  if (slot == null) return "—";
  const a = shelfAddress(slot);
  return `B${a.box}-R${a.row}-S${a.rowSlot}${pocket != null ? `-C${pocket}` : ""}`;
}

/** Short order number customers can quote to support: CB- + last 8 of the shipment id. */
export const slipOrderNumber = (id: string) => `CB-${id.slice(-8).toUpperCase()}`;

const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" });

function feeText(s: SiteShipment) {
  if (s.feeKind === "FREE") return "Free";
  if (s.feeKind === "CARDBITS") return `${(s.feeBits || 600).toLocaleString("en-US")} Cardbits`;
  return usd(s.feeCents || 600);
}

/** "Dhelmise - 091/084 · Holofoil (ME05: Pitch Black)" or "Surfing Pikachu V 008/025 · Holofoil (Celebrations)" → name + detail line. */
export function splitTitle(title: string) {
  const parts = title.split(/ - | · /);
  let name = parts[0] ?? title;
  const rest = parts.slice(1);
  // Some titles carry the number on the name ("Surfing Pikachu V 008/025 - Holofoil (Celebrations)").
  const num = /^(.*\S)\s+([A-Z]{0,4}\d+[A-Za-z]?\/[A-Z]{0,4}\d+)$/.exec(name);
  if (num) {
    name = num[1];
    rest.unshift(num[2]);
  }
  return { name, detail: rest.join(" · ") };
}

export function packingSlipHtml(s: SiteShipment & { items: SiteShipmentItem[] }, now = new Date()) {
  const a = s.toAddress as unknown as Address;
  const items = [...s.items].sort(
    (x, y) => (x.slot ?? 1e9) - (y.slot ?? 1e9) || (x.pocket ?? 1e9) - (y.pocket ?? 1e9) || x.title.localeCompare(y.title),
  );
  const logo = inline("site/assets/email/cardbit-email-logo.png", "image/png");
  const outfit = inline("site/assets/cardbit-outfit-800-latin.woff2", "font/woff2");
  const atkinson = inline("site/fast/atkinson.woff2", "font/woff2");
  const count = items.length || s.cardCount;
  const order = slipOrderNumber(s.id);

  const rows = items
    .map((i, n) => {
      const t = splitTitle(i.title);
      const img = i.image ? `<img src="${esc(i.image)}" alt="">` : `<span class="noimg"></span>`;
      return `<tr><td class="n">${n + 1}</td><td class="img">${img}</td><td class="card"><strong>${esc(t.name)}</strong>${t.detail ? `<span>${esc(t.detail)}</span>` : ""}</td><td class="loc">${esc(slipLocation(i.slot, i.pocket))}</td><td class="chk"><span class="box"></span></td></tr>`;
    })
    .join("");

  const carrier = [s.carrier ? s.carrier.toUpperCase() : "", s.service ?? ""].filter(Boolean).join(" ");
  const facts: [string, string][] = [
    ["Requested", day(s.createdAt)],
    ["Packed", day(s.shippedAt ?? now)],
    ...(carrier ? ([["Ship Via", carrier]] as [string, string][]) : []),
    ...(s.trackingNumber ? ([["Tracking", s.trackingNumber]] as [string, string][]) : []),
    ["Shipping Paid", feeText(s)],
  ];
  const addr = [a.name || s.toName, a.street1, a.street2, `${a.city ?? ""}, ${a.state ?? ""} ${a.zip ?? ""}`.trim()].filter(Boolean);

  return `<!doctype html><html lang="en"><head><meta charset="utf-8">${FAVICON_TAGS}<title>Packing Slip ${esc(order)}</title>
<style>
${outfit ? `@font-face{font-family:'Outfit';font-weight:800;src:url(${outfit}) format('woff2')}` : ""}
${atkinson ? `@font-face{font-family:'Atkinson Hyperlegible Next';font-weight:200 800;src:url(${atkinson}) format('woff2')}` : ""}
@page{size:letter;margin:0.45in 0.5in}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:${BRAND.body};color:${BRAND.ink};margin:0;font-size:12px;line-height:1.4;background:#fff}
.sheet{max-width:7.5in;margin:0 auto}
.h{font-family:${BRAND.heading};font-weight:800;letter-spacing:-0.01em}
.eyebrow{font-family:${BRAND.heading};font-weight:800;font-size:9.5px;letter-spacing:0.16em;text-transform:uppercase;color:${BRAND.muted}}
header{display:flex;justify-content:space-between;align-items:flex-end;padding-bottom:14px}
header .logo img{height:44px;width:auto;display:block}
header .logo .word{font-family:${BRAND.heading};font-weight:800;font-size:34px;color:${BRAND.navy}}
header .logo p{margin:6px 0 0;font-size:10.5px;color:${BRAND.muted}}
header .doc{text-align:right}
header .doc .h{font-size:26px;color:${BRAND.navy};margin:2px 0 0;line-height:1.1}
header .doc .num{font-family:${BRAND.heading};font-weight:800;font-size:13px;color:${BRAND.navy};margin-top:4px}
.rule{height:4px;border-radius:2px;background:linear-gradient(90deg,${BRAND.navy} 0 72%,${CYAN} 72% 100%);margin-bottom:18px}
.panels{display:grid;grid-template-columns:1.05fr 1fr 1.25fr;gap:12px;margin-bottom:20px}
.panel{border:1px solid ${BRAND.line};border-radius:10px;padding:12px 14px;background:#fff}
.panel .eyebrow{margin-bottom:6px}
.panel .addr{font-size:12.5px;line-height:1.45}
.panel .addr strong{font-size:13.5px;color:${BRAND.navy}}
.facts{display:grid;grid-template-columns:auto 1fr;gap:3px 12px;font-size:11.5px}
.facts dt{color:${BRAND.muted}} .facts dd{margin:0;text-align:right;font-weight:700;color:${BRAND.navy};white-space:nowrap} .facts dd.trk{font-size:10.5px;letter-spacing:-0.01em}
.ship-to{background:${BRAND.ivory};border-color:${BRAND.ivory}}
table{width:100%;border-collapse:separate;border-spacing:0}
thead th{font-family:${BRAND.heading};font-weight:800;font-size:9.5px;letter-spacing:0.14em;text-transform:uppercase;color:#fff;background:${BRAND.navy};text-align:left;padding:8px 8px}
thead th:first-child{border-radius:8px 0 0 8px;padding-left:12px} thead th:last-child{border-radius:0 8px 8px 0;text-align:center}
tbody tr{break-inside:avoid;page-break-inside:avoid}
tbody td{border-bottom:1px solid ${BRAND.line};padding:7px 8px;vertical-align:middle}
tbody tr:nth-child(even) td{background:#FCFBF8}
td.n{width:34px;padding-left:12px;color:${BRAND.muted};font-family:${BRAND.heading};font-weight:800;font-size:11px}
td.img{width:46px} td.img img,td.img .noimg{display:block;width:32px;height:45px;object-fit:cover;border-radius:3px;background:${BRAND.ivory};box-shadow:0 0 0 1px ${BRAND.line}}
td.card strong{display:block;font-size:12.5px;color:${BRAND.navy}} td.card span{display:block;font-size:10.5px;color:${BRAND.muted};margin-top:1px}
td.loc{width:110px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:10px;color:${BRAND.muted};white-space:nowrap}
td.chk{width:40px;text-align:center} .box{display:inline-block;width:13px;height:13px;border:1.5px solid ${BRAND.navy};border-radius:3px}
th.loc{width:110px}
.total{display:flex;justify-content:flex-end;gap:18px;align-items:baseline;padding:10px 12px 0;font-size:11.5px;color:${BRAND.muted}}
.total b{font-family:${BRAND.heading};font-weight:800;font-size:16px;color:${BRAND.navy}}
.bottom{display:grid;grid-template-columns:1.6fr 1fr;gap:12px;margin-top:22px;break-inside:avoid;page-break-inside:avoid}
.thanks{border-radius:10px;padding:14px 16px;background:${BRAND.ivory};border-left:4px solid ${CYAN}}
.thanks .h{font-size:16px;color:${BRAND.navy};margin:0 0 4px}
.thanks p{margin:0 0 6px;font-size:11.5px} .thanks p:last-child{margin:0}
.qc{border:1px solid ${BRAND.line};border-radius:10px;padding:12px 14px}
.qc .line{display:flex;align-items:flex-end;gap:8px;margin-top:12px;font-size:10.5px;color:${BRAND.muted}}
.qc .line i{flex:1;border-bottom:1px solid ${BRAND.muted};height:14px}
footer{margin-top:22px;padding-top:10px;border-top:1px solid ${BRAND.line};display:flex;justify-content:space-between;font-size:10px;color:${BRAND.muted}}
footer b{color:${BRAND.navy}}
@media screen{body{background:#EEF0F4;padding:24px} .sheet{background:#fff;padding:0.45in 0.5in;border-radius:6px;box-shadow:0 6px 24px rgba(23,33,59,.12)}}
</style></head><body><div class="sheet">
<header>
  <div class="logo">${logo ? `<img src="${logo}" alt="cardbit">` : `<span class="word">cardbit</span>`}<p>Hosted by Poke-Collect.</p></div>
  <div class="doc"><div class="eyebrow">Packing Slip</div><div class="h">Your Cards Are Here</div><div class="num">Order ${esc(order)}</div></div>
</header>
<div class="rule"></div>
<section class="panels">
  <div class="panel ship-to"><div class="eyebrow">Ship To</div><div class="addr"><strong>${esc(addr[0] ?? "")}</strong>${addr.slice(1).map((l) => `<br>${esc(l)}`).join("")}</div></div>
  <div class="panel"><div class="eyebrow">Shipped From</div><div class="addr"><strong>${esc(SHIP_FROM[0])}</strong>${SHIP_FROM.slice(1).map((l) => `<br>${esc(l)}`).join("")}</div></div>
  <div class="panel"><div class="eyebrow">Shipment</div><dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd${k === "Tracking" ? ' class="trk"' : ""}>${esc(v)}</dd>`).join("")}</dl></div>
</section>
<table><thead><tr><th>#</th><th></th><th>Card</th><th class="loc">Location</th><th>Packed</th></tr></thead><tbody>${rows}</tbody></table>
<div class="total"><span>Total Cards</span><b>${count}</b></div>
<section class="bottom">
  <div class="thanks"><div class="h">Thanks for Collecting With Cardbit</div>
    <p>These are the exact cards from your Vault, checked and packed by hand. Every card is guaranteed authentic.</p>
    <p>Something not right? Email <b>support@cardbit.com</b> with order <b>${esc(order)}</b> and we'll help.</p></div>
  <div class="qc"><div class="eyebrow">Packed With Care</div><div class="line">Packed By <i></i></div><div class="line">Checked By <i></i></div></div>
</section>
<footer><span><b>cardbit.com</b> · support@cardbit.com</span><span>Instagram &amp; Facebook @cardbitshop</span></footer>
</div></body></html>`;
}
