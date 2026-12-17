import { describe, expect, it } from "vitest";
import { exactEvPct, fitBatchToGuard } from "./restock.server";

// Dec 17 2026: the Booster Mystery Box's automatic batch was refused whole by the pool safety check every 10 minutes.
const box = { id: "booster-box", cardsPerPack: 5, priceBits: 1000, maxJapanese: null, tierMix: null, topTierMin: null, targetEvPct: 100, evBandPct: 3, itemKinds: ["booster"], kind: "pack" };
const copy = (id: string, key: string) => ({ id, printingKey: key, language: "English", restockId: null as string | null });

describe("fitBatchToGuard", () => {
  // 40 products x 10 copies at 200 = EV 100%.
  const pool = Array.from({ length: 400 }, (_, i) => copy(`p${i}`, `k${i % 40}`));
  const vals = pool.map(() => 200);
  it("keeps a batch that stays in range", () => {
    const batch = [copy("a1", "k1"), copy("a2", "k2")];
    expect(fitBatchToGuard(box, pool, vals, batch, [200, 200])).toHaveLength(2);
  });
  it("drops the pricey adds that would push EV over the top, keeps the cheap ones", () => {
    const batch = [copy("c1", "k3"), copy("big1", "x1"), copy("big2", "x2"), copy("c2", "k4")];
    const bv = [150, 9000, 9000, 150];
    const kept = fitBatchToGuard(box, pool, vals, batch, bv);
    expect(kept.map((c) => c.id).sort()).toEqual(["c1", "c2"]);
    const all = [...pool, ...kept];
    expect(exactEvPct(box, all, [...vals, ...kept.map(() => 150)])!).toBeLessThanOrEqual(103.5);
  });
  it("returns nothing when even the cheapest add breaks the range", () => {
    expect(fitBatchToGuard(box, pool, vals, [copy("big", "x9")], [20000])).toEqual([]);
  });
  it("leaves batches alone when the guard is in alert mode", () => {
    expect(fitBatchToGuard(box, pool, vals, [copy("big", "x9")], [20000], { SITE_POOL_GUARD: "alert" } as NodeJS.ProcessEnv)).toHaveLength(1);
  });
});
