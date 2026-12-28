// One-sided trade check (Trevor, Dec 28 2026: "Build the one-sided trade check"). When someone has been on the good end
// of lopsided trades with many different people, the next one waits for staff instead of completing. It stops several
// accounts being used to feed cards into one.
//
// - Lopsided = the cards someone gets are at least RATIO times the cards they give.
// - It counts different people, not trades, so swapping often with the same friend never adds up.
// - Settings live in Railway, never in this public repo: SITE_TRADE_CHECK_RULE = "<ratio>|<people>|<days>".
//   SITE_TRADE_CHECK = on | staff | off (default off). "staff" holds only a staff account's own lopsided trades, from the
//   first one, so staff can see how it works on the live site before customers have it.
import type { Prisma, PrismaClient } from "@prisma/client";
import { mailerFromEnv, type Mailer } from "../../email/mailer.server";
import { staffEmails } from "../../shipping/staff.server";

type Db = PrismaClient | Prisma.TransactionClient;
export type TradeCheckRule = { ratio: number; people: number; days: number };

export function tradeCheckRule(env: NodeJS.ProcessEnv = process.env): TradeCheckRule | null {
  const m = /^(\d+(?:\.\d+)?)\|(\d+)\|(\d+)$/.exec((env.SITE_TRADE_CHECK_RULE ?? "").trim());
  if (!m) return null;
  const [ratio, people, days] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return ratio > 1 && people > 0 && days > 0 ? { ratio, people, days } : null;
}

type Sides = { fromId: string; toId: string; fromCopyIds: string[]; toCopyIds: string[] };
/** Who comes out well ahead in a trade, and who with. null = an even enough trade. */
export function aheadIn(t: Sides, ratio: number): { gains: string; from: string; gets: number; gives: number } | null {
  const [a, b] = [t.fromCopyIds.length, t.toCopyIds.length]; // from gives a and gets b
  if (b >= a * ratio) return { gains: t.fromId, from: t.toId, gets: b, gives: a };
  if (a >= b * ratio) return { gains: t.toId, from: t.fromId, gets: a, gives: b };
  return null;
}

/** Why this trade should wait for staff, or null to let it complete. Call before the cards move. */
export async function tradeCheck(db: Db, t: Sides & { id: string }, env: NodeJS.ProcessEnv = process.env, now = new Date()): Promise<string | null> {
  const mode = env.SITE_TRADE_CHECK;
  const rule = tradeCheckRule(env);
  if (!rule || (mode !== "on" && mode !== "staff")) return null;
  if (mode === "staff" && env.SITE_STAFF_PREVIEW === "off") return null; // the switch that ends every staff preview
  const win = aheadIn(t, rule.ratio);
  if (!win) return null;
  if (mode === "staff") {
    const c = await db.siteCustomer.findUnique({ where: { id: win.gains }, select: { email: true } });
    return c?.email && staffEmails(env).has(c.email.trim().toLowerCase()) ? `Staff preview: gets ${win.gets} for ${win.gives}` : null;
  }
  const recent = await db.siteTrade.findMany({
    where: { id: { not: t.id }, status: { in: ["completed", "review"] }, decidedAt: { gte: new Date(now.getTime() - rule.days * 86_400_000) }, OR: [{ fromId: win.gains }, { toId: win.gains }] },
    select: { fromId: true, toId: true, fromCopyIds: true, toCopyIds: true },
  });
  const people = new Set([win.from]);
  for (const r of recent) {
    const w = aheadIn(r, rule.ratio);
    if (w?.gains === win.gains) people.add(w.from);
  }
  return people.size > rule.people ? `One-sided trades with ${people.size} people in ${rule.days} days; this one gets ${win.gets} for ${win.gives}` : null;
}

/** Tell staff a trade is waiting (never throws, never blocks the trade). At most one email an hour per address. */
export async function alertTradeCheck(why: string, env: NodeJS.ProcessEnv = process.env, mailer: Mailer = mailerFromEnv(env), now = new Date()) {
  const to = (env.SITE_ALERT_EMAILS || env.SITE_STAFF_EMAILS || "").split(",").map((e) => e.trim()).filter(Boolean);
  const text = `A trade is waiting for a staff check.\n\n${why}\n\nApprove or decline it on the Community Desk: https://cardbit.com/staff/community#trade-check`;
  for (const addr of to)
    await mailer
      .send({ to: addr, subject: "Cardbit: a trade is waiting for you", text, html: `<p style="font:14px/1.5 system-ui,sans-serif">${text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!).replace(/\n/g, "<br>")}</p>`, idempotencyKey: `trade-check:${now.toISOString().slice(0, 13)}:${addr}`, tags: { kind: "trade_check" } })
      .catch((e) => console.error("[trade-check] alert failed", (e as Error).message));
}
