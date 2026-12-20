import { describe, expect, it } from "vitest";
import { boxHuntEvents, slotFree } from "./spotlight.server";

const KEY = "cardbit-site:spotlight:";
function fakeDb(live: { id: string; name: string; status?: string }[], names: Record<string, string>) {
  return {
    appValue: { findMany: async ({ where }: { where: { key: { startsWith: string } } }) => live.map((l) => ({ key: KEY + l.id, value: JSON.stringify({ id: l.id, status: l.status ?? "LIVE", card: { name: l.name } }) })).filter((r) => r.key.startsWith(where.key.startsWith)) },
    siteCopy: { findUnique: async ({ where }: { where: { id: string } }) => ({ name: names[where.id] }) },
  } as never;
}

describe("Box Hunt liveAtOnce", () => {
  const env = { SITE_BOX_HUNT: JSON.stringify({ id: "bh", copyIds: ["a", "b", "c"], startsAt: "2026-12-20T22:00:00Z", endsAt: "2026-12-21T04:00:00Z", holdValue: true, rounds: 1, liveAtOnce: 2 }) };
  const evs = boxHuntEvents(env);
  it("adds slots to each box", () => {
    expect(evs).toHaveLength(3);
    expect(evs[0].slots).toEqual({ group: "bh", max: 2 });
  });
  it("blocks a box when the hunt is full", async () => {
    expect(await slotFree(fakeDb([{ id: "bh-1", name: "X Box" }, { id: "bh-2", name: "Y Box" }], { c: "Z Box" }), evs[2])).toBe(false);
  });
  it("blocks the same product, allows a different one", async () => {
    const db = fakeDb([{ id: "bh-1", name: "X Box" }], { b: "X Box", c: "Z Box" });
    expect(await slotFree(db, evs[1])).toBe(false);
    expect(await slotFree(db, evs[2])).toBe(true);
  });
  it("found boxes free their slot", async () => {
    expect(await slotFree(fakeDb([{ id: "bh-1", name: "X Box", status: "FOUND" }, { id: "bh-2", name: "Y Box" }], { c: "X Box" }), evs[2])).toBe(true);
  });
  it("no liveAtOnce = no slots", () => {
    expect(boxHuntEvents({ SITE_BOX_HUNT: JSON.stringify({ copyIds: ["a"], startsAt: "2026-12-20T22:00:00Z", endsAt: "2026-12-21T04:00:00Z" }) })[0].slots).toBeUndefined();
  });
});
