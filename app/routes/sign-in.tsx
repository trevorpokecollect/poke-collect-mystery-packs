// Standalone-site sign-in: Google, Apple, Discord (whichever are configured) or a 6-digit email code. 404 unless CARDBIT_SITE=on.
import { GuardRefused, assertSignInRate } from "../site/core/guard.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import {
  SignInError,
  clientIp,
  createSession,
  currentCustomer,
  issueEmailCode,
  safeReturn,
  siteOrigin,
  verifyEmailCode,
} from "../site/core/auth.server";
import { sendEmail } from "../site/email/outbox.server";
import { recordSignupAge } from "../site/core/age.server";
import { mailerFromEnv } from "../site/email/mailer.server";
import { esc, simplePage } from "../site/core/simple-page";
import { signInProviders } from "../site/core/oauth.server";
import { welcomePackOn, welcomeSignupOn } from "../site/promos/welcome-pack.server";
import { firstTopupConfig } from "../site/promos/first-topup.server";
import { firstVisitOn } from "../site/promos/first-visit";
import { appChromeOn, chromeGoogleLink } from "../site/promos/app-chrome";
import { fastUrl } from "../site/fast-assets";

const on = () => process.env.CARDBIT_SITE === "on";

const GOOGLE_G = `<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;

const APPLE = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M16.37 1.43c0 1.14-.5 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.21-2.98.8-.94 2.14-1.64 3.25-1.68.03.13.05.28.05.43zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.94 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.63-.88-1.7 0-2.3.91-3.67.91-1.38 0-2.33-1.26-3.43-2.8C3.96 18.38 2.92 15.57 2.92 12.92c0-4.28 2.8-6.55 5.55-6.55 1.45 0 2.68.95 3.6.95.87 0 2.22-1.01 3.9-1.01.61 0 2.89.06 4.37 2.19-.13.09-2.38 1.37-2.38 4.19 0 3.26 2.85 4.42 2.96 4.45z"/></svg>`;
const DISCORD = `<svg viewBox="0 0 127.14 96.36" width="22" height="17" aria-hidden="true" focusable="false"><path fill="currentColor" d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0a105.89 105.89 0 0 0-26.25 8.09C2.79 32.65-1.71 56.6.54 80.21a105.73 105.73 0 0 0 32.17 16.15 77.7 77.7 0 0 0 6.89-11.11 68.42 68.42 0 0 1-10.85-5.18c.91-.66 1.8-1.34 2.66-2a75.57 75.57 0 0 0 64.32 0c.87.71 1.76 1.39 2.66 2a68.68 68.68 0 0 1-10.87 5.19 77 77 0 0 0 6.89 11.1 105.25 105.25 0 0 0 32.19-16.14c2.64-27.38-4.51-51.11-18.9-72.15zM42.45 65.69C36.18 65.69 31 60 31 53s5-12.74 11.43-12.74S54 46 53.89 53s-5.05 12.69-11.44 12.69zm42.24 0C78.41 65.69 73.25 60 73.25 53s5-12.74 11.44-12.74S96.23 46 96.12 53s-5.04 12.69-11.43 12.69z"/></svg>`;
const PROVIDER_BTN = {
  google: ["g", GOOGLE_G, "Continue With Google"],
  apple: ["g apple", APPLE, "Continue With Apple"],
  discord: ["g discord", DISCORD, "Continue With Discord"],
} as const;

