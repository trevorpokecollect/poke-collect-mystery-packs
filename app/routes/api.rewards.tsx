// GET/POST /api/rewards: Levels, daily check-in, Latch & the BitBots icons, Daily Spins and the Weekly
// Leaderboard for the signed-in site customer. Same engagement code and response shape as the
// Shopify proxy route (proxy.api.rewards.tsx), keyed by the site's own shop key.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { LevelError, dailyCheckIn, rewardsView, setAvatar } from "../lib/cardbit-levels.server";
import { SpinError, dailySpin } from "../lib/cardbit-spinner.server";
import { AGE_REQUIRED, ageConfirmed, confirmAge } from "../lib/cardbit-age.server";
import { PlayPaused, assertNotPaused } from "../site/play/limits.server";
import { activeTier } from "../site/play/subscriptions.server";
import { isPassIcon, passIconLock, passPicker, shownIcon } from "../site/play/pass-icons";
import { isRevealChoice, isSleeveId, sleeveAllowed, stylePicker } from "../site/play/pass-style";
import { SITE_SHOP, siteLeaderboardOn, siteLevelsOn, siteWeeklyStandings } from "../site/rewards/rewards.server";
import { gateApi } from "../site/waitlist/gate.server";
import { PLAN } from "../site/play/plan-brand";
import { levelProgress } from "../lib/cardbit-levels";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!siteLevelsOn()) return json({ enabled: false });
  const customer = await currentCustomer(db, request);
  const leaderboard = siteLeaderboardOn() ? await siteWeeklyStandings(db, customer?.id) : null;
  if (!customer) return json({ enabled: true, signedIn: false, leaderboard });
  return json({ signedIn: true, ...(await viewWithClub(customer.id)), leaderboard });
}

// Rewards view plus the Pack Pass emotes and frame (emotes unlock while a plan's perks apply).
async function viewWithClub(customerId: string) {
  const [view, tier] = await Promise.all([rewardsView(db, SITE_SHOP, customerId), activeTier(db, customerId)]);
  // Perks ended (or dropped below Ultimate): fall back to the regular version of the same character if it's unlocked.
  const shown = shownIcon(view.avatar.iconId, tier?.id, (base) => view.icons.some((i) => i.id === base && i.unlocked));
  if (shown !== view.avatar.iconId) {
    await db.cardbitProfile.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, data: { iconId: shown } });
    view.avatar.iconId = shown;
  }
  const saved = await db.cardbitProfile.findUnique({
    where: { shop_customerId: { shop: SITE_SHOP, customerId } },
    select: { sleeveId: true, revealFx: true },
  });
  return { ...view, pass: passPicker(tier?.id, true, view.level), style: stylePicker({ ...saved, iconId: view.avatar.iconId }, tier?.id) };
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!siteLevelsOn()) return json({ error: "Rewards are not open yet." }, 404);
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  if (customer.frozenAt) return json({ error: "This account is on hold. Contact Support@cardbit.com.", code: "account_frozen" }, 403);
  const input = (await request.json().catch(() => null)) as
    | { action?: unknown; iconId?: unknown; color?: unknown; tier?: unknown; sleeve?: unknown; reveal?: unknown }
    | null;
  try {
    if (input?.action === "confirm-age") {
      await confirmAge(db, SITE_SHOP, customer.id, "prompt");
      return json({ ok: true });
    }
    if (input?.action === "checkin") {
      const result = await dailyCheckIn(db, SITE_SHOP, customer.id);
      return json({ checkIn: result, ...(await viewWithClub(customer.id)) });
    }
    if (input?.action === "spin") {
      if (!(await ageConfirmed(db, SITE_SHOP, customer.id))) return json(AGE_REQUIRED, 403);
      await assertNotPaused(db, customer.id);
      const spin = await dailySpin(db, SITE_SHOP, customer.id, input.tier);
      return json({
        result: { tier: spin.tier, prizeKind: spin.prizeKind, amount: spin.amount, card: spin.card, replay: spin.replay },
        ...(await viewWithClub(customer.id)),
      });
    }
    if (input?.action === "avatar" && isPassIcon(input.iconId)) {
      const tier = await activeTier(db, customer.id);
      const profile = await db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId: customer.id } }, select: { xp: true } });
      const lock = passIconLock(input.iconId, tier?.id, levelProgress(profile?.xp ?? 0).level);
      if (lock?.code === "ultimate") return json({ error: `Legendary Emotes Are for ${PLAN.name} Ultimate Members.`, code: "pass_ultimate" }, 403);
      if (lock?.code === "pro" || lock?.code === "unknown") return json({ error: `Emotes Are for ${PLAN.name} Pro and Ultimate Members.`, code: "pass_pro" }, 403);
      if (lock?.code === "level") return json({ error: `Unlock ${lock.character} First. Reach Level ${lock.minLevel} to Use Its Emotes.`, code: "level" }, 409);
      await setAvatar(db, SITE_SHOP, customer.id, { color: input.color ?? undefined });
      await db.cardbitProfile.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId: customer.id } }, data: { iconId: input.iconId } });
      return json(await viewWithClub(customer.id));
    }
    // My Opening Style: card sleeve and reveal effect (Pro and Ultimate; Gold Legendary sleeve is Ultimate only).
    if (input?.action === "style") {
      const tier = await activeTier(db, customer.id);
      if (!(tier?.id === "pro" || tier?.id === "ultimate")) return json({ error: `Opening styles are for ${PLAN.name} Pro and Ultimate members.` }, 403);
      const data: { sleeveId?: string | null; revealFx?: string | null } = {};
      if ("sleeve" in input) {
        if (input.sleeve !== null && !isSleeveId(input.sleeve)) return json({ error: "Unknown sleeve." }, 400);
        if (input.sleeve !== null && !sleeveAllowed(input.sleeve, tier.id)) return json({ error: `The Gold Legendary sleeve is for ${PLAN.name} Ultimate members.` }, 403);
        data.sleeveId = input.sleeve as string | null;
      }
      if ("reveal" in input) {
        if (input.reveal !== null && !isRevealChoice(input.reveal)) return json({ error: "Unknown reveal effect." }, 400);
        data.revealFx = input.reveal as string | null;
      }
      await setAvatar(db, SITE_SHOP, customer.id, {}); // makes sure the profile row exists
      await db.cardbitProfile.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId: customer.id } }, data });
      return json(await viewWithClub(customer.id));
    }
    if (input?.action === "avatar") {
      await setAvatar(db, SITE_SHOP, customer.id, { iconId: input.iconId, color: input.color });
      return json(await viewWithClub(customer.id));
    }
    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    if (error instanceof PlayPaused) return json({ error: error.message, code: error.code }, 403);
    if (error instanceof LevelError || error instanceof SpinError) return json({ error: error.message }, 409);
    throw error;
  }
}
