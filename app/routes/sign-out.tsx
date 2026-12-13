import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { endSession } from "../site/core/auth.server";

// Clear-Site-Data "cache" (Dec 13 2026): site pages may now be kept for Back/Forward; signing out drops them, so Back
// can't bring back a page drawn while signed in.
export async function action({ request }: ActionFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  return new Response(null, { status: 303, headers: { Location: "/", "Set-Cookie": await endSession(db, request), "Clear-Site-Data": '"cache"' } });
}
export const loader = () => new Response("Not found", { status: 404 });
