import { describe, expect, it } from "vitest";
import { BLEND_MIN_SOURCE_PACKS, applyBlendRules, blendConfig, classicEra, blendLockIds, blendRules, blendState, isBlend, isRetiredSource, retiredSources } from "./blend";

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

  it("|classic keeps only WOTC through Black & White cards, English and Japanese (Vintage pack, Dec 17 2026)", () => {
    const e = { SITE_BLEND_PACKS: "vintage=gold,grail,collector*,cobalt,ember|classic" };
    expect(blendRules("vintage", e)).toEqual({ englishOnly: false, maxJapanesePct: null, classicOnly: true });
    expect(blendConfig(e).get("vintage")).toEqual(["gold", "grail", "collector", "cobalt", "ember"]);
    const yes: [string, string][] = [
      ["English", "Base Set"], ["English", "Base Set (Shadowless)"], ["English", "Neo Destiny"], ["English", "WoTC Promo"],
      ["English", "Best of Promos"], ["English", "EX Holon Phantoms"], ["English", "POP Series 5"], ["English", "Nintendo Promos"],
      ["English", "Diamond and Pearl Promos"], ["English", "Legends Awakened"], ["English", "Platinum"], ["English", "Arceus"],
      ["English", "Triumphant"], ["English", "Unleashed"], ["English", "Black and White Promos"], ["English", "Noble Victories"],
      ["English", "Next Destinies"], ["English", "Plasma Freeze"], ["English", "Boundaries Crossed"],
      ["English", "Legendary Treasures: Radiant Collection"], ["English", "Southern Islands"], ["English", "Deck Exclusives"],
      ["Japanese", "Base Expansion Pack"], ["Japanese", "Rocket Gang"], ["Japanese", "Leaders' Stadium"],
      ["Japanese", "Challenge from the Darkness"], ["Japanese", "Crossing the Ruins..."], ["Japanese", "Wind from the Sea"],
      ["Japanese", "Mysterious Mountains"], ["Japanese", "Mystery of the Fossils"], ["Japanese", "P Promotional cards"],
      ["Japanese", "BW1: Black Collection"], ["Japanese", "L1: HeartGold Collection"], ["Japanese", "DPt1: Galactic's Conquest"],
      ["Japanese", "PCG1: Flight of Legends"], ["Japanese", "ADV1: Expansion Pack"],
    ];
    const no: [string, string][] = [
      ["English", "XY - Evolutions"], ["English", "Generations: Radiant Collection"], ["English", "Hidden Fates"],
      ["English", "Celebrations: Classic Collection"], ["English", "SWSH07: Evolving Skies"], ["English", "SV: Scarlet & Violet 151"],
      ["English", "ME: 30th Celebration"], ["English", "Shining Fates"], ["English", "Pokemon GO"], ["English", "Miscellaneous Cards & Products"],
      ["English", "Blister Exclusives"], ["English", "McDonald's Promos 2024"], ["English", "Alternate Art Promos"], ["English", ""],
      ["Japanese", "SV2a: Pokemon Card 151"], ["Japanese", "S8b: VMAX Climax"], ["Japanese", "SM12a: TAG TEAM GX: Tag All Stars"],
      ["Japanese", "M2a: High Class Pack: MEGA Dream ex"], ["Japanese", "m1L: Mega Brave"], ["Japanese", "sEF: Venusaur Starter Set VMAX"],
      ["Japanese", "s8a-P: Promo Card Pack 25th Anniversary Edition"], ["Japanese", "Pokemon TCG Classic: Blastoise"], ["Japanese", "CP6: Expansion Pack 20th Anniversary"],
      ["Japanese", "XY1: Collection X"], ["Japanese", "SV-P Promotional Cards"],
    ];
    for (const [language, setName] of yes) expect(classicEra({ language, setName }), `${language} ${setName}`).toBe(true);
    for (const [language, setName] of no) expect(classicEra({ language, setName }), `${language} ${setName}`).toBe(false);
    // Card Broker's own "Vintage" (WOTC) always counts, whatever the set name says.
    expect(classicEra({ language: "English", setName: "Odd Name", era: "Vintage" })).toBe(true);

    const pool = [
      { id: "a1", language: "English", setName: "Base Set" },
      { id: "a2", language: "English", setName: "SV: Paldean Fates" },
      { id: "a3", language: "Japanese", setName: "Rocket Gang" },
      { id: "a4", language: "Japanese", setName: "SV11B: Black Bolt" },
      { id: "a5", language: "English", setName: "Plasma Storm" },
    ];
    const out = applyBlendRules(pool, blendRules("vintage", e));
    expect(out.pool.map((c) => c.id)).toEqual(["a1", "a3", "a5"]);
    expect(out.leftOut).toBe(2);
    // Stacks with English only.
    expect(applyBlendRules(pool, { englishOnly: true, maxJapanesePct: null, classicOnly: true }).pool.map((c) => c.id)).toEqual(["a1", "a5"]);

    // The union keeps the pack's own chases + lent vintage only, and EV counts only those.
    const vp = [{ id: "gold", cardsPerPack: 1, active: true }, { id: "grail", cardsPerPack: 5, active: true }, { id: "collector", cardsPerPack: 1, active: false }, { id: "cobalt", cardsPerPack: 1, active: true }, { id: "ember", cardsPerPack: 1, active: true }];
    const rows = [
      ...Array.from({ length: 30 }, (_, i) => ({ id: `g${String(i).padStart(3, "0")}`, packId: "gold", printingKey: `pg${i}`, language: "English", setName: i < 10 ? "Fossil" : "SV10: Destined Rivals", value: 5000 })),
      ...Array.from({ length: 150 }, (_, i) => ({ id: `r${String(i).padStart(3, "0")}`, packId: "grail", printingKey: `pr${i}`, language: "English", setName: i < 5 ? "Neo Genesis" : "SWSH07: Evolving Skies", value: 6000 })),
      ...Array.from({ length: 25 }, (_, i) => ({ id: `k${String(i).padStart(3, "0")}`, packId: "collector", printingKey: `pk${i}`, language: "Japanese", setName: i < 3 ? "Rocket Gang" : "M7: Aura Seeker", value: 2000 })),
      ...Array.from({ length: 25 }, (_, i) => ({ id: `m${String(i).padStart(3, "0")}`, packId: "cobalt", printingKey: `pm${i}`, language: "English", setName: "Jungle", value: 800 })),
      ...Array.from({ length: 25 }, (_, i) => ({ id: `e${String(i).padStart(3, "0")}`, packId: "ember", printingKey: `pe${i}`, language: "Japanese", setName: "S8b: VMAX Climax", value: 900 })),
      { id: "v001", packId: "vintage", printingKey: "pv1", language: "English", setName: "Noble Victories", value: 22000 },
    ];
    const st = blendState({ id: "vintage", priceBits: 5500, cardsPerPack: 1 }, vp, rows, val, left, e);
    // 10 Fossil + 5 Neo + 3 Rocket Gang (retired Collector still lends) + 25 Jungle + 1 own chase; no Japanese modern.
    expect(st.pool).toHaveLength(44);
    expect(st.lending).toEqual(["gold", "grail", "collector", "cobalt", "ember"]);
    expect(st.pool.every((c) => classicEra(c))).toBe(true);
    const sum = 10 * 5000 + 5 * 6000 + 3 * 2000 + 25 * 800 + 22000;
    expect(st.evPct).toBeCloseTo((100 * sum) / (44 * 5500), 5);
  });
});

