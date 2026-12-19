// Support inbox → site (Email Tasks, Dec 4 2026). Server-to-server only: the support@cardbit.com Apps Script with
// SUPPORT_TASKS_SECRET and x-cardbit-support: tasks. It can propose tasks and read outcomes; it can never run one.
// POST {op:"lookup", fromEmail, senderVerified}                          → read-only account summary for the AI draft
// POST {op:"propose", threadId, messageId, kind, fromEmail, senderVerified, verifyNote, subject, excerpt, reason, doneReply}
//                                                                         → {id, status, accountFound, approvable}
// POST {op:"outcomes"}                                                   → finished tasks not yet picked up
// POST {op:"reported", ids}                                              → marks them picked up (drops data exports)
// POST {op:"mailday_prepare", fromEmail, senderVerified, photos[base64]} → delivered shipments + shrunk photos (read-only)
// POST {op:"mailday_render", fromEmail, senderVerified, shipmentId, photo, box, redact[]} → {image} the square it would post (read-only)
// POST {op:"mailday_submit", fromEmail, senderVerified, shipmentId, photo, box, redact[], alt, threadId, note}
//                                                                         → pays the Mail Day Reward once and posts the photo
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { MailDayError, maildayPrepare, maildayRender, maildaySubmit } from "../site/promos/mailday-auto.server";
import { EmailTaskError, lookupAccount, markReported, pendingOutcomes, proposeTask, supportTasksAuthorized } from "../site/support/email-tasks.server";

export const loader = () => new Response("Not found", { status: 404 });

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !supportTasksAuthorized(request)) return Response.json({ error: "Unavailable." }, { status: 403 });
  const raw = await request.text();
  // Mail Day ops carry photos (up to 4 of about 12 MB each, base64); everything else stays small.
  const photos = /^\s*\{\s*"op"\s*:\s*"mailday_/.test(raw.slice(0, 40));
  if (raw.length > (photos ? 70_000_000 : 16_000)) return Response.json({ error: "Too large." }, { status: 413 });
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 422 });
  }
  const headers = { "Cache-Control": "no-store" };
  try {
    if (b.op === "lookup") return Response.json(await lookupAccount(db, b), { headers });
    if (b.op === "propose") return Response.json(await proposeTask(db, b), { headers });
    if (b.op === "outcomes") return Response.json({ outcomes: await pendingOutcomes(db) }, { headers });
    if (b.op === "reported") return Response.json(await markReported(db, b.ids), { headers });
    if (b.op === "mailday_prepare") return Response.json(await maildayPrepare(db, b), { headers });
    if (b.op === "mailday_render") return Response.json(await maildayRender(db, b), { headers });
    if (b.op === "mailday_submit") return Response.json(await maildaySubmit(db, b), { headers });
  } catch (e) {
    if (e instanceof MailDayError) return Response.json({ error: e.message }, { status: e.status, headers });
    if (e instanceof EmailTaskError) return Response.json({ error: e.message }, { status: e.status, headers });
    throw e;
  }
  return Response.json({ error: "Unknown op." }, { status: 422, headers });
}
