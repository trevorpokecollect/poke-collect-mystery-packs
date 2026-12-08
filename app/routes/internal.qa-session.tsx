// Nightly bug check: POST {email} with "Authorization: Bearer <SITE_QA_TOKEN>" -> {cookie, token, expiresAt}.
// See app/site/qa/qa-session.server.ts for the rules. Answers 404 to everything else so the route stays unadvertised.
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { QaError, issueQaSession, qaAuthorized } from "../site/qa/qa-session.server";

const notFound = () => new Response("Not found", { status: 404 });
export const loader = notFound;

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !qaAuthorized(request)) return notFound();
  const raw = await request.text();
  if (raw.length > 1000) return Response.json({ error: "Too large." }, { status: 413 });
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 422 });
  }
  try {
    return Response.json(await issueQaSession(db, b.email, request), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof QaError) {
      console.warn(`[qa-session] refused ${e.message}`);
      return Response.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }
}
