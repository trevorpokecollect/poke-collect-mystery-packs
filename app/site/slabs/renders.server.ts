// Slab turntable videos (Dec 2026). Card Broker queues a graded slab with its front and back photos; the render
// worker on Trevor's PC claims jobs, renders Cardbit's own 360° turntable in Blender and uploads the video and a
// poster. Nothing here depends on the PC being on: jobs simply wait in the queue and pages show the front photo
// until a video exists. Public files are served from /media/slab/<id>/v<version>/<file> (see media route).
import { Prisma, type PrismaClient } from "@prisma/client";
import { eraOf } from "../core/restock.server";
import { shelfLabel } from "../core/stock.server";
import { trimStillCached, webpStillCached } from "./trim.server";

export class SlabRenderError extends Error {}

export const GRADERS = ["PSA", "CGC", "BGS", "SGC", "TAG", "ACE", "OTHER"] as const;
export const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 40 * 1024 * 1024;
export const MAX_POSTER_BYTES = 4 * 1024 * 1024;
/** A RENDERING job whose worker hasn't checked in for this long goes back to the queue (PC turned off mid-render). */
export const STALE_MS = 10 * 60 * 1000;
export const MAX_ATTEMPTS = 4;
/** The worker counts as online when it polled within this window. */
export const ONLINE_MS = 3 * 60 * 1000;

type Db = PrismaClient;

export function normGrader(v: unknown) {
  const g = String(v ?? "").trim().toUpperCase();
  if (!(GRADERS as readonly string[]).includes(g)) throw new SlabRenderError(`Pick a grader (${GRADERS.join(", ")}).`);
  return g;
}

export function normCert(v: unknown) {
  const c = String(v ?? "").trim().replace(/\s+/g, "");
  if (!/^[A-Za-z0-9-]{3,40}$/.test(c)) throw new SlabRenderError("Enter the cert number (letters, digits or dashes).");
  return c;
}

/** Image type from the file's first bytes (never trust a filename or a claimed type). */
export function sniffImage(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 12 && String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP") return "image/webp";
  return null;
}

/** MP4 check: an ISO-BMFF file starts with a box whose type is "ftyp". */
export function isMp4(b: Uint8Array) {
  return b.length > 12 && String.fromCharCode(...b.subarray(4, 8)) === "ftyp";
}

function photoFromBase64(v: unknown, side: string) {
  if (typeof v !== "string" || !v) throw new SlabRenderError(`The ${side} photo is missing.`);
  const raw = v.replace(/^data:[^,]*,/, "");
  if (raw.length > Math.ceil((MAX_PHOTO_BYTES * 4) / 3) + 8) throw new SlabRenderError(`The ${side} photo is over 12 MB.`);
  const data = Buffer.from(raw, "base64");
  const type = sniffImage(data);
  if (!type) throw new SlabRenderError(`The ${side} photo must be a JPEG, PNG or WebP.`);
  return { data, type };
}

const SUMMARY = {
  id: true, grader: true, cert: true, title: true, status: true, attempts: true, claimedBy: true, claimedAt: true,
  heartbeatAt: true, error: true, videoSize: true, renderMs: true, version: true, requestedBy: true, createdAt: true,
  updatedAt: true, doneAt: true,
} as const;

type SummaryRow = { id: string; status: string; version: number; videoSize: number | null } & Record<string, unknown>;

export function mediaUrls(r: { id: string; version: number; videoSize: number | null; posterBackSize?: number | null; webmSize?: number | null; alphaSize?: number | null; liteSize?: number | null }) {
  const base = `/media/slab/${r.id}/v${r.version}`;
  return {
    photo: `${base}/front.jpg`, back: `${base}/back.jpg`, poster: r.videoSize ? `${base}/poster.jpg` : null,
    posterBack: r.videoSize && r.posterBackSize ? `${base}/poster-back.jpg` : null, video: r.videoSize ? `${base}/turntable.mp4` : null,
    webm: r.videoSize && r.webmSize ? `${base}/turntable.webm` : null,
    // stacked-alpha MP4 (colour top half, alpha bottom half), drawn transparent through WebGL in every browser
    alpha: r.videoSize && r.alphaSize ? `${base}/turntable-alpha.mp4` : null,
    // the same video at about a quarter of the file size, for phones (Dec 21 2026)
    lite: r.videoSize && r.alphaSize && r.liteSize ? `${base}/turntable-lite.mp4` : null,
    // tight stills: the slab cropped to its own outline, for cards, Card Details and the reveal print (Dec 8 2026)
    still: r.videoSize ? `${base}/still.png` : null,
    stillBack: r.videoSize && r.posterBackSize ? `${base}/still-back.png` : null,
  };
}

/** WebM (EBML header 1A 45 DF A3). */
export function isWebm(b: Uint8Array) {
  return b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
}

const withUrls = (r: SummaryRow) => ({ ...r, ...mediaUrls(r) });

