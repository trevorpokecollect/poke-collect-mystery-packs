/**
 * Automatic Mail Day Reward (Trevor, Dec 15 2026: "whenever someone sends us mail day hits please auto respond to them
 * and add their picture to the mail day section on the website"; card choice "Fully automatic").
 *
 * The support@cardbit.com Apps Script (support/email-tasks.server.ts has the auth) does the reading and the AI check:
 *   1. op "mailday_prepare": sender + photos -> the sender's delivered shipments from the last MAILDAY_DAYS days (cards,
 *      whether each was already rewarded) and each photo shrunk to a JPEG the AI can read. Read-only.
 *   2. The script asks Claude which shipment the photo shows and where the cards are in it (a box that leaves the
 *      packing slip out).
 *   3. op "mailday_render" (Dec 19): the square it would post, with any "redact" boxes (packing slip, label, personal
 *      info) pixelated + blurred, so the script can have the AI confirm nothing personal is readable. Read-only.
 *   4. op "mailday_submit": shipment + chosen photo + box (+ redact) -> this file checks everything again, makes the
 *      square bordered crop for /hits, pays MAILDAY_BITS once and stores the photo. The script then sends the reply.
 *
 * Rules the server enforces whatever the script says:
 * - Gmail confirmed the sender owns the From address (DMARC pass), and the shipment belongs to the account with that
 *   exact email. Anything else goes back to staff (the normal AI draft).
 * - The shipment is DELIVERED and was delivered in the last MAILDAY_DAYS days.
 * - One reward per shipment: the SiteMailDayHit row is unique per shipment, the ledger key is per shipment, and a
 *   shipment staff already paid by hand (Adjust Balance reason naming its tracking number or slip code) or that is on
 *   the static SHIPPED_HITS list counts as rewarded.
 * - Bonus Cardbits go in as a staff-style ADJUST entry with the same customer-facing note staff used by hand.
 */
import type { PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import sharp from "sharp";
import { adjustBalance } from "../core/admin-desk.server";
import { balanceOf } from "../core/ledger.server";
import { MAILDAY_BITS, MAILDAY_DAYS } from "./mailday";
import { mailDayAsked, mailDayAsks } from "../engage/review-invite.server";
import { SHIPPED_HITS, hitCode, shortCardName, type HitSize } from "./hits";

export const MAILDAY_ACTOR = "support-ai:mailday";
export const MAILDAY_NOTE = "Mail Day Reward: thanks for your photo!";
const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 12 * 1024 * 1024;

export class MailDayError extends Error {
  constructor(message: string, readonly status = 422) {
    super(message);
  }
}

const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const emailOf = (v: unknown) => {
  const e = str(v, 190).toLowerCase();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e) ? e : "";
};
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const sha10 = (b: Buffer) => createHash("sha256").update(b).digest("hex").slice(0, 10);

/** Slip code printed on the packing slip ("CB-" + last 8 of the shipment id, upper case). */
export const slipCode = (shipmentId: string) => "CB-" + hitCode(shipmentId).toUpperCase();

type Shipment = { id: string; deliveredAt: Date | null; trackingNumber: string | null };

/** Shipments of this customer that already got a Mail Day Reward: automatic rows, the static list, or by hand. */
export async function rewardedShipments(db: PrismaClient, customerId: string, ships: Shipment[]): Promise<Set<string>> {
  const done = new Set<string>();
  const ids = ships.map((s) => s.id);
  for (const h of SHIPPED_HITS) if (ids.includes(h.shipmentId)) done.add(h.shipmentId);
  for (const r of await db.siteMailDayHit.findMany({ where: { shipmentId: { in: ids } }, select: { shipmentId: true } })) done.add(r.shipmentId);
  const manual = await db.siteStaffAction.findMany({
    where: { customerId, action: "adjust", reason: { contains: "Mail Day", mode: "insensitive" } },
    select: { reason: true },
  });
  for (const s of ships) {
    const keys = [s.id, hitCode(s.id), s.trackingNumber].filter((k): k is string => !!k && k.length >= 8).map((k) => k.toLowerCase());
    if (manual.some((m) => keys.some((k) => (m.reason ?? "").toLowerCase().includes(k)))) done.add(s.id);
  }
  return done;
}

