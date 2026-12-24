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
type Env = Record<string, string | undefined>;
export type AppChromeMode = "off" | "staff" | "on";
export const CHROME_COOKIE = "cb_chrome";
const COOKIE_ON = /(?:^|;\s*)cb_chrome=1(?:;|$)/;
/** Facebook, Messenger and Instagram on Android. The Cardbit app never matches. */
export const ANDROID_META_BROWSER = /^(?!.*CardbitApp\/)(?=.*Android)(?=.*(?:FBAN|FBAV|FB_IAB|Instagram))/;

export function appChromeMode(env: Env = process.env): AppChromeMode {
  const v = String(env.SITE_APP_CHROME ?? "").trim().toLowerCase();
  return v === "off" || v === "on" ? v : "staff";
}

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

/**
 * The link that opens /auth/google/app in Chrome. Without Chrome, Android follows the fallback: the same sign-in where the
 * person already is, as before. cardbit-site-auth.js builds the same address (chromeLink).
 */
export function chromeGoogleLink(origin: string, returnTo: string, age = false) {
  const q = `?return_to=${encodeURIComponent(returnTo)}${age ? "&age=1" : ""}`;
  const u = new URL(origin);
  return `intent://${u.host}/auth/google/app${q}#Intent;scheme=${u.protocol.slice(0, -1)};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(`${u.origin}/auth/google${q}`)};end`;
}