/** Queue (or re-queue with new photos) one slab. The current video, if any, stays live until the new one lands. */
export async function queueRender(db: Db, input: Record<string, unknown>, actor: string | null) {
  const grader = normGrader(input.grader);
  const cert = normCert(input.cert);
  const title = String(input.title ?? "").trim().slice(0, 200);
  const front = photoFromBase64(input.front, "front");
  const back = photoFromBase64(input.back, "back");
  const photos = { front: front.data, frontType: front.type, back: back.data, backType: back.type };
  const row = await db.siteSlabRender.upsert({
    where: { grader_cert: { grader, cert } },
    create: { grader, cert, title, ...photos, requestedBy: actor },
    update: {
      ...(title ? { title } : {}), ...photos, status: "QUEUED", attempts: 0, error: null, claimedBy: null, claimedAt: null,
      heartbeatAt: null, requestedBy: actor, version: { increment: 1 },
    },
    select: SUMMARY,
  });
  return withUrls(row as SummaryRow);
}

/** Render again with the photos already on file (e.g. after a scene update or a failure). */
export async function requeueRender(db: Db, id: unknown, actor: string | null) {
  const r = await db.siteSlabRender.updateMany({
    where: { id: String(id ?? ""), status: { not: "RENDERING" } },
    data: { status: "QUEUED", attempts: 0, error: null, claimedBy: null, claimedAt: null, heartbeatAt: null, requestedBy: actor },
  });
  if (!r.count) throw new SlabRenderError("That slab is rendering right now or no longer exists.");
  return { ok: true };
}

export async function removeRender(db: Db, id: unknown) {
  const r = await db.siteSlabRender.deleteMany({ where: { id: String(id ?? "") } });
  return { removed: r.count };
}

export async function workerStatus(db: Db, now = new Date()) {
  const workers = await db.siteRenderWorker.findMany({ orderBy: { lastSeen: "desc" }, take: 5 });
  return workers.map((w) => ({ id: w.id, lastSeen: w.lastSeen, online: now.getTime() - w.lastSeen.getTime() < ONLINE_MS, info: w.info }));
}

/**
 * Render state for listed slabs (Trevor, Dec 9 2026: "an indicator as to whether or not the render is done" under the
 * listed slabs in Card Broker). certs: [{ grader, cert }] (at most 200). state: done | rendering | queued (a newer
 * render may be on its way while the done video keeps showing: redo true) | failed | none (not queued yet; listed slabs
 * are queued within a few minutes).
 */
export async function renderStatuses(db: Db, certs: unknown) {
  const list = (Array.isArray(certs) ? certs : []).slice(0, 200).flatMap((c) => {
    const o = c && typeof c === "object" ? (c as Record<string, unknown>) : {};
    const grader = String(o.grader ?? "").trim().toUpperCase(), cert = String(o.cert ?? "").trim().replace(/\s+/g, "");
    return grader && cert ? [{ grader, cert }] : [];
  });
  if (!list.length) return { statuses: [] };
  const rows = await db.siteSlabRender.findMany({
    where: { OR: list.map((c) => ({ grader: c.grader, cert: c.cert })) },
    select: { grader: true, cert: true, status: true, videoSize: true, doneAt: true, error: true, checkOk: true, checkIssues: true, approvedAt: true, version: true, id: true },
  });
  const by = new Map(rows.map((r) => [slabKey(r.grader, r.cert), r]));
  return {
    statuses: list.map((c) => {
      const r = by.get(slabKey(c.grader, c.cert));
      if (!r) return { ...c, state: "none", redo: false, doneAt: null, error: null, issues: null, still: null };
      const held = r.status === "DONE" && r.checkOk === false && !r.approvedAt;
      const state = held ? "check" : r.status === "DONE" ? "done" : r.status === "RENDERING" ? "rendering" : r.status === "FAILED" ? "failed" : "queued";
      // "check": the render's automatic check found issues; the slab stays out of packs until Approve or Redo
      return {
        ...c, state, redo: r.status !== "DONE" && !!r.videoSize, doneAt: r.doneAt?.toISOString() ?? null, error: state === "failed" ? r.error ?? null : null,
        issues: held && Array.isArray(r.checkIssues) ? (r.checkIssues as string[]) : null,
        still: r.videoSize ? `/media/slab/${r.id}/v${r.version}/still.png` : null,
      };
    }),
  };
}

/** Staff Approve (render check): the slab may enter packs with this render. Redo: render it again (new check). */
/** Slabs whose render the automatic check rejected and whose listing is still up (Card Broker "Remove These Slabs"
 *  alert in Inventory, Trevor Dec 9 2026). Copies sold, vaulted or shipped aren't listed: they can't be removed. */
