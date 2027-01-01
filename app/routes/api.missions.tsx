// GET/POST /api/missions: F1 Missions + F3 Pokédex for the signed-in site customer (app/site/engage/missions.server.ts).
// GET -> {missions, ready, badges, dex}; GET ?summary=1 -> {count, size, recent, badges} for the My Vault tile. GET ?unlocks=1 -> unlock toasts. GET ?first=1 -> Everything Unlocked window. POST {action:"claim", id} claims a finished mission once. POST {action:"milestone", cents?} claims Collector Milestones.
import { communityAccess, communityLock, lockedResponse, unlocked } from "../site/promos/unlock.server";
import { isPeriodMission } from "../site/engage/periodic.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { MissionError, claimMission, missionsView } from "../site/engage/missions.server";
import { ensureSlug } from "../site/engage/profiles.server";
import { dexSummary } from "../site/engage/dex.server";
import { recentlyBought, unlocksView } from "../site/engage/unlocks.server";
import { unlockedWindowView } from "../site/promos/unlocked-window.server";
import { hasOffer } from "../site/promos/buyer-offers";
import { tourPrompt, tourRewardLeft } from "../site/promos/tour.server";
import { LevelRewardError, claimLevelRewards, levelRewardsView } from "../site/rewards/level-rewards.server";
import { MilestoneError, claimMilestones, milestoneView } from "../site/promos/milestones.server";
import { PotwError, potwView, votePotw } from "../site/engage/pull-of-week.server";
import { GoalError, claimCommunityGoal, communityGoalsView } from "../site/engage/community-goals.server";
import { xpGuide } from "../site/rewards/xp-guide.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  // The unlock toasts check runs on every page; a signed-out visitor gets a quiet "signed out" instead of a 401 that
  // shows as a red console error (Dec 12 2026 bug sweep: /rewards).
  if (!customer && new URL(request.url).searchParams.get("unlocks") === "1") return json({ signedIn: false });
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  // ?summary=1: the My Vault Pokédex tile (count, newest scans, badges) without the full missions view.
  const q = new URL(request.url).searchParams;
  if (q.get("summary") === "1") return json(await dexSummary(db, customer.id));
  // ?unlocks=1: reward unlock toasts (Dec 4 2026), app/site/engage/unlocks.server.ts.
  // opened comes second on purpose: it lists every pack the view could know about (recentlyBought).
  if (q.get("unlocks") === "1") {
    const view = await unlocksView(db, customer.id);
    return json({ ...view, opened: await recentlyBought(db, customer.id) });
  }
  // ?first=1: the "Everything Unlocked" window after the first top-up (Dec 6 2026), app/site/promos/unlocked-window.server.ts.
  // Never paid: `tour` says whether the new-collector tour opens by itself or waits as a button, and tourBits what finishing it still earns (tour.server.ts, Dec 23 2026).
  if (q.get("first") === "1") {
    const v = await unlockedWindowView(db, customer);
    if (!("locked" in v) || !hasOffer("tour", customer)) return json(v);
    const [tour, tourBits] = await Promise.all([tourPrompt(db, customer).catch(() => null), tourRewardLeft(db, customer).catch(() => 0)]);
    return json({ ...v, tourOn: true, tour, tourBits });
  }
  // topupLocked: one-time rewards wait for the first top-up, so the page shows locked claim buttons (Dec 6 2026).
  // milestones: Collector Milestones card on /rewards (Dec 6 2026), app/site/promos/milestones.server.ts.
  // goals + potw: Community tab (Dec 6 2026). xpGuide: every way to earn XP for the How to Earn XP section (Dec 7 2026),
  // app/site/rewards/xp-guide.server.ts. All read at the same time (Dec 21 2026): one after another took over a second.
  const [view, milestones, levelRewards, goals, potw, guide, open, slug] = await Promise.all([
    missionsView(db, customer.id),
    milestoneView(db, customer.id).catch(() => null),
    levelRewardsView(db, customer.id).catch((e) => { console.error("[level-rewards] view", (e as Error).message); return null; }), // Levels 51 to 100 (Dec 30 2026)
    communityGoalsView(db, customer.id).catch(() => null),
    potwView(db, customer.id).catch((e) => { console.error("[pull-of-week] view", (e as Error).message); return null; }),
    xpGuide(db).catch(() => null),
    unlocked(db, customer),
    customer.profileSlug ?? ensureSlug(db, customer.id),
  ]);
  return json({ ...view, milestones, levelRewards, goals, potw, xpGuide: guide, topupLocked: !open, votesLocked: !open && (await communityAccess(db, customer)) === "locked", profile: "/collector/" + slug });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  if (customer.frozenAt) return json({ error: "This account is on hold. Contact Support@cardbit.com.", code: "account_frozen" }, 403);
  const input = (await request.json().catch(() => null)) as { action?: unknown; id?: unknown; cents?: unknown; step?: unknown; week?: unknown; n?: unknown } | null;
  // Pull of the Week vote {action:"potw", id: copyId}: one per collector per week; needs the first top-up, like chat.
  if (input?.action === "potw" && typeof input.id === "string") {
    const { lock } = await communityLock(db, customer, "Pull of the Week Votes"); // opens with the free pack (SITE_FREE_CHAT)
    if (lock) return json(lock.body, lock.status);
    try {
      return json({ potw: await votePotw(db, customer.id, input.id.slice(0, 40)) });
    } catch (e) {
      if (e instanceof PotwError) return json({ error: e.message, code: e.code }, 409);
      throw e;
    }
  }
  // Community Goal claim {action:"goal", week, n}.
  if (input?.action === "goal") {
    try {
      const r = await claimCommunityGoal(db, customer.id, String(input.week ?? ""), Number(input.n));
      return json({ goalClaim: r, goals: await communityGoalsView(db, customer.id) });
    } catch (e) {
      if (e instanceof GoalError) return json({ error: e.message, code: e.code }, 409);
      throw e;
    }
  }
  // Collector Milestones (Dec 6 2026): {action:"milestone", cents} claims one reached step; no cents claims all of them.
  // Paid-only by design (lifetime paid), so the first-top-up lock never applies.
  if (input?.action === "milestone") {
    const cents = input.cents == null ? null : Number(input.cents);
    if (cents !== null && !Number.isSafeInteger(cents)) return json({ error: "Pick a Milestone." }, 400);
    try {
      const claim = await claimMilestones(db, customer.id, cents);
      return json({ milestoneClaim: { claimed: claim.claimed, bits: claim.bits, balance: claim.balance }, milestones: await milestoneView(db, customer.id) });
    } catch (e) {
      if (e instanceof MilestoneError) return json({ error: e.message, code: e.code }, e.code === "off" ? 404 : 409);
      throw e;
    }
  }
  // Level Rewards (Dec 30 2026): {action:"level", step} claims one reached level or star; no step claims all of them.
  if (input?.action === "level") {
    const step = input.step == null ? null : Number(input.step);
    if (step !== null && !Number.isSafeInteger(step)) return json({ error: "Pick a Level Reward." }, 400);
    try {
      const claim = await claimLevelRewards(db, customer.id, step);
      return json({ levelClaim: { claimed: claim.claimed, bits: claim.bits, balance: claim.balance }, levelRewards: await levelRewardsView(db, customer.id) });
    } catch (e) {
      if (e instanceof LevelRewardError) return json({ error: e.message, code: e.code }, e.code === "off" ? 404 : 409);
      throw e;
    }
  }
  if (input?.action !== "claim" || typeof input.id !== "string") return json({ error: "Unknown action." }, 400);
  // One-time missions and badges wait for the first top-up; Daily and Weekly missions reset, so they stay claimable.
  if (!isPeriodMission(input.id)) { const lock = await lockedResponse(db, customer, "Mission and Badge Rewards"); if (lock) return json(lock.body, lock.status); }
  try {
    const result = await claimMission(db, customer.id, input.id.slice(0, 60));
    return json({ result, ...(await missionsView(db, customer.id)), topupLocked: !(await unlocked(db, customer)) });
  } catch (e) {
    if (e instanceof MissionError) return json({ error: e.message, code: e.code }, e.status);
    throw e;
  }
}
