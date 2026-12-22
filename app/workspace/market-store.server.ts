// Shared store for the Vault's market charts (Dec 21 2026: /api/portfolio took up to 17 s). Card Broker limits how often
// its catalog can be read, and every process kept its own one-hour copy, so each one asked for the same cards again and
// customers waited on (or missed) their charts. The points change once a day, so answers are kept in AppValue for every
// process to share.
//
// - Read order: this process's memory, then AppValue, then Card Broker.
// - An answer older than FRESH_MS is served as it is and refreshed in the background.
// - Only an answer nobody has yet is waited for, WAIT_MS at most. It keeps loading and is there on the next view.
// - A failed or rate-limited read is never stored.
// - Display only: no price, Sell Back offer or order uses these points. SITE_MARKET_STORE=off goes back to direct reads.
import type { PrismaClient } from "@prisma/client";

const FRESH_MS = 6 * 3_600_000;
// Past this an answer is too old to show; it counts as missing.
const KEEP_MS = 7 * 86_400_000;
const WAIT_MS = 2_500;
const AT_ONCE = 3;
const MAX_KEPT = 6_000;
const PREFIX = "market-store:";

export function marketStoreOn(env: NodeJS.ProcessEnv = process.env) {
  const v = String(env.SITE_MARKET_STORE ?? "").trim().toLowerCase();
  // Test suites mock Card Broker per test, so nothing is kept between them unless a test asks for it.
  return env.VITEST ? v === "on" : v !== "off";
}

type Kept = { at: number; data: unknown };
type Job = { id: string; run: () => Promise<void> };

export function createMarketStore(db: Pick<PrismaClient, "appValue">, now: () => number = Date.now, waitMs = WAIT_MS) {
  const kept = new Map<string, Kept>();
  const pending = new Map<string, Promise<void>>();
  const queue: Job[] = [];
  let running = 0;

  function keep(id: string, value: Kept) {
    kept.delete(id);
    kept.set(id, value);
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!);
  }

  function pump() {
    while (running < AT_ONCE && queue.length) {
      const job = queue.shift()!;
      running++;
      void job.run().finally(() => {
        running--;
        pump();
      });
    }
  }

  /** Loads one answer once, however many callers want it. Callers waiting on it go ahead of background refreshes. */
  function fetchOne(id: string, load: () => Promise<unknown>, first: boolean) {
    const already = pending.get(id);
    if (already) {
      const at = first ? queue.findIndex((j) => j.id === id) : -1;
      if (at > 0) queue.unshift(...queue.splice(at, 1));
      return already;
    }
    const p = new Promise<void>((done) => {
      const run = async () => {
        try {
          const data = await load();
          // null: Card Broker asked us to wait. Leave it for a later view.
          if (data == null) return;
          const at = now();
          keep(id, { at, data });
          const value = JSON.stringify({ at, data });
          await db.appValue.upsert({ where: { key: PREFIX + id }, create: { key: PREFIX + id, value }, update: { value } });
        } catch (e) {
          console.warn("[market-store] could not refresh", id, e instanceof Error ? e.message : e);
        } finally {
          pending.delete(id);
          done();
        }
      };
      if (first) queue.unshift({ id, run });
      else queue.push({ id, run });
    });
    pending.set(id, p);
    pump();
    return p;
  }

  /** Answers by id. `load` returns null when the source can't be asked right now, and throws on a failed read. */
  return async function read<T>(ids: string[], load: (id: string) => Promise<T | null>): Promise<Map<string, T>> {
    const wanted = [...new Set(ids)];
    const usable = (id: string) => {
      const k = kept.get(id);
      return k && now() - k.at < KEEP_MS ? k : undefined;
    };
    const fresh = (id: string) => now() - (usable(id)?.at ?? 0) < FRESH_MS;
    const ask = wanted.filter((id) => !fresh(id));
    if (ask.length) {
      const rows = await db.appValue.findMany({ where: { key: { in: ask.map((id) => PREFIX + id) } }, select: { key: true, value: true } }).catch(() => []);
      for (const r of rows) {
        const id = r.key.slice(PREFIX.length);
        try {
          const v = JSON.parse(r.value) as Kept;
          if (Number.isFinite(v.at) && v.at > (kept.get(id)?.at ?? 0)) keep(id, v);
        } catch {
          /* An unreadable row is loaded again below. */
        }
      }
    }
    const missing: Promise<void>[] = [];
    for (const id of ask) {
      if (!usable(id)) missing.push(fetchOne(id, () => load(id), true));
      else if (!fresh(id)) void fetchOne(id, () => load(id), false);
    }
    if (missing.length) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([Promise.all(missing), new Promise((r) => { timer = setTimeout(r, waitMs); })]);
      clearTimeout(timer);
    }
    const out = new Map<string, T>();
    for (const id of wanted) {
      const k = usable(id);
      if (k) out.set(id, k.data as T);
    }
    return out;
  };
}
