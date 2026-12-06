// Test accounts (Trevor, Dec 5 2026: "make sure that none of this counts toward the actual live data").
// A test account = SITE_STAFF_EMAILS, SITE_TEST_EMAILS, or any address on a company domain (poke-collect.com,
// cardbit.com, including name+test@ aliases; the same accounts Official Rules A3 already keeps out of drawings).
// Their openings still work normally for the account itself (Vault, missions, Pokédex, sell back) but are left out
// of everything shared or measured: Live Pulls, Latest Hit, Discord pull posts, analytics, Profit, Welcome Pack
// cost stats and the Welcome Pack one-per-connection rule.
import type { PrismaClient } from "@prisma/client";
import { STAFF_EMAIL_DOMAINS, staffEmails } from "../shipping/staff.server";

type Db = Pick<PrismaClient, "siteCustomer">;

export function testEmails(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const out = staffEmails(env);
  for (const e of (env.SITE_TEST_EMAILS ?? "").split(",")) if (e.trim()) out.add(e.trim().toLowerCase());
  return out;
}

export function isTestEmail(email: string | null | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  const e = (email ?? "").trim().toLowerCase();
  if (!e) return false;
  if (testEmails(env).has(e)) return true;
  const domain = e.slice(e.lastIndexOf("@") + 1);
  return STAFF_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith("." + d));
}


/** Reserved fictional numbers (NANP 555-0100 to 555-0199, any area code). Nobody can get a text there, so
 *  they are for testing (Trevor, Dec 5 2026: test the free pack without a spare phone) and never go to Klaviyo. */
export const isTestPhone = (e164: string | null | undefined) => /^\+1[2-9]\d{2}55501\d{2}$/.test(e164 ?? "");

const where = (env: NodeJS.ProcessEnv) => ({
  OR: [
    { email: { in: [...testEmails(env)] } },
    ...STAFF_EMAIL_DOMAINS.flatMap((d) => [{ email: { endsWith: `@${d}`, mode: "insensitive" as const } }, { email: { endsWith: `.${d}`, mode: "insensitive" as const } }]),
  ],
});

let cache: { at: number; key: string; ids: string[] } | null = null;
const TTL_MS = 60_000;

/** Customer ids of every test account. Cached for a minute (feeds call this on every request). */
export async function testCustomerIds(db: Db, env: NodeJS.ProcessEnv = process.env, opts: { fresh?: boolean; now?: number } = {}): Promise<string[]> {
  const key = `${env.SITE_STAFF_EMAILS ?? ""}|${env.SITE_TEST_EMAILS ?? ""}`;
  const now = opts.now ?? Date.now();
  const useCache = !opts.fresh && !process.env.VITEST;
  if (useCache && cache && cache.key === key && now - cache.at < TTL_MS) return cache.ids;
  const ids = (await db.siteCustomer.findMany({ where: where(env), select: { id: true } })).map((c) => c.id);
  cache = { at: now, key, ids };
  return ids;
}

/** Test only: forget the cached ids. */
export const resetTestAccountCache = () => { cache = null; };
