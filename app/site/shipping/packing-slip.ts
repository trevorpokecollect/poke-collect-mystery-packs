// Printable packing slip, sized for the Rollo 4x6 thermal printer (Trevor 2026-12-08: "build it around the rollo").
// Thermal heads print only solid black dots, so the slip is pure black on white: no fills of gray, no photos, no
// gradients, no thin hairlines. A long order simply continues onto the next 4x6 sheet (the table header repeats).
// Printed from Card Broker's Orders desk (intent "slip", opened from a blob URL) or the site's own staff desk.
// The customer keeps it, so the card list leads; the small Location code is for the packer (same B-R-S-C code as
// the sleeve labels). The logo and fonts are inlined as data URIs because the blob page has no cardbit.com origin.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import QRCode from "qrcode";
import type { PrismaClient, SiteShipment, SiteShipmentItem } from "@prisma/client";
import { esc, siteUrl, usd } from "../brand/html";
import type { Address } from "./shippo.server";
import { FAVICON_TAGS } from "../core/favicon";
import { isSlabSlot, slabAddress } from "../core/slab-shelf";
import { shelfAddress } from "../core/stock.server";

const SHIP_FROM = "Cardbit · 181 Hughes Road, Suite 5 · Madison, AL 35758";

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

/** The live header lockup (public/site/fast/brand-lockup.webp) traced to solid black rectangles: a raster logo
 *  comes out dithered on a thermal head, a vector one prints as solid black. Inlined as markup, read once. */
let logoSvg: string | null = null;
function thermalLogo() {
  if (logoSvg == null) {
    try {
      logoSvg = readFileSync(join(process.cwd(), "public", "site/assets/print/cardbit-logo-thermal.svg"), "utf8")
        .replace("<svg ", '<svg class="logo" role="img" aria-label="cardbit" ');
    } catch {
      logoSvg = "";
    }
  }
  return logoSvg;
}

/** "B1-R2-S7-C14" (Box, Row, Slot, Card), or "SB2-R2-S21" (Slab Box, Row, Slab): the code printed on the item's label. */
export function slipLocation(slot: number | null, pocket: number | null) {
  if (slot == null) return "—";
  // Slabs have their own shelf. Read as a singles slot, theirs printed a box that doesn't exist (Trevor, Dec 26 2026).
  if (isSlabSlot(slot)) {
    const s = slabAddress(slot);
    return `SB${s.box}-R${s.row}${pocket != null ? `-S${pocket}` : ""}`;
  }
  const a = shelfAddress(slot);
  return `B${a.box}-R${a.row}-S${a.rowSlot}${pocket != null ? `-C${pocket}` : ""}`;
}

/** Short order number customers can quote to support: CB- + last 8 of the shipment id. */
export const slipOrderNumber = (id: string) => `CB-${id.slice(-8).toUpperCase()}`;

const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" });

function feeText(s: SiteShipment) {
  if (s.feeKind === "FREE") return "Free";
  if (s.feeKind === "CARDBITS") return `${(s.feeBits || 600).toLocaleString("en-US")} Cardbits`;
  return usd(s.feeCents);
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

/** Card facts for the slip, read from the shipped copy (the item row keeps only the title). */
export type SlipCard = { name: string; setName: string; number: string; finish: string; language: string; condition: string; kind?: string; grader?: string | null; grade?: string | null };

/** copyId → card facts for every item on the shipment. Missing copies fall back to the item title. */
export async function slipCards(db: Pick<PrismaClient, "siteCopy">, s: { items: Pick<SiteShipmentItem, "copyId">[] }) {
  const ids = s.items.map((i) => i.copyId);
  if (!ids.length) return new Map<string, SlipCard>();
  const rows = await db.siteCopy.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, setName: true, number: true, finish: true, language: true, condition: true, kind: true, grader: true, grade: true },
  });
  return new Map<string, SlipCard>(rows.map((r) => [r.id, r]));
}

