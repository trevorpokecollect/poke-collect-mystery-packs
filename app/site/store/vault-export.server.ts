// Vault export for Collectr and other trackers (Trevor, Dec 12 2026).
// Collectr has no API for adding cards to someone's portfolio. Its only import is a TCGplayer-format CSV the
// collector emails to Collectr (help page "Import / Export Your Collection"): Quantity, Name, Simple Name, Set,
// Card Number, Set Code, Printing, Condition, Language, Rarity, Product ID, where Product ID is TCGplayer's.
// TCGGO, MythicHub, CollectHolo and similar trackers read the same layout.
// Rows: the customer's cards in My Vault (status VAULTED, sealed-opening contents excluded like the Portfolio).
// Slabs are left out (the layout has no grade column) and so are copies without a TCGplayer product ID.
import type { PrismaClient, SiteCopy } from "@prisma/client";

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
      String(qty), c.name, c.name, c.setName, c.number, "", exportPrinting(c.finish), exportCondition(c.condition),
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

export async function vaultExport(db: PrismaClient, customerId: string): Promise<VaultExport> {
  const sealed = new Set(
    (await db.siteOpening.findMany({ where: { customerId, sealed: true }, select: { id: true } })).map((o) => o.id),
  );
  const copies = (
    await db.siteCopy.findMany({
      where: { ownerId: customerId, status: "VAULTED" },
      select: { tcgplayerId: true, name: true, setName: true, number: true, finish: true, condition: true, language: true, rarity: true, kind: true, openingId: true },
    })
  ).filter((c) => !c.openingId || !sealed.has(c.openingId));
  return collectrRows(copies);
}