async function accountOf(db: PrismaClient, b: Record<string, unknown>) {
  const email = emailOf(b.fromEmail);
  if (!email) throw new MailDayError("Missing sender email.");
  if (b.senderVerified !== true) return { ok: false as const, reason: "sender_not_verified" as const };
  const c = await db.siteCustomer.findUnique({ where: { email }, select: { id: true, closedAt: true, frozenAt: true } });
  if (!c) return { ok: false as const, reason: "no_account" as const };
  if (c.closedAt || c.frozenAt) return { ok: false as const, reason: "account_not_active" as const };
  return { ok: true as const, customerId: c.id, email };
}

async function deliveredShipments(db: PrismaClient, customerId: string, now: Date) {
  const since = new Date(now.getTime() - MAILDAY_DAYS * 86_400_000);
  return db.siteShipment.findMany({
    where: { customerId, status: "DELIVERED", deliveredAt: { gte: since } },
    orderBy: { deliveredAt: "desc" },
    take: 10,
    select: { id: true, deliveredAt: true, trackingNumber: true, cardCount: true, items: { select: { title: true } } },
  });
}

/** A photo from the email, turned upright and shrunk so the AI (and the crop) can use it. Null if it can't be read. */
async function readable(b64: unknown): Promise<Buffer | null> {
  const s = typeof b64 === "string" ? b64 : "";
  if (!s || s.length > (MAX_PHOTO_BYTES * 4) / 3 + 8) return null;
  try {
    return await sharp(Buffer.from(s, "base64"), { failOn: "error", limitInputPixels: 80_000_000 })
      .rotate()
      .resize({ width: 1568, height: 1568, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    return null;
  }
}

export async function maildayPrepare(db: PrismaClient, b: Record<string, unknown>, now = new Date()) {
  const acct = await accountOf(db, b);
  if (!acct.ok) return { eligible: false, reason: acct.reason, shipments: [], photos: [] };
  const ships = await deliveredShipments(db, acct.customerId, now);
  const done = await rewardedShipments(db, acct.customerId, ships);
  const open = ships.filter((s) => !done.has(s.id));
  const list = Array.isArray(b.photos) ? b.photos.slice(0, MAX_PHOTOS) : [];
  const photos = open.length ? await Promise.all(list.map(async (p) => (await readable(p))?.toString("base64") ?? null)) : [];
  return {
    eligible: open.length > 0 && photos.some(Boolean),
    reason: !ships.length ? "no_delivered_shipment" : !open.length ? "all_rewarded" : !photos.some(Boolean) ? "no_readable_photo" : null,
    rewardBits: MAILDAY_BITS,
    /** false: the reply leaves out the review line, because they were asked in the last 90 days (Dec 28 2026). */
    askReview: await mailDayAsks(db, acct.customerId, acct.email, process.env, now),
    shipments: ships.map((s) => ({
      shipmentId: s.id,
      slipCode: slipCode(s.id),
      delivered: day(s.deliveredAt),
      cards: s.items.map((i) => shortCardName(i.title)),
      rewarded: done.has(s.id),
    })),
    photos,
  };
}

type Box = { x: number; y: number; w: number; h: number };

/** Up to 6 boxes (fractions of the photo) the AI marked as packing slip / label / personal info. */
export function redactBoxes(v: unknown): Box[] {
  if (!Array.isArray(v)) return [];
  const f = (n: unknown) => Math.min(1, Math.max(0, Number(n) || 0));
  return v
    .slice(0, 6)
    .filter((b): b is Record<string, unknown> => !!b && typeof b === "object")
    .map((b) => ({ x: f(b.x), y: f(b.y), w: f(b.w), h: f(b.h) }))
    .filter((b) => b.w > 0.005 && b.h > 0.005);
}

/**
 * Auto-blur (Trevor, Dec 19 2026 card "Pay + reply, auto-blur the slip"): each redact box, padded, is pixelated
 * to big blocks and then blurred, so names and addresses on a packing slip that touches the cards can't be read.
 */
export async function blurAreas(photo: Buffer, boxes: Box[]): Promise<Buffer> {
  if (!boxes.length) return photo;
  const meta = await sharp(photo).metadata();
  const W = meta.width ?? 0, H = meta.height ?? 0;
  if (!W || !H) throw new MailDayError("Photo can't be read.");
  const pad = 0.02;
  const layers = await Promise.all(
    boxes.map(async (b) => {
      const x0 = Math.max(0, b.x - pad), y0 = Math.max(0, b.y - pad);
      const x1 = Math.min(1, b.x + b.w + pad), y1 = Math.min(1, b.y + b.h + pad);
      const left = Math.floor(x0 * W), top = Math.floor(y0 * H);
      const width = Math.max(1, Math.min(W - left, Math.ceil((x1 - x0) * W)));
      const height = Math.max(1, Math.min(H - top, Math.ceil((y1 - y0) * H)));
      const block = Math.max(12, Math.round(Math.max(W, H) / 60));
      const tiny = await sharp(photo)
        .extract({ left, top, width, height })
        .resize(Math.max(1, Math.round(width / block)), Math.max(1, Math.round(height / block)), { fit: "fill" })
        .toBuffer();
      const input = await sharp(tiny).resize(width, height, { fit: "fill", kernel: "nearest" }).blur(block / 2).toBuffer();
      return { input, left, top };
    }),
  );
  return sharp(photo).composite(layers).jpeg({ quality: 88 }).toBuffer();
}

export type Turn = 0 | 90 | 180 | 270;
/** A clockwise turn in degrees, or null if it isn't one of 0/90/180/270. */
export const turnOf = (v: unknown): Turn | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = ((Math.round(Number(v)) % 360) + 360) % 360;
  return n === 0 || n === 90 || n === 180 || n === 270 ? n : null;
};

/** The card area of the photo (redact boxes blurred first), with a little breathing room, never past the edge. */
export async function cardCrop(photo: Buffer, box: Box, redact: Box[] = []): Promise<Buffer> {
  photo = await blurAreas(photo, redact);
  const meta = await sharp(photo).metadata();
  const W = meta.width ?? 0, H = meta.height ?? 0;
  if (!W || !H) throw new MailDayError("Photo can't be read.");
  const f = (v: unknown) => Math.min(1, Math.max(0, Number(v) || 0));
  let [x, y, w, h] = [f(box.x), f(box.y), f(box.w), f(box.h)];
  if (w < 0.08 || h < 0.08) throw new MailDayError("Card area too small.");
  const pad = 0.03;
  x = Math.max(0, x - pad); y = Math.max(0, y - pad);
  w = Math.min(1 - x, w + 2 * pad); h = Math.min(1 - y, h + 2 * pad);
  return sharp(photo)
    .extract({ left: Math.round(x * W), top: Math.round(y * H), width: Math.max(1, Math.round(w * W)), height: Math.max(1, Math.round(h * H)) })
    .jpeg({ quality: 92 })
    .toBuffer();
}

/**
 * The /hits square: the card area turned upright (turn = degrees clockwise), fitted on a blurred copy of itself,
 * inside the cyan rounded frame (1080 and 480).
 */
export async function squareHit(photo: Buffer, box: Box, redact: Box[] = [], turn: Turn = 0) {
  const raw = await cardCrop(photo, box, redact);
  const crop = turn ? await sharp(raw).rotate(turn).toBuffer() : raw;
  const S = 1080, inset = 36, stroke = 4, radius = 30, inner = S - 2 * (inset + stroke);
  const bg = await sharp(crop).resize(inner, inner, { fit: "cover" }).blur(28).modulate({ brightness: 0.55 }).toBuffer();
  const fg = await sharp(crop).resize(inner, inner, { fit: "inside" }).toBuffer();
  const fgMeta = await sharp(fg).metadata();
  // (sharp keeps only the last composite() of a pipeline, so the photo and the rounded mask are two steps)
  const layered = await sharp(bg)
    .composite([{ input: fg, left: Math.round((inner - (fgMeta.width ?? inner)) / 2), top: Math.round((inner - (fgMeta.height ?? inner)) / 2) }])
    .png()
    .toBuffer();
  const panel = await sharp(layered)
    .ensureAlpha()
    .composite([{ input: Buffer.from(`<svg width="${inner}" height="${inner}"><rect width="${inner}" height="${inner}" rx="${radius - stroke}" fill="#fff"/></svg>`), blend: "dest-in" }])
    .png()
    .toBuffer();
  const frame = Buffer.from(
    `<svg width="${S}" height="${S}"><rect x="${inset + stroke / 2}" y="${inset + stroke / 2}" width="${S - 2 * inset - stroke}" height="${S - 2 * inset - stroke}" rx="${radius}" fill="none" stroke="#00e6e1" stroke-width="${stroke}"/></svg>`,
  );
  const full = await sharp({ create: { width: S, height: S, channels: 3, background: "#101619" } })
    .composite([{ input: panel, left: inset + stroke, top: inset + stroke }, { input: frame, left: 0, top: 0 }])
    .webp({ quality: 84 })
    .toBuffer();
  const small = await sharp(full).resize(480, 480).webp({ quality: 80 }).toBuffer();
  return { img1080: full, img480: small };
}

// ---------- upright check (Trevor, Dec 20 2026: "make sure all mail day hits show the products vertically") ----------

/** Asks Claude how far to turn a picture so the cards stand upright. Null = no answer (the caller keeps it as is). */
export type UprightCheck = (jpeg: Buffer) => Promise<{ turn: Turn; confident: boolean } | null>;

const UPRIGHT_PROMPT =
  "This photo shows one or more trading cards (often in sleeves, top loaders or graded slabs). How many degrees must the " +
  "whole image be rotated CLOCKWISE so the cards stand upright: portrait cards taller than wide with the card name and " +
  "artwork at the top and text reading normally left to right (a horizontal card printed sideways, like some VMAX/VSTAR " +
  "or full art cards, is upright when its printed text reads normally)? If several cards disagree, go by most of them. " +
  "Answer 0 when they already look upright. Set confident to false if you can't tell.";
const UPRIGHT_SCHEMA = {
  type: "object",
  properties: { turn: { type: "integer", enum: [0, 90, 180, 270] }, confident: { type: "boolean" } },
  required: ["turn", "confident"],
  additionalProperties: false,
};
let ai: Anthropic | null = null;
export const claudeUpright: UprightCheck = async (jpeg) => {
  if (!process.env.ANTHROPIC_API_KEY || process.env.MAILDAY_UPRIGHT === "off") return null;
  ai ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 25_000, maxRetries: 0 });
  try {
    const small = await sharp(jpeg).resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    const res = await ai.messages.create({
      model: process.env.MAILDAY_UPRIGHT_MODEL || "claude-opus-5-5",
      max_tokens: 2000,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: small.toString("base64") } },
          { type: "text", text: UPRIGHT_PROMPT },
        ],
      }],
      output_config: { effort: "low", format: { type: "json_schema", schema: UPRIGHT_SCHEMA } },
    });
    if (res.stop_reason !== "end_turn") return null;
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const j = JSON.parse(text) as { turn?: unknown; confident?: unknown };
    const turn = turnOf(j.turn);
    return turn === null ? null : { turn, confident: j.confident === true };
  } catch (e) {
    console.warn("[mailday] upright check failed; keeping the photo as sent", (e as Error).message);
    return null;
  }
};