/** Second line under the card name: "Set · #Number · Finish · Condition" (+ Japanese when not English). */
export function slipDetail(c: SlipCard) {
  const lang = c.language && !/^en/i.test(c.language) ? c.language : "";
  const finish = c.finish && !/^normal$/i.test(c.finish) ? c.finish : "";
  const cond = c.kind === "slab" && c.grader ? `${c.grader} ${c.grade ?? ""}`.trim() : c.condition;
  return [c.setName, c.number ? `#${c.number}` : "", finish, lang, cond].filter(Boolean).join(" · ");
}

/** QR as crisp black squares (SVG, no anti-aliased raster for the thermal head to blur). */
export function qrSvg(text: string) {
  const q = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = q.modules.size;
  const quiet = 2;
  let d = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) if (q.modules.get(x, y)) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  }
  const w = n + quiet * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${w}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${w}" height="${w}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

export function packingSlipHtml(s: SiteShipment & { items: SiteShipmentItem[] }, now = new Date(), cards: Map<string, SlipCard> = new Map()) {
  const a = s.toAddress as unknown as Address;
  const items = [...s.items].sort(
    (x, y) => (x.slot ?? 1e9) - (y.slot ?? 1e9) || (x.pocket ?? 1e9) - (y.pocket ?? 1e9) || x.title.localeCompare(y.title),
  );
  const logo = thermalLogo();
  const outfit = inline("site/assets/cardbit-outfit-800-latin.woff2", "font/woff2");
  const atkinson = inline("site/fast/atkinson.woff2", "font/woff2");
  const count = items.length || s.cardCount;
  const order = slipOrderNumber(s.id);
  const url = `${siteUrl()}/shipments/${encodeURIComponent(s.id)}`;

  const rows = items
    .map((i, n) => {
      const c = cards.get(i.copyId);
      const t = c ? { name: c.name || splitTitle(i.title).name, detail: slipDetail(c) } : splitTitle(i.title);
      return `<tr><td class="n">${n + 1}</td><td class="card"><b>${esc(t.name)}</b>${t.detail ? `<span>${esc(t.detail)}</span>` : ""}<em>${esc(slipLocation(i.slot, i.pocket))}</em></td><td class="chk"><i></i></td></tr>`;
    })
    .join("");

  const addr = [a.name || s.toName, a.street1, a.street2, `${a.city ?? ""}, ${a.state ?? ""} ${a.zip ?? ""}`.trim()].filter(Boolean);
  const facts: [string, string][] = [
    ["Requested", day(s.createdAt)],
    ["Packed", day(s.shippedAt ?? now)],
    ["Shipping", feeText(s)],
  ];

  return `<!doctype html><html lang="en"><head><meta charset="utf-8">${FAVICON_TAGS}<title>Packing Slip ${esc(order)}</title>
<style>
${outfit ? `@font-face{font-family:'Outfit';font-weight:800;src:url(${outfit}) format('woff2')}` : ""}
${atkinson ? `@font-face{font-family:'Atkinson Hyperlegible Next';font-weight:200 800;src:url(${atkinson}) format('woff2')}` : ""}
@page{size:4in 6in;margin:0.16in 0.16in 0.18in}
*{box-sizing:border-box}
html,body{margin:0;background:#fff;color:#000}
body{font-family:'Atkinson Hyperlegible Next',Arial,sans-serif;font-size:9.5pt;line-height:1.25;-webkit-font-smoothing:none}
.h{font-family:'Outfit','Atkinson Hyperlegible Next',Arial,sans-serif;font-weight:800}
.sheet{width:3.68in;margin:0 auto}
header{display:flex;justify-content:space-between;align-items:center;gap:8px;padding-bottom:6px;border-bottom:2.5pt solid #000}
header .logo{display:block;height:0.36in;width:1.8in}
header .word{font-size:22pt}
header .doc{text-align:right}
header .doc small{display:block;font-size:7.5pt;letter-spacing:0.14em;text-transform:uppercase;font-weight:800}
header .doc .num{font-size:12.5pt;line-height:1.1}
.top{display:flex;gap:10px;padding:7px 0 6px;border-bottom:1pt solid #000}
.to{flex:1;min-width:0}
.lbl{font-family:'Outfit',Arial,sans-serif;font-weight:800;font-size:7pt;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:2px}
.to .addr{font-size:9.5pt;line-height:1.3}
.to .addr b{font-size:10.5pt}
.facts{margin-top:5px;display:grid;grid-template-columns:auto 1fr;gap:0 8px;font-size:8pt}
.facts dt{font-weight:700} .facts dd{margin:0}
.qr{width:0.98in;text-align:center;flex:none}
.qr svg{display:block;width:0.98in;height:0.98in}
.qr p{margin:2px 0 0;font-size:6.8pt;line-height:1.15;font-weight:700}
table{width:100%;border-collapse:collapse;margin-top:2px}
thead th{font-family:'Outfit',Arial,sans-serif;font-weight:800;font-size:7pt;letter-spacing:0.12em;text-transform:uppercase;text-align:left;padding:5px 2px 3px;border-bottom:1.5pt solid #000}
thead th.chk{text-align:center} thead th .ord{float:right;letter-spacing:0.04em}
tbody tr{break-inside:avoid;page-break-inside:avoid}
tbody td{padding:4px 2px;border-bottom:0.75pt solid #000;vertical-align:top}
td.n{width:20px;font-family:'Outfit',Arial,sans-serif;font-weight:800;font-size:8.5pt;padding-top:5px}
td.card b{display:block;font-size:10pt;line-height:1.2}
td.card span{display:block;font-size:8pt;margin-top:1px}
td.card em{display:block;font-style:normal;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:7pt;margin-top:1px}
td.chk{width:22px;text-align:center;padding-top:5px} td.chk i{display:inline-block;width:11px;height:11px;border:1.25pt solid #000}
.total{display:flex;justify-content:space-between;align-items:baseline;padding:5px 2px 0;font-weight:700;font-size:9pt}
.total b{font-family:'Outfit',Arial,sans-serif;font-size:13pt}
.end{margin-top:8px;border:1.5pt solid #000;padding:6px 8px;break-inside:avoid;page-break-inside:avoid}
.end .h{font-size:11pt;margin-bottom:2px}
.end p{margin:0;font-size:8pt;line-height:1.3}
.packed{display:flex;gap:10px;margin-top:8px;font-size:7.5pt;font-weight:700}
.packed span{flex:1;display:flex;gap:4px;align-items:flex-end} .packed span i{flex:1;border-bottom:1pt solid #000;height:10px}
footer{margin-top:6px;text-align:center;font-size:7pt}
@media screen{body{background:#d9dce1;padding:24px} .sheet{width:4in;min-height:6in;background:#fff;padding:0.16in;box-shadow:0 4px 18px rgba(0,0,0,.25)}}
</style></head><body><div class="sheet">
<header>
  <div>${logo || `<span class="h word">cardbit</span>`}</div>
  <div class="doc"><small>Packing Slip</small><div class="h num">${esc(order)}</div></div>
</header>
<section class="top">
  <div class="to"><div class="lbl">Ship To</div><div class="addr"><b>${esc(addr[0] ?? "")}</b>${addr.slice(1).map((l) => `<br>${esc(l)}`).join("")}</div>
    <dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div>
  <div class="qr">${qrSvg(url)}<p>Scan to view your shipment</p></div>
</section>
<table><thead><tr><th>#</th><th>Card<span class="ord">${esc(order)}</span></th><th class="chk"></th></tr></thead><tbody>${rows}</tbody></table>
<div class="total"><span>Total Cards</span><b>${count}</b></div>
<section class="end">
  <div class="h">Thanks for Collecting With Cardbit</div>
  <p>These are the exact cards from your Vault, checked and packed by hand. Something not right? Email <b>support@cardbit.com</b> with order <b>${esc(order)}</b>.</p>
  <div class="packed"><span>Packed <i></i></span><span>Checked <i></i></span></div>
</section>
<footer>cardbit.com · @cardbitshop · ${esc(SHIP_FROM)}</footer>
</div></body></html>`;
}
