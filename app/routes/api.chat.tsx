// GET/POST /api/chat: Cardbit site live chat (see app/site/play/chat.server.ts). 404 unless
// CARDBIT_SITE=on and SITE_CHAT=on.
//   GET ?room=main|club            -> { access, messages, announcement }
//   POST {action:"send", room, body, replyTo?}   (replyTo = a message id in the same room)
//   POST {action:"delete", id}               (staff)
//   POST {action:"mute", id, hours}          (staff; mutes the message's author, hours "ban" = ban; clears their last 24 h)
//   POST {action:"clear", id}                (staff; clears the author's last 24 h of messages, no mute)
//   POST {action:"unmute", key | id}         (staff; lifts a mute or ban)
//   POST {action:"mutes"}                    (staff) -> { mutes }
//   POST {action:"report", id, reason}       (any reader, someone else's message; see chat-moderation.server.ts)
//   POST {action:"emote", room, emote}       (send an emote reaction message; Dec 1 2026)
//   POST {action:"react", room, id, emote}   (react to a message; emote null clears your reaction)
//   POST {action:"hide_pin", pin:"ann"|"potw", id?}   (hide the pinned announcement or vote on this account)
import { FREE_CHAT_GAP_MS, communityAccess, communityLock, type CommunityAccess } from "../site/promos/unlock.server";
import { hasOffer, offerPreview } from "../site/promos/buyer-offers";
import { isTestEmail } from "../site/core/test-accounts.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { ChatError, MUTE_HOURS, chatAccess, chatOn, deleteMessage, clearMessages, isRoom, listMessages, markSeen, muteAuthor, mutedList, unmuteAuthor, onlineCounts, reactToMessage, sendEmote, sendMessage } from "../site/play/chat.server";
import { emoteView } from "../site/play/emotes.server";
import { gateApi } from "../site/waitlist/gate.server";
import { ReportError, reportMessage } from "../site/play/chat-moderation.server";
import { onlineIn } from "../site/play/chat.server";
import { socialOn } from "../site/engage/social/flags";
import { whoIsHere } from "../site/engage/social/presence.server";
import { unreadDirect } from "../site/engage/social/friends.server";
import { votedThisWeek } from "../site/engage/pull-of-week.server";
import { liveAnnouncement } from "../site/play/chat-announce.server";
import { hiddenPins, hidePin } from "../site/play/chat-pins.server";

const off = () => !siteOn() || !chatOn();

// Staff preview of the open chat (Dec 23 2026, /new-buyer-offers): a staff device sees and gets the slower pace.
const previewsFreeChat = (request: Request, customer: { email: string } | null) => !!customer && isTestEmail(customer.email) && /^(tour|hour)$/.test(offerPreview(request.headers.get("cookie")) ?? "");

/** Longest "Online Now" list. The usual poll keeps the short one; the whole list loads only while that window is open (?here=all). */
const HERE_ALL = 200;

