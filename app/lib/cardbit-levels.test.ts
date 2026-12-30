import { describe, expect, it } from "vitest";
import {
  ICONS,
  iconFile,
  IDLE_STYLES,
  idleIconPath,
  idleOf,
  isIdleStyle,
  withIdle,
  IDLE_ICON_URLS,
  MAX_LEVEL,
  OLD_MAX_LEVEL,
  RANKS,
  levelCap,
  rankFor,
  starsForXp,
  visibleIcons,
  cardbitDay,
  defaultColor,
  iconUnlocked,
  initials,
  levelForXp,
  levelProgress,
  packXp,
  previousDay,
  spinnerFor,
  xpForLevel,
  nextUnlock,
} from "./cardbit-levels";

describe("Cardbit levels", () => {
  it("uses a rising curve starting at zero", () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(10);
    expect(xpForLevel(5)).toBe(80);
    expect(xpForLevel(10)).toBe(420);
    expect(xpForLevel(20)).toBe(2540);
    expect(xpForLevel(30)).toBe(8480);
    expect(xpForLevel(40)).toBe(20400);
    expect(xpForLevel(50)).toBe(42400);
    for (let l = 2; l <= MAX_LEVEL; l++) expect(xpForLevel(l)).toBeGreaterThan(xpForLevel(l - 1));
    // Each level's step never shrinks.
    for (let l = 3; l <= MAX_LEVEL; l++) expect(xpForLevel(l) - xpForLevel(l - 1)).toBeGreaterThanOrEqual(xpForLevel(l - 1) - xpForLevel(l - 2));
    expect(levelForXp(9)).toBe(1);
    expect(levelForXp(10)).toBe(2);
    expect(levelForXp(10_000_000)).toBe(OLD_MAX_LEVEL); // SITE_LEVELS_100 isn't on: everyone still stops at 50
    expect(levelProgress(40)).toMatchObject({ level: 3, levelXp: 15, nextLevelXp: 25, toNext: 10 });
    expect(levelProgress(10_000_000).nextLevelXp).toBeNull();
  });

  it("names the next level that unlocks something", () => {
    expect(nextUnlock(1)).toMatchObject({ level: 5, name: "Ember Spin", kind: "spin" });
    expect(nextUnlock(5)).toMatchObject({ level: 10, name: "Frost Spin", kind: "spin" });
    expect(nextUnlock(OLD_MAX_LEVEL)).toBeNull();
    expect(levelProgress(40).unlock).toMatchObject({ level: 5, name: "Ember Spin", kind: "spin", xpAway: 40 });
  });

  it("never needs more XP for a level than the Nov 30 2026 curve did, so nobody drops a level", () => {
    const nov30 = (l: number) => { if (l > 30) { const k = l - 30; return 64496 + 5920 * k + 25 * k * (k + 1); } const n = l - 1; return 2 * (n ** 3 + 9 * n ** 2 + 10 * n); };
    for (let l = 1; l <= OLD_MAX_LEVEL; l++) expect(xpForLevel(l)).toBeLessThanOrEqual(nov30(l));
    // About 5x lighter from Level 10 up (Trevor, Dec 6 2026).
    for (let l = 10; l <= OLD_MAX_LEVEL; l++) expect(nov30(l) / xpForLevel(l)).toBeGreaterThan(4.4);
  });

  it("Levels 51 to 100: 3,000 XP for 51, then 250 more each level, then a star every 25,000 XP (Dec 30 2026)", () => {
    expect([51, 55, 60, 70, 75, 80, 90, 100].map(xpForLevel)).toEqual([45_400, 59_900, 83_650, 149_900, 192_400, 241_150, 357_400, 498_650]);
    expect([levelCap({}), levelCap({ SITE_LEVELS_100: "off" }), levelCap({ SITE_LEVELS_100: "staff" }), levelCap({ SITE_LEVELS_100: "on" })]).toEqual([50, 50, 50, 100]);
    expect(levelForXp(150_252, 100)).toBe(70);
    expect(levelProgress(150_252)).toMatchObject({ level: 50, stars: 0, nextLevelXp: null, nextLabel: null, unlock: null }); // closed: as before
    expect(levelProgress(42_400, 100)).toMatchObject({ level: 50, nextLevelXp: 3_000, toNext: 3_000, nextLabel: "Level 51", unlock: { level: 55, name: "Orbitick Icon", xpAway: 17_500 } });
    expect(levelProgress(498_650, 100)).toMatchObject({ level: 100, stars: 0, levelXp: 0, nextLevelXp: 25_000, nextLabel: "Star 1", unlock: null });
    expect(levelProgress(498_650 + 60_000, 100)).toMatchObject({ level: 100, stars: 2, levelXp: 10_000, toNext: 15_000, nextLabel: "Star 3" });
    expect([starsForXp(498_649, 100), starsForXp(523_650, 100), starsForXp(9_999_999, 50)]).toEqual([0, 1, 0]);
    expect([50, 59, 60, 70, 80, 90, 100].map(rankFor)).toEqual(["Mythic", "Mythic", "Titan", "Celestial", "Immortal", "Eternal", "Infinite"]);
    expect(RANKS).toHaveLength(12);
    expect(visibleIcons(50).some((i) => i.minLevel > 50)).toBe(false);
    expect(visibleIcons(100)).toHaveLength(ICONS.length);
  });

  it("gives 1 XP per $1 spent with no flat amount per pack", () => {
    expect(packXp(499)).toBe(5); // $4.99 Wildcard
    expect(packXp(1000)).toBe(10); // $10 Mystery
    expect(packXp(1299)).toBe(13); // $12.99 Booster
    expect(packXp(3899)).toBe(39); // $38.99 Gold
    expect(packXp(0)).toBe(0);
    expect(packXp(-5)).toBe(0);
    expect(packXp(1.5)).toBe(0);
  });

  it("opens only basic icons at the start and better spinners with level", () => {
    expect(ICONS.filter((i) => iconUnlocked(i, 1)).map((i) => i.id)).toEqual(["latch", "blazebit", "driplink", "mossbit", "bouldrive", "chirpix"]);
    expect(ICONS.every((i) => !i.animated)).toBe(true);
    expect(spinnerFor(1).id).toBe("basic");
    expect(spinnerFor(10).id).toBe("silver");
    expect(spinnerFor(50).id).toBe("holo");
    expect(spinnerFor(39).id).toBe("cobalt");
  });

  it("makes initials and a stable default color", () => {
    expect(initials("trevor", "embry")).toBe("TE");
    expect(initials("", null)).toBe("?");
    expect(defaultColor("gid://shopify/Customer/1")).toBe(defaultColor("gid://shopify/Customer/1"));
  });

  it("runs the day on Central time", () => {
    expect(cardbitDay(new Date("2026-11-25T05:59:00Z"))).toBe("2026-11-24");
    expect(cardbitDay(new Date("2026-11-25T06:00:00Z"))).toBe("2026-11-25");
    expect(previousDay("2026-03-01")).toBe("2026-02-28");
  });
});

