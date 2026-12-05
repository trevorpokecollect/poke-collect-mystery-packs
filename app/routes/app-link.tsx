// GET /app-link?code=..&to=/path : opened by the iPhone app in Safari's sheet. Signs the sheet in as the app's
// customer (one-time code from POST /api/app/web-link) and redirects to the path. An expired or reused code
// just goes to the path signed out (the page asks them to sign in).
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { SESSION_COOKIE, createSessionToken, setCookie } from "../site/core/auth.server";
import { HandoffError, redeemWebLink, validWebPath } from "../site/core/app-handoff.server";

const noStore = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

// Marks the page as opened from the app (cb_app=1) so the site can show app-only screens in Safari's sheet,
// whose user agent is plain Safari (Trevor, Dec 5 2026: one-tap Buy sheet in the app only, not the website yet).
function markFromApp(path: string): string {
  const hash = path.indexOf("#");
  const base = hash < 0 ? path : path.slice(0, hash);
  const frag = hash < 0 ? "" : path.slice(hash);
  return base + (base.includes("?") ? "&" : "?") + "cb_app=1" + frag;
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const to = url.searchParams.get("to");
  const fallback = markFromApp(validWebPath(to) ? to : "/");
  try {
    const { customer } = await redeemWebLink(db, url.searchParams.get("code"), to);
    const { token, expiresAt } = await createSessionToken(db, customer.id, request, "app-web:");
    const headers = new Headers({ ...noStore, Location: fallback });
    headers.append("Set-Cookie", setCookie(SESSION_COOKIE, token, Math.floor((expiresAt.getTime() - Date.now()) / 1000)));
    return new Response(null, { status: 302, headers });
  } catch (e) {
    if (!(e instanceof HandoffError)) throw e;
    return new Response(null, { status: 302, headers: { ...noStore, Location: fallback } });
  }
}
