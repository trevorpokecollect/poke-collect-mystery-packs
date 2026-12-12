// Shippo tracking upkeep for the standalone site (Dec 5 2026). Until today no tracking update had ever reached
// cardbit.com: the Live "Track Updated" webhook was never added in Shippo, so shipments never moved to In Transit
// or Delivered and the delivery email (with the Trustpilot review box) never sent.
//
// - ensureShippoWebhook: on boot, makes sure the Live Shippo account has a track_updated webhook pointing at
//   <SITE_ORIGIN>/site/webhooks/shippo?token=<SHIPPO_WEBHOOK_TOKEN>, and adds it when missing. Uses the keys already
//   in Railway, so nobody types the secret anywhere. Never logs the token.
// - syncOpenShipments: hourly safety net that re-reads tracking for every shipment with a label that isn't finished
//   yet, so a missed webhook can't strand an order. Same code path as the webhook (dedupe keys, forward-only).
// The webhook check holds a Postgres advisory lock so only one copy can add it; the sync takes a job lease (one copy per hour).
// SITE_TRACKING_SYNC=off stops both. Production + CARDBIT_SITE=on only.
import type { PrismaClient } from "@prisma/client";
import { ShippoClient, ShippoError } from "./shippo.server";
import { onceAcrossCopies } from "../core/lease.server";
import { refreshTracking, type ShippingDeps } from "./service.server";

const LOCK_KEY = "cardbit:shippo-webhook";
const EVENT = "track_updated";

export function shippoWebhookUrl(env: NodeJS.ProcessEnv = process.env) {
  const token = (env.SHIPPO_WEBHOOK_TOKEN || "").trim();
  const origin = (env.SITE_ORIGIN || env.CARDBIT_SITE_URL || "").trim().replace(/\/+$/, "");
  if (!token || !/^https:\/\//.test(origin)) return null;
  return `${origin}/site/webhooks/shippo?token=${encodeURIComponent(token)}`;
}

/** Same URL ignoring scheme case, trailing slashes and query order is overkill; Shippo stores what we sent. */
export async function ensureShippoWebhook(
  env: NodeJS.ProcessEnv = process.env,
  client: Pick<ShippoClient, "listWebhooks" | "createWebhook" | "test"> | null = env.SHIPPO_API_TOKEN ? new ShippoClient(env.SHIPPO_API_TOKEN) : null,
) {
  const url = shippoWebhookUrl(env);
  if (!client || !url) return { ok: false as const, reason: "not_configured" };
  const isTest = client.test;
  const hooks = await client.listWebhooks();
  const mine = hooks.find((h) => h.url === url && h.event === EVENT && Boolean(h.is_test) === isTest);
  if (mine && mine.active !== false) return { ok: true as const, created: false, id: mine.object_id ?? null, isTest };
  const made = await client.createWebhook(url, EVENT, isTest);
  return { ok: true as const, created: true, id: made?.object_id ?? null, isTest };
}

/** Re-reads tracking for unfinished shipments. Returns how many changed status. */
export async function syncOpenShipments(deps: ShippingDeps, limit = 200) {
  const open = await deps.db.siteShipment.findMany({
    where: { status: { in: ["LABEL_PURCHASED", "IN_TRANSIT", "EXCEPTION"] }, trackingNumber: { not: null } },
    select: { id: true, trackingNumber: true, carrier: true, status: true },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  let changed = 0;
  for (const s of open) {
    try {
      const r = await refreshTracking(deps, s.trackingNumber!, s.carrier || "usps", "tracking-sync");
      if ("status" in r && r.status && r.status !== s.status) changed++;
    } catch (e) {
      // Shippo rate limit: stop this run (the rest wait for the next hour) instead of hitting every shipment into a 429.
      if (e instanceof ShippoError && e.status === 429) {
        console.error(`[site-shipping] tracking sync paused: Shippo rate limit after ${open.indexOf(s)} of ${open.length}`);
        break;
      }
      console.error("[site-shipping] tracking sync failed for", s.id, e instanceof Error ? e.message : e);
    }
    await new Promise((res) => setTimeout(res, 300));
  }
  if (changed) console.log(`[site-shipping] tracking sync moved ${changed} of ${open.length} shipments`);
  return { checked: open.length, changed };
}

let timer: ReturnType<typeof setInterval> | null = null;

/** 1 minute after boot: webhook check + first sync; then a sync every hour. */
export function startTrackingClock(db: PrismaClient, deps: () => ShippingDeps, env: NodeJS.ProcessEnv = process.env) {
  if (timer || env.NODE_ENV !== "production" || env.CARDBIT_SITE !== "on" || env.SITE_TRACKING_SYNC === "off") return;
  const hook = () =>
    db
      .$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${LOCK_KEY}, 0))`;
          return ensureShippoWebhook(env);
        },
        { timeout: 90_000, maxWait: 30_000 },
      )
      .then((r) => console.log(`[site-shipping] shippo webhook ${r.ok ? (r.created ? "ADDED" : "ok") : r.reason}${r.ok ? ` (${r.isTest ? "test" : "live"}, ${r.id ?? "?"})` : ""}`))
      .catch((e) => console.error("[site-shipping] shippo webhook check failed", e instanceof Error ? e.message : e));
  // One copy per hour (Dec 12 2026 nightly check): every copy and worker ran this sync at the same moment, so together
  // they hit Shippo's rate limit (429) and the track_updated webhooks arriving then failed too.
  const sync = () =>
    onceAcrossCopies(db, "shippo-tracking-sync", 60 * 60_000, () => syncOpenShipments(deps())).catch((e) =>
      console.error("[site-shipping] tracking sync run failed", e),
    );
  setTimeout(() => { hook().finally(sync); }, 60_000).unref?.();
  timer = setInterval(sync, 60 * 60_000);
  timer.unref?.();
}
