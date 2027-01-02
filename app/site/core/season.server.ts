// Seasonal site theme (Trevor, Dec 4 2026: "Snow-themed site" — snowfall on the home banners, a Latch scarf avatar
// frame and winter chat emotes as unlockables). Everything seasonal reads seasonOn(); nothing here touches odds,
// prices, Cardbits, XP, Sparks, spins or the Leaderboard.
//
// Switch (staff, /staff/community → Winter Theme): "auto" (default) = on from SEASON.start to SEASON.end in Central
// time, "on" = on now, "off" = off now. SITE_SEASON=off in Railway forces it off without a deploy.
// The mode lives in AppValue "cardbit-site:season". Every copy of the site re-reads it every 30 s, so a staff change
// reaches all copies within about half a minute. storefrontShell is synchronous, so the shell reads the cached value.
import type { PrismaClient } from "@prisma/client";
import { withOfferCopy } from "../promos/buyer-offers";
import { withFirstCodeCopy } from "../promos/first-code.server";
import { withDoubleCopy } from "../promos/first-double.server";
import { withPastWinnersCopy } from "../promos/past-winners-copy";
import { withMewCopy } from "../promos/mew-mode";
import { withLevelsCopy } from "../rewards/level-copy";
import { withListCopy } from "../store/pick-list";
import { withFridayCopy } from "./friday";
import { withMadnessCopy } from "./madness";
import { NEW_YEAR_START_UTC, newYearMode, withNewYearCopy } from "../promos/new-year-mode";
import { withBuildBotCopy } from "../promos/build-bot-mode";
import { withPartyCopy } from "../promos/party-mode";

export const SEASON = {
  id: "winter",
  name: "Winter",
  // Central time, inclusive start, exclusive end (00:00 CT = 06:00 UTC in winter).
  startUtc: Date.UTC(2026, 11, 1, 6),
  endUtc: Date.UTC(2027, 0, 6, 6),
} as const;

/**
 * Home banner effect (Trevor, Dec 23 2026: "a banner change to have fireworks instead of the snow" for New Year's): snow
 * until Christmas Day ends, then fireworks until the theme ends, once SITE_NEW_YEAR=on (new-year-mode.ts). Until then
 * only staff devices with the /new-year preview show them. SITE_SEASON_FX=snow|fireworks forces one of them.
 */
export const FIREWORKS_FROM_UTC = NEW_YEAR_START_UTC; // Sat Dec 26, 12:00 AM CT
export type SeasonFx = "snow" | "fireworks";
export function seasonFx(now = Date.now(), env: NodeJS.ProcessEnv = process.env): SeasonFx {
  const forced = String(env.SITE_SEASON_FX ?? "").trim().toLowerCase();
  if (forced === "snow" || forced === "fireworks") return forced;
  return now >= FIREWORKS_FROM_UTC && newYearMode(env) === "on" ? "fireworks" : "snow";
}

export type SeasonMode = "auto" | "on" | "off";
const KEY = "cardbit-site:season";
const MODES: readonly string[] = ["auto", "on", "off"];
export const isSeasonMode = (m: unknown): m is SeasonMode => typeof m === "string" && MODES.includes(m);

let cached: { mode: SeasonMode; at: number } = { mode: "auto", at: 0 };
let loading: Promise<unknown> | null = null;
const REFRESH_MS = 30_000;

/** Whether the theme shows for this mode at `now` (pure, for tests). */
export function seasonActive(mode: SeasonMode, now = Date.now(), env: NodeJS.ProcessEnv = process.env): boolean {
  if (String(env.SITE_SEASON ?? "").trim().toLowerCase() === "off") return false;
  if (mode === "off") return false;
  if (mode === "on") return true;
  return now >= SEASON.startUtc && now < SEASON.endUtc;
}

type Db = Pick<PrismaClient, "appValue">;
let dbRef: Db | null = null;

/** Reads the saved mode (used by the staff page and the 30 s refresh). */
export async function loadSeasonMode(db: Db): Promise<SeasonMode> {
  const row = await db.appValue.findUnique({ where: { key: KEY } });
  const mode = isSeasonMode(row?.value) ? row!.value : "auto";
  cached = { mode, at: Date.now() };
  return mode;
}

/** Remember the database so seasonOn() can keep its cached mode fresh in the background. */
export function watchSeason(db: Db) {
  dbRef = db;
}

/** Sync read for the page shell and the emote rules. Kicks a background refresh when the cached mode is stale. */
export function seasonOn(now = Date.now()): boolean {
  if (dbRef && !loading && now - cached.at > REFRESH_MS) {
    loading = loadSeasonMode(dbRef)
      .catch(() => { cached = { ...cached, at: Date.now() }; })
      .finally(() => { loading = null; });
  }
  return seasonActive(cached.mode, now);
}
export const seasonMode = () => cached.mode;

export async function setSeasonMode(db: Db, mode: SeasonMode) {
  if (!isSeasonMode(mode)) throw new Error("Pick Auto, On or Off.");
  await db.appValue.upsert({ where: { key: KEY }, create: { key: KEY, value: mode }, update: { value: mode } });
  cached = { mode, at: Date.now() };
  return { mode, on: seasonActive(mode) };
}

/** Browser config (window.cardbitSeason) — only sent while the theme is on. */
export const seasonClientJson = (now = Date.now()) => JSON.stringify({ id: SEASON.id, name: SEASON.name, frame: "winter", fx: seasonFx(now) });

/** How It Works / Policies copy between <!--season:start--> and <!--season:end--> shows only while the theme is on. */
const SEASON_BLOCK = /<!--season:start-->[\s\S]*?<!--season:end-->/g;
export function withSeasonCopy(html: string, on: boolean) {
  const shown = on ? html.replace(/<!--season:(start|end)-->/g, "") : html.replace(SEASON_BLOCK, "");
  return withPastWinnersCopy(withFirstCodeCopy(withDoubleCopy(withListCopy(withMadnessCopy(withFridayCopy(withOfferCopy(withMewCopy(withPartyCopy(withNewYearCopy(withBuildBotCopy(withLevelsCopy(shown)))))))))))); // blocks that follow their own switches
}

/** For tests only. */
export function _resetSeasonCache(mode: SeasonMode = "auto") {
  cached = { mode, at: Date.now() };
  dbRef = null;
}
