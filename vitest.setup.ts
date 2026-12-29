// Every test file that uses Postgres gets its own copy of the migrated database, so a file never sees rows that an
// earlier one left behind (Dec 29 2026: most nightly failures only happened in a full run). Files run one at a time
// (fileParallelism: false), so one copy is enough: it is dropped and made again from TEST_DATABASE_URL's database.
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { expect } from "vitest";

const base = process.env.TEST_DATABASE_URL;
const file = expect.getState().testPath;

if (base && file && readFileSync(file, "utf8").includes("TEST_DATABASE_URL")) {
  const url = new URL(base);
  const from = url.pathname.slice(1);
  if (!/^[A-Za-z0-9_]+$/.test(from)) throw new Error("TEST_DATABASE_URL needs a plain database name.");
  const copy = `${from}_file`;
  const admin = new URL(base);
  admin.pathname = "/postgres";
  const db = new PrismaClient({ datasourceUrl: admin.toString() });
  try {
    await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${copy}" WITH (FORCE)`);
    await db.$executeRawUnsafe(`CREATE DATABASE "${copy}" TEMPLATE "${from}"`);
  } finally {
    await db.$disconnect();
  }
  url.pathname = `/${copy}`;
  // DATABASE_URL too, for code that reads the shared client (app/db.server.ts).
  process.env.TEST_DATABASE_URL = process.env.DATABASE_URL = url.toString();
}