// Full-page fallback (no JavaScript, or a direct link). The storefront normally shows the
// same steps in a small window over the page (public/site/js/cardbit-site-auth.js).
// `codeFirst`: the email code above the provider buttons, inside Facebook's and Instagram's own browsers (first-visit.ts).
const APP_BROWSER = /FBAN|FBAV|FB_IAB|Instagram|BytedanceWebview|musical_ly|Snapchat|Pinterest/i;
const codeFirst = (request: Request) => firstVisitOn(request) && APP_BROWSER.test(request.headers.get("user-agent") ?? "");
// `app`: /sign-in/app, where the free pack page's button lands in Chrome or Safari from inside Facebook and Instagram (Dec 24 2026,
// app-chrome.ts). It opens in a browser that has nothing of the site yet, so it is this light page, dressed as the sign-in window
// they would have seen: what they came for, the age tick (so nobody is asked again after), and nothing else.
const isApp = (request: Request) => new URL(request.url).pathname === "/sign-in/app";
const AGE_MSG = "Confirm You’re 18 or Older to Continue.";
const APP_HEAD = `<style>
body{align-content:center}main h1{font-size:clamp(1.2rem,5.9vw,1.65rem)}
.ap-packs{display:flex;justify-content:center;height:118px;margin:-4px 0 12px}.ap-packs img{width:auto;height:112px;margin:0 -7px;filter:drop-shadow(0 8px 14px #0009)}.ap-packs img:nth-child(1){transform:rotate(-9deg) translateY(7px)}.ap-packs img:nth-child(2){position:relative;z-index:1;height:118px}.ap-packs img:nth-child(3){transform:rotate(9deg) translateY(7px)}
.ap-age{display:flex;align-items:flex-start;gap:10px;margin:0 0 4px;padding:12px;border:1px solid #2b4448;border-radius:10px;background:#0d1416;font-weight:400;font-size:.95rem;line-height:1.4;cursor:pointer}.ap-age input{flex:none;width:24px;min-height:24px;height:24px;margin:0;padding:0;accent-color:#00e6e1}
</style>`;
/** The tick goes along with whichever way they sign in; without it, the tick is asked for right there. */
const APP_SCRIPT = `<script>(function(){if(/[?&]cc=/.test(location.search))history.replaceState(null,"",location.pathname+location.search.replace(/([?&])cc=[^&]*&?/,"$1").replace(/[?&]$/,""));var b=document.getElementById("ap-age"),m=document.getElementById("ap-msg");
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest('a[href^="/auth/"],a[href^="intent:"]');if(!a)return;if(!b.checked){e.preventDefault();m.hidden=false;b.focus();return}if(!/^intent:/.test(a.getAttribute("href"))&&!/&age=1$/.test(a.href))a.href+="&age=1"});
document.addEventListener("submit",function(e){if(!b.checked){e.preventDefault();m.hidden=false;b.focus();return}var i=e.target.querySelector("input[name=age]");i.value="1"},true);
b.addEventListener("change",function(){if(b.checked)m.hidden=true})})()</script>`;
function page(o: { returnTo: string; step: "email" | "code"; email?: string; error?: string; note?: string; codeFirst?: boolean; chrome?: boolean; app?: boolean; age?: boolean }) {
  const rt = esc(o.returnTo);
  const err = o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : "";
  const note = o.note ? `<p class="note" role="status">${esc(o.note)}</p>` : "";
  const providers = `${(["google", ...signInProviders().filter((p) => p !== "google")] as const)
          .map((p) => { const [cls, icon, label] = PROVIDER_BTN[p]; return `<a class="btn ${cls}" href="${p === "google" && o.chrome ? esc(chromeGoogleLink(siteOrigin(), o.returnTo)) : `/auth/${p}?return_to=${encodeURIComponent(o.returnTo)}`}">${icon}<span>${label}</span></a>`; })
          .join("\n         ")}`;
  const or = `<div class="or"><span>or</span></div>`;
  const age = o.app ? `<input type="hidden" name="age" value="${o.age ? 1 : ""}">` : "";
  const byEmail = `<form method="post"${o.app ? " novalidate" : ""}><input type="hidden" name="intent" value="send"><input type="hidden" name="return_to" value="${rt}">${age}
         <label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required value="${esc(o.email || "")}">
         <button class="btn" type="submit">Email Me a Sign-In Code</button></form>`;
  const body =
    o.step === "email"
      ? `${(o.codeFirst ? [byEmail, or, providers] : [providers, or, byEmail]).join("\n         ")}
         ${o.app ? "" : `<p class="fine">By Continuing You Agree to the <a href="/policies">Terms and Privacy Policy</a>.</p>`}`
      : `<form method="post"><input type="hidden" name="intent" value="verify"><input type="hidden" name="return_to" value="${rt}">${age}
         <input type="hidden" name="email" value="${esc(o.email || "")}">
         <label for="code">6-Digit Code Sent to ${esc(o.email || "")}</label>
         <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required autofocus>
         <button class="btn" type="submit">Sign In</button></form>
         <form method="post"><input type="hidden" name="intent" value="send"><input type="hidden" name="return_to" value="${rt}">${age}
         <input type="hidden" name="email" value="${esc(o.email || "")}"><button class="link" type="submit">Send a New Code</button></form>`;
  if (o.app && o.step === "email") {
    const free = welcomePackOn() && /[?&]free-pack=1(?:&|$)/.test(o.returnTo);
    return simplePage("Sign In", `${free ? `<div class="ap-packs" aria-hidden="true">${["gold", "booster", "crown"].map((s) => `<img src="${fastUrl(`pack-${s}-side.webp`)}" alt="">`).join("")}</div>` : ""}<h1>${free ? "Sign In for Your Free Pack" : "Sign In to Cardbit"}</h1><p class="sub">New Here? Signing In Creates Your Account.${free ? " Then Join Our Emails and Text Alerts and Spin for One Free Pack." : ""}</p>
         <label class="ap-age"><input type="checkbox" id="ap-age"${o.age ? " checked" : ""}><span>I’m 18 or Older and Agree to the <a href="/policies" target="_blank" rel="noopener">Terms and Privacy Policy</a>.</span></label><p class="err" id="ap-msg" role="alert" hidden>${AGE_MSG}</p>${err}${note}${body}${APP_SCRIPT}`, APP_HEAD, { back: false });
  }
  return simplePage("Sign In", `<h1>Sign In to Cardbit</h1><p class="sub">New Here? Signing In Creates Your Account.</p>${o.step === "email" ? offer() : ""}${err}${note}${body}`);
}

