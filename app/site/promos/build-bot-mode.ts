// Build-A-BitBot switch and dates (Trevor, Jan 1 2027: a new daily event once the New Year Countdown is over; "We would
// need to launch it tomorrow"). No imports, so page copy, promo tiles and the ribbon can all read it.
//
// SITE_BUILD_BOT (Railway):
//   staff (default)  customers see nothing. Staff accounts can open /build-a-bitbot as a preview that pays and saves nothing.
//   on               starts by itself for everyone at 12:00 AM CT on Sat Jan 2 and ends after Thu Jan 28 (staff can
//                    still preview before it starts).
//   off              gone for everyone, staff included.
export type BuildBotMode = "off" | "staff" | "on";
export function buildBotMode(env: NodeJS.ProcessEnv = process.env): BuildBotMode {
  const v = String(env.SITE_BUILD_BOT ?? "").trim().toLowerCase();
  return v === "on" || v === "off" ? v : "staff";
}

export const BUILD_BOT_PATH = "/build-a-bitbot";
export const BUILD_BOT_START_UTC = Date.UTC(2027, 0, 2, 6); // Sat Jan 2, 12:00 AM CT
export const BUILD_BOT_DAYS = 27; // Jan 2 to Jan 28
export const BUILD_BOT_END_UTC = BUILD_BOT_START_UTC + BUILD_BOT_DAYS * 86_400_000; // end of Thu Jan 28, CT (no clock change in January)
export const buildBotLive = (now = Date.now(), env: NodeJS.ProcessEnv = process.env) => buildBotMode(env) === "on" && now >= BUILD_BOT_START_UTC && now < BUILD_BOT_END_UTC;
/** Event day in Central time: 1 on Jan 2, 27 on Jan 28. 0 or less before it, above 27 after. */
export const buildBotDay = (now = Date.now()) => Math.floor((now - BUILD_BOT_START_UTC) / 86_400_000) + 1;

/** Staff preview marker on one device: how many parts the preview has. Set by the page for staff only. */
export const BOT_PREVIEW_COOKIE = "cb_bot";
export function previewParts(cookie: string | null | undefined): number | null {
  const m = /(?:^|;\s*)cb_bot=(\d{1,2})(?:;|$)/.exec(cookie ?? "");
  return m && Number(m[1]) <= 20 ? Number(m[1]) : null;
}

/** Help copy names the event from its start on, never before. It stays afterwards, so collectors can read how it worked. */
export const buildBotCopyOn = (now = Date.now(), env: NodeJS.ProcessEnv = process.env) => buildBotMode(env) === "on" && now >= BUILD_BOT_START_UTC;
/** How It Works and Policies copy between <!--buildbot:start--> and <!--buildbot:end-->. */
const BLOCK = /<!--buildbot:start-->[\s\S]*?<!--buildbot:end-->/g;
export const withBuildBotCopy = (html: string, on = buildBotCopyOn()) => (on ? html.replace(/<!--buildbot:(start|end)-->/g, "") : html.replace(BLOCK, ""));
