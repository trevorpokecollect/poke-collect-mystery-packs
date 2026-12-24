// The ad cookie choice that goes along when Facebook's or Instagram's own browser opens Chrome or Safari (app-chrome.ts). Those
// keep cookies of their own, so whoever had already tapped Accept or Decline was asked again there, and sign-ups finished there
// were no longer counted for Meta's ads for the people who had accepted (meta-capi.server.ts; the ads aim at sign-ups).
//
// SITE_APP_CHOICE (Railway):
//   staff (default)  only where a page was opened to try it out: ?free-pack-page=1 (ad-pack.ts) or ?open-chrome=1.
//   on / off         everyone who leaves those browsers for Chrome or Safari / nobody.
//
// The link can't be trusted to say what someone chose, so the server writes it: /auth/app-choice reads the choice from the
// browser that made it and signs it for that connection, and it counts there for half an hour. A link made by anyone else, passed
// on, or opened somewhere else carries nothing, and the person is asked as usual. It never replaces a choice already made in the
// browser that opens, or a Global Privacy Control signal.
import { createHmac, timingSafeEqual } from "node:crypto";
import { clientIp } from "../region.server";
import { appChoiceMode, CHROME_COOKIE } from "./app-chrome";

const CARRY_MS = 30 * 60_000;
type Env = Record<string, string | undefined>;
/** Every copy of the server needs the same key, so it is made from a secret they share, for this use only. None set: nothing goes along. */
function sign(choice: string, at: string, ip: string, env: Env) {
  const secret = env.GOOGLE_CLIENT_SECRET;
  if (!secret) return null;
  const key = createHmac("sha256", secret).update("cardbit-app-choice-v1").digest();
  return createHmac("sha256", key).update(`${choice}|${at}|${ip}`).digest("base64url").slice(0, 24);
}
const cookieOf = (request: Request, name: string) => new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(request.headers.get("cookie") ?? "")?.[1] ?? null;

/** What the link carries for this browser's own choice (`cc=`), or null when there is none or it doesn't go along. */
export function choiceToCarry(request: Request, now = Date.now(), env: Env = process.env): string | null {
  const mode = appChoiceMode(env), ip = clientIp(request), choice = cookieOf(request, "cb_consent");
  if (mode === "off" || !ip || (choice !== "granted" && choice !== "denied")) return null;
  if (mode === "staff" && cookieOf(request, CHROME_COOKIE) !== "1" && new URL(request.url).searchParams.get("try") !== "1") return null;
  const c = choice === "granted" ? "1" : "0", at = String(now), sig = sign(c, at, ip, env);
  return sig && `${c}-${at}-${sig}`;
}

/** The Set-Cookie headers for a choice that came along. With a yes, the ad click's id goes in Meta's own `_fbc` cookie as its
 *  pixel would write it, because the pixel only loads after the sign-up is reported. */
export function carriedChoice(request: Request, now = Date.now(), env: Env = process.env): string[] {
  const url = new URL(request.url), ip = clientIp(request);
  const m = /^([01])-(\d{13})-([\w-]{24})$/.exec(url.searchParams.get("cc") ?? "");
  if (!m || !ip || cookieOf(request, "cb_consent") !== null) return [];
  const [, c, at, sig] = m, age = now - Number(at), want = sign(c, at, ip, env);
  if (!want || age < -60_000 || age > CARRY_MS || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return []; // a minute's leeway between servers' clocks
  const yes = c === "1", secure = url.hostname === "localhost" ? "" : "; Secure";
  if (yes && request.headers.get("sec-gpc") === "1") return [];
  const out = [`cb_consent=${yes ? "granted" : "denied"}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`];
  const click = /[?&]fbclid=([A-Za-z0-9_-]{10,500})(?:&|$)/.exec(url.searchParams.get("return_to") ?? "")?.[1];
  if (yes && click && cookieOf(request, "_fbc") === null) out.push(`_fbc=fb.1.${at}.${click}; Path=/; Max-Age=7776000; SameSite=Lax${secure}`);
  return out;
}

/** A page's answer with the choice that came along added. */
export function withCarriedChoice(request: Request, res: Response) {
  const add = carriedChoice(request);
  if (!add.length) return res;
  const headers = new Headers(res.headers);
  add.forEach((c) => headers.append("Set-Cookie", c));
  return new Response(res.body, { status: res.status, headers });
}
