// Monday Madness (Trevor, Dec 27 2026: "one pack that shares every card, slab, and booster pack on the website and draws 5
// cards at a time", "only shows up on Monday", "We should probably make it a box"): when it is on sale.
// Named "Monday Madness" by Trevor later that day (it started as the "Madness Box"; its id and switches keep that).
// Mondays, midnight to midnight Central, by itself every week. The first one can start later than midnight.
// SITE_MADNESS (Railway) = on | staff; anything else = off. staff = staff accounts only, any day (previews and tests).
// SITE_MADNESS_FROM = ISO time with a zone: never on sale before it (the first Monday starts at 4 PM CT).
// SITE_MADNESS_PREP_H = hours before it opens that it fills and staff can already see it (default 3, at most 48).
// SITE_MADNESS_PREVIEW = ISO time with a zone: until then staff accounts see it filled on any day, then its items go back to
// Drafts by themselves and the next Monday opens as always (customers and the page texts don't change).
// Pure data and helpers; madness.server.ts applies them.
type Env = Record<string, string | undefined>;

export const MADNESS_ID = "madness-box";
/** The small line above its name on the shelf, with the time left ("Mystery Box · 7h 20m Left"), like the Booster Mystery Box's. */
export const MADNESS_LABEL = "Mystery Box";
export type MadnessMode = "off" | "staff" | "on";

export const madnessSwitch = (env: Env = process.env): MadnessMode => {
  const v = (env.SITE_MADNESS ?? "").trim().toLowerCase();
  return v === "on" ? "on" : v === "staff" ? "staff" : "off";
};
export const madnessPrepMs = (env: Env = process.env) => {
  const n = Number(env.SITE_MADNESS_PREP_H);
  return (env.SITE_MADNESS_PREP_H && Number.isFinite(n) && n >= 0 && n <= 48 ? n : 3) * 3600_000;
};

const ZONE = "America/Chicago";
const parts = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
/** A moment as Central wall-clock time, written as if it were UTC. */
export const wall = (t: number) => {
  const p = Object.fromEntries(parts.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
};
/** The moment a Central calendar day starts (daylight saving included). `day` = midnight of that day as if it were UTC. */
export function midnight(day: number) {
  let t = day + 6 * 3600_000;
  for (let i = 0; i < 2; i++) t += day - wall(t);
  return t;
}

export type MadnessWindow = { id: string; start: Date; end: Date };
/** The Monday that is on now, or the next one. */
export function madnessWindow(now = new Date(), env: Env = process.env): MadnessWindow {
  const from = Date.parse(env.SITE_MADNESS_FROM ?? "");
  const today = Math.floor(wall(now.getTime()) / 86_400_000) * 86_400_000;
  for (let d = today - ((new Date(today).getUTCDay() + 6) % 7) * 86_400_000; ; d += 7 * 86_400_000) {
    const start = midnight(d), end = midnight(d + 86_400_000);
    if (end <= now.getTime() || (Number.isFinite(from) && from >= end)) continue;
    return { id: new Date(d).toISOString().slice(0, 10), start: new Date(Number.isFinite(from) ? Math.max(start, from) : start), end: new Date(end) };
  }
}

/** on = customers can buy it now; staff = it is filled and staff accounts see it (just before it opens, or a preview). */
export function madnessMode(now = new Date(), env: Env = process.env): MadnessMode {
  const sw = madnessSwitch(env);
  if (sw !== "on") return sw;
  const w = madnessWindow(now, env), t = now.getTime();
  return t >= w.start.getTime() ? "on" : t >= w.start.getTime() - madnessPrepMs(env) || t < Date.parse(env.SITE_MADNESS_PREVIEW ?? "") ? "staff" : "off";
}

/** Can customers know about it: from the moment the first one opens, on every day of the week after that. */
export const madnessAnnounced = (now = new Date(), env: Env = process.env) => {
  const from = Date.parse(env.SITE_MADNESS_FROM ?? "");
  return madnessSwitch(env) === "on" && !(now.getTime() < from);
};
/** The dark countdown in the box's place on the shelf (Trevor, Dec 28 2026: "a little ominous countdown timer on the website
 *  where monday madness will show up later"): only in the day before the very first opening. It stays a few minutes past the
 *  hour (`shown` = this visitor can already see the box), so a page loaded in the seconds before the box opens still waits for it. */
export const madnessTeaser = (shown: boolean, now = new Date(), env: Env = process.env): { at: string } | null => {
  const from = Date.parse(env.SITE_MADNESS_FROM ?? ""), left = from - now.getTime();
  if (madnessSwitch(env) !== "on" || !Number.isFinite(from) || left > 24 * 3600_000 || left <= -5 * 60_000) return null;
  return left > 0 || !shown ? { at: new Date(from).toISOString() } : null;
};
/** How It Works / Policies copy between <!--madness:start--> and <!--madness:end--> shows from then on. */
export const withMadnessCopy = (html: string, on = madnessAnnounced()) =>
  on ? html.replace(/<!--madness:(start|end)-->/g, "") : html.replace(/<!--madness:start-->[\s\S]*?<!--madness:end-->/g, "");
