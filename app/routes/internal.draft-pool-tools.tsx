// DRAFT SITE ONLY (Dec 15 2026, Pixel Pack testing): read pool stock by value band and move copies between pools on the
// draft's forked database, with the same restock code (pool versions, tiers, events) staff use. 404 everywhere else:
// it needs CARDBIT_DRAFT_SITE=on, a non-live Railway environment and "Authorization: Bearer <DRAFT_TOOLS_TOKEN>" (20+ chars).
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { EventError, createEvent, endEvent } from "../site/engage/events.server";
import { applyRestock, currentPoolVersion, lockPack, retailOf } from "../site/core/restock.server";

const LIVE_ENV = "4356cf43-d584-4844-981f-dd6276eed503";
const notFound = () => new Response("Not found", { status: 404 });
function allowed(request: Request) {
  const e = process.env;
  if (e.CARDBIT_DRAFT_SITE !== "on" || e.RAILWAY_ENVIRONMENT_ID === LIVE_ENV || e.RAILWAY_ENVIRONMENT_NAME === "site" || e.RAILWAY_ENVIRONMENT_NAME === "production") return false;
  const t = (e.DRAFT_TOOLS_TOKEN || "").trim();
  return t.length >= 20 && request.headers.get("authorization") === `Bearer ${t}`;
}

/** GET ?min=&max=&packs=gold,grail  -> copies in that value band (POOLED in those packs, or FOR_SALE/DRAFT unowned). */
export async function loader({ request }: LoaderFunctionArgs) {
  if (!allowed(request)) return notFound();
  const u = new URL(request.url);
  const min = Number(u.searchParams.get("min") ?? 0), max = Number(u.searchParams.get("max") ?? 1e9);
  const packs = (u.searchParams.get("packs") ?? "").split(",").filter(Boolean);
  const rows = await db.siteCopy.findMany({
    where: { kind: { notIn: ["slab", "sealed"] }, OR: [{ status: "POOLED", packId: { in: packs } }, { status: { in: ["FOR_SALE", "DRAFT"] }, ownerId: null, restockId: null }] },
    select: { id: true, name: true, number: true, language: true, condition: true, status: true, packId: true, printingKey: true, retailBits: true, createdAt: true },
  });
  const vals = await retailOf(db, rows);
  const out = rows.map((r, i) => ({ ...r, value: vals[i] })).filter((r) => r.value != null && r.value >= min && r.value <= max).sort((a, b) => b.value! - a.value!);
  return Response.json({ count: out.length, copies: out.slice(0, 400) });
}

/** POST {packId, copyIds, note} -> moves those copies into packId's pool (out of their own pool first). */
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !allowed(request)) return notFound();
  const b = (await request.json()) as { packId?: string; copyIds?: string[]; note?: string; removeTo?: "FOR_SALE" | "DRAFT"; setActive?: boolean; op?: string; [k: string]: unknown };
  // Dec 15 2026 (Crown + Sapphire testing): {packId, setActive} switches a pack on or off on the draft only.
  if (typeof b.setActive === "boolean") {
    const r = await db.sitePack.updateMany({ where: { id: String(b.packId ?? "") }, data: { active: b.setActive } });
    return Response.json({ ok: r.count === 1, packId: b.packId, active: b.setActive });
  }
  // Draft event previews (Dec 15 2026): {op:"event-create", kind, multiplier, startsAt, endsAt, capBits?, title?} and
  // {op:"event-end", id}, the same code staff use through Card Broker, so an evening event can be tried on the draft now.
  if (b.op === "event-create" || b.op === "event-end") {
    try {
      return Response.json(b.op === "event-create" ? await createEvent(db, "draft-tools", b) : await endEvent(db, b.id));
    } catch (e) {
      if (e instanceof EventError) return Response.json({ error: e.message }, { status: 422 });
      throw e;
    }
  }
  const ids = Array.isArray(b.copyIds) ? b.copyIds.filter((x) => typeof x === "string").slice(0, 300) : [];
  const target = await db.sitePack.findUnique({ where: { id: String(b.packId ?? "") } });
  if (!target || !ids.length) return Response.json({ error: "packId and copyIds needed" }, { status: 422 });
  const note = String(b.note ?? "Draft test move").slice(0, 200);
  const result = await db.$transaction(async (tx) => {
    const copies = await tx.siteCopy.findMany({ where: { id: { in: ids } } });
    const fromIds = [...new Set(copies.filter((c) => c.status === "POOLED" && c.packId && c.packId !== target.id).map((c) => c.packId!))];
    for (const id of [...fromIds, target.id].sort()) await lockPack(tx as never, id);
    const moved: Record<string, number> = {};
    for (const fid of fromIds) {
      const from = await tx.sitePack.findUniqueOrThrow({ where: { id: fid } });
      const out = copies.filter((c) => c.packId === fid && c.status === "POOLED");
      await applyRestock(tx as never, from, { version: await currentPoolVersion(tx as never, fid) }, out, null, { actor: "draft-tools", note: `Moved to ${target.id} (draft test)`, auto: false }, "DRAFT");
      moved[fid] = out.length;
    }
    const fresh = await tx.siteCopy.findMany({ where: { id: { in: copies.filter((c) => c.packId !== target.id).map((c) => c.id) } } });
    const v = await applyRestock(tx as never, target, { version: await currentPoolVersion(tx as never, target.id) }, fresh, null, { actor: "draft-tools", note, auto: false }, b.removeTo === "FOR_SALE" ? "FOR_SALE" : "DRAFT");
    return { from: moved, version: (v as { version?: number } | null)?.version ?? null };
  }, { timeout: 60_000 });
  const now = await db.siteCopy.groupBy({ by: ["packId"], where: { status: "POOLED", packId: { in: [target.id] } }, _count: true });
  return Response.json({ ok: true, ...result, now });
}