// Signed-out visitors (the Dec 6 2026 SMS links here with return_to=/packs?free-pack=1) never heard about the free
// pack before signing in (bug test item 5). Shown only while the Welcome Pack / First Top-Up switches are on.
function offer() {
  const ft = firstTopupConfig();
  const pack = welcomePackOn();
  if (!pack && !ft.on) return "";
  const head = pack ? "Open a Free Pokémon Pack When You Join" : `+${ft.pct}% Bonus Cardbits on Your First Top-Up`;
  const lines = [
    pack ? (welcomeSignupOn() ? "Create Your Account, Join Our Emails and Text Alerts, Then Open One Free Pack. No Purchase Needed." : "Create Your Account and Open One Free Pack. No Purchase Needed.") : "",
    pack && ft.on ? `Your First Top-Up Also Gets +${ft.pct}% Bonus Cardbits.` : "",
  ].filter(Boolean).join(" ");
  return `<div class="offer" role="note"><b>${esc(head)}</b>${lines ? `<span>${esc(lines)}</span>` : ""}</div>`;
}
const html = (s: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(s, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...headers } });

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const returnTo = safeReturn(url.searchParams.get("return_to"));
  const fresh = url.searchParams.get("fresh") === "1";
  if (!fresh && (await currentCustomer(db, request))) return Response.redirect(new URL(returnTo, url).toString(), 303);
  const note = fresh ? "Staff tools need a fresh sign-in. Sign in again to continue." : undefined;
  return html(page({ codeFirst: codeFirst(request), chrome: appChromeOn(request), app: isApp(request), returnTo, step: "email", note, error: url.searchParams.get("error") || undefined }));
}

// The storefront's sign-in dialog posts here with Accept: application/json and gets JSON back
// (same rules, same cookie). Without it, this route serves the full-page fallback.
const wantsJson = (request: Request) => (request.headers.get("accept") || "").includes("application/json");
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  const asJson = wantsJson(request);
  const f = await request.formData();
  const returnTo = safeReturn(String(f.get("return_to") || ""));
  const email = String(f.get("email") || "").slice(0, 254);
  const app = isApp(request), age = f.get("age") === "1";
  try {
    if (f.get("intent") === "send") {
      await assertSignInRate(db, clientIp(request));
      const issued = await issueEmailCode(db, email, clientIp(request));
      await sendEmail(
        { db, mailer: mailerFromEnv() },
        "signin_code",
        issued.email,
        { code: issued.code, minutes: 10, email: issued.email, returnTo },
        issued.id,
      );
      if (asJson) return json({ ok: true, step: "code", email: issued.email });
      return html(page({ app, age, returnTo, step: "code", email: issued.email, note: "We emailed you a 6-digit code." }));
    }
    const customer = await verifyEmailCode(db, email, String(f.get("code") || ""));
    await recordSignupAge(db, customer.id, age);
    const cookie = await createSession(db, customer.id, request);
    if (asJson) return json({ ok: true, signedIn: true, returnTo }, 200, { "Set-Cookie": cookie });
    return new Response(null, { status: 303, headers: { Location: returnTo, "Set-Cookie": cookie } });
  } catch (e) {
    const known = e instanceof SignInError || e instanceof GuardRefused;
    if (!known) console.error("sign-in failed", e);
    const message = known ? (e as Error).message : "Sign-in is unavailable right now. Please try again.";
    if (asJson) return json({ error: message }, e instanceof GuardRefused ? 429 : known ? 400 : 500);
    return html(page({ codeFirst: codeFirst(request), chrome: appChromeOn(request), app, age, returnTo, step: f.get("intent") === "send" ? "email" : "code", email, error: message }), 400);
  }
}
