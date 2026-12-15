import { describe, expect, it } from "vitest";
import { BLEND_MIN_SOURCE_PACKS, blendConfig, blendLockIds, blendRules, blendState, isBlend, isRetiredSource, retiredSources } from "./blend";

const env = { SITE_BLEND_PACKS: "mega=bit,amethyst,prism" };
const packs = [
  { id: "bit", cardsPerPack: 1, active: true },
  { id: "amethyst", cardsPerPack: 1, active: true },
  { id: "prism", cardsPerPack: 5, active: true },
];
let n = 0;
const copies = (packId: string, count: number, value: number) =>
  Array.from({ length: count }, () => ({ id: `c${String(++n).padStart(5, "0")}`, packId, printingKey: `p${n}`, value }));
// Distinct printings, so packs left = floor(cards / cardsPerPack).
const left = (pool: readonly { printingKey: string }[], pack: { cardsPerPack: number }) => Math.floor(pool.length / pack.cardsPerPack);
const val = (c: { value: number }) => c.value;

describe("shared-pool packs", () => {
  it("reads config", () => {
    expect(blendConfig(env).get("mega")).toEqual(["bit", "amethyst", "prism"]);
    expect(blendConfig({}).size).toBe(0);
    expect(isBlend("mega", env)).toBe(true);
    expect(isBlend("bit", env)).toBe(false);
    expect(blendConfig({ SITE_BLEND_PACKS: "mega=mega,bit" }).get("mega")).toEqual(["bit"]);
    expect(blendLockIds("mega", env)).toEqual(["amethyst", "bit", "mega", "prism"]);
  });

  it("draws from the union of its own chases and every lending source, in copy id order", () => {
    const pooled = [...copies("bit", 100, 245), ...copies("amethyst", 100, 490), ...copies("prism", 250, 240), ...copies("mega", 2, 15000), ...copies("gold", 5, 9999)];
    const st = blendState({ id: "mega", priceBits: 400, cardsPerPack: 1 }, packs, [...pooled].reverse(), val, left, env);
    expect(st.lending).toEqual(["bit", "amethyst", "prism"]);
    expect(st.pool).toHaveLength(452);
    expect(st.pool.some((c) => c.packId === "gold")).toBe(false);
    expect(st.pool.map((c) => c.id)).toEqual([...st.pool.map((c) => c.id)].sort());
    // (100*245 + 100*490 + 250*240 + 2*15000) / (452 * 400)
    expect(st.evPct).toBeCloseTo((100 * 163500) / (452 * 400), 5);
    expect(st.outOfBand).toBe(true); // ~90% is below the 95% floor
  });

  it("stops borrowing from a thin source and flags EV outside the band (no pause unless SITE_BLEND_PAUSE=on)", () => {
    const pooled = [...copies("bit", 300, 400), ...copies("amethyst", 300, 400), ...copies("prism", 5 * (BLEND_MIN_SOURCE_PACKS - 1), 100)];
    const st = blendState({ id: "mega", priceBits: 400, cardsPerPack: 1 }, packs, pooled, val, left, env);
    expect(st.resting).toEqual(["prism"]);
    expect(st.pool.every((c) => c.packId !== "prism")).toBe(true);
    expect(st.evPct).toBeCloseTo(100, 5);
    expect(st.outOfBand).toBe(true); // 100% is over the 98.89% ceiling
    expect(st.paused).toBe(false); // keeps selling; the automatic Reshuffle fixes the EV (Dec 15 2026)
    expect(blendState({ id: "mega", priceBits: 400, cardsPerPack: 1 }, packs, pooled, val, left, { ...env, SITE_BLEND_PAUSE: "on" }).paused).toBe(true);
    const ok = blendState({ id: "mega", priceBits: 400, cardsPerPack: 1 }, packs, pooled.map((c) => ({ ...c, value: 390 })), val, left, env);
    expect(ok.evPct).toBeCloseTo(97.5, 5);
    expect(ok.outOfBand).toBe(false);
  });

  it("skips inactive or ended sources", () => {
    const pooled = [...copies("bit", 200, 390), ...copies("amethyst", 200, 390)];
    const ended = [{ id: "bit", cardsPerPack: 1, active: false }, { id: "amethyst", cardsPerPack: 1, active: true, limitedEnds: true, limitedUntil: new Date(0) }];
    const st = blendState({ id: "mega", priceBits: 400, cardsPerPack: 1 }, ended, pooled, val, left, env);
    expect(st.lending).toEqual([]);
    expect(st.resting).toEqual(["bit", "amethyst", "prism"]);
    expect(st.pool).toHaveLength(0);
    expect(st.outOfBand).toBe(true);
  });
});

