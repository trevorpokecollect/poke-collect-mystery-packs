// POST /api/store/logout -> {state} (signed out). Clears the site session cookie.
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { endSession } from "../site/core/auth.server";
import { storeState } from "../site/store/store.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { packState, wantsPacked } from "../site/store/packed-state";

export const loader = () => new Response("Not found", { status: 404 });

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  if (!sameOriginJson(request)) return json({ error: "Invalid request.", code: "invalid" }, 400);
  const cookie = await endSession(db, request);
  const state = await storeState(db, null);
  const res = json({ state: wantsPacked(request) ? packState(state) : state }); // ?packed=1: packed-state.ts
  if (typeof cookie === "string") res.headers.append("Set-Cookie", cookie);
  res.headers.set("Clear-Site-Data", '"cache"'); // Back/Forward copies of signed-in pages (Dec 13 2026)
  return res;
}
