// Tests only: pull fates worked out one event at a time, the plain way to read the rules in pull-fates.server.ts. The live
// view does the same in one database query; fast-feeds.integration.test.ts checks that both give the same counts.
import { FATE_BANDS, type Fate, type FateCounts, type FateRow } from "./pull-fates.server";

const HELD = ["VAULTED", "SHIP_LOCKED", "SHIPPED"];

export type Pull = { copyId: string; at: Date; free: boolean };
export type CopyEvent = { copyId: string; fromStatus: string | null; toStatus: string; reason: string; at: Date };

const empty = (): FateCounts => ({ pulls: 0, valueBits: 0, soldBack: 0, shipped: 0, shipping: 0, held: 0, soldBackBits: 0 });
export const bandOf = (bits: number) => [...FATE_BANDS].reverse().find((b) => bits >= b.min)!.id;

/** The fate of one pull from its copy's later events (sorted, after the pull). null = dropped (reversal/staff move). Pure. */
export function fateOf(after: CopyEvent[]): { fate: Fate; bits: number } | null {
  let state: "held" | "shipping" = "held";
  for (const e of after) {
    const from = e.fromStatus ?? "";
    if (e.toStatus === "VAULTED" && !HELD.includes(from)) break; // the copy's next delivery: this pull ended earlier
    if (HELD.includes(from) && !HELD.includes(e.toStatus)) {
      const m = /^buyback (\d+) Cardbits/.exec(e.reason);
      if (m) return { fate: "soldBack", bits: Number(m[1]) };
      if (state === "shipping") return { fate: "shipped", bits: 0 }; // swapped out or returned package
      return null; // staff reversal or other move back to stock
    }
    if (e.toStatus === "SHIPPED") return { fate: "shipped", bits: 0 };
    if (e.toStatus === "SHIP_LOCKED") state = "shipping";
    else if (e.toStatus === "VAULTED" && from === "SHIP_LOCKED") state = "held"; // shipment canceled before the label
  }
  return { fate: state, bits: 0 };
}

/** Rows by band from pulls, every later event of those copies, and each copy's value. Pure (tested). */
export function fateRows(pulls: Pull[], events: CopyEvent[], value: Map<string, number>): FateRow[] {
  const byCopy = new Map<string, CopyEvent[]>();
  for (const e of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const list = byCopy.get(e.copyId) ?? [];
    list.push(e);
    byCopy.set(e.copyId, list);
  }
  const rows = new Map(FATE_BANDS.map((b) => [b.id as string, { band: b.id as string, label: b.label as string, paid: empty(), free: empty() }]));
  for (const p of pulls) {
    const later = (byCopy.get(p.copyId) ?? []).filter((e) => e.at > p.at);
    const f = fateOf(later);
    if (!f) continue;
    const v = value.get(p.copyId) ?? 0;
    const c = rows.get(bandOf(v))![p.free ? "free" : "paid"];
    c.pulls++;
    c.valueBits += v;
    c[f.fate]++;
    c.soldBackBits += f.bits;
  }
  return [...rows.values()];
}
