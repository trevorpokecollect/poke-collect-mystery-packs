import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("../engage/unlocks.server", () => ({
  unlocksView: async () => ({
    ready: [
      { id: "topup-1", kind: "mission", title: "Powered Up", badge: "Powered Up", art: "/a.webp", xp: 25, sparks: 150, emote: null },
      { id: "sellback-1", kind: "achievement", title: "Quick Flip", badge: "Quick Flip", art: null, xp: 10, sparks: 50, emote: "Hype" },
      { id: "daily-open", kind: "daily", title: "Daily", badge: null, art: null, xp: 5, sparks: 5, emote: null },
    ],
  }),
}));
vi.mock("./unlock.server", () => ({ topupLockOn: () => true, unlocked: async () => false }));
vi.mock("./signup-lock.server", () => ({ signupLockedBits: async () => 500 }));
vi.mock("../waitlist/waitlist.server", () => ({ foundingView: async () => null }));

import { unlockedWindowView, UNLOCKED_WINDOW_FROM } from "./unlocked-window.server";
import { appNavTags } from "../shell.server";

const after = new Date(UNLOCKED_WINDOW_FROM.getTime() + 3600e3);
function fakeDb(topup: { id: string; baseBits: number } | null, at = after, pass: { id: string; paidBits: number; bonusBits: number } | null = null) {
  const ledger: Record<string, { delta: number; createdAt: Date }> = topup ? {
    [`topup:${topup.id}:base`]: { delta: topup.baseBits, createdAt: at },
  } : {};
  return {
    siteTopup: { findFirst: async () => topup && { ...topup, createdAt: at } },
    siteSubscriptionPayment: { findFirst: async () => pass && { ...pass, createdAt: at } },
    siteLedger: {
      findUnique: async ({ where }: { where: { idempotencyKey: string } }) => ledger[where.idempotencyKey] ?? null,
      findMany: async () => [
        { idempotencyKey: "first-topup:c1", delta: 200 },
        { idempotencyKey: "welcome:email:c1", delta: 200 },
        { idempotencyKey: "welcome:sms:c1", delta: 300 },
      ],
    },
    siteLockedBits: { groupBy: async (q: { where: { releasedRef?: string } }) => [{ source: "buyback", _sum: { bits: q.where.releasedRef ? 140 : 340 } }] },
    siteWallet: { findUnique: async () => ({ balance: 2140 }) },
  } as never;
}
const me = { id: "c1", email: "x@example.com" };

describe("Everything Unlocked window (Dec 6 2026)", () => {
  it("lists the Cardbits the first top-up added and the one-time rewards ready to claim", async () => {
    const v = await unlockedWindowView(fakeDb({ id: "t1", baseBits: 1000 }), me, new Date(after.getTime() + 60e3));
    expect(v.show).toBe(true);
    if (!v.show) return;
    expect(v.lines.map((l) => [l.key, l.bits])).toEqual([["topup", 1000], ["first", 200], ["welcome", 500], ["locked", 140]]);
    expect(v.total).toBe(1840);
    expect(v.rewards).toMatchObject({ count: 2, xp: 35, sparks: 200, emotes: 1, ids: ["topup-1", "sellback-1"] });
    expect(v.features.map((f) => f.key)).toEqual(["chat", "friends", "trades", "sparks", "codes", "rewards"]);
  });
  it("keeps asking while locked, and stops for old or pre-lock purchases", async () => {
    const locked = await unlockedWindowView(fakeDb(null), me);
    expect(locked).toMatchObject({ show: false, locked: true, held: { bits: 840, lines: [{ key: "welcome", bits: 500 }, { key: "locked", bits: 340 }], rewards: { count: 2, xp: 35, sparks: 200 } } });
    expect(await unlockedWindowView(fakeDb({ id: "t1", baseBits: 1000 }, new Date(UNLOCKED_WINDOW_FROM.getTime() - 1)), me)).toEqual({ show: false, done: true });
    expect(await unlockedWindowView(fakeDb({ id: "t1", baseBits: 1000 }), me, new Date(after.getTime() + 8 * 864e5))).toEqual({ show: false, done: true });
  });
  it("treats a first Pack Pass month as the first top-up", async () => {
    const v = await unlockedWindowView(fakeDb(null, after, { id: "p1", paidBits: 2499, bonusBits: 50 }), me, new Date(after.getTime() + 60e3));
    expect(v.show).toBe(true);
    if (!v.show) return;
    expect(v.kind).toBe("pass");
    expect(v.lines.map((l) => [l.key, l.bits])).toEqual([["topup", 2499], ["bonus", 50], ["first", 200], ["welcome", 500], ["locked", 140]]);
  });
  it("loads with the site header and replaces Cardbits Added on the first top-up", () => {
    expect(appNavTags()).toMatch(/cardbit-site-unlocked\.js\?v=[0-9a-f]+/);
    const auth = readFileSync("public/site/js/cardbit-site-auth.js", "utf8");
    expect(auth).toContain("if (window.CardbitUnlocked?.takeOver?.()) { close(); return; }");
    const js = readFileSync("public/site/js/cardbit-site-unlocked.js", "utf8");
    expect(js).toContain("ls.set(SEEN(v.id), '1')");
  });
});