export async function rejectedSlabs(db: Db) {
  const rows = await db.siteSlabRender.findMany({
    where: { status: "DONE", checkOk: false, approvedAt: null },
    select: { id: true, grader: true, cert: true, title: true, version: true, videoSize: true, checkIssues: true, doneAt: true },
    orderBy: { doneAt: "desc" },
    take: 200,
  });
  if (!rows.length) return { slabs: [] };
  const copies = await db.siteCopy.findMany({
    where: { kind: "slab", status: { in: ["DRAFT", "FOR_SALE", "POOLED"] }, ownerId: null, grader: { not: null }, certNumber: { not: null },
      OR: rows.map((r) => ({ grader: { equals: r.grader, mode: "insensitive" as const }, certNumber: r.cert })) },
    select: { id: true, grader: true, certNumber: true, status: true, title: true, retailBits: true, slot: true, pocket: true, kind: true },
  });
  const by = new Map<string, typeof copies>();
  for (const c of copies) {
    const k = slabKey(c.grader, c.certNumber);
    by.set(k, [...(by.get(k) ?? []), c]);
  }
  return {
    slabs: rows.flatMap((r) => {
      const list = by.get(slabKey(r.grader, r.cert)) ?? [];
      if (!list.length) return [];
      return [{
        grader: r.grader, cert: r.cert, title: list[0].title || r.title, rejectedAt: r.doneAt?.toISOString() ?? null,
        issues: Array.isArray(r.checkIssues) ? (r.checkIssues as string[]) : [],
        still: r.videoSize ? `/media/slab/${r.id}/v${r.version}/still.png` : null,
        // Where the slab sits, so staff can pull it from the shelf (Trevor 2026-12-10).
        copies: list.map((c) => ({ id: c.id, status: c.status, priceBits: c.retailBits, location: shelfLabel(c.slot, c.pocket, c.kind) })),
      }];
    }),
  };
}

export async function reviewRender(db: Db, input: Record<string, unknown>, actor: string | null) {
  const grader = String(input.grader ?? "").trim().toUpperCase(), cert = String(input.cert ?? "").trim().replace(/\s+/g, "");
  const action = input.action === "approve" ? "approve" : input.action === "redo" ? "redo" : null;
  if (!grader || !cert || !action) throw new SlabRenderError("Choose a slab and Approve or Redo.");
  const r = await db.siteSlabRender.findUnique({ where: { grader_cert: { grader, cert } }, select: { id: true, status: true } });
  if (!r) throw new SlabRenderError("No render for that slab yet.");
  if (action === "approve") {
    if (r.status !== "DONE") throw new SlabRenderError("That render isn't finished yet.");
    await db.siteSlabRender.update({ where: { id: r.id }, data: { approvedAt: new Date(), approvedBy: actor?.slice(0, 200) ?? null } });
    return { ok: true, state: "done" };
  }
  await requeueRender(db, r.id, actor);
  return { ok: true, state: "queued" };
}

