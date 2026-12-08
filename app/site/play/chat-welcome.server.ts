// Latch welcomes new collectors in chat (Trevor, Dec 7 2026): when someone picks their username, Latch greets them
// by name in the Everyone room so others say hi.
//
// Rules:
// - Everyone room only. Checks every minute; one welcome at most every SITE_CHAT_WELCOME_MINUTES (default 2).
//   Names picked since the last welcome are greeted together in one message (up to 5 by name, then "and N more"),
//   so a burst of sign-ups never floods the chat.
// - Only open, not-on-hold accounts with a public profile (a private profile's name is never announced).
//   Names picked more than 30 minutes ago are never greeted late (e.g. after a pause or the first boot).
// - Runs in every app-site copy, so the post happens inside one transaction holding a Postgres advisory lock and
//   re-checks the last welcome there: only one copy greets a given name.
// - Stored as a bot message (customerId "staff:welcome:<time>", badge "bot", Latch's icon), like Cardbit Tips: it
//   can't be reported, muted or friended. Staff can delete one like any message.
// - SITE_CHAT_WELCOME=off stops it. Production only, and only while chat is on.
import type { PrismaClient } from "@prisma/client";
import { TIP_BADGE, TIP_ICON, TIP_NAME } from "./chat-tips.server";
import { onceAcrossCopies } from "../core/lease.server";

type Db = PrismaClient;
type Env = NodeJS.ProcessEnv;

export const WELCOME_PREFIX = "staff:welcome:";
const LOCK_KEY = "site-chat-welcome";
const MAX_LEN = 280; // chat.server.ts MAX_LEN
const MAX_NAMES = 5;
const LATE_MS = 30 * 60_000;

export const welcomeOn = (env: Env = process.env) => env.SITE_CHAT === "on" && env.SITE_CHAT_WELCOME !== "off";
export function welcomeMinutes(env: Env = process.env) {
  const m = Number(env.SITE_CHAT_WELCOME_MINUTES);
  return Number.isFinite(m) && m >= 1 ? Math.min(m, 60) : 2;
}

const list = (names: string[]) => (names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1]);

/** The welcome line for these new usernames (oldest first). */
export function welcomeBody(names: string[]): string {
  const shown = names.slice(0, MAX_NAMES);
  const more = names.length - shown.length;
  const who = more > 0 ? shown.join(", ") + ` and ${more} more new collector${more === 1 ? "" : "s"}` : list(shown);
  const tail = names.length === 1
    ? ` Say hi, everyone! ${shown[0]}, what are you hoping to pull?`
    : " Say hi, everyone! What are you all hoping to pull?";
  return [...`Welcome to Cardbit, ${who}!${tail}`].slice(0, MAX_LEN).join("");
}

/**
 * Greets everyone who picked a username since the last welcome, if one is due. Safe to call from every copy at once.
 * Returns the names greeted, or null with nothing written.
 */
export async function postWelcomeIfDue(db: Db, env: Env = process.env, now = Date.now()): Promise<string[] | null> {
  if (!welcomeOn(env)) return null;
  const gapMs = welcomeMinutes(env) * 60_000;
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${LOCK_KEY}, 0))`;
    const last = await tx.siteChatMessage.findFirst({
      where: { room: "main", customerId: { startsWith: WELCOME_PREFIX } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (last && now - last.createdAt.getTime() < gapMs) return null;
    const since = new Date(Math.max(last?.createdAt.getTime() ?? 0, now - LATE_MS));
    const fresh = await tx.siteCustomer.findMany({
      where: { username: { not: null }, usernameAt: { gt: since, lte: new Date(now) }, closedAt: null, frozenAt: null, profilePublic: true },
      orderBy: { usernameAt: "asc" },
      select: { username: true },
      take: 200,
    });
    const names = fresh.map((c) => c.username!).filter(Boolean);
    if (!names.length) return null;
    await tx.siteChatMessage.create({
      data: { room: "main", customerId: WELCOME_PREFIX + now, name: TIP_NAME, iconId: TIP_ICON, iconColor: null, badge: TIP_BADGE, level: null, body: welcomeBody(names), createdAt: new Date(now) },
    });
    return names;
  });
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
/** Production only: checks every minute. SITE_CHAT_WELCOME=off disables it. */
export function startChatWelcomeClock(db: Db) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || !welcomeOn()) return;
  const tick = () => {
    if (running) return;
    running = true;
    void onceAcrossCopies(db, "chat-welcome", 60_000, () => postWelcomeIfDue(db))
      .then((names) => names && console.log(`[chat-welcome] greeted ${names.length}`))
      .catch((e) => console.error("[chat-welcome] check failed", (e as Error).message))
      .finally(() => (running = false));
  };
  timer = setInterval(tick, 60_000);
  timer.unref?.();
}