// render and submit look at the same crop minutes apart: one answer per crop, so the square checked is the one posted
const turnCache = new Map<string, Turn>();
/** The turn for this crop: staff/script value when given, else Claude's when it's sure, else 0. Never throws. */
export async function uprightTurn(crop: Buffer, given: unknown, check: UprightCheck = claudeUpright): Promise<Turn> {
  const explicit = turnOf(given);
  if (explicit !== null) return explicit;
  const key = createHash("sha256").update(crop).digest("hex");
  const hit = turnCache.get(key);
  if (hit !== undefined) return hit;
  const r = await check(crop).catch(() => null);
  const turn: Turn = r && r.confident ? r.turn : 0;
  if (r) {
    turnCache.set(key, turn);
    if (turnCache.size > 100) turnCache.delete(turnCache.keys().next().value as string);
  }
  return turn;
}

/**
 * op "mailday_render" (read-only): the exact square that mailday_submit would post, so the script can have the AI
 * check it for anything personal left readable before paying. Same account + shipment checks as submit.
 */
export async function maildayRender(db: PrismaClient, b: Record<string, unknown>, now = new Date()) {
  const acct = await accountOf(db, b);
  if (!acct.ok) throw new MailDayError(`Not eligible: ${acct.reason}.`, 409);
  const ships = await deliveredShipments(db, acct.customerId, now);
  if (!ships.some((s) => s.id === str(b.shipmentId, 64))) throw new MailDayError("That shipment isn't a delivered shipment on this account from the last 30 days.", 409);
  const photo = await readable(b.photo);
  if (!photo) throw new MailDayError("Photo can't be read.");
  const box = (b.box && typeof b.box === "object" ? b.box : {}) as Box;
  const redact = redactBoxes(b.redact);
  const turn = await uprightTurn(await cardCrop(photo, box, redact), b.turn);
  const { img1080 } = await squareHit(photo, box, redact, turn);
  return { image: (await sharp(img1080).jpeg({ quality: 85 }).toBuffer()).toString("base64"), turn };
}