describe("BitBots wave 2 + idle animations (Dec 4 2026)", () => {
  it("has 32 level BitBots, a new one every 5 levels up to 100, each with art, emotes and idles", async () => {
    const { existsSync } = await import("node:fs");
    // 22 level BitBots to 50, 10 more to 100 (Dec 30 2026) + Baublebit (Holiday Tree, Dec 2026: unlocked only by the Full Tree mission).
    expect(ICONS.filter((i) => !i.mission && !i.pass)).toHaveLength(32);
    expect(ICONS.filter((i) => i.mission)).toHaveLength(15); // Baublebit + 12 mission BitBots (Dec 12 2026) + Prospix (Gold Rush, Dec 16 2026) + Majestro (Crown Rush, Dec 18 2026)
    expect(new Set(ICONS.map((i) => i.id)).size).toBe(50);
    const bauble = ICONS.find((i) => i.id === "baublebit")!;
    expect(iconUnlocked(bauble, 50)).toBe(false);
    expect(iconUnlocked(bauble, 1, new Set(["winter-full-tree-2026"]))).toBe(true);
    for (let lv = 5; lv <= 100; lv += 5) expect(ICONS.some((i) => i.minLevel === lv)).toBe(true);
    for (const i of ICONS) {
      expect(existsSync(`public/site/assets/${iconFile(i.id)}`)).toBe(true);
      for (const e of ["hype", "love", "lol", "shock", "legend", "sad", "cool", "think"]) expect(existsSync(`public/site/img/pass/emotes/${i.id}-${e}.svg`)).toBe(true);
      for (const s of IDLE_STYLES.filter((x) => x.id !== "still")) expect(existsSync(`public/site/img/idles/${i.id}-${s.id}.svg`)).toBe(true);
    }
  });
  it("maps an icon + idle style to its animated file; Still, initials and unknown ids get none", () => {
    expect(idleIconPath("mossbit", null)).toBe("/site/img/idles/mossbit-aura.svg");
    expect(idleIconPath("latch-mythic", "hype")).toBe("/site/img/idles/latch-mythic-hype.svg");
    expect(idleIconPath("mossbit", "still")).toBeNull();
    expect(idleIconPath(null, "play")).toBeNull();
    expect(idleIconPath("mossbit-hype", "play")).toBeNull();
    expect(idleOf("bogus")).toBe("aura");
    expect(isIdleStyle("play")).toBe(true);
    expect(withIdle("mossbit", null)).toBe("mossbit~aura");
    expect(withIdle("mossbit", "still")).toBe("mossbit");
    expect(withIdle("latch-holo-hype", "play")).toBe("latch-holo-hype");
    expect(withIdle(null, "play")).toBeNull();
    expect(IDLE_ICON_URLS["noctix~hype"]).toBe("/site/img/idles/noctix-hype.svg");
  });
});

