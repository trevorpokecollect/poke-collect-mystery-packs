// Card Broker staff tools ↔ site (Shopify-gap audit, Nov 25 2026). Server-to-server only (pairing secret).
// Card Broker authenticates its staff and enforces roles; x-cardbit-actor names who acted (audit trail).
// POST {op:"adjust", customerId, delta, reason, requestId, visibleNote?}       → {balance, ledgerId}
// POST {op:"reverse-pack", openingId, reason, requestId}                     → {refundedBits, balance}
// POST {op:"reverse-single", ledgerId, reason, requestId}                    → {refundedBits, balance}
// POST {op:"order", type, id}                                                → order page (summary, items, notes, timeline, actions)
// POST {op:"order-note", type, id, body}                                     → {id}
// POST {op:"close"|"reopen", customerId, reason, requestId}
// POST {op:"export", customerId, reason, requestId}                          → JSON of everything held about the person
// POST {op:"erase", customerId, reason, requestId, confirmEmail}             → privacy erase (account must be closed)
// POST {op:"staff-actions", customerId}                                      → staff actions on that customer
// POST {op:"cancel-plan", customerId, reason, requestId}                     → stop Pack Pass renewal {processorCanceled, perksUntil}
// POST {op:"events"}                                                         → recent and scheduled events (F11)
// POST {op:"event-create", kind:"double_xp"|"double_sparks", multiplier?, title?, startsAt, endsAt} → event
// POST {op:"slab-invasion-preview"}                                       → read-only: which slabs each Slab Invasion pack would take
// POST {op:"event-end", id}                                                  → ends a live event / removes a scheduled one
// POST {op:"pack-limited", packId, until|null, label?}                       → marks a pack Limited until a date (or clears it)
// POST {op:"refund-payment", type:"TOPUP"|"PASS", id, cents?, reason, requestId} → Stripe refund {refundId, cents, status}; the webhook takes the Cardbits back
// POST {op:"nexus"}                                                        → sales tax economic nexus report
// POST {op:"pc-buylist-credits", from, to}                                   → Cardbits paid by Poke-Collect's buylist (invoice credits)
// POST {op:"email-tasks", view:"open"|"done"}                                → Email Tasks queue (support inbox AI proposals)
// POST {op:"email-task-approve", id, confirmEmail?}                          → runs the task {status:"done"|"failed", error?}
// POST {op:"email-task-reject", id, note?}                                   → {status:"rejected"}
// POST {op:"whatnot-claims", view:"pending"|"approved"|"denied"|"all", q?}    → Whatnot Welcome Bonus queue + counts
// POST {op:"whatnot-approve", id}                                            → credits the bonus once {status, bits, ledgerId}
// POST {op:"whatnot-deny", id, reason}                                       → {status:"DENIED"} (reason shown to the collector)
// POST {op:"whatnot-suggest", id, verdict|kind, reason?, notes?|body?}     → (Card Broker forwards kind/body) pre-check advice on a waiting claim (no status change)
// POST {op:"whatnot-bill"}                                                   → every approved claim (Central day/month) for the Poke-Collect bill
// POST {op:"holiday"}                                                        → holiday switches, Advent stats, Mega Giveaway stats, 12 Days deals
// POST {op:"holiday-set", advent?, mega?, level?}                            → saves the switches (level locks after the first claim)
// POST {op:"holiday-12days-load"}                                            → creates the 12 Days of Cardbit deals once
// POST {op:"mega-hold", customerId, held}                                    → hold or release one Mega Giveaway entrant
// POST {op:"mew"}                                                            → Mew Giveaway entrants, entries, card state, who is in line
// POST {op:"mew-hold", customerId|email, held}                               → hold or release one Mew entrant
// POST {op:"mew-draw"}                                                       → runs the Mew drawing if it's due (also runs on its own)
// POST {op:"mew-award", customerId}                                          → the confirmed winner gets the held Mew in their Vault
// POST {op:"mew-next", customerId, reason}                                   → passes the person in line; the next backup is up
// POST {op:"mega-settle"}                                                    → runs the Mega drawing if it's due (also runs on its own)
// POST {op:"grail-escape"}                                                   → Grail Escape: on/off, tonight, last night, override, planned pack, card choices
// POST {op:"grail-escape-set", day?, packId?, copyId?, skip?}                → staff pick for a night (empty clears it; skip = no Grail Escape that night)
// POST {op:"grail-escape-start", packId?, copyId?, minutes?}                 → start tonight's now (once per Central day)
// POST {op:"grail-escape-end"}                                               → end the live one now (card back to the Card Shop)
// POST {op:"bars"} / {op:"bars-set", paused:true|false}                     → Pause Bars switch: hide every event bar + countdown (no deploy)
// POST {op:"spotlight"} / {op:"spotlight-end"}                               → Spotlight Mythic event state / end it now (card out, held cards back)
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { previewSlabInvasion } from "../site/engage/slab-invasion.server";
import { brokerActor, cardBrokerAuthorized } from "../site/core/internal-auth.server";
import {
  AdminError, addOrderNote, adjustBalance, cancelPlan, closeAccount, customerStaffActions, eraseCustomer, exportCustomer, orderDetail, reopenAccount, reversePack, reverseSingle,
} from "../site/core/admin-desk.server";
import { nexusReport } from "../site/core/nexus.server";
import { buylistCredits } from "../site/payments/pc-buylist.server";
import { EventError, createEvent, endEvent, listEvents, setPackLimited } from "../site/engage/events.server";
import { cancelAtProcessor } from "../site/payments/stripe-subscriptions.server";
import { sendPlanCanceledEmail } from "../site/play/plan-emails.server";
import { siteStripe, siteStripeConfig } from "../site/payments/stripe-site.server";
import { refundPayment } from "../site/payments/staff-refund.server";
import { EmailTaskError, approveTask, listTasks, rejectTask } from "../site/support/email-tasks.server";
import { WhatnotClaimError, approveClaim, billClaims, denyClaim, listClaims, suggestClaim } from "../site/promos/whatnot-bonus.server";
import { HolidayError, adventStats, holdMegaEntrant, holidaySettings, megaStats, setHolidaySettings, settleMega } from "../site/promos/holiday.server";
import { loadTwelveDays, seriesView } from "../site/engage/events.server";
import { MewError, awardMew, holdMewEntrant, mewStats, nextMewWinner, settleMew } from "../site/promos/mew.server";
import { barsStaffView, setBarsPaused } from "../site/engage/bars-pause.server";
import { endSpotlightNow, spotlightStaffView } from "../site/engage/spotlight.server";
import { EscapeError, endEscapeNow, escapeStaffView, setEscapeOverride, startEscape } from "../site/engage/grail-escape.server";