export async function listRenders(db: Db, input: Record<string, unknown> = {}) {
  const status = typeof input.status === "string" && ["QUEUED", "RENDERING", "DONE", "FAILED"].includes(input.status) ? input.status : undefined;
  const q = typeof input.q === "string" ? input.q.trim().slice(0, 60) : "";
  const rows = await db.siteSlabRender.findMany({
    where: { ...(status ? { status } : {}), ...(q ? { OR: [{ cert: { contains: q } }, { title: { contains: q, mode: "insensitive" } }] } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: SUMMARY,
  });
  const counts = await db.siteSlabRender.groupBy({ by: ["status"], _count: { _all: true } });
  return {
    renders: rows.map((r) => withUrls(r as SummaryRow)),
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
    workers: await workerStatus(db),
  };
}

/** Public lookup for site pages: the video when ready, otherwise the front photo. */
export async function slabMedia(db: Db, grader: string, cert: string) {
  const r = await db.siteSlabRender.findUnique({ where: { grader_cert: { grader, cert } }, select: { id: true, version: true, videoSize: true } });
  return r ? mediaUrls(r) : null;
}

/** Key for a slab's render: grader + cert, normalized the same way the queue stores them. */
export const slabKey = (grader: string | null | undefined, cert: string | null | undefined) =>
  `${String(grader ?? "").trim().toUpperCase()}|${String(cert ?? "").trim().replace(/\s+/g, "")}`;

/**
 * 360° turntable videos for many slabs at once (Slab Pack reveal, Dec 8 2026): only slabs whose video has landed.
 * Keyed by slabKey(grader, cert). Slabs without a finished render are simply missing, so the reveal falls back to the
 * live 3D spin from the slab's photos.
 */
/** The square still under the turntable as WebP: ~60 KB instead of a ~650 KB PNG. */
export const webpPoster = (u: string | null) => u?.replace(/\/poster\.jpg$/, "/poster.webp") ?? null;

export type SlabSpin = { video: string; webm: string | null; alpha: string | null; lite: string | null; poster: string | null };

export async function slabSpins(db: Db, slabs: readonly { grader: string | null; certNumber: string | null }[]) {
  const out = new Map<string, SlabSpin>();
  const want = slabs.filter((s) => s.grader && s.certNumber);
  if (!want.length) return out;
  const rows = await db.siteSlabRender.findMany({
    where: { OR: want.map((s) => ({ grader: String(s.grader).trim().toUpperCase(), cert: String(s.certNumber).trim().replace(/\s+/g, "") })), videoSize: { not: null },
      // a flagged render waits for staff before anyone sees it spin
      AND: [{ OR: [{ checkOk: null }, { checkOk: true }, { approvedAt: { not: null } }] }] },
    select: { id: true, grader: true, cert: true, version: true, videoSize: true, webmSize: true, alphaSize: true, liteSize: true },
  });
  for (const r of rows) {
    const u = mediaUrls(r);
    if (u.video) out.set(slabKey(r.grader, r.cert), { video: u.video, webm: u.webm, alpha: u.alpha, lite: u.lite, poster: webpPoster(u.poster) });
  }
  return out;
}

// ---- worker side -----------------------------------------------------------------------------------------------

export function normWorker(v: unknown) {
  const w = String(v ?? "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(w)) throw new SlabRenderError("Bad worker name.");
  return w;
}

async function seen(db: Db, worker: string, info?: unknown) {
  const data = { lastSeen: new Date(), ...(info && typeof info === "object" ? { info: JSON.parse(JSON.stringify(info).slice(0, 2000) || "{}") } : {}) };
  await db.siteRenderWorker.upsert({ where: { id: worker }, create: { id: worker, ...data }, update: data });
}

/**
 * Claim the oldest waiting job. A RENDERING job whose worker went quiet for STALE_MS is taken back, so a PC that
 * shut down mid-render never strands a slab. SKIP LOCKED keeps two workers from taking the same job.
 */
export async function claimJob(db: Db, workerIn: unknown, info?: unknown, now = new Date()) {
  const worker = normWorker(workerIn);
  await seen(db, worker, info);
  const stale = new Date(now.getTime() - STALE_MS);
  const rows = await db.$queryRaw<{ id: string }[]>`
    UPDATE "SiteSlabRender" SET "status" = 'RENDERING', "claimedBy" = ${worker}, "claimedAt" = ${now}, "heartbeatAt" = ${now},
      "attempts" = "attempts" + 1, "updatedAt" = ${now}
    WHERE "id" = (
      SELECT "id" FROM "SiteSlabRender"
      WHERE ("status" = 'QUEUED' OR ("status" = 'RENDERING' AND "heartbeatAt" < ${stale})) AND "attempts" < ${MAX_ATTEMPTS}
      ORDER BY "createdAt" ASC LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    RETURNING "id"`;
  // jobs that ran out of attempts while stale become FAILED so staff see them
  await db.siteSlabRender.updateMany({
    where: { status: "RENDERING", heartbeatAt: { lt: stale }, attempts: { gte: MAX_ATTEMPTS } },
    data: { status: "FAILED", error: "The render worker stopped responding several times." },
  });
  if (!rows.length) return { job: null };
  const r = await db.siteSlabRender.findUniqueOrThrow({ where: { id: rows[0].id }, select: { id: true, grader: true, cert: true, title: true, version: true, attempts: true, backKind: true } });
  return { job: r };
}

async function ownJob(db: Db, id: unknown, worker: string) {
  const r = await db.siteSlabRender.findUnique({ where: { id: String(id ?? "") }, select: { id: true, status: true, claimedBy: true, videoSize: true } });
  if (!r || r.status !== "RENDERING" || r.claimedBy !== worker) throw new SlabRenderError("This job is no longer yours (it was re-queued or removed).");
  return r;
}

export async function heartbeat(db: Db, id: unknown, workerIn: unknown) {
  const worker = normWorker(workerIn);
  await seen(db, worker);
  const r = await db.siteSlabRender.updateMany({ where: { id: String(id ?? ""), status: "RENDERING", claimedBy: worker }, data: { heartbeatAt: new Date() } });
  return { ok: r.count > 0 };
}

export async function jobPhoto(db: Db, id: unknown, side: unknown, workerIn: unknown) {
  const worker = normWorker(workerIn);
  await ownJob(db, id, worker);
  const r = await db.siteSlabRender.findUniqueOrThrow({ where: { id: String(id) }, select: side === "back" ? { back: true, backType: true } : { front: true, frontType: true } });
  const rec = r as { front?: Uint8Array; frontType?: string; back?: Uint8Array; backType?: string };
  return side === "back" ? { data: rec.back!, type: rec.backType! } : { data: rec.front!, type: rec.frontType! };
}

/** The worker's render check (quality.json): {ok, issues: string[]} → what's stored. Unreadable = not checked. Pure. */
export function readCheck(raw: unknown): { checkOk: boolean | null; checkIssues: string[] | null } {
  let q: unknown = raw;
  if (typeof raw === "string") {
    if (raw.length > 20_000) return { checkOk: null, checkIssues: null };
    try { q = JSON.parse(raw); } catch { return { checkOk: null, checkIssues: null }; }
  }
  if (!q || typeof q !== "object" || !Array.isArray((q as { issues?: unknown }).issues)) return { checkOk: null, checkIssues: null };
  const issues = ((q as { issues: unknown[] }).issues).filter((x): x is string => typeof x === "string").slice(0, 6).map((x) => x.slice(0, 160));
  return { checkOk: issues.length === 0, checkIssues: issues };
}

function checkData(raw: unknown) {
  const c = readCheck(raw);
  return { checkOk: c.checkOk, checkIssues: c.checkIssues ?? Prisma.DbNull };
}

export async function completeJob(db: Db, id: unknown, workerIn: unknown, files: { video: Uint8Array; poster: Uint8Array; back?: Uint8Array | null; webm?: Uint8Array | null; alpha?: Uint8Array | null; renderMs?: unknown; quality?: unknown }) {
  const worker = normWorker(workerIn);
  const job = await ownJob(db, id, worker);
  if (!isMp4(files.video) || files.video.length > MAX_VIDEO_BYTES) throw new SlabRenderError("The video isn't a valid MP4 under 40 MB.");
  if (!sniffImage(files.poster) || files.poster.length > MAX_POSTER_BYTES) throw new SlabRenderError("The poster isn't a JPEG, PNG or WebP under 4 MB.");
  const webm = files.webm && files.webm.length ? files.webm : null;
  if (webm && (!isWebm(webm) || webm.length > MAX_VIDEO_BYTES)) throw new SlabRenderError("The WebM isn't valid or is over 40 MB.");
  const alpha = files.alpha && files.alpha.length ? files.alpha : null;
  if (alpha && (!isMp4(alpha) || alpha.length > MAX_VIDEO_BYTES)) throw new SlabRenderError("The alpha video isn't a valid MP4 under 40 MB.");
  const back = files.back && files.back.length ? files.back : null;
  if (back && (!sniffImage(back) || back.length > MAX_POSTER_BYTES)) throw new SlabRenderError("The back still isn't a JPEG, PNG or WebP under 4 MB.");
  const renderMs = Number.isFinite(Number(files.renderMs)) ? Math.max(0, Math.min(2_000_000_000, Math.round(Number(files.renderMs)))) : null;
  const r = await db.siteSlabRender.updateMany({
    where: { id: job.id, status: "RENDERING", claimedBy: worker },
    data: {
      status: "DONE", video: Buffer.from(files.video), poster: Buffer.from(files.poster), videoSize: files.video.length, renderMs,
      posterBack: back ? Buffer.from(back) : null, posterBackSize: back ? back.length : null,
      videoWebm: webm ? Buffer.from(webm) : null, webmSize: webm ? webm.length : null,
      videoAlpha: alpha ? Buffer.from(alpha) : null, alphaSize: alpha ? alpha.length : null,
      videoLite: null, liteSize: null, // made again from the new video (lite.server.ts)
      error: null, doneAt: new Date(), heartbeatAt: new Date(),
      // each new render is checked afresh: an approval was for the render staff looked at
      ...checkData(files.quality), approvedAt: null, approvedBy: null,
      // a fresh version whenever a video replaces an earlier one, so cached URLs never show the old render
      ...(job.videoSize ? { version: { increment: 1 } } : {}),
    },
  });
  if (!r.count) throw new SlabRenderError("This job is no longer yours (it was re-queued or removed).");
  await seen(db, worker);
  return { ok: true };
}

export async function failJob(db: Db, id: unknown, workerIn: unknown, error: unknown) {
  const worker = normWorker(workerIn);
  const job = await ownJob(db, id, worker);
  const msg = String(error ?? "Render failed.").slice(0, 1000);
  const row = await db.siteSlabRender.findUniqueOrThrow({ where: { id: job.id }, select: { attempts: true } });
  await db.siteSlabRender.updateMany({
    where: { id: job.id, status: "RENDERING", claimedBy: worker },
    data: row.attempts >= MAX_ATTEMPTS ? { status: "FAILED", error: msg } : { status: "QUEUED", error: msg, claimedBy: null, claimedAt: null, heartbeatAt: null },
  });
  await seen(db, worker);
  return { ok: true };
}

// ---- public files ----------------------------------------------------------------------------------------------

export const FILES = {
  "turntable.mp4": { column: "video", type: "video/mp4" },
  "poster.jpg": { column: "poster", type: null }, // JPEG, or PNG/WebP with transparency: type from the bytes
  "poster-back.jpg": { column: "posterBack", type: null },
  "turntable.webm": { column: "videoWebm", type: "video/webm" },
  "turntable-alpha.mp4": { column: "videoAlpha", type: "video/mp4" },
  "turntable-lite.mp4": { column: "videoLite", type: "video/mp4" },
  "poster.webp": { column: "poster", type: null, webp: true }, // whole square, so it lines up with the video
  "front.jpg": { column: "front", type: null },
  "back.jpg": { column: "back", type: null },
  "still.png": { column: "poster", type: null, trim: true },
  "still-back.png": { column: "posterBack", type: null, trim: true },
  // Dec 14 2026: the same tight stills as WebP (~5x smaller); product tiles and reveals use these.
  "still.webp": { column: "poster", type: null, trim: true, webp: true },
  "still-back.webp": { column: "posterBack", type: null, trim: true, webp: true },
  // Dec 24 2026: the front still 220 px wide (~2.6x smaller again) for small tiles; pages offer it next to still.webp in srcset.
  "still-220.webp": { column: "poster", type: null, trim: true, webp: true, width: 220 },
} as const;

export async function mediaFile(db: Db, id: string, file: keyof typeof FILES) {
  const spec = FILES[file];
  const sel = { version: true, frontType: true, backType: true, [spec.column]: true } as const;
  const r = (await db.siteSlabRender.findUnique({ where: { id }, select: sel })) as
    | ({ version: number; frontType: string; backType: string } & Record<string, Uint8Array | null>)
    | null;
  if (!r) return null;
  const raw = r[spec.column] as Uint8Array | null;
  if (!raw) return { version: r.version, data: null, type: "" };
  let data = "trim" in spec && spec.trim ? trimStillCached(`${id}/${r.version}/${file.replace(/(-\d+)?\.webp$/, ".png")}`, raw) : raw;
  if ("webp" in spec && spec.webp) {
    const w = await webpStillCached(`${id}/${r.version}/${file}`, data, "width" in spec ? spec.width : undefined);
    if (w) return { version: r.version, data: w, type: "image/webp" };
  }
  const type = spec.type ?? (spec.column === "front" ? r.frontType : spec.column === "back" ? r.backType : sniffImage(data) ?? "image/jpeg");
  return { version: r.version, data, type };
}

/** One `bytes=a-b` range (Safari needs ranges to play MP4). Returns null for a missing/unsupported header. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number;
  let end: number;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0) return "invalid";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return "invalid";
  return { start, end };
}

// ---------- Automatic renders for listed slabs (Trevor, Dec 8 2026) ----------
// "Like how we did on Poke-Collect": every slab listed on cardbit.com is queued for its 360° turntable with its own
// front and back photos (the grader's scans from Look Up), and a slab waits out of packs until its video is done
// (SiteCopy.videoReadyAt; see ruleBreak in core/restock.server.ts). Every 2 minutes, one copy at a time.

const PHOTO_HOSTS_OK = (u: string) => /^https:\/\//i.test(u);

async function fetchPhoto(url: string, fetcher: typeof fetch) {
  if (!PHOTO_HOSTS_OK(url)) return null;
  const r = await fetcher(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!r?.ok) return null;
  const data = Buffer.from(await r.arrayBuffer());
  if (data.length > MAX_PHOTO_BYTES) return null;
  const type = sniffImage(data);
  return type ? { data, type } : null;
}

/**
 * Queues listed slabs that have no render yet, and marks slab copies whose video is done as ready for packs.
 * A slab without a back photo uses its front for both sides (the worker shows the card back from the scan).
 */
// Bumped with each worker output change so finished renders go round once more: "auto:alpha" = stacked-alpha MP4,
// soft lighting and the aligned card back (Dec 8 2026; earlier "auto:float", "auto:back-still").
const BACK_STILL = "auto:alpha";
// "Clear" look (Trevor, Dec 9 2026: the card looked ON the slab, not IN it): clear front plastic, sliding sheen and a
// recess shadow round the card. Renders finished before the PC worker switched to it go round once more.
// "Vivid" look + automatic render check (Trevor, Dec 9 2026: "The slabs look pretty dull"; Modal switched 01:18:54Z
// Dec 10 UTC): every render finished before that goes round once more and is checked.
const LOOK = "auto:vivid";
const LOOK_SINCE = new Date("2026-12-10T01:19:00Z");
// Fixed render check (Trevor, Dec 9 2026 ~9:15 PM CT, "Fix check + restore the 6"; Modal 2026-12-09i live 03:29:29Z
// Dec 10): renders the old check rejected go round once more, so false alarms (tight CGC photos, slightly soft photos)
// pass and enter packs again; real problems are rejected again.
const RECHECK = "auto:recheck";
const RECHECK_SINCE = new Date("2026-12-10T03:30:00Z");
// Card-back check fix (Trevor, Dec 14 2026 "Deploy fix and re-render the 4"; Modal render_slab a8e4919 live 22:44:11Z):
// blue card fronts were wrongly called card backs, and swapped front/back photos are now swapped back by the worker.
// Renders held for "Front photo shows the back of the card" before then go round once more.
const BACKCHECK = "auto:backcheck";
const BACKCHECK_SINCE = new Date("2026-12-14T22:45:00Z");
const BACKCHECK_ISSUE = "Front photo shows the back of the card";

export async function syncSlabRenders(db: Db, opts: { fetcher?: typeof fetch; limit?: number } = {}) {
  const fetcher = opts.fetcher ?? fetch;
  const slabs = await db.siteCopy.findMany({
    where: { kind: "slab", status: { notIn: ["REMOVED", "SHIPPED"] }, grader: { not: null }, certNumber: { not: null } },
    select: { id: true, grader: true, certNumber: true, title: true, photos: true, videoReadyAt: true, renderFront: true, renderBack: true, renderVideo: true, renderWebm: true, renderAlpha: true, language: true, era: true, setName: true },
  });
  if (!slabs.length) return { queued: 0, ready: 0, skipped: 0 };
  const renders = await db.siteSlabRender.findMany({
    where: { OR: slabs.map((s) => ({ grader: String(s.grader).trim().toUpperCase(), cert: String(s.certNumber).trim().replace(/\s+/g, "") })) },
    select: { id: true, grader: true, cert: true, version: true, status: true, videoSize: true, posterBackSize: true, webmSize: true, alphaSize: true, requestedBy: true, doneAt: true, checkOk: true, approvedAt: true, checkIssues: true },
  });
  // Renders finished before the worker made the free-floating version (transparent stills + WebM, back still) go round
  // once more for it; the old video keeps showing meanwhile.
  const backless = renders.filter((r) => r.status === "DONE" && r.videoSize && (!r.posterBackSize || !r.alphaSize) && r.requestedBy !== BACK_STILL && r.requestedBy !== LOOK);
  const oldLook = renders.filter((r) => r.status === "DONE" && r.videoSize && !backless.includes(r) && r.requestedBy !== LOOK && (!r.doneAt || r.doneAt < LOOK_SINCE));
  if (backless.length || oldLook.length) {
    await db.siteSlabRender.updateMany({
      where: { id: { in: [...backless, ...oldLook].map((r) => r.id) }, status: "DONE" },
      data: { status: "QUEUED", attempts: 0, claimedBy: null, claimedAt: null, heartbeatAt: null, requestedBy: LOOK },
    });
  }
  const recheck = renders.filter((r) => r.status === "DONE" && r.checkOk === false && !r.approvedAt && r.requestedBy !== RECHECK && (!r.doneAt || r.doneAt < RECHECK_SINCE) && !backless.includes(r) && !oldLook.includes(r));
  if (recheck.length) {
    await db.siteSlabRender.updateMany({
      where: { id: { in: recheck.map((r) => r.id) }, status: "DONE" },
      data: { status: "QUEUED", attempts: 0, claimedBy: null, claimedAt: null, heartbeatAt: null, requestedBy: RECHECK },
    });
  }
  const backcheck = renders.filter((r) => r.status === "DONE" && r.checkOk === false && !r.approvedAt && r.requestedBy !== BACKCHECK && (!r.doneAt || r.doneAt < BACKCHECK_SINCE)
    && Array.isArray(r.checkIssues) && r.checkIssues.includes(BACKCHECK_ISSUE) && !recheck.includes(r) && !backless.includes(r) && !oldLook.includes(r));
  if (backcheck.length) {
    await db.siteSlabRender.updateMany({
      where: { id: { in: backcheck.map((r) => r.id) }, status: "DONE" },
      data: { status: "QUEUED", attempts: 0, claimedBy: null, claimedAt: null, heartbeatAt: null, requestedBy: BACKCHECK },
    });
  }
  const byKey = new Map(renders.map((r) => [slabKey(r.grader, r.cert), r]));
  let queued = 0, skipped = 0;
  const readyIds: string[] = [];
  const rejectedIds: string[] = [];
  const seen = new Set<string>();
  for (const s of slabs) {
    const k = slabKey(s.grader!, s.certNumber!);
    const r = byKey.get(k);
    if (r?.videoSize) {
      // a render whose check found issues waits for staff (Approve / Redo) before the slab can enter packs
      const held = r.checkOk === false && !r.approvedAt;
      if (!s.videoReadyAt && !held) readyIds.push(s.id);
      // Rejected render (Trevor Dec 9 2026: "these never need to make it to a pool"): the slab stops counting as
      // ready, and a copy already in a pool comes back out to Drafts so staff can remove the listing.
      if (held) rejectedIds.push(s.id);
      // a flagged render is never shown: the copy falls back to its photos until staff Approve (or the Redo lands)
      const u = held ? { still: null, stillBack: null, video: null, webm: null, alpha: null } : mediaUrls(r);
      // renderFront/renderBack are the tight stills (the slab cropped to its outline); the square poster stays the video's
      if (s.renderFront !== u.still || s.renderBack !== u.stillBack || s.renderVideo !== u.video || s.renderWebm !== u.webm || s.renderAlpha !== u.alpha) {
        await db.siteCopy.update({ where: { id: s.id }, data: { renderFront: u.still, renderBack: u.stillBack, renderVideo: u.video, renderWebm: u.webm, renderAlpha: u.alpha } });
      }
      continue;
    }
    if (r || seen.has(k) || queued >= (opts.limit ?? 10)) continue;
    seen.add(k);
    const urls = (Array.isArray(s.photos) ? s.photos : []).filter((u): u is string => typeof u === "string");
    const front = urls[0] ? await fetchPhoto(urls[0], fetcher) : null;
    if (!front) { skipped++; continue; }
    const backPhoto = urls[1] ? await fetchPhoto(urls[1], fetcher) : null;
    const back = backPhoto ?? front;
    // No back photo: the worker uses the standard card back (English, or Japanese modern / vintage).
    const backKind = backPhoto ? null : s.language.toLowerCase() === "japanese" ? (eraOf(s) === "Vintage" ? "ja-old" : "ja-modern") : "en";
    try {
      const grader = normGrader(s.grader), cert = normCert(s.certNumber);
      await db.siteSlabRender.upsert({
        where: { grader_cert: { grader, cert } },
        create: { grader, cert, title: s.title.slice(0, 200), front: front.data, frontType: front.type, back: back.data, backType: back.type, backKind, requestedBy: "auto:listed" },
        update: {},
      });
      queued++;
    } catch {
      skipped++;
    }
  }
  if (readyIds.length) await db.siteCopy.updateMany({ where: { id: { in: readyIds } }, data: { videoReadyAt: new Date() } });
  let pulled = 0;
  if (rejectedIds.length) {
    await db.siteCopy.updateMany({ where: { id: { in: rejectedIds }, videoReadyAt: { not: null } }, data: { videoReadyAt: null } });
    // staged for a restock but not yet published: unstage
    await db.siteCopy.updateMany({ where: { id: { in: rejectedIds }, status: { in: ["DRAFT", "FOR_SALE"] }, restockId: { not: null } }, data: { restockId: null } });
    const pooled = await db.siteCopy.findMany({ where: { id: { in: rejectedIds }, status: "POOLED", packId: { not: null }, ownerId: null, orderId: null }, select: { id: true } });
    if (pooled.length) {
      const { fixPooledCopy } = await import("../core/stock-desk.server");
      for (const c of pooled) {
        const ok = await fixPooledCopy(db, "auto:render-check", { copyId: c.id, action: "pull", reason: "Slab render rejected by the automatic check" }).then(() => true, () => false);
        if (ok) pulled++;
      }
    }
  }
  return { queued, ready: readyIds.length, skipped, ...(rejectedIds.length ? { rejected: rejectedIds.length, pulled } : {}) };
}

let renderTimer: ReturnType<typeof setInterval> | null = null;
let renderRunning = false;
let liteRunning = false;
/** Light phone copies of finished turntables, a few per run (SITE_SLAB_LITE_MAKE=off stops it). */
async function liteTick(db: Db) {
  if (liteRunning || process.env.SITE_SLAB_LITE_MAKE === "off") return;
  liteRunning = true;
  try {
    const { onceAcrossCopies } = await import("../core/lease.server");
    const { makeLites } = await import("./lite.server");
    const r = await onceAcrossCopies(db, "slab-lite", 110_000, () => makeLites(db));
    if (r && (r.made || r.failed || r.noEncoder)) console.log(`[slab-lite] made ${r.made}, failed ${r.failed}${r.noEncoder ? ", ffmpeg missing" : ""}`);
  } catch (e) {
    console.error("[slab-lite] run failed", (e as Error).message);
  } finally {
    liteRunning = false;
  }
}

/** Every 2 minutes in production (SITE_SLAB_AUTO_RENDER=off stops it). */
export function startSlabRenderClock(db: Db) {
  if (renderTimer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || process.env.SITE_SLAB_AUTO_RENDER === "off") return;
  const tick = async () => {
    if (renderRunning) return;
    renderRunning = true;
    try {
      const { onceAcrossCopies } = await import("../core/lease.server");
      const r = await onceAcrossCopies(db, "slab-auto-render", 110_000, () => syncSlabRenders(db));
      if (r && (r.queued || r.ready)) console.log(`[slab-renders] queued ${r.queued}, ready ${r.ready}, skipped ${r.skipped}`);
    } catch (e) {
      console.error("[slab-renders] sync failed", (e as Error).message);
    } finally {
      renderRunning = false;
    }
  };
  renderTimer = setInterval(() => { void tick(); void liteTick(db); }, 120_000);
  renderTimer.unref?.();
  setTimeout(() => void tick(), 30_000).unref?.();
}
