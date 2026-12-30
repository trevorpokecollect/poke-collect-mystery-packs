import type { PrismaClient } from "@prisma/client";

/**
 * The same database client, with every $queryRaw run without shared hash tables.
 *
 * A report sends up to 20 large queries at once. Postgres splits them between parallel workers, which then share
 * their hash tables through /dev/shm. That space is small on the hosted database, and the overview failed with "could
 * not resize shared memory segment ... No space left on device" (Dec 25, 26 and 30 2026). With enable_parallel_hash
 * off the queries still use workers, but each keeps its own hash table in normal memory. In a copy with 400,000 visits
 * and 64 MB of /dev/shm, one overview used 3 MB of it and four at once 7 MB; before, three at once failed.
 * SET LOCAL ends with the query's own transaction, so nothing else on the site is affected.
 */
export function lowMemory(db: PrismaClient): PrismaClient {
  return new Proxy(db, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (key === "$queryRaw") {
        return async (...args: Parameters<PrismaClient["$queryRaw"]>) => {
          const [, rows] = await target.$transaction([
            target.$executeRaw`SET LOCAL enable_parallel_hash = off`,
            target.$queryRaw(...args),
          ]);
          return rows;
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
