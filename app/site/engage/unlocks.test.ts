import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { levelUnlocks } from "./unlocks.server";
import { appNavTags } from "../shell.server";

describe("reward unlock toasts (Dec 4 2026)", () => {
  it("lists what each level unlocks", () => {
    const u = levelUnlocks();
    expect(u[1]).toBeUndefined();
    expect(u[5]).toEqual(expect.arrayContaining(["Ember Spin (Daily Spin)", "Collector Rank", "Hmm Emote", "Streak Saver"]));
    expect(u[10]).toEqual(expect.arrayContaining(["Frost Spin (Daily Spin)", "LOL Emote"]));
  });
  it("loads on every page with the site header, versioned", () => {
    expect(appNavTags()).toMatch(/cardbit-site-unlocks\.js\?v=[0-9a-f]+/);
    expect(appNavTags()).toMatch(/cardbit-site-unlocks\.css\?v=[0-9a-f]+/);
  });
  it("only fires after real rips, never Demo Openings or mid-run packs", () => {
    const decode = readFileSync("public/site/js/cardbit-site-decode.js", "utf8");
    // quiet = Demo Opening (sample) or a replay: neither fires unlock toasts.
    expect(decode).toContain("const quiet = sample || !!replay;");
    expect(decode).toContain("if (!quiet && !seqMore) { try { window.dispatchEvent(new CustomEvent('cardbit:opening-done'))");
    const js = readFileSync("public/site/js/cardbit-site-unlocks.js", "utf8");
    expect(js).toContain("if (!last) return; // first visit on this browser: silent baseline");
    expect(js).not.toMatch(/innerHTML\s*=\s*[^;]*\b(m|e|t)\.(title|name|badge)\b(?![^;]*esc)/);
  });
});
