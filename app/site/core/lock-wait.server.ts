// Bounded lock waits (Dec 22 2026 outage, 3:25-4:35 AM CT). Pack, pool and customer locks are Postgres advisory locks
// held to the end of their transaction. A transaction that stalled while holding one made every other transaction that
// wanted the same lock wait 20-90 s. Each waiter kept a database connection busy the whole time, the shared connection
// pool (PgBouncer) ran out, and then every page on every copy of the site failed, even pages that take no lock
// (chat, Live Pulls, notices). The database itself sat almost idle.
//
// Every advisory lock on the site now goes through advisoryLock(): the first lock in a transaction sets
//  - lock_timeout: give up after waiting LOCK_WAIT_MS for a lock (advisory or row), so a waiter frees its
//    connection after a few seconds instead of holding it;
//  - idle_in_transaction_session_timeout: end a transaction that sits idle (no query running) for TX_IDLE_MS while
//    holding its locks, so a stalled holder cannot keep a pack locked for a minute and a half.
// Both are SET LOCAL: they end with the transaction and never leak to the next user of a pooled connection.
// A wait that runs out throws LockBusy and logs which lock was busy ("[lock-wait] ..."), so the next jam names its pack.
// Customer actions show "busy, try again"; background jobs (restock, blend keeper, Fresh Shuffle) already retry on
// their next pass. SITE_LOCK_WAIT=off goes back to unbounded waits.
import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

export const LOCK_WAIT_MS = 8_000;
export const TX_IDLE_MS = 30_000;

export class LockBusy extends Error {
  constructor(readonly key: string, readonly waitedMs: number) {
    super(`Lock ${key} was busy for ${Math.round(waitedMs / 100) / 10} s.`);
    this.name = "LockBusy";
  }
}

const guarded = new WeakSet<object>();

export function lockWaitOn(env: NodeJS.ProcessEnv = process.env) {
  return env.SITE_LOCK_WAIT !== "off";
}

/** Set the transaction's lock wait and idle limits once (SET LOCAL: this transaction only). */
export async function boundLockWaits(tx: Tx, opts: { lockWaitMs?: number; idleMs?: number } = {}) {
  if (!lockWaitOn() || guarded.has(tx)) return;
  const wait = Math.max(500, Math.round(opts.lockWaitMs ?? LOCK_WAIT_MS));
  const idle = Math.max(5_000, Math.round(opts.idleMs ?? TX_IDLE_MS));
  // Values are numbers built here, never user input.
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${wait}ms'`);
  await tx.$executeRawUnsafe(`SET LOCAL idle_in_transaction_session_timeout = '${idle}ms'`);
  guarded.add(tx);
}

/** True for Postgres "lock_timeout" (SQLSTATE 55P03), however Prisma wraps it. */
export function isLockTimeout(e: unknown) {
  const x = e as { code?: string; meta?: { code?: string; message?: string }; message?: string } | null;
  if (!x) return false;
  if (x.meta?.code === "55P03") return true;
  return /55P03|lock timeout|canceling statement due to lock timeout/i.test(`${x.message ?? ""} ${x.meta?.message ?? ""}`);
}

/** pg_advisory_xact_lock on hashtextextended(key, 0), with a bounded wait. */
export async function advisoryLock(tx: Tx, key: string, opts: { lockWaitMs?: number; idleMs?: number } = {}) {
  await boundLockWaits(tx, opts);
  const t0 = Date.now();
  try {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`;
  } catch (e) {
    if (!isLockTimeout(e)) throw e;
    const waited = Date.now() - t0;
    console.error(`[lock-wait] ${key} busy after ${waited} ms; this transaction gave up so the site keeps its connections`);
    throw new LockBusy(key, waited);
  }
  const waited = Date.now() - t0;
  if (waited > 2_000) console.warn(`[lock-wait] ${key} waited ${waited} ms`);
}
