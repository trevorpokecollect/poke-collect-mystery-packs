// How high levels go for one customer (Trevor, Dec 30 2026: Levels 51 to 100, staff accounts first).
// SITE_LEVELS_100=on opens them to everyone, =staff only to staff accounts (looked up by email), anything else keeps 50.
// SITE_STAFF_PREVIEW is not read here on purpose: it is off so staff see the customer site, and this preview has its own switch.
import type { Prisma, PrismaClient } from "@prisma/client";
import { MAX_LEVEL, OLD_MAX_LEVEL, levels100Mode } from "../../lib/cardbit-levels";
import { isTestEmail } from "../core/test-accounts.server";

type Db = PrismaClient | Prisma.TransactionClient;
type Env = NodeJS.ProcessEnv;

/** The cap for someone whose email is already known (no database read). */
export function levelCapForEmail(email: string | null | undefined, env: Env = process.env) {
  const mode = levels100Mode(env);
  return mode === "on" || (mode === "staff" && isTestEmail(email, env)) ? MAX_LEVEL : OLD_MAX_LEVEL;
}

/** The cap for a customer id. Reads the customer only during the staff preview. */
export async function levelCapFor(db: Db, customerId: string, env: Env = process.env) {
  if (levels100Mode(env) !== "staff") return levelCapForEmail(null, env);
  const c = await db.siteCustomer.findUnique({ where: { id: customerId }, select: { email: true } });
  return levelCapForEmail(c?.email, env);
}
