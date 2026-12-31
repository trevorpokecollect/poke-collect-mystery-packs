// GET/POST /api/rewards: Levels, daily check-in, Latch & the BitBots icons, Daily Spins and the Weekly
// Leaderboard for the signed-in site customer. Same engagement code and response shape as the
// Shopify proxy route (proxy.api.rewards.tsx), keyed by the site's own shop key.
import { lockedResponse, spinLockOn } from "../site/promos/unlock.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { LevelError, dailyCheckIn, rewardsView, setAvatar } from "../lib/cardbit-levels.server";
import { iconUnlocked, levelForXp } from "../lib/cardbit-levels";
import { SpinError, dailySpin, spinStreakView } from "../lib/cardbit-spinner.server";
import { AGE_REQUIRED, ageConfirmed, confirmAge } from "../lib/cardbit-age.server";
import { PlayPaused, assertNotExcluded } from "../site/play/limits.server";
import { activeTier } from "../site/play/subscriptions.server";
import { isPassIcon, passIcon, passPicker, shownIcon } from "../site/play/pass-icons";
import { emoteView } from "../site/play/emotes.server";
import { isRevealChoice, isSleeveId, sleeveAllowed, stylePicker } from "../site/play/pass-style";
import { isRingChoice, levelRings, ringLock, ringPicker, savedRing, wonRingValue } from "../site/play/pass-rings";
import { wonRings } from "../site/engage/leaderboard-rings.server";
import { collectorRings } from "../site/promos/milestones.server";
import { SITE_SHOP, siteLeaderboardOn, siteLevelsOn, siteWeeklyStandings } from "../site/rewards/rewards.server";
import { levelCapForEmail, levelCapFor } from "../site/rewards/level-cap.server";
import { gateApi } from "../site/waitlist/gate.server";
import { PLAN } from "../site/play/plan-brand";
import { clientIp, defaultGeoLookup } from "../site/region.server";
import { staffEmails } from "../site/shipping/staff.server";
import { hatEarners, hatHolders, isLook, LOOKS } from "../site/engage/santa-hat.server";
import { treeView } from "../site/engage/ornaments.server";
import { seasonOn } from "../site/core/season.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!siteLevelsOn()) return json({ enabled: false });
  const timing = new Timing();
  const customer = await timing.time("auth", currentCustomer(db, request));
  const board = siteLeaderboardOn() ? timing.time("board", siteWeeklyStandings(db, customer?.id)) : Promise.resolve(null);
  if (!customer) return timing.respond(json({ enabled: true, signedIn: false, leaderboard: await board }));
  const [view, leaderboard] = await Promise.all([viewWithClub(customer.id, timing), board]);
  return timing.respond(json({ signedIn: true, ...view, initials: memberInitials(customer), leaderboard }));
}

/** Server-Timing for /api/rewards (Dec 13 2026 home speed: it was the slowest call on every page, ~0.8 s for members).
 *  Durations only, no data; visible in the browser's network panel. */
class Timing {
  private parts: [string, number][] = [];
  private t0 = performance.now();
  time<T>(name: string, p: Promise<T>): Promise<T> {
    const t = performance.now();
    return p.finally(() => this.parts.push([name, performance.now() - t]));
  }
  mark = (name: string, ms: number) => { this.parts.push([name, ms]); };
  respond(res: Response) {
    this.parts.push(["total", performance.now() - this.t0]);
    res.headers.set("Server-Timing", this.parts.map(([n, d]) => `${n};dur=${d.toFixed(1)}`).join(", "));
    return res;
  }
}

/** Letters for the header/tab-bar badge when the member hasn't picked a BitBot (same rule as the Rewards page avatar).
 *  Pages without the store script never set #cardbit-store data-initials, so the badge showed "?" there (Dec 6 2026). */
function memberInitials(customer: { name: string | null; email: string }): string {
  const parts = (customer.name || customer.email.split("@")[0] || "").trim().split(/\s+/).filter(Boolean);
  const first = parts[0] || "", last = parts.length > 1 ? parts[parts.length - 1] : "";
  return ((first[0] || "") + (last[0] || "")).toUpperCase() || "?";
}

/** Rings this collector may pick beyond the free and plan rings: Level Rings at their level, claimed Collector Rings and this week's won rings. */
async function ownedRings(customerId: string, level: number) {
  const [collector, won] = await Promise.all([collectorRings(db, customerId), wonRings(db, customerId).catch(() => new Map<string, Date>())]);
  return Object.assign(new Set<string>([...collector, ...won.keys(), ...levelRings(level)]), { until: won });
}