export async function maildaySubmit(db: PrismaClient, b: Record<string, unknown>, now = new Date()) {
  const acct = await accountOf(db, b);
  if (!acct.ok) throw new MailDayError(`Not eligible: ${acct.reason}.`, 409);
  const shipmentId = str(b.shipmentId, 64);
  const ships = await deliveredShipments(db, acct.customerId, now);
  const ship = ships.find((s) => s.id === shipmentId);
  if (!ship) throw new MailDayError("That shipment isn't a delivered shipment on this account from the last 30 days.", 409);
  const prior = await db.siteMailDayHit.findUnique({ where: { shipmentId } });
  if (prior) return { replay: true, rewarded: true, hitId: prior.id, balance: await balanceOf(db, acct.customerId), bits: MAILDAY_BITS };
  if ((await rewardedShipments(db, acct.customerId, [ship])).has(shipmentId)) throw new MailDayError("This shipment already got its Mail Day Reward.", 409);
  const photo = await readable(b.photo);
  if (!photo) throw new MailDayError("Photo can't be read.");
  const box = (b.box && typeof b.box === "object" ? b.box : {}) as Box;
  const redact = redactBoxes(b.redact);
  const turn = await uprightTurn(await cardCrop(photo, box, redact), b.turn);
  const { img480, img1080 } = await squareHit(photo, box, redact, turn);
  const cards = ship.items.map((i) => shortCardName(i.title));
  const alt = str(b.alt, 160) || `${cards.slice(0, 3).join(", ")} from a Cardbit shipment`;
  const threadId = str(b.threadId, 64) || null;
  // The row first: its unique shipmentId is the lock, so two runs can't both pay.
  let hit;
  try {
    hit = await db.siteMailDayHit.create({
      data: {
        shipmentId, customerId: acct.customerId, alt, img480, img1080, v480: sha10(img480), v1080: sha10(img1080),
        gmailThreadId: threadId, fromEmail: acct.email, aiNote: (str(b.note, 280) + (turn ? ` [turned ${turn}°]` : "")).trim() || null,
      },
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") {
      const again = await db.siteMailDayHit.findUnique({ where: { shipmentId } });
      return { replay: true, rewarded: true, hitId: again?.id ?? null, balance: await balanceOf(db, acct.customerId), bits: MAILDAY_BITS };
    }
    throw e;
  }
  let paid;
  try {
    paid = await adjustBalance(db, MAILDAY_ACTOR, {
    customerId: acct.customerId,
    delta: MAILDAY_BITS,
    reason: `Mail Day Reward (automatic): ${cards.join(", ").slice(0, 160)}, shipment ${ship.trackingNumber ?? shipmentId} slip ${slipCode(shipmentId)} delivered ${day(ship.deliveredAt)}`,
    requestId: `mailday-${shipmentId}`,
    visibleNote: MAILDAY_NOTE,
    });
  } catch (e) {
    // Not paid, so not posted either: drop the row and let the email go to staff.
    await db.siteMailDayHit.delete({ where: { id: hit.id } }).catch(() => {});
    throw e;
  }
  await db.siteMailDayHit.update({ where: { id: hit.id }, data: { ledgerId: "ledgerId" in paid ? (paid.ledgerId ?? null) : null } });
  invalidateMailDayHits();
  await mailDayAsked(db, acct.customerId, acct.email, shipmentId, process.env, now).catch((e) => console.error("[mailday] review note failed", (e as Error).message));
  return { replay: false, rewarded: true, hitId: hit.id, balance: paid.balance, bits: MAILDAY_BITS, delivered: day(ship.deliveredAt), cards };
}

// ---------- /hits + staff ----------

export type DbHit = { id: string; shipmentId: string; alt: string; v480: string; v1080: string };
let liveCache: { at: number; rows: DbHit[] } | null = null;
export const invalidateMailDayHits = () => void (liveCache = null);

/** LIVE automatic hits for /hits (newest first). Never throws. */
export async function liveMailDayHits(db: PrismaClient, now = Date.now()): Promise<DbHit[]> {
  if (liveCache && now - liveCache.at < 60_000) return liveCache.rows;
  try {
    const rows = await db.siteMailDayHit.findMany({
      where: { status: "LIVE" },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, shipmentId: true, alt: true, v480: true, v1080: true },
    });
    liveCache = { at: now, rows };
    return rows;
  } catch (e) {
    console.error("[mailday] hits load failed", e);
    return [];
  }
}

