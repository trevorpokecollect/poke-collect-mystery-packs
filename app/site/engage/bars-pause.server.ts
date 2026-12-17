/**
 * Pause Bars (Trevor, Dec 17 2026, after the Dec 15 top-up bar loop froze phones): one staff switch, no deploy, that
 * hides every event/promo bar and countdown on cardbit.com (top events bar, Top-Up Bonus / Gold Rush / Slab Invasion /
 * Box Hunt bars above the packs, the Slab Invasion hero slide, Pack Sale "Left" chips and every data-cb-countdown clock).
 * Events themselves keep running (prices, XP, bonuses are unchanged); only their bars and clocks are hidden.
 *
 * Stored in AppValue "cardbit-site:bars-paused" ("1" = paused). Card Broker staff API: site-admin op "bars" (read) and
 * "bars-set" {paused}. Each copy of the site re-reads it at most every 10 s; open pages poll /api/bars every 20 s, so a
 * flip reaches every visitor within ~30 s. The Daily Giveaway bar is not an event bar and stays.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { forget, memo } from "../core/memo.server";

export const BARS_PAUSED_KEY = "cardbit-site:bars-paused";
const MEMO_KEY = "bars-paused";

async function read(db: PrismaClient | Prisma.TransactionClient) {
  const row = await db.appValue.findUnique({ where: { key: BARS_PAUSED_KEY } });
  return { paused: row?.value === "1", at: row?.updatedAt?.toISOString() ?? null };
}

/** Whether the bars are paused right now (cached up to 10 s per copy of the site). Fails open to "not paused". */
export async function barsPaused(db: PrismaClient | Prisma.TransactionClient): Promise<boolean> {
  try {
    return (await memo(MEMO_KEY, { ttlMs: 10_000, maxStaleMs: 20_000 }, () => read(db))).paused;
  } catch {
    return false;
  }
}

export async function barsStaffView(db: PrismaClient | Prisma.TransactionClient) {
  return read(db);
}

export async function setBarsPaused(db: PrismaClient | Prisma.TransactionClient, actor: string, paused: unknown) {
  if (typeof paused !== "boolean") throw new Error("paused must be true or false.");
  const value = paused ? "1" : "0";
  await db.appValue.upsert({ where: { key: BARS_PAUSED_KEY }, create: { key: BARS_PAUSED_KEY, value }, update: { value } });
  forget(MEMO_KEY);
  console.info(`[bars] ${paused ? "paused" : "resumed"} by ${actor || "staff"}`);
  return read(db);
}