async function view(customer: Awaited<ReturnType<typeof currentCustomer>>, room: unknown, preview = false, hereAll = false) {
  const r = isRoom(room) ? room : "main";
  const access = await chatAccess(db, customer);
  const member = access.canRead && customer ? customer : null;
  // Speed pass (Dec 8 2026): chat polls every few seconds while open, and these reads only need the access check, so
  // they run together instead of one after another (the poll took ~750 ms).
  const roomOk = access.canRead && (r === "main" || access.club);
  const [messages, here, social, emotes, potwVoted, online, community, announcement, pinsHidden] = await Promise.all([
    listMessages(db, access, r, customer?.id),
    // Who's Here (Dec 1 2026): the live count plus faces of collectors in the room (public profiles only; the rest count).
    // Everyone signed in, free accounts included, for SITE_FREE_CHAT accounts (Trevor, Dec 23 2026).
    member
      ? (hasOffer("free-chat", member) ? onlineIn(db, r, Date.now(), hereAll ? HERE_ALL : 60).then((ids) => whoIsHere(db, ids, member.id, hereAll ? HERE_ALL : 24, true)) : onlineIn(db, r).then((ids) => whoIsHere(db, ids, member.id))).catch(() => null)
      : Promise.resolve(null),
    member && socialOn()
      ? Promise.all([db.siteCustomer.findUnique({ where: { id: member.id }, select: { username: true } }), unreadDirect(db, member.id)]).then(([u, dmUnread]) => ({ on: true, username: u?.username ?? null, dmUnread }))
      : Promise.resolve({ on: false }),
    // Emote picker (Dec 1 2026): the viewer's BitBot and which emotes they've unlocked.
    member ? emoteView(db, member.id).catch(() => null) : Promise.resolve(null),
    // Pull of the Week (Dec 7 2026): the pinned vote card goes away once the viewer has voted this week.
    r === "main" && member ? votedThisWeek(db, member.id).catch(() => null) : Promise.resolve(null),
    access.canRead ? onlineCounts(db) : Promise.resolve(null),
    // Top-Up Lock (Dec 6 2026): chat knows by itself, so pages without the store state still show the lock note first.
    // Community access (Dec 23 2026): never paid but opened the free pack = chat is open with a longer wait (SITE_FREE_CHAT).
    access.canRead && customer ? (preview ? Promise.resolve<CommunityAccess>("free") : communityAccess(db, customer)) : Promise.resolve<CommunityAccess>("full"),
    // Staff announcement pinned in this room (Dec 9 2026). The closed Chat button reads the Everyone room's.
    roomOk ? liveAnnouncement(db, r).catch(() => null) : Promise.resolve(null),
    // Pinned cards this collector has hidden, on any device (Dec 21 2026).
    member ? hiddenPins(db, member.id).catch(() => null) : Promise.resolve(null),
  ]);
  if (member) void markSeen(db, member.id, r);
  return {
    room: r,
    emotes,
    potwVoted,
    announcement,
    pinsHidden,
    online,
    here,
    social,
    access: access.canRead
      ? { canRead: true, staff: access.staff, club: access.club, mutedUntil: access.mutedUntil?.toISOString() ?? null, ...(access.banned ? { banned: true } : {}), muteHours: access.staff ? MUTE_HOURS : undefined, topupLocked: community === "locked", ...(community === "free" ? { gapSeconds: FREE_CHAT_GAP_MS / 1000 } : {}) }
      : access,
    messages,
  };
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (off()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  const q = new URL(request.url).searchParams;
  return json(await view(customer, q.get("room"), previewsFreeChat(request, customer), q.get("here") === "all"));
}

export async function action({ request }: ActionFunctionArgs) {
  if (off()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to chat.", code: "sign_in" }, 401);
  const input = (await request.json().catch(() => null)) as { action?: unknown; room?: unknown; body?: unknown; id?: unknown; hours?: unknown; replyTo?: unknown; reason?: unknown; emote?: unknown; pin?: unknown; key?: unknown } | null;
  const preview = previewsFreeChat(request, customer);
  let gapMs: number | undefined;
  if (input?.action === "send" || input?.action === "emote" || input?.action === "react") {
    const community = await communityLock(db, customer, "Chat Messages and Reactions");
    if (community.lock) return json(community.lock.body, community.lock.status);
    gapMs = preview ? FREE_CHAT_GAP_MS : community.gapMs;
  }
  try {
    if (input?.action === "send") {
      if (!isRoom(input.room)) return json({ error: "Choose a room." }, 400);
      await sendMessage(db, customer, input.room, input.body, process.env, input.replyTo, undefined, gapMs);
      return json(await view(customer, input.room, preview));
    }
    if (input?.action === "emote") {
      if (!isRoom(input.room)) return json({ error: "Choose a room." }, 400);
      await sendEmote(db, customer, input.room, input.emote, process.env, gapMs);
      return json(await view(customer, input.room, preview));
    }
    if (input?.action === "react") {
      if (!isRoom(input.room)) return json({ error: "Choose a room." }, 400);
      await reactToMessage(db, customer, input.room, input.id, input.emote === null ? null : input.emote);
      return json(await view(customer, input.room, preview));
    }
    if (input?.action === "hide_pin") {
      await hidePin(db, customer.id, input.pin, input.id);
      return json({ ok: true });
    }
    if (input?.action === "delete") {
      await deleteMessage(db, customer, input.id);
      return json(await view(customer, input.room, preview));
    }
    if (input?.action === "mute") {
      const done = await muteAuthor(db, customer, input.id, input.hours);
      return json({ ...(await view(customer, input.room, preview)), done });
    }
    if (input?.action === "clear") {
      const done = await clearMessages(db, customer, input.id);
      return json({ ...(await view(customer, input.room, preview)), done });
    }
    if (input?.action === "unmute") {
      const done = await unmuteAuthor(db, customer, input);
      return json({ ...(await view(customer, input.room, preview)), done, mutes: await mutedList(db, customer) });
    }
    if (input?.action === "mutes") {
      return json({ mutes: await mutedList(db, customer) });
    }
    if (input?.action === "report") {
      const access = await chatAccess(db, customer);
      if (!access.canRead || !isRoom(input.room) || (input.room === "club" && !access.club)) return json({ error: "You can't use chat right now." }, 403);
      const r = await reportMessage(db, customer.id, input.room, input.id, input.reason);
      return json({ ...(await view(customer, input.room, preview)), reported: true, hidden: r.hidden });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    if (e instanceof ChatError || e instanceof ReportError) return json({ error: e.message, code: e.code }, e.status);
    throw e;
  }
}