export const dbHitImage = (h: Pick<DbHit, "id" | "v480" | "v1080">, size: HitSize) =>
  `/hits/photo/${h.id}-${size}.webp?v=${size === 480 ? h.v480 : h.v1080}`;

// Fast thumbnails (Dec 20 2026): 240/360 are made from the 1080 once and kept in memory with the 480, so a /hits
// visit doesn't read every photo's bytes from Postgres. The key carries the versions, so a rotated photo is new.
const photoCache = new Map<string, Buffer>();
const PHOTO_CACHE_MAX = 600;
export const clearMailDayPhotoCache = () => photoCache.clear();

export async function mailDayPhoto(db: PrismaClient, id: string, size: number): Promise<Buffer | null> {
  if (!/^[a-z0-9]{10,40}$/.test(id) || ![240, 360, 480, 1080].includes(size)) return null;
  // the status check stays on every request, so a hidden photo stops at once on every worker
  const head = await db.siteMailDayHit.findFirst({ where: { id, status: "LIVE" }, select: { v480: true, v1080: true } });
  if (!head) return null;
  const key = `${id}-${size}-${head.v480}-${head.v1080}`;
  const got = photoCache.get(key);
  if (got) return got;
  const r = await db.siteMailDayHit.findFirst({ where: { id, status: "LIVE" }, select: { img480: true, img1080: true } });
  if (!r) return null;
  const buf =
    size === 1080 ? Buffer.from(r.img1080)
    : size === 480 ? Buffer.from(r.img480)
    : await sharp(Buffer.from(r.img1080)).resize(size, size).webp({ quality: size === 240 ? 76 : 78 }).toBuffer();
  if (size !== 1080) {
    photoCache.set(key, buf);
    if (photoCache.size > PHOTO_CACHE_MAX) photoCache.delete(photoCache.keys().next().value as string);
  }
  return buf;
}

