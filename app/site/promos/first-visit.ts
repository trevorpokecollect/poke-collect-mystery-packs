// The free pack's first visit (Trevor, Dec 24 2026, on the six fixes to what a new visitor sees from the ad to the tour:
// "Okay let's fix all of that"): pack art in the welcome banner and a smaller cookie box, the email code first inside
// Facebook and Instagram, an email and text step that fits one screen, a bigger card on the free pack's results with
// nothing over it, and the tour started from there.
//
// Trevor, Dec 24 2026 12:40 PM CT: "These need to go live as soon as their done and tested", so it is on by default.
// SITE_FIRST_VISIT (Railway):
//   on (default)  everyone.
//   staff         only a device that tapped the preview on /new-buyer-offers (cookie cb_first=1).
//   off           nobody; the site is as it was before.
// The page carries it as <html data-fv="1">, and the scripts and styles look for that. Nothing here changes what is awarded.
type Env = Record<string, string | undefined>;
export type FirstVisitMode = "off" | "staff" | "on";
export const FIRST_COOKIE = "cb_first";
const COOKIE_ON = /(?:^|;\s*)cb_first=1(?:;|$)/;

export function firstVisitMode(env: Env = process.env): FirstVisitMode {
  const v = String(env.SITE_FIRST_VISIT ?? "").trim().toLowerCase();
  return v === "off" || v === "staff" ? v : "on";
}

/** Whether this request sees it (server-drawn pages). */
export const firstVisitOn = (request: Request, env: Env = process.env) => {
  const mode = firstVisitMode(env);
  return mode === "on" || (mode === "staff" && COOKIE_ON.test(request.headers.get("cookie") ?? ""));
};

/** Goes in <head>, ahead of every script that looks for data-fv. Pages are the same for everyone, so a staff device is
 *  recognised in the browser. */
export function firstVisitTag(env: Env = process.env) {
  const mode = firstVisitMode(env);
  if (mode === "off") return "";
  const set = `document.documentElement.dataset.fv="1"`;
  return `<script>${mode === "on" ? set : `if(${COOKIE_ON}.test(document.cookie))${set}`}</script>`;
}
