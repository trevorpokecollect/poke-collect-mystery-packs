// Nightly bug check sign-in (Trevor, Dec 7 2026: "a nightly debug check that extensively checks all aspects of
// the website and from all platforms, account levels"). The check runs on GitHub's servers with real browsers and
// cannot read email codes, so it asks this endpoint for a session for one of its QA accounts.
//
// Locked down on purpose:
// - off unless SITE_QA_TOKEN is set (32+ characters) and the request carries it as a Bearer token;
// - only emails listed in SITE_QA_EMAILS, and each must also be a test account (company domain or SITE_TEST_EMAILS),
//   so its activity is already left out of Live Pulls, analytics, Profit and drawings;
// - a staff email (SITE_STAFF_EMAILS) also needs SITE_QA_ALLOW_STAFF=on;
// - sessions are marked "qa:" in the user agent and the check's older sessions are revoked, so they never pile up.
import { createHash, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { createSessionToken, normalizeEmail, upsertCustomer, SESSION_COOKIE } from "../core/auth.server";
import { isTestEmail } from "../core/test-accounts.server";
import { staffEmails } from "../shipping/staff.server";

export class QaError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const hash = (v: string) => createHash("sha256").update(v).digest();
const list = (v: string | undefined) => new Set((v ?? "").split(",").map((e) => normalizeEmail(e)).filter(Boolean));

export function qaAuthorized(request: Request, env: NodeJS.ProcessEnv = process.env) {
  const key = env.SITE_QA_TOKEN ?? "";
  if (key.length < 32) return false;
  return timingSafeEqual(hash(request.headers.get("authorization") || ""), hash("Bearer " + key));
}

/** Why an email may not get a QA session, or null when it may. */
export function qaRefusal(rawEmail: unknown, env: NodeJS.ProcessEnv = process.env): string | null {
  if (typeof rawEmail !== "string" || rawEmail.length > 190) return "not_listed";
  const email = normalizeEmail(rawEmail);
  if (!list(env.SITE_QA_EMAILS).has(email)) return "not_listed";
  if (!isTestEmail(email, env)) return "not_test_account";
  if (staffEmails(env).has(email) && env.SITE_QA_ALLOW_STAFF !== "on") return "staff_not_allowed";
  return null;
}

const QA_UA = "qa:";
const KEEP_MS = 36 * 3600e3;

export async function issueQaSession(db: PrismaClient, rawEmail: unknown, request: Request, env: NodeJS.ProcessEnv = process.env) {
  const why = qaRefusal(rawEmail, env);
  if (why) throw new QaError(why, 403);
  const customer = await upsertCustomer(db, { email: normalizeEmail(rawEmail as string), method: "qa" });
  // Earlier nightly sessions for this account are no longer needed.
  await db.siteSession.updateMany({
    where: { customerId: customer.id, userAgent: { startsWith: QA_UA }, revokedAt: null, createdAt: { lt: new Date(Date.now() - KEEP_MS) } },
    data: { revokedAt: new Date() },
  });
  const { token, expiresAt } = await createSessionToken(db, customer.id, request, QA_UA);
  console.info(`[qa-session] issued customer=${customer.id}`);
  return { cookie: SESSION_COOKIE, token, expiresAt: expiresAt.toISOString(), customerId: customer.id };
}
