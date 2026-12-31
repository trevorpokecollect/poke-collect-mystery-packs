// Friday Five (Trevor, Dec 30 2026: "We could do a pack that worked like madness where it draws from every pack and is 2500
// cardbits instead, with a 1100 floor", then "maybe we make it friday exclusive and call it the Friday Five or something"):
// when it is on sale. Five different singles for 2,500 Cardbits, on Fridays, noon to midnight Central, by itself every week.
// SITE_FRIDAY (Railway) = on | staff; anything else = off. staff = staff accounts only, any day (previews and tests).
// SITE_FRIDAY_FROM = ISO time with a zone: never on sale before it.
// SITE_FRIDAY_HOUR = the Central hour it opens (default 12, noon).
// SITE_FRIDAY_PREP_H = hours before it opens that staff can already see it (default 12, at most 48).
// Pure data and helpers; friday.server.ts applies them.
import { midnight, wall } from "./madness";
type Env = Record<string, string | undefined>;

export const FRIDAY_ID = "friday-five";
/** The tag with its time left ("Fridays Only · 7h 20m Left"). */
export const FRIDAY_LABEL = "Fridays Only";
export type FridayMode = "off" | "staff" | "on";

export const fridaySwitch = (env: Env = process.env): FridayMode => {
  const v = (env.SITE_FRIDAY ?? "").trim().toLowerCase();
  return v === "on" ? "on" : v === "staff" ? "staff" : "off";
};
const whole = (v: string | undefined, most: number, usual: number) => (v?.trim() && Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= most ? Number(v) : usual);
export const fridayHour = (env: Env = process.env) => whole(env.SITE_FRIDAY_HOUR, 23, 12);

const DAY = 86_400_000;
export type FridayWindow = { id: string; start: Date; end: Date };
/** The Friday that is on now, or the next one. */
export function fridayWindow(now = new Date(), env: Env = process.env): FridayWindow {
  const from = Date.parse(env.SITE_FRIDAY_FROM ?? "");
  const today = Math.floor(wall(now.getTime()) / DAY) * DAY;
  for (let d = today - ((new Date(today).getUTCDay() + 2) % 7) * DAY; ; d += 7 * DAY) {
    // The clocks only change on Sundays, so a Friday always has 24 hours.
    const start = midnight(d) + fridayHour(env) * 3600_000, end = midnight(d + DAY);
    if (end <= now.getTime() || (Number.isFinite(from) && from >= end)) continue;
    return { id: new Date(d).toISOString().slice(0, 10), start: new Date(Number.isFinite(from) ? Math.max(start, from) : start), end: new Date(end) };
  }
}

/** on = customers can buy it now; staff = staff accounts see it (just before it opens, or a preview). */
export function fridayMode(now = new Date(), env: Env = process.env): FridayMode {
  const sw = fridaySwitch(env);
  if (sw !== "on") return sw;
  const w = fridayWindow(now, env), t = now.getTime();
  return t >= w.start.getTime() ? "on" : t >= w.start.getTime() - whole(env.SITE_FRIDAY_PREP_H, 48, 12) * 3600_000 ? "staff" : "off";
}

/** Can customers know about it: from the moment the first one opens, on every day of the week after that. */
export const fridayAnnounced = (now = new Date(), env: Env = process.env) => {
  const from = Date.parse(env.SITE_FRIDAY_FROM ?? "");
  return fridaySwitch(env) === "on" && !(now.getTime() < from);
};
/** How It Works, Policies and Verified Shuffle copy between <!--friday:start--> and <!--friday:end--> shows from then on. */
export const withFridayCopy = (html: string, on = fridayAnnounced()) =>
  on ? html.replace(/<!--friday:(start|end)-->/g, "") : html.replace(/<!--friday:start-->[\s\S]*?<!--friday:end-->/g, "");
