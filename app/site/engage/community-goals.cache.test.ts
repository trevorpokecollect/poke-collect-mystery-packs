import { afterEach, expect, it, vi } from "vitest";
import { communityGoalsView } from "./community-goals.server";
import { forget } from "../core/memo.server";

vi.mock("./events.server", () => ({ sparkBoost: async () => 1, boostSparks: (n: number) => n }));

afterEach(() => {
  vi.unstubAllEnvs();
  forget("community-goals:");
});

it("counts the site's openings once for views a moment apart", async () => {
  vi.stubEnv("SITE_CACHE", "on");
  const db = {
    siteOpening: { groupBy: vi.fn(async () => [{ customerId: "c1", _count: { _all: 3 } }]) },
    siteCustomer: { findMany: vi.fn(async () => [{ id: "c1", email: "a@example.com" }]) },
    siteMissionClaim: { findMany: vi.fn(async () => []) },
  };
  const at = new Date();
  const first = await communityGoalsView(db as never, "c1", at);
  // This week, last week and the week before (last week's target).
  expect(db.siteOpening.groupBy).toHaveBeenCalledTimes(3);
  const second = await communityGoalsView(db as never, "c2", new Date(at.getTime() + 7));
  expect(db.siteOpening.groupBy).toHaveBeenCalledTimes(3);
  expect(first.current).toMatchObject({ opened: 3, yours: 3, eligible: true });
  expect(second.current).toMatchObject({ opened: 3, yours: 0, eligible: false });
});