describe("value floor (Dec 18 2026)", () => {
  it("parses minNNN and keeps only copies worth at least that, before the Japanese cap", async () => {
    const { blendRules, applyBlendRules } = await import("./blend");
    const env = { SITE_BLEND_PACKS: "crown=gold,collector*,ember|jp40|min1000" };
    const r = blendRules("crown", env);
    expect(r.minBits).toBe(1000);
    expect(r.maxJapanesePct).toBe(40);
    const pool = [
      { id: "a", language: "English", retailBits: 300 },
      { id: "b", language: "English", retailBits: 1000 },
      { id: "c", language: "Japanese", retailBits: 5000 },
      { id: "d", language: "English", retailBits: null },
      { id: "e", language: "English", retailBits: 2500 },
    ];
    const out = applyBlendRules(pool, r);
    expect(out.pool.map((c) => c.id)).toEqual(["b", "c", "e"]);
    expect(out.leftOut).toBe(2);
  });
});

describe("lend cap (Dec 18 2026)", () => {
  it("keeps a source's top chases out but the pack's own", () => {
    const env = { SITE_BLEND_PACKS: "crown=gold,collector*,ember|jp40|min1000|lendmax30000" };
    const r = blendRules("crown", env);
    expect(r.lendMaxBits).toBe(30000);
    expect(r.minBits).toBe(1000);
    const pool = [
      { id: "a", packId: "gold", retailBits: 33000 },
      { id: "b", packId: "crown", retailBits: 55000 },
      { id: "c", packId: "gold", retailBits: 20000 },
      { id: "d", packId: "ember", retailBits: 500 },
    ];
    const out = applyBlendRules(pool, r);
    expect(out.pool.map((c) => c.id)).toEqual(["b", "c"]);
    expect(out.leftOut).toBe(2);
  });
});

