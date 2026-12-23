// New Year Countdown switch and dates (Trevor, Dec 23 2026). No imports, so the season theme, the page copy and the
// promo tiles can all read it.
//
// SITE_NEW_YEAR (Railway):
//   staff (default)  customers see nothing at all. Staff accounts can open /new-year as a preview that never pays or
//                    saves anything, and that device then also shows the home banner fireworks and the ribbon.
//   on               starts by itself for everyone at 12:00 AM CT on Dec 26 (staff can still preview before that),
//                    together with the home banner fireworks and the help copy.
//   off              gone for everyone, staff included.
export type NewYearMode = "off" | "staff" | "on";
export function newYearMode(env: NodeJS.ProcessEnv = process.env): NewYearMode {
  const v = String(env.SITE_NEW_YEAR ?? "").trim().toLowerCase();
  return v === "on" || v === "off" ? v : "staff";
}

export const NEW_YEAR_START_UTC = Date.UTC(2026, 11, 26, 6); // Sat Dec 26, 12:00 AM CT
/** Midnight Central, Jan 1 2027. */
export const NEW_YEAR_UTC = Date.UTC(2027, 0, 1, 6);
export const NEW_YEAR_END_UTC = Date.UTC(2027, 0, 2, 6); // end of New Year's Day, CT
export const newYearLive = (now = Date.now(), env: NodeJS.ProcessEnv = process.env) => newYearMode(env) === "on" && now >= NEW_YEAR_START_UTC && now < NEW_YEAR_END_UTC;
/** Calendar days left until 2027 in Central time: 6 on Dec 26, 1 on Dec 31, 0 on New Year's Day. */
export const daysTo2027 = (now = Date.now()) => Math.max(0, Math.ceil((NEW_YEAR_UTC - now) / 86_400_000));

/** Staff preview marker on one device: the day being previewed (0-6). Set by /new-year for staff only; it only changes
 *  what that browser draws. The ribbon also checks the signed-in account on the server. */
export const PREVIEW_COOKIE = "cb_ny";
export function previewDay(cookie: string | null | undefined): number | null {
  const m = /(?:^|;\s*)cb_ny=([0-6])(?:;|$)/.exec(cookie ?? "");
  return m ? Number(m[1]) : null;
}

/** Whether the help copy mentions the countdown: from its start on, never before (Trevor, Dec 23 2026: nothing New Year's
 *  shows on Dec 24 or 25). It stays after Jan 1, so collectors can still read how it worked. */
export const newYearCopyOn = (now = Date.now(), env: NodeJS.ProcessEnv = process.env) => newYearMode(env) === "on" && now >= NEW_YEAR_START_UTC;
/** How It Works and Policies copy between <!--newyear:start--> and <!--newyear:end-->. */
const BLOCK = /<!--newyear:start-->[\s\S]*?<!--newyear:end-->/g;
export const withNewYearCopy = (html: string, on = newYearCopyOn()) => (on ? html.replace(/<!--newyear:(start|end)-->/g, "") : html.replace(BLOCK, ""));
