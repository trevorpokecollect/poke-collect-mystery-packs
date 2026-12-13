// Short in-process caches for busy public reads (Dec 4 2026 launch load: ~1,400 req/min, every page load
// recomputed the whole shop catalog, ~2 MB of pools and odds, plus the Weekly Leaderboard).
//
// Rules:
// - Only data that is the same for every visitor goes here (catalog, odds, leaderboard ranking, events, Live Pulls).
//   Wallets, vaults, openings and anything tied to one customer are never cached.
// - Display only. Every paid action (pack draw, single buy, Sell Back, ship) still reads and locks the database
//   inside its own transaction, so a cached view can never award, charge or reserve anything.
// - One load at a time per key (single flight): 200 visitors arriving together share one database read.
// - A value older than its TTL is still served while one refresh runs in the background, but never past maxStaleMs.
// - forget(prefix) drops entries after a write in this copy of the site (other copies catch up within the TTL).
// - SITE_CACHE=off turns every cache off (each call loads fresh), a no-code rollback. Off under Vitest unless SITE_CACHE=on.

type Entry = { at: number; value?: unknown; has: boolean; pending?: Promise<unknown>; gen: number; seq: number; kept: number };

const entries = new Map<string, Entry>();
const MAX_KEYS = 500;
let generation = 0;

export function cacheOn(env: NodeJS.ProcessEnv = process.env) {
  const v = String(env.SITE_CACHE ?? "").trim().toLowerCase();
  // Test suites write and read back in the same process, so caching is off there unless a test asks for it.
  if (env.VITEST && v !== "on") return false;
  return v !== "off";
}

/** fresh: this caller needs a value read after now (its own write just changed the data). It waits for a new load;
 *  everyone else keeps getting the previous value meanwhile instead of all waiting on that load (Dec 13 2026). */
export type MemoOptions = { ttlMs: number; maxStaleMs?: number; now?: () => number; fresh?: boolean };

/** Cached `load()` under `key` for `ttlMs` (see rules above). Errors are never cached. */
export function memo<T>(key: string, opts: MemoOptions, load: () => Promise<T>): Promise<T> {
  if (!cacheOn()) return load();
  const now = (opts.now ?? Date.now)();
  const maxStale = Math.max(opts.ttlMs, opts.maxStaleMs ?? opts.ttlMs * 3);
  let e = entries.get(key);
  // Keys can come from request input (a pack id): never let them grow without bound.
  if (!e && entries.size >= MAX_KEYS) return load();
  if (!e) {
    e = { at: 0, has: false, gen: generation, seq: 0, kept: 0 };
    entries.set(key, e);
  }
  const age = now - e.at;
  if (!opts.fresh && e.has && age < opts.ttlMs) return Promise.resolve(e.value as T);
  const start = () => {
    const entry = e!;
    const gen = generation;
    const seq = ++entry.seq;
    const p = load().then(
      (value) => {
        // A forget() while loading means this value may predate the write: hand it to the waiting callers, keep nothing.
        // A newer load already kept: an older one finishing later never overwrites it.
        if (gen === generation && entries.get(key) === entry && seq > entry.kept) {
          entry.value = value;
          entry.has = true;
          entry.at = (opts.now ?? Date.now)();
          entry.kept = seq;
        }
        if (entry.pending === p) entry.pending = undefined;
        return value;
      },
      (err) => {
        if (entry.pending === p) entry.pending = undefined;
        throw err;
      },
    );
    entry.pending = p;
    return p;
  };
  // A load already running may have started before this caller's write: a fresh caller starts its own.
  if (opts.fresh) return start();
  const refresh = () => (e!.pending as Promise<T> | undefined) ?? start();
  if (e.has && age < maxStale) {
    refresh().catch(() => undefined);
    return Promise.resolve(e.value as T);
  }
  return refresh();
}

/** Drops cached entries whose key starts with `prefix` (all entries when empty). */
export function forget(prefix = "") {
  generation++;
  for (const k of [...entries.keys()]) if (k.startsWith(prefix)) entries.delete(k);
}

/** Runs `fn` at most once per `everyMs` in this copy of the site (lazy jobs on busy GET routes). */
const lastRun = new Map<string, number>();
export async function throttle(key: string, everyMs: number, fn: () => Promise<unknown>, now = Date.now()) {
  if (cacheOn() && now - (lastRun.get(key) ?? 0) < everyMs) return false;
  lastRun.set(key, now);
  await fn();
  return true;
}

/** Test helper. */
export function resetMemo() {
  entries.clear();
  lastRun.clear();
  generation++;
}
