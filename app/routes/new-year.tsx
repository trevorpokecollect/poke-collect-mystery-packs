// cardbit.com/new-year (Trevor, Dec 23 2026): the New Year Countdown. Server-rendered; the Launch form posts here and
// redirects back, so a refresh never resends. The launch video plays from ?launched=N and only after the stored claim
// is found, so it can't show a reward that wasn't paid. Switch, dates and staff preview: site/promos/new-year-mode.ts.
// The staff preview walks through any day and never writes to the database.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { createHash } from "node:crypto";
import heroSource from "../../public/site/js/cardbit-new-year-hero.js?raw";
import db from "../db.server";
import { clientIp, currentCustomer } from "../site/core/auth.server";
import { takeToken } from "../site/core/guard.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { isTestEmail } from "../site/core/test-accounts.server";
import { appNavTags, assetUrl, passTag } from "../site/shell.server";
import { siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { gateApi, gatePage } from "../site/waitlist/gate.server";
import { PlayPaused } from "../site/play/limits.server";
import { spinLockOn, unlocked } from "../site/promos/unlock.server";
import { NewYearError, launchRocket, newYearView } from "../site/promos/new-year.server";
import { NEW_YEAR_START_UTC, NEW_YEAR_UTC, PREVIEW_COOKIE, newYearMode, previewDay } from "../site/promos/new-year-mode";
import { COUNTDOWN_SCRIPT, countdownHtml, previewBar, previewRockets } from "../site/promos/new-year-page";

const on = () => process.env.CARDBIT_SITE === "on";
const PATH = "/new-year";
const HERO_V = createHash("sha256").update(heroSource).digest("hex").slice(0, 10);
/** ChatGPT-made art. Bump when a file in img/new-year changes. */
const ART_V = "1";
const art = (name: string) => `/site/img/new-year/${name}.webp?v=${ART_V}`;
/** The home banner's fireworks footage, in its order, so a phone reuses the two sheets it already has. */
const SHEETS = ["violet", "gold", "cyan", "ice"].map((c) => `/site/img/events/firework-${c}.webp?v=3`);

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return host === new URL(request.url).host || host === request.headers.get("x-forwarded-host");
  } catch {
    return false;
  }
}
const go = (to: string, headers: Record<string, string> = {}) => new Response(null, { status: 303, headers: { Location: to, "Cache-Control": "no-store", ...headers } });
const cookie = (day: number | null) => `${PREVIEW_COOKIE}=${day ?? ""}; Path=/; Max-Age=${day == null ? 0 : 4 * 86_400}; SameSite=Lax; Secure`;

/** live: the real thing. preview: a staff account looking before it opens. Otherwise where to send the visitor. */
async function visit(request: Request) {
  const mode = newYearMode(), now = Date.now(), open = mode === "on" && now >= NEW_YEAR_START_UTC;
  const customer = await currentCustomer(db, request);
  if (open) return { kind: "live" as const, customer };
  if (mode !== "off" && isTestEmail(customer?.email)) return { kind: "preview" as const, customer };
  if (mode === "off") return { kind: "none" as const, res: new Response("Not found", { status: 404 }) };
  // Not open yet: a signed-out visitor may be staff on a new phone; anyone else has nothing to see here.
  return { kind: "none" as const, res: customer ? go("/") : go(`/sign-in?return_to=${encodeURIComponent(PATH)}`) };
}

function page(body: { rockets: Parameters<typeof countdownHtml>[0]["rockets"]; bought: boolean; signedIn: boolean; now: number; skew?: number; path: string; next?: string; launched?: number | null }, extra = "", err?: string, status = 200, headers: Record<string, string> = {}) {
  const revealed = body.launched == null ? null : body.rockets.find((r) => r.left === body.launched && r.state === "launched") ?? null;
  const html = countdownHtml({ ...body, art, sheets: SHEETS, rig: assetUrl("cardbit-latch-rig-cut.webp"), bits: assetUrl("cardbit-bits-card-emblem.png"), sparks: assetUrl("cardbit-sparks.svg"), revealed });
  return htmlResponse(
    simplePage(
      "New Year Countdown",
      `${extra}${err ? `<p class="err" role="alert">${esc(err)}</p>` : ""}${html}<script>${COUNTDOWN_SCRIPT}</script><script src="/site/js/cardbit-new-year-hero.js?v=${HERO_V}" defer></script>`,
      siteChromeHead() + appNavTags() + passTag(),
      { chrome: siteHeader("new-year"), footer: siteFooter() + walletScript },
    ),
    status,
    headers,
  );
}

const digit = (v: string | null) => (v != null && /^[0-6]$/.test(v) ? Number(v) : null);

async function live(request: Request, customer: Awaited<ReturnType<typeof currentCustomer>>, err?: string, status = 200) {
  const now = new Date();
  const v = await newYearView(db, customer?.id ?? null, now);
  return page({ ...v, signedIn: !!customer, now: now.getTime(), path: PATH, launched: digit(new URL(request.url).searchParams.get("launched")) }, "", err, status);
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  const v = await visit(request);
  if (v.kind === "none") return v.res;
  if (v.kind === "live") return live(request, v.customer);
  // Staff preview: any day, nothing saved. The same clock time, moved to the day being previewed.
  const q = new URL(request.url).searchParams;
  if (q.get("preview") === "off") return go("/", { "Set-Cookie": cookie(null) });
  const day = digit(q.get("day")) ?? previewDay(request.headers.get("cookie")) ?? 3;
  const launched = digit(q.get("launched")), done = launched === day || q.get("done") === "1";
  const now = NEW_YEAR_UTC - day * 86_400_000 + ((Date.now() - 6 * 3_600_000) % 86_400_000);
  const base = `${PATH}?day=${day}`;
  return page({ rockets: previewRockets(day, done), bought: true, signedIn: true, now, skew: now - Date.now(), path: base, next: `${base}&done=1`, launched }, previewBar(PATH, day), undefined, 200, { "Set-Cookie": cookie(day) });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const v = await visit(request);
  if (v.kind === "none") return v.res;
  const left = String((await request.formData()).get("left") ?? "");
  if (v.kind === "preview") return go(`${PATH}?day=${digit(left) ?? 3}&launched=${digit(left) ?? 3}`);
  const customer = v.customer;
  if (!customer) return go(`/sign-in?return_to=${encodeURIComponent(PATH)}`);
  const ip = clientIp(request);
  if (!(await takeToken(`newyear:c:${customer.id}`, { perMinute: 10, perHour: 60 })) || !(await takeToken(`newyear:ip:${ip ?? "?"}`, { perMinute: 30, perHour: 300 })))
    return live(request, customer, "Too Many Tries. Wait a Minute and Try Again.", 429);
  try {
    if (spinLockOn() && !(await unlocked(db, customer))) return live(request, customer, "Rockets Unlock With Your First Top-Up. Buy Cardbits to Launch Today's Rocket.", 403);
    const { claim } = await launchRocket(db, customer, left, { ip });
    return go(`${PATH}?launched=${claim.door}`);
  } catch (e) {
    if (e instanceof NewYearError) return live(request, customer, e.message, e.status);
    if (e instanceof PlayPaused) return live(request, customer, e.message, 409);
    throw e;
  }
}
