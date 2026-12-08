// One runner per background job across every copy and worker of app-site (Dec 8 2026 speed pass).
//
// app-site runs several copies x SITE_WORKERS processes (15 Node processes on Dec 8 2026), and every process starts the
// same in-process clocks (boot.server.ts). Each job was already safe to run twice, but every process still did the
// full work: the 5-minute Klaviyo sync rebuilt 48 hours of events 15 times per cycle, which kept ~7 vCPUs busy and
// left database connections idle inside transactions, so every page's API calls waited. A job now takes a short lease
// in AppValue first (same atomic claim as the hourly auto restock), and only the process that wins does the work.
import type { PrismaClient } from "@prisma/client";

type LeaseDb = Pick<PrismaClient, "$queryRaw">;

/**
 * Claim `job` for this run. Returns true for exactly one caller per `everyMs` window (a little less, so a job on the
 * same timer in another process never misses its turn because the clocks drift). A failed claim (database busy)
 * returns false: the next tick tries again. SITE_JOB_LEASES=off turns leases off (every process runs every job again).
 */
export async function claimRun(db: LeaseDb, job: string, everyMs: number, now = new Date(), env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  if (env.SITE_JOB_LEASES === "off") return true;
  const key = `cardbit-site:lease:${job}`;
  const since = new Date(now.getTime() - Math.max(1_000, everyMs - Math.min(30_000, everyMs / 4)));
  try {
    const rows = await db.$queryRaw<{ key: string }[]>`
      INSERT INTO "AppValue" ("key", "value", "updatedAt") VALUES (${key}, ${String(process.pid)}, ${now})
      ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = EXCLUDED."updatedAt"
      WHERE "AppValue"."updatedAt" <= ${since}
      RETURNING "key"`;
    return rows.length > 0;
  } catch {
    return false;
  }
}

/** Runs `fn` only when this process wins the lease for `job`; otherwise resolves to undefined without doing anything. */
export async function onceAcrossCopies<T>(db: LeaseDb, job: string, everyMs: number, fn: () => Promise<T> | T): Promise<T | undefined> {
  if (!(await claimRun(db, job, everyMs))) return undefined;
  return fn();
}