// Rewards view plus the Pack Pass emotes and frame (emotes unlock while a plan's perks apply).
async function viewWithClub(customerId: string, timing?: Timing) {
  const tm = <T,>(name: string, p: Promise<T>) => (timing ? timing.time(name, p) : p);
  // Speed pass (Dec 8 2026): everything below only needs the customer id, so it runs as one round of queries instead of
  // seven in a row (this endpoint took ~1.1 s for signed-in members and every page asks for it).
  const cap = await levelCapFor(db, customerId); // Levels 51 to 100 (SITE_LEVELS_100)
  const [view, tier, saved, hats, earned, ringsFor, tree, emotes] = await Promise.all([
    tm("view", rewardsView(db, SITE_SHOP, customerId, new Date(), undefined, timing?.mark, cap)),
    tm("tier", activeTier(db, customerId)),
    tm("style", db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, select: { sleeveId: true, revealFx: true, ringId: true } })),
    // Santa Hat (Dec 2026): earned by the winter mission, worn on the member's icon everywhere.
    tm("hats", hatHolders(db, [customerId])),
    tm("earned", hatEarners(db, [customerId])),
    tm("rings", ownedRings(customerId, 0)), // Collector Rings (Milestones) + won rings (Leaderboard, Pull of the Week)
    // Holiday Tree (Dec 2026): every paid pack hangs an ornament; 12 fill it and unlock Baublebit (Full Tree mission).
    tm("tree", treeView(db, customerId)),
    tm("emotes", emoteView(db, customerId)),
  ]);
  // Pack Pass BitBots (Dec 2026): unlocked while the plan (or a higher one) is active. Judged here, once the plan is known.
  view.icons = view.icons.map((i) => (i.pass ? { ...i, unlocked: iconUnlocked(i, view.level, undefined, tier?.id) } : i));
  // Perks ended (or dropped below Ultimate): fall back to the regular version of the same character if it's unlocked.
  const shown = shownIcon(view.avatar.iconId, tier?.id, (base) => view.icons.some((i) => i.id === base && i.unlocked));
  // A Pack Pass BitBot whose plan ended goes back to initials (the member picks again after renewing).
  const passIcon_ = view.avatar.iconId ? view.icons.find((i) => i.id === view.avatar.iconId && i.pass) : null;
  if (passIcon_ && !passIcon_.unlocked) {
    await db.cardbitProfile.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, data: { iconId: null } });
    view.avatar.iconId = null;
  }
  if (shown !== view.avatar.iconId && !(passIcon_ && !passIcon_.unlocked)) {
    await db.cardbitProfile.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, data: { iconId: shown } });
    view.avatar.iconId = shown;
  }
  // emotes: the Emote Tray (Dec 1 2026). Emotes are reactions for chat and pack openings, never the icon.
  // Spin Streaks (Dec 4 2026): only while Sparks are on, since the bonus is paid in Sparks.
  const spinStreak = view.features.spinner && view.sparks ? await tm("streak", spinStreakView(db, SITE_SHOP, customerId)) : null;
  // Customize (Dec 2026): earned looks go on automatically; looks lists what the member can switch off or back on.
  const hat = hats.has(customerId);
  const looks = {
    hat: earned.has(customerId) ? { on: hat } : null, // only once earned
    scarf: seasonOn() ? { on: !hats.noScarf.has(customerId) } : null, // only while the winter theme is on
  };
  // Icon Rings (Dec 5 2026): ring is what shows now ("" = the default plan frame; never null so the header badge update
  // merge, which skips nulls, still clears an old ring). The header badge and the Rewards avatar read it.
  const owned = new Set<string>([...ringsFor, ...levelRings(view.level)]);
  const rings = ringPicker(saved?.ringId, tier?.id, owned, cap);
  return { ...view, spinStreak, hat, noScarf: hats.noScarf.has(customerId), looks, ring: rings.shown ?? "", rings, pass: passPicker(tier?.id, true, view.level, new Set(view.icons.filter((i) => i.mission && i.unlocked).map((i) => i.mission!)), cap), tree, emotes, style: stylePicker({ ...saved, iconId: view.avatar.iconId }, tier?.id, cap) };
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
    | { action?: unknown; iconId?: unknown; color?: unknown; tier?: unknown; sleeve?: unknown; reveal?: unknown; idle?: unknown; look?: unknown; show?: unknown; ring?: unknown }
    | null;
  try {
    if (input?.action === "confirm-age") {
      await confirmAge(db, SITE_SHOP, customer.id, "prompt");
      return json({ ok: true });
    }
    if (input?.action === "checkin") {
      if (spinLockOn()) { const lock = await lockedResponse(db, customer, "Daily Check-In Rewards"); if (lock) return json(lock.body, lock.status); }
      const result = await dailyCheckIn(db, SITE_SHOP, customer.id);
      return json({ checkIn: result, ...(await viewWithClub(customer.id)) });
    }
    if (input?.action === "spin") {
      if (spinLockOn()) { const lock = await lockedResponse(db, customer, "Daily Spins"); if (lock) return json(lock.body, lock.status); }
      if (!(await ageConfirmed(db, SITE_SHOP, customer.id))) return json(AGE_REQUIRED, 403);
      await assertNotExcluded(db, customer.id); // a cool-off keeps free spins; self-exclusion pauses them
      // Online spins (Dec 3 2026): no VPN/proxy/Tor, and a few accounts per connection per day. Staff are exempt.
      const staff = staffEmails().has(customer.email.trim().toLowerCase());
      const ip = staff ? null : clientIp(request);
      if (ip && (await spinOverVpn(ip))) return json({ error: "Turn Off Your VPN or Proxy to Use Daily Spins.", code: "VPN_BLOCKED" }, 403);
      const spin = await dailySpin(db, SITE_SHOP, customer.id, input.tier, new Date(), { ip });
      return json({
        result: { tier: spin.tier, prizeKind: spin.prizeKind, amount: spin.amount, card: spin.card, replay: spin.replay, spinStreak: spin.spinStreak },
        ...(await viewWithClub(customer.id)),
      });
    }
    // Old emote icon ids (from a cached page) save as the same BitBot's still icon: characters are idle by default.
    if (input?.action === "avatar" && isPassIcon(input.iconId)) {
      await setAvatar(db, SITE_SHOP, customer.id, { iconId: passIcon(input.iconId)!.character, color: input.color }, undefined, levelCapForEmail(customer.email));
      return json(await viewWithClub(customer.id));
    }
    // Icon Ring (Dec 5 2026): free rings for everyone, animated rings by plan, "none" for no ring, null for the default.
    if (input?.action === "ring") {
      const ring = input.ring ?? null;
      if (ring !== null && !isRingChoice(ring)) return json({ error: "Pick a Ring." }, 400);
      if (ring !== null) {
        const xp = (await db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId: customer.id } }, select: { xp: true } }))?.xp ?? 0;
        const owned = await ownedRings(customer.id, levelForXp(xp, levelCapForEmail(customer.email)));
        const lock = ringLock(ring, (await activeTier(db, customer.id))?.id, owned);
        if (lock) return json({ error: lock.text, code: "ring_locked" }, 403);
        // A won ring is saved with when it ends, so it stops showing everywhere on its own.
        const until = owned.until.get(savedRing(ring as string).id);
        if (until) input.ring = wonRingValue(savedRing(ring as string).id, until);
      }
      await setAvatar(db, SITE_SHOP, customer.id, {}); // makes sure the profile row exists
      await db.cardbitProfile.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId: customer.id } }, data: { ringId: (input.ring ?? null) as string | null } });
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
    // Customize: wear or hide a look (Santa Hat, Winter Scarf). Never forced on anyone (Trevor, Dec 4 2026).
    if (input?.action === "look") {
      if (!isLook(input.look) || typeof input.show !== "boolean") return json({ error: "Pick a look." }, 400);
      await setAvatar(db, SITE_SHOP, customer.id, {}); // makes sure the profile row exists
      const key = { shop_customerId: { shop: SITE_SHOP, customerId: customer.id } };
      const cur = (await db.cardbitProfile.findUnique({ where: key, select: { hideLooks: true } }))?.hideLooks ?? [];
      const next = LOOKS.filter((l) => (l === input.look ? !input.show : cur.includes(l)));
      await db.cardbitProfile.update({ where: key, data: { hideLooks: next } });
      return json(await viewWithClub(customer.id));
    }
    if (input?.action === "avatar") {
      await setAvatar(db, SITE_SHOP, customer.id, { iconId: input.iconId, color: input.color, idle: input.idle }, (await activeTier(db, customer.id))?.id, levelCapForEmail(customer.email));
      return json(await viewWithClub(customer.id));
    }
    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    if (error instanceof PlayPaused) return json({ error: error.message, code: error.code }, 403);
    if (error instanceof LevelError || error instanceof SpinError) return json({ error: error.message }, 409);
    throw error;
  }
}

/** ipinfo says VPN/proxy/Tor (same check as top-ups). A failed or missing lookup lets the spin through. */
async function spinOverVpn(ip: string) {
  const geo = defaultGeoLookup();
  if (!geo) return false;
  try {
    return (await geo(ip))?.anonymous === true;
  } catch {
    return false;
  }
}
