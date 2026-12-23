// cardbit.com/mew: the Green RGB Mew Giveaway (Trevor, Dec 23 2026). Server-rendered; the free-entry form posts here and
// redirects back, so a refresh never resends. Switch, dates and staff preview: site/promos/mew-mode.ts. The staff preview
// shows sample numbers for each state and never writes to the database.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { clientIp, currentCustomer } from "../site/core/auth.server";
import { tcgplayerImage } from "../site/core/card-image";
import { takeToken } from "../site/core/guard.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { isTestEmail } from "../site/core/test-accounts.server";
import { mewRulesHtml, siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { PlayPaused } from "../site/play/limits.server";
import { MewError, claimMew, claimMewOnce, isMewOnce, mewView, settleMew } from "../site/promos/mew.server";
import { MEW_COOKIE, MEW_DAILY, MEW_ONCE, MEW_WEEK_BONUS, mewMode, mewPreviewCookie, mewPublic } from "../site/promos/mew-mode";
import { MEW_CSS, MEW_SCRIPT, isMewPreview, mewHtml, mewPreviewBar, previewMew, type MewPage } from "../site/promos/mew-page";
import { appNavTags, assetUrl, passTag } from "../site/shell.server";
import { sameOrigin } from "../site/shipping/staff.server";
import { gateApi, gatePage } from "../site/waitlist/gate.server";

const on = () => process.env.CARDBIT_SITE === "on";
const PATH = "/mew";
const CARD = tcgplayerImage(717608)!; // Mew G/RGB, 30th Celebration
const go = (to: string, headers: Record<string, string> = {}) => new Response(null, { status: 303, headers: { Location: to, "Cache-Control": "no-store", ...headers } });
const cookie = (on: boolean) => `${MEW_COOKIE}=${on ? 1 : ""}; Path=/; Max-Age=${on ? 4 * 86_400 : 0}; SameSite=Lax; Secure`;

/** live: the real thing. preview: a staff account looking before it opens. Otherwise where to send the visitor. */
async function visit(request: Request) {
  const customer = await currentCustomer(db, request);
  if (mewPublic()) return { kind: "live" as const, customer };
  if (mewMode() !== "off" && isTestEmail(customer?.email)) return { kind: "preview" as const, customer };
  if (mewMode() === "off") return { kind: "none" as const, res: new Response("Not found", { status: 404 }) };
  // Not open yet: a signed-out visitor may be staff on a new phone; anyone else has nothing to see here.
  return { kind: "none" as const, res: customer ? go("/") : go(`/sign-in?return_to=${encodeURIComponent(PATH)}`) };
}

const shell = (body: string, status = 200, headers: Record<string, string> = {}) =>
  htmlResponse(simplePage("Green RGB Mew Giveaway", body, siteChromeHead() + appNavTags() + passTag(), { chrome: siteHeader("mew"), footer: siteFooter() + walletScript }), status, headers);

const page = (p: Omit<MewPage, "card" | "bits">, extra = "", err?: string, status = 200, headers: Record<string, string> = {}) =>
  shell(`${extra}${err ? `<p class="err" role="alert">${esc(err)}</p>` : ""}${mewHtml({ ...p, card: CARD, bits: assetUrl("cardbit-bits-card-emblem.png") })}<script>${MEW_SCRIPT}</script>`, status, headers);

/** The "+50 Entries!" note after a claim's redirect. Only amounts a claim can add are shown. */
const justAdded = (request: Request) => {
  const n = Number(new URL(request.url).searchParams.get("added"));
  return [MEW_DAILY, MEW_DAILY + MEW_WEEK_BONUS, MEW_ONCE].includes(n) ? n : undefined;
};

async function live(request: Request, customer: Awaited<ReturnType<typeof currentCustomer>>, err?: string, status = 200) {
  const now = new Date();
  await settleMew(db).catch((e) => console.error("[mew] settle", e));
  const v = await mewView(db, customer?.id ?? null, now);
  return page({ ...v, now: now.getTime(), signedIn: !!customer, added: justAdded(request), path: PATH }, "", err, status);
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  const v = await visit(request);
  if (v.kind === "none") return v.res;
  if (v.kind === "live") return live(request, v.customer);
  const q = new URL(request.url).searchParams;
  if (q.get("stop") === "1") return go("/", { "Set-Cookie": cookie(false) });
  if (q.get("view") === "rules") return shell(`<style>${MEW_CSS}</style>${mewPreviewBar(PATH, "rules")}<div class="mw mw-rules">${mewRulesHtml()}</div>`);
  const view = isMewPreview(q.get("view")) ? (q.get("view") as Parameters<typeof previewMew>[0]) : "open";
  return page({ ...previewMew(view), added: justAdded(request), path: PATH }, mewPreviewBar(PATH, view), undefined, 200, mewPreviewCookie(request.headers.get("cookie")) ? {} : { "Set-Cookie": cookie(true) });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const v = await visit(request);
  if (v.kind === "none") return v.res;
  const form = await request.formData();
  const what = form.get("what");
  if (v.kind === "preview") return go(`${PATH}?view=claimed&added=${isMewOnce(what) ? MEW_ONCE : MEW_DAILY}`);
  const customer = v.customer;
  if (!customer) return go(`/sign-in?return_to=${encodeURIComponent(PATH)}`);
  const ip = clientIp(request);
  if (!(await takeToken(`mew:c:${customer.id}`, { perMinute: 10, perHour: 60 })) || !(await takeToken(`mew:ip:${ip ?? "?"}`, { perMinute: 30, perHour: 300 })))
    return live(request, customer, "Too Many Tries. Wait a Minute and Try Again.", 429);
  try {
    const r = isMewOnce(what) ? await claimMewOnce(db, customer, what) : await claimMew(db, customer, { region: form.get("state"), adult: form.get("age") }, { ip });
    return go(r.replay ? PATH : `${PATH}?added=${r.entries}`);
  } catch (e) {
    if (e instanceof MewError) return live(request, customer, e.message, e.status);
    if (e instanceof PlayPaused) return live(request, customer, e.message, 409);
    throw e;
  }
}
