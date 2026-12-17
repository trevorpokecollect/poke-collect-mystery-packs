// Vault export for Collectr and other trackers (Trevor, Dec 12 2026).
// Collectr has no API for adding cards to someone's portfolio. Its only import is a TCGplayer-format CSV the
// collector emails to Collectr (help page "Import / Export Your Collection"): Quantity, Name, Simple Name, Set,
// Card Number, Set Code, Printing, Condition, Language, Rarity, Product ID, where Product ID is TCGplayer's.
// TCGGO, MythicHub, CollectHolo and similar trackers read the same layout.
// Rows: the customer's cards in My Vault (status VAULTED, sealed-opening contents excluded like the Portfolio).
// Slabs are left out (the layout has no grade column) and so are copies without a TCGplayer product ID.
// Dec 15 2026 (Trevor, after a collector's export came back empty because all 57 of his cards were on a ship request):
// the collector picks the source, either the cards in My Vault or the cards on one of their shipments (waiting to ship,
// on the way or delivered). A copy with no TCGplayer ID of its own takes it from its TCGplayer picture
// (product-images.tcgplayer.com/.../<id>.jpg) or from another copy of the same printing that has one.
import type { PrismaClient, SiteCopy } from "@prisma/client";
import { tcgplayerIdFromImage } from "../../lib/price-guide.server";
import { brokerFetch, type CatalogFetch } from "../engage/catalog.server";

export const COLLECTR_COLUMNS = [
  "Quantity", "Name", "Simple Name", "Set", "Card Number", "Set Code", "Printing", "Condition", "Language", "Rarity", "Product ID",
] as const;

const CONDITIONS: Record<string, string> = {
  nm: "Near Mint", "near mint": "Near Mint",
  lp: "Lightly Played", "lightly played": "Lightly Played",
  mp: "Moderately Played", "moderately played": "Moderately Played",
  hp: "Heavily Played", "heavily played": "Heavily Played",
  dmg: "Damaged", damaged: "Damaged",
};
const LANGUAGES: Record<string, string> = { en: "English", english: "English", ja: "Japanese", jp: "Japanese", japanese: "Japanese" };

export const exportCondition = (v: string | null | undefined) => CONDITIONS[String(v ?? "").trim().toLowerCase()] ?? String(v ?? "").trim();
export const exportLanguage = (v: string | null | undefined) => LANGUAGES[String(v ?? "").trim().toLowerCase()] ?? String(v ?? "").trim();
// "Normal", "Holofoil", "Reverse Holofoil", "1st Edition Holofoil": TCGplayer's own printing names, kept; only the case is fixed.
const exportPrinting = (v: string | null | undefined) => String(v ?? "").trim().replace(/\b[a-z]/g, (c) => c.toUpperCase()) || "Normal";

type Copy = Pick<SiteCopy, "tcgplayerId" | "name" | "setName" | "number" | "finish" | "condition" | "language" | "rarity" | "kind">;

// TCGplayer's own product names carry the number ("Pikachu - 048/128"); its Simple Name drops it.
export const simpleName = (name: string) => String(name ?? "").replace(/\s+-\s+[^-]*\d[^-]*$/, "").trim() || String(name ?? "").trim();

export type VaultExport = { rows: string[][]; included: number; skipped: { slabs: number; noId: number } };

export function collectrRows(copies: Copy[]): VaultExport {
  const groups = new Map<string, { copy: Copy; qty: number }>();
  const skipped = { slabs: 0, noId: 0 };
  for (const c of copies) {
    if (c.kind === "slab") { skipped.slabs++; continue; }
    if (!c.tcgplayerId) { skipped.noId++; continue; }
    const k = [c.tcgplayerId, exportPrinting(c.finish), exportCondition(c.condition), exportLanguage(c.language)].join("|");
    const g = groups.get(k);
    if (g) g.qty++;
    else groups.set(k, { copy: c, qty: 1 });
  }
  const rows = [...groups.values()]
    .sort((a, b) => a.copy.setName.localeCompare(b.copy.setName) || a.copy.name.localeCompare(b.copy.name))
    .map(({ copy: c, qty }) => [
      String(qty), c.name, simpleName(c.name), c.setName, c.number, "", exportPrinting(c.finish), exportCondition(c.condition),
      exportLanguage(c.language), c.rarity ?? "", String(c.tcgplayerId),
    ]);
  return { rows, included: rows.reduce((s, r) => s + Number(r[0]), 0), skipped };
}