describe("English-only, Japanese cap and retired pools (Dec 15 2026)", () => {
  const cfg = { SITE_BLEND_PACKS: "pixel=bit*,amethyst,prism;summit=gold,collector*,ember|jp40;eng=bit*,amethyst,prism|en" };
  const srcs = [
    { id: "gold", cardsPerPack: 1, active: true },
    { id: "collector", cardsPerPack: 1, active: true, limitedEnds: true, limitedUntil: new Date(0) },
    { id: "ember", cardsPerPack: 1, active: true },
    { id: "bit", cardsPerPack: 1, active: true, limitedEnds: true, limitedUntil: new Date(0) },
    { id: "amethyst", cardsPerPack: 1, active: true },
    { id: "prism", cardsPerPack: 5, active: true },
  ];
  const mk = (packId: string, count: number, value: number, language: string) =>
    Array.from({ length: count }, () => ({ id: `d${String(++n).padStart(5, "0")}`, packId, printingKey: `q${n}`, value, language }));

  it("reads rules and retired sources", () => {
    expect(blendConfig(cfg).get("summit")).toEqual(["gold", "collector", "ember"]);
    expect(blendRules("summit", cfg)).toEqual({ englishOnly: false, maxJapanesePct: 40 });
    expect(blendRules("eng", cfg)).toEqual({ englishOnly: true, maxJapanesePct: null });
    expect(blendRules("pixel", cfg)).toEqual({ englishOnly: false, maxJapanesePct: null });
    expect([...retiredSources(cfg)].sort()).toEqual(["bit", "collector"]);
    expect(isRetiredSource("gold", cfg)).toBe(false);
  });

  it("caps Japanese at 40% of the cards drawn, the same subset every time", () => {
    const pooled = [...mk("gold", 300, 3500, "English"), ...mk("gold", 200, 3300, "Japanese"), ...mk("collector", 100, 1400, "English"), ...mk("collector", 100, 1500, "Japanese"), ...mk("ember", 100, 1000, "Japanese")];
    const a = blendState({ id: "summit", priceBits: 2600, cardsPerPack: 1 }, srcs, pooled, val, left, cfg);
    expect(a.lending).toEqual(["gold", "collector", "ember"]); // collector ended but is retired: still lends
    const jp = a.pool.filter((c) => c.language === "Japanese").length;
    expect(a.pool.length - jp).toBe(400);
    expect(jp).toBe(266); // floor(400 * 40 / 60)
    expect(jp / a.pool.length).toBeLessThanOrEqual(0.4);
    expect(a.leftOut).toBe(400 - 266);
    expect(a.pool.map((c) => c.id)).toEqual([...a.pool.map((c) => c.id)].sort());
    const b = blendState({ id: "summit", priceBits: 2600, cardsPerPack: 1 }, srcs, [...pooled].reverse(), val, left, cfg);
    expect(b.pool.map((c) => c.id)).toEqual(a.pool.map((c) => c.id));
    // Under the cap nothing is left out.
    const few = blendState({ id: "summit", priceBits: 2600, cardsPerPack: 1 }, srcs, pooled.filter((c) => c.language === "English" || c.packId === "ember"), val, left, cfg);
    expect(few.leftOut).toBe(0);
  });

  it("English only leaves every Japanese card out; retired Bit still lends", () => {
    const pooled = [...mk("bit", 100, 200, "English"), ...mk("bit", 40, 300, "Japanese"), ...mk("amethyst", 100, 400, "English"), ...mk("amethyst", 50, 600, "Japanese"), ...mk("prism", 150, 220, "English"), ...mk("eng", 5, 2500, "English")];
    const st = blendState({ id: "eng", priceBits: 350, cardsPerPack: 1 }, srcs, pooled, val, left, cfg);
    expect(st.lending).toEqual(["bit", "amethyst", "prism"]);
    expect(st.pool.every((c) => c.language !== "Japanese")).toBe(true);
    expect(st.pool).toHaveLength(355);
    expect(st.leftOut).toBe(90);
    // Not retired in "mega": an ended Bit rests there as before.
    const mega = blendState({ id: "mega", priceBits: 400, cardsPerPack: 1 }, srcs, pooled, val, left, { SITE_BLEND_PACKS: "mega=bit,amethyst" });
    expect(mega.resting).toEqual(["bit"]);
  });
});