describe("value filler (Dec 27 2026)", () => {
  const env = { SITE_BLEND_PACKS: "sapphire=cobalt|en|lendmax350|fill700avg340" };
  const card = (id: string, v: number, packId = "cobalt", language = "English") => ({ id, packId, language, retailBits: v });
  it("parses fill<max>avg<avg>", () => {
    const r = blendRules("sapphire", env);
    expect(r.lendMaxBits).toBe(350);
    expect(r.fillMaxBits).toBe(700);
    expect(r.fillAvgBits).toBe(340);
    expect(r.englishOnly).toBe(true);
  });
  it("adds source copies between the lend cap and the fill cap only while the average stays at or under avgBits", () => {
    const cheap = Array.from({ length: 100 }, (_, i) => card(`c${i}`, 200, i % 2 ? "sapphire" : "cobalt"));
    const mid = Array.from({ length: 80 }, (_, i) => card(`m${i}`, 500));
    const all = [...cheap, ...mid, card("big", 900), card("jp", 500, "cobalt", "Japanese"), card("own", 6000, "sapphire")];
    const out = applyBlendRules(all, blendRules("sapphire", env));
    const ids = out.pool.map((c) => c.id);
    expect(ids).toContain("own");
    expect(ids).not.toContain("big");
    expect(ids).not.toContain("jp");
    // 100 x 200 + 6,000 leaves room for exactly 52 cards at 500 before the average passes 340.
    expect(out.pool.length).toBe(153);
    expect(out.pool.reduce((t, c) => t + c.retailBits, 0) / out.pool.length).toBeLessThanOrEqual(340);
    expect(out.leftOut).toBe(all.length - 153);
  });
  it("draws no filler when the pack's own cards already average more, and more of them once a chase is pulled", () => {
    const cheap = Array.from({ length: 20 }, (_, i) => card(`c${i}`, 200));
    const mid = Array.from({ length: 40 }, (_, i) => card(`m${i}`, 500));
    const r = blendRules("sapphire", env);
    expect(applyBlendRules([...cheap, ...mid, card("own", 6000, "sapphire")], r).pool.length).toBe(21);
    expect(applyBlendRules([...cheap, ...mid], r).pool.length).toBe(37);
  });
  it("is the same subset every time and without fill nothing above the lend cap joins", () => {
    const pool = [...Array.from({ length: 10 }, (_, i) => card(`c${i}`, 150)), ...Array.from({ length: 10 }, (_, i) => card(`m${i}`, 600))];
    const r = blendRules("sapphire", env);
    expect(applyBlendRules(pool, r).pool.map((c) => c.id)).toEqual(applyBlendRules([...pool].reverse(), r).pool.map((c) => c.id).sort((a, b) => pool.findIndex((x) => x.id === a) - pool.findIndex((x) => x.id === b)));
    const plain = applyBlendRules(pool, blendRules("sapphire", { SITE_BLEND_PACKS: "sapphire=cobalt|en|lendmax350" }));
    expect(plain.pool.every((c) => c.retailBits < 350)).toBe(true);
  });
});