/** Staff Rotate (Dec 20 2026): turns a posted square (frame and all, it's symmetric) clockwise by 90/180/270. */
export async function rotateMailDayHit(db: PrismaClient, actor: string, id: string, deg: unknown) {
  const turn = turnOf(deg);
  if (!turn) return false;
  const r = await db.siteMailDayHit.findUnique({ where: { id: str(id, 40) }, select: { id: true, img1080: true, aiNote: true } });
  if (!r) return false;
  const img1080 = await sharp(Buffer.from(r.img1080)).rotate(turn).webp({ quality: 84 }).toBuffer();
  const img480 = await sharp(img1080).resize(480, 480).webp({ quality: 80 }).toBuffer();
  await db.siteMailDayHit.update({ where: { id: r.id }, data: { img480, img1080, v480: sha10(img480), v1080: sha10(img1080) } });
  console.info(`[mailday] rotate ${r.id} ${turn}° by ${actor}`);
  invalidateMailDayHits();
  return true;
}

/**
 * Staff "Straighten All With AI": asks Claude about every posted photo and turns the ones it's sure are sideways or
 * upside down. Returns how many were checked and turned.
 */
export async function straightenMailDayHits(db: PrismaClient, actor: string, check: UprightCheck = claudeUpright) {
  const rows = await db.siteMailDayHit.findMany({ orderBy: { createdAt: "desc" }, take: 60, select: { id: true, img1080: true } });
  let checked = 0, turned = 0, unsure = 0;
  // four at a time keeps the staff click well under the request timeout
  for (let i = 0; i < rows.length; i += 4) {
    await Promise.all(
      rows.slice(i, i + 4).map(async (r) => {
        const jpeg = await sharp(Buffer.from(r.img1080)).jpeg({ quality: 85 }).toBuffer();
        const a = await check(jpeg).catch(() => null);
        checked++;
        if (!a || !a.confident) return void unsure++;
        if (a.turn && (await rotateMailDayHit(db, actor, r.id, a.turn))) turned++;
      }),
    );
  }
  return { checked, turned, unsure };
}

export async function setMailDayHitStatus(db: PrismaClient, actor: string, id: string, status: "LIVE" | "HIDDEN") {
  const r = await db.siteMailDayHit.updateMany({
    where: { id: str(id, 40) },
    data: status === "HIDDEN" ? { status, hiddenBy: actor.slice(0, 190), hiddenAt: new Date() } : { status, hiddenBy: null, hiddenAt: null },
  });
  invalidateMailDayHits();
  return r.count === 1;
}
