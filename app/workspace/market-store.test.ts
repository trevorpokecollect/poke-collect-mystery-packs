import { expect, it, vi } from "vitest";
import { createMarketStore } from "./market-store.server";

const HOUR = 3_600_000;

function setup(waitMs = 50) {
  const rows = new Map<string, string>();
  const clock = { now: 1_000 * HOUR };
  const db = {
    appValue: {
      findMany: vi.fn(async ({ where }: { where: { key: { in: string[] } } }) =>
        where.key.in.filter((k) => rows.has(k)).map((key) => ({ key, value: rows.get(key)! }))),
      upsert: vi.fn(async ({ where, update }: { where: { key: string }; update: { value: string } }) => void rows.set(where.key, update.value)),
    },
  };
  const open = () => createMarketStore(db as never, () => clock.now, waitMs);
  return { rows, clock, db, open };
}
const settle = () => new Promise((r) => setTimeout(r, 5));

it("asks the source once and shares the answer with other processes", async () => {
  const s = setup();
  const load = vi.fn(async (id: string) => [id]);
  expect(await s.open()(["a", "b", "a"], load)).toEqual(new Map([["a", ["a"]], ["b", ["b"]]]));
  expect(load).toHaveBeenCalledTimes(2);
  expect(await s.open()(["a", "b"], load)).toEqual(new Map([["a", ["a"]], ["b", ["b"]]]));
  expect(load).toHaveBeenCalledTimes(2);
});

it("serves an old answer right away and refreshes it in the background", async () => {
  const s = setup();
  const read = s.open();
  await read(["a"], async () => "old");
  s.clock.now += 7 * HOUR;
  let finish = (_: string) => {};
  expect((await read(["a"], () => new Promise<string>((r) => (finish = r)))).get("a")).toBe("old");
  finish("new");
  await settle();
  expect((await read(["a"], async () => "unused")).get("a")).toBe("new");
});

it("stops waiting for a slow source, then has the answer on the next view", async () => {
  const s = setup(20);
  const read = s.open();
  let finish = (_: string) => {};
  const load = vi.fn((id: string) => (id === "slow" ? new Promise<string>((r) => (finish = r)) : Promise.resolve(id)));
  expect(await read(["slow", "quick"], load)).toEqual(new Map([["quick", "quick"]]));
  finish("slow");
  await settle();
  expect(await read(["slow"], load)).toEqual(new Map([["slow", "slow"]]));
  expect(load).toHaveBeenCalledTimes(2);
});

it("never stores a failed or rate-limited read", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const s = setup();
  const read = s.open();
  expect((await read(["a"], async () => { throw Error("down"); })).size).toBe(0);
  expect((await read(["a"], async () => null)).size).toBe(0);
  expect(s.rows.size).toBe(0);
  expect((await read(["a"], async () => [])).get("a")).toEqual([]);
  warn.mockRestore();
});

it("does not show an answer older than a week", async () => {
  const s = setup();
  const read = s.open();
  await read(["a"], async () => "old");
  s.clock.now += 8 * 24 * HOUR;
  expect((await read(["a"], async () => null)).size).toBe(0);
});

it("still answers when the database can't keep it", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const s = setup();
  s.db.appValue.findMany.mockRejectedValue(Error("db"));
  s.db.appValue.upsert.mockRejectedValue(Error("db"));
  expect((await s.open()(["a"], async () => "x")).get("a")).toBe("x");
  warn.mockRestore();
});
