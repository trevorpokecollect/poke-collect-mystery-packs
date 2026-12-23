// Headline giveaway prize hold (Trevor, Dec 23 2026, picked "Hold it for the giveaway" for the green Mew G/RGB: "It leaves
// the Card Shop, stays out of every pack").
//
// The Daily Giveaway's own prize desk stops at 50,000 Cardbits (Official Rules), so a headline prize is held here instead:
// each listed copy goes to status PRIZE, the same status the daily prizes use. No pack, Card Shop, Auto-Fill, Auto-Pick,
// Reshuffle, Fresh Shuffle, spin pool or chase reads that status, and staff can't stage, list or delete a PRIZE copy.
// A copy in Drafts is NOT safe: restocks fill packs from Drafts and the Card Shop alike.
//
// Runs shortly after a start and every 5 minutes, one runner across copies. It only ever takes a FREE copy (unowned, not in
// a pack, order or staged restock), so it can't undo a sale or a pull, and never touches the copy again once a winner has it.
// SITE_PRIZE_HOLD=off returns the held copies to Drafts.
import type { PrismaClient } from "@prisma/client";
import { onceAcrossCopies } from "../core/lease.server";

/** Mew G/RGB · Holofoil (ME: 30th Celebration), Near Mint, English: the January giveaway prize. */
export const MEW_PRIZE_COPY = "cmy0hhn44000xp53sf4bdt4p8";
export const HELD_PRIZES: readonly string[] = [MEW_PRIZE_COPY];
const ACTOR = "system:prize-hold";
type Env = NodeJS.ProcessEnv;

export async function holdPrizes(db: PrismaClient, ids: readonly string[] = HELD_PRIZES, env: Env = process.env) {
  const off = env.SITE_PRIZE_HOLD === "off";
  const out: { id: string; from: string; to: string }[] = [];
  const problems: { id: string; status: string }[] = [];
  for (const id of ids) {
    await db.$transaction(async (tx) => {
      const c = await tx.siteCopy.findUnique({ where: { id }, select: { status: true, ownerId: true } });
      if (!c) return;
      if (off) {
        // A copy that also sits in the Daily Giveaway's Up Next list belongs to that desk.
        if (c.status !== "PRIZE" || c.ownerId || (await tx.siteGiveawayPrize.count({ where: { copyId: id, removedAt: null } }))) return;
        const n = await tx.siteCopy.updateMany({ where: { id, status: "PRIZE", ownerId: null }, data: { status: "DRAFT", autoRestock: false } });
        if (!n.count) return;
        await tx.siteCopyEvent.create({ data: { copyId: id, fromStatus: "PRIZE", toStatus: "DRAFT", actor: ACTOR, reason: "giveaway hold released" } });
        out.push({ id, from: "PRIZE", to: "DRAFT" });
        return;
      }
      if (c.status === "PRIZE") return;
      // Once a customer has had it (won it, then sold it back), it is ordinary stock again.
      if (c.ownerId || (await tx.siteCopyEvent.count({ where: { copyId: id, toStatus: "VAULTED" } }))) return;
      const n = await tx.siteCopy.updateMany({
        where: { id, status: { in: ["DRAFT", "FOR_SALE"] }, ownerId: null, packId: null, orderId: null, restockId: null },
        data: { status: "PRIZE", autoRestock: false },
      });
      if (!n.count) {
        problems.push({ id, status: c.status });
        return;
      }
      await tx.siteCopyEvent.create({ data: { copyId: id, fromStatus: c.status, toStatus: "PRIZE", actor: ACTOR, reason: "held as a giveaway prize" } });
      out.push({ id, from: c.status, to: "PRIZE" });
    });
  }
  if (out.length) console.info(`[prize-hold] ${JSON.stringify(out)}`);
  if (problems.length) console.error(`[prize-hold] could not hold ${JSON.stringify(problems)}`);
  return { moved: out, problems };
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startPrizeHoldClock(db: PrismaClient) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production") return;
  const tick = () =>
    void onceAcrossCopies(db, "prize-hold", 5 * 60_000, () => holdPrizes(db)).catch((err) => console.error("[prize-hold] tick failed", (err as Error).message));
  setTimeout(tick, 10_000).unref?.();
  timer = setInterval(tick, 5 * 60_000);
  timer.unref?.();
}