// RFC 4180 quoting, plus a leading apostrophe on cells a spreadsheet would run as a formula.
const cell = (v: string) => {
  const s = /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export const toCsv = (rows: string[][]) => [[...COLLECTR_COLUMNS], ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

// What the file lists: "vault" = My Vault (VAULTED); a shipment id = that shipment's cards (SHIP_LOCKED or SHIPPED on it).
export type ExportSource = "vault" | { shipmentId: string };
export class ExportSourceMissing extends Error {}

const TCG_IMAGE = /^https:\/\/(product-images|tcgplayer-cdn)\.tcgplayer\.com\//i;
type Row = Copy & { game: string; image: string | null; openingId: string | null };

// Fill a missing TCGplayer ID from the card's TCGplayer picture, else from another copy of the same printing.
export async function fillTcgplayerIds(db: Pick<PrismaClient, "siteCopy">, copies: Row[]): Promise<Row[]> {
  const out = copies.map((c) => (c.tcgplayerId || !c.image || !TCG_IMAGE.test(c.image) ? c : { ...c, tcgplayerId: tcgplayerIdFromImage(c.image) }));
  const missing = out.filter((c) => !c.tcgplayerId && c.kind !== "slab");
  if (!missing.length) return out;
  const key = (c: { game: string; setName: string; number: string; finish: string; language: string }) => [c.game, c.setName, c.number, c.finish, c.language].join("|");
  const found = new Map<string, number>();
  const twins = await db.siteCopy.findMany({
    where: { tcgplayerId: { not: null }, OR: [...new Map(missing.map((c) => [key(c), { game: c.game, setName: c.setName, number: c.number, finish: c.finish, language: c.language }])).values()] },
    select: { game: true, setName: true, number: true, finish: true, language: true, tcgplayerId: true },
    distinct: ["game", "setName", "number", "finish", "language", "tcgplayerId"],
    take: 2000,
  });
  // Two different IDs for one printing = unsure, so leave it out rather than guess.
  const seen = new Map<string, Set<number>>();
  for (const t of twins) { const k = key(t); if (!seen.has(k)) seen.set(k, new Set()); seen.get(k)!.add(t.tcgplayerId as number); }
  for (const [k, ids] of seen) if (ids.size === 1) found.set(k, [...ids][0]);
  return out.map((c) => (c.tcgplayerId || !found.has(key(c)) ? c : { ...c, tcgplayerId: found.get(key(c))! }));
}

// Collectr checks (Trevor, Dec 17 2026: "make sure it makes it right for collectr"). Collectr imports only TCGplayer
// files and matches every row by TCGplayer Product ID. Each row is checked against Card Broker's catalog (the same
// TCGplayer product data listings come from): name, set (TCGplayer group), number, rarity and language come from the
// product itself, so a Japanese set is always marked Japanese. A copy still missing its ID is matched there by set and
// number (leading zeros ignored, the regular card over Pokemon Center / Glossy versions). If Card Broker can't answer,
// the file uses the copy's own data, which already carries the Product ID.
type CatalogCard = { name: string; setName: string; number: string | null; printing: string; language: string; rarity: string | null; tcgplayerId: number | null };
const catalogCache = new Map<string, { at: number; cards: CatalogCard[] }>();
const CATALOG_TTL = 6 * 3600_000;
const normNo = (v: string | null | undefined) => String(v ?? "").trim().toLowerCase().split("/")[0].replace(/^0+(?=\w)/, "");
const sameText = (a: string | null | undefined, b: string | null | undefined) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
const searchQ = (c: { number: string; setName: string }) => `${String(c.number).trim()} ${c.setName}`.trim().slice(0, 80);
const VARIANT = /pokemon center|pok\u00e9mon center|glossy|staff|prerelease/i;

export async function checkWithCatalog<T extends Row>(copies: T[], fetcher: CatalogFetch | null, budgetMs = 8000): Promise<T[]> {
  if (!fetcher || !copies.length) return copies;
  const until = Date.now() + budgetMs;
  let down = false;
  const ask = async (path: string): Promise<CatalogCard[] | null> => {
    const hit = catalogCache.get(path);
    if (hit && Date.now() - hit.at < CATALOG_TTL) return hit.cards;
    if (down || Date.now() > until) return null;
    try {
      const cards = ((await fetcher(path)).cards ?? []) as CatalogCard[];
      if (catalogCache.size > 5000) catalogCache.clear();
      catalogCache.set(path, { at: Date.now(), cards });
      return cards;
    } catch {
      down = true; // one failure: use the copies' own data for the rest instead of waiting on every card
      return null;
    }
  };
  const byId = new Map<number, CatalogCard[] | null>();
  const ids = [...new Set(copies.map((c) => c.tcgplayerId).filter((v): v is number => !!v))];
  for (let i = 0; i < ids.length; i += 6)
    await Promise.all(ids.slice(i, i + 6).map(async (id) => byId.set(id, await ask("/internal/cardbit-catalog?tcgplayerId=" + id))));
  const bySearch = new Map<string, CatalogCard[] | null>();
  for (const c of copies) {
    if (c.tcgplayerId || c.kind === "slab" || !c.number) continue;
    const q = searchQ(c);
    if (!bySearch.has(q)) bySearch.set(q, await ask("/internal/cardbit-catalog?q=" + encodeURIComponent(q)));
  }
  const apply = (c: T, p: CatalogCard): T => ({
    ...c,
    tcgplayerId: p.tcgplayerId ?? c.tcgplayerId,
    name: p.name || c.name,
    setName: p.setName || c.setName,
    number: p.number || c.number,
    rarity: p.rarity || c.rarity,
    language: p.language || c.language,
  });
  return copies.map((c) => {
    if (c.kind === "slab") return c;
    if (c.tcgplayerId) {
      const found = byId.get(c.tcgplayerId);
      if (!found?.length) return c;
      const p = found.find((x) => sameText(x.printing, c.finish)) ?? found[0];
      return apply(c, p);
    }
    const found = bySearch.get(searchQ(c));
    const same = (found ?? []).filter((x) => x.tcgplayerId && sameText(x.setName, c.setName) && normNo(x.number) === normNo(c.number));
    const printing = same.filter((x) => sameText(x.printing, c.finish));
    const pool = (printing.length ? printing : same).filter((x) => !VARIANT.test(x.name));
    const pick = (pool.length ? pool : printing.length ? printing : same);
    // Only a single product (or one regular card) counts; two different products = unsure, leave it out.
    const products = new Set(pick.map((x) => x.tcgplayerId));
    return products.size === 1 ? apply(c, pick[0]) : c;
  });
}

const SELECT = { tcgplayerId: true, name: true, setName: true, number: true, finish: true, condition: true, language: true, rarity: true, kind: true, openingId: true, game: true, image: true } as const;

export async function vaultExport(db: PrismaClient, customerId: string, source: ExportSource = "vault", catalog: CatalogFetch | null = defaultCatalog()): Promise<VaultExport> {
  let where: object = { ownerId: customerId, status: "VAULTED" };
  if (source !== "vault") {
    const ship = await db.siteShipment.findFirst({ where: { id: source.shipmentId, customerId, status: { not: "CANCELED" } }, select: { id: true } });
    if (!ship) throw new ExportSourceMissing("That shipment isn't on your account.");
    where = { ownerId: customerId, orderId: ship.id, status: { in: ["SHIP_LOCKED", "SHIPPED"] } };
  }
  const sealed = new Set(
    (await db.siteOpening.findMany({ where: { customerId, sealed: true }, select: { id: true } })).map((o) => o.id),
  );
  const copies = (await db.siteCopy.findMany({ where, select: SELECT })).filter((c) => !c.openingId || !sealed.has(c.openingId));
  return collectrRows(await checkWithCatalog(await fillTcgplayerIds(db, copies), catalog));
}
function defaultCatalog(): CatalogFetch | null {
  if (process.env.VITEST || process.env.SITE_EXPORT_CATALOG === "off") return null;
  const key = process.env.CARDBIT_SITE_INTAKE_SECRET;
  return key && key.length >= 32 ? brokerFetch() : null;
}

// The shipments the collector can export: every one that still holds their cards, newest first.
export type ExportShipment = { id: string; name: string; at: string; status: string; cards: number };
export async function exportShipments(db: PrismaClient, customerId: string): Promise<ExportShipment[]> {
  const ships = await db.siteShipment.findMany({
    where: { customerId, status: { not: "CANCELED" } },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, status: true, createdAt: true },
  });
  if (!ships.length) return [];
  const counts = await db.siteCopy.groupBy({
    by: ["orderId"],
    where: { ownerId: customerId, orderId: { in: ships.map((s) => s.id) }, status: { in: ["SHIP_LOCKED", "SHIPPED"] } },
    _count: { _all: true },
  });
  const n = new Map(counts.map((c) => [c.orderId, c._count._all]));
  return ships
    .filter((s) => (n.get(s.id) ?? 0) > 0)
    .map((s) => ({
      id: s.id,
      // Same name the Shipments page shows.
      name: "Parcel · " + s.id.replace(/[^a-z0-9]/gi, "").slice(-6).toUpperCase(),
      at: s.createdAt.toISOString(),
      status: shipState(s.status),
      cards: n.get(s.id) ?? 0,
    }));
}
const shipState = (s: string) =>
  ({ DELIVERED: "Delivered", IN_TRANSIT: "On the Way", RETURNED: "Returned", EXCEPTION: "Carrier Problem" })[s] ?? (s === "LABEL_PURCHASED" ? "Label Made" : "Waiting to Ship");