describe("Streak saver (F10)", async () => {
  const { saverCovers, saverReadyDay, daysBetween, STREAK_SAVER } = await import("./cardbit-levels");
  it("covers exactly one missed day from the unlock level, once per 7 days", () => {
    expect(daysBetween("2026-11-28", "2026-11-30")).toBe(2);
    expect(saverCovers(STREAK_SAVER.level - 1, "2026-11-28", null, "2026-11-30")).toBe(false); // locked below the level
    expect(saverCovers(STREAK_SAVER.level, "2026-11-28", null, "2026-11-30")).toBe(true); // missed Nov 29
    expect(saverCovers(STREAK_SAVER.level, "2026-11-27", null, "2026-11-30")).toBe(false); // two missed days
    expect(saverCovers(STREAK_SAVER.level, "2026-11-29", null, "2026-11-30")).toBe(false); // nothing missed
    expect(saverCovers(10, "2026-11-28", "2026-11-25", "2026-11-30")).toBe(false); // used 4 days earlier
    expect(saverCovers(10, "2026-11-28", "2026-11-22", "2026-11-30")).toBe(true); // used 7 days before the miss
  });
  it("says when the next saver is ready", () => {
    expect(saverReadyDay(null, "2026-11-30")).toBe("2026-11-30");
    expect(saverReadyDay("2026-11-29", "2026-11-30")).toBe("2026-12-06");
    expect(saverReadyDay("2026-11-20", "2026-11-30")).toBe("2026-11-30");
  });
});

describe("BitBots round 3: mission + Pack Pass BitBots (Dec 12 2026)", () => {
  it("unlocks mission BitBots by claim and Pack Pass BitBots by active plan", async () => {
    const { existsSync } = await import("node:fs");
    const ripsnap = ICONS.find((i) => i.id === "ripsnap")!;
    expect(iconUnlocked(ripsnap, 50)).toBe(false);
    expect(iconUnlocked(ripsnap, 1, new Set(["packs-50"]))).toBe(true);
    const voltara = ICONS.find((i) => i.id === "voltara")!;
    expect(iconUnlocked(voltara, 50)).toBe(false);
    expect(iconUnlocked(voltara, 1, undefined, "plus")).toBe(false);
    expect(iconUnlocked(voltara, 1, undefined, "pro")).toBe(true);
    expect(iconUnlocked(voltara, 1, undefined, "ultimate")).toBe(true);
    expect(ICONS.filter((i) => i.pass).map((i) => i.pass)).toEqual(["plus", "pro", "ultimate"]);
    for (const i of ICONS.filter((x) => (x.mission || x.pass) && x.id !== "baublebit")) {
      expect(i.how).toBeTruthy();
      expect(iconFile(i.id)).toBe(`cardbit-icon-${i.id}.svg`);
      expect(existsSync(`public/site/assets/${iconFile(i.id)}`)).toBe(true);
      for (const s of ["aura", "play", "hype"]) expect(existsSync(`public/site/img/idles/${i.id}-${s}.svg`)).toBe(true);
    }
  });
});
