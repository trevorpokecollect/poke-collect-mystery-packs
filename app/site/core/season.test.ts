import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { FIREWORKS_FROM_UTC, SEASON, seasonActive, seasonClientJson, seasonFx, isSeasonMode } from "./season.server";
import { passClientJson } from "../play/pass-icons";

// Seasonal theme switch (Dec 5 2026): auto by date, staff on/off, SITE_SEASON=off kill switch.
describe("seasonal theme", () => {
  const env = {} as NodeJS.ProcessEnv;
  it("auto follows the season dates in Central time", () => {
    expect(seasonActive("auto", Date.UTC(2026, 10, 30, 12), env)).toBe(false);
    expect(seasonActive("auto", SEASON.startUtc, env)).toBe(true);
    expect(seasonActive("auto", Date.UTC(2026, 11, 25, 12), env)).toBe(true);
    expect(seasonActive("auto", Date.UTC(2027, 0, 6, 5, 59), env)).toBe(true); // Jan 5, 11:59 PM CT
    expect(seasonActive("auto", SEASON.endUtc, env)).toBe(false);
  });
  it("staff On/Off override the dates, and SITE_SEASON=off beats everything", () => {
    expect(seasonActive("on", Date.UTC(2027, 5, 1), env)).toBe(true);
    expect(seasonActive("off", Date.UTC(2026, 11, 25), env)).toBe(false);
    expect(seasonActive("on", Date.UTC(2026, 11, 25), { SITE_SEASON: "off" } as NodeJS.ProcessEnv)).toBe(false);
    expect(isSeasonMode("auto") && isSeasonMode("on") && isSeasonMode("off")).toBe(true);
    expect(isSeasonMode("winter")).toBe(false);
  });
  it("snows through Christmas Day, then shows fireworks until the theme ends", () => {
    const live = { SITE_NEW_YEAR: "on" } as NodeJS.ProcessEnv;
    expect(seasonFx(FIREWORKS_FROM_UTC - 1, live)).toBe("snow"); // Dec 25, 11:59 PM CT
    expect(seasonFx(FIREWORKS_FROM_UTC, live)).toBe("fireworks");
    expect(seasonFx(FIREWORKS_FROM_UTC, env)).toBe("snow"); // staff only until Trevor turns it on
    expect(FIREWORKS_FROM_UTC).toBeLessThan(SEASON.endUtc);
    expect(seasonFx(FIREWORKS_FROM_UTC, { SITE_SEASON_FX: "snow" } as NodeJS.ProcessEnv)).toBe("snow");
    expect(seasonFx(0, { SITE_SEASON_FX: "Fireworks" } as NodeJS.ProcessEnv)).toBe("fireworks");
    expect(JSON.parse(seasonClientJson(FIREWORKS_FROM_UTC)).fx).toBe("snow");
  });
  it("sends the Winter Scarf frame to browsers only in season", () => {
    expect(JSON.parse(passClientJson(false)).frames.winter).toBeUndefined();
    const on = JSON.parse(passClientJson(true));
    expect(on.frames.winter).toBe("/site/img/pass/frames/winter.svg");
    expect(on.framesSm.winter).toBe("/site/img/pass/frames/winter-sm.svg");
    expect(on.frames.ultimate).toBeTruthy();
  });
  it("never animates on reduced motion and honors lite mode in the snowfall script", () => {
    const js = readFileSync("public/site/js/cardbit-site-season.js", "utf8");
    expect(js).toMatch(/prefers-reduced-motion/);
    expect(js).toMatch(/CardbitStage\.lite/);
    expect(js).not.toMatch(/\.shadowBlur\s*=/);
  });
  it("steps the snow, banner and Latest Hit on the same shared phone frames", () => {
    const stage = readFileSync("public/site/js/cardbit-site-stage.js", "utf8");
    expect(stage).toContain("lite: LITE, frameGate, frameCost, pace");
    for (const f of ["public/site/js/cardbit-site-season.js", "public/site/js/cardbit-site-live-pulls.js", "public/site/assets/cardbit-hero-scenes.js"]) {
      const js = readFileSync(f, "utf8");
      expect(js).toMatch(/frameGate/);
      expect(js).not.toMatch(/now - last < 30/);
    }
    expect(readFileSync("public/site/assets/cardbit-hero-scenes.js", "utf8")).toContain("S?.frameCost?.(drawnAt - t0, now)");
  });

  it("paints the fireworks in the banner's sky, behind its packs and characters, and never over it", () => {
    const hero = readFileSync("public/site/assets/cardbit-hero-scenes.js", "utf8"), js = readFileSync("public/site/js/cardbit-site-season.js", "utf8");
    const backdrop = hero.indexOf("CardbitStage.backdrop(g, T"), sky = hero.indexOf("paintSky?.(g, slide"), scene = hero.indexOf("scene.frame(g, W, H, dt, T, ctx)");
    expect(backdrop).toBeGreaterThan(0);
    expect(sky).toBeGreaterThan(backdrop);
    expect(scene).toBeGreaterThan(sky);
    expect(js).toContain("if (FW || !canvas"); // paintInto draws last, on top: snow only
    expect(js).toMatch(/function attach\(\) \{\s+if \(FW\) return;/); // no canvas over the banner for fireworks
    // The footage waits for the page itself (Dec 29 2026), and nothing is drawn or kept until it may load.
    expect(js).toContain("if (!mayLoad) return;");
    expect(js).toContain("if (!sheets.length) return true;");
    for (const c of ["violet", "gold", "cyan", "ice"]) expect(existsSync(`public/site/img/events/firework-${c}.webp`)).toBe(true);
  });
});
