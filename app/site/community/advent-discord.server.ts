// Daily Holiday Advent door post in the Cardbit Discord #announcements (Trevor, Dec 7 2026: "a daily discord post";
// he picked a channel webhook). Once a day, from 9 AM CT, while the Advent Calendar switch is on, the site posts that
// day's door (copy + door art) through DISCORD_ADVENT_WEBHOOK_URL. One post per day: the day's AppValue row is
// claimed before posting, so restarts, replicas and retries never post twice. A failed post frees the claim so the
// next tick retries. Kill switch: SITE_DISCORD_ADVENT=off.
import type { PrismaClient } from "@prisma/client";
import { cardbitDay } from "../../lib/cardbit-levels";
import { siteOrigin } from "../core/auth.server";
import { holidaySettings, openDoorsOn } from "../promos/holiday.server";
import { ADVENT_DISCORD_TEXT } from "./advent-discord-copy";

type Env = NodeJS.ProcessEnv;
export const ADVENT_POST_HOUR_CT = 9;
const KEY = (day: string) => `cardbit-site:advent-discord:${day}`;

export const adventDiscordConfigured = (env: Env = process.env) =>
  Boolean(env.DISCORD_ADVENT_WEBHOOK_URL) && env.SITE_DISCORD_ADVENT !== "off";

const ctHour = (now: Date) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(now));

export function adventDoorMessage(door: number, origin = siteOrigin()) {
  const text = ADVENT_DISCORD_TEXT[door];
  if (!text) return null;
  return {
    username: "Cardbit",
    avatar_url: `${origin}/site/img/app/icon-192.png`,
    content: text,
    embeds: [{ color: 0x00e6e1, image: { url: `${origin}/site/img/holiday/discord/door-${door}.jpg` } }],
    allowed_mentions: { parse: [] as string[] },
  };
}

/** Posts today's door if it's due and not posted yet. Returns what happened (for logs and tests). */
export async function runAdventDiscord(db: PrismaClient, fetcher: typeof fetch = fetch, env: Env = process.env, now = new Date()) {
  if (!adventDiscordConfigured(env)) return "off";
  if (!(await holidaySettings(db)).advent) return "advent-off";
  const day = cardbitDay(now);
  const { today: door } = openDoorsOn(day);
  if (door == null || ctHour(now) < ADVENT_POST_HOUR_CT) return "not-due";
  const msg = adventDoorMessage(door);
  if (!msg) return "no-copy";
  try {
    await db.appValue.create({ data: { key: KEY(day), value: JSON.stringify({ door, at: now.toISOString() }) } });
  } catch {
    return "already-posted";
  }
  const res = await fetcher(`${env.DISCORD_ADVENT_WEBHOOK_URL}?wait=true`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(msg),
  }).catch(() => null);
  if (!res || !res.ok) {
    await db.appValue.delete({ where: { key: KEY(day) } }).catch(() => undefined);
    console.error("[site-discord] advent post failed", res ? `HTTP ${res.status}` : "network");
    return "failed";
  }
  return "posted";
}
