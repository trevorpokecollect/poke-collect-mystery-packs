// cardbit.com/build-a-bitbot (Trevor, Jan 1 2027): the daily event after the New Year Countdown. Server-rendered; the
// button posts here and redirects back, so a refresh never resends. The landing plays from ?added=1 and only when today's
// claim is stored, so it can't show a reward that wasn't paid. Switch and dates: site/promos/build-bot-mode.ts.
// The staff preview shows any number of parts and never writes to the database.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { clientIp, currentCustomer } from "../site/core/auth.server";
import { takeToken } from "../site/core/guard.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { isTestEmail } from "../site/core/test-accounts.server";
import { appNavTags, assetUrl, passTag } from "../site/shell.server";
import { siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { gateApi, gatePage } from "../site/waitlist/gate.server";
import { PlayPaused } from "../site/play/limits.server";
import { BuildBotError, addPart, buildBotView } from "../site/promos/build-bot.server";
import { BOT_PREVIEW_COOKIE, BUILD_BOT_PATH as PATH, BUILD_BOT_START_UTC, buildBotMode, previewParts } from "../site/promos/build-bot-mode";
import { PART_COUNT } from "../site/promos/build-bot-art";
import { BUILD_SCRIPT, buildHtml, claimBits, previewBar, type BuildPage } from "../site/promos/build-bot-page";

const on = () => process.env.CARDBIT_SITE === "on";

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
const cookie = (parts: number | null) => `${BOT_PREVIEW_COOKIE}=${parts ?? ""}; Path=/; Max-Age=${parts == null ? 0 : 2 * 86_400}; SameSite=Lax; Secure`;

/** live: the real thing. preview: a staff account looking before it opens. Otherwise where to send the visitor. */
async function visit(request: Request) {
  const mode = buildBotMode(), open = mode === "on" && Date.now() >= BUILD_BOT_START_UTC;
  const customer = await currentCustomer(db, request);
  if (open) return { kind: "live" as const, customer };
  if (mode === "off") return { kind: "none" as const, res: new Response("Not found", { status: 404 }) };
  if (isTestEmail(customer?.email)) return { kind: "preview" as const, customer };
  // Not open yet: a signed-out visitor may be staff on a new phone; anyone else has nothing to see here.
  return { kind: "none" as const, res: customer ? go("/") : go(`/sign-in?return_to=${encodeURIComponent(PATH)}`) };
}

function page(body: Omit<BuildPage, "bits">, extra = "", err?: string, status = 200, headers: Record<string, string> = {}) {
  return htmlResponse(
    simplePage(
      "Build-A-BitBot",
      `${extra}${err ? `<p class="err" role="alert">${esc(err)}</p>` : ""}${buildHtml({ ...body, bits: assetUrl("cardbit-bits-card-emblem.png") })}<script>${BUILD_SCRIPT}</script>`,
      siteChromeHead() + appNavTags() + passTag(),
      { chrome: siteHeader("build-a-bitbot"), footer: siteFooter() + walletScript },
    ),
    status,
    headers,
  );
}

async function live(request: Request, customer: Awaited<ReturnType<typeof currentCustomer>>, err?: string, status = 200) {
  const now = new Date(), v = await buildBotView(db, customer?.id ?? null, now);
  const added = v.claimedToday && new URL(request.url).searchParams.get("added") === "1" ? { part: v.claims <= PART_COUNT ? v.claims : 0, bits: claimBits(v.claims) } : null;
  return page({ ...v, signedIn: !!customer, now: now.getTime(), path: PATH, added }, "", err, status);
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  const v = await visit(request);
  if (v.kind === "none") return v.res;
  if (v.kind === "live") return live(request, v.customer);
  // Staff preview: any number of parts, nothing saved. The same clock time, moved to the matching event day.
  const q = new URL(request.url).searchParams;
  if (q.get("stop") === "1") return go("/", { "Set-Cookie": cookie(null) });
  const ask = q.get("parts"), parts = ask && /^\d{1,2}$/.test(ask) && Number(ask) <= PART_COUNT ? Number(ask) : previewParts(request.headers.get("cookie")) ?? 0;
  const bought = q.get("bought") !== "0", added = q.get("added") === "1" && parts > 0;
  const day = Math.max(1, parts + (added ? 0 : 1)), now = BUILD_BOT_START_UTC + (day - 1) * 86_400_000 + ((Date.now() - 6 * 3_600_000) % 86_400_000);
  return page({ claims: parts, claimedToday: added, bought, signedIn: true, day, now, skew: now - Date.now(), path: PATH, added: added ? { part: parts, bits: claimBits(parts) } : null }, previewBar(PATH, parts, bought), undefined, 200, { "Set-Cookie": cookie(parts) });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const v = await visit(request);
  if (v.kind === "none") return v.res;
  if (v.kind === "preview") return go(`${PATH}?parts=${Math.min(PART_COUNT, (previewParts(request.headers.get("cookie")) ?? 0) + 1)}&added=1`);
  const customer = v.customer;
  if (!customer) return go(`/sign-in?return_to=${encodeURIComponent(PATH)}`);
  const ip = clientIp(request);
  if (!(await takeToken(`buildbot:c:${customer.id}`, { perMinute: 10, perHour: 60 })) || !(await takeToken(`buildbot:ip:${ip ?? "?"}`, { perMinute: 30, perHour: 300 })))
    return live(request, customer, "Too Many Tries. Wait a Minute and Try Again.", 429);
  try {
    await addPart(db, customer, { ip });
    return go(`${PATH}?added=1`);
  } catch (e) {
    if (e instanceof BuildBotError) return live(request, customer, e.message, e.status);
    if (e instanceof PlayPaused) return live(request, customer, e.message, 409);
    throw e;
  }
}
