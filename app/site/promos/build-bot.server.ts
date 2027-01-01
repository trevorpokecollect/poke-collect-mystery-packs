// Build-A-BitBot engine (Trevor, Jan 1 2027, decision card: one part + 50 Bonus Cardbits per daily login, 250 more for
// every 5 parts, an exclusive BitBot at 20 parts, missing some days is fine, paid accounts only, through Jan 28).
//
// Same money rules and table as the New Year Countdown (new-year.server.ts): SiteAdventClaim under its own event id with
// door = event day (1 to 27), unique per collector and day, so a double tap, a refresh or a second tab never pays twice.
// The number of claims is the number of parts. Parts stop at 20; days after that still pay the daily Cardbits.
// Everything is FIXED, nothing is chance: not an Official Rules promotion, no mail-in. Cardbits are promotional (ledger
// BONUS, ref promo:build-bot). Self-exclusion pauses it; a cool-off doesn't.
// The 20th part also stores the BOT_MISSION claim, the same record that unlocks the other event BitBots.
import type { Prisma, PrismaClient, SiteCustomer } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { advisoryLock } from "../core/lock-wait.server";
import { assertNotExcluded } from "../play/limits.server";
import { cardbitDay } from "../../lib/cardbit-levels";
import { spinIpKey } from "../../lib/cardbit-spinner.server";
import { addNotice } from "../engage/notices.server";
import { hasFirstPurchase } from "./promos.server";
import { BUILD_BOT_PATH, buildBotDay, buildBotLive } from "./build-bot-mode";
import { BOT_NAME, PARTS, PART_COUNT } from "./build-bot-art";
import { BONUS_BITS, DAILY_BITS, claimBits } from "./build-bot-page";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const BUILD_BOT_EVENT = "buildbot-2027-01";
export const BUILD_BOT_ACCOUNTS_PER_IP = 3;
/** SiteMissionClaim id the 20th part stores. Kitbash's entry in cardbit-levels.ts ICONS must use this as its mission. */
export const BOT_MISSION = "build-a-bitbot-2027-01";

export class BuildBotError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
    this.name = "BuildBotError";
  }
}

const claimCount = (db: Db, customerId: string) => db.siteAdventClaim.count({ where: { event: BUILD_BOT_EVENT, customerId } });
const todays = (customerId: string, day: number) => ({ event_customerId_door: { event: BUILD_BOT_EVENT, customerId, door: day } });

/** One collector's build, or an empty one for a visitor. */
export async function buildBotView(db: PrismaClient, customerId: string | null, now = new Date()) {
  const day = buildBotDay(now.getTime());
  if (!customerId) return { claims: 0, claimedToday: false, bought: false, day };
  const [claims, today, bought] = await Promise.all([claimCount(db, customerId), db.siteAdventClaim.findUnique({ where: todays(customerId, day), select: { id: true } }), hasFirstPurchase(db, customerId)]);
  return { claims, claimedToday: !!today, bought, day };
}

/** Add today's part. A repeat (refresh, double tap, another tab) pays nothing. */
export async function addPart(db: PrismaClient, customer: Pick<SiteCustomer, "id" | "frozenAt" | "closedAt">, opts: { ip?: string | null; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  if (!buildBotLive(now.getTime())) throw new BuildBotError("Build-A-BitBot isn't open right now.");
  if (customer.frozenAt || customer.closedAt) throw new BuildBotError("This account can't add parts right now. Email Support@cardbit.com.", 403);
  const customerId = customer.id, door = buildBotDay(now.getTime()), where = todays(customerId, door);
  if (await db.siteAdventClaim.findUnique({ where })) return { replay: true, part: 0, bits: 0 };
  if (!(await hasFirstPurchase(db, customerId))) throw new BuildBotError("Build-A-BitBot is for collectors who have bought Cardbits. Buy Cardbits to add today's part.", 403);
  await assertNotExcluded(db, customerId, now); // a cool-off keeps free rewards; self-exclusion pauses them
  const ipKey = spinIpKey(opts.ip);
  return db.$transaction(
    async (tx) => {
      await advisoryLock(tx, "site-buildbot:" + customerId);
      if (await tx.siteAdventClaim.findUnique({ where })) return { replay: true, part: 0, bits: 0 };
      if (ipKey) {
        await advisoryLock(tx, "site-buildbot-ip:" + door + ":" + ipKey);
        const others = await tx.siteAdventClaim.findMany({ where: { event: BUILD_BOT_EVENT, door, ipKey, customerId: { not: customerId } }, distinct: ["customerId"], select: { customerId: true } });
        if (others.length >= BUILD_BOT_ACCOUNTS_PER_IP)
          throw new BuildBotError(`Today's Parts Are Used Up on This Internet Connection (${BUILD_BOT_ACCOUNTS_PER_IP} Accounts per Connection). Try From Another Connection Today.`, 429);
      }
      const nth = (await claimCount(tx, customerId)) + 1, bits = claimBits(nth), part = PARTS[nth - 1];
      const claim = await tx.siteAdventClaim.create({ data: { event: BUILD_BOT_EVENT, customerId, door, day: cardbitDay(now), ipKey, bits } });
      const note = part ? `Build-A-BitBot: Part ${nth} of ${PART_COUNT}${bits > DAILY_BITS ? ` + ${BONUS_BITS} Bonus` : ""}` : "Build-A-BitBot: Daily Cardbits";
      await applyLedger(tx, { customerId, delta: bits, kind: "BONUS", idempotencyKey: `buildbot:${claim.event}:${customerId}:${door}`, ref: "promo:build-bot", note });
      if (nth === PART_COUNT) {
        await tx.siteMissionClaim.upsert({ where: { customerId_missionId: { customerId, missionId: BOT_MISSION } }, update: {}, create: { customerId, missionId: BOT_MISSION, xp: 0, sparks: 0 } });
        await addNotice(tx, customerId, { kind: "event", title: `You Built ${BOT_NAME}!`, body: "All 20 parts are on. This BitBot is yours to keep.", href: BUILD_BOT_PATH, dedupeKey: "buildbot-done" });
      }
      return { replay: false, part: part ? nth : 0, bits };
    },
    { timeout: 20_000 },
  );
}

/** One bell notice a day while today's part is waiting for a collector who can add it; adding it marks the notice read. */
export async function ensureBuildBotNotice(db: PrismaClient, customerId: string, now = new Date()) {
  if (!buildBotLive(now.getTime())) return null;
  const v = await buildBotView(db, customerId, now), dedupeKey = `buildbot-${v.day}`;
  if (v.claimedToday) {
    await db.siteNotice.updateMany({ where: { customerId, dedupeKey: `${customerId}:${dedupeKey}`, readAt: null }, data: { readAt: now } });
    return null;
  }
  if (!v.bought) return null;
  const part = PARTS[v.claims];
  return addNotice(db, customerId, {
    kind: "event",
    title: part ? "Today's BitBot Part Is Ready" : "Today's Bonus Cardbits Are Ready",
    body: part ? `Add part ${part.n} of ${PART_COUNT} (${part.name}) and get ${claimBits(part.n)} Bonus Cardbits before midnight CT.` : `Get ${DAILY_BITS} Bonus Cardbits before midnight CT.`,
    href: BUILD_BOT_PATH,
    dedupeKey,
  });
}
