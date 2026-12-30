// cardbit.com/mew: the Green RGB Mew Giveaway (Trevor, Dec 23 2026). Server-rendered; the free-entry form posts here and
// redirects back, so a refresh never resends. Switch, dates and staff preview: site/promos/mew-mode.ts. The staff preview
// shows sample numbers for each state and never writes to the database.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { clientIp, currentCustomer } from "../site/core/auth.server";
import { tcgplayerImage } from "../site/core/card-image";
import { takeToken } from "../site/core/guard.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { confirmSiteAge } from "../site/core/age.server";
import { isTestEmail } from "../site/core/test-accounts.server";
import { mewRulesHtml, siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { PlayPaused } from "../site/play/limits.server";
import { MewError, MewWhatnotNameError, claimMew, claimMewOnce, claimMewWhatnot, isMewOnce, mewView, mewWhatnot, settleMew } from "../site/promos/mew.server";
import { MEW_COOKIE, MEW_DAILY, MEW_ONCE, MEW_WEEK_BONUS, MEW_WHATNOT, mewMode, mewPreviewCookie, mewPublic, mewWhatnotMode, withMewWhatnotCopy } from "../site/promos/mew-mode";
import { MEW_CSS, MEW_SCRIPT, isMewPreview, mewHtml, mewPreviewBar, previewMew, type MewPage } from "../site/promos/mew-page";
import { nightDealsView } from "../site/promos/topup-event.server";
import { promoButtonBits } from "../site/promos/topup-spin.server";
import { welcomeBlock, welcomePackOn } from "../site/promos/welcome-pack.server";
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
  htmlResponse(simplePage("RGB Mew Giveaway", body, siteChromeHead() + appNavTags() + passTag(), { chrome: siteHeader("mew"), footer: siteFooter() + walletScript }), status, headers);

const page = (p: Omit<MewPage, "card" | "bits">, extra = "", err?: string, status = 200, headers: Record<string, string> = {}) =>
  shell(`${extra}${err ? `<p class="err" role="alert">${esc(err)}</p>` : ""}${mewHtml({ ...p, card: CARD, bits: assetUrl("cardbit-bits-card-emblem.png") })}<script>${MEW_SCRIPT}</script>`, status, headers);

/** The "+50 Entries!" note after a claim's redirect. Only amounts a claim can add are shown. */
const justAdded = (request: Request) => {
  const n = Number(new URL(request.url).searchParams.get("added"));
  return [MEW_DAILY, MEW_DAILY + MEW_WEEK_BONUS, MEW_ONCE, MEW_WHATNOT].some((v) => v === n || v * 2 === n) ? n : undefined;
};

type Customer = Awaited<ReturnType<typeof currentCustomer>>;
/** The free Welcome Pack this collector can still open; nothing once they hid its banner. */
async function freePack(customer: NonNullable<Customer>) {
  if (customer.welcomeHiddenAt) return null;
  const block = await welcomeBlock(db, customer.id);
  return block === "signup" ? "signup" : block ? null : "ready";
}
async function live(request: Request, customer: Customer, err?: string, status = 200, badName?: { typed: string; error: string }) {
  const now = new Date();
  await settleMew(db).catch((e) => console.error("[mew] settle", e));
  const [v, whatnot, deals] = await Promise.all([
    mewView(db, customer?.id ?? null, now),
    mewWhatnot(db, customer, request, now).catch((e) => (console.error("[mew] whatnot", e), null)), // the rest of the page still works
    nightDealsView(db, now).catch(() => null),
  ]);
  const pack = customer && v.claimed && v.phase === "open" ? await freePack(customer).catch((e) => (console.error("[mew] free pack", e), null)) : null;
  return page({ ...v, promoBits: promoButtonBits(deals?.freePackMin), freePack: pack, guestPack: !customer && welcomePackOn(), whatnot: whatnot && { ...whatnot, ...badName }, now: now.getTime(), signedIn: !!customer, added: justAdded(request), path: PATH }, "", err, status);
}

/** A staff account can open every state on the live page too (?view=…): sample numbers, nothing saved. */
const sampleView = (request: Request, v: { kind: string; customer?: Customer }) => {
  const view = new URL(request.url).searchParams.get("view");
  if (v.kind === "live" && !(view && isTestEmail(v.customer?.email))) return null;
  return view === "rules" || isMewPreview(view) ? view : v.kind === "live" ? null : ("open" as const);
};

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  const v = await visit(request);
  if (v.kind === "none") return v.res;
  const view = sampleView(request, v), open = v.kind === "live", whatnot = mewWhatnotMode() !== "off";
  if (!view) return live(request, v.customer);
  if (!open && new URL(request.url).searchParams.get("stop") === "1") return go("/", { "Set-Cookie": cookie(false) });
  if (view === "rules") return shell(`<style>${MEW_CSS}</style>${mewPreviewBar(PATH, "rules", open)}<div class="mw mw-rules">${withMewWhatnotCopy(mewRulesHtml(), whatnot)}</div>`);
  const sample = previewMew(view);
  return page({ ...sample, whatnot: whatnot ? sample.whatnot : null, added: justAdded(request), path: PATH }, mewPreviewBar(PATH, view, open), undefined, 200, open || mewPreviewCookie(request.headers.get("cookie")) ? {} : { "Set-Cookie": cookie(true) });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const v = await visit(request);
  if (v.kind === "none") return v.res;
  const form = await request.formData();
  const what = form.get("what");
  if (sampleView(request, v)) return go(what === "whatnot" ? `${PATH}?view=whatnot-done&added=${MEW_WHATNOT}` : `${PATH}?view=claimed&added=${isMewOnce(what) ? MEW_ONCE : MEW_DAILY}`);
  const customer = v.customer;
  if (!customer) return go(`/sign-in?return_to=${encodeURIComponent(PATH)}`);
  const ip = clientIp(request);
  if (!(await takeToken(`mew:c:${customer.id}`, { perMinute: 10, perHour: 60 })) || !(await takeToken(`mew:ip:${ip ?? "?"}`, { perMinute: 30, perHour: 300 })))
    return live(request, customer, "Too Many Tries. Wait a Minute and Try Again.", 429);
  try {
    const r = what === "whatnot" ? await claimMewWhatnot(db, customer, form.get("username")) : isMewOnce(what) ? await claimMewOnce(db, customer, what) : await claimMew(db, customer, { region: form.get("state"), adult: form.get("age") }, { ip });
    // The form's 18+ tick answers the site's own question too, so the free pack doesn't ask again.
    if (!what && form.get("age") === "on") await confirmSiteAge(db, customer.id, "prompt").catch((e) => console.error("[mew] age", e));
    return go(r.replay ? PATH : `${PATH}?added=${r.entries}`);
  } catch (e) {
    if (e instanceof MewWhatnotNameError) return live(request, customer, undefined, e.status, { typed: String(form.get("username") ?? "").slice(0, 60), error: e.message });
    if (e instanceof MewError) return live(request, customer, e.message, e.status);
    if (e instanceof PlayPaused) return live(request, customer, e.message, 409);
    throw e;
  }
}
