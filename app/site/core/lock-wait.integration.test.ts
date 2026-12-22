// Bounded lock waits (Dec 22 2026 outage): a waiter gives up after its lock wait instead of holding a connection, and a
// holder that sits idle inside its transaction is ended so its locks free up.
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { LockBusy, advisoryLock } from "./lock-wait.server";
import { lockKey, StoreError } from "../store/store.server";

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const db = url ? new PrismaClient({ datasources: { db: { url } } }) : (null as unknown as PrismaClient);
afterAll(async () => { await db?.$disconnect(); });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

d("advisoryLock", () => {
  it("a second transaction gives up after its lock wait (LockBusy) while the first holds the lock", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holder = db.$transaction(async (tx) => {
      await advisoryLock(tx, "test-pack:a");
      locked();
      await held;
    }, { timeout: 20_000 });
    await isLocked;
    const t0 = Date.now();
    const waiter = db.$transaction((tx) => advisoryLock(tx, "test-pack:a", { lockWaitMs: 1_000 }), { timeout: 20_000 });
    await expect(waiter).rejects.toBeInstanceOf(LockBusy);
    const waited = Date.now() - t0;
    expect(waited).toBeGreaterThanOrEqual(900);
    expect(waited).toBeLessThan(5_000);
    release();
    await holder;
    // Free again: the lock is taken at once.
    await db.$transaction((tx) => advisoryLock(tx, "test-pack:a", { lockWaitMs: 1_000 }));
  }, 30_000);

  it("store lockKey answers a busy pack with StoreError busy", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holder = db.$transaction(async (tx) => { await lockKey(tx, "site-pack:test-b"); locked(); await held; }, { timeout: 30_000 });
    await isLocked;
    const waiter = db.$transaction((tx) => lockKey(tx, "site-pack:test-b"), { timeout: 30_000 });
    const err = await waiter.catch((e) => e);
    expect(err).toBeInstanceOf(StoreError);
    expect((err as StoreError).code).toBe("busy");
    release();
    await holder;
  }, 40_000);

  it("a holder idle inside its transaction past the idle limit is ended and its lock frees", async () => {
    const holder = db.$transaction(async (tx) => {
      await advisoryLock(tx, "test-pack:c", { idleMs: 5_000 });
      await sleep(7_000); // a stalled holder: no query running
      await tx.$queryRaw`SELECT 1`;
    }, { timeout: 30_000 });
    const holderErr = holder.catch((e) => e);
    await sleep(6_000);
    const t0 = Date.now();
    await db.$transaction((tx) => advisoryLock(tx, "test-pack:c", { lockWaitMs: 3_000 }));
    expect(Date.now() - t0).toBeLessThan(3_000);
    expect(await holderErr).toBeInstanceOf(Error);
  }, 40_000);

  it("SET LOCAL does not leak to the next transaction on the connection", async () => {
    await db.$transaction((tx) => advisoryLock(tx, "test-pack:d"));
    const rows = await db.$queryRaw<{ lock_timeout: string }[]>`SHOW lock_timeout`;
    expect(rows[0].lock_timeout).toBe("0");
  });
});
