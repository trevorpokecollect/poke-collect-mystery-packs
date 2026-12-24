// Google sign-in from inside Facebook's and Instagram's own browser on Android (Trevor, Dec 24 2026: "Why can't the ad open
// chrome or safari? And why does the sign in not work in the Facebook browser"). That browser doesn't share the phone's
// Google account, so Dec 21 to 24 only 69% of the people who chose Google there came back signed in, against 96% in a normal
// browser. On Android a tapped link may name the app that opens it (an intent: address), so Continue With Google opens
// Chrome instead and the person carries on there. iPhones have no dependable way to do this; the email code stays first.
//
// SITE_APP_CHROME (Railway):
//   staff (default)  only a device that opened a page with ?open-chrome=1 (kept in the cookie cb_chrome=1; ?open-chrome=0
//                    clears it), so it can be tried inside the Facebook app itself.
//   on               everyone in those browsers on Android.
//   off              nobody.
// The page carries it as <html data-ac="1">, and cardbit-site-auth.js looks for that.
//
// The free pack page's own button (Trevor, 2:56 PM: "could we get it to where on Facebook, the new free pack page takes you to
// chrome or safari when you click claim pack") leaves the app as well, for /sign-in/app in the phone's browser. On Android it
// follows SITE_APP_CHROME. On an iPhone the app asks before it lets go, and Meta has changed what works before (March 2026), so:
// SITE_APP_SAFARI (Railway):
//   staff (default)  only the free pack page opened with ?free-pack-page=1 (ad-pack.ts), to try it inside the app itself.
//   on / off         everyone in those browsers on an iPhone / nobody.
// Whatever happens, the sign-in window with the email code is waiting on the page they left.
//
// The ad cookie choice can go along too: app-choice.server.ts, SITE_APP_CHOICE.
type Env = Record<string, string | undefined>;
export type AppChromeMode = "off" | "staff" | "on";
export const CHROME_COOKIE = "cb_chrome";
const COOKIE_ON = /(?:^|;\s*)cb_chrome=1(?:;|$)/;
/** Facebook, Messenger and Instagram on Android. The Cardbit app never matches. */
export const ANDROID_META_BROWSER = /^(?!.*CardbitApp\/)(?=.*Android)(?=.*(?:FBAN|FBAV|FB_IAB|Instagram))/;

const mode = (v: string | undefined): AppChromeMode => {
  const m = String(v ?? "").trim().toLowerCase();
  return m === "off" || m === "on" ? m : "staff";
};
export const appChromeMode = (env: Env = process.env) => mode(env.SITE_APP_CHROME);
export const appSafariMode = (env: Env = process.env) => mode(env.SITE_APP_SAFARI);
export const appChoiceMode = (env: Env = process.env) => mode(env.SITE_APP_CHOICE);

/** Whether this request's Google button opens Chrome (the full-page /sign-in). */
export const appChromeOn = (request: Request, env: Env = process.env) => {
  const mode = appChromeMode(env);
  return mode !== "off" && ANDROID_META_BROWSER.test(request.headers.get("user-agent") ?? "") && (mode === "on" || COOKIE_ON.test(request.headers.get("cookie") ?? ""));
};

/** Goes in <head>. Pages are the same for everyone, so a device that is trying it out is recognised in the browser. */
export function appChromeTag(env: Env = process.env) {
  const mode = appChromeMode(env);
  if (mode === "off") return "";
  const set = `document.documentElement.dataset.ac="1"`;
  if (mode === "on") return `<script>${set}</script>`;
  return `<script>(function(){var m=/[?&]open-chrome=([01])(?:&|$)/.exec(location.search);if(m)document.cookie="${CHROME_COOKIE}="+m[1]+"; path=/; max-age="+(m[1]==="1"?604800:0)+"; samesite=lax";if(${COOKIE_ON}.test(document.cookie))${set}})()</script>`;
}

/** Goes in <head>: whether this page may ask for the ad cookie choice to go along (app-choice.server.ts), as <html data-cc="1">. */
export function appChoiceTag(env: Env = process.env) {
  const mode = appChoiceMode(env), set = `document.documentElement.dataset.cc="1"`;
  if (mode === "off") return "";
  return `<script>${mode === "on" ? set : `if(/[?&]free-pack-page=1(?:&|$)/.test(location.search)||${COOKIE_ON}.test(document.cookie))${set}`}</script>`;
}

/**
 * The link that opens /auth/google/app in Chrome. Without Chrome, Android follows the fallback: the same sign-in where the
 * person already is, as before. cardbit-site-auth.js builds the same address (chromeLink).
 */
export function chromeGoogleLink(origin: string, returnTo: string, age = false) {
  const q = `?return_to=${encodeURIComponent(returnTo)}${age ? "&age=1" : ""}`;
  return chromeLink(`${origin}/auth/google/app${q}`, `${origin}/auth/google${q}`);
}

function chromeLink(to: string, fallback: string) {
  const u = new URL(to);
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.slice(0, -1)};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}

/** Facebook, Messenger and Instagram on an iPhone or iPad. */
const APPLE_META_BROWSER = /^(?!.*CardbitApp\/)(?=.*(?:iPhone|iPad|iPod))(?=.*(?:FBAN|FBAV|Instagram))/;
/** Where a tap leaves the app for: Chrome (Android), Safari (Facebook on an iPhone), or the phone's default browser (Instagram
 *  on an iPhone, which has a link of its own for that and no longer lets Safari's through). */
export type Away = "chrome" | "safari" | "browser";

/** What this request's free pack button may open, or null to stay. `trying`: the page was opened to try it out. */
export function awayFor(request: Request, trying = false, env: Env = process.env): Away | null {
  const ua = request.headers.get("user-agent") ?? "";
  if (ANDROID_META_BROWSER.test(ua)) return appChromeOn(request, env) || (trying && appChromeMode(env) !== "off") ? "chrome" : null;
  if (!APPLE_META_BROWSER.test(ua) || appSafariMode(env) === "off" || (appSafariMode(env) === "staff" && !trying)) return null;
  return /Instagram/.test(ua) ? "browser" : "safari";
}

/** The address that opens `url` there. Without Chrome, Android opens `url` where the person already is; an iPhone does nothing. */
export const awayLink = (to: Away, url: string) =>
  to === "chrome" ? chromeLink(url, url) : to === "safari" ? url.replace(/^http/, "x-safari-http") : `instagram://extbrowser/?url=${encodeURIComponent(url)}`;
