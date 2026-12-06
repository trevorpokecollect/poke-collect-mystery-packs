// GET/POST /api/social: usernames, friends, blocks and friend chat on cardbit.com (Dec 1 2026).
// 404 unless chat is on (app/site/engage/social/flags.ts). Every rule lives in app/site/engage/social/*.server.ts.
//   GET                      -> { me:{username, shown, locked, permanent, friendRequests, vaultPublic, profilePublic, profile},
//                                 friends:{friends, incoming, outgoing, blocked, unread}, suggestions, trades:{open, on} }
//   GET ?dm=<friendId>       -> { friend, messages }   (marks them read)
//   POST {action:"username", username}           POST {action:"check", username} -> {ok, message}
//   POST {action:"request", username | messageId | profile}
//   POST {action:"accept"|"decline"|"cancel"|"remove", id}
//   POST {action:"block", username | messageId | profile | friendId}   POST {action:"unblock", ref}
//   POST {action:"settings", friendRequests?, vaultPublic?, profilePublic?}
//   POST {action:"dm", id, body}                 POST {action:"dm_report", id, reason}
import { lockedResponse } from "../site/promos/unlock.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { socialOn, tradesOn } from "../site/engage/social/flags";
import { UsernameError, setUsername, usernameAvailable, usernameState } from "../site/engage/social/usernames.server";
import { SocialError, answerRequest, block, friendsView, listDirect, reportDirect, sendDirect, sendRequest, setFriendRequests, suggestions, unblock } from "../site/engage/social/friends.server";
import { openTradeCount } from "../site/engage/social/trades.server";
import { ensureSlug } from "../site/engage/profiles.server";

type Customer = NonNullable<Awaited<ReturnType<typeof currentCustomer>>>;

async function state(c: Customer) {
  const fresh = await db.siteCustomer.findUniqueOrThrow({ where: { id: c.id }, select: { vaultPublic: true, profilePublic: true, profileSlug: true } });
  const [me, friends, sugg, open] = await Promise.all([usernameState(db, c.id), friendsView(db, c.id), suggestions(db, c.id).catch(() => []), tradesOn() ? openTradeCount(db, c.id) : 0]);
  return {
    me: { ...me, vaultPublic: fresh.vaultPublic, profilePublic: fresh.profilePublic, profile: "/collector/" + (fresh.profileSlug ?? (await ensureSlug(db, c.id))) },
    friends,
    suggestions: sugg,
    trades: { on: tradesOn(), open },
  };
}

const fail = (e: unknown) => {
  if (e instanceof SocialError || e instanceof UsernameError) return json({ error: e.message, code: e.code }, e.status);
  throw e;
};

export async function loader({ request }: LoaderFunctionArgs) {
  if (!socialOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const c = await currentCustomer(db, request);
  if (!c) return json({ error: "Sign In to use Friends.", code: "sign_in" }, 401);
  const dm = new URL(request.url).searchParams.get("dm");
  try {
    if (dm) return json(await listDirect(db, c, dm));
    return json(await state(c));
  } catch (e) {
    return fail(e);
  }
}

export async function action({ request }: ActionFunctionArgs) {
  if (!socialOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const c = await currentCustomer(db, request);
  if (!c) return json({ error: "Sign In to use Friends.", code: "sign_in" }, 401);
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const target = { username: b.username, messageId: b.messageId, profile: b.profile, friendId: b.friendId };
  try {
    switch (b.action) {
      case "username":
        await setUsername(db, c.id, b.username);
        return json(await state(c));
      case "check":
        return json(await usernameAvailable(db, c.id, b.username));
      case "request":
        return json({ ...(await sendRequest(db, c, target)), ...(await state(c)) });
      case "accept":
      case "decline":
      case "cancel":
      case "remove":
        await answerRequest(db, c, b.id, b.action);
        return json(await state(c));
      case "block":
        await block(db, c, target);
        return json(await state(c));
      case "unblock":
        await unblock(db, c, b.ref);
        return json(await state(c));
      case "settings": {
        if (typeof b.friendRequests === "boolean") await setFriendRequests(db, c.id, b.friendRequests);
        const data: { vaultPublic?: boolean; profilePublic?: boolean } = {};
        if (typeof b.vaultPublic === "boolean") data.vaultPublic = b.vaultPublic;
        if (typeof b.profilePublic === "boolean") data.profilePublic = b.profilePublic;
        if (Object.keys(data).length) await db.siteCustomer.update({ where: { id: c.id }, data });
        return json(await state(c));
      }
      case "dm": {
        const lock = await lockedResponse(db, c, "Friend Messages");
        if (lock) return json(lock.body, lock.status);
      }
        await sendDirect(db, c, b.id, b.body);
        return json(await listDirect(db, c, b.id));
      case "dm_report":
        return json(await reportDirect(db, c, b.id, b.reason));
      default:
        return json({ error: "Unknown action." }, 400);
    }
  } catch (e) {
    return fail(e);
  }
}
