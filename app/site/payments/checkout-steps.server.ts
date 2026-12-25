// What a shopper did in the Buy Cardbits window (Dec 6 2026). The window starts a PENDING top-up (and its Stripe session) as soon
// as it opens, so Apple Pay / Google Pay are ready on the first tap. That made every look at Buy count as an "abandoned checkout".
// The window now reports its steps here, and staff reports count a checkout as abandoned only once Pay was tapped.
//
//   wallets: which one-tap wallets Stripe offered ("applePay,link", "none" or "timeout")
//   card:    the card form was shown          tap:    Pay tapped or a wallet payment started (taps = how many times)
//   cancel:  a wallet sheet was dismissed     error:  last payment error the shopper saw
//   closed:  the window was closed without paying          short:  it was the short window for someone who never bought (SITE_QUICK_BUY)
//
// Only the owner's own PENDING Cardbits top-up is touched, and only through raw SQL so updatedAt (used as the credit time) never moves.
import type { PrismaClient } from "@prisma/client";

export const CHECKOUT_STEPS = ["wallets", "card", "tap", "cancel", "error", "closed", "short"] as const;
export type CheckoutStep = (typeof CHECKOUT_STEPS)[number];
export type Steps = Partial<Record<"card" | "tap" | "cancel" | "closed" | "short", string>> & { wallets?: string; taps?: number; error?: { at: string; msg: string } };

const WALLETS = new Set(["applePay", "googlePay", "link"]);
const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** The window's report for one step merged into what is already saved. Returns null when the step isn't one we keep. */
export function mergeStep(prev: Steps | null | undefined, step: string, detail: string, now: Date): Steps | null {
  if (!(CHECKOUT_STEPS as readonly string[]).includes(step)) return null;
  const at = now.toISOString();
  const s: Steps = { ...(prev ?? {}) };
  switch (step as CheckoutStep) {
    case "wallets": {
      const list = detail.split(",").map((w) => w.trim()).filter((w) => WALLETS.has(w));
      s.wallets = list.length ? [...new Set(list)].join(",") : detail === "timeout" ? "timeout" : "none";
      break;
    }
    case "tap":
      s.tap ??= at;
      s.taps = Math.min(99, (Number(s.taps) || 0) + 1);
      break;
    case "error": {
      const msg = clean(detail, 160);
      if (!msg) return null;
      s.error = { at, msg };
      break;
    }
    default:
      s[step as "card" | "cancel" | "closed" | "short"] ??= at;
  }
  return s;
}

// A window reports a handful of steps; anything faster than this is a loop or abuse, so it is dropped quietly.
const recent = new Map<string, number[]>();
function allowed(customerId: string, now: number) {
  const hits = (recent.get(customerId) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= 40) return false;
  hits.push(now);
  recent.set(customerId, hits);
  if (recent.size > 5000) for (const [k, v] of recent) if (!v.some((t) => now - t < 60_000)) recent.delete(k);
  return true;
}

export async function recordCheckoutStep(db: PrismaClient, customerId: string, topupId: string, step: string, detail: string, now = new Date()) {
  if (!topupId || topupId.length > 40 || !allowed(customerId, now.getTime())) return false;
  const row = await db.siteTopup.findFirst({ where: { id: topupId, customerId, status: "PENDING", kind: "CARDBITS" }, select: { checkoutSteps: true } });
  if (!row) return false;
  const next = mergeStep(row.checkoutSteps as Steps | null, step, clean(detail, 200), now);
  if (!next) return false;
  await db.$executeRaw`UPDATE "SiteTopup" SET "checkoutSteps" = ${JSON.stringify(next)}::jsonb WHERE id = ${topupId} AND "customerId" = ${customerId} AND status = 'PENDING'`;
  return true;
}