export const loader = () => new Response("Not found", { status: 404 });

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !cardBrokerAuthorized(request)) return Response.json({ error: "Unavailable." }, { status: 403 });
  const raw = await request.text();
  if (raw.length > 8000) return Response.json({ error: "Too large." }, { status: 413 });
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 422 });
  }
  const actor = brokerActor(request);
  const headers = { "Cache-Control": "no-store" };
  const ok = (v: unknown) => Response.json(v, { headers });
  try {
    switch (b.op) {
      case "adjust":
        return ok(await adjustBalance(db, actor, { customerId: b.customerId, delta: b.delta, reason: b.reason, requestId: b.requestId, visibleNote: b.visibleNote }));
      case "reverse-pack":
        return ok(await reversePack(db, actor, { openingId: b.openingId, reason: b.reason, requestId: b.requestId }));
      case "reverse-single":
        return ok(await reverseSingle(db, actor, { ledgerId: b.ledgerId, reason: b.reason, requestId: b.requestId }));
      case "order":
        return ok(await orderDetail(db, b.type, b.id));
      case "order-note":
        return ok(await addOrderNote(db, actor, { type: b.type, ref: b.id, body: b.body }));
      case "close":
        return ok(await closeAccount(db, actor, { customerId: b.customerId, reason: b.reason, requestId: b.requestId }));
      case "reopen":
        return ok(await reopenAccount(db, actor, { customerId: b.customerId, reason: b.reason, requestId: b.requestId }));
      case "export":
        return ok(await exportCustomer(db, actor, { customerId: b.customerId, reason: b.reason, requestId: b.requestId }));
      case "erase":
        return ok(await eraseCustomer(db, actor, { customerId: b.customerId, reason: b.reason, requestId: b.requestId, confirmEmail: b.confirmEmail }));
      case "events":
        return ok({ events: await listEvents(db) });
      case "event-create":
        return ok(await createEvent(db, actor, b));
      case "event-end":
        return ok(await endEvent(db, b.id));
      case "slab-invasion-preview": // read-only dry run of the Slab Invasion fill (Dec 17 2026)
        return ok(await previewSlabInvasion(db));
      case "pack-limited":
        return ok(await setPackLimited(db, b));
      case "staff-actions":
        return ok({ actions: await customerStaffActions(db, b.customerId) });
      case "cancel-plan": {
        const r = await cancelPlan(db, actor, { customerId: b.customerId, reason: b.reason, requestId: b.requestId }, cancelAtProcessor);
        const comp = r.subscriptionId ? (await db.siteSubscription.findUnique({ where: { id: r.subscriptionId }, select: { provider: true } }))?.provider === "comp" : false;
        if (!r.replay && r.subscriptionId && !comp) await sendPlanCanceledEmail(db, r.subscriptionId);
        return ok(r);
      }
      case "refund-payment": {
        const cfg = siteStripeConfig();
        return ok(await refundPayment(db, cfg ? siteStripe(cfg) : null, actor, { type: b.type, id: b.id, cents: b.cents, reason: b.reason, requestId: b.requestId }));
      }
      case "nexus":
        return ok(await nexusReport(db));
      case "email-tasks":
        return ok(await listTasks(db, b));
      case "email-task-approve":
        return ok(await approveTask(db, actor, b, { cancelAtProcessor, sendPlanCanceledEmail }));
      case "email-task-reject":
        return ok(await rejectTask(db, actor, b));
      case "whatnot-claims":
        return ok(await listClaims(db, { view: b.view, q: b.q }));
      case "whatnot-approve":
        return ok(await approveClaim(db, actor, { id: b.id }));
      case "whatnot-deny":
        return ok(await denyClaim(db, actor, { id: b.id, reason: b.reason }));
      case "whatnot-suggest":
        return ok(await suggestClaim(db, actor, { id: b.id, verdict: b.verdict ?? b.kind, reason: b.reason, notes: b.notes ?? b.body }));
      case "whatnot-bill":
        return ok(await billClaims(db));
      case "holiday":
        return ok({ settings: await holidaySettings(db, true), advent: await adventStats(db), mega: await megaStats(db), deals: await seriesView(db) });
      case "holiday-set":
        return ok({ settings: await setHolidaySettings(db, actor, b) });
      case "holiday-12days-load":
        return ok(await loadTwelveDays(db, actor));
      case "mega-hold":
        return ok(await holdMegaEntrant(db, actor, String(b.customerId ?? ""), b.held === true));
      case "mega-settle":
        return ok({ drawn: await settleMega(db), mega: await megaStats(db) });
      case "mew":
        return ok(await mewStats(db));
      case "mew-hold":
        return ok(await holdMewEntrant(db, actor, String(b.customerId ?? ""), b.held === true));
      case "mew-draw":
        return ok({ ran: await settleMew(db), ...(await mewStats(db)) });
      case "mew-award":
        return ok(await awardMew(db, actor, b.customerId));
      case "mew-next":
        return ok(await nextMewWinner(db, actor, b.customerId, b.reason));
      case "bars":
        return ok(await barsStaffView(db));
      case "bars-set":
        if (typeof b.paused !== "boolean") return Response.json({ error: "paused must be true or false." }, { status: 422, headers });
        return ok(await setBarsPaused(db, actor, b.paused));
      case "grail-escape":
        return ok(await escapeStaffView(db));
      case "grail-escape-set":
        return ok(await setEscapeOverride(db, actor, b));
      case "grail-escape-start": {
        const minutes = Number(b.minutes ?? 60);
        if (!Number.isInteger(minutes) || minutes < 5 || minutes > 180) return Response.json({ error: "Minutes must be 5-180." }, { status: 422, headers });
        return ok(await startEscape(db, { actor, packId: typeof b.packId === "string" ? b.packId : null, copyId: typeof b.copyId === "string" ? b.copyId : null, minutes }));
      }
      case "grail-escape-end":
        return ok(await endEscapeNow(db));
      case "spotlight":
        return ok(await spotlightStaffView(db));
      case "spotlight-end":
        return ok(await endSpotlightNow(db));
      case "pc-buylist-credits": {
        const from = new Date(String(b.from)), to = new Date(String(b.to));
        if (Number.isNaN(+from) || Number.isNaN(+to) || to <= from || +to - +from > 400 * 86_400_000) return Response.json({ error: "Bad date range." }, { status: 422 });
        return ok({ credits: await buylistCredits(db, from, to) });
      }
    }
  } catch (e) {
    if (e instanceof AdminError) return Response.json({ error: e.message }, { status: e.status, headers });
    if (e instanceof EventError) return Response.json({ error: e.message }, { status: 422, headers });
    if (e instanceof EmailTaskError) return Response.json({ error: e.message }, { status: e.status, headers });
    if (e instanceof WhatnotClaimError) return Response.json({ error: e.message }, { status: e.status, headers });
    if (e instanceof HolidayError || e instanceof MewError) return Response.json({ error: e.message }, { status: e.status, headers });
    if (e instanceof EscapeError) return Response.json({ error: e.message }, { status: e.status, headers });
    throw e;
  }
  return Response.json({ error: "Unknown op." }, { status: 422, headers });
}
